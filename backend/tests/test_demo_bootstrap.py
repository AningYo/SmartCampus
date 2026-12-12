"""Explicit additive demo initialization: persistent accounts, publications and answers."""
import json
import secrets
import shutil
import sqlite3
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from backend.assessment import AssessmentStore, DraftSave, FinalSubmission, RequestKey, VersionRequest
from backend.assignment_admin import AssignmentStore, Mutation
from backend.demo_bootstrap import initialize_demo
from backend.learning import LearningStore, SubmissionCreate
from backend.store import RepairStore
from backend.tests.test_workspace_accounts import (NOW, PrivatePasswords, application, login,
                                                    workspace_seed, workspace_environment)


def private_copy(tmp_path, workspace_seed):
    path = tmp_path / 'private' / 'website.json'
    path.parent.mkdir()
    shutil.copy2(workspace_seed[0].parent / 'private' / 'website.json', path)
    return path


def data_snapshot(path):
    """Hash columns remain hashed; nothing in this snapshot contains plaintext passwords."""
    tables = ('auth_accounts', 'account_permissions', 'account_control', 'account_profiles',
              'academic_classes', 'academic_courses', 'academic_links', 'academic_patterns', 'academic_instances',
              'assignment_definitions', 'assignment_admin_requests', 'learning_assignments', 'learning_submissions',
              'assignment_series_submissions', 'assessments', 'assessment_attempts', 'assessment_start_requests',
              'assessment_events', 'assessment_seed_ledger', 'resources')
    with sqlite3.connect(path) as db:
        return {table: db.execute(f'SELECT * FROM {table} ORDER BY rowid').fetchall() for table in tables}


def valid_answers(attempt):
    values = {}
    for question in attempt['questions']:
        if question['type'] == 'multiple':
            values[question['id']] = [question['options'][0]['id']]
        elif question['type'] == 'single':
            values[question['id']] = question['options'][0]['id']
        else:
            values[question['id']] = '本人保存的合成作答内容'
    return values


def test_initial_seven_accounts_real_classes_fixed_publications_and_private_passwords(workspace_environment, tmp_path, workspace_seed):
    _, path, passwords, _ = workspace_environment
    credentials = private_copy(tmp_path, workspace_seed)
    result = initialize_demo(path, credentials, production=True)
    assert result['created_accounts'] == [] and result['preserved_existing_accounts'] == 7
    assert 'replay' in result['online_provider'] and 'no replay' in result['online_provider']
    with sqlite3.connect(path) as db:
        rows = db.execute('SELECT username,role,password_hash FROM auth_accounts ORDER BY username').fetchall()
        assert len(rows) == 7
        for username, _, encoded in rows:
            assert encoded.startswith('scrypt-v1$') and passwords[username] not in encoded
        class_rows = db.execute("SELECT a.username,p.class_id,c.active FROM auth_accounts a JOIN account_profiles p ON p.account_id=a.id JOIN academic_classes c ON c.id=p.class_id WHERE a.role='student' ORDER BY a.username").fetchall()
        assert class_rows == [('demo_student_1', 'DEMO-2026-CS-1', 1), ('demo_student_2', 'DEMO-2026-CS-2', 1)]
        assignment_rows = db.execute('SELECT status,definition FROM assignment_definitions').fetchall()
        assert len(assignment_rows) == 2 and all(row[0] == 'published' for row in assignment_rows)
        assert all(json.loads(row[1])['close_at'].startswith('2027-01-10T15:59:59') for row in assignment_rows)
        for course, in db.execute('SELECT id FROM academic_courses WHERE active=1'):
            linked = db.execute('SELECT 1 FROM academic_links WHERE course_id=? AND active=1', (course,)).fetchone()
            if linked:
                assert sum(json.loads(row[0])['course_id'] == course for row in db.execute("SELECT definition FROM assessments WHERE id LIKE 'QZ-COURSE-DEMO-%'")) >= 2
    assert credentials.is_relative_to(tmp_path) and not credentials.is_relative_to(Path(__file__).resolve().parents[2])
    assert all(password not in json.dumps(result) for password in passwords.values())


def test_replay_preserves_changed_password_permissions_class_resource_closed_assignment_and_saved_submitted_answers(workspace_environment, tmp_path, workspace_seed):
    client, path, passwords, _ = workspace_environment
    credentials = private_copy(tmp_path, workspace_seed)
    before_private_bytes = credentials.read_bytes()
    base = RepairStore(path)
    student = login(client, passwords, 'demo_student_1')
    quizzes = AssessmentStore(base, clock=lambda: NOW)
    available = [row for row in quizzes.list_for(student)['assessments'] if row['id'].startswith('QZ-COURSE-DEMO-') and row['course_id'] == 'CSIT881']
    assert len(available) >= 2
    draft, _ = quizzes.start(available[0]['id'], RequestKey(request_id='bootstrap-draft-start'), student)
    draft = quizzes.save(draft['id'], DraftSave(expected_version=1, answers=valid_answers(draft)), student)
    attempt, _ = quizzes.start(available[1]['id'], RequestKey(request_id='bootstrap-submit-start'), student)
    submitted, created = quizzes.submit(attempt['id'], FinalSubmission(expected_version=1,
        answers=valid_answers(attempt), request_id='bootstrap-final-submit'), student)
    assert created and submitted['submitted_at']
    assignments = AssignmentStore(base, clock=lambda: NOW)
    learning = LearningStore(base, clock=lambda: NOW)
    assignment = learning.list_assignments(student['account_id'])[0]
    receipt, created = learning.submit(assignment['id'], SubmissionCreate(request_id='bootstrap-text-submit', text='本人文本作业，保持原回执。'), student['account_id'])
    assert created
    admin = login(client, passwords)
    assignments.publication(assignment['id'], Mutation(expected_version=2, request_id='bootstrap-close-text'), admin, close=True)
    quizzes.publication(available[0]['id'], VersionRequest(expected_version=1), admin, close=True)
    accounts = client.get('/api/accounts/admin').json()['accounts']
    teacher = next(row for row in accounts if row['username'] == 'demo_teaching')
    repairer = next(row for row in accounts if row['username'] == 'demo_repairs')
    changed_secret = secrets.token_urlsafe(24)
    assert client.post(f"/api/accounts/admin/{repairer['account_id']}/password", json={
        'request_id': 'bootstrap-password-change', 'expected_version': 1, 'password': changed_secret}).status_code == 200
    assert client.post(f"/api/accounts/admin/{teacher['account_id']}/permissions", json={
        'request_id': 'bootstrap-capability-revoke', 'expected_version': 1, 'permissions': []}).status_code == 200
    with base.transaction() as db:
        # Simulates already-approved management edits; this test evaluates initializer preservation.
        db.execute("UPDATE account_profiles SET class_id='DEMO-2026-CS-2',version=version+1 WHERE account_id=?", (student['account_id'],))
        db.execute("UPDATE resources SET name='管理员修改后的名称',booking_enabled=0,version=version+1 WHERE id='demo-nanhu-1'")
    original = data_snapshot(path)
    result = initialize_demo(path, credentials, production=True)
    assert result['created_accounts'] == []
    assert data_snapshot(path) == original
    assert credentials.read_bytes() == before_private_bytes
    # A regular production restart also preserves all definitions and historical attempts.
    restarted = TestClient(application(path, production=True), base_url='https://testserver')
    assert data_snapshot(path) == original
    assert login(restarted, passwords, 'demo_teaching')['permissions'] == []
    assert restarted.get('/api/academic/admin').status_code == 403
    changed_passwords = PrivatePasswords({'demo_repairs': changed_secret})
    assert login(restarted, changed_passwords, 'demo_repairs')['permissions'] == ['repair_staff']
    assert learning.get_submission(assignment['id'], student['account_id']) == receipt
    assert quizzes.get_attempt(draft['id'], student)['answers'] == draft['answers']
    assert quizzes.get_attempt(submitted['id'], student)['submitted_at'] == submitted['submitted_at']


def test_initializer_only_adds_missing_account_and_does_not_regrant_existing(workspace_environment, tmp_path, workspace_seed):
    _, path, passwords, _ = workspace_environment
    credentials = private_copy(tmp_path, workspace_seed)
    base = RepairStore(path)
    # This reserved account has no dependent business records; simulate a missing seed account.
    with base.transaction() as db:
        identifier = db.execute("SELECT id FROM auth_accounts WHERE username='demo_materials'").fetchone()[0]
        for table, column in [('auth_sessions', 'account_id'), ('account_profiles', 'account_id'),
                              ('account_permissions', 'account_id'), ('account_control', 'account_id'),
                              ('account_bootstrap_ledger', 'account_id')]:
            db.execute(f'DELETE FROM {table} WHERE {column}=?', (identifier,))
        db.execute('DELETE FROM auth_accounts WHERE id=?', (identifier,))
        db.execute("DELETE FROM account_permissions WHERE account_id=(SELECT id FROM auth_accounts WHERE username='demo_resources')")
    with base.connection() as db:
        old = db.execute('SELECT * FROM auth_accounts ORDER BY username').fetchall()
    result = initialize_demo(path, credentials)
    assert result['created_accounts'] == ['demo_materials'] and result['preserved_existing_accounts'] == 6
    with base.connection() as db:
        assert [tuple(row) for row in db.execute("SELECT * FROM auth_accounts WHERE username!='demo_materials' ORDER BY username")] == [tuple(row) for row in old]
        assert db.execute("SELECT count(*) FROM account_permissions WHERE account_id=(SELECT id FROM auth_accounts WHERE username='demo_resources')").fetchone()[0] == 0
        assert [row[0] for row in db.execute("SELECT permission FROM account_permissions WHERE account_id=(SELECT id FROM auth_accounts WHERE username='demo_materials')")] == ['material_staff']


def test_fresh_production_start_is_schema_only_not_demo_initialization(tmp_path):
    path = tmp_path / 'empty-production.sqlite3'
    with TestClient(application(path, production=True), base_url='https://testserver') as client:
        assert client.get('/api/auth/session').status_code == 401
    with sqlite3.connect(path) as db:
        for table in ('auth_accounts', 'academic_classes', 'academic_courses', 'academic_patterns',
                      'learning_assignments', 'assignment_definitions', 'assessments', 'assessment_attempts'):
            assert db.execute(f'SELECT count(*) FROM {table}').fetchone()[0] == 0, table
        assert {row[0] for row in db.execute('SELECT id FROM resources')} == {'badminton-1', 'discussion-1'}


def test_private_credential_write_failure_rolls_back_new_accounts(tmp_path, monkeypatch):
    path = tmp_path / 'failed-initialization.sqlite3'
    credential_file = tmp_path / 'private' / 'website.json'
    def failed_replace(*_):
        raise OSError('synthetic private file write failure')
    monkeypatch.setattr('backend.demo_bootstrap.os.replace', failed_replace)
    with pytest.raises(OSError, match='synthetic private file'):
        initialize_demo(path, credential_file, production=True)
    with sqlite3.connect(path) as db:
        assert db.execute('SELECT count(*) FROM auth_accounts').fetchone()[0] == 0
        assert db.execute('SELECT count(*) FROM account_permissions').fetchone()[0] == 0
        assert db.execute('SELECT count(*) FROM account_profiles').fetchone()[0] == 0
    assert not credential_file.exists()


def test_initializer_rejects_repository_credentials_before_writes(tmp_path):
    path = tmp_path / 'never-created.sqlite3'
    inside_repository = Path(__file__).resolve().parents[2] / '.synthetic-credential-validation.json'
    with pytest.raises(ValueError, match='outside the repository'):
        initialize_demo(path, inside_repository)
    assert not path.exists() and not inside_repository.exists()


def test_reserved_username_role_conflict_preserves_original_account(workspace_environment, tmp_path, workspace_seed):
    _, path, _, _ = workspace_environment
    credential_file = private_copy(tmp_path, workspace_seed)
    with sqlite3.connect(path) as db:
        db.execute("UPDATE auth_accounts SET role='student' WHERE username='demo_materials'")
        original = db.execute('SELECT * FROM auth_accounts ORDER BY username').fetchall()
    before_file = credential_file.read_bytes()
    with pytest.raises(ValueError, match='different role'):
        initialize_demo(path, credential_file)
    with sqlite3.connect(path) as db:
        assert db.execute('SELECT * FROM auth_accounts ORDER BY username').fetchall() == original
    assert credential_file.read_bytes() == before_file
