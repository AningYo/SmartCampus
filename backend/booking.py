"""M03 fixed-slot reservations; UTC storage, Beijing business dates, no Mock writes."""
import json
import re
import sqlite3
from datetime import date, datetime, timedelta, timezone
from typing import Callable
from uuid import uuid4

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field, field_validator

from .store import RepairStore

# Asia/Shanghai has no daylight-saving changes in the approved contemporary window.
# A fixed UTC+08:00 avoids a new tzdata dependency on the Windows baseline.
BEIJING = timezone(timedelta(hours=8), name="Asia/Shanghai")
RESOURCES = (
    {"id": "badminton-1", "name": "羽毛球场", "kind": "badminton"},
    {"id": "discussion-1", "name": "讨论室", "kind": "discussion"},
)
RESOURCE_BY_ID = {record["id"]: record for record in RESOURCES}


def utc_text(value: datetime, *, microseconds: bool = False) -> str:
    return value.astimezone(timezone.utc).isoformat(
        timespec="microseconds" if microseconds else "seconds"
    ).replace("+00:00", "Z")


class BookingCreate(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, str_strip_whitespace=True)
    request_id: str = Field(min_length=8, max_length=80, pattern=r"^[A-Za-z0-9_-]+$")
    resource_id: str = Field(min_length=1, max_length=40)
    start_at: str = Field(min_length=20, max_length=40)

    @field_validator("start_at")
    @classmethod
    def aware_time(cls, value: str) -> str:
        if not re.fullmatch(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})", value):
            raise ValueError("请使用包含时区的日期时间")
        try:
            moment = datetime.fromisoformat(value.replace("Z", "+00:00"))
            # UTC normalization must not silently remove nonzero fractions.
            if moment.microsecond or moment.second or moment.astimezone(BEIJING).minute:
                raise ValueError("请选择整点开始的固定时段")
            return utc_text(moment)
        except (ValueError, OverflowError):
            raise ValueError("请使用有效且包含时区的整点日期时间") from None


class BookingCancel(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class BookingStore:
    def __init__(self, store: RepairStore, clock: Callable[[], datetime] | None = None):
        self.store = store
        self.clock = clock or (lambda: datetime.now(timezone.utc))
        with store.connection() as db:
            db.executescript("""
                CREATE TABLE IF NOT EXISTS bookings (
                    id TEXT PRIMARY KEY,
                    student_id TEXT NOT NULL,
                    request_id TEXT NOT NULL,
                    payload TEXT NOT NULL,
                    resource_id TEXT NOT NULL CHECK(resource_id IN ('badminton-1','discussion-1')),
                    start_at TEXT NOT NULL,
                    end_at TEXT NOT NULL,
                    status TEXT NOT NULL CHECK(status IN ('confirmed','cancelled')),
                    created_at TEXT NOT NULL,
                    cancelled_at TEXT,
                    UNIQUE(student_id, request_id),
                    CHECK((status='confirmed' AND cancelled_at IS NULL)
                          OR (status='cancelled' AND cancelled_at IS NOT NULL))
                );
                CREATE UNIQUE INDEX IF NOT EXISTS booking_active_slot
                    ON bookings(resource_id,start_at) WHERE status='confirmed';
                CREATE INDEX IF NOT EXISTS booking_student_list ON bookings(student_id,created_at);
            """)

    def now(self) -> datetime:
        value = self.clock()
        if value.tzinfo is None or value.utcoffset() is None:
            raise ValueError("Booking clock must be timezone-aware")
        return value.astimezone(timezone.utc)

    @staticmethod
    def resource(resource_id: str) -> dict:
        if resource_id not in RESOURCE_BY_ID:
            raise HTTPException(404, "未找到该场地")
        return RESOURCE_BY_ID[resource_id].copy()

    def slots(self, resource_id: str, requested_date: str | None = None) -> dict:
        self.resource(resource_id)
        now = self.now()
        today = now.astimezone(BEIJING).date()
        last_date = today + timedelta(days=6)
        if requested_date is None:
            requested_date = today.isoformat()
        try:
            if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", requested_date):
                raise ValueError()
            day = date.fromisoformat(requested_date)
        except (ValueError, TypeError):
            raise HTTPException(422, "请使用有效的 YYYY-MM-DD 日期") from None
        if not today <= day <= last_date:
            raise HTTPException(422, "仅开放从今天起共7个自然日的时段")
        with self.store.connection() as db:
            occupied = {row["start_at"] for row in db.execute(
                "SELECT start_at FROM bookings WHERE resource_id=? AND status='confirmed'", (resource_id,)
            )}
        result = []
        for hour in range(8, 22):
            start = datetime(day.year, day.month, day.day, hour, tzinfo=BEIJING)
            start_at = utc_text(start)
            past = start <= now
            result.append({"start_at": start_at, "end_at": utc_text(start + timedelta(hours=1)),
                           "available": not past and start_at not in occupied, "past": past})
        return {"resource_id": resource_id, "timezone": "Asia/Shanghai", "today": today.isoformat(),
                "last_date": last_date.isoformat(), "date": day.isoformat(), "slots": result}

    @staticmethod
    def record(row) -> dict:
        result = {key: row[key] for key in row.keys() if key != "payload"}
        result["resource_name"] = RESOURCE_BY_ID[row["resource_id"]]["name"]
        return result

    def owned(self, db, booking_id: str, student_id: str) -> dict:
        row = db.execute("SELECT * FROM bookings WHERE id=? AND student_id=?", (booking_id, student_id)).fetchone()
        if row is None:
            raise HTTPException(404, "未找到可访问的预约")
        return self.record(row)

    def get(self, booking_id: str, student_id: str) -> dict:
        with self.store.connection() as db:
            return self.owned(db, booking_id, student_id)

    def list(self, student_id: str) -> list[dict]:
        with self.store.connection() as db:
            return [self.record(row) for row in db.execute(
                "SELECT * FROM bookings WHERE student_id=? ORDER BY created_at DESC,id", (student_id,)
            )]

    def create(self, data: BookingCreate, student_id: str) -> tuple[dict, bool]:
        canonical = json.dumps(data.model_dump(exclude={"request_id"}), sort_keys=True, separators=(",", ":"))
        with self.store.transaction() as db:
            old = db.execute("SELECT * FROM bookings WHERE student_id=? AND request_id=?",
                             (student_id, data.request_id)).fetchone()
            if old:
                if old["payload"] != canonical:
                    raise HTTPException(409, "同一请求标识不能用于不同预约内容")
                # Idempotent replay is checked before current availability/window checks.
                # A cancelled request stays cancelled and can never reclaim its old slot.
                return self.record(old), False
            if data.resource_id not in RESOURCE_BY_ID:
                raise HTTPException(422, "请选择有效的场地")
            start = datetime.fromisoformat(data.start_at.replace("Z", "+00:00"))
            now = self.now()
            local = start.astimezone(BEIJING)
            today = now.astimezone(BEIJING).date()
            if not today <= local.date() <= today + timedelta(days=6):
                raise HTTPException(422, "仅开放从今天起共7个自然日的时段")
            if local.hour not in range(8, 22) or local.minute or local.second or local.microsecond:
                raise HTTPException(422, "仅支持08:00至22:00之间60分钟的整点时段")
            if start <= now:
                raise HTTPException(409, "该时段已开始，请重新选择尚未开始的时段")
            booking_id = "BK-" + uuid4().hex
            try:
                db.execute("INSERT INTO bookings VALUES (?,?,?,?,?,?,?,?,?,NULL)", (
                    booking_id, student_id, data.request_id, canonical, data.resource_id, data.start_at,
                    utc_text(start + timedelta(hours=1)), "confirmed", utc_text(now, microseconds=True),
                ))
            except sqlite3.IntegrityError:
                raise HTTPException(409, "该时段已被预约，请刷新后选择其他时段") from None
            return self.owned(db, booking_id, student_id), True

    def cancel(self, booking_id: str, student_id: str) -> dict:
        with self.store.transaction() as db:
            record = self.owned(db, booking_id, student_id)
            if record["status"] == "cancelled":
                return record
            now = self.now()
            if datetime.fromisoformat(record["start_at"].replace("Z", "+00:00")) <= now:
                raise HTTPException(409, "该预约时段已开始，不能取消")
            db.execute("UPDATE bookings SET status='cancelled',cancelled_at=? WHERE id=? AND student_id=?",
                       (utc_text(now, microseconds=True), booking_id, student_id))
            return self.owned(db, booking_id, student_id)
