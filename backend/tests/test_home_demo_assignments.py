"""HF-07 real SQLite isolation, bootstrap, restart and single-submit evidence."""
import secrets
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta

import pytest
from fastapi import HTTPException
from pydantic import ValidationError

from backend.academic import AcademicStore
from backend.auth import AuthStore
from backend.auth_config import AuthSettings
from backend.learning import BEIJING, LearningStore, SubmissionCreate, utc_time
from backend.learning_demo import ASSIGNMENTS, SOURCE_VERSION, initialize_home_demo_assignments
from backend.profile import ProfileStore
from backend.registration import RegistrationBody
from backend.store import RepairStore


NOW = datetime(2026, 10, 11, 12, tzinfo=BEIJING)


def local_settings():
    return AuthSettings.model_validate({"bootstrap_development_accounts": True, "accounts": [
        {"username": "seedlocal", "display_name": "本地合成", "role": "student", "password": secrets.token_urlsafe(24)}]})


@pytest.fixture
def domain(tmp_path):
    base = RepairStore(tmp_path / "home-demo.sqlite3")
    AuthStore(base, AuthSettings())
    clock = [NOW]
    learning = LearningStore(base, clock=lambda: clock[0])
    AcademicStore(base, clock=lambda: clock[0])
    profile = ProfileStore(base, tmp_path / "uploads")
    return base, learning, profile, clock


def register(profile, username, class_id):
    password = secrets.token_urlsafe(24)
    account, _ = profile.register(RegistrationBody(username=username, password=password,
        password_confirm=password, name="合成学生", gender="undisclosed", class_id=class_id,
        request_id="home-demo-registration-" + username))
    return account["account_id"]


def rows(base):
    with base.connection() as db:
        return [dict(row) for row in db.execute("SELECT * FROM learning_assignments ORDER BY id")]


@pytest.mark.parametrize("settings", [None, AuthSettings(), AuthSettings(environment="production")])
def test_seed_requires_explicit_local_bootstrap(domain, settings):
    base, learning, _, _ = domain
    assert initialize_home_demo_assignments(learning, settings) == 0
    assert rows(base) == []
    with base.connection() as db:
        assert not db.execute("SELECT 1 FROM sqlite_master WHERE name='home_learning_seed_ledger'").fetchone()


def test_programmatic_invalid_production_bootstrap_rejected(domain):
    base, learning, _, _ = domain
    settings = local_settings().model_copy(update={"environment": "production"})
    with pytest.raises(ValidationError):
        initialize_home_demo_assignments(learning, settings)
    assert rows(base) == []


def test_bound_to_actual_courses_register_submit_and_empty_classes(domain):
    base, learning, profile, _ = domain
    assert initialize_home_demo_assignments(learning, local_settings()) == 3
    first = register(profile, "learnerone", "DEMO-2026-CS-1")
    second = register(profile, "learnertwo", "DEMO-2026-CS-2")
    empty = register(profile, "emptyclass", "DEMO-2025-TE")
    assert len(learning.list_assignments(first)) == 3
    assert learning.list_assignments(empty) == []
    for assignment in learning.list_assignments(first):
        assert assignment["course_id"] in {row["id"] for row in learning.list_courses(first)}
        assert "合成演示" in assignment["title"] and "非原课表作业" in assignment["description"]
    aid = ASSIGNMENTS[0][0]
    body = SubmissionCreate(request_id="home-demo-submit-001", text="合成步骤：逐项比较并排序。")
    receipt, created = learning.submit(aid, body, first)
    assert created and receipt["text"] == body.text
    replay, created = learning.submit(aid, body, first)
    assert not created and replay == receipt
    assert learning.get_submission(aid, second) is None
    assert learning.get_assignment(aid, first)["status"] == "submitted"
    with pytest.raises(HTTPException) as caught:
        learning.get_assignment(aid, empty)
    assert caught.value.status_code == 404
    with base.connection() as db:
        sources = db.execute("SELECT * FROM home_learning_assignment_sources").fetchall()
        assert len(sources) == 3 and all(row["source_version"] == SOURCE_VERSION for row in sources)
        assert db.execute("SELECT COUNT(*) FROM learning_submissions").fetchone()[0] == 1


def test_restart_keeps_deadlines_edits_and_submitted_history(domain):
    base, learning, profile, clock = domain
    settings = local_settings()
    initialize_home_demo_assignments(learning, settings)
    student = register(profile, "learnerhistory", "DEMO-2026-CS-1")
    aid = ASSIGNMENTS[0][0]
    body = SubmissionCreate(request_id="home-demo-history-001", text="我的只读合成答案")
    receipt, _ = learning.submit(aid, body, student)
    with base.transaction() as db:
        db.execute("UPDATE learning_assignments SET description='管理员保留的演示要求' WHERE id=?", (aid,))
    before = rows(base)
    clock[0] += timedelta(days=30)
    restarted = LearningStore(RepairStore(base.path), clock=lambda: clock[0])
    assert initialize_home_demo_assignments(restarted, settings) == 0
    assert rows(base) == before
    assert restarted.get_submission(aid, student) == receipt
    replay, created = restarted.submit(aid, body, student)
    assert not created and replay == receipt  # original key can retry after deadline
    with pytest.raises(HTTPException) as caught:
        restarted.submit(ASSIGNMENTS[1][0], SubmissionCreate(request_id="late-new-request", text="迟到答案"), student)
    assert caught.value.status_code == 409


def test_partial_repair_uses_first_seed_clock_and_preserves_collision(domain):
    base, learning, _, clock = domain
    settings = local_settings()
    # Existing records with a colliding ID are neither overwritten nor claimed
    # as generated coursework. Other missing rows are still initialized once.
    with base.transaction() as db:
        db.execute("INSERT INTO learning_assignments VALUES (?,?,?,?,?)",
                   (ASSIGNMENTS[0][0], "CSIT881", "已有记录", "保留要求", "2026-10-12T00:00:00.000000Z"))
    assert initialize_home_demo_assignments(learning, settings) == 2
    with base.transaction() as db:
        db.execute("DELETE FROM home_learning_assignment_sources WHERE assignment_id=?", (ASSIGNMENTS[2][0],))
        db.execute("DELETE FROM learning_assignments WHERE id=?", (ASSIGNMENTS[2][0],))
    clock[0] += timedelta(days=30)
    assert initialize_home_demo_assignments(learning, settings) == 1
    saved = {row["id"]: row for row in rows(base)}
    assert saved[ASSIGNMENTS[0][0]]["title"] == "已有记录"
    assert utc_time(saved[ASSIGNMENTS[2][0]]["due_at"]) == NOW + timedelta(days=14)


def test_concurrent_seed_one_batch_without_duplicate_deadlines(domain):
    base, learning, _, _ = domain
    settings = local_settings()
    with ThreadPoolExecutor(max_workers=2) as executor:
        created = list(executor.map(lambda _: initialize_home_demo_assignments(learning, settings), range(2)))
    assert sorted(created) == [0, 3]
    assert len(rows(base)) == 3
    with base.connection() as db:
        assert db.execute("SELECT COUNT(*) FROM home_learning_seed_ledger").fetchone()[0] == 1


def test_missing_or_archived_course_never_creates_fake_objects(domain):
    base, learning, _, _ = domain
    settings = local_settings()
    with base.transaction() as db:
        db.execute("UPDATE academic_courses SET active=0 WHERE id='CSIT883'")
    assert initialize_home_demo_assignments(learning, settings) == 0
    assert rows(base) == []
