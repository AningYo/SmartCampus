"""WS-06 real HTTP capability isolation and durable account/session changes.

All databases and generated website passwords live in pytest temporary directories.
This is developer self-verification, not an independent QA verdict.
"""
import json
import secrets
import shutil
import sqlite3
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from threading import Barrier, Event

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from backend.account_admin import AccountActive, AccountAdminStore, AccountCreate, AccountPassword, CAPABILITIES
from backend.app import create_app
from backend.auth import AuthStore, password_hash
from backend.auth_config import AuthSettings
from backend.demo_bootstrap import initialize_demo
from backend.repair_ai import RepairParser, UnavailableProvider
from backend.store import RepairStore
from backend.tests.test_assessment import definition

NOW = datetime(2026, 10, 13, 3, tzinfo=timezone.utc)


class PrivatePasswords(dict):
    def __repr__(self):
        return '<generated website passwords redacted>'


def application(path, production=False):
    return create_app(path, testing=True, auth_settings=AuthSettings(environment='production' if production else 'local'),
                      learning_clock=lambda: NOW, assessment_clock=lambda: NOW,
                      repair_parser=RepairParser(UnavailableProvider()))


def login(client, passwords, name='demo_admin'):
    result = client.post('/api/auth/login', json={'username': name, 'password': passwords[name]},
                         headers={'X-SmartCampus-Client': 'web'})
    assert result.status_code == 200, result.status_code
    client.headers['X-CSRF-Token'] = result.json()['csrf_token']
    return result.json()


@pytest.fixture(scope='module')
def workspace_seed(tmp_path_factory):
    root = tmp_path_factory.mktemp('workspace-accounts-seed')
    path, credential_file = root / 'seed.sqlite3', root / 'private' / 'website.json'
    initialize_demo(path, credential_file, production=True)
    private = json.loads(credential_file.read_text(encoding='utf-8'))['accounts']
    passwords = PrivatePasswords({name: value['password'] for name, value in private.items()})
    client = TestClient(application(path))
    login(client, passwords, 'demo_student_1')
    repair = client.post('/api/repairs', json={'request_id': 'permissions-repair-001', 'device': '空调',
        'location': '合成3栋512', 'description': '空调无法制冷', 'phone': '13800138000'})
    material = client.post('/api/administration/applications', json={'request_id': 'permissions-material-001',
        'material': '在读证明', 'language': '中文', 'purpose': '合成测试'})
    assert repair.status_code == material.status_code == 201
    login(client, passwords)
    assignment = client.get('/api/academic/assignments').json()['assignments'][0]
    quiz = client.get('/api/academic/assessments').json()['assessments'][0]
    return path, passwords, {'repair': repair.json()['id'], 'material': material.json()['id'],
                            'assignment': assignment['id'], 'quiz': quiz['id']}


@pytest.fixture
def workspace_environment(tmp_path, workspace_seed):
    path = tmp_path / 'accounts.sqlite3'
    shutil.copy2(workspace_seed[0], path)
    with TestClient(application(path)) as client:
        yield client, path, workspace_seed[1], workspace_seed[2]


PERMISSIONS = {
    'demo_admin': set(CAPABILITIES), 'demo_teaching': {'academic_admin'},
    'demo_resources': {'resource_admin'}, 'demo_repairs': {'repair_staff'},
    'demo_materials': {'material_staff'}, 'demo_student_1': set(), 'demo_student_2': set(),
}


@pytest.mark.parametrize('username', list(PERMISSIONS))
def test_seven_accounts_read_lists_details_and_write_negative_matrix(workspace_environment, username):
    client, path, passwords, ids = workspace_environment
    identity = login(client, passwords, username)
    capabilities = PERMISSIONS[username]
    assert set(identity['permissions']) == capabilities
    academic_reads = ['/api/academic/admin', '/api/academic/assignments',
        f"/api/academic/assignments/{ids['assignment']}", f"/api/academic/assignments/{ids['assignment']}/submissions",
        '/api/academic/assessments', f"/api/academic/assessments/{ids['quiz']}", '/api/academic/assessment-attempts']
    for endpoint in academic_reads:
        assert client.get(endpoint).status_code == (200 if 'academic_admin' in capabilities else 403), endpoint
    if 'academic_admin' not in capabilities:
        assert client.get('/api/academic/assessment-attempts/synthetic-missing').status_code == 403
    assert client.get('/api/accounts/admin').status_code == (200 if 'account_admin' in capabilities else 403)
    assert client.get('/api/resources/admin').status_code == (200 if capabilities & {'academic_admin', 'resource_admin'} else 403)
    if identity['role'] == 'staff':
        for endpoint in ['/api/repairs', f"/api/repairs/{ids['repair']}"]:
            assert client.get(endpoint).status_code == (200 if 'repair_staff' in capabilities else 403)
        for endpoint in ['/api/administration/applications', f"/api/administration/applications/{ids['material']}"]:
            assert client.get(endpoint).status_code == (200 if 'material_staff' in capabilities else 403)
    else:
        assert client.get('/api/repairs').status_code == 200
        assert client.get('/api/administration/applications').status_code == 200
        expected = 200 if username == 'demo_student_1' else 404
        assert client.get(f"/api/repairs/{ids['repair']}").status_code == expected
        assert client.get(f"/api/administration/applications/{ids['material']}").status_code == expected
    writes = [
        ('academic_admin', '/api/academic/admin/classes', {'id': 'forbidden-class', 'name': '合成班级', 'expected_version': 0}),
        ('academic_admin', '/api/academic/admin/courses', {'id': 'forbidden-course', 'official_code': 'DEMO-COURSE', 'title': '合成课程', 'expected_version': 0}),
        ('academic_admin', '/api/academic/admin/links', {'class_id': 'DEMO-2026-CS-1', 'course_id': 'CSIT881', 'expected_version': 1}),
        ('academic_admin', '/api/academic/admin/students', {'account_id': identity['account_id'], 'class_id': 'DEMO-2026-CS-1', 'expected_version': 1}),
        ('academic_admin', '/api/academic/admin/patterns', {'id': 'forbidden-pattern', 'course_id': 'CSIT881', 'class_ids': ['DEMO-2026-CS-1'],
            'weekday': 1, 'period_start': 1, 'period_end': 2, 'weeks_start': 1, 'weeks_end': 10, 'location': '合成教室', 'expected_version': 0}),
        ('academic_admin', '/api/academic/assignments', {'course_id': 'CSIT881', 'class_ids': ['DEMO-2026-CS-1'],
            'title': '合成作业', 'description': '说明设计', 'open_at': '2026-10-12T00:00:00Z',
            'close_at': '2026-10-20T00:00:00Z', 'request_id': 'forbidden-assignment'}),
        ('academic_admin', f"/api/academic/assignments/{ids['assignment']}/close", {'request_id': 'forbidden-close', 'expected_version': 1}),
        ('academic_admin', f"/api/academic/assignments/{ids['assignment']}/publish", {'request_id': 'forbidden-publish', 'expected_version': 1}),
        ('academic_admin', f"/api/academic/assignments/{ids['assignment']}/versions", {'request_id': 'forbidden-version', 'expected_version': 1}),
        ('academic_admin', '/api/academic/assessments', definition().model_dump()),
        ('academic_admin', f"/api/academic/assessments/{ids['quiz']}/close", {'expected_version': 1}),
        ('academic_admin', f"/api/academic/assessments/{ids['quiz']}/publish", {'expected_version': 1}),
        ('academic_admin', f"/api/academic/assessments/{ids['quiz']}/versions", {'request_id': 'forbidden-quiz-version', 'expected_version': 1}),
        ('academic_admin', '/api/academic/assessment-attempts/synthetic-missing/ai-reference',
            {'request_id': 'forbidden-ai-reference', 'expected_version': 1}),
        ('academic_admin', '/api/academic/assessment-attempts/synthetic-missing/review',
            {'expected_version': 1, 'scores': {}, 'feedback': {}}),
        ('academic_admin', '/api/academic/assessment-attempts/synthetic-missing/publish-result', {'expected_version': 1}),
        ('resource_admin', '/api/resources/admin/resources', {'id': 'forbidden-room', 'code': 'FORBIDDEN-ROOM',
            'name': '合成房间', 'name_en': 'Synthetic room', 'kind': 'classroom', 'location': '合成地点',
            'capacity': 20, 'active': True, 'booking_enabled': True, 'verified': False,
            'expected_version': 0, 'request_id': 'forbidden-resource'}),
        ('resource_admin', '/api/resources/admin/maintenance', {'id': 'forbidden-maintenance', 'resource_id': 'badminton-1',
            'start_at': '2026-10-15T00:00:00Z', 'end_at': '2026-10-15T01:00:00Z', 'reason': '合成维护',
            'expected_version': 0, 'request_id': 'forbidden-maintenance'}),
        ('academic_admin', '/api/resources/admin/mappings', {'location': '合成教室', 'resource_id': 'demo-n101',
            'expected_version': 0, 'request_id': 'forbidden-mapping'}),
        ('repair_staff', f"/api/repairs/{ids['repair']}/transitions", {'expected_status': 'pending', 'status': 'working', 'note': '受理'}),
        ('material_staff', f"/api/administration/applications/{ids['material']}/reviews",
            {'expected_version': 1, 'expected_status': 'review', 'status': 'approved', 'note': '人工核对'}),
        ('account_admin', '/api/accounts/admin/create', {'username': 'forbiddenstaff', 'display_name': '合成工作人员',
            'password': secrets.token_urlsafe(24), 'permissions': [], 'request_id': 'forbidden-account'}),
        ('account_admin', f"/api/accounts/admin/{identity['account_id']}/permissions",
            {'expected_version': 1, 'permissions': ['account_admin'], 'request_id': 'self-escalation-denied'}),
        ('account_admin', f"/api/accounts/admin/{identity['account_id']}/active", {'expected_version': 1, 'active': False, 'request_id': 'forbidden-disable'}),
        ('account_admin', f"/api/accounts/admin/{identity['account_id']}/password", {'expected_version': 1,
            'password': secrets.token_urlsafe(24), 'request_id': 'forbidden-password'}),
    ]
    with sqlite3.connect(path) as db:
        counts = {table: db.execute(f'SELECT count(*) FROM {table}').fetchone()[0]
                  for table in ('account_admin_requests', 'assignment_admin_requests', 'assessment_events', 'repair_history', 'administration_history')}
    for capability, endpoint, body in writes:
        if capability not in capabilities:
            assert client.post(endpoint, json=body).status_code == 403, endpoint
    with sqlite3.connect(path) as db:
        assert counts == {table: db.execute(f'SELECT count(*) FROM {table}').fetchone()[0] for table in counts}


def test_account_creation_original_key_replay_conflict_and_no_secret_output(workspace_environment):
    client, path, passwords, _ = workspace_environment
    login(client, passwords)
    body = {'username': 'newworker', 'display_name': '合成新工作人员', 'password': secrets.token_urlsafe(24),
            'permissions': [], 'request_id': 'create-worker-original'}
    created = client.post('/api/accounts/admin/create', json=body)
    assert created.status_code == 201
    assert created.json()['role'] == 'staff' and created.json()['permissions'] == []
    replay = client.post('/api/accounts/admin/create', json=body)
    assert replay.status_code == 200 and replay.json() == created.json()
    assert client.post('/api/accounts/admin/create', json={**body, 'display_name': '不同内容'}).status_code == 409
    assert client.post('/api/accounts/admin/create', json={**body, 'request_id': 'new-key-same-username'}).status_code == 409
    assert body['password'] not in created.text
    assert body['password'] not in repr(AccountCreate(**body))
    audit = client.get('/api/accounts/admin').text
    assert body['password'] not in audit and 'password_hash' not in audit
    invalid = client.post('/api/accounts/admin/create', json={**body, 'username': 'invalid', 'password': 'badsecret'})
    assert invalid.status_code == 422 and 'badsecret' not in invalid.text
    with sqlite3.connect(path) as db:
        assert db.execute("SELECT count(*) FROM auth_accounts WHERE username='newworker'").fetchone()[0] == 1
        assert db.execute("SELECT count(*) FROM account_admin_events WHERE action='create'").fetchone()[0] == 1
        assert body['password'] not in repr(db.execute('SELECT * FROM account_admin_requests').fetchall())


@pytest.mark.parametrize('action', ['permissions', 'active', 'password'])
def test_account_changes_revoke_all_old_sessions_and_survive_restart(workspace_environment, action):
    client, path, passwords, _ = workspace_environment
    other = TestClient(application(path))
    target = login(other, passwords, 'demo_repairs')
    third = TestClient(application(path))
    login(third, passwords, 'demo_repairs')
    login(client, passwords)
    body = {'request_id': 'durable-change-original', 'expected_version': 1}
    new_password = secrets.token_urlsafe(24)
    body.update({'permissions': []} if action == 'permissions' else {'active': False} if action == 'active' else {'password': new_password})
    endpoint = f"/api/accounts/admin/{target['account_id']}/{action}"
    result = client.post(endpoint, json=body)
    assert result.status_code == 200 and result.json()['version'] == 2
    assert client.post(endpoint, json=body).json() == result.json()
    for stale in [other, third]:
        assert stale.get('/api/auth/session').status_code == 401
        assert stale.get('/api/repairs').status_code == 401
        assert stale.post('/api/repairs/missing/transitions', json={'expected_status': 'pending', 'status': 'working', 'note': '旧会话'}).status_code == 401
    restarted = TestClient(application(path))
    old_login = restarted.post('/api/auth/login', json={'username': 'demo_repairs', 'password': passwords['demo_repairs']},
                                headers={'X-SmartCampus-Client': 'web'})
    assert old_login.status_code == (200 if action == 'permissions' else 401)
    if action == 'permissions':
        assert old_login.json()['permissions'] == []
        assert restarted.get('/api/repairs').status_code == 403
    elif action == 'password':
        local = PrivatePasswords({'demo_repairs': new_password})
        assert login(restarted, local, 'demo_repairs')['permissions'] == ['repair_staff']
    with sqlite3.connect(path) as db:
        assert db.execute('SELECT count(*) FROM account_admin_events WHERE account_id=?', (target['account_id'],)).fetchone()[0] == 1
        assert new_password not in repr(db.execute('SELECT * FROM account_admin_events').fetchall())


@pytest.mark.parametrize('action,change', [('active', {'active': False}), ('permissions', {'permissions': []})])
def test_last_active_account_admin_protection_and_stale_version(workspace_environment, action, change):
    client, path, passwords, _ = workspace_environment
    identity = login(client, passwords)
    endpoint = f"/api/accounts/admin/{identity['account_id']}/{action}"
    assert client.post(endpoint, json={'request_id': 'last-admin-protection', 'expected_version': 1, **change}).status_code == 409
    assert client.get('/api/accounts/admin').status_code == 200
    target = next(row for row in client.get('/api/accounts/admin').json()['accounts'] if row['username'] == 'demo_teaching')
    assert client.post(f"/api/accounts/admin/{target['account_id']}/active", json={
        'request_id': 'stale-account-version', 'expected_version': 99, 'active': False}).status_code == 409
    with sqlite3.connect(path) as db:
        assert db.execute('SELECT count(*) FROM account_admin_events').fetchone()[0] == 0


def test_concurrent_self_disable_preserves_exactly_one_active_admin(workspace_environment):
    client, path, passwords, _ = workspace_environment
    admin = login(client, passwords)
    second = client.post('/api/accounts/admin/create', json={'username': 'secondadmin', 'display_name': '合成第二管理员',
        'password': secrets.token_urlsafe(24), 'permissions': ['account_admin'], 'request_id': 'second-admin-create'}).json()
    barrier = Barrier(2)
    accounts = AccountAdminStore(RepairStore(path))
    def disable(identifier):
        barrier.wait(timeout=10)
        try:
            accounts.change(identifier, 'active', AccountActive(expected_version=1, request_id='disable-' + identifier, active=False),
                            {'account_id': identifier, 'role': 'staff'})
            return 200
        except HTTPException as error:
            return error.status_code
    with ThreadPoolExecutor(max_workers=2) as executor:
        results = list(executor.map(disable, [admin['account_id'], second['account_id']]))
    assert sorted(results) == [200, 409]
    with sqlite3.connect(path) as db:
        assert db.execute("SELECT count(*) FROM account_permissions p JOIN account_control c ON c.account_id=p.account_id WHERE permission='account_admin' AND active=1").fetchone()[0] == 1


def test_concurrent_same_original_create_key_adds_one_account_and_one_audit(workspace_environment):
    client, path, passwords, _ = workspace_environment
    admin = login(client, passwords)
    body = AccountCreate(username='concurrentworker', display_name='合成并发工作人员', password=secrets.token_urlsafe(24),
                         permissions=['material_staff'], request_id='concurrent-create-original')
    barrier = Barrier(2)
    accounts = AccountAdminStore(RepairStore(path))
    def create(_):
        barrier.wait(timeout=10)
        return accounts.create(body, admin)
    with ThreadPoolExecutor(max_workers=2) as executor:
        result = list(executor.map(create, range(2)))
    assert result[0][0] == result[1][0]
    assert sorted(row[1] for row in result) == [False, True]
    with sqlite3.connect(path) as db:
        assert db.execute("SELECT count(*) FROM auth_accounts WHERE username='concurrentworker'").fetchone()[0] == 1
        assert db.execute("SELECT count(*) FROM account_admin_events WHERE action='create'").fetchone()[0] == 1
        assert db.execute("SELECT count(*) FROM account_admin_requests WHERE request_id='concurrent-create-original'").fetchone()[0] == 1


def test_legacy_staff_migration_once_and_new_staff_never_gets_default_capabilities(tmp_path):
    path = tmp_path / 'legacy.sqlite3'
    base = RepairStore(path)
    old_password = secrets.token_urlsafe(24)
    with base.connection() as db:
        db.executescript('''CREATE TABLE auth_accounts(id TEXT PRIMARY KEY,username TEXT UNIQUE,display_name TEXT,
            role TEXT,password_hash TEXT,repair_owner_id TEXT UNIQUE,created_at INTEGER);''')
        db.execute('INSERT INTO auth_accounts VALUES (?,?,?,?,?,?,?)', ('old-staff', 'oldstaff', '旧工作人员', 'staff', password_hash(old_password), 'old-staff', 1))
    settings = AuthSettings(bootstrap_development_accounts=True, accounts=[dict(username='newstaff', display_name='新工作人员',
                              role='staff', password=secrets.token_urlsafe(24))])
    AuthStore(base, settings)
    with base.connection() as db:
        assert {row[0] for row in db.execute("SELECT permission FROM account_permissions WHERE account_id='old-staff'")} == {'repair_staff', 'material_staff'}
        assert db.execute("SELECT count(*) FROM account_permissions WHERE account_id=(SELECT id FROM auth_accounts WHERE username='newstaff')").fetchone()[0] == 0
        db.execute("DELETE FROM account_permissions WHERE account_id='old-staff' AND permission='repair_staff'")
    AuthStore(base, settings)
    with base.connection() as db:
        assert [row[0] for row in db.execute("SELECT permission FROM account_permissions WHERE account_id='old-staff'")] == ['material_staff']
        assert json.loads(db.execute("SELECT details FROM account_migrations WHERE id='legacy-staff-capabilities-v1'").fetchone()[0]) == ['old-staff']


def test_explicit_configured_capability_grant_does_not_return_after_revocation_and_restart(tmp_path):
    path = tmp_path / 'configured.sqlite3'
    settings = AuthSettings(bootstrap_development_accounts=True, accounts=[dict(username='configuredstaff', display_name='合成工作员',
        role='staff', password=secrets.token_urlsafe(24), permissions=['academic_admin', 'repair_staff'])])
    create_app(path, testing=True, auth_settings=settings, repair_parser=RepairParser(UnavailableProvider()))
    with sqlite3.connect(path) as db:
        identifier = db.execute("SELECT id FROM auth_accounts WHERE username='configuredstaff'").fetchone()[0]
        assert {row[0] for row in db.execute('SELECT permission FROM account_permissions WHERE account_id=?', (identifier,))} == {'academic_admin', 'repair_staff'}
        db.execute('DELETE FROM account_permissions WHERE account_id=?', (identifier,))
        before_hash = db.execute('SELECT password_hash FROM auth_accounts WHERE id=?', (identifier,)).fetchone()[0]
    create_app(path, testing=True, auth_settings=settings, repair_parser=RepairParser(UnavailableProvider()))
    with sqlite3.connect(path) as db:
        assert db.execute('SELECT count(*) FROM account_permissions WHERE account_id=?', (identifier,)).fetchone()[0] == 0
        assert db.execute('SELECT password_hash FROM auth_accounts WHERE id=?', (identifier,)).fetchone()[0] == before_hash
        assert db.execute("SELECT count(*) FROM account_bootstrap_ledger WHERE scope='configured-capabilities-v1' AND account_id=?", (identifier,)).fetchone()[0] == 1


def test_account_api_enforces_csrf_origin_and_public_capability_rejection(workspace_environment):
    client, _, passwords, _ = workspace_environment
    login(client, passwords)
    body = {'username': 'guardedworker', 'display_name': '合成', 'password': secrets.token_urlsafe(24),
            'permissions': [], 'request_id': 'guarded-work-account'}
    csrf = client.headers.pop('X-CSRF-Token')
    assert client.post('/api/accounts/admin/create', json=body).status_code == 403
    client.headers['X-CSRF-Token'] = csrf
    assert client.post('/api/accounts/admin/create', json=body, headers={'Origin': 'https://evil.invalid'}).status_code == 403
    assert client.post('/api/accounts/admin/create', json={**body, 'permissions': ['invented']}).status_code == 422
    assert client.post('/api/accounts/admin/create', json={**body, 'permissions': ['repair_staff', 'repair_staff']}).status_code == 422
    assert client.post('/api/auth/register', json={**body, 'role': 'staff'}, headers={'X-SmartCampus-Client': 'web'}).status_code == 422


@pytest.mark.parametrize('action', ['active', 'password'])
def test_login_validated_before_account_change_cannot_insert_an_old_session(workspace_environment, monkeypatch, action):
    client, path, passwords, _ = workspace_environment
    admin = login(client, passwords)
    target = next(row for row in client.get('/api/accounts/admin').json()['accounts'] if row['username'] == 'demo_repairs')
    auth = AuthStore(RepairStore(path), AuthSettings())
    from backend import auth as auth_module
    original_matches = auth_module.password_matches
    validated, continue_login = Event(), Event()
    def paused_check(secret, encoded):
        matched = original_matches(secret, encoded)
        validated.set()
        assert continue_login.wait(timeout=10)
        return matched
    monkeypatch.setattr(auth_module, 'password_matches', paused_check)
    def late_login():
        try:
            auth.login('demo_repairs', passwords['demo_repairs'], '')
            return 200
        except HTTPException as error:
            return error.status_code
    with ThreadPoolExecutor(max_workers=1) as executor:
        future = executor.submit(late_login)
        try:
            assert validated.wait(timeout=10)
            model = AccountActive(expected_version=1, request_id='login-race-disable', active=False) if action == 'active' else \
                AccountPassword(expected_version=1, request_id='login-race-password', password=secrets.token_urlsafe(24))
            AccountAdminStore(RepairStore(path)).change(target['account_id'], action, model, admin)
        finally:
            continue_login.set()
        assert future.result(timeout=10) == 401
    with sqlite3.connect(path) as db:
        assert db.execute('SELECT count(*) FROM auth_sessions WHERE account_id=?', (target['account_id'],)).fetchone()[0] == 0
