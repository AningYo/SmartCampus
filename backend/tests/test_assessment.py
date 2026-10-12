"""Real isolated SQL transactions: ownership, version/time, replay and persistence."""
from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
from datetime import datetime, timedelta, timezone

import pytest
from fastapi import HTTPException
from pydantic import ValidationError

from backend.academic import AcademicStore
from backend.assessment import (AssessmentStore, DefinitionCreate, DefinitionEdit,
                                DraftSave, FinalSubmission, RequestKey, VersionClone, VersionRequest)
from backend.auth_config import AuthSettings
from backend.learning import LearningStore, utc_text
from backend.store import RepairStore

ADMIN = {"account_id": "admin", "role": "staff"}
ONE = {"account_id": "one", "role": "student"}
TWO = {"account_id": "two", "role": "student"}
OTHER = {"account_id": "other", "role": "student"}
NOW = datetime(2026, 10, 12, 3, tzinfo=timezone.utc)


@pytest.fixture
def domain(tmp_path):
    base = RepairStore(tmp_path / "assessment.sqlite3")
    with base.connection() as db:
        db.executescript("""
            CREATE TABLE auth_accounts(id TEXT PRIMARY KEY,username TEXT,display_name TEXT,role TEXT);
            CREATE TABLE account_permissions(account_id TEXT,permission TEXT,PRIMARY KEY(account_id,permission));
            INSERT INTO auth_accounts VALUES ('admin','admin','管理员','staff');
            INSERT INTO auth_accounts VALUES ('one','one','一','student');
            INSERT INTO auth_accounts VALUES ('two','two','二','student');
            INSERT INTO auth_accounts VALUES ('other','other','其他班','student');
            INSERT INTO auth_accounts VALUES ('staff','staff','工作人员','staff');
            INSERT INTO account_permissions VALUES ('admin','academic_admin');
        """)
    LearningStore(base)
    AcademicStore(base, clock=lambda: NOW)
    with base.connection() as db:
        db.executescript("""
            CREATE TABLE account_profiles(account_id TEXT PRIMARY KEY,class_id TEXT,student_number TEXT);
            INSERT INTO account_profiles VALUES ('one','DEMO-2026-CS-1','DEMO-1');
            INSERT INTO account_profiles VALUES ('two','DEMO-2026-CS-2','DEMO-2');
            INSERT INTO account_profiles VALUES ('other','DEMO-2026-TE','DEMO-3');
        """)
    clock = [NOW]
    quiz = AssessmentStore(base, clock=lambda: clock[0])
    return quiz, clock


def definition(**changes):
    values = dict(request_id="create-key-01", title="课堂测验（合成演示）", description="固定首次截止",
                  course_id="CSIT881", class_ids=["DEMO-2026-CS-1", "DEMO-2026-CS-2"],
                  tutorial_group=None, open_at=utc_text(NOW-timedelta(hours=1)), close_at=utc_text(NOW+timedelta(hours=1)),
                  duration_minutes=20, questions=[
                      dict(id="q1", type="single", prompt="单选题", options=[dict(id="a", text="甲"), dict(id="b", text="乙")], points=20.0, correct_answers=["a"]),
                      dict(id="q2", type="multiple", prompt="多选题", options=[dict(id="a", text="甲"), dict(id="b", text="乙"), dict(id="c", text="丙")], points=30.0, correct_answers=["a", "b"]),
                      dict(id="q3", type="short", prompt="解释幂等", points=50.0, rubric="请求标识；唯一约束；返回原结果", reference_answer="服务器事务")])
    values.update(changes)
    return DefinitionCreate(**values)


def published(quiz, **changes):
    row, created = quiz.create(definition(**changes), ADMIN)
    assert created
    return quiz.publication(row["id"], VersionRequest(expected_version=row["edit_version"]), ADMIN)


def started(quiz, row, who=ONE, key="start-key-01"):
    return quiz.start(row["id"], RequestKey(request_id=key), who)[0]


def rejected(status, call):
    with pytest.raises(HTTPException) as exc:
        call()
    assert exc.value.status_code == status


def test_admin_permission_and_real_binding(domain):
    quiz, _ = domain
    for actor in [ONE, {"account_id": "staff", "role": "staff"}]:
        rejected(403, lambda: quiz.create(definition(), actor))
        rejected(403, lambda: quiz.admin_list(actor))
    rejected(422, lambda: quiz.create(definition(course_id="imaginary"), ADMIN))
    rejected(422, lambda: quiz.create(definition(tutorial_group=1), ADMIN))
    assert quiz.admin_list(ADMIN)["assessments"] == []


def test_student_list_no_questions_keys_rubric_scores_and_cross_class(domain):
    quiz, _ = domain
    row = published(quiz)
    detail = quiz.get(row["id"], ONE)
    assert "questions" not in detail and detail["attempt"] is None
    assert quiz.list_for(OTHER)["assessments"] == []
    rejected(404, lambda: quiz.get(row["id"], OTHER))
    rejected(404, lambda: started(quiz, row, OTHER))
    attempt = started(quiz, row)
    assert all(not {"correct_answers", "rubric", "reference_answer"}.intersection(q) for q in attempt["questions"])
    assert attempt["result"] is None
    rejected(404, lambda: quiz.get_attempt(attempt["id"], TWO))
    rejected(403, lambda: quiz.list_for({"account_id": "staff", "role": "student"}))
    rejected(401, lambda: quiz.list_for({}))


def test_first_start_deadline_resume_restart_and_change_class(domain):
    quiz, clock = domain
    row = published(quiz, close_at=utc_text(NOW+timedelta(minutes=10)))
    attempt = started(quiz, row)
    assert attempt["effective_deadline"] == utc_text(NOW+timedelta(minutes=10))
    clock[0] += timedelta(minutes=1)
    again = started(quiz, row, key="different-start-key")
    assert (again["id"], again["started_at"], again["effective_deadline"]) == (attempt["id"], attempt["started_at"], attempt["effective_deadline"])
    with quiz.store.connection() as db:
        db.execute("UPDATE account_profiles SET class_id='DEMO-2026-TE' WHERE account_id='one'")
    saved = quiz.save(attempt["id"], DraftSave(expected_version=1, answers={"q3": "我的草稿"}), ONE)
    restarted = AssessmentStore(RepairStore(quiz.store.path), clock=lambda: clock[0])
    assert restarted.get_attempt(attempt["id"], ONE)["answers"] == {"q3": "我的草稿"}
    assert restarted.list_for(ONE)["assessments"][0]["attempt"]["id"] == attempt["id"]
    assert saved["draft_version"] == 2


def test_group_binding_and_unassociated_cannot_start(domain):
    quiz, _ = domain
    row = published(quiz, class_ids=["DEMO-2026-CS-1"], tutorial_group=1)
    assert len(quiz.list_for(ONE)["assessments"]) == 1
    assert quiz.list_for(TWO)["assessments"] == []
    with quiz.store.connection() as db:
        db.execute("UPDATE account_profiles SET class_id=NULL WHERE account_id='one'")
    rejected(404, lambda: started(quiz, row))


def test_draft_expected_version_conflicts_and_lost_response_replay(domain):
    quiz, _ = domain
    attempt = started(quiz, published(quiz))
    snapshot = DraftSave(expected_version=1, answers={"q1": "a", "q2": ["b", "a"], "q3": "保留原文"})
    saved = quiz.save(attempt["id"], snapshot, ONE)
    assert saved["answers"]["q2"] == ["a", "b"]
    assert quiz.save(attempt["id"], snapshot, ONE)["draft_version"] == 2
    rejected(409, lambda: quiz.save(attempt["id"], DraftSave(expected_version=1, answers={"q3": "另一窗口"}), ONE))
    assert quiz.get_attempt(attempt["id"], ONE)["answers"]["q3"] == "保留原文"


@pytest.mark.parametrize("answers", [{"missing": "a"}, {"q1": ["a"]}, {"q1": "z"}, {"q2": "a"}, {"q2": ["a", "a"]}, {"q2": ["z"]}, {"q3": "\x00"}])
def test_invalid_answers_no_partial_write(domain, answers):
    quiz, _ = domain
    attempt = started(quiz, published(quiz))
    rejected(422, lambda: quiz.save(attempt["id"], DraftSave(expected_version=1, answers=answers), ONE))
    assert quiz.get_attempt(attempt["id"], ONE)["draft_version"] == 1


@pytest.mark.parametrize("offset", [20, 21])
def test_timeout_does_not_autosubmit_clear_draft_or_reset_timer(domain, offset):
    quiz, clock = domain
    attempt = started(quiz, published(quiz))
    quiz.save(attempt["id"], DraftSave(expected_version=1, answers={"q3": "最后已存"}), ONE)
    clock[0] = NOW+timedelta(minutes=offset)
    for call in [lambda: quiz.save(attempt["id"], DraftSave(expected_version=2, answers={"q3": "新内容"}), ONE),
                 lambda: quiz.submit(attempt["id"], FinalSubmission(expected_version=2, answers={"q3": "最后已存"}, request_id="submit-key-01"), ONE)]:
        rejected(409, call)
    result = quiz.get_attempt(attempt["id"], ONE)
    assert result["status"] == "expired" and result["submitted_at"] is None
    assert result["answers"] == {"q3": "最后已存"}
    assert started(quiz, quiz.get(result["assessment_id"], ONE))["status"] == "expired"


def test_submission_original_snapshot_replay_after_deadline_and_close(domain):
    quiz, clock = domain
    row = published(quiz)
    attempt = started(quiz, row)
    request = FinalSubmission(expected_version=1, answers={"q1": "a", "q2": ["a", "b"], "q3": "说明"}, request_id="submit-key-01")
    submitted, created = quiz.submit(attempt["id"], request, ONE)
    assert created and submitted["review_status"] == "pending" and submitted["result"] is None
    admin = quiz.get_attempt(attempt["id"], ADMIN, admin=True)
    assert admin["objective_scores"] == {"q1": 20.0, "q2": 30.0}
    quiz.publication(row["id"], VersionRequest(expected_version=row["edit_version"]), ADMIN, close=True)
    clock[0] += timedelta(days=2)
    replay, created = quiz.submit(attempt["id"], request, ONE)
    assert not created and replay["id"] == submitted["id"]
    rejected(409, lambda: quiz.submit(attempt["id"], request.model_copy(update={"answers": {"q1": "b"}}), ONE))
    rejected(409, lambda: quiz.submit(attempt["id"], request.model_copy(update={"request_id": "new-submit-key"}), ONE))
    rejected(409, lambda: quiz.save(attempt["id"], DraftSave(expected_version=2, answers={}), ONE))
    with quiz.store.connection() as db:
        assert db.execute("SELECT count(*) FROM assessment_attempts WHERE submitted_at IS NOT NULL").fetchone()[0] == 1


@pytest.mark.parametrize("selected,score", [(["a", "b"], 30), (["a"], 0), (["a", "b", "c"], 0), ([], 0)])
def test_multiple_all_correct_else_zero(domain, selected, score):
    quiz, _ = domain
    attempt = started(quiz, published(quiz))
    quiz.submit(attempt["id"], FinalSubmission(expected_version=1, answers={"q2": selected}, request_id="submit-key-01"), ONE)
    assert quiz.get_attempt(attempt["id"], ADMIN, admin=True)["objective_scores"]["q2"] == score


def test_concurrent_start_and_final_submission_only_one(domain):
    quiz, _ = domain
    row = published(quiz)
    with ThreadPoolExecutor(max_workers=5) as pool:
        starts = list(pool.map(lambda _: quiz.start(row["id"], RequestKey(request_id="start-key-01"), ONE), range(5)))
    assert sum(created for _, created in starts) == 1 and len({r["id"] for r, _ in starts}) == 1
    attempt = starts[0][0]
    request = FinalSubmission(expected_version=1, answers={"q1": "a"}, request_id="submit-key-01")
    with ThreadPoolExecutor(max_workers=5) as pool:
        results = list(pool.map(lambda _: quiz.submit(attempt["id"], request, ONE), range(5)))
    assert sum(created for _, created in results) == 1
    assert {r["draft_version"] for r, _ in results} == {2}


def test_published_definition_immutable_and_new_revision_no_retake(domain):
    quiz, _ = domain
    row = published(quiz)
    attempt = started(quiz, row)
    data = definition().model_dump(exclude={"request_id"})
    rejected(409, lambda: quiz.edit(row["id"], DefinitionEdit(**data, expected_version=row["edit_version"]), ADMIN))
    new, _ = quiz.clone_version(row["id"], VersionClone(expected_version=row["edit_version"], request_id="version-key-01"), ADMIN)
    assert new["version"] == 2 and new["series_id"] == row["series_id"]
    assert quiz.clone_version(row["id"], VersionClone(expected_version=row["edit_version"], request_id="version-key-01"), ADMIN)[0]["id"] == new["id"]
    rejected(409, lambda: quiz.clone_version(row["id"], VersionClone(expected_version=row["edit_version"]+1, request_id="version-key-01"), ADMIN))
    data["questions"][0]["prompt"] = "新版本题干"
    edited = quiz.edit(new["id"], DefinitionEdit(**data, expected_version=new["edit_version"]), ADMIN)
    newpub = quiz.publication(new["id"], VersionRequest(expected_version=edited["edit_version"]), ADMIN)
    assert quiz.get_attempt(attempt["id"], ONE)["questions"][0]["prompt"] == "单选题"
    assert quiz.admin_get(row["id"], ADMIN)["status"] == "closed"
    rejected(409, lambda: started(quiz, newpub, key="new-start-key"))
    assert started(quiz, newpub, TWO)["assessment_version"] == 2


def test_new_start_open_close_boundaries_and_publication_replay(domain):
    quiz, clock = domain
    row = published(quiz, open_at=utc_text(NOW+timedelta(minutes=1)))
    rejected(409, lambda: started(quiz, row))
    clock[0] += timedelta(minutes=1)
    attempt = started(quiz, row)
    closed = quiz.publication(row["id"], VersionRequest(expected_version=row["edit_version"]), ADMIN, close=True)
    assert quiz.publication(row["id"], VersionRequest(expected_version=row["edit_version"]), ADMIN, close=True)["edit_version"] == closed["edit_version"]
    rejected(404, lambda: started(quiz, row, TWO))
    assert quiz.save(attempt["id"], DraftSave(expected_version=1, answers={"q3": "关闭后仍到原限时"}), ONE)["status"] == "active"


def test_demo_seed_only_explicit_local_no_clock_renewal_or_overwrite(domain):
    quiz, clock = domain
    settings = AuthSettings(environment="local", bootstrap_development_accounts=True,
                            accounts=[dict(username="admin", display_name="管理", role="staff", password="synthetic-test-only")])
    quiz.initialize_demo(AuthSettings())
    assert quiz.admin_list(ADMIN)["assessments"] == []
    quiz.initialize_demo(settings)
    seed = quiz.admin_get("QZ-DEMO-DATA-01", ADMIN)
    seeded_ids = {item["id"] for item in quiz.admin_list(ADMIN)["assessments"]}
    assert seed["close_at"].startswith("2026-10-22T14:00")
    closed = quiz.publication(seed["id"], VersionRequest(expected_version=seed["edit_version"]), ADMIN, close=True)
    clock[0] += timedelta(days=30)
    quiz.initialize_demo(settings)
    after = quiz.admin_get(seed["id"], ADMIN)
    assert after == {**closed, "server_now": utc_text(clock[0])}
    assert {item["id"] for item in quiz.admin_list(ADMIN)["assessments"]} == seeded_ids


def test_fixed_course_exercises_cover_real_links_and_wait_for_unbound_course(domain):
    quiz, _ = domain
    settings = AuthSettings(environment="local", bootstrap_development_accounts=True,
                            accounts=[dict(username="admin", display_name="管理", role="staff", password="synthetic-test-only")])
    quiz.initialize_demo(settings)
    rows = [item for item in quiz.admin_list(ADMIN)["assessments"] if item["id"].startswith("QZ-COURSE-DEMO-")]
    with quiz.store.connection() as db:
        linked = {row[0] for row in db.execute("""SELECT DISTINCT l.course_id FROM academic_links l
            JOIN academic_courses c ON c.id=l.course_id JOIN academic_classes cl ON cl.id=l.class_id
            WHERE l.active=1 AND c.active=1 AND cl.active=1""")}
    assert {row["course_id"] for row in rows} == linked
    assert all(sum(row["course_id"] == course for row in rows) == 2 for course in linked)
    assert all(row["question_counts"] == {"single": 1, "multiple": 1, "short": 0} for row in rows)
    assert all(row["close_at"] == "2027-01-10T15:59:59.000000Z" for row in rows)
    assert "CSIT999" not in linked
    original = {row["id"] for row in rows}
    # A real optional-course choice changes in this isolated test database only.
    with quiz.store.connection() as db:
        db.execute("UPDATE academic_links SET active=0 WHERE class_id='DEMO-2025-CS-1' AND course_id='CSIT998'")
        db.execute("UPDATE academic_links SET active=1,version=version+1 WHERE class_id='DEMO-2025-CS-1' AND course_id='CSIT999'")
    quiz.initialize_demo(settings)
    after = [item for item in quiz.admin_list(ADMIN)["assessments"] if item["id"].startswith("QZ-COURSE-DEMO-")]
    added = [item for item in after if item["id"] not in original]
    assert len(added) == 2 and {item["course_id"] for item in added} == {"CSIT999"}
    assert all(item["class_ids"] == ["DEMO-2025-CS-1"] for item in added)


def test_fixed_course_seed_replay_preserves_closed_publication_and_saved_attempt(domain):
    quiz, clock = domain
    settings = AuthSettings(environment="local", bootstrap_development_accounts=True,
                            accounts=[dict(username="admin", display_name="管理", role="staff", password="synthetic-test-only")])
    quiz.initialize_demo(settings)
    rows = quiz.admin_list(ADMIN)["assessments"]
    selected = next(item for item in rows if item["id"].startswith("QZ-COURSE-DEMO-") and item["course_id"] == "CSIT881")
    detail = quiz.admin_get(selected["id"], ADMIN)
    question = next(item for item in detail["questions"] if item["type"] == "single")
    attempt = quiz.start(selected["id"], RequestKey(request_id="course-demo-start"), ONE)[0]
    saved = quiz.save(attempt["id"], DraftSave(expected_version=1, answers={question["id"]: "a"}), ONE)
    closed = quiz.publication(selected["id"], VersionRequest(expected_version=selected["edit_version"]), ADMIN, close=True)
    clock[0] += timedelta(days=2)
    restarted = AssessmentStore(quiz.store, settings=settings, clock=lambda: clock[0])
    restored = restarted.get_attempt(attempt["id"], ONE)
    assert restored["answers"] == saved["answers"]
    assert restored["effective_deadline"] == saved["effective_deadline"]
    assert restored["saved_at"] == saved["saved_at"]
    assert restored["status"] == "expired"
    assert restarted.admin_get(selected["id"], ADMIN)["status"] == closed["status"] == "closed"
    assert {item["id"] for item in restarted.admin_list(ADMIN)["assessments"]} == {item["id"] for item in rows}


@pytest.mark.parametrize("changes", [dict(close_at="2026-10-12"), dict(close_at=utc_text(NOW-timedelta(days=1))), dict(duration_minutes=0), dict(class_ids=[]), dict(questions=[])])
def test_definition_validation(changes):
    with pytest.raises(ValidationError):
        definition(**changes)
