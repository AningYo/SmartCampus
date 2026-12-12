"""Dynamic resource catalogue, explicit demo seed and reversible legacy booking migration."""
import json
import sqlite3
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path
from uuid import uuid4

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from typing import Literal

from .occupancy import instant, require_free

LEGACY = (
    {'id': 'badminton-1', 'code': 'LEGACY-B1', 'name': '羽毛球场', 'name_en': 'Legacy badminton court',
     'location': '旧场地（地点待核对）', 'kind': 'badminton', 'capacity': 4, 'active': True, 'booking_enabled': True, 'verified': False},
    {'id': 'discussion-1', 'code': 'LEGACY-D1', 'name': '讨论室', 'name_en': 'Legacy discussion room',
     'location': '旧场地（地点待核对）', 'kind': 'discussion', 'capacity': 8, 'active': True, 'booking_enabled': True, 'verified': False},
)


class ResourceEdit(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True, str_strip_whitespace=True, hide_input_in_errors=True)
    request_id: str = Field(min_length=8, max_length=80, pattern=r'^[A-Za-z0-9_-]+$')
    expected_version: int = Field(ge=0)
    id: str = Field(min_length=1, max_length=40, pattern=r'^[A-Za-z0-9_-]+$')
    code: str = Field(min_length=1, max_length=40)
    name: str = Field(min_length=1, max_length=100)
    name_en: str = Field(min_length=1, max_length=160)
    location: str = Field(min_length=1, max_length=160)
    kind: Literal['badminton', 'discussion', 'classroom']
    capacity: int | None = Field(default=None, ge=1, le=1000)
    active: bool = True
    booking_enabled: bool = True
    verified: bool = False

    @field_validator('*', mode='before')
    @classmethod
    def clean(cls, value):
        if isinstance(value, str) and any(ord(c) < 32 for c in value):
            raise ValueError('资源字段不能包含控制字符')
        return value


class MaintenanceEdit(BaseModel):
    model_config = ResourceEdit.model_config
    request_id: str = Field(min_length=8, max_length=80, pattern=r'^[A-Za-z0-9_-]+$')
    expected_version: int = Field(ge=0)
    id: str = Field(min_length=1, max_length=80)
    resource_id: str = Field(min_length=1, max_length=40)
    start_at: str
    end_at: str
    reason: str = Field(min_length=1, max_length=300)
    active: bool = True

    @field_validator('start_at', 'end_at')
    @classmethod
    def aware(cls, value):
        try:
            parsed = datetime.fromisoformat(value.replace('Z', '+00:00'))
            if parsed.tzinfo is None:
                raise ValueError()
            return parsed.astimezone(timezone.utc).isoformat(timespec='seconds').replace('+00:00', 'Z')
        except ValueError:
            raise ValueError('请使用包含时区的有效时间') from None

    @model_validator(mode='after')
    def interval(self):
        if instant(self.end_at) <= instant(self.start_at):
            raise ValueError('结束必须晚于开始')
        return self


class MappingEdit(BaseModel):
    model_config = ResourceEdit.model_config
    request_id: str = Field(min_length=8, max_length=80, pattern=r'^[A-Za-z0-9_-]+$')
    expected_version: int = Field(ge=0)
    location: str = Field(min_length=1, max_length=100)
    resource_id: str = Field(min_length=1, max_length=40)


class ResourceStore:
    def __init__(self, store, clock=None):
        self.store = store
        self.clock = clock or (lambda: datetime.now(timezone.utc))
        with store.connection() as db:
            db.executescript('''
                CREATE TABLE IF NOT EXISTS resources (
                    id TEXT PRIMARY KEY,code TEXT NOT NULL UNIQUE COLLATE NOCASE,name TEXT NOT NULL,name_en TEXT NOT NULL,
                    location TEXT NOT NULL,kind TEXT NOT NULL CHECK(kind IN ('badminton','discussion','classroom')),
                    capacity INTEGER,active INTEGER NOT NULL,booking_enabled INTEGER NOT NULL,verified INTEGER NOT NULL,
                    version INTEGER NOT NULL);
                CREATE TABLE IF NOT EXISTS resource_maintenance (
                    id TEXT PRIMARY KEY,resource_id TEXT NOT NULL REFERENCES resources(id),start_at TEXT NOT NULL,end_at TEXT NOT NULL,
                    reason TEXT NOT NULL,active INTEGER NOT NULL,version INTEGER NOT NULL,CHECK(end_at>start_at));
                CREATE TABLE IF NOT EXISTS resource_mappings (
                    location TEXT PRIMARY KEY,resource_id TEXT NOT NULL REFERENCES resources(id),version INTEGER NOT NULL);
                CREATE TABLE IF NOT EXISTS resource_requests (
                    actor_id TEXT NOT NULL,request_id TEXT NOT NULL,payload TEXT NOT NULL,result TEXT NOT NULL,
                    PRIMARY KEY(actor_id,request_id));
                CREATE TABLE IF NOT EXISTS resource_changes (
                    seq INTEGER PRIMARY KEY,actor_id TEXT NOT NULL,operation TEXT NOT NULL,object_id TEXT NOT NULL,
                    before_json TEXT,after_json TEXT NOT NULL,occurred_at TEXT NOT NULL);
                CREATE TABLE IF NOT EXISTS resource_migrations (id TEXT PRIMARY KEY,details TEXT NOT NULL);
            ''')
        # Only compatibility metadata for the old IDs; never infer a physical demo asset.
        with store.transaction() as db:
            for item in LEGACY:
                self._insert_missing(db, item)
            if not db.execute("SELECT 1 FROM resource_migrations WHERE id='legacy-verification-v1'").fetchone():
                changed = []
                for item in LEGACY:
                    row = db.execute('SELECT * FROM resources WHERE id=?', (item['id'],)).fetchone()
                    if row and row['version'] == 1 and {key: row[key] for key in item} == {**item, 'verified': True}:
                        # Correct only the exact untouched early development
                        # default. Administrator changes and all booking rows stay.
                        db.execute('UPDATE resources SET verified=0,version=2 WHERE id=?', (item['id'],))
                        changed.append(item['id'])
                db.execute('INSERT INTO resource_migrations VALUES (?,?)', ('legacy-verification-v1', json.dumps(changed)))

    @staticmethod
    def _insert_missing(db, item):
        db.execute('INSERT OR IGNORE INTO resources VALUES (?,?,?,?,?,?,?,?,?,?,1)',
                   tuple(item[k] for k in ('id', 'code', 'name', 'name_en', 'location', 'kind', 'capacity', 'active', 'booking_enabled', 'verified')))

    def initialize_demo(self):
        seed = json.loads((Path(__file__).parent / 'data' / 'resources-demo-v1.json').read_text(encoding='utf-8'))
        with self.store.transaction() as db:
            for item in seed:
                self._insert_missing(db, item)

    def initialize_home_catalogue(self, academic=None, *, synthetic_lessons=False):
        from .home_catalogue import upgrade
        return upgrade(self, academic, synthetic_lessons=synthetic_lessons)

    def home_catalogue_report(self):
        from .home_catalogue import report_for
        return report_for(self)

    @staticmethod
    def record(row):
        out = dict(row)
        for field in ('active', 'booking_enabled', 'verified'):
            out[field] = bool(out[field])
        return out

    def catalogue(self, *, include_archived=False, display=False):
        with self.store.connection() as db:
            from .resource_display import resource_display
            rows = [self.record(r) for r in db.execute('SELECT * FROM resources' + ('' if include_archived else ' WHERE active=1') + ' ORDER BY kind,code,id')]
            return [resource_display(row, db) for row in rows] if display else rows

    @staticmethod
    def get(db, resource_id, *, display=False):
        row = db.execute('SELECT * FROM resources WHERE id=?', (resource_id,)).fetchone()
        if row is None:
            raise HTTPException(404, '未找到该场地')
        result = ResourceStore.record(row)
        if display:
            from .resource_display import resource_display
            return resource_display(result, db)
        return result

    @staticmethod
    def assert_bookable(resource):
        if not resource['active'] or not resource['booking_enabled']:
            raise HTTPException(409, {'code': 'resource_paused', 'message': '该场地已暂停新预约'})
        if not resource['verified']:
            raise HTTPException(409, {'code': 'room_unverified' if resource['kind'] == 'classroom' else 'resource_unverified',
                'message': '该教室授课占用尚待管理员核对' if resource['kind'] == 'classroom' else '该场地地点和开放状态尚待管理员核对'})

    @staticmethod
    def authorize(db, identity, permission):
        from .account_admin import require_capability
        require_capability(db, identity, permission)

    def snapshot(self, identity):
        with self.store.connection() as db:
            try:
                self.authorize(db, identity, 'resource_admin')
            except HTTPException:
                self.authorize(db, identity, 'academic_admin')
            return {'resources': [self.record(r) for r in db.execute('SELECT * FROM resources ORDER BY code,id')],
                    'maintenance': [dict(r) for r in db.execute('SELECT * FROM resource_maintenance ORDER BY start_at,id')],
                    'mappings': [dict(r) for r in db.execute('SELECT * FROM resource_mappings ORDER BY location')],
                    'unmapped_locations': [r[0] for r in db.execute('''SELECT DISTINCT location FROM academic_patterns
                        WHERE room_id IS NULL AND location NOT IN (SELECT location FROM resource_mappings) ORDER BY location''')]
                        if db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='academic_patterns'").fetchone() else []}

    def save(self, kind, edit, identity, academic=None):
        permission = 'academic_admin' if kind == 'mappings' else 'resource_admin'
        tables = {'resources': 'resources', 'maintenance': 'resource_maintenance', 'mappings': 'resource_mappings'}
        if kind not in tables:
            raise HTTPException(404, '未找到管理资源')
        body = edit.model_dump()
        canonical = json.dumps({'kind': kind, **body}, ensure_ascii=False, sort_keys=True, separators=(',', ':'))
        aid = identity.get('account_id')
        with self.store.transaction() as db:
            self.authorize(db, identity, permission)
            old_request = db.execute('SELECT * FROM resource_requests WHERE actor_id=? AND request_id=?', (aid, edit.request_id)).fetchone()
            if old_request:
                if old_request['payload'] != canonical:
                    raise HTTPException(409, '同一请求标识不能用于不同内容')
                return json.loads(old_request['result'])
            key = 'location' if kind == 'mappings' else 'id'
            identifier = body[key]
            old = db.execute(f'SELECT * FROM {tables[kind]} WHERE {key}=?', (identifier,)).fetchone()
            if (old is None and edit.expected_version != 0) or (old is not None and old['version'] != edit.expected_version):
                raise HTTPException(409, {'code': 'version_conflict', 'message': '资料已更新，请核对最新再保存'})
            values = {k: v for k, v in body.items() if k not in ('request_id', 'expected_version')}
            values['version'] = 1 if old is None else old['version'] + 1
            if kind == 'resources' and old is not None and old['kind'] != edit.kind:
                raise HTTPException(409, '已创建资源类型不能改变，请新建独立资源')
            if kind == 'maintenance':
                self.get(db, edit.resource_id)
                if edit.active:
                    if instant(edit.start_at) <= self.clock().astimezone(timezone.utc):
                        raise HTTPException(422, '维护开始时间必须晚于当前时间')
                    require_free(db, edit.resource_id, edit.start_at, edit.end_at, exclude_maintenance=edit.id)
            if kind == 'mappings':
                target = self.get(db, edit.resource_id)
                if target['kind'] != 'classroom' or not target['active']:
                    raise HTTPException(422, '地点映射必须选择有效教室')
                if academic is None:
                    raise HTTPException(503, '教学模块尚未就绪')
            columns = list(values)
            updates = ','.join(f'{c}=excluded.{c}' for c in columns if c != key)
            try:
                db.execute(f"INSERT INTO {tables[kind]} ({','.join(columns)}) VALUES ({','.join('?' for _ in columns)}) ON CONFLICT({key}) DO UPDATE SET {updates}", tuple(values.values()))
            except sqlite3.IntegrityError:
                raise HTTPException(409, '资源编号已被使用') from None
            if kind == 'mappings':
                academic._regenerate(db)
            result = dict(db.execute(f'SELECT * FROM {tables[kind]} WHERE {key}=?', (identifier,)).fetchone())
            if kind == 'resources':
                result = self.record(result)
            now = self.clock().astimezone(timezone.utc).isoformat().replace('+00:00', 'Z')
            db.execute('INSERT INTO resource_changes(actor_id,operation,object_id,before_json,after_json,occurred_at) VALUES (?,?,?,?,?,?)',
                       (aid, kind, identifier, json.dumps(dict(old), ensure_ascii=False) if old else None, json.dumps(result, ensure_ascii=False), now))
            db.execute('INSERT INTO resource_requests VALUES (?,?,?,?)', (aid, edit.request_id, canonical, json.dumps(result, ensure_ascii=False)))
            return result


def migrate_bookings(store):
    """Copy all legacy values transactionally, check exact rows; never drop the external backup."""
    with store.connection() as db:
        schema = db.execute("SELECT sql FROM sqlite_master WHERE type='table' AND name='bookings'").fetchone()
        if not schema or 'CHECK(resource_id IN' not in schema[0]:
            return None
        backup_dir = store.path.parent / '.migration-backups'
        backup_dir.mkdir(exist_ok=True)
        backup_path = backup_dir / f'{store.path.stem}-before-resources-{uuid4().hex}.sqlite3'
    with store.transaction() as db:
        # Another initializer may have completed while the backup was prepared.
        current = db.execute("SELECT sql FROM sqlite_master WHERE name='bookings'").fetchone()[0]
        if 'CHECK(resource_id IN' not in current:
            return None
        # Hold the writer reservation while an independent reader takes the
        # committed, WAL-aware snapshot: no booking can slip between backup and migration.
        with store.connection() as source, closing(sqlite3.connect(backup_path)) as target:
            source.backup(target)
            if target.execute('PRAGMA integrity_check').fetchone()[0] != 'ok':
                raise RuntimeError('Migration backup integrity failed')
        before = [tuple(r) for r in db.execute('SELECT * FROM bookings ORDER BY id')]
        columns = [r['name'] for r in db.execute('PRAGMA table_info(bookings)')]
        old_columns = ','.join(columns)
        db.execute('''CREATE TABLE bookings_resource_migration (
            id TEXT PRIMARY KEY,student_id TEXT NOT NULL,request_id TEXT NOT NULL,payload TEXT NOT NULL,
            resource_id TEXT NOT NULL,start_at TEXT NOT NULL,end_at TEXT NOT NULL,
            status TEXT NOT NULL CHECK(status IN ('confirmed','cancelled')),created_at TEXT NOT NULL,cancelled_at TEXT,
            UNIQUE(student_id,request_id),CHECK((status='confirmed' AND cancelled_at IS NULL) OR (status='cancelled' AND cancelled_at IS NOT NULL)))''')
        db.execute(f'INSERT INTO bookings_resource_migration ({old_columns}) SELECT {old_columns} FROM bookings')
        if [tuple(r) for r in db.execute(f'SELECT {old_columns} FROM bookings_resource_migration ORDER BY id')] != before:
            raise RuntimeError('Booking migration exact-row verification failed')
        db.execute('DROP TABLE bookings')
        db.execute('ALTER TABLE bookings_resource_migration RENAME TO bookings')
        db.execute("CREATE UNIQUE INDEX booking_active_slot ON bookings(resource_id,start_at) WHERE status='confirmed'")
        db.execute('CREATE INDEX booking_student_list ON bookings(student_id,created_at)')
        if db.execute('PRAGMA foreign_key_check').fetchall():
            raise RuntimeError('Booking migration foreign key verification failed')
    return backup_path
