"""Real Auth Lite and temporary SQLite; no private config, provider calls or user data."""
import secrets
import shutil
import sqlite3
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from threading import Barrier

import pytest
from fastapi.testclient import TestClient

from backend.app import create_app
from backend.auth import AUTH_COOKIE
from backend.auth_config import AuthSettings
from backend.booking import BEIJING, BookingCreate, BookingStore
from backend.repair_ai import CompatibleProvider, RepairParser
from backend.schemas import RepairCreate
from backend.store import RepairStore

NOW = datetime(2026, 10, 10, 7, 59, 59, tzinfo=BEIJING)
START = "2026-10-10T00:00:00Z"  # 08:00 Beijing
PAYLOAD = {"request_id": "booking-test-0001", "resource_id": "badminton-1", "start_at": START}


class Clock:
    def __init__(self, value=NOW):
        self.value = value

    def __call__(self):
        return self.value


class GeneratedPasswords(dict):
    def __repr__(self):
        return "<generated synthetic passwords redacted>"


def offline_app(path, clock, settings=None):
    return create_app(path, testing=True, auth_settings=settings or AuthSettings(),
                      repair_parser=RepairParser(CompatibleProvider()), booking_clock=clock)


@pytest.fixture(scope="module")
def seed(tmp_path_factory):
    path = tmp_path_factory.mktemp("booking-seed") / "seed.sqlite3"
    passwords = GeneratedPasswords({name: secrets.token_urlsafe(24) for name in ("studentone", "studenttwo", "staff")})
    settings = AuthSettings.model_validate({"bootstrap_development_accounts": True, "accounts": [
        {"username": name, "display_name": name, "role": "staff" if name == "staff" else "student", "password": password}
        for name, password in passwords.items()
    ]})
    offline_app(path, Clock(), settings)
    # These legacy policy tests use explicitly verified synthetic venues. The
    # new compatibility defaults intentionally cannot accept fresh bookings.
    with sqlite3.connect(path) as db:
        db.execute("UPDATE resources SET verified=1,location='合成已核对地点',version=version+1 WHERE id IN ('badminton-1','discussion-1')")
    return path, passwords


@pytest.fixture
def environment(tmp_path, seed):
    path = tmp_path / "booking.sqlite3"
    shutil.copy2(seed[0], path)
    clock = Clock()
    app = offline_app(path, clock)
    with TestClient(app) as client:
        yield client, path, clock, seed[1], app


def login(client, passwords, username="studentone"):
    response = client.post("/api/auth/login", json={"username": username, "password": passwords[username]},
                           headers={"X-SmartCampus-Client": "web"})
    assert response.status_code == 200
    client.headers["X-CSRF-Token"] = response.json()["csrf_token"]
    return response.json()


def create(client, **changes):
    return client.post("/api/bookings", json={**PAYLOAD, **changes})


def test_two_resources_slots_and_auth_boundary(environment):
    client, _, _, passwords, _ = environment
    assert client.get("/api/booking-resources").status_code == 401
    assert client.get("/api/booking-resources/badminton-1/slots?date=2026-10-10").status_code == 401
    assert client.get("/api/bookings").status_code == 401
    assert create(client).status_code == 401
    login(client, passwords)
    resources = client.get("/api/booking-resources").json()
    assert [{k: r[k] for k in ('id', 'name', 'kind')} for r in resources] == [
        {"id": "badminton-1", "name": "羽毛球场", "kind": "badminton"},
        {"id": "discussion-1", "name": "讨论室", "kind": "discussion"}]
    assert all(r['code'] and r['location'] and r['name_en'] for r in resources)
    data = client.get("/api/booking-resources/badminton-1/slots?date=2026-10-10").json()
    assert data["timezone"] == "Asia/Shanghai"
    assert data["today"] == "2026-10-10" and data["last_date"] == "2026-10-16"
    assert len(data["slots"]) == 14
    assert data["slots"][0] == {"start_at": START, "end_at": "2026-10-10T01:00:00Z", "available": True, "past": False}
    assert data["slots"][-1]["start_at"] == "2026-10-10T13:00:00Z"
    assert data["slots"][-1]["end_at"] == "2026-10-10T14:00:00Z"
    login(client, passwords, "staff")
    assert client.get("/api/booking-resources").status_code == 200
    assert client.get("/api/booking-resources/discussion-1/slots?date=2026-10-10").status_code == 200
    assert create(client).status_code == 403
    assert client.get("/api/bookings").status_code == 403
    assert client.get("/api/bookings/unknown").status_code == 403
    assert client.post("/api/bookings/unknown/cancel", json={}).status_code == 403


def test_booking_cancel_release_replay_and_owner_isolation(environment):
    client, path, clock, passwords, _ = environment
    owner = login(client, passwords)["id"]
    first = create(client)
    assert first.status_code == 201
    record = first.json()
    booking_id = record["id"]
    assert record["student_id"] == owner and record["status"] == "confirmed"
    assert record["start_at"] == START and record["end_at"] == "2026-10-10T01:00:00Z"
    assert record["created_at"].endswith("Z") and record["cancelled_at"] is None
    assert "payload" not in record
    assert create(client).status_code == 200
    assert create(client, start_at="2026-10-10T08:00:00+08:00").json()["id"] == booking_id
    assert create(client, resource_id="discussion-1").status_code == 409
    assert create(client, request_id="booking-duplicate").status_code == 409
    assert len(client.get("/api/bookings").json()) == 1
    occupied = client.get("/api/booking-resources/badminton-1/slots?date=2026-10-10").json()["slots"][0]
    assert not occupied["available"] and not occupied["past"]
    assert client.get(f"/api/bookings/{booking_id}").json()["id"] == booking_id
    login(client, passwords, "studenttwo")
    assert client.get("/api/bookings").json() == []
    assert client.get(f"/api/bookings/{booking_id}").status_code == 404
    assert client.post(f"/api/bookings/{booking_id}/cancel", json={}).status_code == 404
    assert create(client).status_code == 409
    # The other resource is independent, even with the same request_id for another student.
    assert create(client, resource_id="discussion-1").status_code == 201
    login(client, passwords)
    cancelled = client.post(f"/api/bookings/{booking_id}/cancel", json={})
    assert cancelled.status_code == 200 and cancelled.json()["status"] == "cancelled"
    assert cancelled.json()["cancelled_at"].endswith("Z")
    repeated = client.post(f"/api/bookings/{booking_id}/cancel", json={})
    assert repeated.json() == cancelled.json()
    assert create(client).json() == cancelled.json()
    assert client.get("/api/booking-resources/badminton-1/slots?date=2026-10-10").json()["slots"][0]["available"]
    replacement = create(client, request_id="booking-new-request")
    assert replacement.status_code == 201 and replacement.json()["id"] != booking_id
    assert create(client).json()["status"] == "cancelled"
    clock.value += timedelta(days=8)
    assert create(client).status_code == 200  # old-key replay must bypass the now-expired window
    assert create(client).json()["status"] == "cancelled"
    assert client.post(f"/api/bookings/{booking_id}/cancel", json={}).json() == cancelled.json()
    assert create(client, request_id="booking-expired-new").status_code == 422
    with sqlite3.connect(path) as db:
        assert db.execute("SELECT COUNT(*) FROM bookings").fetchone()[0] == 3
        assert db.execute("SELECT COUNT(*) FROM bookings WHERE resource_id='badminton-1' AND status='confirmed'").fetchone()[0] == 1


@pytest.mark.parametrize("delta, expected", [(-1, 201), (0, 409), (1, 409)])
def test_start_boundary_inclusive_rejection(environment, delta, expected):
    client, _, clock, passwords, _ = environment
    clock.value = datetime(2026, 10, 10, 8, tzinfo=BEIJING) + timedelta(seconds=delta)
    login(client, passwords)
    assert create(client).status_code == expected
    slot = client.get("/api/booking-resources/badminton-1/slots?date=2026-10-10").json()["slots"][0]
    assert slot["past"] == (delta >= 0)


def test_cancel_started_rejected_but_repeat_cancel_allowed(environment):
    client, _, clock, passwords, _ = environment
    login(client, passwords)
    first = create(client).json()
    second = create(client, request_id="booking-second-id", resource_id="discussion-1").json()
    assert client.post(f"/api/bookings/{second['id']}/cancel", json={}).status_code == 200
    clock.value = datetime(2026, 10, 10, 8, tzinfo=BEIJING)
    assert client.post(f"/api/bookings/{first['id']}/cancel", json={}).status_code == 409
    assert client.get(f"/api/bookings/{first['id']}").json()["status"] == "confirmed"
    assert client.post(f"/api/bookings/{second['id']}/cancel", json={}).status_code == 200
    assert create(client, resource_id="discussion-1", request_id="booking-second-id").json()["status"] == "cancelled"


@pytest.mark.parametrize("changes", [
    {"resource_id": "unknown"}, {"student_id": "someone-else"}, {"status": "cancelled"},
    {"end_at": "2026-10-10T02:00:00Z"}, {"request_id": "short"},
    {"request_id": "bad request key"}, {"start_at": "2026-10-10T08:00:00"},
    {"start_at": "2026-10-10"}, {"start_at": "2026-10-10T00:30:00Z"},
    {"start_at": "2026-10-10T00:00:01Z"}, {"start_at": "2026-10-10T00:00:00.001Z"},
    {"start_at": "2026-10-10T00:00:00+25:00"}, {"start_at": "9999-12-31T23:00:00Z"},
    {"start_at": "2026-10-10T14:00:00Z"}, {"start_at": "2026-10-10T23:00:00+08:00"},
    {"start_at": "2026-10-09T00:00:00Z"}, {"start_at": "2026-10-17T00:00:00Z"},
    {"start_at": 123}, {"resource_id": 123},
])
def test_invalid_create_rejected_without_write(environment, changes):
    client, path, _, passwords, _ = environment
    login(client, passwords)
    assert create(client, **changes).status_code == 422
    with sqlite3.connect(path) as db:
        assert db.execute("SELECT COUNT(*) FROM bookings").fetchone()[0] == 0


@pytest.mark.parametrize("day", ["2026-10-09", "2026-10-17", "2026-02-30", "2026-1-10", "random"])
def test_invalid_slot_queries(environment, day):
    client, _, _, passwords, _ = environment
    login(client, passwords)
    assert client.get(f"/api/booking-resources/badminton-1/slots?date={day}").status_code == 422
    assert client.get("/api/booking-resources/unknown/slots?date=2026-10-10").status_code == 404


def test_beijing_midnight_window_and_last_slot(environment):
    client, _, clock, passwords, _ = environment
    login(client, passwords)
    clock.value = datetime(2026, 10, 10, 15, 59, 59, tzinfo=timezone.utc)
    assert client.get("/api/booking-resources/badminton-1/slots?date=2026-10-10").json()["today"] == "2026-10-10"
    assert create(client, start_at="2026-10-16T13:00:00Z").status_code == 201
    assert create(client, request_id="booking-beyond-window", start_at="2026-10-17T00:00:00Z").status_code == 422
    clock.value += timedelta(seconds=1)
    assert client.get("/api/booking-resources/badminton-1/slots?date=2026-10-10").status_code == 422
    window = client.get("/api/booking-resources/badminton-1/slots?date=2026-10-11").json()
    assert window["today"] == "2026-10-11" and window["last_date"] == "2026-10-17"
    assert create(client, request_id="booking-new-day", start_at="2026-10-17T13:00:00Z").status_code == 201


def test_omitted_date_uses_server_beijing_day_across_midnight(environment):
    client, _, clock, passwords, _ = environment
    login(client, passwords)
    clock.value = datetime(2026, 10, 10, 15, 59, 59, tzinfo=timezone.utc)
    before = client.get("/api/booking-resources/badminton-1/slots")
    assert before.status_code == 200
    assert before.json()["date"] == before.json()["today"] == "2026-10-10"
    assert before.json()["last_date"] == "2026-10-16"
    assert all(slot["past"] for slot in before.json()["slots"])
    clock.value += timedelta(seconds=1)
    after = client.get("/api/booking-resources/badminton-1/slots")
    assert after.status_code == 200
    assert after.json()["date"] == after.json()["today"] == "2026-10-11"
    assert after.json()["last_date"] == "2026-10-17"
    assert after.json()["slots"][0]["start_at"] == "2026-10-11T00:00:00Z"
    assert all(not slot["past"] and slot["available"] for slot in after.json()["slots"])


def test_csrf_origin_and_cancel_body_boundary(environment):
    client, path, _, passwords, _ = environment
    login(client, passwords)
    csrf = client.headers.pop("X-CSRF-Token")
    assert create(client).status_code == 403
    client.headers["X-CSRF-Token"] = csrf
    assert client.post("/api/bookings", json=PAYLOAD, headers={"Origin": "https://external.invalid"}).status_code == 403
    record = create(client).json()
    assert client.post(f"/api/bookings/{record['id']}/cancel", json={"student_id": "other"}).status_code == 422
    client.headers.pop("X-CSRF-Token")
    assert client.post(f"/api/bookings/{record['id']}/cancel", json={}).status_code == 403
    with sqlite3.connect(path) as db:
        assert db.execute("SELECT status FROM bookings").fetchone()[0] == "confirmed"


def test_concurrent_http_students_only_one_wins(environment):
    _, path, _, passwords, app = environment
    clients = [TestClient(app), TestClient(app)]
    login(clients[0], passwords)
    login(clients[1], passwords, "studenttwo")
    barrier = Barrier(2)

    def compete(client):
        barrier.wait(timeout=5)
        return create(client).status_code

    try:
        with ThreadPoolExecutor(max_workers=2) as executor:
            futures = [executor.submit(compete, client) for client in clients]
            statuses = sorted(future.result(timeout=10) for future in futures)
        assert statuses == [201, 409]
        with sqlite3.connect(path) as db:
            assert db.execute("SELECT COUNT(*) FROM bookings WHERE status='confirmed'").fetchone()[0] == 1
    finally:
        for client in clients:
            client.close()


def test_concurrent_same_request_and_cancel_are_idempotent(environment):
    _, path, _, passwords, app = environment
    clients = [TestClient(app), TestClient(app)]
    for client in clients:
        login(client, passwords)
    barrier = Barrier(2)

    def submit(client):
        barrier.wait(timeout=5)
        response = create(client)
        return response.status_code, response.json()

    try:
        with ThreadPoolExecutor(max_workers=2) as executor:
            results = list(executor.map(submit, clients))
        assert sorted(status for status, _ in results) == [200, 201]
        booking_id = results[0][1]["id"]
        assert results[1][1]["id"] == booking_id
        barrier = Barrier(2)

        def cancel(client):
            barrier.wait(timeout=5)
            response = client.post(f"/api/bookings/{booking_id}/cancel", json={})
            return response.status_code, response.json()

        with ThreadPoolExecutor(max_workers=2) as executor:
            cancelled = list(executor.map(cancel, clients))
        assert cancelled[0] == cancelled[1]
        assert cancelled[0][0] == 200 and cancelled[0][1]["status"] == "cancelled"
        with sqlite3.connect(path) as db:
            assert db.execute("SELECT COUNT(*) FROM bookings").fetchone()[0] == 1
    finally:
        for client in clients:
            client.close()


def test_database_unique_constraint_independent_of_service(environment):
    client, path, _, passwords, _ = environment
    login(client, passwords)
    create(client)
    with sqlite3.connect(path) as db:
        with pytest.raises(sqlite3.IntegrityError):
            db.execute("""INSERT INTO bookings SELECT 'other-id','another-student','new-key',payload,
                       resource_id,start_at,end_at,status,created_at,cancelled_at FROM bookings LIMIT 1""")
        with pytest.raises(sqlite3.IntegrityError):
            db.execute("""INSERT INTO bookings SELECT 'other-id',student_id,request_id,payload,
                       'discussion-1',start_at,end_at,status,created_at,cancelled_at FROM bookings LIMIT 1""")


def test_restart_persistence_and_additive_schema_preserves_auth_m04(environment):
    client, path, clock, passwords, _ = environment
    owner = login(client, passwords)["id"]
    # Existing M04 work-order and history stay unchanged by booking create/cancel/restart.
    repair_store = RepairStore(path)
    repair = repair_store.create(RepairCreate(request_id="m04-before-booking", device="空调", location="4栋411",
                                             description="空调一直震动", phone="13800138000"),
                                 {"id": owner, "role": "student"})[0]

    def unchanged_rows():
        with sqlite3.connect(path) as db:
            return (db.execute("SELECT * FROM repairs").fetchall(), db.execute("SELECT * FROM repair_history").fetchall(),
                    db.execute("SELECT * FROM auth_accounts").fetchall(), db.execute("SELECT * FROM auth_sessions").fetchall(),
                    db.execute("PRAGMA user_version").fetchone())

    before = unchanged_rows()
    record = create(client).json()
    assert client.post(f"/api/bookings/{record['id']}/cancel", json={}).status_code == 200
    BookingStore(repair_store, clock)
    assert unchanged_rows() == before
    restarted = TestClient(offline_app(path, clock))
    try:
        restarted.cookies.set(AUTH_COOKIE, client.cookies.get(AUTH_COOKIE))
        restarted.headers["X-CSRF-Token"] = client.headers["X-CSRF-Token"]
        assert restarted.get("/api/auth/session").json()["id"] == owner
        assert restarted.get("/api/bookings").json()[0]["status"] == "cancelled"
        assert create(restarted).json()["id"] == record["id"]
        assert restarted.get(f"/api/repairs/{repair['id']}").json() == repair
        assert unchanged_rows() == before
    finally:
        restarted.close()
