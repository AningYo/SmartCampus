"""Additive demo academic catalogue, class-owned timetables and explicit admin edits.

The workbook seed never supplies accounts, assignments or grades. Historical instances
remain unchanged; administrative edits regenerate only classes' not-yet-started lessons.
"""
import json
import re
import secrets
import sqlite3
from datetime import date, datetime, time, timedelta, timezone
from pathlib import Path
from typing import Callable

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator, model_validator

from .store import RepairStore
from .resources import ResourceStore
from .occupancy import require_free, instant

BEIJING = timezone(timedelta(hours=8), name="Asia/Shanghai")
SEED_PATH = Path(__file__).parent / "data" / "academic" / "academic-demo-v1.json"
CLASS_AVATARS = ("class-rocket", "class-circuit", "class-campus", "class-book")


def utc_text(moment: datetime) -> str:
    return moment.astimezone(timezone.utc).isoformat(timespec="microseconds").replace("+00:00", "Z")


class Edit(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, str_strip_whitespace=True, hide_input_in_errors=True)
    expected_version: int = Field(ge=0)

    @field_validator("*", mode="before")
    @classmethod
    def no_null(cls, value):
        if isinstance(value, str) and "\x00" in value:
            raise ValueError("字段不能包含空字符")
        return value


class ClassEdit(Edit):
    id: str = Field(min_length=1, max_length=80)
    name: str = Field(min_length=1, max_length=80)
    tutorial_group: int | None = Field(default=None, ge=1, le=99)
    avatar_id: str | None = None
    active: bool = True

    @field_validator("avatar_id")
    @classmethod
    def avatar(cls, value):
        if value is not None and value not in CLASS_AVATARS:
            raise ValueError("请选择班级头像")
        return value


class CourseEdit(Edit):
    id: str = Field(min_length=1, max_length=80)
    title: str = Field(min_length=1, max_length=160)
    official_code: str = Field(min_length=1, max_length=80)
    credits: float | None = Field(default=None, ge=0, le=100)
    active: bool = True


class LinkEdit(Edit):
    class_id: str = Field(min_length=1, max_length=80)
    course_id: str = Field(min_length=1, max_length=80)
    active: bool = True


class PatternEdit(Edit):
    id: str = Field(min_length=1, max_length=120)
    course_id: str = Field(min_length=1, max_length=80)
    weekday: int = Field(ge=1, le=7)
    period_start: int = Field(ge=1, le=12)
    period_end: int = Field(ge=1, le=12)
    weeks_start: int = Field(ge=1, le=30)
    weeks_end: int = Field(ge=1, le=30)
    odd_weeks_only: bool = False
    even_weeks_only: bool = False
    tutorial_group: int | None = Field(default=None, ge=1, le=99)
    location: str = Field(min_length=1, max_length=100)
    room_id: str | None = Field(default=None, min_length=1, max_length=40)
    teacher: str = Field(default="", max_length=100)
    active: bool = True
    class_ids: list[str] = Field(min_length=1, max_length=100)

    @model_validator(mode="after")
    def ranges(self):
        if self.period_end < self.period_start or self.weeks_end < self.weeks_start:
            raise ValueError("节次或周次起止不合法")
        if len(set(self.class_ids)) != len(self.class_ids):
            raise ValueError("班级不能重复")
        if self.odd_weeks_only and self.even_weeks_only:
            raise ValueError("不能同时选择单周和双周")
        return self


class Period(BaseModel):
    model_config = Edit.model_config
    period: int = Field(ge=1, le=12)
    start: str = Field(pattern=r"^(?:[01]\d|2[0-3]):[0-5]\d$")
    end: str = Field(pattern=r"^(?:[01]\d|2[0-3]):[0-5]\d$")


class CalendarEdit(Edit):
    first_monday: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    teaching_weeks: int = Field(ge=1, le=30)
    periods: list[Period] = Field(min_length=12, max_length=12)

    @model_validator(mode="after")
    def clocks(self):
        try:
            monday = date.fromisoformat(self.first_monday)
        except ValueError as exc:
            raise ValueError("学期日期不合法") from exc
        if monday.weekday() != 0:
            raise ValueError("第一周起始日期必须为周一")
        if [p.period for p in self.periods] != list(range(1, 13)):
            raise ValueError("节次必须为顺序排列的 1–12")
        previous = "00:00"
        for p in self.periods:
            if p.start < previous or p.end <= p.start:
                raise ValueError("节次时钟不能重叠且结束必须晚于开始")
            previous = p.end
        return self


class StudentEdit(Edit):
    account_id: str = Field(min_length=1, max_length=80)
    class_id: str = Field(min_length=1, max_length=80)


EDIT_MODELS = {"classes": ClassEdit, "courses": CourseEdit, "links": LinkEdit,
               "patterns": PatternEdit, "calendar": CalendarEdit, "students": StudentEdit}


class AcademicStore:
    def __init__(self, store: RepairStore, auth_settings=None,
                 clock: Callable[[], datetime] | None = None):
        self.store = store
        self.clock = clock or (lambda: datetime.now(timezone.utc))
        with store.connection() as db:
            db.executescript("""
                CREATE TABLE IF NOT EXISTS academic_classes (
                    id TEXT PRIMARY KEY,name TEXT NOT NULL,tutorial_group INTEGER,
                    avatar_id TEXT NOT NULL,active INTEGER NOT NULL CHECK(active IN (0,1)),version INTEGER NOT NULL);
                CREATE TABLE IF NOT EXISTS academic_courses (
                    id TEXT PRIMARY KEY,title TEXT NOT NULL,official_code TEXT NOT NULL,credits REAL,
                    active INTEGER NOT NULL CHECK(active IN (0,1)),version INTEGER NOT NULL);
                CREATE TABLE IF NOT EXISTS academic_links (
                    class_id TEXT REFERENCES academic_classes(id),course_id TEXT REFERENCES academic_courses(id),
                    active INTEGER NOT NULL CHECK(active IN (0,1)),version INTEGER NOT NULL,
                    PRIMARY KEY(class_id,course_id));
                CREATE TABLE IF NOT EXISTS academic_patterns (
                    id TEXT PRIMARY KEY,course_id TEXT NOT NULL REFERENCES academic_courses(id),weekday INTEGER NOT NULL,
                    period_start INTEGER NOT NULL,period_end INTEGER NOT NULL,weeks_start INTEGER NOT NULL,weeks_end INTEGER NOT NULL,
                    odd_weeks_only INTEGER NOT NULL,tutorial_group INTEGER,location TEXT NOT NULL,teacher TEXT NOT NULL,
                    source_json TEXT NOT NULL,active INTEGER NOT NULL CHECK(active IN (0,1)),version INTEGER NOT NULL,
                    even_weeks_only INTEGER NOT NULL DEFAULT 0 CHECK(even_weeks_only IN (0,1)));
                CREATE TABLE IF NOT EXISTS academic_class_patterns (
                    class_id TEXT REFERENCES academic_classes(id),pattern_id TEXT REFERENCES academic_patterns(id),
                    active INTEGER NOT NULL CHECK(active IN (0,1)),PRIMARY KEY(class_id,pattern_id));
                CREATE TABLE IF NOT EXISTS academic_calendar (
                    id TEXT PRIMARY KEY CHECK(id='current'),first_monday TEXT NOT NULL,teaching_weeks INTEGER NOT NULL,
                    periods_json TEXT NOT NULL,version INTEGER NOT NULL);
                CREATE TABLE IF NOT EXISTS academic_instances (
                    id TEXT PRIMARY KEY,class_id TEXT NOT NULL REFERENCES academic_classes(id),
                    course_id TEXT NOT NULL REFERENCES academic_courses(id),pattern_id TEXT NOT NULL REFERENCES academic_patterns(id),
                    start_at TEXT NOT NULL,end_at TEXT NOT NULL,location TEXT NOT NULL,CHECK(end_at > start_at));
                CREATE INDEX IF NOT EXISTS academic_instance_class ON academic_instances(class_id,start_at);
                CREATE TABLE IF NOT EXISTS academic_seed_ledger (id TEXT PRIMARY KEY,initialized_at TEXT NOT NULL);
            """)
            # Additive compatibility with an earlier local academic database, no table rebuild.
            if "even_weeks_only" not in {r["name"] for r in db.execute("PRAGMA table_info(academic_patterns)")}:
                db.execute("ALTER TABLE academic_patterns ADD COLUMN even_weeks_only INTEGER NOT NULL DEFAULT 0 CHECK(even_weeks_only IN (0,1))")
            for table, additions in (('academic_patterns', [('room_id', 'TEXT')]),
                                     ('academic_instances', [('room_id', 'TEXT'), ('event_id', 'TEXT')])):
                for column, kind in additions:
                    if column not in {r['name'] for r in db.execute(f'PRAGMA table_info({table})')}:
                        db.execute(f'ALTER TABLE {table} ADD COLUMN {column} {kind}')
        ResourceStore(store, self.clock)
        # The production service never publishes demo courses/lessons during startup.
        # Deployment's explicit bootstrap CLI calls initialize_seed separately.
        if auth_settings is None or getattr(auth_settings, 'environment', 'local') == 'local':
            self.initialize_seed()

    def now(self):
        moment = self.clock()
        if moment.tzinfo is None or moment.utcoffset() is None:
            raise ValueError("Academic clock must be timezone-aware")
        return moment.astimezone(timezone.utc)

    @staticmethod
    def _source_people(pattern):
        # Keep exact source tokens, not inferred campus locations or teacher identities.
        stripped = re.sub(r"\bweek\s*\([^)]*\)", "", pattern["source"]["text"], flags=re.IGNORECASE)
        lines = [line.strip() for line in stripped.splitlines() if line.strip()]
        candidate = lines[-1] if lines else ""
        found = re.search(r"\b(?:N\d{3,4}|\d{4})\s*$", candidate)
        teacher = candidate[:found.start()].strip() if found else ""
        if found and not teacher and len(lines) > 1:
            teacher = lines[-2]
        # A numeric range might denote periods/weeks; never present it as a room.
        if not found and len(lines) > 1:
            teacher = re.sub(r"\s+\d+\s*[-–]\s*\d+\s*$", "", candidate)
        teacher = re.sub(r"^(?:lec|tut|lab|workshop|pra)\s+", "", teacher, flags=re.IGNORECASE)
        if len(lines) == 1 or re.search(r"(?:CSIT|CSCI|ECTE|ENGG)\d", teacher):
            teacher = ""
        return found.group(0).strip() if found else "地点待管理员核对", teacher

    def initialize_seed(self):
        seed = json.loads(SEED_PATH.read_text(encoding="utf-8"))
        with self.store.transaction() as db:
            initial = db.execute("SELECT 1 FROM academic_seed_ledger WHERE id='academic-demo-v1'").fetchone() is None
            cal = seed["calendar"]
            db.execute("INSERT OR IGNORE INTO academic_calendar VALUES ('current',?,?,?,1)",
                       (cal["first_monday"], cal["teaching_weeks"], json.dumps(cal["periods"])))
            for course in seed["courses"]:
                db.execute("INSERT OR IGNORE INTO academic_courses VALUES (?,?,?,?,1,1)",
                           (course["id"], course["title"], course["official_code"] or course["id"], course["credits"]))
                db.execute("INSERT OR IGNORE INTO learning_courses VALUES (?,?,?,?,?,?)",
                           (course["id"], course["title"], course["official_code"] or course["id"], "演示班级课程，非学校系统数据。", "", ""))
            for pattern in seed["session_patterns"]:
                location, teacher = self._source_people(pattern)
                db.execute("""INSERT OR IGNORE INTO academic_patterns
                    (id,course_id,weekday,period_start,period_end,weeks_start,weeks_end,odd_weeks_only,tutorial_group,
                    location,teacher,source_json,active,version) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,1,1)""",
                           (pattern["id"], pattern["course_id"], pattern["weekday"], pattern["period_start"],
                            pattern["period_end"], *pattern["weeks"], int(pattern["odd_weeks_only"]),
                            pattern["tutorial_group"], location, teacher, json.dumps(pattern, ensure_ascii=False)))
            for cl in seed["classes"]:
                if not db.execute("SELECT 1 FROM academic_classes WHERE id=?", (cl["id"],)).fetchone():
                    db.execute("INSERT INTO academic_classes VALUES (?,?,?,?,1,1)",
                               (cl["id"], cl["name"], cl["tutorial_group"], secrets.choice(CLASS_AVATARS)))
                for cid in cl["course_ids"]:
                    db.execute("INSERT OR IGNORE INTO academic_links VALUES (?,?,?,1)",
                               (cl["id"], cid, int(cid != "CSIT999")))
                for pid in cl["session_pattern_ids"]:
                    db.execute("INSERT OR IGNORE INTO academic_class_patterns VALUES (?,?,1)", (cl["id"], pid))
            if initial:
                self._regenerate(db, initial=True)
                db.execute("INSERT INTO academic_seed_ledger VALUES ('academic-demo-v1',?)", (utc_text(self.now()),))

    @staticmethod
    def validate_class(db, class_id):
        row = db.execute("SELECT * FROM academic_classes WHERE id=? AND active=1", (class_id,)).fetchone()
        if row is None:
            raise HTTPException(422, "请选择有效班级")
        return dict(row)

    @staticmethod
    def assert_admin(db, identity):
        from .account_admin import require_capability
        require_capability(db, identity, 'academic_admin')

    def list_classes(self):
        with self.store.connection() as db:
            return [self._row(r) for r in db.execute("SELECT * FROM academic_classes WHERE active=1 ORDER BY name,id")]

    @staticmethod
    def _row(row):
        result = dict(row)
        for key in ("active", "odd_weeks_only", "even_weeks_only"):
            if key in result:
                result[key] = bool(result[key])
        return result

    @staticmethod
    def class_for(db, account_id):
        return db.execute("SELECT class_id FROM account_profiles WHERE account_id=?", (account_id,)).fetchone()

    @staticmethod
    def active_course_ids(db, account_id):
        profile = AcademicStore.class_for(db, account_id)
        if profile is None or profile["class_id"] is None:
            return None
        return [r[0] for r in db.execute("""SELECT l.course_id FROM academic_links l
            JOIN academic_courses c ON c.id=l.course_id JOIN academic_classes cl ON cl.id=l.class_id
            WHERE l.class_id=? AND l.active=1 AND c.active=1 AND cl.active=1 ORDER BY l.course_id""", (profile["class_id"],))]

    @staticmethod
    def session_rows(db, account_id, course_id=None):
        ids = AcademicStore.active_course_ids(db, account_id)
        if ids is None:
            return None
        if not ids or (course_id is not None and course_id not in ids):
            return []
        class_id = AcademicStore.class_for(db, account_id)["class_id"]
        # Archived classes/courses hide schedule, never erase historical instance rows.
        rows = db.execute("""SELECT i.id,i.course_id,i.start_at,i.end_at,i.location,i.room_id,i.event_id,c.name AS course_name,
            p.id AS display_pattern_id,p.version AS display_pattern_version,p.source_json AS display_source
            FROM academic_instances i JOIN learning_courses c ON c.id=i.course_id
            JOIN academic_patterns p ON p.id=i.pattern_id
            JOIN academic_links l ON l.class_id=i.class_id AND l.course_id=i.course_id
            JOIN academic_courses ac ON ac.id=i.course_id JOIN academic_classes cl ON cl.id=i.class_id
            WHERE i.class_id=? AND l.active=1 AND ac.active=1 AND cl.active=1
              AND (? IS NULL OR i.course_id=?) ORDER BY i.start_at,i.id""", (class_id, course_id, course_id))
        seed_patterns = {p['id']: p for p in json.loads(SEED_PATH.read_text(encoding='utf-8'))['session_patterns']}
        result = []
        for r in rows:
            row = dict(r)
            pattern = seed_patterns.get(row.pop('display_pattern_id'))
            version, source = row.pop('display_pattern_version'), row.pop('display_source')
            # Label only the importer-generated placeholder with proven source.
            # Identical administrator text and edited patterns stay original.
            if pattern and version == 1 and json.loads(source) == pattern:
                location, _ = AcademicStore._source_people(pattern)
                if location == '地点待管理员核对' and row['location'] == location:
                    row['location_display_id'] = 'app.location.pending'
            result.append(row)
        return result

    def _snapshot(self, db):
        calendar = dict(db.execute("SELECT * FROM academic_calendar WHERE id='current'").fetchone())
        calendar["periods"] = json.loads(calendar.pop("periods_json"))
        patterns = []
        for r in db.execute("SELECT * FROM academic_patterns ORDER BY id"):
            pattern = self._row(r)
            pattern["source"] = json.loads(pattern.pop("source_json"))
            pattern["class_ids"] = [cl[0] for cl in db.execute("SELECT class_id FROM academic_class_patterns WHERE pattern_id=? AND active=1 ORDER BY class_id", (r["id"],))]
            patterns.append(pattern)
        students = [dict(r) for r in db.execute("""SELECT a.id AS account_id,a.username,a.display_name AS name,
            p.class_id,p.student_number,p.version FROM auth_accounts a JOIN account_profiles p ON p.account_id=a.id
            WHERE a.role='student' ORDER BY a.username""")]
        return {"timezone": "Asia/Shanghai", "calendar": calendar, "patterns": patterns, "students": students,
                'rooms': [ResourceStore.record(r) for r in db.execute("SELECT * FROM resources WHERE kind='classroom' ORDER BY code,id")],
                'mappings': [dict(r) for r in db.execute('SELECT * FROM resource_mappings ORDER BY location')],
                'unmapped_locations': [r[0] for r in db.execute('''SELECT DISTINCT location FROM academic_patterns
                    WHERE room_id IS NULL AND location NOT IN (SELECT location FROM resource_mappings) ORDER BY location''')],
                'instances': [dict(r) for r in db.execute('SELECT * FROM academic_instances ORDER BY start_at,id')],
                **{key: [self._row(r) for r in db.execute(f"SELECT * FROM academic_{key} ORDER BY 1,2")]
                   for key in ("classes", "courses", "links")}}

    def admin_snapshot(self, identity):
        with self.store.connection() as db:
            self.assert_admin(db, identity)
            return self._snapshot(db)

    @staticmethod
    def _version(db, table, where, params, expected):
        row = db.execute(f"SELECT version FROM {table} WHERE {where}", params).fetchone()
        if (row is None and expected != 0) or (row is not None and row[0] != expected):
            raise HTTPException(409, "数据已更新，请刷新后再保存")
        return 1 if row is None else row[0] + 1

    def save(self, resource, body, identity):
        with self.store.connection() as db:
            self.assert_admin(db, identity)
        if resource not in EDIT_MODELS:
            raise HTTPException(404, "未找到管理资源")
        try:
            edit = EDIT_MODELS[resource].model_validate(body)
        except ValidationError:
            raise HTTPException(422, "管理字段不合法，请核对必填项、范围及格式") from None
        with self.store.transaction() as db:
            self.assert_admin(db, identity)
            if resource == "students":
                self.validate_class(db, edit.class_id)
                if not db.execute("SELECT 1 FROM auth_accounts WHERE id=? AND role='student'", (edit.account_id,)).fetchone():
                    raise HTTPException(404, "未找到学生")
                version = self._version(db, "account_profiles", "account_id=?", (edit.account_id,), edit.expected_version)
                changed = db.execute("UPDATE account_profiles SET class_id=?,version=? WHERE account_id=?", (edit.class_id, version, edit.account_id)).rowcount
                if not changed:
                    raise HTTPException(404, "学生资料尚未初始化")
            elif resource == "calendar":
                version = self._version(db, "academic_calendar", "id='current'", (), edit.expected_version)
                maximum = db.execute("SELECT MAX(weeks_end) FROM academic_patterns WHERE active=1").fetchone()[0]
                if maximum and maximum > edit.teaching_weeks:
                    raise HTTPException(422, "学期周数不足以覆盖现有授课周次，请先调整授课模式")
                db.execute("UPDATE academic_calendar SET first_monday=?,teaching_weeks=?,periods_json=?,version=? WHERE id='current'",
                           (edit.first_monday, edit.teaching_weeks, json.dumps([p.model_dump() for p in edit.periods]), version))
            elif resource == "classes":
                version = self._version(db, "academic_classes", "id=?", (edit.id,), edit.expected_version)
                old_avatar = db.execute("SELECT avatar_id FROM academic_classes WHERE id=?", (edit.id,)).fetchone()
                avatar_id = edit.avatar_id or (old_avatar[0] if old_avatar else secrets.choice(CLASS_AVATARS))
                db.execute("INSERT INTO academic_classes VALUES (?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,tutorial_group=excluded.tutorial_group,avatar_id=excluded.avatar_id,active=excluded.active,version=excluded.version",
                           (edit.id, edit.name, edit.tutorial_group, avatar_id, int(edit.active), version))
            elif resource == "courses":
                version = self._version(db, "academic_courses", "id=?", (edit.id,), edit.expected_version)
                if edit.expected_version == 0 and db.execute("SELECT 1 FROM learning_courses WHERE id=?", (edit.id,)).fetchone():
                    raise HTTPException(409, "该标识已由现有课程使用，请使用新的课程标识")
                db.execute("INSERT INTO academic_courses VALUES (?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET title=excluded.title,official_code=excluded.official_code,credits=excluded.credits,active=excluded.active,version=excluded.version",
                           (edit.id, edit.title, edit.official_code, edit.credits, int(edit.active), version))
                db.execute("INSERT INTO learning_courses VALUES (?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,code=excluded.code",
                           (edit.id, edit.title, edit.official_code, "演示班级课程，非学校系统数据。", "", ""))
            elif resource == "links":
                self.validate_class(db, edit.class_id)
                self._course(db, edit.course_id)
                version = self._version(db, "academic_links", "class_id=? AND course_id=?", (edit.class_id, edit.course_id), edit.expected_version)
                if edit.active and edit.course_id in {"CSIT998", "CSIT999"}:
                    other = "CSIT999" if edit.course_id == "CSIT998" else "CSIT998"
                    if db.execute("SELECT 1 FROM academic_links WHERE class_id=? AND course_id=? AND active=1", (edit.class_id, other)).fetchone():
                        raise HTTPException(409, "CSIT998 与 CSIT999 为二选一，请先停用另一关联")
                db.execute("INSERT INTO academic_links VALUES (?,?,?,?) ON CONFLICT(class_id,course_id) DO UPDATE SET active=excluded.active,version=excluded.version",
                           (edit.class_id, edit.course_id, int(edit.active), version))
            else:
                self._course(db, edit.course_id)
                if edit.room_id:
                    room = ResourceStore.get(db, edit.room_id)
                    if room['kind'] != 'classroom' or not room['active']:
                        raise HTTPException(422, '请选择有效教室')
                cal = db.execute("SELECT teaching_weeks FROM academic_calendar").fetchone()
                if edit.weeks_end > cal[0]:
                    raise HTTPException(422, "授课周次超出学期")
                for clid in edit.class_ids:
                    cl = self.validate_class(db, clid)
                    if edit.tutorial_group is not None and cl["tutorial_group"] != edit.tutorial_group:
                        raise HTTPException(422, "授课分组与班级不一致")
                    if not db.execute("SELECT 1 FROM academic_links WHERE class_id=? AND course_id=? AND active=1", (clid, edit.course_id)).fetchone():
                        raise HTTPException(422, "请先建立有效班级课程关联")
                version = self._version(db, "academic_patterns", "id=?", (edit.id,), edit.expected_version)
                previous = db.execute("SELECT source_json FROM academic_patterns WHERE id=?", (edit.id,)).fetchone()
                source = previous[0] if previous else json.dumps({"origin": "administrator demo configuration"})
                db.execute("""INSERT INTO academic_patterns
                    (id,course_id,weekday,period_start,period_end,weeks_start,weeks_end,odd_weeks_only,tutorial_group,location,teacher,source_json,active,version,even_weeks_only,room_id)
                    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET course_id=excluded.course_id,weekday=excluded.weekday,period_start=excluded.period_start,period_end=excluded.period_end,weeks_start=excluded.weeks_start,weeks_end=excluded.weeks_end,odd_weeks_only=excluded.odd_weeks_only,even_weeks_only=excluded.even_weeks_only,tutorial_group=excluded.tutorial_group,location=excluded.location,teacher=excluded.teacher,active=excluded.active,version=excluded.version,room_id=excluded.room_id""",
                           (edit.id, edit.course_id, edit.weekday, edit.period_start, edit.period_end, edit.weeks_start, edit.weeks_end,
                            int(edit.odd_weeks_only), edit.tutorial_group, edit.location, edit.teacher, source, int(edit.active), version, int(edit.even_weeks_only), edit.room_id))
                db.execute("UPDATE academic_class_patterns SET active=0 WHERE pattern_id=?", (edit.id,))
                for clid in edit.class_ids:
                    db.execute("INSERT INTO academic_class_patterns VALUES (?,?,1) ON CONFLICT(class_id,pattern_id) DO UPDATE SET active=1", (clid, edit.id))
            if resource != "students":
                self._regenerate(db)
            return self._snapshot(db)

    @staticmethod
    def _course(db, course_id):
        if not db.execute("SELECT 1 FROM academic_courses WHERE id=? AND active=1", (course_id,)).fetchone():
            raise HTTPException(422, "请选择有效课程")

    def _regenerate(self, db, initial=False):
        cal = dict(db.execute("SELECT * FROM academic_calendar").fetchone())
        periods = {p["period"]: p for p in json.loads(cal["periods_json"])}
        monday = date.fromisoformat(cal["first_monday"])
        cutoff = utc_text(self.now())
        generated = []
        for row in db.execute("""SELECT p.*,cp.class_id,cl.tutorial_group AS class_group FROM academic_patterns p
            JOIN academic_class_patterns cp ON cp.pattern_id=p.id JOIN academic_classes cl ON cl.id=cp.class_id
            JOIN academic_courses c ON c.id=p.course_id JOIN academic_links l ON l.class_id=cl.id AND l.course_id=p.course_id
            WHERE p.active=1 AND cp.active=1 AND cl.active=1 AND c.active=1 AND l.active=1"""):
            if row["tutorial_group"] is not None and row["class_group"] != row["tutorial_group"]:
                raise HTTPException(422, "班级分组与已有授课模式不一致")
            for week in range(row["weeks_start"], min(row["weeks_end"], cal["teaching_weeks"]) + 1):
                if row["odd_weeks_only"] and week % 2 == 0:
                    continue
                if row["even_weeks_only"] and week % 2 == 1:
                    continue
                day = monday + timedelta(weeks=week - 1, days=row["weekday"] - 1)
                start = datetime.combine(day, time.fromisoformat(periods[row["period_start"]]["start"]), BEIJING)
                end = datetime.combine(day, time.fromisoformat(periods[row["period_end"]]["end"]), BEIJING)
                mapping = db.execute('SELECT resource_id FROM resource_mappings WHERE location=?', (row['location'],)).fetchone()
                room_id = row['room_id'] or (mapping[0] if mapping else None)
                location = ResourceStore.get(db, room_id)['name'] if room_id else row['location']
                event_id = f"{row['id']}:{cal['first_monday']}:{week}"
                generated.append((f"{row['class_id']}:{row['id']}:{cal['first_monday']}:{week}", row["class_id"], row["course_id"], row["id"], utc_text(start), utc_text(end), location, room_id, event_id))
        # Check the whole proposed term, including week/group/odd-week intersections.
        last = {}
        for item in sorted(generated, key=lambda r: (r[1], r[4], r[0])):
            old = last.get(item[1])
            if old and old[5] > item[4]:
                raise HTTPException(409, f"班级 {item[1]} 的授课时段冲突，请调整周次、节次或分组")
            last[item[1]] = item
        if not initial:
            # Proposed clocks must also fit the real in-progress lessons retained
            # from the old configuration, not just the newly calculated term.
            started_ids = {r[0] for r in db.execute("SELECT id FROM academic_instances WHERE start_at<=?", (cutoff,))}
            ongoing = [tuple(r) for r in db.execute("SELECT * FROM academic_instances WHERE start_at<=? AND end_at>?", (cutoff, cutoff))]
            effective = ongoing + [item for item in generated if item[4] > cutoff and item[0] not in started_ids]
            last = {}
            for item in sorted(effective, key=lambda r: (r[1], r[4], r[0])):
                old = last.get(item[1])
                if old and old[5] > item[4]:
                    raise HTTPException(409, f"班级 {item[1]} 的新时段与正在进行的课程冲突")
                last[item[1]] = item
        else:
            started_ids = set()
        # Proposed classroom events are checked before replacing any future rows.
        # One pattern/week represents one shared lesson across its linked classes.
        events = {}
        for item in generated:
            if item[7] and (initial or (item[4] > cutoff and item[0] not in started_ids)):
                events.setdefault(item[8], item)
        previous = {}
        for item in sorted(events.values(), key=lambda r: (r[7], r[4], r[8])):
            old = previous.get(item[7])
            if old and instant(old[5]) > instant(item[4]):
                raise HTTPException(409, {'code': 'resource_occupied', 'message': '教室授课时间冲突',
                    'conflicts': [{'kind': 'lesson', 'id': old[8], 'resource_id': item[7], 'start_at': old[4], 'end_at': old[5]}]})
            previous[item[7]] = item
            require_free(db, item[7], item[4], item[5], exclude_future_lessons=True, cutoff=cutoff, exclude_event=item[8])
        if not initial:
            db.execute("DELETE FROM academic_instances WHERE start_at>?", (cutoff,))
        for item in generated:
            if initial or (item[4] > cutoff and item[0] not in started_ids):
                # A started lesson sharing a stable week ID is kept even after calendar shifts.
                db.execute("INSERT OR IGNORE INTO academic_instances (id,class_id,course_id,pattern_id,start_at,end_at,location,room_id,event_id) VALUES (?,?,?,?,?,?,?,?,?)", item)
