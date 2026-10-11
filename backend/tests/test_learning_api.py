"""Formal learning HTTP slice with real Auth/CSRF and isolated synthetic accounts."""
import secrets
import shutil
import sqlite3
from datetime import datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from backend.app import create_app
from backend.auth import AUTH_COOKIE
from backend.auth_config import AuthSettings
from backend.learning import BEIJING, LearningStore
from backend.repair_ai import CompatibleProvider, RepairParser
from backend.store import RepairStore

NOW = datetime(2026, 10, 11, 23, 59, 59, tzinfo=BEIJING)
ASSIGNMENT = "assignment-db-01"
BODY = {"request_id": "learning-http-request", "text": "合成作业提交文本"}


class Clock:
    def __init__(self):
        self.moment = NOW

    def __call__(self):
        return self.moment


class GeneratedPasswords(dict):
    def __repr__(self):
        return "<generated synthetic passwords redacted>"


@pytest.fixture(scope="module")
def api_seed(tmp_path_factory):
    path = tmp_path_factory.mktemp("learning-http-seed") / "seed.sqlite3"
    passwords = GeneratedPasswords({name: secrets.token_urlsafe(24) for name in ("studentone", "studenttwo", "staff")})
    settings = AuthSettings.model_validate({"bootstrap_development_accounts": True, "accounts": [
        {"username": name, "display_name": name, "role": "staff" if name == "staff" else "student", "password": password,
         **({"legacy_student_id": "legacy-learning-http"} if name == "studentone" else {})}
        for name, password in passwords.items()
    ]})
    create_app(path, testing=True, auth_settings=settings, repair_parser=RepairParser(CompatibleProvider()), learning_clock=Clock())
    return path, passwords


@pytest.fixture
def api_environment(tmp_path, api_seed):
    path = tmp_path / "learning-api.sqlite3"
    shutil.copy2(api_seed[0], path)
    clock = Clock()
    app = create_app(path, testing=True, auth_settings=AuthSettings(),
                     repair_parser=RepairParser(CompatibleProvider()), learning_clock=clock)
    with TestClient(app) as client:
        yield client, path, clock, api_seed[1]


def login(client, passwords, name="studentone"):
    response = client.post("/api/auth/login", json={"username": name, "password": passwords[name]},
                           headers={"X-SmartCampus-Client": "web"})
    assert response.status_code == 200
    client.headers["X-CSRF-Token"] = response.json()["csrf_token"]
    return response.json()


@pytest.mark.parametrize("path", [
    "/api/learning/courses", "/api/learning/courses/course-db", "/api/learning/assignments",
    f"/api/learning/assignments/{ASSIGNMENT}", f"/api/learning/assignments/{ASSIGNMENT}/submission",
    "/api/learning/schedule",
])
def test_learning_read_endpoints_require_student_auth(api_environment, path):
    client, _, _, passwords = api_environment
    assert client.get(path).status_code == 401
    login(client, passwords, "staff")
    assert client.get(path).status_code == 403


def test_http_student_course_assignment_receipt_and_restart(api_environment):
    client, path, clock, passwords = api_environment
    identity = login(client, passwords)
    assert identity["account_id"] != identity["id"]
    courses = client.get("/api/learning/courses")
    assert courses.status_code == 200 and len(courses.json()) == 2
    assert "no-store" in courses.headers["cache-control"]
    detail = client.get("/api/learning/courses/course-db")
    assert detail.status_code == 200 and detail.json()["sessions"] and detail.json()["assignments"]
    assert client.get(f"/api/learning/assignments/{ASSIGNMENT}/submission").json() is None
    assert client.get("/api/learning/assignments").status_code == 200
    assert ASSIGNMENT in {row["id"] for row in client.get("/api/learning/schedule").json()["upcoming_assignments"]}
    original = '<b>用户原文 & "引号"</b>\nalert("不执行") 😀'
    response = client.post(f"/api/learning/assignments/{ASSIGNMENT}/submissions", json={**BODY, "text": original})
    assert response.status_code == 201
    receipt = response.json()
    assert receipt["student_id"] == identity["account_id"] and receipt["text"] == original
    assert client.get(f"/api/learning/assignments/{ASSIGNMENT}/submission").json() == receipt
    assignment = client.get(f"/api/learning/assignments/{ASSIGNMENT}").json()
    assert assignment["status"] == "submitted" and assignment["submission"] == receipt
    assert ASSIGNMENT not in {row["id"] for row in client.get("/api/learning/schedule").json()["upcoming_assignments"]}
    second = TestClient(create_app(path, testing=True, auth_settings=AuthSettings(),
                                   repair_parser=RepairParser(CompatibleProvider()), learning_clock=clock))
    try:
        second.cookies.set(AUTH_COOKIE, client.cookies.get(AUTH_COOKIE))
        assert second.get("/api/auth/session").status_code == 200
        assert second.get(f"/api/learning/assignments/{ASSIGNMENT}/submission").json() == receipt
    finally:
        second.close()


def test_http_submit_auth_role_csrf_origin_and_identity_boundary(api_environment):
    client, path, _, passwords = api_environment
    endpoint = f"/api/learning/assignments/{ASSIGNMENT}/submissions"
    assert client.post(endpoint, json=BODY).status_code == 401
    login(client, passwords, "staff")
    assert client.post(endpoint, json=BODY).status_code == 403
    login(client, passwords)
    csrf = client.headers.pop("X-CSRF-Token")
    assert client.post(endpoint, json=BODY).status_code == 403
    client.headers["X-CSRF-Token"] = csrf
    assert client.post(endpoint, json=BODY, headers={"Origin": "https://foreign.invalid"}).status_code == 403
    assert client.post(endpoint, json={**BODY, "student_id": "other"}).status_code == 422
    assert client.post(endpoint, json={**BODY, "text": "\n\t "}).status_code == 422
    assert client.post(endpoint, json={**BODY, "text": "x" * 5001}).status_code == 422
    assert client.post(endpoint, json={**BODY, "text": 42}).status_code == 422
    assert client.post(endpoint, json={**BODY, "text": "answer\x00hidden"}).status_code == 422
    with sqlite3.connect(path) as db:
        assert db.execute("SELECT COUNT(*) FROM learning_submissions").fetchone()[0] == 0


def test_http_cross_course_and_student_receipt_isolation(api_environment):
    client, _, _, passwords = api_environment
    first = login(client, passwords)
    assert client.get("/api/learning/courses/course-ux").status_code == 404
    assert client.get("/api/learning/assignments/assignment-ux-01").status_code == 404
    assert client.post("/api/learning/assignments/assignment-ux-01/submissions", json=BODY).status_code == 404
    receipt = client.post(f"/api/learning/assignments/{ASSIGNMENT}/submissions", json=BODY).json()
    second = login(client, passwords, "studenttwo")
    assert client.get(f"/api/learning/assignments/{ASSIGNMENT}/submission").json() is None
    assert client.get(f"/api/learning/assignments/{ASSIGNMENT}").json()["status"] == "pending"
    assert client.get("/api/learning/courses/course-systems").status_code == 404
    other = client.post(f"/api/learning/assignments/{ASSIGNMENT}/submissions", json=BODY)
    assert other.status_code == 201 and other.json()["id"] != receipt["id"]
    assert receipt["student_id"] == first["account_id"] and other.json()["student_id"] == second["account_id"]
    login(client, passwords)
    assert client.get(f"/api/learning/assignments/{ASSIGNMENT}/submission").json() == receipt


def test_http_exact_replay_deadline_and_no_resubmit(api_environment):
    client, path, clock, passwords = api_environment
    login(client, passwords)
    endpoint = f"/api/learning/assignments/{ASSIGNMENT}/submissions"
    original = client.post(endpoint, json=BODY)
    assert original.status_code == 201
    assert client.post(endpoint, json=BODY).status_code == 200
    assert client.post(endpoint, json={**BODY, "text": "不同内容"}).status_code == 409
    assert client.post(endpoint, json={**BODY, "request_id": "learning-http-new-key"}).status_code == 409
    clock.moment += timedelta(days=8)
    replay = client.post(endpoint, json=BODY)
    assert replay.status_code == 200 and replay.json() == original.json()
    assert client.post("/api/learning/assignments/assignment-systems-01/submissions", json=BODY).status_code == 409
    assert client.post("/api/learning/assignments/assignment-systems-01/submissions",
                       json={**BODY, "request_id": "learning-http-expired"}).status_code == 409
    with sqlite3.connect(path) as db:
        assert db.execute("SELECT COUNT(*) FROM learning_submissions").fetchone()[0] == 1
