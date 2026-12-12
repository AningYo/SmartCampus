"""Build a new private synthetic database for release verification only."""
from datetime import datetime, timedelta
import json
from pathlib import Path
from uuid import uuid4

from backend.academic import AcademicStore
from backend.administration import AdministrationStore, ApplicationCreate, ApplicationReview
from backend.assessment import AssessmentStore, VersionRequest
from backend.assignment_admin import AssignmentCreate, AssignmentStore, Mutation
from backend.auth_config import AuthSettings
from backend.booking import BEIJING, BookingCreate, BookingStore, utc_text
from backend.demo_bootstrap import initialize_demo
from backend.schemas import RepairCreate, Transition
from backend.store import RepairStore
from backend.tests.test_assessment import definition

NOW = datetime(2026, 11, 7, 9, tzinfo=BEIJING)


def fixture(directory: Path, now=NOW):
    directory = directory.resolve()
    directory.mkdir(mode=0o700, parents=True, exist_ok=True)
    db, credential_file = directory / "qa.sqlite3", directory / "demo-credentials.json"
    if db.exists() or credential_file.exists():
        raise ValueError("Choose a new fixture directory; existing data is never reused or overwritten")
    initialize_demo(db, credential_file, home_intelligence=True)
    accounts = json.loads(credential_file.read_text(encoding="utf-8"))["accounts"]
    store = RepairStore(db)
    settings = AuthSettings()
    actor = {}
    with store.transaction() as con:
        for row in con.execute("SELECT id,username,role FROM auth_accounts"):
            actor[row["username"]] = {"id":row["id"],"account_id":row["id"],"role":row["role"]}
        student = actor["demo_student_1"]["id"]
        class_id = con.execute("SELECT class_id FROM account_profiles WHERE account_id=?", (student,)).fetchone()[0]
        pattern = con.execute("""SELECT p.id,p.course_id FROM academic_patterns p
            JOIN academic_class_patterns cp ON cp.pattern_id=p.id
            WHERE cp.class_id=? AND cp.active=1 AND p.active=1 ORDER BY p.course_id,p.id LIMIT 1""",
            (class_id,)).fetchone()
        tomorrow = now + timedelta(days=1)
        # Only a newly created synthetic fixture is edited. The scenario owns
        # these two days, so the timetable does not depend on the weekday.
        boundary = utc_text(now.replace(hour=0,minute=0,second=0,microsecond=0))
        last = utc_text((tomorrow+timedelta(days=1)).replace(hour=0,minute=0,second=0,microsecond=0))
        con.execute("DELETE FROM academic_instances WHERE class_id=? AND start_at>=? AND start_at<?",
                    (class_id,boundary,last))
        for offset, day, start, end in [(0,now,10,11),(1,tomorrow,13,15)]:
            con.execute("""INSERT INTO academic_instances
                (id,class_id,course_id,pattern_id,start_at,end_at,location,room_id,event_id)
                VALUES (?,?,?,?,?,?,?,?,?)""",
                (f"campus-release-class-{offset}",class_id,pattern["course_id"],pattern["id"],
                 utc_text(day.replace(hour=start,minute=0,second=0,microsecond=0)),
                 utc_text(day.replace(hour=end,minute=0,second=0,microsecond=0)),"N101",None,f"campus-qa-event-{offset}"))
        con.execute("UPDATE account_profiles SET dorm=?,phone=? WHERE account_id=?",
                    ("南湖3栋512","13800000000",student))
    person = actor["demo_student_1"]
    academic = actor["demo_teaching"]
    close = utc_text(now + timedelta(days=2))
    opens = utc_text(now - timedelta(hours=2))
    assignments = AssignmentStore(store, clock=lambda: now)
    a, _ = assignments.create(AssignmentCreate(request_id="campus-qa-assignment",course_id=pattern["course_id"],
        class_ids=[class_id],title="发布验收作业",description="请写一段验收说明。",open_at=opens,close_at=close),academic)
    assignments.publication(a["id"], Mutation(expected_version=a["edit_version"],request_id="campus-qa-assignment-publish"),academic)
    assessments = AssessmentStore(store, settings, clock=lambda: now)
    q, _ = assessments.create(definition(request_id="campus-qa-quiz",course_id=pattern["course_id"],
        class_ids=[class_id],title="发布验收测验",open_at=opens,close_at=close),academic)
    assessments.publication(q["id"], VersionRequest(expected_version=q["edit_version"]),academic)
    repairs, _ = store.create(RepairCreate(request_id="campus-qa-repair",device="其他",location="南湖3栋512",
        description="寝室厕所无法冲水",phone="13800000000"),person)
    store.transition(repairs["id"], Transition(expected_status="pending",status="working",note="合成维修处理中"),
                     actor["demo_repairs"])
    documents = AdministrationStore(store)
    application, _ = documents.create(ApplicationCreate(request_id="campus-qa-document",material="在读证明",
        language="中文",purpose="校园交流活动"),person)
    documents.review(application["id"], ApplicationReview(expected_version=application["version"],
        expected_status="review",status="returned",note="请补充活动日期"),actor["demo_materials"])
    bookings = BookingStore(store, clock=lambda: now)
    court = next(row for row in bookings.resources() if row["kind"] == "badminton")
    held, _ = bookings.create(BookingCreate(request_id="campus-qa-booking",resource_id=court["id"],
        start_at=utc_text(tomorrow.replace(hour=15,minute=0,second=0,microsecond=0))),person["id"])
    return db, accounts, {"assignment":a["id"],"assessment":q["id"],"repair":repairs["id"],
                         "material":application["id"],"booking":held["id"],"course_id":pattern["course_id"]}
