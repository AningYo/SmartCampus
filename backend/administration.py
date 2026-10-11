"""M05/M06 account-owned applications, deterministic precheck and manual reviews.

Only additive tables are introduced. AI parsing has no connection to these write
methods; explicit student confirmation is the sole creation/resubmission path.
"""
import json
from typing import Literal
from uuid import uuid4

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field, field_validator

from .store import RepairStore, utc_now

MATERIALS = ("在读证明", "成绩单", "学籍证明")
LANGUAGES = ("中文", "英文")


class AdministrationFields(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, str_strip_whitespace=True)
    material: Literal["在读证明", "成绩单", "学籍证明"]
    language: Literal["中文", "英文"]
    purpose: str = Field(min_length=2, max_length=100)

    @field_validator("purpose")
    @classmethod
    def plain_purpose(cls, value: str) -> str:
        if "\x00" in value:
            raise ValueError("用途不能包含空字符")
        return value


class ApplicationCreate(AdministrationFields):
    request_id: str = Field(min_length=8, max_length=80, pattern=r"^[A-Za-z0-9_-]+$")


class ApplicationResubmission(ApplicationCreate):
    expected_version: int = Field(ge=1)
    expected_status: Literal["returned"]


class ApplicationReview(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, str_strip_whitespace=True)
    expected_version: int = Field(ge=1)
    expected_status: Literal["review"]
    status: Literal["approved", "returned"]
    note: str = Field(min_length=1, max_length=500)

    @field_validator("note")
    @classmethod
    def plain_note(cls, value: str) -> str:
        if "\x00" in value:
            raise ValueError("审核备注不能包含空字符")
        return value


class AdministrationStore:
    def __init__(self, store: RepairStore):
        self.store = store
        with store.connection() as db:
            db.executescript("""
                CREATE TABLE IF NOT EXISTS administration_applications (
                    id TEXT PRIMARY KEY,
                    student_id TEXT NOT NULL REFERENCES auth_accounts(id),
                    material TEXT NOT NULL CHECK(material IN ('在读证明','成绩单','学籍证明')),
                    language TEXT NOT NULL CHECK(language IN ('中文','英文')),
                    purpose TEXT NOT NULL CHECK(length(purpose) BETWEEN 2 AND 100),
                    status TEXT NOT NULL CHECK(status IN ('review','approved','returned')),
                    version INTEGER NOT NULL CHECK(version >= 1),
                    created_at TEXT NOT NULL, updated_at TEXT NOT NULL
                );
                CREATE UNIQUE INDEX IF NOT EXISTS administration_active_application
                    ON administration_applications(student_id,material,language,purpose)
                    WHERE status IN ('review','returned');
                CREATE INDEX IF NOT EXISTS administration_student_application
                    ON administration_applications(student_id,created_at);
                CREATE TABLE IF NOT EXISTS administration_history (
                    seq INTEGER PRIMARY KEY AUTOINCREMENT,
                    application_id TEXT NOT NULL REFERENCES administration_applications(id),
                    from_status TEXT CHECK(from_status IN ('review','approved','returned')),
                    to_status TEXT NOT NULL CHECK(to_status IN ('review','approved','returned')),
                    note TEXT NOT NULL, actor_id TEXT NOT NULL REFERENCES auth_accounts(id),
                    occurred_at TEXT NOT NULL, version INTEGER NOT NULL CHECK(version >= 1),
                    material TEXT NOT NULL, language TEXT NOT NULL, purpose TEXT NOT NULL,
                    UNIQUE(application_id,version)
                );
                CREATE TABLE IF NOT EXISTS administration_requests (
                    student_id TEXT NOT NULL REFERENCES auth_accounts(id),
                    request_id TEXT NOT NULL,
                    application_id TEXT NOT NULL REFERENCES administration_applications(id),
                    payload TEXT NOT NULL, result TEXT NOT NULL,
                    PRIMARY KEY(student_id,request_id)
                );
            """)

    @staticmethod
    def identity(db, actor: dict, required_role: str | None = None):
        # Never accept browser identity fields or legacy repair ownership as an
        # account identifier. Also defend internal callers against forged roles.
        row = db.execute("SELECT id,role,display_name,username FROM auth_accounts WHERE id=?",
                         (actor.get("account_id"),)).fetchone()
        if row is None:
            raise HTTPException(403, "请使用有效的统一账户访问材料服务")
        if required_role is not None and row["role"] != required_role:
            raise HTTPException(403, "仅学生可申请材料" if required_role == "student" else "仅工作人员可审核材料")
        return row

    @staticmethod
    def precheck(data: AdministrationFields) -> dict:
        # Revalidate programmatic inputs too; no account, database or AI writes.
        fields = AdministrationFields.model_validate(data.model_dump(include={"material", "language", "purpose"}))
        return {"valid": True, "checks": [
            {"field": "material", "label": "支持的材料类型", "passed": fields.material in MATERIALS},
            {"field": "language", "label": "支持的语言", "passed": fields.language in LANGUAGES},
            {"field": "purpose", "label": "用途为 2–100 个字符", "passed": 2 <= len(fields.purpose) <= 100},
        ], "limitations": "仅检查材料、语言和用途字段，不判定学校资格；最终由工作人员人工审核，不签发真实学校证明。"}

    def detail(self, db, application_id: str, identity) -> dict:
        row = db.execute("""SELECT a.*,u.display_name AS applicant_name,u.username AS applicant_username
                            FROM administration_applications a
                            JOIN auth_accounts u ON u.id=a.student_id WHERE a.id=?""", (application_id,)).fetchone()
        if row is None or (identity["role"] == "student" and row["student_id"] != identity["id"]):
            raise HTTPException(404, "未找到可访问的材料申请")
        history = [dict(event) for event in db.execute("""
            SELECT h.from_status,h.to_status,h.note,h.actor_id,u.display_name AS actor_name,
                   h.occurred_at,h.version,h.material,h.language,h.purpose
            FROM administration_history h JOIN auth_accounts u ON u.id=h.actor_id
            WHERE h.application_id=? ORDER BY h.seq
        """, (application_id,))]
        return {**dict(row), "history": history}

    def get(self, application_id: str, actor: dict) -> dict:
        with self.store.connection() as db:
            db.execute("BEGIN")  # Current fields and history use one SQLite read snapshot.
            return self.detail(db, application_id, self.identity(db, actor))

    def list(self, actor: dict) -> list[dict]:
        with self.store.connection() as db:
            db.execute("BEGIN")
            identity = self.identity(db, actor)
            sql, values = "SELECT id FROM administration_applications", ()
            if identity["role"] == "student":
                sql += " WHERE student_id=?"
                values = (identity["id"],)
            ids = db.execute(sql + " ORDER BY updated_at DESC,id", values).fetchall()
            return [self.detail(db, row["id"], identity) for row in ids]

    @staticmethod
    def canonical(action: str, data: ApplicationCreate, application_id: str | None = None) -> str:
        return json.dumps({"action": action, "application_id": application_id,
                           **data.model_dump(exclude={"request_id"})}, ensure_ascii=False,
                          sort_keys=True, separators=(",", ":"))

    @staticmethod
    def replay(db, student_id: str, request_id: str, payload: str):
        row = db.execute("SELECT payload,result FROM administration_requests WHERE student_id=? AND request_id=?",
                         (student_id, request_id)).fetchone()
        if row is None:
            return None
        if row["payload"] != payload:
            raise HTTPException(409, "同一请求标识不能用于不同操作或内容")
        return json.loads(row["result"])

    @staticmethod
    def duplicate(db, student_id: str, data: AdministrationFields, exclude_id: str = ""):
        row = db.execute("""SELECT id FROM administration_applications WHERE student_id=?
                         AND material=? AND language=? AND purpose=? AND status IN ('review','returned') AND id!=?""",
                         (student_id, data.material, data.language, data.purpose, exclude_id)).fetchone()
        if row is not None:
            raise HTTPException(409, {"code": "duplicate_application", "message": "同样的材料已有未结束申请，请查看原记录",
                                      "application_id": row["id"]})

    @staticmethod
    def history(db, application_id: str, before: str | None, after: str, note: str,
                actor_id: str, now: str, version: int, fields: dict):
        db.execute("""INSERT INTO administration_history(application_id,from_status,to_status,note,
                   actor_id,occurred_at,version,material,language,purpose) VALUES (?,?,?,?,?,?,?,?,?,?)""",
                   (application_id, before, after, note, actor_id, now, version,
                    fields["material"], fields["language"], fields["purpose"]))

    @staticmethod
    def save_request(db, student_id: str, request_id: str, application_id: str, payload: str, result: dict):
        db.execute("INSERT INTO administration_requests VALUES (?,?,?,?,?)",
                   (student_id, request_id, application_id, payload,
                    json.dumps(result, ensure_ascii=False, separators=(",", ":"))))

    def create(self, data: ApplicationCreate, actor: dict) -> tuple[dict, bool]:
        data = ApplicationCreate.model_validate(data.model_dump())
        with self.store.transaction() as db:
            identity = self.identity(db, actor, "student")
            payload = self.canonical("create", data)
            original = self.replay(db, identity["id"], data.request_id, payload)
            if original is not None:
                return original, False
            self.duplicate(db, identity["id"], data)
            application_id, now = "AP-" + uuid4().hex, utc_now()
            db.execute("INSERT INTO administration_applications VALUES (?,?,?,?,?,?,?,?,?)",
                       (application_id, identity["id"], data.material, data.language, data.purpose, "review", 1, now, now))
            self.history(db, application_id, None, "review", "学生核对后确认申请", identity["id"], now, 1, data.model_dump())
            result = self.detail(db, application_id, identity)
            self.save_request(db, identity["id"], data.request_id, application_id, payload, result)
            return result, True

    def resubmit(self, application_id: str, data: ApplicationResubmission, actor: dict) -> tuple[dict, bool]:
        data = ApplicationResubmission.model_validate(data.model_dump())
        with self.store.transaction() as db:
            identity = self.identity(db, actor, "student")
            record = self.detail(db, application_id, identity)
            payload = self.canonical("resubmit", data, application_id)
            original = self.replay(db, identity["id"], data.request_id, payload)
            if original is not None:
                return original, False
            if record["status"] != data.expected_status or record["version"] != data.expected_version:
                raise HTTPException(409, "申请状态或版本已变化，请刷新后核对")
            self.duplicate(db, identity["id"], data, application_id)
            now, version = utc_now(), record["version"] + 1
            db.execute("""UPDATE administration_applications SET material=?,language=?,purpose=?,status='review',
                          version=?,updated_at=? WHERE id=?""",
                       (data.material, data.language, data.purpose, version, now, application_id))
            self.history(db, application_id, "returned", "review", "学生修改后确认重提", identity["id"], now, version, data.model_dump())
            result = self.detail(db, application_id, identity)
            self.save_request(db, identity["id"], data.request_id, application_id, payload, result)
            return result, True

    def review(self, application_id: str, data: ApplicationReview, actor: dict) -> dict:
        data = ApplicationReview.model_validate(data.model_dump())
        with self.store.transaction() as db:
            identity = self.identity(db, actor, "staff")
            record = self.detail(db, application_id, identity)
            if record["status"] != data.expected_status or record["version"] != data.expected_version:
                raise HTTPException(409, "申请状态或版本已变化，请刷新后核对；不会自动重试审核")
            now, version = utc_now(), record["version"] + 1
            db.execute("UPDATE administration_applications SET status=?,version=?,updated_at=? WHERE id=?",
                       (data.status, version, now, application_id))
            self.history(db, application_id, "review", data.status, data.note, identity["id"], now, version, record)
            return self.detail(db, application_id, identity)
