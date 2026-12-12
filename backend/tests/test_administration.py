"""Synthetic, temporary M05/M06 data: no online API or private configuration."""
import json
import secrets
import shutil
import sqlite3
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier

import pytest
from fastapi import Depends, FastAPI, HTTPException, Response
from fastapi.testclient import TestClient
from pydantic import ValidationError

from backend.administration import (
    AdministrationFields, AdministrationStore, ApplicationCreate,
    ApplicationResubmission, ApplicationReview, LANGUAGES, MATERIALS,
)
from backend.auth import AUTH_COOKIE, AuthStore
from backend.auth_config import AuthSettings
from backend.repair_ai import RepairParser
from backend.store import RepairStore


@pytest.fixture(scope="module")
def seed(tmp_path_factory):
    path = tmp_path_factory.mktemp("administration-seed") / "seed.sqlite3"
    passwords = {name: secrets.token_urlsafe(24) for name in ("studentone", "studenttwo", "staff")}
    settings = AuthSettings.model_validate({"bootstrap_development_accounts": True, "accounts": [
        {"username": name, "display_name": "合成" + name,
         "role": "staff" if name == "staff" else "student", "password": passwords[name],
         "permissions": ["material_staff"] if name == "staff" else [],
         **({"legacy_student_id": "legacy-administration-owner"} if name == "studentone" else {})}
        for name in ("studentone", "studenttwo", "staff")
    ]})
    base = RepairStore(path)
    auth = AuthStore(base, settings)
    auth.grant_academic_permissions()
    with base.connection() as db:
        actors = {row["username"]: AuthStore.identity(row) for row in db.execute("SELECT * FROM auth_accounts")}
    return path, actors, passwords


@pytest.fixture
def environment(tmp_path, seed):
    path = tmp_path / "applications.sqlite3"
    shutil.copy2(seed[0], path)
    base = RepairStore(path)
    return AdministrationStore(base), base, seed[1]


def body(request_id="application-request-001", **values):
    return ApplicationCreate(request_id=request_id, material="在读证明", language="中文", purpose="实习申请", **values)


def resubmission(record, request_id="application-retry-001", **values):
    return ApplicationResubmission(request_id=request_id, expected_version=record["version"], expected_status="returned",
                                   **{**{k: record[k] for k in ("material", "language", "purpose")}, **values})


def review(record, status="returned", note="请补充具体用途"):
    return ApplicationReview(expected_version=record["version"], expected_status="review", status=status, note=note)


def error(code, function):
    with pytest.raises(HTTPException) as caught:
        function()
    assert caught.value.status_code == code
    return caught.value


def rows(base):
    with base.connection() as db:
        return {name: [tuple(row) for row in db.execute(f"SELECT * FROM {name} ORDER BY 1,2")]
                for name in ("administration_applications", "administration_history", "administration_requests")}


@pytest.mark.parametrize("material", MATERIALS)
@pytest.mark.parametrize("language", LANGUAGES)
def test_all_materials_and_languages_full_lifecycle(environment, material, language):
    applications, base, actors = environment
    data = ApplicationCreate(request_id="full-lifecycle-001", material=material, language=language, purpose=" 实习材料 ")
    created, written = applications.create(data, actors["studentone"])
    assert written and created["status"] == "review" and created["version"] == 1
    assert created["purpose"] == "实习材料" and created["student_id"] == actors["studentone"]["account_id"]
    assert created["student_id"] != actors["studentone"]["id"]  # No legacy ownership guess.
    assert created["applicant_name"] == actors["studentone"]["name"]
    assert created["applicant_username"] == "studentone"
    assert created["created_at"].endswith("Z") and created["updated_at"].endswith("Z")
    returned = applications.review(created["id"], review(created), actors["staff"])
    assert returned["status"] == "returned" and returned["version"] == 2
    updated, written = applications.resubmit(created["id"], resubmission(returned, purpose="交换申请"), actors["studentone"])
    assert written and updated["status"] == "review" and updated["version"] == 3
    approved = applications.review(created["id"], review(updated, "approved", "已核对演示材料"), actors["staff"])
    assert approved["status"] == "approved" and approved["version"] == 4
    assert [event["to_status"] for event in approved["history"]] == ["review", "returned", "review", "approved"]
    assert [event["purpose"] for event in approved["history"]] == ["实习材料", "实习材料", "交换申请", "交换申请"]
    assert [event["version"] for event in approved["history"]] == [1, 2, 3, 4]
    assert all(event["occurred_at"].endswith("Z") for event in approved["history"])
    assert approved["history"][1]["actor_id"] == actors["staff"]["account_id"]
    assert approved["history"][1]["actor_name"] == actors["staff"]["name"]
    restart = AdministrationStore(RepairStore(base.path))
    assert restart.get(created["id"], actors["studentone"]) == approved
    error(409, lambda: applications.resubmit(created["id"], resubmission(approved), actors["studentone"]))
    error(409, lambda: applications.review(created["id"], review(approved), actors["staff"]))


def test_precheck_validates_fields_without_any_database_write(environment):
    applications, base, _ = environment
    before = rows(base)
    result = applications.precheck(AdministrationFields(material="成绩单", language="英文", purpose="留学"))
    assert result["valid"] and all(check["passed"] for check in result["checks"])
    assert {check["field"] for check in result["checks"]} == {"material", "language", "purpose"}
    assert "不判定学校资格" in result["limitations"]
    assert rows(base) == before
    # A constructed model cannot skip the deterministic final validation.
    malformed = AdministrationFields.model_construct(material="毕业证明", language="中文", purpose="实习")
    with pytest.raises(ValidationError):
        applications.precheck(malformed)
    assert rows(base) == before


@pytest.mark.parametrize("field,value", [
    ("material", "毕业证明"), ("material", None), ("language", "法文"),
    ("purpose", " x "), ("purpose", " " * 8), ("purpose", "字" * 101), ("purpose", "实\x00习"),
    ("request_id", "short"), ("request_id", "request/12345678"), ("student_id", "forged-owner"),
    ("role", "staff"), ("status", "approved"),
])
def test_strict_create_rejects_invalid_fields(field, value):
    values = body().model_dump()
    values[field] = value
    with pytest.raises(ValidationError):
        ApplicationCreate.model_validate(values)


@pytest.mark.parametrize("values", [
    {"note": " "}, {"note": "字" * 501}, {"note": "无\x00效"},
    {"status": "review"}, {"expected_status": "returned"}, {"expected_version": 0},
    {"expected_version": "1"}, {"expected_version": True}, {"actor_id": "forged"},
])
def test_strict_review_notes_states_versions(values):
    with pytest.raises(ValidationError):
        ApplicationReview.model_validate({"expected_status": "review", "expected_version": 1,
                                          "status": "approved", "note": "核对完成", **values})


@pytest.mark.parametrize("values", [
    {"expected_status": "review"}, {"expected_status": "approved"},
    {"expected_version": 0}, {"expected_version": "2"}, {"expected_version": True},
    {"status": "approved"}, {"material": "毕业证明"}, {"language": "法文"},
])
def test_strict_resubmission_only_expected_returned_fields(values):
    with pytest.raises(ValidationError):
        ApplicationResubmission.model_validate({**body().model_dump(), "expected_version": 2,
                                               "expected_status": "returned", **values})


def test_purpose_and_notes_normalize_and_never_render_code_at_store(environment):
    applications, _, actors = environment
    data = ApplicationCreate(request_id="plain-text-request", material="成绩单", language="英文", purpose=" <script>用途</script> ")
    created, _ = applications.create(data, actors["studentone"])
    assert created["purpose"] == "<script>用途</script>"
    accepted = applications.review(created["id"], review(created, "approved", "  核对  "), actors["staff"])
    assert accepted["history"][-1]["note"] == "核对"


def test_create_request_snapshot_replay_after_return_and_approval(environment):
    applications, base, actors = environment
    data = body()
    original, _ = applications.create(data, actors["studentone"])
    returned = applications.review(original["id"], review(original), actors["staff"])
    before = rows(base)
    replayed, created = applications.create(data, actors["studentone"])
    assert replayed == original and not created and rows(base) == before
    assert applications.get(original["id"], actors["studentone"])["status"] == "returned"
    resubmitted, _ = applications.resubmit(original["id"], resubmission(returned), actors["studentone"])
    applications.review(original["id"], review(resubmitted, "approved"), actors["staff"])
    before = rows(base)
    assert applications.create(data, actors["studentone"]) == (original, False)
    assert rows(base) == before
    modified = ApplicationCreate.model_validate({**data.model_dump(), "purpose": "签证申请"})
    error(409, lambda: applications.create(modified, actors["studentone"]))
    # An approved old application permits a genuinely new confirmation with new key.
    new, written = applications.create(ApplicationCreate.model_validate({**data.model_dump(), "request_id": "brand-new-request"}), actors["studentone"])
    assert written and new["id"] != original["id"]


def test_normalized_content_replay_and_student_key_namespaces(environment):
    applications, _, actors = environment
    data = body()
    first, _ = applications.create(data, actors["studentone"])
    normalized = ApplicationCreate.model_validate({**data.model_dump(), "purpose": "  实习申请  "})
    assert applications.create(normalized, actors["studentone"]) == (first, False)
    second, written = applications.create(data, actors["studenttwo"])
    assert written and second["id"] != first["id"]


@pytest.mark.parametrize("state", ["review", "returned"])
def test_active_duplicate_guides_original_and_unique_index_blocks_raw_writes(environment, state):
    applications, base, actors = environment
    original, _ = applications.create(body(), actors["studentone"])
    if state == "returned":
        applications.review(original["id"], review(original), actors["staff"])
    before = rows(base)
    duplicate = ApplicationCreate.model_validate({**body().model_dump(), "request_id": "duplicate-new-request"})
    failure = error(409, lambda: applications.create(duplicate, actors["studentone"]))
    assert failure.detail["code"] == "duplicate_application" and failure.detail["application_id"] == original["id"]
    assert rows(base) == before
    with base.transaction() as db:
        with pytest.raises(sqlite3.IntegrityError):
            db.execute("INSERT INTO administration_applications SELECT 'duplicate',student_id,material,language,purpose,status,version,created_at,updated_at FROM administration_applications WHERE id=?", (original["id"],))


def test_returned_change_type_language_purpose_preserves_original_history_and_replay(environment):
    applications, base, actors = environment
    original, _ = applications.create(body(), actors["studentone"])
    returned = applications.review(original["id"], review(original), actors["staff"])
    data = resubmission(returned, material="学籍证明", language="英文", purpose="交换项目")
    updated, _ = applications.resubmit(original["id"], data, actors["studentone"])
    assert updated["id"] == original["id"] and updated["created_at"] == original["created_at"]
    assert updated["material"] == "学籍证明" and updated["language"] == "英文" and updated["purpose"] == "交换项目"
    assert updated["history"][0]["material"] == "在读证明" and updated["history"][0]["purpose"] == "实习申请"
    applications.review(original["id"], review(updated, "approved"), actors["staff"])
    before = rows(base)
    assert applications.resubmit(original["id"], data, actors["studentone"]) == (updated, False)
    assert rows(base) == before
    changed = ApplicationResubmission.model_validate({**data.model_dump(), "purpose": "签证"})
    error(409, lambda: applications.resubmit(original["id"], changed, actors["studentone"]))
    # Across operations, a reused student request key must conflict too.
    reused = ApplicationCreate(request_id=data.request_id, material="成绩单", language="英文", purpose="出国")
    error(409, lambda: applications.create(reused, actors["studentone"]))
    returned_again_data = resubmission(returned, request_id=body().request_id)
    error(409, lambda: applications.resubmit(original["id"], returned_again_data, actors["studentone"]))


def test_returned_changed_fields_conflict_with_other_unfinished_application(environment):
    applications, base, actors = environment
    original, _ = applications.create(body(), actors["studentone"])
    returned = applications.review(original["id"], review(original), actors["staff"])
    other_data = ApplicationCreate(request_id="other-active-request", material="成绩单", language="英文", purpose="留学申请")
    other, _ = applications.create(other_data, actors["studentone"])
    before = rows(base)
    conflict = error(409, lambda: applications.resubmit(original["id"], resubmission(returned, material=other_data.material,
                     language=other_data.language, purpose=other_data.purpose), actors["studentone"]))
    assert conflict.detail["application_id"] == other["id"] and rows(base) == before


def test_latest_version_required_even_when_state_cycles_back(environment):
    applications, base, actors = environment
    original, _ = applications.create(body(), actors["studentone"])
    stale_review = review(original)
    returned = applications.review(original["id"], stale_review, actors["staff"])
    first_repost = resubmission(returned)
    reentered, _ = applications.resubmit(original["id"], first_repost, actors["studentone"])
    before = rows(base)
    error(409, lambda: applications.review(original["id"], stale_review, actors["staff"]))
    assert rows(base) == before
    new_return = applications.review(original["id"], review(reentered), actors["staff"])
    stale_repost = ApplicationResubmission.model_validate({**first_repost.model_dump(), "request_id": "stale-new-retry"})
    before = rows(base)
    error(409, lambda: applications.resubmit(original["id"], stale_repost, actors["studentone"]))
    assert rows(base) == before and new_return["status"] == "returned"


def test_role_and_student_isolation_derive_server_accounts_not_claimed_actor_fields(environment):
    applications, base, actors = environment
    original, _ = applications.create(body(), actors["studentone"])
    assert applications.list(actors["studenttwo"]) == []
    assert len(applications.list(actors["staff"])) == 1
    error(404, lambda: applications.get(original["id"], actors["studenttwo"]))
    error(404, lambda: applications.resubmit(original["id"], resubmission(original), actors["studenttwo"]))
    error(403, lambda: applications.create(body(), actors["staff"]))
    error(403, lambda: applications.review(original["id"], review(original), actors["studentone"]))
    # Browser supplied roles, names and legacy repair ids are not authority.
    forged_staff = {**actors["studenttwo"], "role": "staff", "name": "管理员"}
    error(404, lambda: applications.get(original["id"], forged_staff))
    error(403, lambda: applications.review(original["id"], review(original), forged_staff))
    for missing in ({}, {"account_id": "not-an-account"}, {"account_id": actors["studentone"]["id"]}):
        error(403, lambda: applications.list(missing))
    assert len(rows(base)["administration_history"]) == 1


def test_simultaneous_same_key_and_active_duplicate_create_one_winner(environment):
    applications, base, actors = environment

    def compete(keys):
        barrier = Barrier(len(keys))
        def write(key):
            barrier.wait()
            try:
                return applications.create(ApplicationCreate.model_validate({**body().model_dump(), "request_id": key}), actors["studentone"])
            except HTTPException as failure:
                return failure.status_code
        with ThreadPoolExecutor(max_workers=len(keys)) as pool:
            return list(pool.map(write, keys))

    outcomes = compete(["concurrent-same-request"] * 4)
    assert sum(written for _, written in outcomes) == 1
    assert len({record["id"] for record, _ in outcomes}) == 1
    outcomes = compete([f"concurrent-new-request-{i}" for i in range(4)])
    assert outcomes == [409] * 4
    assert len(rows(base)["administration_applications"]) == 1
    assert len(rows(base)["administration_history"]) == 1
    assert len(rows(base)["administration_requests"]) == 1


def test_concurrent_different_create_keys_one_success_on_fresh_slot(environment):
    applications, base, actors = environment
    barrier = Barrier(4)
    def write(index):
        barrier.wait()
        try:
            return applications.create(ApplicationCreate.model_validate({**body().model_dump(), "request_id": f"racing-new-key-{index}"}), actors["studentone"])[1]
        except HTTPException as failure:
            return failure.status_code
    with ThreadPoolExecutor(max_workers=4) as pool:
        outcomes = list(pool.map(write, range(4)))
    assert outcomes.count(True) == 1 and outcomes.count(409) == 3
    assert len(rows(base)["administration_history"]) == 1


def test_concurrent_reviews_same_version_only_one_and_no_partial_history(environment):
    applications, base, actors = environment
    original, _ = applications.create(body(), actors["studentone"])
    barrier = Barrier(2)
    def process(status):
        barrier.wait()
        try:
            return applications.review(original["id"], review(original, status), actors["staff"])
        except HTTPException as failure:
            return failure.status_code
    with ThreadPoolExecutor(max_workers=2) as pool:
        outcomes = list(pool.map(process, ("approved", "returned")))
    assert sum(isinstance(value, dict) for value in outcomes) == 1 and outcomes.count(409) == 1
    record = applications.get(original["id"], actors["studentone"])
    assert record["version"] == 2 and len(record["history"]) == 2
    assert len(rows(base)["administration_requests"]) == 1


def test_concurrent_resubmission_same_key_only_one_version_increment(environment):
    applications, base, actors = environment
    original, _ = applications.create(body(), actors["studentone"])
    returned = applications.review(original["id"], review(original), actors["staff"])
    data = resubmission(returned)
    barrier = Barrier(4)
    def process(_):
        barrier.wait()
        return applications.resubmit(original["id"], data, actors["studentone"])
    with ThreadPoolExecutor(max_workers=4) as pool:
        outcomes = list(pool.map(process, range(4)))
    assert sum(written for _, written in outcomes) == 1
    assert all(record == outcomes[0][0] for record, _ in outcomes)
    assert len(rows(base)["administration_history"]) == 3
    assert len(rows(base)["administration_requests"]) == 2


@pytest.mark.parametrize("operation", ["create", "resubmit", "review"])
def test_history_failure_rolls_back_entire_write(environment, monkeypatch, operation):
    applications, base, actors = environment
    original = returned = None
    if operation != "create":
        original, _ = applications.create(body(), actors["studentone"])
    if operation == "resubmit":
        returned = applications.review(original["id"], review(original), actors["staff"])
    before = rows(base)
    def injected_failure(*args):
        raise sqlite3.OperationalError("synthetic history failure")
    monkeypatch.setattr(applications, "history", injected_failure)
    with pytest.raises(sqlite3.OperationalError):
        if operation == "create":
            applications.create(body(), actors["studentone"])
        elif operation == "resubmit":
            applications.resubmit(original["id"], resubmission(returned), actors["studentone"])
        else:
            applications.review(original["id"], review(original), actors["staff"])
    assert rows(base) == before


def test_request_snapshot_failure_rolls_back_application_and_history(environment, monkeypatch):
    applications, base, actors = environment
    before = rows(base)
    def injected_failure(*args):
        raise sqlite3.OperationalError("synthetic request failure")
    monkeypatch.setattr(applications, "save_request", injected_failure)
    with pytest.raises(sqlite3.OperationalError):
        applications.create(body(), actors["studentone"])
    assert rows(base) == before


def test_resubmission_request_snapshot_failure_rolls_back_original_record_and_history(environment, monkeypatch):
    applications, base, actors = environment
    created, _ = applications.create(body(), actors["studentone"])
    returned = applications.review(created["id"], review(created), actors["staff"])
    before = rows(base)
    def injected_failure(*args):
        raise sqlite3.OperationalError("synthetic request failure")
    monkeypatch.setattr(applications, "save_request", injected_failure)
    with pytest.raises(sqlite3.OperationalError):
        applications.resubmit(created["id"], resubmission(returned, purpose="留学申请"), actors["studentone"])
    assert rows(base) == before


def test_restart_keeps_snapshot_and_does_not_modify_original_business_tables(environment):
    applications, base, actors = environment
    with base.transaction() as db:
        db.execute("INSERT INTO repairs VALUES ('legacy-repair','legacy-administration-owner','old-request','{}','空调','4栋411','震动很大','13800138000','pending','2026-10-11T00:00:00Z','2026-10-11T00:00:00Z')")
    with base.connection() as db:
        preserved = [tuple(row) for row in db.execute("SELECT * FROM repairs")]
        user_version = db.execute("PRAGMA user_version").fetchone()[0]
    original, _ = applications.create(body(), actors["studentone"])
    applications.review(original["id"], review(original, "approved"), actors["staff"])
    before = rows(base)
    restarted = AdministrationStore(RepairStore(base.path))
    assert restarted.create(body(), actors["studentone"]) == (original, False)
    assert rows(base) == before
    with base.connection() as db:
        assert [tuple(row) for row in db.execute("SELECT * FROM repairs")] == preserved
        assert db.execute("PRAGMA user_version").fetchone()[0] == user_version


def harness(applications, identity):
    """Focused validation harness; real Auth/CSRF are covered by root integration."""
    app = FastAPI()
    def actor():
        return identity
    @app.post("/api/administration/precheck")
    def precheck(data: AdministrationFields, who=Depends(actor)):
        with applications.store.connection() as db:
            applications.identity(db, who, "student")
        return applications.precheck(data)
    @app.post("/api/administration/applications")
    def create(data: ApplicationCreate, response: Response, who=Depends(actor)):
        result, written = applications.create(data, who)
        response.status_code = 201 if written else 200
        return result
    @app.get("/api/administration/applications")
    def listing(who=Depends(actor)):
        return applications.list(who)
    @app.get("/api/administration/applications/{application_id}")
    def detail(application_id, who=Depends(actor)):
        return applications.get(application_id, who)
    @app.post("/api/administration/applications/{application_id}/resubmissions")
    def resubmit(application_id, data: ApplicationResubmission, response: Response, who=Depends(actor)):
        result, written = applications.resubmit(application_id, data, who)
        response.status_code = 201 if written else 200
        return result
    @app.post("/api/administration/applications/{application_id}/reviews")
    def process(application_id, data: ApplicationReview, who=Depends(actor)):
        return applications.review(application_id, data, who)
    return TestClient(app)


def test_api_shape_schema_status_codes_and_role_boundaries(environment):
    applications, base, actors = environment
    with harness(applications, actors["studentone"]) as student, harness(applications, actors["staff"]) as staff:
        before = rows(base)
        result = student.post("/api/administration/precheck", json=body().model_dump(exclude={"request_id"}))
        assert result.status_code == 200 and result.json()["valid"] and rows(base) == before
        assert student.post("/api/administration/applications", json={**body().model_dump(), "student_id": "forged"}).status_code == 422
        first = student.post("/api/administration/applications", json=body().model_dump())
        assert first.status_code == 201
        record = first.json()
        assert student.post("/api/administration/applications", json=body().model_dump()).status_code == 200
        path = "/api/administration/applications/" + record["id"]
        assert student.post(path + "/reviews", json=review(record).model_dump()).status_code == 403
        assert staff.post("/api/administration/applications", json=body().model_dump()).status_code == 403
        assert staff.post("/api/administration/precheck", json=body().model_dump(exclude={"request_id"})).status_code == 403
        returned = staff.post(path + "/reviews", json=review(record).model_dump())
        assert returned.status_code == 200
        reentered = student.post(path + "/resubmissions", json=resubmission(returned.json()).model_dump())
        assert reentered.status_code == 201
        assert student.post(path + "/resubmissions", json=resubmission(returned.json()).model_dump()).status_code == 200
        assert staff.post(path + "/reviews", json=review(record).model_dump()).status_code == 409
        approved = staff.post(path + "/reviews", json=review(reentered.json(), "approved").model_dump())
        assert approved.status_code == 200 and approved.json()["status"] == "approved"
        assert student.get(path).json() == approved.json()
        assert len(student.get("/api/administration/applications").json()) == 1
        assert student.get("/api/administration/applications/missing").status_code == 404
        # No credentials or request internals in responses.
        encoded = json.dumps(approved.json())
        assert "password" not in encoded and "request_id" not in encoded and "payload" not in encoded


class OfflineOnlyProvider:
    async def extract(self, text):
        raise AssertionError("Administrative business operations must never call AI")


def test_formal_api_auth_csrf_isolation_switching_and_restart(tmp_path, seed):
    # Root-owned app.py registration, actual persistent Auth sessions and middleware.
    from backend.app import create_app
    path = tmp_path / "formal-api.sqlite3"
    shutil.copy2(seed[0], path)
    base = RepairStore(path)
    def make_app():
        return create_app(path, testing=True, auth_settings=AuthSettings(),
                          repair_parser=RepairParser(OfflineOnlyProvider()))
    def login(client, username):
        result = client.post("/api/auth/login", json={"username": username, "password": seed[2][username]},
                             headers={"X-SmartCampus-Client": "web"})
        assert result.status_code == 200
        client.headers["X-CSRF-Token"] = result.json()["csrf_token"]
        return result.json()
    with TestClient(make_app()) as client:
        route = "/api/administration/applications"
        assert client.get(route).status_code == 401
        assert client.post(route, json=body().model_dump()).status_code == 401
        student = login(client, "studentone")
        before = rows(base)
        assert client.post("/api/administration/precheck", json=body().model_dump(exclude={"request_id"})).status_code == 200
        assert rows(base) == before
        assert client.post(route, json=body().model_dump(), headers={"X-CSRF-Token": ""}).status_code == 403
        assert client.post(route, json=body().model_dump(), headers={"Origin": "https://unrelated.example"}).status_code == 403
        assert client.post(route, content="{}", headers={"Content-Type": "text/plain"}).status_code == 415
        result = client.post(route, json=body().model_dump())
        assert result.status_code == 201
        original = result.json()
        assert original["student_id"] == student["account_id"]
        detail_path = route + "/" + original["id"]
        old_student_token = client.cookies.get(AUTH_COOKIE)
        assert client.post(detail_path + "/reviews", json=review(original).model_dump()).status_code == 403
        login(client, "staff")
        with TestClient(make_app()) as invalidated:
            invalidated.cookies.set(AUTH_COOKIE, old_student_token)
            assert invalidated.get(route).status_code == 401
        assert client.post(route, json=body().model_dump()).status_code == 403
        assert client.post(detail_path + "/resubmissions", json=resubmission(original).model_dump()).status_code == 403
        assert len(client.get(route).json()) == 1
        returned = client.post(detail_path + "/reviews", json=review(original).model_dump()).json()
        login(client, "studentone")
        assert client.post(route, json=body().model_dump()).json() == original  # original stable response
        retry_body = resubmission(returned, purpose="交换学习").model_dump()
        updated = client.post(detail_path + "/resubmissions", json=retry_body)
        assert updated.status_code == 201
        assert client.post(detail_path + "/resubmissions", json=retry_body).status_code == 200
        login(client, "staff")
        assert client.post(detail_path + "/reviews", json=review(original).model_dump()).status_code == 409
        approved = client.post(detail_path + "/reviews", json=review(updated.json(), "approved").model_dump())
        assert approved.status_code == 200
        login(client, "studenttwo")
        assert client.get(route).json() == []
        assert client.get(detail_path).status_code == 404
        assert client.post(detail_path + "/resubmissions", json=retry_body).status_code == 404
        login(client, "studentone")
        token = client.cookies.get(AUTH_COOKIE)
        with TestClient(make_app()) as restarted:
            restarted.cookies.set(AUTH_COOKIE, token)
            assert restarted.get(detail_path).json() == approved.json()
        assert client.post("/api/auth/logout", json={}).status_code == 200
        assert client.get(route).status_code == 401
        with TestClient(make_app()) as logged_out:
            logged_out.cookies.set(AUTH_COOKIE, token)
            assert logged_out.get(route).status_code == 401
