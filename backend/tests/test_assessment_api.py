"""Actual Auth cookies/CSRF and owned quiz routes in isolated temporary databases."""
import shutil
from datetime import timedelta

import pytest
from fastapi.responses import JSONResponse
from fastapi.testclient import TestClient

from backend.app import create_app
from backend.auth import AUTH_COOKIE
from backend.auth_config import AuthSettings
from backend.grading import GradingStore
from backend.learning import utc_text
from backend.store import RepairStore
from backend.tests.test_assessment import definition, NOW
from backend.tests.test_grading import FreeProvider

TEST_PASSWORD = "Quiz-synthetic-test-2026!"


@pytest.fixture(scope="module")
def api_seed(tmp_path_factory):
    path = tmp_path_factory.mktemp("assessment-api-seed") / "seed.sqlite3"
    settings = AuthSettings(bootstrap_development_accounts=True, academic_admin_usernames=["quizadmin"],
                            accounts=[dict(username=name, display_name=name, role=role, password=TEST_PASSWORD)
                                      for name, role in [("quizadmin", "staff"), ("studentone", "student"), ("studenttwo", "student"), ("plainstaff", "staff")]])
    app = create_app(path, testing=True, auth_settings=settings, learning_clock=lambda: NOW)
    with RepairStore(path).connection() as db:
        db.execute("UPDATE account_profiles SET class_id='DEMO-2026-CS-1' WHERE account_id=(SELECT id FROM auth_accounts WHERE username='studentone')")
        db.execute("UPDATE account_profiles SET class_id='DEMO-2026-CS-2' WHERE account_id=(SELECT id FROM auth_accounts WHERE username='studenttwo')")
    return path


@pytest.fixture
def api(tmp_path, api_seed):
    path = tmp_path / "quiz-api.sqlite3"
    shutil.copy2(api_seed, path)
    clock = [NOW]
    provider = FreeProvider()
    app = create_app(path, testing=True, auth_settings=AuthSettings(), learning_clock=lambda: clock[0], grading_provider=provider)
    app.state.assessment_test_path = path
    return app, TestClient(app), clock, provider


def login(client, name):
    result = client.post("/api/auth/login", json=dict(username=name, password=TEST_PASSWORD), headers={"X-SmartCampus-Client": "web"})
    assert result.status_code == 200
    client.headers["X-CSRF-Token"] = result.json()["csrf_token"]
    return result.json()


def create_publish(client):
    login(client, "quizadmin")
    created = client.post("/api/academic/assessments", json=definition().model_dump())
    assert created.status_code == 201
    row = created.json()
    result = client.post(f"/api/academic/assessments/{row['id']}/publish", json={"expected_version": row["edit_version"]})
    assert result.status_code == 200
    return result.json()


def test_actual_auth_csrf_and_no_default_staff_admin(api):
    _, client, _, _ = api
    assert client.get("/api/assessments").status_code == 401
    assert client.post("/api/academic/assessments", json=definition().model_dump()).status_code == 401
    login(client, "plainstaff")
    assert client.get("/api/academic/assessments").status_code == 403
    assert client.post("/api/academic/assessments", json=definition().model_dump()).status_code == 403
    assert client.get("/api/assessments").status_code == 403
    login(client, "studentone")
    assert client.get("/api/academic/assessment-attempts").status_code == 403
    client.headers.pop("X-CSRF-Token")
    assert client.post("/api/assessments/QZ-DEMO-DATA-01/attempts", json={"request_id": "start-api-001"}).status_code == 403
    assert client.put("/api/assessment-attempts/anything/draft", json={"expected_version": 1, "answers": {}}).status_code == 403
    login(client, "quizadmin")
    assert client.post("/api/academic/assessments", json=definition().model_dump(), headers={"Origin": "https://outside.invalid"}).status_code == 403


def test_api_create_publish_start_save_unknown_submit_review_release_restart(api):
    app, client, clock, provider = api
    row = create_publish(client)
    # No question/rubric leakage before an explicit start.
    login(client, "studentone")
    summary = client.get(f"/api/assessments/{row['id']}").json()
    assert "questions" not in summary
    started = client.post(f"/api/assessments/{row['id']}/attempts", json={"request_id": "start-api-001"})
    assert started.status_code == 201
    attempt = started.json()
    assert "correct_answers" not in str(attempt)
    saved = client.post(f"/api/assessment-attempts/{attempt['id']}/draft", json={"expected_version": 1, "answers": {"q3": "真实持久化草稿"}})
    assert saved.status_code == 200 and saved.json()["draft_version"] == 2
    # New app/connection with the same cookie restores first start and saved answers.
    restarted = TestClient(create_app(app.state.assessment_test_path, testing=True, auth_settings=AuthSettings(), assessment_clock=lambda: clock[0]))
    restarted.cookies.set(AUTH_COOKIE, client.cookies.get(AUTH_COOKIE))
    restored = restarted.get(f"/api/assessment-attempts/{attempt['id']}").json()
    assert restored["started_at"] == attempt["started_at"] and restored["answers"] == {"q3": "真实持久化草稿"}
    # One controlled lost response after the real transaction commits.
    dropped = [False]
    path = f"/api/assessment-attempts/{attempt['id']}/submissions"
    # Isolated test harness only; rebuild its stack with one-shot transport fault.
    app.middleware_stack = None
    @app.middleware("http")
    async def drop_once(request, call_next):
        response = await call_next(request)
        if request.url.path == path and not dropped[0] and response.status_code == 201:
            dropped[0] = True
            return JSONResponse({"detail": "synthetic response loss after commit"}, status_code=503)
        return response
    client2 = TestClient(app)
    client2.cookies.set(AUTH_COOKIE, client.cookies.get(AUTH_COOKIE))
    client2.headers.update(client.headers)
    request = {"request_id": "final-api-001", "expected_version": 2, "answers": {"q1": "a", "q2": ["a", "b"], "q3": "请求标识，唯一约束"}}
    assert client2.post(path, json=request).status_code == 503
    clock[0] += timedelta(hours=2)
    replay = client2.post(path, json=request)
    assert replay.status_code == 200 and replay.json()["status"] == "submitted"
    assert replay.json()["result"] is None
    login(client2, "studenttwo")
    assert client2.get(f"/api/assessment-attempts/{attempt['id']}").status_code == 404
    login(client2, "quizadmin")
    admin = client2.get(f"/api/academic/assessment-attempts/{attempt['id']}").json()
    assert admin["student_name"] == "studentone" and admin["student_number"].startswith("DEMO")
    reference = client2.post(f"/api/academic/assessment-attempts/{attempt['id']}/ai-reference", json={"expected_version": admin["review_version"], "request_id": "grade-api-001"})
    assert reference.status_code == 200 and provider.calls == 1
    reviewed = client2.post(f"/api/academic/assessment-attempts/{attempt['id']}/review", json={"expected_version": reference.json()["review_version"], "scores": {"q3": 42}, "feedback": {"q3": "人工复核"}})
    assert reviewed.status_code == 200
    released = client2.post(f"/api/academic/assessment-attempts/{attempt['id']}/publish-result", json={"expected_version": reviewed.json()["review_version"]})
    assert released.status_code == 200
    login(client2, "studentone")
    result = client2.get(f"/api/assessment-attempts/{attempt['id']}").json()
    assert result["result"]["total_score"] == 92 and result["review_status"] == "published"
    assert "rubric" not in str(result) and "correct_answers" not in str(result)


def test_api_extra_fields_prohibited_and_versions_copy(api):
    _, client, _, _ = api
    row = create_publish(client)
    copied = client.post(f"/api/academic/assessments/{row['id']}/versions", json={"expected_version": row["edit_version"], "request_id": "version-api-001"})
    assert copied.status_code == 201 and copied.json()["version"] == 2
    assert client.get(f"/api/academic/assessments/{copied.json()['id']}").status_code == 200
    login(client, "studentone")
    response = client.post(f"/api/assessments/{row['id']}/attempts", json={"request_id": "start-api-001", "student_id": "someoneelse"})
    assert response.status_code == 422
    response = client.post(f"/api/assessments/{row['id']}/attempts", json={"request_id": "start-api-001", "effective_deadline": utc_text(NOW+timedelta(days=1))})
    assert response.status_code == 422
