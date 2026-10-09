import sqlite3
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from backend.app import COOKIE, create_app
from backend.schemas import RepairCreate, Transition
from backend.store import RepairStore

GRANTS = {
    "test-student-one": {"id": "s1", "role": "student"},
    "test-student-two": {"id": "s2", "role": "student"},
    "test-staff": {"id": "f1", "role": "staff"},
}
PAYLOAD = dict(request_id="request-0001", device="空调", location="南湖 3 栋 512", description="空调不制冷了", phone="13800138000")


@pytest.fixture
def environment(tmp_path):
    path = tmp_path / "test.sqlite3"
    app = create_app(path, GRANTS, testing=True)
    with TestClient(app) as client:
        yield client, path


def login(client, role="student-one"):
    response = client.post("/api/demo/session", json={"code": "test-" + role})
    assert response.status_code == 200
    return response


def create(client, **overrides):
    return client.post("/api/repairs", json={**PAYLOAD, **overrides})


def move(client, repair_id, expected="pending", target="working", note="工作人员已受理"):
    return client.post(f"/api/repairs/{repair_id}/transitions", json=dict(expected_status=expected, status=target, note=note))


def test_create_retry_and_key_conflict(environment):
    client, path = environment
    login(client)
    created = create(client)
    assert created.status_code == 201
    record = created.json()
    assert record["status"] == "pending" and record["student_id"] == "s1"
    assert record["created_at"].endswith("Z") and len(record["history"]) == 1
    assert create(client).status_code == 200
    assert create(client).json() == record
    assert create(client, phone="13800138001").status_code == 409
    assert create(client, request_id="request-0002").status_code == 409
    assert len(client.get("/api/repairs").json()) == 1
    with sqlite3.connect(path) as db:
        assert db.execute("SELECT COUNT(*) FROM repair_history").fetchone()[0] == 1
        with pytest.raises(sqlite3.IntegrityError):
            db.execute("INSERT INTO repairs SELECT 'duplicate', student_id,request_id,payload,device,location,description,phone,status,created_at,updated_at FROM repairs")


def test_staff_student_restart_and_stale(environment):
    client, path = environment
    login(client)
    record = create(client).json()
    rid = record["id"]
    assert move(client, rid).status_code == 403
    login(client, "staff")
    assert create(client).status_code == 403
    assert move(client, rid, target="done").status_code == 409
    assert move(client, rid, note=" ").status_code == 422
    assert move(client, rid).json()["status"] == "working"
    assert move(client, rid).status_code == 409
    assert move(client, rid, "working", "done", "维修已完成").json()["status"] == "done"
    assert move(client, rid, "done", "working").status_code == 409
    assert create_app(path, GRANTS, testing=True)
    with TestClient(create_app(path, GRANTS, testing=True)) as restarted:
        assert restarted.get(f"/api/repairs/{rid}").status_code == 401
        login(restarted)
        final = restarted.get(f"/api/repairs/{rid}").json()
        assert final["status"] == "done"
        assert [h["to_status"] for h in final["history"]] == ["pending", "working", "done"]
        assert [h["actor_id"] for h in final["history"]] == ["s1", "f1", "f1"]
        assert all(h["occurred_at"].endswith("Z") for h in final["history"])


def test_role_and_record_ownership(environment):
    client, _ = environment
    assert client.get("/api/repairs").status_code == 401
    assert create(client).status_code == 401
    login(client)
    rid = create(client).json()["id"]
    login(client, "student-two")
    assert client.get("/api/repairs").json() == []
    assert client.get(f"/api/repairs/{rid}").status_code == 404
    assert move(client, rid).status_code == 403
    # Same request_id belongs to another student and may be independently used.
    assert create(client).status_code == 201
    login(client, "staff")
    assert len(client.get("/api/repairs").json()) == 2
    assert client.get("/api/repairs/missing").status_code == 404


@pytest.mark.parametrize("overrides", [
    {"device":"教室"}, {"location":"教室 3 栋 512"}, {"location":"南湖"},
    {"description":"短"}, {"description":"    "}, {"phone":"123"},
    {"description":"x" * 501}, {"student_id":"s2"}, {"status":"done"},
    {"request_id":"bad"}, {"request_id":"with spaces"}, {"phone":13800138000},
])
def test_server_validation_has_no_side_effect(environment, overrides):
    client, _ = environment
    login(client)
    assert create(client, **overrides).status_code == 422
    assert client.get("/api/repairs").json() == []


def test_session_rotation_logout_and_origin(environment):
    client, _ = environment
    assert client.post("/api/demo/session", json={"code":"invalid"}).status_code == 401
    response = login(client)
    cookie = response.headers["set-cookie"].lower()
    assert "httponly" in cookie and "samesite=strict" in cookie and "path=/api" in cookie
    old = client.cookies.get(COOKIE)
    login(client, "staff")
    with TestClient(create_app(environment[1], GRANTS, testing=True)) as isolated:
        isolated.cookies.set(COOKIE, old)
        assert isolated.get("/api/repairs").status_code == 401
    client.cookies.set(COOKIE, old, domain="testserver.local", path="/api")
    assert client.get("/api/repairs").status_code == 401
    login(client)
    assert client.post("/api/repairs", json=PAYLOAD, headers={"Origin":"https://evil.example"}).status_code == 403
    assert client.post("/api/repairs", json=PAYLOAD, headers={"Sec-Fetch-Site":"cross-site"}).status_code == 403
    assert client.post("/api/repairs", content="device=空调", headers={"Content-Type":"text/plain"}).status_code == 415
    assert client.get("/api/repairs", headers={"Host":"evil.example"}).status_code == 400
    assert client.post("/api/demo/logout", json={}).status_code == 200
    assert client.get("/api/repairs").status_code == 401


def test_concurrent_creates_and_transitions(tmp_path):
    store = RepairStore(tmp_path / "concurrent.sqlite3")
    student, staff = GRANTS["test-student-one"], GRANTS["test-staff"]
    data = RepairCreate(**PAYLOAD)
    with ThreadPoolExecutor(max_workers=4) as pool:
        results = list(pool.map(lambda _: store.create(data, student), range(8)))
    assert len({r[0]["id"] for r in results}) == 1
    assert sum(r[1] for r in results) == 1
    rid = results[0][0]["id"]

    def update(_):
        try:
            store.transition(rid, Transition(expected_status="pending", status="working", note="并发受理"), staff)
            return 200
        except HTTPException as error:
            return error.status_code

    with ThreadPoolExecutor(max_workers=4) as pool:
        statuses = list(pool.map(update, range(4)))
    assert statuses.count(200) == 1 and statuses.count(409) == 3
    assert len(store.get(rid, staff)["history"]) == 2


@pytest.mark.parametrize("operation", ["create", "transition"])
def test_history_failure_rolls_back_entire_transaction(tmp_path, operation):
    path = tmp_path / "rollback.sqlite3"
    store = RepairStore(path)
    student, staff = GRANTS["test-student-one"], GRANTS["test-staff"]
    data = RepairCreate(**PAYLOAD)
    before = store.create(data, student)[0] if operation == "transition" else None
    with store.connection() as db:
        db.execute("CREATE TRIGGER fail_history BEFORE INSERT ON repair_history BEGIN SELECT RAISE(ABORT,'injected history failure'); END")
    with pytest.raises(sqlite3.IntegrityError):
        if operation == "create":
            store.create(data, student)
        else:
            store.transition(before["id"], Transition(expected_status="pending", status="working", note="受理"), staff)
    if before:
        assert store.get(before["id"], staff) == before
    else:
        assert store.list(student) == []
    with store.connection() as db:
        db.execute("DROP TRIGGER fail_history")
    if not before:
        assert store.create(data, student)[1] is True


def test_static_frontend_and_scope(environment):
    client, _ = environment
    assert client.get("/").status_code == 200
    assert client.get("/repair-pilot.js").status_code == 200
    assert client.get("/api/bookings").status_code == 404
    assert client.get("/backend/app.py").status_code == 404


def test_login_rate_limit(environment):
    client, _ = environment
    for _ in range(20):
        assert client.post("/api/demo/session", json={"code":"incorrect"}).status_code == 401
    assert client.post("/api/demo/session", json={"code":"incorrect"}).status_code == 429


@pytest.mark.parametrize("code", ["学生演示码", "🔑invalid"])
def test_non_ascii_invalid_demo_codes_are_rejected(environment, code):
    client, _ = environment
    assert client.post("/api/demo/session", json={"code":code}).status_code == 401
    assert client.get("/api/repairs").status_code == 401
    login(client)
    assert client.get("/api/repairs").status_code == 200
