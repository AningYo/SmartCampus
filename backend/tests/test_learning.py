"""Account-owned SQL learning tests; generated credentials, temporary data, offline only."""
import secrets
import shutil
import sqlite3
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from threading import Barrier

import pytest
from fastapi import HTTPException
from pydantic import ValidationError

from backend.auth import AuthStore
from backend.auth_config import AuthSettings
from backend.booking import BookingCreate, BookingStore
from backend.learning import BEIJING, LearningStore, SubmissionCreate, utc_text
from backend.schemas import RepairCreate
from backend.store import RepairStore

NOW = datetime(2026, 10, 11, 23, 59, 59, tzinfo=BEIJING)  # Sunday Beijing, not yet Monday
ASSIGNMENT = "assignment-db-01"


class Clock:
    def __init__(self, moment=NOW):
        self.moment = moment

    def __call__(self):
        return self.moment


def body(request_id="learning-request-001", text="合成文本作业答案"):
    return SubmissionCreate(request_id=request_id, text=text)


@pytest.fixture(scope="module")
def seed(tmp_path_factory):
    path = tmp_path_factory.mktemp("learning-seed") / "seed.sqlite3"
    settings = AuthSettings.model_validate({"bootstrap_development_accounts": True, "accounts": [
        {"username": name, "display_name": name, "role": "staff" if name == "staff" else "student",
         "password": secrets.token_urlsafe(24),
         **({"legacy_student_id": "legacy-learning-student"} if name == "studentone" else {})}
        for name in ("studentone", "studenttwo", "staff")
    ]})
    base = RepairStore(path)
    AuthStore(base, settings)
    LearningStore(base, settings, clock=Clock())
    with base.connection() as db:
        ids = {row["username"]: row["id"] for row in db.execute("SELECT id,username FROM auth_accounts")}
        legacy = {row["username"]: row["repair_owner_id"] for row in db.execute("SELECT repair_owner_id,username FROM auth_accounts")}
    return path, settings, ids, legacy


@pytest.fixture
def environment(tmp_path, seed):
    path = tmp_path / "learning.sqlite3"
    shutil.copy2(seed[0], path)
    clock = Clock()
    base = RepairStore(path)
    learning = LearningStore(base, clock=clock)
    return learning, base, clock, seed[2], seed[1], seed[3]


def assert_error(code, action):
    with pytest.raises(HTTPException) as caught:
        action()
    assert caught.value.status_code == code


def learning_rows(base):
    with base.connection() as db:
        names = [row["name"] for row in db.execute("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'learning_%' ORDER BY name")]
        return {name: [tuple(row) for row in db.execute(f"SELECT * FROM {name} ORDER BY 1,2")] for name in names}


def test_account_courses_details_and_two_student_isolation(environment):
    learning, _, _, ids, _, legacy = environment
    first = learning.list_courses(ids["studentone"])
    second = learning.list_courses(ids["studenttwo"])
    assert {row["id"] for row in first} == {"course-db", "course-systems"}
    assert {row["id"] for row in second} == {"course-db", "course-ux"}
    detail = learning.get_course("course-db", ids["studentone"])
    assert detail["name"] == "数据库系统" and len(detail["sessions"]) == 14
    assert len(detail["assignments"]) == 2
    assert all(row["course_id"] == "course-db" for row in detail["sessions"])
    assert_error(404, lambda: learning.get_course("course-ux", ids["studentone"]))
    assert_error(404, lambda: learning.get_course("unknown-course", ids["studentone"]))
    assert_error(404, lambda: learning.get_assignment("assignment-ux-01", ids["studentone"]))
    assert_error(404, lambda: learning.get_submission("assignment-ux-01", ids["studentone"]))
    assert_error(404, lambda: learning.submit("assignment-ux-01", body(), ids["studentone"]))
    assert legacy["studentone"] != ids["studentone"]
    assert_error(403, lambda: learning.list_courses(legacy["studentone"]))


@pytest.mark.parametrize("method,args", [
    ("list_courses", ()), ("get_course", ("course-db",)), ("list_assignments", ()),
    ("get_assignment", (ASSIGNMENT,)), ("get_submission", (ASSIGNMENT,)),
    ("submit", (ASSIGNMENT, body())), ("schedule", ()),
])
def test_staff_and_unknown_account_cannot_use_store(environment, method, args):
    learning, _, _, ids, _, _ = environment
    for actor in (ids["staff"], "missing-account"):
        assert_error(403, lambda: getattr(learning, method)(*args, actor))


def test_submission_receipt_persistence_and_shared_schedule(environment):
    learning, base, clock, ids, _, _ = environment
    first, second = ids["studentone"], ids["studenttwo"]
    assert learning.get_submission(ASSIGNMENT, first) is None
    original = learning.get_assignment(ASSIGNMENT, first)
    assert original["status"] == "pending" and original["urgent"] and not original["overdue"]
    assert ASSIGNMENT in {row["id"] for row in learning.schedule(first)["upcoming_assignments"]}
    text = '  <script>alert("not executed")</script>\n& 用户原文 😀  '
    receipt, created = learning.submit(ASSIGNMENT, body(text=text), first)
    assert created and receipt["text"] == text.strip()
    assert receipt["student_id"] == first and receipt["submitted_at"].endswith("Z")
    assert receipt["assignment_id"] == ASSIGNMENT and receipt["id"].startswith("SUB-")
    assert learning.get_submission(ASSIGNMENT, first) == receipt
    result = learning.get_assignment(ASSIGNMENT, first)
    assert result["status"] == "submitted" and result["submission"] == receipt
    assert not result["overdue"] and not result["urgent"]
    assert ASSIGNMENT not in {row["id"] for row in learning.schedule(first)["upcoming_assignments"]}
    assert learning.get_assignment(ASSIGNMENT, second)["status"] == "pending"
    assert learning.get_submission(ASSIGNMENT, second) is None
    second_receipt, second_created = learning.submit(ASSIGNMENT, body(), second)
    assert second_created and second_receipt["id"] != receipt["id"]
    assert learning.get_submission(ASSIGNMENT, first) == receipt
    restarted = LearningStore(base, clock=clock)
    assert restarted.get_submission(ASSIGNMENT, first) == receipt
    assert restarted.get_assignment(ASSIGNMENT, first)["status"] == "submitted"


def test_exact_replay_content_conflict_new_key_and_expired_replay(environment):
    learning, base, clock, ids, _, _ = environment
    account = ids["studentone"]
    receipt, created = learning.submit(ASSIGNMENT, body(), account)
    assert created
    assert learning.submit(ASSIGNMENT, body(), account) == (receipt, False)
    assert_error(409, lambda: learning.submit(ASSIGNMENT, body(text="不同的答案"), account))
    assert_error(409, lambda: learning.submit("assignment-systems-01", body(), account))
    assert_error(409, lambda: learning.submit(ASSIGNMENT, body(request_id="learning-request-002"), account))
    clock.moment += timedelta(days=8)
    assert learning.submit(ASSIGNMENT, body(), account) == (receipt, False)
    assert not learning.get_assignment(ASSIGNMENT, account)["overdue"]
    assert_error(409, lambda: learning.submit(ASSIGNMENT, body(request_id="new-expired-request"), account))
    with base.connection() as db:
        assert db.execute("SELECT COUNT(*) FROM learning_submissions").fetchone()[0] == 1


@pytest.mark.parametrize("changes", [
    {"text": ""}, {"text": "  \n\t "}, {"text": "x" * 5001}, {"text": 12}, {"text": None}, {"text": "answer\x00hidden"},
    {"request_id": "short"}, {"request_id": "bad key 123"}, {"request_id": 123},
    {"student_id": "other"}, {"assignment_id": "unknown"}, {"status": "submitted"},
])
def test_submission_body_invalid_and_identity_not_client_owned(changes):
    with pytest.raises(ValidationError):
        SubmissionCreate(**{"request_id": "learning-request-001", "text": "valid", **changes})


@pytest.mark.parametrize("text", ["x", "x" * 5000, "  x  ", "\n😀\n", "<b>保留原文 & \"引号\"</b>"])
def test_valid_text_boundaries(environment, text):
    learning, _, _, ids, _, _ = environment
    receipt, created = learning.submit(ASSIGNMENT, body(text=text), ids["studentone"])
    assert created and receipt["text"] == text.strip()


@pytest.mark.parametrize("offset,success", [(-1, True), (0, False), (1, False)])
def test_submission_deadline_second_boundary(environment, offset, success):
    learning, _, clock, ids, _, _ = environment
    deadline = datetime.fromisoformat(learning.get_assignment(ASSIGNMENT, ids["studentone"])["due_at"].replace("Z", "+00:00"))
    clock.moment = deadline + timedelta(seconds=offset)
    if success:
        assert learning.submit(ASSIGNMENT, body(), ids["studentone"])[1]
    else:
        assert_error(409, lambda: learning.submit(ASSIGNMENT, body(), ids["studentone"]))
        assert learning.get_assignment(ASSIGNMENT, ids["studentone"])["overdue"]


def test_m01_beijing_midnight_monday_week_and_next_unstarted(environment):
    learning, base, clock, ids, _, _ = environment
    account = ids["studentone"]
    sunday = learning.schedule(account)
    assert sunday["timezone"] == "Asia/Shanghai" and sunday["today"] == "2026-10-11"
    assert sunday["week_start"] == "2026-10-05" and sunday["week_end"] == "2026-10-11"
    assert len(sunday["today_sessions"]) == 2 and len(sunday["week_sessions"]) == 14
    assert sunday["next_session"]["start_at"] == "2026-10-12T01:00:00.000000Z"
    clock.moment += timedelta(seconds=1)
    monday = learning.schedule(account)
    assert monday["today"] == "2026-10-12"
    assert monday["week_start"] == "2026-10-12" and monday["week_end"] == "2026-10-18"
    assert len(monday["today_sessions"]) == 2 and len(monday["week_sessions"]) == 14
    clock.moment = datetime(2026, 10, 12, 9, tzinfo=BEIJING)
    assert learning.schedule(account)["next_session"]["course_id"] == "course-systems"
    # An ongoing lecture is never the next unstarted one.
    clock.moment += timedelta(minutes=30)
    assert learning.schedule(account)["next_session"]["start_at"] == "2026-10-12T06:00:00.000000Z"
    clock.moment += timedelta(days=40)
    assert learning.schedule(account)["next_session"] is None
    assert learning.schedule(account)["today_sessions"] == []
    assert learning.schedule(account)["week_sessions"] == []


def test_48h_boundary_overdue_and_submitted_are_m02_projections(environment):
    learning, base, clock, ids, _, _ = environment
    account = ids["studentone"]
    with base.transaction() as db:
        for assignment, delta in ((ASSIGNMENT, timedelta(hours=48)), ("assignment-systems-01", timedelta(hours=48, seconds=1)),
                                  ("assignment-db-overdue", timedelta(0))):
            db.execute("UPDATE learning_assignments SET due_at=? WHERE id=?", (utc_text(clock.moment + delta), assignment))
    schedule = learning.schedule(account)
    assert [row["id"] for row in schedule["upcoming_assignments"]] == [ASSIGNMENT]
    assert [row["id"] for row in schedule["overdue_assignments"]] == ["assignment-db-overdue"]
    clock.moment += timedelta(seconds=1)
    assert {row["id"] for row in learning.schedule(account)["upcoming_assignments"]} == {ASSIGNMENT, "assignment-systems-01"}
    learning.submit(ASSIGNMENT, body(), account)
    assert ASSIGNMENT not in {row["id"] for row in learning.schedule(account)["upcoming_assignments"]}
    assert learning.get_assignment(ASSIGNMENT, account)["status"] == "submitted"


def test_no_enrollment_empty_states(environment):
    learning, base, _, ids, _, _ = environment
    with base.transaction() as db:
        db.execute("DELETE FROM learning_enrollments WHERE student_id=?", (ids["studenttwo"],))
    assert learning.list_courses(ids["studenttwo"]) == []
    assert learning.list_assignments(ids["studenttwo"]) == []
    result = learning.schedule(ids["studenttwo"])
    assert result["today_sessions"] == result["week_sessions"] == result["upcoming_assignments"] == result["overdue_assignments"] == []
    assert result["next_session"] is None


@pytest.mark.parametrize("same_key", [True, False])
def test_concurrent_submissions_one_receipt(environment, same_key):
    learning, base, _, ids, _, _ = environment
    barrier = Barrier(2)

    def compete(index):
        barrier.wait(timeout=5)
        data = body(request_id="learning-concurrent-same" if same_key else f"learning-concurrent-{index}")
        try:
            receipt, created = learning.submit(ASSIGNMENT, data, ids["studentone"])
            return (201 if created else 200), receipt["id"]
        except HTTPException as error:
            return error.status_code, None

    with ThreadPoolExecutor(max_workers=2) as executor:
        results = list(executor.map(compete, (0, 1)))
    assert sorted(code for code, _ in results) == ([200, 201] if same_key else [201, 409])
    if same_key:
        assert results[0][1] == results[1][1]
    with base.connection() as db:
        assert db.execute("SELECT COUNT(*) FROM learning_submissions").fetchone()[0] == 1


def test_concurrent_different_students_same_key_isolated(environment):
    learning, base, _, ids, _, _ = environment
    barrier = Barrier(2)

    def submit(name):
        barrier.wait(timeout=5)
        return learning.submit(ASSIGNMENT, body(), ids[name])

    with ThreadPoolExecutor(max_workers=2) as executor:
        results = list(executor.map(submit, ("studentone", "studenttwo")))
    assert all(created for _, created in results)
    assert results[0][0]["id"] != results[1][0]["id"]
    assert results[0][0]["student_id"] != results[1][0]["student_id"]


def test_database_uniqueness_independent_of_service(environment):
    learning, base, _, ids, _, _ = environment
    learning.submit(ASSIGNMENT, body(), ids["studentone"])
    with base.connection() as db:
        with pytest.raises(sqlite3.IntegrityError):
            db.execute("""INSERT INTO learning_submissions SELECT 'other-id',student_id,assignment_id,
                       'different-key',text,submitted_at FROM learning_submissions""")
        with pytest.raises(sqlite3.IntegrityError):
            db.execute("""INSERT INTO learning_submissions SELECT 'other-id',student_id,
                       'assignment-systems-01',request_id,text,submitted_at FROM learning_submissions""")


def test_explicit_seed_only_idempotent_and_restart_preserves_all_rows(environment, tmp_path):
    learning, base, clock, ids, settings, _ = environment
    receipt = learning.submit(ASSIGNMENT, body(), ids["studentone"])[0]
    before = learning_rows(base)
    clock.moment += timedelta(days=100)
    LearningStore(base, settings, clock=clock)
    assert learning_rows(base) == before
    assert LearningStore(base, clock=clock).get_submission(ASSIGNMENT, ids["studentone"]) == receipt
    for configuration in (None, AuthSettings(), AuthSettings(environment="production")):
        empty = RepairStore(tmp_path / f"empty-{configuration.environment if configuration else 'none'}.sqlite3")
        AuthStore(empty, AuthSettings())
        LearningStore(empty, configuration, clock=clock)
        with empty.connection() as db:
            assert db.execute("SELECT COUNT(*) FROM learning_courses").fetchone()[0] == 0
            assert db.execute("SELECT COUNT(*) FROM learning_demo_seed").fetchone()[0] == 0


def test_additive_tables_and_operations_preserve_auth_m03_m04(environment):
    learning, base, clock, ids, _, legacy = environment
    repair = base.create(RepairCreate(request_id="learning-m04-prior", device="空调", location="4栋411",
                                     description="空调一直震动", phone="13800138000"),
                         {"id": legacy["studentone"], "role": "student"})[0]
    BookingStore(base, clock=clock)

    def existing():
        with base.connection() as db:
            result = {table: [tuple(row) for row in db.execute(f"SELECT * FROM {table} ORDER BY 1")]
                      for table in ("auth_accounts", "auth_sessions", "repairs", "repair_history", "bookings")}
            result["version"] = db.execute("PRAGMA user_version").fetchone()[0]
            return result

    before = existing()
    LearningStore(base, clock=clock)
    learning.submit(ASSIGNMENT, body(), ids["studentone"])
    learning.schedule(ids["studentone"])
    assert existing() == before
    assert base.get(repair["id"], {"id": legacy["studentone"], "role": "student"}) == repair


def test_first_learning_initialization_preserves_populated_baseline(tmp_path, seed):
    base = RepairStore(tmp_path / "populated-baseline.sqlite3")
    settings = seed[1]
    AuthStore(base, settings)
    with base.connection() as db:
        student = db.execute("SELECT id,repair_owner_id FROM auth_accounts WHERE username='studentone'").fetchone()
    base.create(RepairCreate(request_id="prior-m04-real-table", device="空调", location="4栋411",
                             description="空调一直震动", phone="13800138000"),
                {"id": student["repair_owner_id"], "role": "student"})
    previous_bookings = BookingStore(base, clock=Clock())
    with base.transaction() as db:
        db.execute("UPDATE resources SET verified=1,location='合成已核对地点',version=version+1 WHERE id='badminton-1'")
    previous_bookings.create(BookingCreate(request_id="prior-m03-real-table", resource_id="badminton-1",
                                                        start_at="2026-10-12T00:00:00Z"), student["repair_owner_id"])

    def original_rows():
        with base.connection() as db:
            rows = {table: [tuple(row) for row in db.execute(f"SELECT * FROM {table} ORDER BY 1")]
                    for table in ("auth_accounts", "auth_sessions", "repairs", "repair_history", "bookings")}
            rows["version"] = db.execute("PRAGMA user_version").fetchone()[0]
            return rows

    before = original_rows()
    learning = LearningStore(base, settings, clock=Clock())
    assert original_rows() == before
    assert len(learning.list_courses(student["id"])) == 2
