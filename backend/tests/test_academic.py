"""Fixed source import, class isolation and transactional administrative edits, offline."""
import json
from copy import deepcopy
from datetime import datetime, timedelta

import pytest
from fastapi import HTTPException

from backend.academic import AcademicStore, BEIJING, SEED_PATH, utc_text
from backend.learning import LearningStore
from backend.learning import SubmissionCreate
from backend.store import RepairStore

ADMIN = {"account_id": "admin", "role": "student"}
NOW = datetime(2026, 10, 11, 12, tzinfo=BEIJING)


@pytest.fixture
def domain(tmp_path):
    base = RepairStore(tmp_path / "academic.sqlite3")
    with base.connection() as db:
        db.executescript("""
            CREATE TABLE auth_accounts(id TEXT PRIMARY KEY,username TEXT,display_name TEXT,role TEXT);
            CREATE TABLE account_permissions(account_id TEXT,permission TEXT,PRIMARY KEY(account_id,permission));
            INSERT INTO auth_accounts VALUES ('admin','admin','管理','student');
            INSERT INTO auth_accounts VALUES ('one','one','一','student');
            INSERT INTO auth_accounts VALUES ('two','two','二','student');
            INSERT INTO auth_accounts VALUES ('staff','staff','工作人员','staff');
            INSERT INTO account_permissions VALUES ('admin','academic_admin');
        """)
    LearningStore(base)
    academic = AcademicStore(base, clock=lambda: NOW)
    with base.connection() as db:
        db.executescript("""
            CREATE TABLE account_profiles(account_id TEXT PRIMARY KEY REFERENCES auth_accounts(id),
                student_number TEXT UNIQUE,gender TEXT,class_id TEXT REFERENCES academic_classes(id),
                avatar_preset TEXT,avatar_id TEXT,version INTEGER);
            INSERT INTO account_profiles VALUES ('admin','DEMO-A','不愿透露',NULL,'student-steve',NULL,1);
            INSERT INTO account_profiles VALUES ('one','DEMO-1','不愿透露','DEMO-2026-CS-1','student-steve',NULL,1);
            INSERT INTO account_profiles VALUES ('two','DEMO-2','不愿透露','DEMO-2026-CS-2','student-steve',NULL,1);
        """)
    return base, academic


def edit(row):
    result = deepcopy(row)
    result["expected_version"] = result.pop("version")
    result.pop("source", None)
    if result.get("id") == "current":
        result.pop("id")
    return result


def fails(code, action):
    with pytest.raises(HTTPException) as exc:
        action()
    assert exc.value.status_code == code


def test_source_counts_fixed_clocks_exact_week_origins(domain):
    base, academic = domain
    with base.connection() as db:
        assert db.execute("SELECT COUNT(*) FROM academic_classes").fetchone()[0] == 8
        assert db.execute("SELECT COUNT(*) FROM academic_courses").fetchone()[0] == 20
        patterns = db.execute("SELECT source_json FROM academic_patterns").fetchall()
        assert len(patterns) == 46
        sources = [json.loads(r[0]) for r in patterns]
        assert sum(p["weeks_origin"] == "source" for p in sources) == 44
        fallback = [p for p in sources if p["weeks_origin"] != "source"]
        assert {(p["course_id"], p["source"]["cell"], tuple(p["weeks"])) for p in fallback} == {
            ("CSCI946", "E5", (7, 17)), ("CSCI946", "E6", (7, 17))}
        assert db.execute("SELECT COUNT(*) FROM academic_instances").fetchone()[0] == 1062
        assert db.execute("SELECT COUNT(*) FROM learning_assignments").fetchone()[0] == 0
        cal = academic.admin_snapshot(ADMIN)["calendar"]
        assert cal["first_monday"] == "2026-09-07" and cal["teaching_weeks"] == 18
        assert len(cal["periods"]) == 12
        first = db.execute("SELECT MIN(start_at) FROM academic_instances").fetchone()[0]
        assert first.startswith("2026-09-08T10:30:")  # Tuesday Ethics, Beijing18:30.


def test_groups_class_courses_optional_and_odd_weeks(domain):
    base, academic = domain
    with base.connection() as db:
        one = academic.session_rows(db, "one")
        two = academic.session_rows(db, "two")
        assert one and two
        assert all(":E11:" not in r["id"] for r in one)
        assert all(":E10:" not in r["id"] for r in two)
        assert academic.active_course_ids(db, "admin") is None
        db.execute("UPDATE account_profiles SET class_id='DEMO-2025-CS-1' WHERE account_id='one'")
        courses = academic.active_course_ids(db, "one")
        assert "CSIT998" in courses and "CSIT999" not in courses
        db.execute("UPDATE account_profiles SET class_id='DEMO-2025-TE' WHERE account_id='one'")
        rows = academic.session_rows(db, "one")
        assert all(int(r["id"].split(":")[-1]) % 2 == 1 for r in rows if ":E6:" in r["id"] or ":E7:" in r["id"])
        # No other class's sessions or unexplained enrolments leak into a class.
        assert all(r["id"].startswith("DEMO-2025-TE:") for r in rows)


def test_admin_is_explicit_permission_not_role(domain):
    _, academic = domain
    for account, role in (("one", "student"), ("staff", "staff")):
        identity = {"account_id": account, "role": role}
        fails(403, lambda: academic.admin_snapshot(identity))
        fails(403, lambda: academic.save("students", {"account_id": "one", "class_id": "DEMO-2026-TE", "expected_version": 1}, identity))


def test_seed_replay_preserves_versions_avatars_and_admin_edits(domain):
    base, academic = domain
    cl = academic.admin_snapshot(ADMIN)["classes"][0]
    changed = edit(cl)
    changed["name"] = "管理员调整的班级"
    changed["avatar_id"] = "class-circuit"
    academic.save("classes", changed, ADMIN)
    before = academic.admin_snapshot(ADMIN)
    with base.connection() as db:
        sessions = [tuple(r) for r in db.execute("SELECT * FROM academic_instances ORDER BY id")]
    # Restarts never shift calendars by today's date or rerandomize class avatars.
    reopened = AcademicStore(base, clock=lambda: NOW + timedelta(days=28))
    assert reopened.admin_snapshot(ADMIN) == before
    with base.connection() as db:
        assert sessions == [tuple(r) for r in db.execute("SELECT * FROM academic_instances ORDER BY id")]


def test_stale_version_and_conflict_roll_back_all_future_history(domain):
    base, academic = domain
    snapshot = academic.admin_snapshot(ADMIN)
    cl = snapshot["classes"][0]
    stale = edit(cl)
    stale["expected_version"] = 9
    fails(409, lambda: academic.save("classes", stale, ADMIN))
    pattern = next(p for p in snapshot["patterns"] if p["id"].endswith(":F11"))
    conflict = edit(pattern)
    conflict.update(weekday=2, period_start=9, period_end=10)
    with base.connection() as db:
        before = [tuple(r) for r in db.execute("SELECT * FROM academic_instances ORDER BY id")]
    fails(409, lambda: academic.save("patterns", conflict, ADMIN))
    assert academic.admin_snapshot(ADMIN) == snapshot
    with base.connection() as db:
        assert [tuple(r) for r in db.execute("SELECT * FROM academic_instances ORDER BY id")] == before


def test_edit_changes_only_future_instances_and_preserves_source(domain):
    base, academic = domain
    pattern = next(p for p in academic.admin_snapshot(ADMIN)["patterns"] if p["id"].endswith(":F11"))
    changed = edit(pattern)
    changed["location"] = "管理员新地点"
    with base.connection() as db:
        past = [tuple(r) for r in db.execute("SELECT * FROM academic_instances WHERE start_at<=? ORDER BY id", (utc_text(NOW),))]
    after = academic.save("patterns", changed, ADMIN)
    assert next(p for p in after["patterns"] if p["id"] == pattern["id"])["source"] == pattern["source"]
    with base.connection() as db:
        assert past == [tuple(r) for r in db.execute("SELECT * FROM academic_instances WHERE start_at<=? ORDER BY id", (utc_text(NOW),))]
        assert db.execute("SELECT COUNT(*) FROM academic_instances WHERE pattern_id=? AND start_at>? AND location=?", (pattern["id"], utc_text(NOW), changed["location"])).fetchone()[0] > 0


def test_archives_and_student_class_changes_keep_history(domain):
    base, academic = domain
    with base.connection() as db:
        old_count = db.execute("SELECT COUNT(*) FROM academic_instances WHERE start_at<=?", (utc_text(NOW),)).fetchone()[0]
        db.execute("INSERT INTO learning_enrollments VALUES ('one','CSIT881')")
        db.execute("INSERT INTO learning_assignments VALUES ('old','CSIT881','要求','原要求','2026-10-10T00:00:00Z')")
        db.execute("INSERT INTO learning_submissions VALUES ('receipt','one','old','original-key','历史答案','2026-10-09T00:00:00Z')")
    academic.save("students", {"account_id": "one", "class_id": "DEMO-2026-TE", "expected_version": 1}, ADMIN)
    with base.connection() as db:
        assert "ECTE955" in academic.active_course_ids(db, "one")
        assert db.execute("SELECT text FROM learning_submissions WHERE id='receipt'").fetchone()[0] == "历史答案"
        assert db.execute("SELECT student_number FROM account_profiles WHERE account_id='one'").fetchone()[0] == "DEMO-1"
    course = next(c for c in academic.admin_snapshot(ADMIN)["courses"] if c["id"] == "CSIT881")
    body = edit(course); body["active"] = False
    academic.save("courses", body, ADMIN)
    with base.connection() as db:
        assert db.execute("SELECT COUNT(*) FROM academic_instances WHERE start_at<=?", (utc_text(NOW),)).fetchone()[0] == old_count
        assert db.execute("SELECT text FROM learning_submissions WHERE id='receipt'").fetchone()[0] == "历史答案"


def test_calendar_group_range_and_optional_course_guards(domain):
    _, academic = domain
    snap = academic.admin_snapshot(ADMIN)
    calendar = edit(snap["calendar"])
    calendar["first_monday"] = "2026-09-08"
    fails(422, lambda: academic.save("calendar", calendar, ADMIN))
    calendar["first_monday"] = "2026-09-07"
    calendar["periods"][1]["start"] = "08:20"
    fails(422, lambda: academic.save("calendar", calendar, ADMIN))
    pattern = next(p for p in snap["patterns"] if p["id"].endswith(":E10"))
    body = edit(pattern); body["class_ids"] = ["DEMO-2026-CS-2"]
    fails(422, lambda: academic.save("patterns", body, ADMIN))
    fails(409, lambda: academic.save("links", {"class_id": "DEMO-2025-CS-1", "course_id": "CSIT999", "active": True, "expected_version": 1}, ADMIN))
    fails(422, lambda: academic.save("students", {"account_id": "one", "class_id": "unknown", "expected_version": 1}, ADMIN))


def test_create_then_archive_does_not_restore_links_on_seed_replay(domain):
    base, academic = domain
    academic.save("classes", {"id": "new-class", "name": "新演示班", "tutorial_group": None,
                              "avatar_id": "class-campus", "active": True, "expected_version": 0}, ADMIN)
    academic.save("courses", {"id": "new-course", "title": "管理员课程", "official_code": "DEMO-NEW",
                              "credits": 6, "active": True, "expected_version": 0}, ADMIN)
    academic.save("links", {"class_id": "new-class", "course_id": "new-course", "active": True, "expected_version": 0}, ADMIN)
    academic.save("patterns", {"id": "new-pattern", "course_id": "new-course", "weekday": 6,
                               "period_start": 1, "period_end": 2, "weeks_start": 1, "weeks_end": 18,
                               "odd_weeks_only": False, "tutorial_group": None, "location": "演示教室", "teacher": "",
                               "active": True, "class_ids": ["new-class"], "expected_version": 0}, ADMIN)
    link = next(l for l in academic.admin_snapshot(ADMIN)["links"] if l["class_id"] == "new-class")
    body = edit(link); body["active"] = False
    academic.save("links", body, ADMIN)
    # More importantly seed-original links survive a user's archive, too.
    original = next(l for l in academic.admin_snapshot(ADMIN)["links"] if l["class_id"] == "DEMO-2026-CS-1")
    body = edit(original); body["active"] = False
    academic.save("links", body, ADMIN)
    AcademicStore(base, clock=lambda: NOW)
    after = academic.admin_snapshot(ADMIN)
    assert not next(l for l in after["links"] if (l["class_id"], l["course_id"]) == (original["class_id"], original["course_id"]))["active"]


def test_learning_same_class_catalogue_and_group_schedule_integration(domain):
    base, academic = domain
    learning = LearningStore(base, clock=lambda: NOW)
    assert {r["id"] for r in learning.list_courses("one")} == {
        "CSIT881", "CSIT882", "CSIT883", "CSIT985", "DEMO-ETHICS-1", "DEMO-POLITICS"}
    assert learning.list_assignments("one") == []  # Source is a timetable, not invented tasks.
    assert learning.schedule("one")["timezone"] == "Asia/Shanghai"
    assert learning.schedule("one")["next_session"]["start_at"].endswith("Z")
    detail = learning.get_course("CSIT882", "one")
    assert detail["sessions"] and all(":E11:" not in r["id"] for r in detail["sessions"])
    fails(404, lambda: learning.get_course("ECTE955", "one"))
    with base.connection() as db:
        db.execute("INSERT INTO learning_enrollments VALUES ('admin','ECTE955')")
    assert [r["id"] for r in learning.list_courses("admin")] == ["ECTE955"]
    assert learning.schedule("admin")["next_session"] is None  # Unclassed keeps only old learning sessions.


def test_learning_old_receipt_read_and_original_retry_after_class_change(domain):
    base, academic = domain
    learning = LearningStore(base, clock=lambda: NOW)
    with base.connection() as db:
        db.execute("INSERT INTO learning_assignments VALUES ('before-change','CSIT881','原作业','原要求',?)",
                   (utc_text(NOW + timedelta(hours=1)),))
    submission = SubmissionCreate(request_id="original-request", text="本人历史答案")
    receipt, created = learning.submit("before-change", submission, "one")
    assert created
    academic.save("students", {"account_id": "one", "class_id": "DEMO-2026-TE", "expected_version": 1}, ADMIN)
    learning.clock = lambda: NOW + timedelta(days=2)
    assert learning.get_assignment("before-change", "one")["submission"]["text"] == "本人历史答案"
    assert learning.get_submission("before-change", "one") == receipt
    replay, created = learning.submit("before-change", submission, "one")
    assert replay == receipt and not created
    assert learning.get_course("CSIT881", "one")["assignments"][0]["submission"] == receipt
    fails(404, lambda: learning.get_submission("before-change", "admin"))
    fails(403, lambda: learning.submit("before-change", SubmissionCreate(request_id="different-request", text="另一个答案"), "one"))


def test_admin_concurrent_version_only_one_succeeds(domain):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Barrier
    _, academic = domain
    row = academic.admin_snapshot(ADMIN)["classes"][0]
    barrier = Barrier(2)
    def update(name):
        body = edit(row); body["name"] = name
        barrier.wait()
        try:
            academic.save("classes", body, ADMIN)
            return 200
        except HTTPException as exc:
            return exc.status_code
    with ThreadPoolExecutor(max_workers=2) as pool:
        futures = [pool.submit(update, name) for name in ("并发甲", "并发乙")]
        assert sorted(f.result() for f in futures) == [200, 409]


def test_new_academic_course_cannot_overwrite_legacy_learning_course(domain):
    base, academic = domain
    with base.connection() as db:
        db.execute("INSERT INTO learning_courses VALUES ('legacy','旧课程','OLD','原要求','原教师','原教室')")
    fails(409, lambda: academic.save("courses", {"id": "legacy", "title": "覆盖", "official_code": "NEW",
           "credits": 6, "active": True, "expected_version": 0}, ADMIN))
    with base.connection() as db:
        assert db.execute("SELECT name FROM learning_courses WHERE id='legacy'").fetchone()[0] == "旧课程"


def test_even_week_edit_and_mutual_exclusion(domain):
    base, academic = domain
    pattern = next(p for p in academic.admin_snapshot(ADMIN)["patterns"] if p["id"] == "TE:E6")
    body = edit(pattern)
    body.update(odd_weeks_only=False, even_weeks_only=True)
    after = academic.save("patterns", body, ADMIN)
    assert next(p for p in after["patterns"] if p["id"] == "TE:E6")["even_weeks_only"]
    with base.connection() as db:
        future = db.execute("SELECT id FROM academic_instances WHERE pattern_id='TE:E6' AND start_at>?", (utc_text(NOW),)).fetchall()
        assert future and all(int(r[0].split(":")[-1]) % 2 == 0 for r in future)
    body["expected_version"] = pattern["version"] + 1
    body["odd_weeks_only"] = True
    fails(422, lambda: academic.save("patterns", body, ADMIN))


def test_new_class_random_avatar_once_and_null_edit_keeps_existing(domain, monkeypatch):
    base, academic = domain
    calls = []
    def random_choice(choices):
        calls.append(tuple(choices))
        return "class-rocket"
    monkeypatch.setattr("backend.academic.secrets.choice", random_choice)
    body = {"id": "random-class", "name": "新班", "tutorial_group": None,
            "avatar_id": None, "active": True, "expected_version": 0}
    result = academic.save("classes", body, ADMIN)
    row = next(c for c in result["classes"] if c["id"] == "random-class")
    assert row["avatar_id"] == "class-rocket" and len(calls) == 1
    body["expected_version"] = 1; body["name"] = "改名"
    result = academic.save("classes", body, ADMIN)
    assert next(c for c in result["classes"] if c["id"] == "random-class")["avatar_id"] == "class-rocket"
    assert len(calls) == 1


def test_source_locations_do_not_treat_week_or_period_ranges_as_rooms():
    seed = json.loads(SEED_PATH.read_text(encoding="utf-8"))
    patterns = {p["id"]: p for p in seed["session_patterns"]}
    assert AcademicStore._source_people(patterns["CS、AI、SE:H11"]) == ("地点待管理员核对", "Ting Zhang")
    assert AcademicStore._source_people(patterns["CS、AI、SE:D16"]) == ("8314", "Shengbing Tang")
    assert AcademicStore._source_people(patterns["CS、AI、SE:D17"]) == ("8314", "Shengbing Tang")
    assert AcademicStore._source_people(patterns["CS、AI、SE:D18"]) == ("8314", "Shengbing Tang")
    sample = {"source": {"text": "CSIT881 lecture\nTing Zhang N510  WEEK (3-15)"}}
    assert AcademicStore._source_people(sample) == ("N510", "Ting Zhang")


def test_calendar_new_term_keeps_past_and_generates_distinct_future_ids(domain):
    base, academic = domain
    with base.connection() as db:
        past = [tuple(r) for r in db.execute("SELECT * FROM academic_instances WHERE start_at<=? ORDER BY id", (utc_text(NOW),))]
    body = edit(academic.admin_snapshot(ADMIN)["calendar"])
    body["first_monday"] = "2027-09-06"
    academic.save("calendar", body, ADMIN)
    with base.connection() as db:
        assert past == [tuple(r) for r in db.execute("SELECT * FROM academic_instances WHERE start_at<=? ORDER BY id", (utc_text(NOW),))]
        future = db.execute("SELECT * FROM academic_instances WHERE start_at>?", (utc_text(NOW),)).fetchall()
        assert len(future) == 1062
        assert all(":2027-09-06:" in r["id"] and r["start_at"] >= "2027-09-06T00:00:00Z" for r in future)
    # A restart is not a return to the fixed seed term or a regeneration of dates.
    assert AcademicStore(base, clock=lambda: NOW).admin_snapshot(ADMIN)["calendar"]["first_monday"] == "2027-09-06"


def test_calendar_edit_rejects_future_overlap_with_retained_ongoing_lesson(domain):
    base, academic = domain
    academic.save("classes", {"id": "ongoing-class", "name": "进行中演示班", "tutorial_group": None,
                 "avatar_id": None, "active": True, "expected_version": 0}, ADMIN)
    academic.save("courses", {"id": "ongoing-course", "title": "课时测试", "official_code": "DEMO-TIME",
                 "credits": None, "active": True, "expected_version": 0}, ADMIN)
    academic.save("links", {"class_id": "ongoing-class", "course_id": "ongoing-course", "active": True, "expected_version": 0}, ADMIN)
    for period in (1, 2):
        academic.save("patterns", {"id": f"ongoing-{period}", "course_id": "ongoing-course", "weekday": 1,
            "period_start": period, "period_end": period, "weeks_start": 6, "weeks_end": 6,
            "odd_weeks_only": False, "even_weeks_only": False, "tutorial_group": None,
            "location": "合成课时", "teacher": "", "active": True, "class_ids": ["ongoing-class"], "expected_version": 0}, ADMIN)
    academic.clock = lambda: datetime(2026, 10, 12, 8, 30, tzinfo=BEIJING)
    snapshot = academic.admin_snapshot(ADMIN)
    body = edit(snapshot["calendar"])
    body["periods"][0].update(start="07:00", end="07:45")
    body["periods"][1].update(start="08:35", end="09:20")
    fails(409, lambda: academic.save("calendar", body, ADMIN))
    assert academic.admin_snapshot(ADMIN) == snapshot
