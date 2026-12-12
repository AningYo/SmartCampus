"""SQLite opaque sessions and salted stdlib scrypt. No business-table migration."""
import hashlib
import hmac
import secrets
import sqlite3
import time
from uuid import uuid4

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field, SecretStr

from .auth_config import AuthSettings
from .repair_ai_config import LocalConfigError
from .store import RepairStore

AUTH_COOKIE = "smartcampus_account_session"


class LoginBody(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, hide_input_in_errors=True)
    username: str = Field(min_length=3, max_length=40, pattern=r"^[A-Za-z][A-Za-z0-9_-]+$")
    password: SecretStr = Field(min_length=1, max_length=128, repr=False)


def password_hash(password: str, salt: bytes | None = None) -> str:
    salt = secrets.token_bytes(16) if salt is None else salt
    key = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=2**17, r=8, p=1,
                         maxmem=256*1024*1024, dklen=32)
    return f"scrypt-v1${salt.hex()}${key.hex()}"


def password_matches(password: str, encoded: str) -> bool:
    try:
        version, salt, digest = encoded.split("$")
        if version != "scrypt-v1" or len(salt) != 32 or len(digest) != 64:
            return False
        return hmac.compare_digest(password_hash(password, bytes.fromhex(salt)), encoded)
    except (ValueError, TypeError):
        return False


def token_digest(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def csrf_token(token: str) -> str:
    return hmac.new(token.encode("utf-8"), b"smartcampus-csrf-v1", hashlib.sha256).hexdigest()


class AuthStore:
    def __init__(self, store: RepairStore, settings: AuthSettings):
        self.store, self.settings = store, settings
        self.dummy_hash = password_hash(secrets.token_urlsafe(32))
        with store.connection() as db:
            db.executescript("""
                CREATE TABLE IF NOT EXISTS auth_accounts (
                    id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE,
                    display_name TEXT NOT NULL,
                    role TEXT NOT NULL CHECK(role IN ('student','staff')),
                    password_hash TEXT NOT NULL,
                    repair_owner_id TEXT NOT NULL UNIQUE,
                    created_at INTEGER NOT NULL
                );
                CREATE TABLE IF NOT EXISTS auth_sessions (
                    token_digest TEXT PRIMARY KEY,
                    account_id TEXT NOT NULL REFERENCES auth_accounts(id),
                    expires_at INTEGER NOT NULL
                );
                CREATE INDEX IF NOT EXISTS auth_session_expiry ON auth_sessions(expires_at);
            """)
        from .account_admin import initialize_account_control
        initialize_account_control(store)
        if settings.bootstrap_development_accounts:
            self.initialize(settings)
        initialize_account_control(store)

    def initialize(self, settings: AuthSettings):
        # Always revalidate: even programmatic callers cannot bypass local-only initialization.
        settings = AuthSettings.model_validate(settings.model_dump())
        if not settings.bootstrap_development_accounts:
            return
        try:
            with self.store.transaction() as db:
                for account in settings.accounts:
                    old = db.execute("SELECT role,repair_owner_id FROM auth_accounts WHERE username=?", (account.username,)).fetchone()
                    if old:
                        if old["role"] != account.role or (account.legacy_student_id is not None and old["repair_owner_id"] != account.legacy_student_id):
                            raise LocalConfigError("auth_bootstrap_conflict", "现有账户角色或工单关联与初始化配置冲突；未覆盖账户。")
                        continue  # Never reset password, profile or ownership on restart.
                    uid = "account-" + uuid4().hex
                    owner = account.legacy_student_id or uid
                    db.execute("INSERT INTO auth_accounts VALUES (?,?,?,?,?,?,?)", (
                        uid, account.username, account.display_name, account.role,
                        password_hash(account.password.get_secret_value()), owner, int(time.time()),
                    ))
        except sqlite3.IntegrityError:
            raise LocalConfigError("auth_bootstrap_conflict", "本地账户或工单关联重复；未覆盖已有数据。") from None

    @staticmethod
    def identity(row):
        return {"id": row["repair_owner_id"], "account_id": row["id"], "role": row["role"],
                "name": row["display_name"], "username": row["username"]}

    def login(self, username: str, password: str, previous_token: str):
        with self.store.connection() as db:
            row = db.execute("""SELECT a.* FROM auth_accounts a LEFT JOIN account_control c ON c.account_id=a.id
                WHERE a.username=? AND COALESCE(c.active,1)=1""", (username.lower(),)).fetchone()
        valid = password_matches(password, row["password_hash"] if row else self.dummy_hash)
        if row is None or not valid:
            raise HTTPException(401, "账号或密码不正确")
        token = secrets.token_urlsafe(32)
        with self.store.transaction() as db:
            live = db.execute('''SELECT a.password_hash FROM auth_accounts a LEFT JOIN account_control c ON c.account_id=a.id
                WHERE a.id=? AND COALESCE(c.active,1)=1''', (row['id'],)).fetchone()
            if live is None or live['password_hash'] != row['password_hash']:
                raise HTTPException(401, '账号状态或密码已更新，请重新登录')
            db.execute("DELETE FROM auth_sessions WHERE token_digest=? OR expires_at<=?", (token_digest(previous_token), int(time.time())))
            db.execute("INSERT INTO auth_sessions VALUES (?,?,?)", (token_digest(token), row["id"], int(time.time()) + self.settings.session_hours*3600))
        return self.identity(row), token

    def current(self, token: str):
        if not token or len(token) > 100:
            raise HTTPException(401, "请先登录一素校园")
        with self.store.connection() as db:
            row = db.execute("""SELECT a.* FROM auth_sessions s JOIN auth_accounts a ON a.id=s.account_id
                LEFT JOIN account_control c ON c.account_id=a.id
                WHERE s.token_digest=? AND s.expires_at>? AND COALESCE(c.active,1)=1""", (token_digest(token), int(time.time()))).fetchone()
        if row is None:
            raise HTTPException(401, "登录已失效，请重新登录")
        return self.identity(row)

    def grant_academic_permissions(self):
        # Configuration is an explicit one-time grant, never a restart reauthorization.
        settings = AuthSettings.model_validate(self.settings.model_dump())
        from .account_admin import bootstrap_capabilities
        bootstrap_capabilities(self.store, settings)

    def logout(self, token: str):
        with self.store.transaction() as db:
            db.execute("DELETE FROM auth_sessions WHERE token_digest=?", (token_digest(token),))
