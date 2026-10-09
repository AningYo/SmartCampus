import json
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from uuid import uuid4

from fastapi import HTTPException

from .schemas import RepairCreate, Transition


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="microseconds").replace("+00:00", "Z")


class RepairStore:
    def __init__(self, path: Path):
        self.path = path
        path.parent.mkdir(parents=True, exist_ok=True)
        with self.connection() as db:
            db.executescript("""
                CREATE TABLE IF NOT EXISTS repairs (
                    id TEXT PRIMARY KEY,
                    student_id TEXT NOT NULL,
                    request_id TEXT NOT NULL,
                    payload TEXT NOT NULL,
                    device TEXT NOT NULL, location TEXT NOT NULL,
                    description TEXT NOT NULL, phone TEXT NOT NULL,
                    status TEXT NOT NULL CHECK(status IN ('pending','working','done')),
                    created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
                    UNIQUE(student_id, request_id)
                );
                CREATE TABLE IF NOT EXISTS repair_history (
                    seq INTEGER PRIMARY KEY AUTOINCREMENT,
                    repair_id TEXT NOT NULL REFERENCES repairs(id),
                    from_status TEXT,
                    to_status TEXT NOT NULL,
                    note TEXT NOT NULL,
                    actor_id TEXT NOT NULL,
                    occurred_at TEXT NOT NULL
                );
                PRAGMA user_version=1;
            """)

    @contextmanager
    def connection(self):
        db = sqlite3.connect(self.path, timeout=5, isolation_level=None)
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA foreign_keys=ON")
        try:
            yield db
        finally:
            db.close()

    @contextmanager
    def transaction(self):
        with self.connection() as db:
            try:
                db.execute("BEGIN IMMEDIATE")
                yield db
                db.execute("COMMIT")
            except Exception:
                if db.in_transaction:
                    db.execute("ROLLBACK")
                raise

    def detail(self, db, repair_id: str, actor: dict) -> dict:
        row = db.execute("SELECT * FROM repairs WHERE id=?", (repair_id,)).fetchone()
        if row is None or (actor["role"] == "student" and row["student_id"] != actor["id"]):
            raise HTTPException(404, "未找到可访问的工单")
        record = {k: row[k] for k in row.keys() if k not in {"payload", "request_id"}}
        record["history"] = [dict(event) for event in db.execute(
            "SELECT from_status,to_status,note,actor_id,occurred_at FROM repair_history WHERE repair_id=? ORDER BY seq",
            (repair_id,),
        )]
        return record

    def get(self, repair_id: str, actor: dict) -> dict:
        with self.connection() as db:
            return self.detail(db, repair_id, actor)

    def list(self, actor: dict) -> list[dict]:
        with self.connection() as db:
            sql, values = "SELECT id FROM repairs", ()
            if actor["role"] == "student":
                sql += " WHERE student_id=?"
                values = (actor["id"],)
            rows = db.execute(sql + " ORDER BY created_at DESC,id", values).fetchall()
            return [self.detail(db, row["id"], actor) for row in rows]

    def create(self, data: RepairCreate, actor: dict) -> tuple[dict, bool]:
        values = data.model_dump(exclude={"request_id"})
        canonical = json.dumps(values, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
        with self.transaction() as db:
            existing = db.execute(
                "SELECT id,payload FROM repairs WHERE student_id=? AND request_id=?",
                (actor["id"], data.request_id),
            ).fetchone()
            if existing:
                if existing["payload"] != canonical:
                    raise HTTPException(409, "同一请求标识不能用于不同内容")
                return self.detail(db, existing["id"], actor), False
            duplicate = db.execute(
                "SELECT id FROM repairs WHERE student_id=? AND status!='done' AND device=? AND location=? AND description=?",
                (actor["id"], data.device, data.location, data.description),
            ).fetchone()
            if duplicate:
                raise HTTPException(409, "同样的故障已有处理中工单，请查看进度")
            repair_id, now = "RP-" + uuid4().hex, utc_now()
            db.execute(
                "INSERT INTO repairs VALUES (?,?,?,?,?,?,?,?,?,?,?)",
                (repair_id, actor["id"], data.request_id, canonical, data.device, data.location,
                 data.description, data.phone, "pending", now, now),
            )
            db.execute(
                "INSERT INTO repair_history(repair_id,from_status,to_status,note,actor_id,occurred_at) VALUES (?,NULL,?,?,?,?)",
                (repair_id, "pending", "学生确认后提交演示报修", actor["id"], now),
            )
            return self.detail(db, repair_id, actor), True

    def transition(self, repair_id: str, data: Transition, actor: dict) -> dict:
        with self.transaction() as db:
            record = self.detail(db, repair_id, actor)
            current = record["status"]
            if current != data.expected_status:
                raise HTTPException(409, "工单状态已变化，请刷新后核对")
            if {"pending": "working", "working": "done"}.get(current) != data.status:
                raise HTTPException(409, "当前状态不支持此操作")
            now = utc_now()
            db.execute("UPDATE repairs SET status=?,updated_at=? WHERE id=?", (data.status, now, repair_id))
            db.execute(
                "INSERT INTO repair_history(repair_id,from_status,to_status,note,actor_id,occurred_at) VALUES (?,?,?,?,?,?)",
                (repair_id, current, data.status, data.note, actor["id"], now),
            )
            return self.detail(db, repair_id, actor)
