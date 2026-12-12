"""Bound expensive work-account hashes with real HTTPS authorization/replay checks.

Synthetic temporary databases only; no network provider or deliberate load test.
"""
import json
import secrets
import shutil
import sqlite3

import pytest
from fastapi.testclient import TestClient

from backend import account_admin, app as app_module
from backend.account_admin import AccountAdminStore
from backend.demo_bootstrap import initialize_demo
from backend.tests.test_workspace_accounts import PrivatePasswords, application, login


@pytest.fixture(scope='module')
def crypto_seed(tmp_path_factory):
    root = tmp_path_factory.mktemp('account-crypto-seed')
    path, credentials = root / 'seed.sqlite3', root / 'private' / 'website.json'
    initialize_demo(path, credentials, production=True)
    values = json.loads(credentials.read_text(encoding='utf-8'))['accounts']
    return path, PrivatePasswords({name: item['password'] for name, item in values.items()})


@pytest.fixture
def crypto_environment(tmp_path, crypto_seed, monkeypatch):
    path = tmp_path / 'accounts.sqlite3'
    shutil.copy2(crypto_seed[0], path)
    captured = {}
    def capture(store, **kwargs):
        accounts = AccountAdminStore(store, **kwargs)
        captured['accounts'] = accounts
        captured['pool'] = kwargs['password_slots']
        return accounts
    monkeypatch.setattr(app_module, 'AccountAdminStore', capture)
    with TestClient(application(path, production=True), base_url='https://testserver') as client:
        yield client, captured['accounts'], captured['pool'], path, crypto_seed[1]


def create_body():
    return {'username': 'guardworker', 'display_name': '合成密码保护工作人员',
            'password': secrets.token_urlsafe(24), 'permissions': [], 'request_id': 'crypto-guard-create'}


def stored_target(client):
    return next(row for row in client.get('/api/accounts/admin').json()['accounts']
                if row['username'] == 'demo_repairs')


@pytest.mark.parametrize('username', ['demo_student_1', 'demo_teaching'])
def test_https_unauthorized_create_and_reset_never_hash_or_acquire(crypto_environment, monkeypatch, username):
    client, _, pool, path, passwords = crypto_environment
    login(client, passwords, username)
    calls, acquisitions = [], []
    original_acquire = pool.acquire
    monkeypatch.setattr(account_admin, 'password_hash', lambda value: calls.append(True))
    def acquire(*args, **kwargs):
        acquisitions.append(True)
        return original_acquire(*args, **kwargs)
    monkeypatch.setattr(pool, 'acquire', acquire)
    assert client.post('/api/accounts/admin/create', json=create_body()).status_code == 403
    assert client.post('/api/accounts/admin/any-target/password', json={
        'request_id': 'crypto-forbidden-reset', 'expected_version': 1,
        'password': secrets.token_urlsafe(24)}).status_code == 403
    assert calls == acquisitions == []
    with sqlite3.connect(path) as db:
        assert db.execute('SELECT count(*) FROM account_admin_requests').fetchone()[0] == 0


def test_https_pool_busy_returns_429_and_is_shared_with_login_and_registration(crypto_environment, monkeypatch):
    client, _, pool, _, passwords = crypto_environment
    login(client, passwords)
    target = stored_target(client)
    calls = []
    original_hash = account_admin.password_hash
    def observed_hash(value):
        calls.append(True)
        return original_hash(value)
    monkeypatch.setattr(account_admin, 'password_hash', observed_hash)
    assert pool.acquire(blocking=False) and pool.acquire(blocking=False)
    try:
        body = create_body()
        for endpoint, payload in [('/api/accounts/admin/create', body),
            (f"/api/accounts/admin/{target['account_id']}/password", {
                'request_id': 'crypto-busy-reset', 'expected_version': 1,
                'password': secrets.token_urlsafe(24)})]:
            result = client.post(endpoint, json=payload)
            assert result.status_code == 429
            assert result.json()['code'] == 'request.rate_limited'
            assert result.json()['detail'] == '账户密码服务繁忙，请稍后用原信息重试'
        assert client.post('/api/auth/login', json={
            'username': 'demo_student_1', 'password': passwords['demo_student_1']},
            headers={'X-SmartCampus-Client': 'web'}).status_code == 429
        password = secrets.token_urlsafe(24)
        assert client.post('/api/auth/register', json={'username': 'cryptostudent',
            'password': password, 'password_confirm': password, 'name': '合成学生', 'gender': 'male',
            'class_id': 'DEMO-2026-CS-1', 'request_id': 'crypto-registration-original'},
            headers={'X-SmartCampus-Client': 'web'}).status_code == 429
        assert calls == []
    finally:
        pool.release()
        pool.release()
    assert client.post('/api/accounts/admin/create', json=body).status_code == 201
    assert calls == [True]
    assert pool.acquire(blocking=False) and pool.acquire(blocking=False)
    assert not pool.acquire(blocking=False)
    pool.release()
    pool.release()


def test_https_original_key_replays_and_cheap_negative_checks_do_not_rehash(crypto_environment, monkeypatch):
    client, _, _, path, passwords = crypto_environment
    login(client, passwords)
    original_hash, calls = account_admin.password_hash, []
    def observed_hash(value):
        calls.append(True)
        return original_hash(value)
    monkeypatch.setattr(account_admin, 'password_hash', observed_hash)
    body = create_body()
    created = client.post('/api/accounts/admin/create', json=body)
    assert created.status_code == 201
    assert client.post('/api/accounts/admin/create', json=body).json() == created.json()
    assert client.post('/api/accounts/admin/create', json={**body, 'display_name': 'changed'}).status_code == 409
    assert client.post('/api/accounts/admin/create', json={**body, 'request_id': 'crypto-another-key'}).status_code == 409
    target = created.json()['account_id']
    reset = {'request_id': 'crypto-reset-original', 'expected_version': 1,
             'password': secrets.token_urlsafe(24)}
    endpoint = f'/api/accounts/admin/{target}/password'
    changed = client.post(endpoint, json=reset)
    assert changed.status_code == 200 and changed.json()['version'] == 2
    assert client.post(endpoint, json=reset).json() == changed.json()
    assert client.post(endpoint, json={**reset, 'password': secrets.token_urlsafe(24)}).status_code == 409
    assert client.post(endpoint, json={**reset, 'request_id': 'crypto-stale-version'}).status_code == 409
    assert client.post('/api/accounts/admin/missing/password', json={**reset,
        'request_id': 'crypto-missing-target'}).status_code == 404
    with sqlite3.connect(path) as db:
        student = db.execute("SELECT id FROM auth_accounts WHERE username='demo_student_1'").fetchone()[0]
        assert db.execute('SELECT count(*) FROM account_admin_requests').fetchone()[0] == 2
        assert db.execute('SELECT count(*) FROM account_admin_events').fetchone()[0] == 2
    assert client.post(f'/api/accounts/admin/{student}/password', json={**reset,
        'request_id': 'crypto-student-target'}).status_code == 403
    assert calls == [True, True]


@pytest.mark.parametrize('action', ['create', 'password'])
def test_permission_revoked_during_hash_rejected_by_write_recheck(crypto_environment, monkeypatch, action):
    client, _, pool, path, passwords = crypto_environment
    admin = login(client, passwords)
    target = stored_target(client)
    original_hash = account_admin.password_hash
    with sqlite3.connect(path) as db:
        old_hash = db.execute('SELECT password_hash FROM auth_accounts WHERE id=?', (target['account_id'],)).fetchone()[0]
    def revoke_then_hash(value):
        with sqlite3.connect(path) as db:
            db.execute("DELETE FROM account_permissions WHERE account_id=? AND permission='account_admin'", (admin['account_id'],))
        return original_hash(value)
    monkeypatch.setattr(account_admin, 'password_hash', revoke_then_hash)
    endpoint = '/api/accounts/admin/create' if action == 'create' else f"/api/accounts/admin/{target['account_id']}/password"
    payload = create_body() if action == 'create' else {'request_id': 'crypto-revoked-reset',
        'expected_version': 1, 'password': secrets.token_urlsafe(24)}
    assert client.post(endpoint, json=payload).status_code == 403
    with sqlite3.connect(path) as db:
        assert db.execute('SELECT count(*) FROM account_admin_requests').fetchone()[0] == 0
        assert db.execute('SELECT count(*) FROM account_admin_events').fetchone()[0] == 0
        assert db.execute("SELECT count(*) FROM auth_accounts WHERE username='guardworker'").fetchone()[0] == 0
        assert db.execute('SELECT password_hash FROM auth_accounts WHERE id=?', (target['account_id'],)).fetchone()[0] == old_hash
    assert pool.acquire(blocking=False) and pool.acquire(blocking=False)
    pool.release()
    pool.release()


def test_hash_exception_releases_pool_without_recording_write(crypto_environment, monkeypatch):
    client, _, pool, path, passwords = crypto_environment
    login(client, passwords)
    def fail_hash(value):
        raise RuntimeError('synthetic crypto failure')
    monkeypatch.setattr(account_admin, 'password_hash', fail_hash)
    with pytest.raises(RuntimeError, match='synthetic crypto failure'):
        client.post('/api/accounts/admin/create', json=create_body())
    assert pool.acquire(blocking=False) and pool.acquire(blocking=False)
    pool.release()
    pool.release()
    with sqlite3.connect(path) as db:
        assert db.execute('SELECT count(*) FROM account_admin_requests').fetchone()[0] == 0


def test_target_version_changed_during_hash_cannot_overwrite_newer_account(crypto_environment, monkeypatch):
    client, _, _, path, passwords = crypto_environment
    login(client, passwords)
    target = stored_target(client)
    original_hash = account_admin.password_hash
    with sqlite3.connect(path) as db:
        old_hash = db.execute('SELECT password_hash FROM auth_accounts WHERE id=?', (target['account_id'],)).fetchone()[0]
    def advance_version_then_hash(value):
        with sqlite3.connect(path) as db:
            db.execute('UPDATE account_control SET version=version+1 WHERE account_id=?', (target['account_id'],))
        return original_hash(value)
    monkeypatch.setattr(account_admin, 'password_hash', advance_version_then_hash)
    result = client.post(f"/api/accounts/admin/{target['account_id']}/password", json={
        'request_id': 'crypto-race-version', 'expected_version': 1,
        'password': secrets.token_urlsafe(24)})
    assert result.status_code == 409 and result.json()['code'] == 'accounts.version_conflict'
    with sqlite3.connect(path) as db:
        assert db.execute('SELECT password_hash FROM auth_accounts WHERE id=?', (target['account_id'],)).fetchone()[0] == old_hash
        assert db.execute('SELECT count(*) FROM account_admin_requests').fetchone()[0] == 0
