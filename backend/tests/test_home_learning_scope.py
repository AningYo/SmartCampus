"""HF-03 scoped refresh stays read-only, Beijing-relative and account-owned."""
from datetime import datetime, timedelta

import pytest
from fastapi import HTTPException

from backend.learning import BEIJING, LearningStore, utc_text
from backend.store import RepairStore


@pytest.fixture
def domain(tmp_path):
    base = RepairStore(tmp_path / "scoped.sqlite3")
    with base.connection() as db:
        db.execute("CREATE TABLE auth_accounts(id TEXT PRIMARY KEY,role TEXT)")
        db.executemany("INSERT INTO auth_accounts VALUES (?,?)", [("one", "student"), ("two", "student"), ("staff", "staff")])
    clock = [datetime(2026, 10, 11, 16, tzinfo=BEIJING)]
    learning = LearningStore(base, clock=lambda: clock[0])
    with base.transaction() as db:
        for cid in ("course-a", "course-b"):
            db.execute("INSERT INTO learning_courses VALUES (?,?,?,?,?,?)", (cid, cid, cid, "合成课程", "", ""))
        db.executemany("INSERT INTO learning_enrollments VALUES (?,?)", [("one", "course-a"), ("two", "course-b")])
        for sid, cid, day, hour, minute, length in (
            ("overlap-morning", "course-a", 11, 7, 30, 60),
            ("overlap-noon", "course-a", 11, 11, 30, 60),
            ("overlap-evening", "course-a", 11, 17, 30, 60),
            ("tonight", "course-a", 11, 19, 0, 60),
            ("tomorrow", "course-a", 12, 9, 0, 60),
            ("other-account", "course-b", 11, 14, 0, 60),
        ):
            start = datetime(2026, 10, day, hour, minute, tzinfo=BEIJING)
            db.execute("INSERT INTO learning_sessions VALUES (?,?,?,?,?)", (sid, cid, utc_text(start), utc_text(start + timedelta(minutes=length)), "合成教室"))
    return base, learning, clock


def snapshot(base):
    with base.connection() as db:
        tables = [r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")]
        return {name: [tuple(r) for r in db.execute(f'SELECT * FROM "{name}" ORDER BY 1')] for name in tables}


def test_relative_today_and_week_roll_over_beijing_midnight_without_writes(domain):
    base, learning, clock = domain
    before = snapshot(base)
    sunday = learning.schedule_scope("one", "today")
    assert sunday["start_date"] == "2026-10-11"
    assert len(sunday["sessions"]) == 4
    assert learning.schedule_scope("one", "week")["start_date"] == "2026-10-05"
    clock[0] = datetime(2026, 10, 12, 0, 0, tzinfo=BEIJING)
    monday = learning.schedule_scope("one", "today", start_date="2026-10-11")
    assert monday["start_date"] == "2026-10-12" and [r["id"] for r in monday["sessions"]] == ["tomorrow"]
    assert learning.schedule_scope("one", "week")["start_date"] == "2026-10-12"
    assert snapshot(base) == before


def test_day_part_uses_overlap_and_explicit_minute_has_exclusive_end(domain):
    _, learning, _ = domain
    assert [r["id"] for r in learning.schedule_scope("one", day_part="morning")["sessions"]] == ["overlap-morning", "overlap-noon"]
    assert [r["id"] for r in learning.schedule_scope("one", day_part="afternoon")["sessions"]] == ["overlap-noon", "overlap-evening"]
    assert [r["id"] for r in learning.schedule_scope("one", day_part="evening")["sessions"]] == ["overlap-evening", "tonight"]
    assert [r["id"] for r in learning.schedule_scope("one", minute_of_day=12*60)["sessions"]] == ["overlap-noon"]
    assert learning.schedule_scope("one", minute_of_day=12*60+30)["sessions"] == []


def test_fixed_range_next_boundary_and_course_scope(domain):
    _, learning, clock = domain
    assert learning.schedule_scope("one", "date", "2026-10-12")["sessions"][0]["id"] == "tomorrow"
    assert learning.schedule_scope("one", "next", course_id="course-a")["session"]["id"] == "overlap-evening"
    clock[0] = datetime(2026, 10, 11, 17, 30, tzinfo=BEIJING)
    assert learning.schedule_scope("one", "next")["session"]["id"] == "tonight"
    clock[0] += timedelta(days=30)
    assert learning.schedule_scope("one", "next")["session"] is None
    assert learning.schedule_scope("one", "date", "2026-10-12")["sessions"][0]["id"] == "tomorrow"


@pytest.mark.parametrize("params", [
    {"scope": "fake"}, {"day_part": "midnight"}, {"minute_of_day": -1}, {"minute_of_day": 1440},
    {"minute_of_day": True}, {"scope": "date"}, {"scope": "date", "start_date": "2026-02-30"},
    {"scope": "date", "start_date": "2026-10-12", "end_date": "2026-10-11"},
])
def test_invalid_scope_rejected_without_write(domain, params):
    base, learning, _ = domain
    before = snapshot(base)
    with pytest.raises(HTTPException) as caught:
        learning.schedule_scope("one", **params)
    assert caught.value.status_code == 422
    assert snapshot(base) == before


def test_other_course_and_nonstudent_refused_legacy_response_unchanged(domain):
    _, learning, _ = domain
    with pytest.raises(HTTPException) as caught:
        learning.schedule_scope("one", course_id="course-b")
    assert caught.value.status_code == 404
    for actor in ("staff", "missing"):
        with pytest.raises(HTTPException) as caught:
            learning.schedule_scope(actor)
        assert caught.value.status_code == 403
    assert "sessions" not in learning.schedule("one") and "today_sessions" in learning.schedule("one")
