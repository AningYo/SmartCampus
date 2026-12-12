"""Course/class-bound synthetic quizzes, frozen versions and durable owned attempts.

All writes use the existing SQLite transaction boundary. No old learning schema or
policy is changed. Clocks and grading providers are injectable; no supplier is enabled
implicitly. Closing a publication prevents new starts; existing attempts retain their
frozen deadline, including after a class change.
"""
import hashlib
import json
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Callable, Literal
from uuid import uuid4

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from .academic import AcademicStore
from .auth_config import AuthSettings
from .learning import LearningStore, utc_text, utc_time

CONFIG = ConfigDict(extra="forbid", strict=True, str_strip_whitespace=True,
                    hide_input_in_errors=True)
SEED = Path(__file__).parent / "data" / "assessment-demo-v1.json"
COURSE_DEMO_SEED = Path(__file__).parent / "data" / "assessment-course-demo-v1.json"


def canonical(value) -> str:
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"))


def digest(value) -> str:
    return hashlib.sha256(canonical(value).encode()).hexdigest()


class Option(BaseModel):
    model_config = CONFIG
    id: str = Field(pattern=r"^[A-Za-z0-9_-]{1,40}$")
    text: str = Field(min_length=1, max_length=1000)


class Question(BaseModel):
    model_config = CONFIG
    id: str = Field(pattern=r"^[A-Za-z0-9_-]{1,40}$")
    type: Literal["single", "multiple", "short"]
    prompt: str = Field(min_length=1, max_length=4000)
    options: list[Option] = Field(default_factory=list, max_length=8)
    points: float = Field(gt=0, le=100, allow_inf_nan=False)
    correct_answers: list[str] = Field(default_factory=list, max_length=8)
    rubric: str = Field(default="", max_length=4000)
    reference_answer: str = Field(default="", max_length=4000)

    @model_validator(mode="after")
    def consistent(self):
        ids = [o.id for o in self.options]
        if len(ids) != len(set(ids)) or len(self.correct_answers) != len(set(self.correct_answers)):
            raise ValueError("选项及答案键不可重复")
        if self.type == "short":
            if self.options or self.correct_answers or not self.rubric:
                raise ValueError("简答题需评分依据且不能设置客观选项")
        elif (len(ids) < 2 or not self.correct_answers or
              not set(self.correct_answers).issubset(ids) or
              (self.type == "single" and len(self.correct_answers) != 1)):
            raise ValueError("客观题选项和答案键不完整")
        return self


class Definition(BaseModel):
    model_config = CONFIG
    title: str = Field(min_length=1, max_length=160)
    description: str = Field(default="", max_length=2000)
    course_id: str = Field(min_length=1, max_length=80)
    class_ids: list[str] = Field(min_length=1, max_length=30)
    tutorial_group: int | None = Field(default=None, ge=1, le=99)
    open_at: str = Field(max_length=40)
    close_at: str = Field(max_length=40)
    duration_minutes: int = Field(ge=1, le=180)
    questions: list[Question] = Field(min_length=1, max_length=30)

    @field_validator("open_at", "close_at")
    @classmethod
    def clocks(cls, value):
        try:
            moment = datetime.fromisoformat(value.replace("Z", "+00:00"))
            if moment.tzinfo is None or moment.utcoffset() is None:
                raise ValueError()
            return utc_text(moment)
        except (ValueError, OverflowError):
            raise ValueError("测验日期必须为带时区的日期时间") from None

    @model_validator(mode="after")
    def ranges(self):
        if self.close_at <= self.open_at:
            raise ValueError("统一截止须晚于开放时间")
        if len(self.class_ids) != len(set(self.class_ids)):
            raise ValueError("班级不可重复")
        ids = [q.id for q in self.questions]
        if len(ids) != len(set(ids)):
            raise ValueError("题目ID不可重复")
        if sum(q.points for q in self.questions) > 1000:
            raise ValueError("测验总分不能超过1000")
        for q in self.questions:
            for text in [q.prompt, q.rubric, q.reference_answer, *(o.text for o in q.options)]:
                if "\x00" in text:
                    raise ValueError("题目不能包含空字符")
        return self


class RequestKey(BaseModel):
    model_config = CONFIG
    request_id: str = Field(min_length=8, max_length=80, pattern=r"^[A-Za-z0-9_-]+$")


class DefinitionCreate(Definition):
    request_id: str

    @field_validator("request_id")
    @classmethod
    def key(cls, value):
        return RequestKey(request_id=value).request_id


class VersionRequest(BaseModel):
    model_config = CONFIG
    expected_version: int = Field(ge=1)


class DefinitionEdit(Definition):
    expected_version: int = Field(ge=1)


class DraftSave(VersionRequest):
    answers: dict[str, str | list[str]] = Field(default_factory=dict)


class VersionClone(VersionRequest, RequestKey):
    pass


class FinalSubmission(DraftSave):
    request_id: str = Field(min_length=8, max_length=80, pattern=r"^[A-Za-z0-9_-]+$")


class AssessmentStore:
    def __init__(self, store, settings=None, clock: Callable[[], datetime] | None = None,
                 grading_provider=None):
        self.store, self.clock, self.grading_provider = store, clock, grading_provider
        self.clock = clock or (lambda: datetime.now(timezone.utc))
        with store.connection() as db:
            db.executescript("""
                CREATE TABLE IF NOT EXISTS assessments (
                    id TEXT PRIMARY KEY,series_id TEXT NOT NULL,version INTEGER NOT NULL,
                    edit_version INTEGER NOT NULL DEFAULT 1,
                    status TEXT NOT NULL CHECK(status IN ('draft','published','closed')),
                    definition TEXT NOT NULL,created_by TEXT NOT NULL REFERENCES auth_accounts(id),
                    created_at TEXT NOT NULL,published_at TEXT,closed_at TEXT,
                    UNIQUE(series_id,version));
                CREATE TABLE IF NOT EXISTS assessment_admin_requests (
                    account_id TEXT NOT NULL REFERENCES auth_accounts(id),request_id TEXT NOT NULL,
                    operation TEXT NOT NULL,payload_digest TEXT NOT NULL,
                    assessment_id TEXT NOT NULL REFERENCES assessments(id),
                    PRIMARY KEY(account_id,request_id));
                CREATE TABLE IF NOT EXISTS assessment_attempts (
                    id TEXT PRIMARY KEY,student_id TEXT NOT NULL REFERENCES auth_accounts(id),
                    assessment_id TEXT NOT NULL REFERENCES assessments(id),series_id TEXT NOT NULL,
                    started_at TEXT NOT NULL,effective_deadline TEXT NOT NULL,
                    draft_version INTEGER NOT NULL DEFAULT 1,answers TEXT NOT NULL DEFAULT '{}',saved_at TEXT,
                    submitted_at TEXT,submission_request_id TEXT,submission_digest TEXT,
                    objective_scores TEXT,review_version INTEGER NOT NULL DEFAULT 1,
                    review_status TEXT NOT NULL DEFAULT 'unsubmitted'
                        CHECK(review_status IN ('unsubmitted','pending','reference_pending','reference_ready','ai_failed','reviewed','published')),
                    reference_json TEXT,reference_error TEXT,final_scores TEXT,feedback TEXT,published_at TEXT,
                    UNIQUE(student_id,series_id),UNIQUE(student_id,submission_request_id));
                CREATE TABLE IF NOT EXISTS assessment_start_requests (
                    student_id TEXT NOT NULL REFERENCES auth_accounts(id),request_id TEXT NOT NULL,
                    assessment_id TEXT NOT NULL REFERENCES assessments(id),
                    attempt_id TEXT NOT NULL REFERENCES assessment_attempts(id),
                    PRIMARY KEY(student_id,request_id));
                CREATE TABLE IF NOT EXISTS assessment_events (
                    seq INTEGER PRIMARY KEY AUTOINCREMENT,assessment_id TEXT NOT NULL REFERENCES assessments(id),
                    attempt_id TEXT REFERENCES assessment_attempts(id),actor_id TEXT NOT NULL REFERENCES auth_accounts(id),
                    action TEXT NOT NULL,occurred_at TEXT NOT NULL,details TEXT NOT NULL);
                CREATE TABLE IF NOT EXISTS assessment_grading_requests (
                    account_id TEXT NOT NULL REFERENCES auth_accounts(id),request_id TEXT NOT NULL,
                    attempt_id TEXT NOT NULL REFERENCES assessment_attempts(id),review_version INTEGER NOT NULL,
                    state TEXT NOT NULL CHECK(state IN ('running','succeeded','failed','stale')),
                    PRIMARY KEY(account_id,request_id));
                CREATE TABLE IF NOT EXISTS assessment_seed_ledger (id TEXT PRIMARY KEY,initialized_at TEXT NOT NULL);
                CREATE INDEX IF NOT EXISTS assessment_owner ON assessment_attempts(student_id,submitted_at);
            """)
        if settings is not None:
            self.initialize_demo(settings)

    def now(self):
        value = self.clock()
        if value.tzinfo is None or value.utcoffset() is None:
            raise ValueError("Assessment clock must be timezone-aware")
        return value.astimezone(timezone.utc)

    @staticmethod
    def student(db, identity):
        aid = identity.get("account_id")
        if not aid:
            raise HTTPException(401, "请先登录")
        LearningStore.student(db, aid)
        return aid

    @staticmethod
    def admin(db, identity):
        AcademicStore.assert_admin(db, identity)
        return identity["account_id"]

    def event(self, db, assessment_id, identity, action, attempt_id=None, details=None):
        db.execute("INSERT INTO assessment_events(assessment_id,attempt_id,actor_id,action,occurred_at,details) VALUES (?,?,?,?,?,?)",
                   (assessment_id, attempt_id, identity["account_id"], action, utc_text(self.now()), canonical(details or {})))

    @staticmethod
    def row(db, assessment_id):
        row = db.execute("SELECT * FROM assessments WHERE id=?", (assessment_id,)).fetchone()
        if row is None:
            raise HTTPException(404, "未找到可访问的测验")
        return row

    @staticmethod
    def eligible(db, row, aid):
        data = json.loads(row["definition"])
        cl = db.execute("""SELECT p.class_id,c.tutorial_group FROM account_profiles p
            JOIN academic_classes c ON c.id=p.class_id AND c.active=1 WHERE p.account_id=?""", (aid,)).fetchone()
        if not cl or cl["class_id"] not in data["class_ids"]:
            return False
        if data["tutorial_group"] is not None and cl["tutorial_group"] != data["tutorial_group"]:
            return False
        return db.execute("""SELECT 1 FROM academic_links l JOIN academic_courses c ON c.id=l.course_id
            WHERE l.class_id=? AND l.course_id=? AND l.active=1 AND c.active=1""", (cl["class_id"], data["course_id"])).fetchone() is not None

    @staticmethod
    def validate_binding(db, definition):
        for cid in definition["class_ids"]:
            row = db.execute("""SELECT c.tutorial_group FROM academic_classes c JOIN academic_links l ON l.class_id=c.id
                JOIN academic_courses ac ON ac.id=l.course_id WHERE c.id=? AND l.course_id=?
                AND c.active=1 AND ac.active=1 AND l.active=1""", (cid, definition["course_id"])).fetchone()
            if row is None:
                raise HTTPException(422, "课程必须关联所选有效班级")
            if definition["tutorial_group"] is not None and row["tutorial_group"] != definition["tutorial_group"]:
                raise HTTPException(422, "测验分组须与所选班级分组一致")

    def assessment_view(self, db, row, attempt=None, admin=False):
        data = json.loads(row["definition"])
        course = db.execute("SELECT name FROM learning_courses WHERE id=?", (data["course_id"],)).fetchone()
        result = {k: v for k, v in data.items() if k != "questions"}
        result.update(id=row["id"], series_id=row["series_id"], version=row["version"],
                      edit_version=row["edit_version"], status=row["status"], course_name=course[0] if course else data["course_id"],
                      question_counts={kind: sum(q["type"] == kind for q in data["questions"]) for kind in ("single", "multiple", "short")},
                      max_score=sum(q["points"] for q in data["questions"]), server_now=utc_text(self.now()),
                      attempt=None)
        if attempt is not None:
            result["attempt"] = self.attempt_view(db, attempt, include_questions=False)
        if admin:
            result["questions"] = data["questions"]
        return result

    def attempt_view(self, db, row, admin=False, include_questions=True):
        assessment = self.row(db, row["assessment_id"])
        data = json.loads(assessment["definition"])
        course = db.execute("SELECT name FROM learning_courses WHERE id=?", (data["course_id"],)).fetchone()
        state = "submitted" if row["submitted_at"] else ("expired" if self.now() >= utc_time(row["effective_deadline"]) else "active")
        result = dict(id=row["id"], assessment_id=row["assessment_id"], assessment_version=assessment["version"],
                      series_id=row["series_id"], title=data["title"], course_id=data["course_id"],
                      course_name=course[0] if course else data["course_id"], started_at=row["started_at"],
                      effective_deadline=row["effective_deadline"], status=state, draft_version=row["draft_version"],
                      answers=json.loads(row["answers"]), saved_at=row["saved_at"], submitted_at=row["submitted_at"],
                      review_status="pending" if row["review_status"] in ("reference_pending", "reference_ready", "ai_failed", "reviewed") else row["review_status"],
                      max_score=sum(q["points"] for q in data["questions"]), result=None, server_now=utc_text(self.now()))
        if include_questions:
            result["questions"] = [{k: q[k] for k in ("id", "type", "prompt", "options", "points")} for q in data["questions"]]
        if row["published_at"]:
            scores = json.loads(row["final_scores"])
            result["result"] = dict(objective_score=sum(json.loads(row["objective_scores"]).values()), total_score=sum(scores.values()),
                                     max_score=result["max_score"], scores=scores, feedback=json.loads(row["feedback"] or "{}"), published_at=row["published_at"])
        if admin:
            owner = db.execute("""SELECT a.display_name,p.student_number FROM auth_accounts a
                LEFT JOIN account_profiles p ON p.account_id=a.id WHERE a.id=?""", (row["student_id"],)).fetchone()
            result.update(student_id=row["student_id"], review_version=row["review_version"], review_status=row["review_status"],
                          objective_scores=json.loads(row["objective_scores"] or "{}"),
                          reference=json.loads(row["reference_json"]) if row["reference_json"] else None,
                          reference_error=row["reference_error"], final_scores=json.loads(row["final_scores"] or "{}"),
                          feedback=json.loads(row["feedback"] or "{}"))
            if owner:
                result.update(student_name=owner["display_name"], student_number=owner["student_number"])
            if self.reference_expired(db, row):
                result.update(review_status="ai_failed", reference_error="reference_interrupted")
            result["questions"] = data["questions"]
        return result

    def reference_expired(self, db, attempt):
        if attempt["review_status"] != "reference_pending":
            return False
        event = db.execute("""SELECT occurred_at FROM assessment_events WHERE attempt_id=? AND action='reference_started'
            ORDER BY seq DESC LIMIT 1""", (attempt["id"],)).fetchone()
        return event is None or self.now() >= utc_time(event[0]) + timedelta(seconds=45)

    def list_for(self, identity):
        with self.store.connection() as db:
            aid = self.student(db, identity)
            items = []
            for row in db.execute("SELECT * FROM assessments ORDER BY created_at,id"):
                attempt = db.execute("SELECT * FROM assessment_attempts WHERE student_id=? AND assessment_id=?", (aid, row["id"])).fetchone()
                series_attempt = db.execute("SELECT 1 FROM assessment_attempts WHERE student_id=? AND series_id=?", (aid, row["series_id"])).fetchone()
                if attempt or (not series_attempt and row["status"] == "published" and self.eligible(db, row, aid)):
                    items.append(self.assessment_view(db, row, attempt))
            return {"assessments": items, "server_now": utc_text(self.now())}

    def get(self, assessment_id, identity):
        with self.store.connection() as db:
            aid = self.student(db, identity)
            row = self.row(db, assessment_id)
            attempt = db.execute("SELECT * FROM assessment_attempts WHERE student_id=? AND assessment_id=?", (aid, assessment_id)).fetchone()
            if not attempt and (row["status"] != "published" or not self.eligible(db, row, aid)):
                raise HTTPException(404, "未找到可访问的测验")
            return self.assessment_view(db, row, attempt)

    def owned_attempt(self, db, attempt_id, identity, admin=False):
        aid = self.admin(db, identity) if admin else self.student(db, identity)
        row = db.execute("SELECT * FROM assessment_attempts WHERE id=?", (attempt_id,)).fetchone()
        if row is None or (not admin and row["student_id"] != aid):
            raise HTTPException(404, "未找到可访问的测验记录")
        return row

    def get_attempt(self, attempt_id, identity, admin=False):
        with self.store.connection() as db:
            return self.attempt_view(db, self.owned_attempt(db, attempt_id, identity, admin), admin)

    def start(self, assessment_id, data: RequestKey, identity):
        with self.store.transaction() as db:
            aid = self.student(db, identity)
            replay = db.execute("SELECT * FROM assessment_start_requests WHERE student_id=? AND request_id=?", (aid, data.request_id)).fetchone()
            if replay:
                if replay["assessment_id"] != assessment_id:
                    raise HTTPException(409, "原开考请求已用于另一测验")
                return self.attempt_view(db, self.owned_attempt(db, replay["attempt_id"], identity)), False
            row = self.row(db, assessment_id)
            existing = db.execute("SELECT * FROM assessment_attempts WHERE student_id=? AND series_id=?", (aid, row["series_id"])).fetchone()
            if existing:
                if existing["assessment_id"] != assessment_id:
                    raise HTTPException(409, "此测验已有开始记录，不允许重新开考")
                db.execute("INSERT INTO assessment_start_requests VALUES (?,?,?,?)", (aid, data.request_id, assessment_id, existing["id"]))
                return self.attempt_view(db, existing), False
            definition = json.loads(row["definition"])
            if row["status"] != "published" or not self.eligible(db, row, aid):
                raise HTTPException(404, "未找到可开始的测验")
            now = self.now()
            if not utc_time(definition["open_at"]) <= now < utc_time(definition["close_at"]):
                raise HTTPException(409, "测验尚未开放或已到统一截止")
            deadline = min(now + timedelta(minutes=definition["duration_minutes"]), utc_time(definition["close_at"]))
            identifier = "AT-" + uuid4().hex
            db.execute("INSERT INTO assessment_attempts(id,student_id,assessment_id,series_id,started_at,effective_deadline) VALUES (?,?,?,?,?,?)",
                       (identifier, aid, assessment_id, row["series_id"], utc_text(now), utc_text(deadline)))
            db.execute("INSERT INTO assessment_start_requests VALUES (?,?,?,?)", (aid, data.request_id, assessment_id, identifier))
            self.event(db, assessment_id, identity, "started", identifier)
            return self.attempt_view(db, self.owned_attempt(db, identifier, identity)), True

    @staticmethod
    def validated_answers(questions, answers):
        by_id = {q["id"]: q for q in questions}
        if len(answers) > len(questions) or set(answers) - by_id.keys():
            raise HTTPException(422, "答案包含未知题目")
        clean = {}
        for key, value in answers.items():
            q = by_id[key]
            if q["type"] == "multiple":
                if not isinstance(value, list) or len(value) > len(q["options"]) or any(not isinstance(v, str) for v in value):
                    raise HTTPException(422, "多选答案格式无效")
                if len(value) != len(set(value)) or not set(value).issubset({o["id"] for o in q["options"]}):
                    raise HTTPException(422, "多选答案包含未知或重复选项")
                clean[key] = sorted(value)
            elif not isinstance(value, str) or "\x00" in value or len(value) > 5000:
                raise HTTPException(422, "答案文本无效")
            elif q["type"] == "single" and value and value not in {o["id"] for o in q["options"]}:
                raise HTTPException(422, "单选答案包含未知选项")
            else:
                clean[key] = value
        return clean

    def assert_active(self, row):
        if row["submitted_at"]:
            raise HTTPException(409, "测验已提交，只能查看")
        if self.now() >= utc_time(row["effective_deadline"]):
            raise HTTPException(409, "作答时间已结束；保留最后已保存草稿，未自动交卷")

    def save(self, attempt_id, data: DraftSave, identity):
        with self.store.transaction() as db:
            row = self.owned_attempt(db, attempt_id, identity)
            definition = json.loads(self.row(db, row["assessment_id"])["definition"])
            answers = self.validated_answers(definition["questions"], data.answers)
            self.assert_active(row)
            if row["draft_version"] != data.expected_version:
                # Lost save response: only the exact immediately prior snapshot may replay.
                if row["draft_version"] == data.expected_version + 1 and canonical(answers) == row["answers"]:
                    return self.attempt_view(db, row)
                raise HTTPException(409, "草稿已在另一窗口更新，请核对最新已保存内容")
            db.execute("UPDATE assessment_attempts SET answers=?,saved_at=?,draft_version=draft_version+1 WHERE id=?",
                       (canonical(answers), utc_text(self.now()), attempt_id))
            return self.attempt_view(db, self.owned_attempt(db, attempt_id, identity))

    def submit(self, attempt_id, data: FinalSubmission, identity):
        with self.store.transaction() as db:
            row = self.owned_attempt(db, attempt_id, identity)
            definition = json.loads(self.row(db, row["assessment_id"])["definition"])
            answers = self.validated_answers(definition["questions"], data.answers)
            fingerprint = digest({"attempt_id": attempt_id, "expected_version": data.expected_version, "answers": answers})
            previous = db.execute("SELECT * FROM assessment_attempts WHERE student_id=? AND submission_request_id=?",
                                  (identity["account_id"], data.request_id)).fetchone()
            if previous:
                if previous["id"] != attempt_id or previous["submission_digest"] != fingerprint:
                    raise HTTPException(409, "原提交请求内容不一致；请核对原结果")
                return self.attempt_view(db, previous), False
            self.assert_active(row)
            if row["draft_version"] != data.expected_version:
                raise HTTPException(409, "草稿版本已更新，请重新核对后提交")
            scores = {}
            for q in definition["questions"]:
                answer = answers.get(q["id"], [] if q["type"] == "multiple" else "")
                if q["type"] == "single":
                    scores[q["id"]] = q["points"] if answer == q["correct_answers"][0] else 0
                elif q["type"] == "multiple":
                    scores[q["id"]] = q["points"] if set(answer) == set(q["correct_answers"]) else 0
            now = utc_text(self.now())
            db.execute("""UPDATE assessment_attempts SET answers=?,saved_at=?,submitted_at=?,submission_request_id=?,submission_digest=?,
                objective_scores=?,review_status='pending',draft_version=draft_version+1 WHERE id=?""",
                (canonical(answers), now, now, data.request_id, fingerprint, canonical(scores), attempt_id))
            self.event(db, row["assessment_id"], identity, "submitted", attempt_id)
            return self.attempt_view(db, self.owned_attempt(db, attempt_id, identity)), True

    def admin_list(self, identity):
        with self.store.connection() as db:
            self.admin(db, identity)
            return {"assessments": [self.assessment_view(db, row, admin=True) for row in db.execute("SELECT * FROM assessments ORDER BY created_at,id")],
                    "server_now": utc_text(self.now())}

    def admin_get(self, assessment_id, identity):
        with self.store.connection() as db:
            self.admin(db, identity)
            return self.assessment_view(db, self.row(db, assessment_id), admin=True)

    def clone_version(self, assessment_id, data: VersionClone, identity):
        # create() itself is idempotent; verify source version unless replaying.
        with self.store.connection() as db:
            aid = self.admin(db, identity)
            row = self.row(db, assessment_id)
            if not db.execute("SELECT 1 FROM assessment_admin_requests WHERE account_id=? AND request_id=?", (aid, data.request_id)).fetchone():
                if row["status"] == "draft" or row["edit_version"] != data.expected_version:
                    raise HTTPException(409, "须从已发布/关闭的当前版本建立新版本")
            definition = json.loads(row["definition"])
        return self.create(DefinitionCreate(**definition, request_id=data.request_id), identity, previous_id=assessment_id,
                           source_version=data.expected_version)

    def admin_attempts(self, identity, assessment_id=None):
        with self.store.connection() as db:
            self.admin(db, identity)
            rows = db.execute("SELECT * FROM assessment_attempts" + (" WHERE assessment_id=?" if assessment_id else "") + " ORDER BY started_at,id",
                              (assessment_id,) if assessment_id else ())
            return {"attempts": [self.attempt_view(db, r, admin=True) for r in rows], "server_now": utc_text(self.now())}

    def create(self, data: DefinitionCreate, identity, previous_id=None, source_version=None):
        definition = data.model_dump(exclude={"request_id"})
        fingerprint = digest({"previous_id": previous_id, "source_version": source_version, "definition": definition})
        with self.store.transaction() as db:
            aid = self.admin(db, identity)
            old = db.execute("SELECT * FROM assessment_admin_requests WHERE account_id=? AND request_id=?", (aid, data.request_id)).fetchone()
            if old:
                if old["payload_digest"] != fingerprint:
                    raise HTTPException(409, "原测验创建请求内容不一致")
                return self.assessment_view(db, self.row(db, old["assessment_id"]), admin=True), False
            self.validate_binding(db, definition)
            identifier = "QZ-" + uuid4().hex
            series, revision = identifier, 1
            if previous_id:
                previous = self.row(db, previous_id)
                if previous["status"] == "draft" or (source_version is not None and previous["edit_version"] != source_version):
                    raise HTTPException(409, "源发布版本已改变，请重新核对")
                series = previous["series_id"]
                revision = db.execute("SELECT MAX(version)+1 FROM assessments WHERE series_id=?", (series,)).fetchone()[0]
                if db.execute("SELECT 1 FROM assessments WHERE series_id=? AND status='draft'", (series,)).fetchone():
                    raise HTTPException(409, "此测验已有待发布的新版本")
            db.execute("INSERT INTO assessments(id,series_id,version,status,definition,created_by,created_at) VALUES (?,?,?,'draft',?,?,?)",
                       (identifier, series, revision, canonical(definition), aid, utc_text(self.now())))
            db.execute("INSERT INTO assessment_admin_requests VALUES (?,?,?,?,?)", (aid, data.request_id, "version" if previous_id else "create", fingerprint, identifier))
            self.event(db, identifier, identity, "created")
            return self.assessment_view(db, self.row(db, identifier), admin=True), True

    def edit(self, assessment_id, data: DefinitionEdit, identity):
        with self.store.transaction() as db:
            self.admin(db, identity)
            row = self.row(db, assessment_id)
            if row["status"] != "draft" or row["edit_version"] != data.expected_version:
                raise HTTPException(409, "已发布题目不可原位修改，或测验版本已更新")
            definition = data.model_dump(exclude={"expected_version"})
            self.validate_binding(db, definition)
            db.execute("UPDATE assessments SET definition=?,edit_version=edit_version+1 WHERE id=?", (canonical(definition), assessment_id))
            self.event(db, assessment_id, identity, "edited")
            return self.assessment_view(db, self.row(db, assessment_id), admin=True)

    def publication(self, assessment_id, data: VersionRequest, identity, close=False):
        with self.store.transaction() as db:
            self.admin(db, identity)
            row = self.row(db, assessment_id)
            target = "closed" if close else "published"
            if row["status"] == target and row["edit_version"] == data.expected_version + 1:
                return self.assessment_view(db, row, admin=True)
            if row["edit_version"] != data.expected_version or row["status"] != ("published" if close else "draft"):
                raise HTTPException(409, "发布状态或编辑版本已改变")
            if not close:
                definition = json.loads(row["definition"])
                self.validate_binding(db, definition)
                if self.now() >= utc_time(definition["close_at"]):
                    raise HTTPException(409, "不能发布已截止测验")
                # New revision is offered to new starters; started attempts stay frozen.
                db.execute("UPDATE assessments SET status='closed',closed_at=?,edit_version=edit_version+1 WHERE series_id=? AND status='published' AND id!=?",
                           (utc_text(self.now()), row["series_id"], assessment_id))
            field = "closed_at" if close else "published_at"
            db.execute(f"UPDATE assessments SET status=?,{field}=?,edit_version=edit_version+1 WHERE id=?", (target, utc_text(self.now()), assessment_id))
            self.event(db, assessment_id, identity, target)
            return self.assessment_view(db, self.row(db, assessment_id), admin=True)

    def initialize_demo(self, settings, *, explicit_bootstrap=False):
        settings = AuthSettings.model_validate(settings.model_dump())
        if not explicit_bootstrap and (settings.environment != "local" or not settings.bootstrap_development_accounts):
            return
        with self.store.transaction() as db:
            owner = db.execute("SELECT account_id FROM account_permissions WHERE permission='academic_admin' ORDER BY account_id LIMIT 1").fetchone()
            if owner is None:
                return
            seed = json.loads(SEED.read_text(encoding="utf-8"))
            # Explicit fixed source dates; no clock-dependent duration renewal.
            for item in seed["assessments"]:
                definition = Definition.model_validate(item["definition"]).model_dump()
                try:
                    self.validate_binding(db, definition)
                except HTTPException:
                    continue
                db.execute("""INSERT OR IGNORE INTO assessments(id,series_id,version,edit_version,status,definition,created_by,created_at,published_at)
                    VALUES (?,?,1,1,'published',?,?,?,?)""",
                    (item["id"], item["id"], canonical(definition), owner[0], seed["created_at"], seed["created_at"]))
            db.execute("INSERT OR IGNORE INTO assessment_seed_ledger VALUES (?,?)", (seed["id"], utc_text(self.now())))
            self.initialize_course_demo(db, owner[0])

    def initialize_course_demo(self, db, owner_id):
        """Fixed synthetic exercises: add missing series, never reset an attempt or publication."""
        seed = json.loads(COURSE_DEMO_SEED.read_text(encoding="utf-8"))
        for course in db.execute("SELECT id,title FROM academic_courses WHERE active=1 ORDER BY id").fetchall():
            classes = [row[0] for row in db.execute("""SELECT l.class_id FROM academic_links l
                JOIN academic_classes c ON c.id=l.class_id
                WHERE l.course_id=? AND l.active=1 AND c.active=1 ORDER BY l.class_id""", (course["id"],))]
            if not classes:
                continue
            subject = seed["subjects"].get(course["id"], seed["fallback_question"])
            key = hashlib.sha256(course["id"].encode("utf-8")).hexdigest()[:16]
            for number, exercise in enumerate(seed["exercises"], 1):
                assessment_id = f"QZ-COURSE-DEMO-{key}-{number:02d}"
                if db.execute("SELECT 1 FROM assessments WHERE id=?", (assessment_id,)).fetchone():
                    continue
                questions = [subject if question == "$subject" else question for question in exercise["questions"]]
                definition = Definition.model_validate({
                    "title": f'{course["title"][:150]} · {exercise["title"]}（合成演示）',
                    "description": seed["description"], "course_id": course["id"],
                    "class_ids": classes, "tutorial_group": None,
                    "open_at": seed["open_at"], "close_at": seed["close_at"],
                    "duration_minutes": exercise["duration_minutes"], "questions": questions,
                }).model_dump()
                self.validate_binding(db, definition)
                db.execute("""INSERT OR IGNORE INTO assessments
                    (id,series_id,version,edit_version,status,definition,created_by,created_at,published_at)
                    VALUES (?,?,1,1,'published',?,?,?,?)""",
                    (assessment_id, assessment_id, canonical(definition), owner_id,
                     seed["created_at"], seed["created_at"]))
        db.execute("INSERT OR IGNORE INTO assessment_seed_ledger VALUES (?,?)", (seed["id"], seed["created_at"]))
