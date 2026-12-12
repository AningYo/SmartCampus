"""WS-02 actual SQL publication, frozen requirement and receipt compatibility."""
import sqlite3
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from threading import Barrier

import pytest
from fastapi import HTTPException
from pydantic import ValidationError

from backend.academic import AcademicStore
from backend.assignment_admin import AssignmentStore, AssignmentCreate, AssignmentEdit, Mutation
from backend.learning import LearningStore, SubmissionCreate, utc_text
from backend.store import RepairStore

NOW = datetime(2026, 10, 13, 3, tzinfo=timezone.utc)
ADMIN = {"account_id": "admin", "role": "staff"}
ONE = "one"
TWO = "two"


@pytest.fixture
def domain(tmp_path):
    base = RepairStore(tmp_path / "assignments.sqlite3")
    with base.connection() as db:
        db.executescript("""
            CREATE TABLE auth_accounts(id TEXT PRIMARY KEY,username TEXT,display_name TEXT,role TEXT);
            CREATE TABLE account_permissions(account_id TEXT,permission TEXT,PRIMARY KEY(account_id,permission));
            INSERT INTO auth_accounts VALUES ('admin','admin','教学演示管理员','staff');
            INSERT INTO auth_accounts VALUES ('staff','staff','普通工作人员','staff');
            INSERT INTO auth_accounts VALUES ('one','one','目标学生','student');
            INSERT INTO auth_accounts VALUES ('two','two','不同班学生','student');
            INSERT INTO account_permissions VALUES ('admin','academic_admin');
        """)
    clock = [NOW]
    learning = LearningStore(base, clock=lambda: clock[0])
    AcademicStore(base, clock=lambda: NOW)
    with base.connection() as db:
        db.executescript("""
            CREATE TABLE account_profiles(account_id TEXT PRIMARY KEY,class_id TEXT,student_number TEXT);
            INSERT INTO account_profiles VALUES ('one','DEMO-2026-CS-1','DEMO-1');
            INSERT INTO account_profiles VALUES ('two','DEMO-2026-CS-2','DEMO-2');
        """)
    admin = AssignmentStore(base, clock=lambda: clock[0])
    return base, learning, admin, clock


def create_body(**changes):
    value = dict(request_id="create-assignment-01", course_id="CSIT881", class_ids=["DEMO-2026-CS-1"],
                 title="纯文本作业（合成演示）", description="说明方案中的实体、关系与权衡。",
                 open_at=utc_text(NOW - timedelta(hours=1)), close_at=utc_text(NOW + timedelta(hours=2)))
    value.update(changes)
    return AssignmentCreate(**value)


def mutate(row, key):
    return Mutation(request_id=key, expected_version=row["edit_version"])


def publish(domain, **changes):
    row, _ = domain[2].create(create_body(**changes), ADMIN)
    return domain[2].publication(row["id"], mutate(row, "publish-" + row["id"]), ADMIN)


def reject(status, call):
    with pytest.raises(HTTPException) as caught:
        call()
    assert caught.value.status_code == status


def answer(key="student-submit-01", text="本人提交的文本"):
    return SubmissionCreate(request_id=key, text=text)


def test_admin_permission_on_every_list_detail_and_write(domain):
    _, _, admin, _ = domain
    row = publish(domain)
    for actor in [{"account_id": "one", "role": "student"}, {"account_id": "staff", "role": "staff"},
                  {"account_id": "staff", "role": "staff", "capabilities": ["academic_admin"]}]:
        for call in [lambda: admin.admin_list(actor), lambda: admin.admin_get(row["id"], actor),
                     lambda: admin.submissions(row["id"], actor), lambda: admin.create(create_body(), actor),
                     lambda: admin.publication(row["id"], mutate(row, "unauthorized-close"), actor, True),
                     lambda: admin.clone_version(row["id"], mutate(row, "unauthorized-version"), actor)]:
            reject(403, call)


def test_draft_hidden_actual_course_and_target_class(domain):
    _, learning, admin, _ = domain
    reject(422, lambda: admin.create(create_body(course_id="invented"), ADMIN))
    reject(422, lambda: admin.create(create_body(class_ids=["DEMO-2026-TE"]), ADMIN))
    row, _ = admin.create(create_body(), ADMIN)
    assert learning.list_assignments(ONE) == []
    reject(404, lambda: learning.get_assignment(row["id"], ONE))
    reject(404, lambda: learning.submit(row["id"], answer(), ONE))
    published = admin.publication(row["id"], mutate(row, "publish-draft-01"), ADMIN)
    assert published["status"] == "published"
    assert learning.get_assignment(row["id"], ONE)["can_submit"] is True
    assert learning.list_assignments(TWO) == []
    reject(404, lambda: learning.get_assignment(row["id"], TWO))
    reject(404, lambda: learning.submit(row["id"], answer(), TWO))


def test_frozen_publication_receipt_and_version_no_reopen(domain):
    base, learning, admin, _ = domain
    original = publish(domain)
    submitted, created = learning.submit(original["id"], answer(), ONE)
    assert created and submitted["frozen_definition"] == original["definition"]
    edit = AssignmentEdit(**original["definition"], expected_version=original["edit_version"], request_id="edit-frozen-01")
    reject(409, lambda: admin.edit(original["id"], edit, ADMIN))
    version, created = admin.clone_version(original["id"], mutate(original, "new-version-01"), ADMIN)
    assert created and version["version"] == 2 and version["close_at"] == original["close_at"]
    revision = {**version["definition"], "description": "修订要求，仅未提交者适用。"}
    reject(409, lambda: admin.edit(version["id"], AssignmentEdit(**{**revision, "close_at": utc_text(NOW + timedelta(days=2))},
                request_id="extend-deadline-01", expected_version=version["edit_version"]), ADMIN))
    version = admin.edit(version["id"], AssignmentEdit(**revision, request_id="edit-revision-01", expected_version=version["edit_version"]), ADMIN)
    version = admin.publication(version["id"], mutate(version, "publish-version-02"), ADMIN)
    reject(409, lambda: learning.submit(version["id"], answer("second-series-submit"), ONE))
    own = learning.list_assignments(ONE)
    assert len(own) == 1 and own[0]["id"] == original["id"] and own[0]["submission"] == submitted
    assert learning.get_submission(original["id"], ONE) == submitted
    with base.connection() as db:
        assert db.execute("SELECT count(*) FROM assignment_series_submissions").fetchone()[0] == 1
        assert db.execute("SELECT definition FROM assignment_definitions WHERE assignment_id=?", (original["id"],)).fetchone()[0] != \
            db.execute("SELECT definition FROM assignment_definitions WHERE assignment_id=?", (version["id"],)).fetchone()[0]
    detail = admin.submissions(original["id"], ADMIN)
    assert detail["count"] == 1 and detail["read_only"]
    assert detail["submissions"][0]["frozen_definition"] == original["definition"]


def test_unsubmitted_student_uses_latest_published_only(domain):
    _, learning, admin, _ = domain
    first = publish(domain)
    second, _ = admin.clone_version(first["id"], mutate(first, "new-version-02"), ADMIN)
    # Mere draft revision does not hide the still-live original.
    assert [row["id"] for row in learning.list_assignments(ONE)] == [first["id"]]
    second = admin.publication(second["id"], mutate(second, "publish-revision-02"), ADMIN)
    assert [row["id"] for row in learning.list_assignments(ONE)] == [second["id"]]
    reject(409, lambda: learning.submit(first["id"], answer(), ONE))
    receipt, _ = learning.submit(second["id"], answer(), ONE)
    assert receipt["assignment_version"] == 2


def test_original_key_before_class_change_close_and_deadline(domain):
    base, learning, admin, clock = domain
    row = publish(domain)
    receipt, _ = learning.submit(row["id"], answer(), ONE)
    admin.publication(row["id"], mutate(row, "close-after-submit"), ADMIN, True)
    with base.connection() as db:
        db.execute("UPDATE account_profiles SET class_id='DEMO-2026-TE' WHERE account_id='one'")
    clock[0] = NOW + timedelta(days=3)
    assert learning.submit(row["id"], answer(), ONE) == (receipt, False)
    assert LearningStore(base, clock=lambda: clock[0]).get_submission(row["id"], ONE) == receipt
    reject(409, lambda: learning.submit(row["id"], answer(text="变更答案"), ONE))
    assert learning.list_assignments(ONE)[0]["submission"] == receipt


def test_open_close_exact_deadline_and_closed_draft_not_republished(domain):
    _, learning, admin, clock = domain
    row = publish(domain, open_at=utc_text(NOW + timedelta(minutes=10)))
    assert learning.get_assignment(row["id"], ONE)["not_open"]
    reject(409, lambda: learning.submit(row["id"], answer(), ONE))
    clock[0] = NOW + timedelta(minutes=10)
    assert learning.get_assignment(row["id"], ONE)["can_submit"]
    draft, _ = admin.clone_version(row["id"], mutate(row, "revision-before-close"), ADMIN)
    closed = admin.publication(row["id"], mutate(row, "close-series-01"), ADMIN, True)
    reject(409, lambda: admin.clone_version(closed["id"], mutate(closed, "reopen-closed-01"), ADMIN))
    reject(409, lambda: admin.publication(draft["id"], mutate(draft, "publish-after-close"), ADMIN))
    reject(409, lambda: learning.submit(row["id"], answer(), ONE))
    # Another actual series locks at the exact deadline, not one tick after it.
    clock[0] = NOW
    another = publish(domain, request_id="create-deadline-series")
    clock[0] = NOW + timedelta(hours=2)
    reject(409, lambda: learning.submit(another["id"], answer("deadline-submit-01"), ONE))


def test_admin_idempotency_unknown_result_and_optimistic_version(domain):
    _, _, admin, _ = domain
    body = create_body()
    row, _ = admin.create(body, ADMIN)
    assert admin.create(body, ADMIN) == (row, False)
    reject(409, lambda: admin.create(create_body(title="同key不同内容"), ADMIN))
    data = AssignmentEdit(**{**row["definition"], "description": "人工改后的要求"}, request_id="save-draft-01", expected_version=row["edit_version"])
    saved = admin.edit(row["id"], data, ADMIN)
    published = admin.publication(row["id"], mutate(saved, "publish-saved-01"), ADMIN)
    # Retry returns the saved operation's exact snapshot, even after publication.
    assert admin.edit(row["id"], data, ADMIN) == saved
    reject(409, lambda: admin.edit(row["id"], AssignmentEdit(**row["definition"], request_id="stale-edit-01", expected_version=row["edit_version"]), ADMIN))
    clone = mutate(published, "clone-unknown-result")
    version, _ = admin.clone_version(row["id"], clone, ADMIN)
    assert admin.clone_version(row["id"], clone, ADMIN) == (version, False)


def test_concurrent_submit_original_key_and_series_constraint(domain):
    base, learning, _, _ = domain
    row = publish(domain)
    barrier = Barrier(2)
    def do_submit(key):
        barrier.wait()
        try:
            return learning.submit(row["id"], answer(key), ONE)[1]
        except HTTPException as exc:
            return exc.status_code
    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(do_submit, ["concurrent-answer-01", "concurrent-answer-02"]))
    assert results.count(True) == 1 and results.count(409) == 1
    with base.connection() as db:
        assert db.execute("SELECT count(*) FROM learning_submissions").fetchone()[0] == 1
        assert db.execute("SELECT count(*) FROM assignment_series_submissions").fetchone()[0] == 1


def test_legacy_no_class_assignment_and_database_rows_unchanged(domain):
    base, learning, admin, _ = domain
    with base.connection() as db:
        db.execute("INSERT INTO learning_assignments VALUES (?,?,?,?,?)", ("legacy", "CSIT881", "旧文本作业", "原要求", utc_text(NOW + timedelta(hours=1))))
    receipt, _ = learning.submit("legacy", answer(), ONE)
    with base.connection() as db:
        before = {name: [tuple(row) for row in db.execute(f"SELECT * FROM {name} ORDER BY 1")]
                  for name in ["learning_assignments", "learning_submissions", "account_permissions", "account_profiles"]}
    LearningStore(base)
    AssignmentStore(base)
    with base.connection() as db:
        after = {name: [tuple(row) for row in db.execute(f"SELECT * FROM {name} ORDER BY 1")] for name in before}
        assert len(db.execute("PRAGMA table_info(learning_assignments)").fetchall()) == 5
        assert len(db.execute("PRAGMA table_info(learning_submissions)").fetchall()) == 6
    assert before == after and learning.get_submission("legacy", ONE) == receipt
    assert admin.admin_get("legacy", ADMIN)["read_only"]
    assert admin.admin_list(ADMIN)["legacy_assignments"][0]["id"] == "legacy"
    assert "series_id" not in receipt


def test_series_constraint_cannot_be_bypassed_by_direct_insert(domain):
    base, learning, admin, _ = domain
    row = publish(domain)
    learning.submit(row["id"], answer(), ONE)
    second, _ = admin.clone_version(row["id"], mutate(row, "series-trigger-version"), ADMIN)
    with base.connection() as db:
        with pytest.raises(sqlite3.IntegrityError):
            db.execute("INSERT INTO learning_submissions VALUES (?,?,?,?,?,?)", ("manual-second", ONE, second["id"], "manual-second-key", "第二提交", utc_text(NOW)))
        assert db.execute("SELECT count(*) FROM learning_submissions").fetchone()[0] == 1


def test_strict_text_dates_and_extra_fields():
    for changes in [dict(description=""), dict(description="a\x00b"), dict(open_at="2026-10-13T10:00:00"),
                    dict(close_at=utc_text(NOW - timedelta(days=2))), dict(class_ids=["a", "a"]), dict(role="staff")]:
        with pytest.raises(ValidationError):
            create_body(**changes)


def test_concurrent_original_key_returns_one_receipt(domain):
    base, learning, _, _ = domain
    row = publish(domain)
    barrier = Barrier(2)
    def do_submit(_):
        barrier.wait()
        return learning.submit(row["id"], answer(), ONE)
    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(do_submit, range(2)))
    assert results[0][0] == results[1][0]
    assert sorted(result[1] for result in results) == [False, True]
    with base.connection() as db:
        assert db.execute("SELECT count(*) FROM learning_submissions").fetchone()[0] == 1


def test_version_filters_and_all_admin_state_survive_restart(domain):
    base, learning, admin, _ = domain
    row = publish(domain)
    submitted, _ = learning.submit(row["id"], answer(), ONE)
    successor, _ = admin.clone_version(row["id"], mutate(row, "restart-version-01"), ADMIN)
    successor = admin.edit(successor["id"], AssignmentEdit(**{**successor["definition"], "description": "管理员编辑保留"},
        expected_version=successor["edit_version"], request_id="restart-edit-01"), ADMIN)
    before = admin.admin_list(ADMIN)
    for _ in range(3):
        AssignmentStore(base)
        LearningStore(base)
    assert admin.admin_list(ADMIN) == before
    assert learning.get_submission(row["id"], ONE) == submitted
    assert [value["id"] for value in admin.admin_list(ADMIN, "CSIT881", "DEMO-2026-CS-1")["assignments"]] == [successor["id"], row["id"]]
    assert admin.admin_list(ADMIN, "CSIT999")["assignments"] == []


def test_permission_revoke_cannot_replay_admin_write(domain):
    base, _, admin, _ = domain
    body = create_body()
    row, _ = admin.create(body, ADMIN)
    with base.connection() as db:
        db.execute("DELETE FROM account_permissions WHERE account_id='admin'")
    reject(403, lambda: admin.create(body, ADMIN))
    reject(403, lambda: admin.admin_get(row["id"], ADMIN))


def test_actual_admin_api_create_freeze_and_read_only_submission(domain):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from backend.assignment_admin_api import register_assignment_routes
    _, learning, admin, _ = domain
    app = FastAPI()
    who = [ADMIN]
    def actor():
        return who[0]
    register_assignment_routes(app, admin, actor)
    with TestClient(app) as client:
        body = create_body().model_dump()
        response = client.post('/api/academic/assignments', json=body)
        assert response.status_code == 201
        row = response.json()
        assert client.post('/api/academic/assignments', json=body).status_code == 200
        assert {"assignments", "legacy_assignments", "courses", "classes", "links"} <= client.get('/api/academic/assignments').json().keys()
        mutation = mutate(row, "api-publish-01").model_dump()
        response = client.post(f'/api/academic/assignments/{row["id"]}/publish', json=mutation)
        assert response.status_code == 200
        published = response.json()
        assert client.get(f'/api/academic/assignments/{row["id"]}').json() == published
        receipt, _ = learning.submit(row["id"], answer(), ONE)
        submissions = client.get(f'/api/academic/assignments/{row["id"]}/submissions')
        assert submissions.status_code == 200
        assert submissions.json()["submissions"][0]["id"] == receipt["id"]
        who[0] = {"account_id": "staff", "role": "staff", "capabilities": ["academic_admin"]}
        for path in ['/api/academic/assignments', f'/api/academic/assignments/{row["id"]}', f'/api/academic/assignments/{row["id"]}/submissions']:
            assert client.get(path).status_code == 403
        assert client.post(f'/api/academic/assignments/{row["id"]}/close', json=mutate(published, "unauthorized-api-close").model_dump()).status_code == 403
