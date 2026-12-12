"""Frozen, course/class-bound text assignments; legacy learning rows stay intact.

The original five/six-column learning tables and submission payload are unchanged.
Side tables add publication versions, admin idempotency and a database-enforced
single successful student submission per series. There is no startup demo seed.
"""
import json
from datetime import datetime, timezone
from uuid import uuid4

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from .learning import utc_text, utc_time

CONFIG = ConfigDict(extra="forbid", strict=True, str_strip_whitespace=True, hide_input_in_errors=True)
DEMO_DEFINITIONS = (
    {'display_id':'demo_assignment.workspace-1','request_id':'workspace-demo-assignment-1',
     'course_id':'CSIT881','class_ids':['DEMO-2026-CS-1'],'title':'程序设计说明（合成演示）',
     'description':'用纯文本说明一个输入、处理和输出的程序流程。','open_at':'2026-09-07T00:00:00Z','close_at':'2027-01-10T15:59:59Z'},
    {'display_id':'demo_assignment.workspace-2','request_id':'workspace-demo-assignment-2',
     'course_id':'CSIT883','class_ids':['DEMO-2026-CS-2'],'title':'系统需求说明（合成演示）',
     'description':'用纯文本描述一个需求场景及可观察的验收条件。','open_at':'2026-09-07T00:00:00Z','close_at':'2027-01-10T15:59:59Z'},
)


def demo_display_id(db, row):
    """Display metadata needs both explicit seed provenance and exact definition.

    A user-created assignment with the same title has no English seed identity.
    No seed changes, requirement snapshots or user content are overwritten.
    """
    definition = json.loads(row['definition'])
    provenance = db.execute('SELECT display_id FROM assignment_demo_display WHERE assignment_id=?', (row['series_id'],)).fetchone()
    if provenance is None:
        return None
    for item in DEMO_DEFINITIONS:
        original = Definition(**{k:v for k,v in item.items() if k not in ('display_id','request_id')}).model_dump()
        if definition != original:
            continue
        if provenance['display_id'] == item['display_id']:
            return item['display_id']
    return None


def canonical(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"))


def initialize_schema(db):
    db.executescript("""
        CREATE TABLE IF NOT EXISTS assignment_definitions (
            assignment_id TEXT PRIMARY KEY REFERENCES learning_assignments(id),
            series_id TEXT NOT NULL, version INTEGER NOT NULL CHECK(version>0),
            edit_version INTEGER NOT NULL DEFAULT 1,
            status TEXT NOT NULL CHECK(status IN ('draft','published','closed')),
            definition TEXT NOT NULL, created_by TEXT NOT NULL REFERENCES auth_accounts(id),
            created_at TEXT NOT NULL, published_at TEXT, closed_at TEXT,
            UNIQUE(series_id,version));
        CREATE TABLE IF NOT EXISTS assignment_series_submissions (
            student_id TEXT NOT NULL REFERENCES auth_accounts(id),series_id TEXT NOT NULL,
            submission_id TEXT NOT NULL UNIQUE REFERENCES learning_submissions(id),
            PRIMARY KEY(student_id,series_id));
        CREATE TABLE IF NOT EXISTS assignment_admin_requests (
            account_id TEXT NOT NULL REFERENCES auth_accounts(id),request_id TEXT NOT NULL,
            operation TEXT NOT NULL,payload TEXT NOT NULL,
            assignment_id TEXT NOT NULL REFERENCES learning_assignments(id),
            result TEXT NOT NULL,
            PRIMARY KEY(account_id,request_id));
        CREATE TABLE IF NOT EXISTS assignment_events (
            seq INTEGER PRIMARY KEY AUTOINCREMENT,
            assignment_id TEXT NOT NULL REFERENCES learning_assignments(id),
            actor_id TEXT NOT NULL REFERENCES auth_accounts(id),action TEXT NOT NULL,
            occurred_at TEXT NOT NULL,details TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS assignment_demo_display (
            assignment_id TEXT PRIMARY KEY REFERENCES learning_assignments(id),display_id TEXT NOT NULL UNIQUE);
        CREATE INDEX IF NOT EXISTS assignment_series_lookup ON assignment_definitions(series_id,status,version);
        CREATE TRIGGER IF NOT EXISTS assignment_series_once
        AFTER INSERT ON learning_submissions
        WHEN EXISTS(SELECT 1 FROM assignment_definitions WHERE assignment_id=NEW.assignment_id)
        BEGIN
            INSERT INTO assignment_series_submissions(student_id,series_id,submission_id)
            SELECT NEW.student_id,series_id,NEW.id FROM assignment_definitions WHERE assignment_id=NEW.assignment_id;
        END;
    """)


class Definition(BaseModel):
    model_config = CONFIG
    course_id: str = Field(min_length=1, max_length=80)
    class_ids: list[str] = Field(min_length=1, max_length=100)
    title: str = Field(min_length=1, max_length=160)
    description: str = Field(min_length=1, max_length=5000)
    open_at: str = Field(max_length=40)
    close_at: str = Field(max_length=40)

    @field_validator("open_at", "close_at")
    @classmethod
    def timestamp(cls, value):
        try:
            moment = datetime.fromisoformat(value.replace("Z", "+00:00"))
            if moment.tzinfo is None or moment.utcoffset() is None:
                raise ValueError()
            return utc_text(moment)
        except (ValueError, OverflowError):
            raise ValueError("作业日期必须为带时区的日期时间") from None

    @model_validator(mode="after")
    def valid(self):
        if self.close_at <= self.open_at:
            raise ValueError("截止必须晚于开放时间")
        if len(set(self.class_ids)) != len(self.class_ids):
            raise ValueError("目标班级不能重复")
        if any("\x00" in value for value in [self.title, self.description, self.course_id, *self.class_ids]):
            raise ValueError("字段不能包含空字符")
        return self


class Mutation(BaseModel):
    model_config = CONFIG
    request_id: str = Field(min_length=8, max_length=80, pattern=r"^[A-Za-z0-9_-]+$")
    expected_version: int = Field(ge=1)


class AssignmentCreate(Definition):
    request_id: str = Field(min_length=8, max_length=80, pattern=r"^[A-Za-z0-9_-]+$")


class AssignmentEdit(Definition, Mutation):
    pass


class AssignmentStore:
    def __init__(self, store, clock=None):
        self.store = store
        self.clock = clock or (lambda: datetime.now(timezone.utc))
        with store.connection() as db:
            initialize_schema(db)

    def now(self):
        now = self.clock()
        if now.tzinfo is None or now.utcoffset() is None:
            raise ValueError("Assignment clock must be timezone-aware")
        return now.astimezone(timezone.utc)

    @staticmethod
    def admin(db, identity):
        from .account_admin import require_capability
        require_capability(db, identity, "academic_admin")
        return identity["account_id"]

    @staticmethod
    def row(db, assignment_id):
        row = db.execute("SELECT * FROM assignment_definitions WHERE assignment_id=?", (assignment_id,)).fetchone()
        if row is None:
            raise HTTPException(404, "未找到可管理的作业")
        return row

    @staticmethod
    def binding(db, definition):
        course_id = definition["course_id"]
        if not db.execute("SELECT 1 FROM academic_courses WHERE id=? AND active=1", (course_id,)).fetchone():
            raise HTTPException(422, "请选择实际启用的课程")
        for class_id in definition["class_ids"]:
            if not db.execute("""SELECT 1 FROM academic_links l JOIN academic_classes c ON c.id=l.class_id
                WHERE l.class_id=? AND l.course_id=? AND l.active=1 AND c.active=1""", (class_id, course_id)).fetchone():
                raise HTTPException(422, "每个目标班级必须已关联该课程且启用")

    @staticmethod
    def record(db, row):
        definition = json.loads(row["definition"])
        count = db.execute("SELECT count(*) FROM learning_submissions WHERE assignment_id=?", (row["assignment_id"],)).fetchone()[0]
        series_count = db.execute("SELECT count(*) FROM assignment_series_submissions WHERE series_id=?", (row["series_id"],)).fetchone()[0]
        course = db.execute("SELECT name,code FROM learning_courses WHERE id=?", (definition["course_id"],)).fetchone()
        return {"id": row["assignment_id"], **dict(row), **definition,
                "display_id": demo_display_id(db, row),
                "definition": definition, "course_name": course["name"] if course else "",
                "course_code": course["code"] if course else "",
                "due_at": definition["close_at"], "submission_count": count,
                "series_submission_count": series_count}

    @staticmethod
    def expected(row, data):
        if row["edit_version"] != data.expected_version:
            raise HTTPException(409, "作业已有更新，请核对最新版本")

    @staticmethod
    def replay(db, actor_id, request_id, operation, payload):
        old = db.execute("SELECT * FROM assignment_admin_requests WHERE account_id=? AND request_id=?", (actor_id, request_id)).fetchone()
        if old:
            if old["operation"] != operation or old["payload"] != canonical(payload):
                raise HTTPException(409, "同一请求标识不能用于不同管理操作或内容")
            return json.loads(old["result"])
        return None

    def finish(self, db, actor_id, data, operation, assignment_id, result):
        payload = {"assignment_id": assignment_id, **data.model_dump()}
        if operation == "create":
            payload.pop("assignment_id")
        db.execute("INSERT INTO assignment_admin_requests VALUES (?,?,?,?,?,?)",
                   (actor_id, data.request_id, operation, canonical(payload), assignment_id, canonical(result)))
        db.execute("INSERT INTO assignment_events(assignment_id,actor_id,action,occurred_at,details) VALUES (?,?,?,?,?)",
                   (assignment_id, actor_id, operation, utc_text(self.now()), canonical({"edit_version": result["edit_version"]})))

    def admin_list(self, identity, course_id=None, class_id=None):
        with self.store.connection() as db:
            self.admin(db, identity)
            rows = [self.record(db, row) for row in db.execute("SELECT * FROM assignment_definitions ORDER BY created_at DESC,version DESC")]
            rows = [row for row in rows if (course_id is None or row["course_id"] == course_id)
                    and (class_id is None or class_id in row["class_ids"])]
            # Existing unscoped text assignments remain available for read-only historical inspection.
            legacy = [dict(row) for row in db.execute("""SELECT a.*,c.name AS course_name,
                (SELECT count(*) FROM learning_submissions s WHERE s.assignment_id=a.id) AS submission_count
                FROM learning_assignments a JOIN learning_courses c ON c.id=a.course_id
                WHERE NOT EXISTS(SELECT 1 FROM assignment_definitions d WHERE d.assignment_id=a.id)
                ORDER BY a.due_at,a.id""") if course_id is None or row["course_id"] == course_id]
            legacy = [{**row, "legacy": True, "read_only": True} for row in legacy]
            courses = [dict(row) for row in db.execute("SELECT id,title,official_code,active FROM academic_courses ORDER BY official_code,id")]
            classes = [dict(row) for row in db.execute("SELECT id,name,active FROM academic_classes ORDER BY name,id")]
            links = [dict(row) for row in db.execute("SELECT * FROM academic_links ORDER BY class_id,course_id")]
            return {"assignments": rows, "legacy_assignments": legacy, "courses": courses, "classes": classes, "links": links}

    def admin_get(self, assignment_id, identity):
        with self.store.connection() as db:
            self.admin(db, identity)
            managed = db.execute("SELECT * FROM assignment_definitions WHERE assignment_id=?", (assignment_id,)).fetchone()
            if managed:
                return self.record(db, managed)
            legacy = db.execute("SELECT * FROM learning_assignments WHERE id=?", (assignment_id,)).fetchone()
            if legacy is None:
                raise HTTPException(404, "未找到作业")
            return {**dict(legacy), "legacy": True, "read_only": True}

    def create(self, data, identity):
        with self.store.transaction() as db:
            aid = self.admin(db, identity)
            old = self.replay(db, aid, data.request_id, "create", data.model_dump())
            if old is not None:
                return old, False
            definition = data.model_dump(exclude={"request_id"})
            self.binding(db, definition)
            assignment_id = "HW-" + uuid4().hex
            db.execute("INSERT INTO learning_assignments VALUES (?,?,?,?,?)",
                       (assignment_id, definition["course_id"], definition["title"], definition["description"], definition["close_at"]))
            db.execute("""INSERT INTO assignment_definitions(assignment_id,series_id,version,status,definition,created_by,created_at)
                VALUES (?,?,1,'draft',?,?,?)""", (assignment_id, assignment_id, canonical(definition), aid, utc_text(self.now())))
            result = self.record(db, self.row(db, assignment_id))
            self.finish(db, aid, data, "create", assignment_id, result)
            return result, True

    def edit(self, assignment_id, data, identity):
        with self.store.transaction() as db:
            aid = self.admin(db, identity)
            payload = {"assignment_id": assignment_id, **data.model_dump()}
            old = self.replay(db, aid, data.request_id, "edit", payload)
            if old is not None:
                return old
            row = self.row(db, assignment_id)
            self.expected(row, data)
            if row["status"] != "draft":
                raise HTTPException(409, "发布定义已冻结，请创建新版本")
            definition = data.model_dump(exclude={"request_id", "expected_version"})
            self.binding(db, definition)
            initial = db.execute("SELECT definition FROM assignment_definitions WHERE series_id=? AND version=1", (row["series_id"],)).fetchone()
            if row["version"] > 1:
                frozen = json.loads(initial["definition"])
                if any(definition[key] != frozen[key] for key in ["course_id", "class_ids", "open_at", "close_at"]):
                    raise HTTPException(409, "修订版本沿用系列首次课程、目标、开放和截止；仅修改标题与要求")
            db.execute("UPDATE assignment_definitions SET definition=?,edit_version=edit_version+1 WHERE assignment_id=?",
                       (canonical(definition), assignment_id))
            db.execute("UPDATE learning_assignments SET course_id=?,title=?,description=?,due_at=? WHERE id=?",
                       (definition["course_id"], definition["title"], definition["description"], definition["close_at"], assignment_id))
            result = self.record(db, self.row(db, assignment_id))
            self.finish(db, aid, data, "edit", assignment_id, result)
            return result

    def publication(self, assignment_id, data, identity, close=False):
        operation = "close" if close else "publish"
        with self.store.transaction() as db:
            aid = self.admin(db, identity)
            old = self.replay(db, aid, data.request_id, operation, {"assignment_id": assignment_id, **data.model_dump()})
            if old is not None:
                return old
            row = self.row(db, assignment_id)
            self.expected(row, data)
            definition = json.loads(row["definition"])
            if close:
                if row["status"] != "published":
                    raise HTTPException(409, "只有已发布作业可关闭")
                if not latest_published(db, row):
                    raise HTTPException(409, "请关闭系列当前发布版本")
                db.execute("""UPDATE assignment_definitions SET status='closed',closed_at=?,edit_version=edit_version+1
                    WHERE series_id=? AND status='published'""", (utc_text(self.now()), row["series_id"]))
            else:
                if row["status"] != "draft":
                    raise HTTPException(409, "该版本已发布或关闭")
                self.binding(db, definition)
                if db.execute("SELECT 1 FROM assignment_definitions WHERE series_id=? AND status='closed'", (row["series_id"],)).fetchone():
                    raise HTTPException(409, "作业系列已关闭，不能通过修订重新开放")
                if utc_time(definition["close_at"]) <= self.now():
                    raise HTTPException(409, "截止已过，不能发布")
                if row["version"] != db.execute("SELECT max(version) FROM assignment_definitions WHERE series_id=?", (row["series_id"],)).fetchone()[0]:
                    raise HTTPException(409, "已有更高修订版本，不能发布旧草稿")
                db.execute("UPDATE assignment_definitions SET status='published',published_at=?,edit_version=edit_version+1 WHERE assignment_id=?",
                           (utc_text(self.now()), assignment_id))
            result = self.record(db, self.row(db, assignment_id))
            self.finish(db, aid, data, operation, assignment_id, result)
            return result

    def clone_version(self, assignment_id, data, identity):
        with self.store.transaction() as db:
            aid = self.admin(db, identity)
            old = self.replay(db, aid, data.request_id, "versions", {"assignment_id": assignment_id, **data.model_dump()})
            if old is not None:
                return old, False
            row = self.row(db, assignment_id)
            self.expected(row, data)
            if row["status"] != "published":
                raise HTTPException(409, "仅未关闭的已发布版本可创建修订；关闭不重新开放系列")
            last = db.execute("SELECT * FROM assignment_definitions WHERE series_id=? ORDER BY version DESC LIMIT 1", (row["series_id"],)).fetchone()
            if last["assignment_id"] != assignment_id:
                raise HTTPException(409, "已有修订版本，请继续编辑最新版本")
            if utc_time(json.loads(row["definition"])["close_at"]) <= self.now():
                raise HTTPException(409, "作业已截止，不能修订以重新开放")
            definition = json.loads(row["definition"])
            new_id = "HW-" + uuid4().hex
            db.execute("INSERT INTO learning_assignments VALUES (?,?,?,?,?)",
                       (new_id, definition["course_id"], definition["title"], definition["description"], definition["close_at"]))
            db.execute("""INSERT INTO assignment_definitions(assignment_id,series_id,version,status,definition,created_by,created_at)
                VALUES (?,?,?,'draft',?,?,?)""", (new_id, row["series_id"], row["version"] + 1, row["definition"], aid, utc_text(self.now())))
            result = self.record(db, self.row(db, new_id))
            # The request targets the original version, while its result identifies the new draft.
            db.execute("INSERT INTO assignment_admin_requests VALUES (?,?,?,?,?,?)",
                       (aid, data.request_id, "versions", canonical({"assignment_id": assignment_id, **data.model_dump()}), new_id, canonical(result)))
            db.execute("INSERT INTO assignment_events(assignment_id,actor_id,action,occurred_at,details) VALUES (?,?,?,?,?)",
                       (new_id, aid, "versions", utc_text(self.now()), canonical({"from_assignment_id": assignment_id})))
            return result, True

    def submissions(self, assignment_id, identity):
        with self.store.connection() as db:
            self.admin(db, identity)
            exists = db.execute("SELECT * FROM learning_assignments WHERE id=?", (assignment_id,)).fetchone()
            if exists is None:
                raise HTTPException(404, "未找到作业")
            rows = [dict(row) for row in db.execute("""SELECT s.*,a.display_name,a.username,
                d.series_id,d.version,d.definition AS frozen_definition FROM learning_submissions s
                JOIN auth_accounts a ON a.id=s.student_id
                LEFT JOIN assignment_definitions d ON d.assignment_id=s.assignment_id
                WHERE s.assignment_id=? ORDER BY s.submitted_at,s.id""", (assignment_id,))]
            for row in rows:
                if row["frozen_definition"]:
                    row["frozen_definition"] = json.loads(row["frozen_definition"])
                else:
                    row["frozen_definition"] = dict(exists)
            return {"assignment_id": assignment_id, "submissions": rows, "count": len(rows), "read_only": True}


def managed_definition(db, assignment_id):
    return db.execute("SELECT * FROM assignment_definitions WHERE assignment_id=?", (assignment_id,)).fetchone()


def eligible(db, row, account_id):
    definition = json.loads(row["definition"])
    profile = db.execute("""SELECT p.class_id FROM account_profiles p JOIN academic_classes c
        ON c.id=p.class_id AND c.active=1 WHERE p.account_id=?""", (account_id,)).fetchone()
    if not profile or profile["class_id"] not in definition["class_ids"]:
        return False
    return db.execute("""SELECT 1 FROM academic_links l JOIN academic_courses c ON c.id=l.course_id
        AND c.active=1 WHERE l.class_id=? AND l.course_id=? AND l.active=1""",
                      (profile["class_id"], definition["course_id"])).fetchone() is not None


def latest_published(db, row):
    newest = db.execute("""SELECT assignment_id FROM assignment_definitions WHERE series_id=?
        AND status IN ('published','closed') ORDER BY version DESC LIMIT 1""", (row["series_id"],)).fetchone()
    return newest is not None and newest["assignment_id"] == row["assignment_id"]


def series_receipt(db, row, account_id):
    return db.execute("SELECT submission_id FROM assignment_series_submissions WHERE student_id=? AND series_id=?",
                      (account_id, row["series_id"])).fetchone()
