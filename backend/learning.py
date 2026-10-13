"""M02 durable text receipts and M01 projections of the same account-owned SQL data."""
import sqlite3
from datetime import date, datetime, time, timedelta, timezone
from typing import Callable
from uuid import uuid4

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field, field_validator

from .auth_config import AuthSettings
from .store import RepairStore

# Contemporary Asia/Shanghai is UTC+08:00 without DST; no Windows tzdata dependency.
BEIJING = timezone(timedelta(hours=8), name="Asia/Shanghai")


def utc_text(moment: datetime) -> str:
    return moment.astimezone(timezone.utc).isoformat(timespec="microseconds").replace("+00:00", "Z")


def utc_time(value: str) -> datetime:
    return datetime.fromisoformat(value.replace("Z", "+00:00")).astimezone(timezone.utc)


class SubmissionCreate(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, str_strip_whitespace=True)
    request_id: str = Field(min_length=8, max_length=80, pattern=r"^[A-Za-z0-9_-]+$")
    text: str = Field(min_length=1, max_length=5000)

    @field_validator("text")
    @classmethod
    def plain_text(cls, value: str) -> str:
        if "\x00" in value:
            raise ValueError("作业文本不能包含空字符")
        return value


class LearningStore:
    def __init__(self, store: RepairStore, auth_settings: AuthSettings | None = None,
                 clock: Callable[[], datetime] | None = None):
        self.store = store
        self.clock = clock or (lambda: datetime.now(timezone.utc))
        with store.connection() as db:
            db.executescript("""
                CREATE TABLE IF NOT EXISTS learning_courses (
                    id TEXT PRIMARY KEY, name TEXT NOT NULL, code TEXT NOT NULL,
                    description TEXT NOT NULL, teacher TEXT NOT NULL, location TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS learning_enrollments (
                    student_id TEXT NOT NULL REFERENCES auth_accounts(id),
                    course_id TEXT NOT NULL REFERENCES learning_courses(id),
                    PRIMARY KEY(student_id,course_id)
                );
                CREATE TABLE IF NOT EXISTS learning_sessions (
                    id TEXT PRIMARY KEY, course_id TEXT NOT NULL REFERENCES learning_courses(id),
                    start_at TEXT NOT NULL, end_at TEXT NOT NULL, location TEXT NOT NULL,
                    CHECK(end_at > start_at)
                );
                CREATE INDEX IF NOT EXISTS learning_session_course ON learning_sessions(course_id,start_at);
                CREATE TABLE IF NOT EXISTS learning_assignments (
                    id TEXT PRIMARY KEY, course_id TEXT NOT NULL REFERENCES learning_courses(id),
                    title TEXT NOT NULL, description TEXT NOT NULL, due_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS learning_submissions (
                    id TEXT PRIMARY KEY, student_id TEXT NOT NULL REFERENCES auth_accounts(id),
                    assignment_id TEXT NOT NULL REFERENCES learning_assignments(id),
                    request_id TEXT NOT NULL, text TEXT NOT NULL,
                    submitted_at TEXT NOT NULL,
                    UNIQUE(student_id,request_id), UNIQUE(student_id,assignment_id),
                    CHECK(length(text) BETWEEN 1 AND 5000)
                );
                CREATE TABLE IF NOT EXISTS learning_demo_seed (
                    id TEXT PRIMARY KEY CHECK(id='learning-v1'), initialized_at TEXT NOT NULL
                );
            """)
        if auth_settings is not None:
            # Revalidate even programmatic injection; never seed in production or implicit mode.
            settings = AuthSettings.model_validate(auth_settings.model_dump())
            if settings.environment == "local" and settings.bootstrap_development_accounts:
                self.initialize_demo(settings)

    def now(self) -> datetime:
        moment = self.clock()
        if moment.tzinfo is None or moment.utcoffset() is None:
            raise ValueError("Learning clock must be timezone-aware")
        return moment.astimezone(timezone.utc)

    def initialize_demo(self, settings: AuthSettings):
        settings = AuthSettings.model_validate(settings.model_dump())
        if settings.environment != "local" or not settings.bootstrap_development_accounts:
            return
        with self.store.transaction() as db:
            if db.execute("SELECT 1 FROM learning_demo_seed WHERE id='learning-v1'").fetchone():
                return
            now = self.now()
            today = now.astimezone(BEIJING).date()
            monday = today - timedelta(days=today.weekday())
            courses = (
                ("course-db", "数据库系统", "CSIT-DB", "合成课程：关系模型与数据查询。", "陈老师（演示）", "教学楼A201"),
                ("course-systems", "系统分析与设计", "CSIT-SA", "合成课程：需求、模型与系统设计。", "王老师（演示）", "教学楼B302"),
                ("course-ux", "交互设计", "CSIT-UX", "合成课程：界面设计与可用性。", "李老师（演示）", "教学楼C105"),
            )
            for course in courses:
                db.execute("INSERT OR IGNORE INTO learning_courses VALUES (?,?,?,?,?,?)", course)
            students = db.execute("SELECT id FROM auth_accounts WHERE role='student' ORDER BY username,id").fetchall()
            for index, student in enumerate(students):
                selected = ("course-db", "course-systems" if index % 2 == 0 else "course-ux")
                for course_id in selected:
                    db.execute("INSERT OR IGNORE INTO learning_enrollments VALUES (?,?)", (student["id"], course_id))
            # Concrete instances, persisted once: this week and next week, never shifted on restart.
            for day_offset in range(14):
                day = monday + timedelta(days=day_offset)
                for course, hour in zip(courses, (9, 14, 16)):
                    start = datetime.combine(day, time(hour), BEIJING)
                    db.execute("INSERT OR IGNORE INTO learning_sessions VALUES (?,?,?,?,?)", (
                        f"session-{course[0]}-{day.isoformat()}", course[0], utc_text(start),
                        utc_text(start + timedelta(hours=1)), course[5],
                    ))
            assignments = (
                ("assignment-db-01", "course-db", "关系模型练习", "请以纯文本解释一个关系模型设计。（模拟提交）", now + timedelta(hours=24)),
                ("assignment-systems-01", "course-systems", "需求分析说明", "请以纯文本描述一个需求场景。（模拟提交）", now + timedelta(hours=48)),
                ("assignment-ux-01", "course-ux", "界面观察记录", "请以纯文本记录界面观察结果。（模拟提交）", now + timedelta(hours=72)),
                ("assignment-db-overdue", "course-db", "数据查询回顾", "已截止的合成作业，用于展示逾期状态。", now - timedelta(hours=1)),
            )
            for aid, cid, title, description, deadline in assignments:
                db.execute("INSERT OR IGNORE INTO learning_assignments VALUES (?,?,?,?,?)",
                           (aid, cid, title, description, utc_text(deadline)))
            db.execute("INSERT INTO learning_demo_seed VALUES ('learning-v1',?)", (utc_text(now),))

    @staticmethod
    def student(db, account_id: str):
        row = db.execute("SELECT role FROM auth_accounts WHERE id=?", (account_id,)).fetchone()
        if row is None or row["role"] != "student":
            raise HTTPException(403, "仅学生账户可访问自己的学习数据")

    @staticmethod
    def academic_ids(db, account_id: str):
        # Existing unassociated accounts continue to use their original enrollment.
        if not db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='account_profiles'").fetchone():
            return None
        from .academic import AcademicStore
        return AcademicStore.active_course_ids(db, account_id)

    @staticmethod
    def course_condition(db, account_id: str, alias="a"):
        ids = LearningStore.academic_ids(db, account_id)
        if ids is None:
            return f"{alias}.course_id IN (SELECT course_id FROM learning_enrollments WHERE student_id=?)", [account_id]
        return f"{alias}.course_id IN ({','.join('?' for _ in ids) or 'NULL'})", ids

    @staticmethod
    def course_access(db, course_id: str, account_id: str) -> dict:
        condition, values = LearningStore.course_condition(db, account_id, "c")
        row = db.execute(f"""SELECT c.* FROM learning_courses c WHERE c.id=? AND
            (c.id IN (SELECT a.course_id FROM learning_assignments a WHERE a.id IN
              (SELECT assignment_id FROM learning_submissions WHERE student_id=?)) OR
             {condition.replace('c.course_id','c.id')})""",
            [course_id,account_id,*values]).fetchone()
        if row is None:
            raise HTTPException(404, "未找到可访问的课程")
        return dict(row)

    @staticmethod
    def assignment_access(db, assignment_id: str, account_id: str) -> dict:
        condition, values = LearningStore.course_condition(db, account_id)
        row = db.execute(f"""SELECT a.*,c.name AS course_name FROM learning_assignments a
                            JOIN learning_courses c ON c.id=a.course_id
                            WHERE a.id=? AND ({condition} OR EXISTS
                            (SELECT 1 FROM learning_submissions s WHERE s.assignment_id=a.id AND s.student_id=?))""",
                            [assignment_id,*values,account_id]).fetchone()
        if row is None:
            raise HTTPException(404, "未找到可访问的作业")
        return dict(row)

    @staticmethod
    def receipt(db, assignment_id: str, account_id: str) -> dict | None:
        row = db.execute("SELECT * FROM learning_submissions WHERE assignment_id=? AND student_id=?",
                         (assignment_id, account_id)).fetchone()
        return dict(row) if row is not None else None

    def assignment_record(self, db, row: dict, account_id: str, now: datetime) -> dict:
        receipt = self.receipt(db, row["id"], account_id)
        remaining = utc_time(row["due_at"]) - now
        return {**row, "status": "submitted" if receipt else "pending", "submission": receipt,
                "overdue": receipt is None and remaining <= timedelta(0),
                "urgent": receipt is None and timedelta(0) < remaining <= timedelta(hours=48)}

    def assignments(self, db, account_id: str, now: datetime, course_id: str | None = None) -> list[dict]:
        condition, values = self.course_condition(db, account_id)
        sql = f"""SELECT a.*,c.name AS course_name FROM learning_assignments a
                 JOIN learning_courses c ON c.id=a.course_id
                 WHERE ({condition} OR EXISTS (SELECT 1 FROM learning_submissions s
                    WHERE s.assignment_id=a.id AND s.student_id=?))"""
        values = [*values,account_id]
        if course_id is not None:
            sql += " AND a.course_id=?"
            values.append(course_id)
        return [self.assignment_record(db, dict(row), account_id, now)
                for row in db.execute(sql + " ORDER BY a.due_at,a.id", values)]

    @staticmethod
    def sessions(db, account_id: str, course_id: str | None = None) -> list[dict]:
        if LearningStore.academic_ids(db, account_id) is not None:
            from .academic import AcademicStore
            return AcademicStore.session_rows(db, account_id, course_id) or []
        sql = """SELECT s.*,c.name AS course_name FROM learning_sessions s
                 JOIN learning_courses c ON c.id=s.course_id
                 JOIN learning_enrollments e ON e.course_id=s.course_id WHERE e.student_id=?"""
        values = [account_id]
        if course_id is not None:
            sql += " AND s.course_id=?"
            values.append(course_id)
        return [dict(row) for row in db.execute(sql + " ORDER BY s.start_at,s.id", values)]

    def list_courses(self, account_id: str) -> list[dict]:
        with self.store.connection() as db:
            self.student(db, account_id)
            condition, values = self.course_condition(db, account_id, "a")
            return [dict(row) for row in db.execute(f"SELECT a.* FROM learning_courses a WHERE {condition.replace('a.course_id','a.id')} ORDER BY a.code,a.id", values)]

    def get_course(self, course_id: str, account_id: str) -> dict:
        with self.store.connection() as db:
            self.student(db, account_id)
            course = self.course_access(db, course_id, account_id)
            return {**course, "sessions": self.sessions(db, account_id, course_id),
                    "assignments": self.assignments(db, account_id, self.now(), course_id)}

    def list_assignments(self, account_id: str) -> list[dict]:
        with self.store.connection() as db:
            self.student(db, account_id)
            return self.assignments(db, account_id, self.now())

    def get_assignment(self, assignment_id: str, account_id: str) -> dict:
        with self.store.connection() as db:
            self.student(db, account_id)
            row = self.assignment_access(db, assignment_id, account_id)
            return self.assignment_record(db, row, account_id, self.now())

    def get_submission(self, assignment_id: str, account_id: str) -> dict | None:
        with self.store.connection() as db:
            self.student(db, account_id)
            self.assignment_access(db, assignment_id, account_id)
            return self.receipt(db, assignment_id, account_id)

    def submit(self, assignment_id: str, data: SubmissionCreate, account_id: str) -> tuple[dict, bool]:
        with self.store.transaction() as db:
            self.student(db, account_id)
            old = db.execute("SELECT * FROM learning_submissions WHERE student_id=? AND request_id=?",
                             (account_id, data.request_id)).fetchone()
            if old:
                if old["assignment_id"] != assignment_id or old["text"] != data.text:
                    raise HTTPException(409, "同一请求标识不能用于不同作业或内容")
                return dict(old), False
            assignment = self.assignment_access(db, assignment_id, account_id)
            condition, values = self.course_condition(db, account_id)
            if not db.execute(f"SELECT 1 FROM learning_assignments a WHERE a.id=? AND {condition}", [assignment_id,*values]).fetchone():
                raise HTTPException(403, "该作业不属于当前班级；已有提交仍可查看")
            if self.receipt(db, assignment_id, account_id) is not None:
                raise HTTPException(409, "该作业已提交，请查看原回执")
            now = self.now()
            if utc_time(assignment["due_at"]) <= now:
                raise HTTPException(409, "该作业已截止，不能提交")
            try:
                db.execute("INSERT INTO learning_submissions VALUES (?,?,?,?,?,?)", (
                    "SUB-" + uuid4().hex, account_id, assignment_id, data.request_id, data.text, utc_text(now),
                ))
            except sqlite3.IntegrityError:
                raise HTTPException(409, "该请求或作业已有提交，请查看回执") from None
            return self.receipt(db, assignment_id, account_id), True

    def schedule(self, account_id: str) -> dict:
        with self.store.connection() as db:
            self.student(db, account_id)
            now = self.now()
            today = now.astimezone(BEIJING).date()
            week_start = today - timedelta(days=today.weekday())
            week_end = week_start + timedelta(days=6)
            sessions = self.sessions(db, account_id)
            assignments = self.assignments(db, account_id, now)
            future = [row for row in sessions if utc_time(row["start_at"]) > now]
            return {"timezone": "Asia/Shanghai", "now": utc_text(now), "today": today.isoformat(),
                    "week_start": week_start.isoformat(), "week_end": week_end.isoformat(),
                    "today_sessions": [row for row in sessions if utc_time(row["start_at"]).astimezone(BEIJING).date() == today],
                    "week_sessions": [row for row in sessions if week_start <= utc_time(row["start_at"]).astimezone(BEIJING).date() <= week_end],
                    "next_session": future[0] if future else None,
                    "upcoming_assignments": [row for row in assignments if row["urgent"]],
                    "overdue_assignments": [row for row in assignments if row["overdue"]]}

    def schedule_scope(self, account_id: str, scope: str = "today", start_date: str | None = None,
                       end_date: str | None = None, day_part: str | None = None,
                       course_id: str | None = None, minute_of_day: int | None = None) -> dict:
        """Refresh a semantic home query using real account-owned rows only.

        Relative today/week remain relative on every read; explicit date ranges
        remain fixed. No parser, seed, transaction or business write is invoked.
        The existing unscoped schedule response stays completely unchanged.
        """
        parts = {"morning": (8, 12), "afternoon": (12, 18), "evening": (18, 22)}
        if scope not in {"today", "week", "date", "next"} or (day_part is not None and day_part not in parts):
            raise HTTPException(422, "学习查询范围不合法")
        if minute_of_day is not None and (isinstance(minute_of_day, bool) or not isinstance(minute_of_day, int)
                                          or not 0 <= minute_of_day < 1440):
            raise HTTPException(422, "查询时刻不合法")
        with self.store.connection() as db:
            self.student(db, account_id)
            now = self.now()
            today = now.astimezone(BEIJING).date()
            if scope == "date":
                try:
                    if not start_date or date.fromisoformat(start_date).isoformat() != start_date:
                        raise ValueError()
                    first = date.fromisoformat(start_date)
                    last = date.fromisoformat(end_date or start_date)
                    if end_date and last.isoformat() != end_date:
                        raise ValueError()
                    if last < first or (last - first).days > 366:
                        raise ValueError()
                except (TypeError, ValueError):
                    raise HTTPException(422, "请提供有效的查询日期范围") from None
            else:
                first = today - timedelta(days=today.weekday()) if scope == "week" else today
                last = first + timedelta(days=6) if scope == "week" else first
            if course_id is not None:
                self.course_access(db, course_id, account_id)
            sessions = self.sessions(db, account_id, course_id)
            metadata = {"timezone": "Asia/Shanghai", "now": utc_text(now),
                        "start_date": first.isoformat(), "end_date": last.isoformat(),
                        "day_part": day_part, "minute_of_day": minute_of_day}
            if scope == "next":
                future = [row for row in sessions if utc_time(row["start_at"]) > now]
                return {"kind": "next", "session": future[0] if future else None, **metadata}

            def matches(row):
                start = utc_time(row["start_at"]).astimezone(BEIJING)
                end = utc_time(row["end_at"]).astimezone(BEIJING)
                if not first <= start.date() <= last:
                    return False
                if minute_of_day is not None:
                    point = datetime.combine(start.date(), time(minute_of_day // 60, minute_of_day % 60), BEIJING)
                    if not start <= point < end:
                        return False
                if day_part:
                    low, high = parts[day_part]
                    left = datetime.combine(start.date(), time(low), BEIJING)
                    right = datetime.combine(start.date(), time(high), BEIJING)
                    if not start < right or not end > left:
                        return False
                return True

            return {"kind": "schedule", "sessions": [row for row in sessions if matches(row)], **metadata}
