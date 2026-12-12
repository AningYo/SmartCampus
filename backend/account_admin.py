"""Explicit work capabilities, durable account changes and one-time legacy migration."""
import hashlib
import json
import sqlite3
import threading
import time
from uuid import uuid4

from fastapi import Depends, HTTPException, Response
from pydantic import BaseModel, ConfigDict, Field, SecretStr, field_validator

from .auth import password_hash

CAPABILITIES = ('academic_admin', 'resource_admin', 'repair_staff', 'material_staff', 'account_admin')


def require_capability(db, identity, capability):
    identifier = identity.get('account_id') if identity else None
    if not identifier or (capability != 'academic_admin' and identity.get('role') != 'staff'):
        raise HTTPException(403, '当前账户没有此工作能力')
    row = db.execute('SELECT role FROM auth_accounts WHERE id=?', (identifier,)).fetchone()
    if row is None or (capability != 'academic_admin' and row['role'] != 'staff'):
        raise HTTPException(403, '当前账户没有此工作能力')
    if db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='account_control'").fetchone():
        state = db.execute('SELECT active FROM account_control WHERE account_id=?', (identifier,)).fetchone()
        if state is not None and not state['active']:
            raise HTTPException(403, '账户已停用')
    if not db.execute('SELECT 1 FROM account_permissions WHERE account_id=? AND permission=?', (identifier, capability)).fetchone():
        raise HTTPException(403, '当前账户没有此工作能力')


def initialize_account_control(store):
    """Run before bootstrap: only accounts already in the old DB get legacy abilities."""
    with store.connection() as db:
        db.executescript('''
            CREATE TABLE IF NOT EXISTS account_permissions (
                account_id TEXT NOT NULL REFERENCES auth_accounts(id),permission TEXT NOT NULL,
                PRIMARY KEY(account_id,permission));
            CREATE TABLE IF NOT EXISTS account_control (
                account_id TEXT PRIMARY KEY REFERENCES auth_accounts(id),active INTEGER NOT NULL DEFAULT 1
                CHECK(active IN (0,1)),version INTEGER NOT NULL DEFAULT 1);
            CREATE TABLE IF NOT EXISTS account_migrations (id TEXT PRIMARY KEY,details TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS account_bootstrap_ledger (
                scope TEXT NOT NULL,name TEXT NOT NULL,account_id TEXT NOT NULL,PRIMARY KEY(scope,name));
            CREATE TABLE IF NOT EXISTS account_admin_requests (
                actor_id TEXT NOT NULL,request_id TEXT NOT NULL,action TEXT NOT NULL,payload_digest TEXT NOT NULL,
                result TEXT NOT NULL,PRIMARY KEY(actor_id,request_id));
            CREATE TABLE IF NOT EXISTS account_admin_events (
                id TEXT PRIMARY KEY,actor_id TEXT NOT NULL,account_id TEXT NOT NULL,action TEXT NOT NULL,
                details TEXT NOT NULL,created_at INTEGER NOT NULL);
        ''')
    with store.transaction() as db:
        if not db.execute("SELECT 1 FROM account_migrations WHERE id='legacy-staff-capabilities-v1'").fetchone():
            previous = [row['id'] for row in db.execute("SELECT id FROM auth_accounts WHERE role='staff' ORDER BY id")]
            for identifier in previous:
                for permission in ('repair_staff', 'material_staff'):
                    db.execute('INSERT OR IGNORE INTO account_permissions VALUES (?,?)', (identifier, permission))
            db.execute('INSERT INTO account_migrations VALUES (?,?)', ('legacy-staff-capabilities-v1', json.dumps(previous)))
        db.execute('INSERT OR IGNORE INTO account_control(account_id) SELECT id FROM auth_accounts')


def bootstrap_capabilities(store, settings):
    """Explicit local configuration grants once; a later revocation survives restart."""
    if settings.environment != 'local' or not settings.bootstrap_development_accounts:
        return
    with store.transaction() as db:
        for account in settings.accounts:
            capabilities = set(getattr(account, 'permissions', []))
            if account.username in settings.academic_admin_usernames:
                capabilities.add('academic_admin')
            if not capabilities:
                continue
            row = db.execute('SELECT id,role FROM auth_accounts WHERE username=?', (account.username,)).fetchone()
            if row is None or (row['role'] != 'staff' and capabilities != {'academic_admin'}):
                raise HTTPException(409, '工作能力只能授予已初始化的工作人员')
            scope = 'configured-capabilities-v1'
            if db.execute('SELECT 1 FROM account_bootstrap_ledger WHERE scope=? AND name=?', (scope, account.username)).fetchone():
                continue
            for capability in capabilities:
                db.execute('INSERT OR IGNORE INTO account_permissions VALUES (?,?)', (row['id'], capability))
            db.execute('INSERT INTO account_bootstrap_ledger VALUES (?,?,?)', (scope, account.username, row['id']))


class AccountRequest(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True, hide_input_in_errors=True)
    request_id: str = Field(min_length=8, max_length=80, pattern=r'^[A-Za-z0-9_-]+$')


class AccountCreate(AccountRequest):
    username: str = Field(pattern=r'^[a-z][a-z0-9_-]{2,39}$')
    display_name: str = Field(min_length=1, max_length=40)
    password: SecretStr = Field(repr=False)
    permissions: list[str] = Field(default_factory=list, max_length=5)

    @field_validator('password')
    @classmethod
    def valid_password(cls, value):
        if not 12 <= len(value.get_secret_value()) <= 128:
            raise ValueError('密码长度应为12–128字符')
        return value

    @field_validator('permissions')
    @classmethod
    def valid_permissions(cls, value):
        if len(set(value)) != len(value) or any(item not in CAPABILITIES for item in value):
            raise ValueError('请选择限定工作能力')
        return value


class AccountChange(AccountRequest):
    expected_version: int = Field(ge=1)


class AccountPermissions(AccountChange):
    permissions: list[str] = Field(max_length=5)
    validate_permissions = field_validator('permissions')(AccountCreate.valid_permissions.__func__)


class AccountActive(AccountChange):
    active: bool


class AccountPassword(AccountChange):
    password: SecretStr = Field(repr=False)
    validate_password = field_validator('password')(AccountCreate.valid_password.__func__)


def digest_request(data):
    values = data.model_dump(exclude={'request_id', 'password'})
    if hasattr(data, 'password'):
        values['password_digest'] = hashlib.sha256(data.password.get_secret_value().encode()).hexdigest()
    return hashlib.sha256(json.dumps(values, sort_keys=True, ensure_ascii=False).encode()).hexdigest()


class AccountAdminStore:
    def __init__(self, store, *, password_slots=None):
        self.store = store
        self.password_slots = password_slots if password_slots is not None else threading.BoundedSemaphore(2)

    def encode_password(self, data):
        """Hash only after read authorization, using the app's shared bounded pool."""
        if not self.password_slots.acquire(blocking=False):
            raise HTTPException(429, '账户密码服务繁忙，请稍后用原信息重试')
        try:
            return password_hash(data.password.get_secret_value())
        finally:
            self.password_slots.release()

    @staticmethod
    def account(db, identifier):
        row = db.execute('''SELECT a.id AS account_id,a.username,a.display_name,a.role,
            COALESCE(c.active,1) AS active,COALESCE(c.version,1) AS version
            FROM auth_accounts a LEFT JOIN account_control c ON c.account_id=a.id WHERE a.id=?''', (identifier,)).fetchone()
        if row is None:
            raise HTTPException(404, '未找到工作账户')
        value = dict(row)
        value['active'] = bool(value['active'])
        value['permissions'] = [r['permission'] for r in db.execute('SELECT permission FROM account_permissions WHERE account_id=? ORDER BY permission', (identifier,))]
        return value

    def snapshot(self, identity):
        with self.store.connection() as db:
            require_capability(db, identity, 'account_admin')
            return {'accounts': [self.account(db, row['id']) for row in db.execute("SELECT id FROM auth_accounts WHERE role='staff' ORDER BY username")],
                    'capabilities': list(CAPABILITIES),
                    'events': [dict(row) for row in db.execute('SELECT * FROM account_admin_events ORDER BY created_at DESC,id DESC LIMIT 100')]}

    @staticmethod
    def previous(db, identity, action, data):
        row = db.execute('SELECT * FROM account_admin_requests WHERE actor_id=? AND request_id=?', (identity['account_id'], data.request_id)).fetchone()
        if row:
            if row['action'] != action or row['payload_digest'] != digest_request(data):
                raise HTTPException(409, '原请求与当前内容不同，请保留原请求重试')
            return json.loads(row['result'])

    @staticmethod
    def record(db, identity, action, data, value, details):
        db.execute('INSERT INTO account_admin_requests VALUES (?,?,?,?,?)', (identity['account_id'], data.request_id, action, digest_request(data), json.dumps(value, ensure_ascii=False)))
        db.execute('INSERT INTO account_admin_events VALUES (?,?,?,?,?,?)', ('AC-' + uuid4().hex, identity['account_id'], value['account_id'], action, json.dumps(details, ensure_ascii=False), int(time.time())))

    def create(self, data, identity):
        # Cheap read checks precede both the expensive hash and pool acquisition.
        # The write transaction repeats them to reject changes during hashing.
        with self.store.connection() as db:
            require_capability(db, identity, 'account_admin')
            old = self.previous(db, identity, 'create', data)
            if old:
                return old, False
            if db.execute('SELECT 1 FROM auth_accounts WHERE username=?', (data.username,)).fetchone():
                raise HTTPException(409, '该用户名已被使用')
        encoded = self.encode_password(data)
        with self.store.transaction() as db:
            require_capability(db, identity, 'account_admin')
            old = self.previous(db, identity, 'create', data)
            if old:
                return old, False
            if db.execute('SELECT 1 FROM auth_accounts WHERE username=?', (data.username,)).fetchone():
                raise HTTPException(409, '该用户名已被使用')
            identifier = 'account-' + uuid4().hex
            db.execute('INSERT INTO auth_accounts VALUES (?,?,?,?,?,?,?)', (identifier, data.username, data.display_name, 'staff', encoded, identifier, int(time.time())))
            db.execute('INSERT INTO account_control(account_id) VALUES (?)', (identifier,))
            from .profile import ProfileStore
            ProfileStore._insert_profile(db, identifier, 'staff')
            for capability in data.permissions:
                db.execute('INSERT INTO account_permissions VALUES (?,?)', (identifier, capability))
            value = self.account(db, identifier)
            self.record(db, identity, 'create', data, value, {'permissions': data.permissions})
            return value, True

    def change(self, identifier, action, data, identity):
        encoded = None
        if action == 'password':
            with self.store.connection() as db:
                require_capability(db, identity, 'account_admin')
                original = self.previous(db, identity, f'{action}:{identifier}', data)
                if original:
                    return original
                current = self.account(db, identifier)
                if current['role'] != 'staff':
                    raise HTTPException(403, '本入口仅管理工作账户')
                if current['version'] != data.expected_version:
                    raise HTTPException(409, '工作账户已更新，请读取后核对')
            encoded = self.encode_password(data)
        with self.store.transaction() as db:
            require_capability(db, identity, 'account_admin')
            original = self.previous(db, identity, f'{action}:{identifier}', data)
            if original:
                return original
            current = self.account(db, identifier)
            if current['role'] != 'staff':
                raise HTTPException(403, '本入口仅管理工作账户')
            if current['version'] != data.expected_version:
                raise HTTPException(409, '工作账户已更新，请读取后核对')
            permissions = data.permissions if action == 'permissions' else current['permissions']
            active = data.active if action == 'active' else current['active']
            if current['active'] and 'account_admin' in current['permissions'] and (not active or 'account_admin' not in permissions):
                other = db.execute('''SELECT 1 FROM auth_accounts a JOIN account_permissions p ON p.account_id=a.id
                    LEFT JOIN account_control c ON c.account_id=a.id WHERE a.id!=? AND a.role='staff'
                    AND p.permission='account_admin' AND COALESCE(c.active,1)=1 LIMIT 1''', (identifier,)).fetchone()
                if other is None:
                    raise HTTPException(409, '必须保留最后一个有效账号管理员')
            db.execute('INSERT OR IGNORE INTO account_control(account_id) VALUES (?)', (identifier,))
            if action == 'permissions':
                db.execute('DELETE FROM account_permissions WHERE account_id=?', (identifier,))
                for capability in permissions:
                    db.execute('INSERT INTO account_permissions VALUES (?,?)', (identifier, capability))
            elif action == 'active':
                db.execute('UPDATE account_control SET active=? WHERE account_id=?', (int(active), identifier))
            elif action == 'password':
                db.execute('UPDATE auth_accounts SET password_hash=? WHERE id=?', (encoded, identifier))
            else:
                raise HTTPException(404, '未知工作账户操作')
            db.execute('UPDATE account_control SET version=version+1 WHERE account_id=?', (identifier,))
            db.execute('DELETE FROM auth_sessions WHERE account_id=?', (identifier,))
            value = self.account(db, identifier)
            self.record(db, identity, f'{action}:{identifier}', data, value, {'active': active, 'permissions': permissions, 'sessions_revoked': True})
            return value


def register_account_routes(app, accounts, actor_dep):
    @app.get('/api/accounts/admin')
    def snapshot(identity=Depends(actor_dep)):
        return accounts.snapshot(identity)

    @app.post('/api/accounts/admin/create')
    def create(data: AccountCreate, response: Response, identity=Depends(actor_dep)):
        value, created = accounts.create(data, identity)
        response.status_code = 201 if created else 200
        return value

    @app.post('/api/accounts/admin/{identifier}/permissions')
    def permissions(identifier: str, data: AccountPermissions, identity=Depends(actor_dep)):
        return accounts.change(identifier, 'permissions', data, identity)

    @app.post('/api/accounts/admin/{identifier}/active')
    def active(identifier: str, data: AccountActive, identity=Depends(actor_dep)):
        return accounts.change(identifier, 'active', data, identity)

    @app.post('/api/accounts/admin/{identifier}/password')
    def password(identifier: str, data: AccountPassword, identity=Depends(actor_dep)):
        return accounts.change(identifier, 'password', data, identity)
