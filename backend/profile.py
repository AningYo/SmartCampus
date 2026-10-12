"""Incremental personal profiles and atomic registration; old ownership remains intact."""
import hashlib
import json
import sqlite3
import time
from pathlib import Path
from typing import Literal
from uuid import uuid4

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field, field_validator

from .auth import password_hash, password_matches
from .avatar import AvatarUpload, DEFAULT_AVATAR, PERSONAL_PRESETS, decode_avatar, save_avatar
from .registration import RegistrationBody, normalize_contact


class ProfilePatch(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, hide_input_in_errors=True)
    expected_version: int = Field(ge=1)
    name: str | None = Field(default=None, min_length=1, max_length=40)
    gender: Literal["male", "female"] | None = None
    avatar_preset: str | None = None
    phone: str | None = Field(default=None, max_length=11, repr=False)
    email: str | None = Field(default=None, max_length=254, repr=False)
    dorm: str | None = Field(default=None, max_length=60, repr=False)

    @field_validator("phone", "email", "dorm", mode="before")
    @classmethod
    def optional_contacts(cls, value, info):
        return normalize_contact(info.field_name, value)

    @field_validator("name")
    @classmethod
    def clean_name(cls, value):
        if value is not None:
            value = value.strip()
            if not value or any(ord(char) < 32 for char in value):
                raise ValueError("姓名须为可显示字符")
        return value

    @field_validator("avatar_preset")
    @classmethod
    def known_preset(cls, value):
        if value is not None and value not in PERSONAL_PRESETS:
            raise ValueError("请选择有效的个人头像")
        return value


class ProfileStore:
    def __init__(self, store, upload_root: Path | None = None):
        self.store = store
        self.upload_root = Path(upload_root) if upload_root else store.path.parent / "uploads" / "avatars"
        with store.connection() as db:
            db.executescript("""
                CREATE TABLE IF NOT EXISTS account_profiles (
                    account_id TEXT PRIMARY KEY REFERENCES auth_accounts(id),
                    student_number TEXT UNIQUE, gender TEXT NOT NULL DEFAULT 'undisclosed'
                    CHECK(gender IN ('male','female','undisclosed')),
                    class_id TEXT REFERENCES academic_classes(id),
                    avatar_preset TEXT NOT NULL, avatar_id TEXT, version INTEGER NOT NULL DEFAULT 1
                );
                CREATE TABLE IF NOT EXISTS account_permissions (
                    account_id TEXT NOT NULL REFERENCES auth_accounts(id), permission TEXT NOT NULL,
                    PRIMARY KEY(account_id,permission)
                );
                CREATE TABLE IF NOT EXISTS registration_requests (
                    request_id TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES auth_accounts(id),
                    payload_digest TEXT NOT NULL, password_hash TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS avatar_uploads (
                    id TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES auth_accounts(id),
                    created_at INTEGER NOT NULL
                );
                CREATE TABLE IF NOT EXISTS profile_migrations (id TEXT PRIMARY KEY);
            """)
        # BEGIN IMMEDIATE serializes both fresh and concurrent legacy migrations.
        # Existing rows, ownership, password hashes and avatar bytes remain intact.
        with store.transaction() as db:
            columns = {row["name"] for row in db.execute("PRAGMA table_info(account_profiles)")}
            for name in ("phone", "email", "dorm"):
                if name not in columns:
                    db.execute(f"ALTER TABLE account_profiles ADD COLUMN {name} TEXT")
            db.execute("INSERT OR IGNORE INTO profile_migrations VALUES ('contacts-v1')")
        self.backfill()

    def backfill(self):
        with self.store.transaction() as db:
            for row in db.execute("SELECT id,role FROM auth_accounts WHERE id NOT IN (SELECT account_id FROM account_profiles)").fetchall():
                self._insert_profile(db, row["id"], row["role"])
            db.execute("INSERT OR IGNORE INTO profile_migrations VALUES ('profiles-v1')")

    @staticmethod
    def _insert_profile(db, identifier, role, gender="undisclosed", class_id=None,
                        phone=None, email=None, dorm=None):
        number = "DEMO-" + uuid4().hex[:12].upper() if role == "student" else None
        db.execute("INSERT INTO account_profiles(account_id,student_number,gender,class_id,avatar_preset,phone,email,dorm) VALUES (?,?,?,?,?,?,?,?)",
                   (identifier, number, gender, class_id, DEFAULT_AVATAR, phone, email, dorm))

    @staticmethod
    def _account_id(actor):
        identifier = actor.get("account_id") if actor else None
        if not identifier:
            raise HTTPException(401, "请先登录")
        return identifier

    def detail(self, db, identifier):
        row = db.execute("""SELECT p.*,a.username,a.display_name,a.role,c.name AS class_name,
            c.avatar_id AS class_avatar_id,c.active AS class_active,c.tutorial_group AS class_group
            FROM account_profiles p JOIN auth_accounts a ON a.id=p.account_id
            LEFT JOIN academic_classes c ON c.id=p.class_id WHERE p.account_id=?""", (identifier,)).fetchone()
        if row is None:
            raise HTTPException(404, "未找到本人资料")
        return {"account_id": row["account_id"], "username": row["username"], "name": row["display_name"],
                "role": row["role"], "student_number": row["student_number"], "gender": row["gender"],
                "class_id": row["class_id"], "class_name": row["class_name"],
                "class_active": bool(row["class_active"]) if row["class_id"] else None,
                "class_group": row["class_group"],
                "phone": row["phone"], "email": row["email"], "dorm": row["dorm"],
                "class_avatar": {"type": "preset", "preset_id": row["class_avatar_id"],
                                 "url": f'/assets/avatars/{row["class_avatar_id"]}.png'} if row["class_id"] else None,
                "version": row["version"],
                "avatar": {"type": "upload" if row["avatar_id"] else "preset", "preset_id": row["avatar_preset"],
                           "url": f'/api/profile/avatar/{row["avatar_id"]}' if row["avatar_id"] else f'/assets/avatars/{row["avatar_preset"]}.png'}}

    def get(self, actor):
        with self.store.connection() as db:
            return self.detail(db, self._account_id(actor))

    def permissions(self, identifier):
        with self.store.connection() as db:
            return [row["permission"] for row in db.execute("SELECT permission FROM account_permissions WHERE account_id=? ORDER BY permission", (identifier,))]

    def register(self, data: RegistrationBody):
        payload = json.dumps(data.model_dump(exclude={"password", "password_confirm", "request_id"}, exclude_none=True), sort_keys=True, ensure_ascii=False, separators=(",", ":"))
        digest = hashlib.sha256(payload.encode()).hexdigest()
        # Hash outside the SQLite writer lock; all inserts still commit atomically.
        encoded = password_hash(data.password.get_secret_value())
        try:
            with self.store.transaction() as db:
                previous = db.execute("SELECT * FROM registration_requests WHERE request_id=?", (data.request_id,)).fetchone()
                if previous:
                    if previous["payload_digest"] != digest or not password_matches(data.password.get_secret_value(), previous["password_hash"]):
                        raise HTTPException(409, "原注册请求与当前内容不同，请核对原请求或重新开始注册")
                    return self.detail(db, previous["account_id"]), False
                if data.gender not in ("male", "female"):
                    raise HTTPException(422, "请选择男或女；旧注册请求仅可核对已创建的账户")
                selected = db.execute("SELECT id FROM academic_classes WHERE id=? AND active=1", (data.class_id,)).fetchone()
                if not selected:
                    raise HTTPException(422, "所选班级不可用，请重新选择")
                if db.execute("SELECT 1 FROM auth_accounts WHERE username=?", (data.username,)).fetchone():
                    raise HTTPException(409, "该用户名已被使用，请登录或选择其他用户名")
                identifier = "account-" + uuid4().hex
                db.execute("INSERT INTO auth_accounts VALUES (?,?,?,?,?,?,?)", (identifier, data.username, data.name,
                           "student", encoded, identifier, int(time.time())))
                self._insert_profile(db, identifier, "student", data.gender, data.class_id,
                                     data.phone, data.email, data.dorm)
                db.execute("INSERT INTO registration_requests VALUES (?,?,?,?)", (data.request_id, identifier, digest, encoded))
                return self.detail(db, identifier), True
        except sqlite3.IntegrityError:
            raise HTTPException(409, "注册信息冲突，请核对用户名；未创建不完整账户") from None

    def patch(self, data: ProfilePatch, actor):
        identifier = self._account_id(actor)
        with self.store.transaction() as db:
            current = self.detail(db, identifier)
            if data.expected_version != current["version"]:
                raise HTTPException(409, "资料已更新，请刷新后核对")
            if data.name is not None:
                db.execute("UPDATE auth_accounts SET display_name=? WHERE id=?", (data.name, identifier))
            if data.gender is not None:
                db.execute("UPDATE account_profiles SET gender=? WHERE account_id=?", (data.gender, identifier))
            if data.avatar_preset is not None:
                db.execute("UPDATE account_profiles SET avatar_preset=?,avatar_id=NULL WHERE account_id=?", (data.avatar_preset, identifier))
            for field in ("phone", "email", "dorm"):
                if field in data.model_fields_set:
                    db.execute(f"UPDATE account_profiles SET {field}=? WHERE account_id=?", (getattr(data, field), identifier))
            db.execute("UPDATE account_profiles SET version=version+1 WHERE account_id=?", (identifier,))
            return self.detail(db, identifier)

    def upload(self, data: AvatarUpload, actor):
        identifier = self._account_id(actor)
        current = self.get(actor)
        if current["version"] != data.expected_version:
            raise HTTPException(409, "资料已更新，请刷新后核对")
        original, derived = decode_avatar(data)
        avatar_id, original_path, derived_path = save_avatar(self.upload_root, original, derived)
        try:
            with self.store.transaction() as db:
                changed = db.execute("UPDATE account_profiles SET avatar_id=?,version=version+1 WHERE account_id=? AND version=?", (avatar_id, identifier, data.expected_version))
                if changed.rowcount != 1:
                    raise HTTPException(409, "资料已更新，请刷新后核对")
                db.execute("INSERT INTO avatar_uploads VALUES (?,?,?)", (avatar_id, identifier, int(time.time())))
                return self.detail(db, identifier)
        except Exception:
            original_path.unlink(missing_ok=True)
            derived_path.unlink(missing_ok=True)
            raise

    def avatar_path(self, avatar_id: str, actor):
        identifier = self._account_id(actor)
        if len(avatar_id) != 32 or any(c not in "0123456789abcdef" for c in avatar_id):
            raise HTTPException(404, "未找到本人头像")
        with self.store.connection() as db:
            row = db.execute("SELECT 1 FROM avatar_uploads WHERE id=? AND account_id=?", (avatar_id, identifier)).fetchone()
        path = self.upload_root / (avatar_id+".png")
        if not row or not path.is_file():
            raise HTTPException(404, "未找到本人头像")
        return path
