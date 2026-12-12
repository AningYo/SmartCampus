"""Authenticated resource endpoints use real SQL permissions, CSRF and original keys."""
import sqlite3

from backend.tests.test_booking import environment, seed, login


def body(**changes):
    return {'id': 'room-api', 'code': 'API-101', 'name': '合成接口教室', 'name_en': 'Synthetic API classroom',
            'kind': 'classroom', 'location': '合成地点', 'capacity': 20, 'active': True,
            'booking_enabled': True, 'verified': False, 'expected_version': 0, 'request_id': 'resource-api-create', **changes}


def grant(path, account_id, permission):
    with sqlite3.connect(path) as db:
        db.execute('INSERT OR IGNORE INTO account_permissions VALUES (?,?)', (account_id, permission))


def test_resource_read_write_and_no_fake_student_capability(environment):
    client, path, _, passwords, _ = environment
    assert client.get('/api/resources/admin').status_code == 401
    assert client.post('/api/resources/admin/resources', json=body()).status_code == 401
    student = login(client, passwords)
    grant(path, student['account_id'], 'resource_admin')
    assert client.get('/api/resources/admin').status_code == 403
    assert client.post('/api/resources/admin/resources', json=body()).status_code == 403
    staff = login(client, passwords, 'staff')
    assert client.get('/api/resources/admin').status_code == 403
    grant(path, staff['account_id'], 'resource_admin')
    assert client.get('/api/resources/admin').status_code == 200
    saved = client.post('/api/resources/admin/resources', json=body())
    assert saved.status_code == 200 and saved.json()['id'] == 'room-api'
    replay = client.post('/api/resources/admin/resources', json=body())
    assert replay.json() == saved.json()
    assert client.post('/api/resources/admin/resources', json=body(name='另一内容')).status_code == 409
    assert client.post('/api/resources/admin/resources', json=body(request_id='stale-original')).status_code == 409
    assert client.post('/api/resources/admin/mappings', json={
        'expected_version': 0, 'request_id': 'mapping-not-allowed', 'location': '8314', 'resource_id': 'room-api'}).status_code == 403


def test_resource_csrf_origin_mutation_validation_and_revocation(environment):
    client, path, _, passwords, _ = environment
    identity = login(client, passwords, 'staff')
    grant(path, identity['account_id'], 'resource_admin')
    csrf = client.headers.pop('X-CSRF-Token')
    assert client.post('/api/resources/admin/resources', json=body()).status_code == 403
    client.headers['X-CSRF-Token'] = csrf
    assert client.post('/api/resources/admin/resources', json=body(), headers={'Origin': 'https://other.invalid'}).status_code == 403
    assert client.post('/api/resources/admin/resources', json=body(capacity=0)).status_code == 422
    assert client.post('/api/resources/admin/resources', json=body(extra='forbidden')).status_code == 422
    saved = client.post('/api/resources/admin/resources', json=body())
    assert saved.status_code == 200
    with sqlite3.connect(path) as db:
        db.execute("DELETE FROM account_permissions WHERE account_id=? AND permission='resource_admin'", (identity['account_id'],))
    assert client.get('/api/resources/admin').status_code == 403
    assert client.post('/api/resources/admin/resources', json=body()).status_code == 403


def test_teaching_can_read_mapping_context_but_not_edit_resource(environment):
    client, path, _, passwords, _ = environment
    identity = login(client, passwords, 'staff')
    grant(path, identity['account_id'], 'academic_admin')
    snapshot = client.get('/api/resources/admin')
    assert snapshot.status_code == 200
    assert '8314' in snapshot.json()['unmapped_locations']
    assert client.post('/api/resources/admin/resources', json=body()).status_code == 403
