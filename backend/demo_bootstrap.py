"""Explicit demo initialization. Normal production startup never calls this CLI."""
import argparse
import json
import os
from pathlib import Path
import secrets
import time
from uuid import uuid4

from .auth import AuthStore, password_hash
from .auth_config import AuthSettings
from .account_admin import CAPABILITIES, initialize_account_control
from .academic import AcademicStore
from .learning import LearningStore
from .profile import ProfileStore
from .booking import BookingStore
from .assessment import AssessmentStore
from .assignment_admin import AssignmentStore, AssignmentCreate, Mutation, DEMO_DEFINITIONS
from .store import RepairStore

DEMO_ACCOUNTS = (
    ('demo_admin', '演示总管理员', 'staff', CAPABILITIES, None),
    ('demo_teaching', '演示教学管理员', 'staff', ('academic_admin',), None),
    ('demo_resources', '演示资源管理员', 'staff', ('resource_admin',), None),
    ('demo_repairs', '演示维修工作人员', 'staff', ('repair_staff',), None),
    ('demo_materials', '演示材料工作人员', 'staff', ('material_staff',), None),
    ('demo_student_1', '演示学生一', 'student', (), 'DEMO-2026-CS-1'),
    ('demo_student_2', '演示学生二', 'student', (), 'DEMO-2026-CS-2'),
)


def initialize_demo(db_path, credentials_path, *, production=False, home_intelligence=False):
    path = Path(credentials_path).resolve()
    repository = Path(__file__).resolve().parents[1]
    if path.is_relative_to(repository) or path.suffix.lower() != '.json':
        raise ValueError('Credentials must be a private JSON file outside the repository')
    settings = AuthSettings(environment='production' if production else 'local')
    store = RepairStore(Path(db_path))
    auth = AuthStore(store, settings)
    learning = LearningStore(store)
    academic = AcademicStore(store, settings)
    profiles = ProfileStore(store)
    bookings = BookingStore(store)
    assignments = AssignmentStore(store)
    assessments = AssessmentStore(store, settings=settings)
    academic.initialize_seed()
    bookings.resource_store.initialize_demo()
    catalogue = bookings.resource_store.initialize_home_catalogue(academic, synthetic_lessons=True) if home_intelligence else None
    private = json.loads(path.read_text(encoding='utf-8')) if path.exists() else {'schema': 'smartcampus-demo-credentials-v1', 'accounts': {}}
    prepared = []
    for username, label, role, capabilities, class_id in DEMO_ACCOUNTS:
        with store.connection() as db:
            existing = db.execute('SELECT role FROM auth_accounts WHERE username=?', (username,)).fetchone()
        if existing:
            if existing['role'] != role:
                raise ValueError('Existing reserved demo username has a different role; no override performed')
            continue
        password = secrets.token_urlsafe(24)
        prepared.append((username, label, role, capabilities, class_id, password, password_hash(password)))
    created = []
    with store.transaction() as db:
        for username, label, role, capabilities, class_id, password, encoded in prepared:
            if db.execute('SELECT 1 FROM auth_accounts WHERE username=?', (username,)).fetchone():
                continue
            if class_id and not db.execute('SELECT 1 FROM academic_classes WHERE id=? AND active=1', (class_id,)).fetchone():
                raise ValueError('The demo student must use a real active class')
            identifier = 'account-' + uuid4().hex
            db.execute('INSERT INTO auth_accounts VALUES (?,?,?,?,?,?,?)', (identifier, username, label, role, encoded, identifier, int(time.time())))
            db.execute('INSERT INTO account_control(account_id) VALUES (?)', (identifier,))
            ProfileStore._insert_profile(db, identifier, role, 'female' if username == 'demo_student_2' else 'male', class_id)
            for capability in capabilities:
                db.execute('INSERT INTO account_permissions VALUES (?,?)', (identifier, capability))
            db.execute('INSERT OR IGNORE INTO account_bootstrap_ledger VALUES (?,?,?)', ('website-demo-v1', username, identifier))
            private['accounts'][username] = {'username': username, 'password': password, 'role': role, 'permissions': list(capabilities), 'class_id': class_id}
            created.append(username)
        # A failed private-file write rolls back account creation; no lost password.
        # Credentials are never returned, printed, put in arguments or inside Git.
        if created:
            path.parent.mkdir(parents=True, exist_ok=True)
            temporary = path.with_name(path.name + '.' + secrets.token_hex(4) + '.tmp')
            fd = os.open(temporary, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
            with os.fdopen(fd, 'w', encoding='utf-8') as output:
                json.dump(private, output, ensure_ascii=False, indent=2)
            os.replace(temporary, path)
            if os.name != 'nt':
                os.chmod(path, 0o600)
    initialize_account_control(store)
    assessments.initialize_demo(settings, explicit_bootstrap=True)
    with store.connection() as db:
        owner = db.execute("SELECT a.id,a.role FROM auth_accounts a JOIN account_permissions p ON p.account_id=a.id LEFT JOIN account_control c ON c.account_id=a.id WHERE p.permission='academic_admin' AND COALESCE(c.active,1)=1 ORDER BY a.username LIMIT 1").fetchone()
    if owner:
        identity = {'account_id': owner['id'], 'role': owner['role']}
        for definition in DEMO_DEFINITIONS:
            key,course,class_id = definition['request_id'],definition['course_id'],definition['class_ids'][0]
            with store.connection() as db:
                exists = db.execute("SELECT assignment_id,account_id FROM assignment_admin_requests WHERE request_id=? AND operation='create'", (key,)).fetchone()
                linked = db.execute('SELECT 1 FROM academic_links WHERE course_id=? AND class_id=? AND active=1', (course, class_id)).fetchone()
            if exists:
                # Metadata upgrade for a prior explicit CLI seed only. Matching
                # titles/request IDs from ordinary administrator writes are not
                # enough, and edited definitions remain raw in the renderer.
                with store.transaction() as db:
                    known = db.execute("SELECT 1 FROM account_bootstrap_ledger WHERE scope='website-demo-v1' AND account_id=?", (exists['account_id'],)).fetchone()
                    if known:
                        db.execute('INSERT OR IGNORE INTO assignment_demo_display VALUES (?,?)', (exists['assignment_id'],definition['display_id']))
                continue
            if not linked:
                continue
            row, _ = assignments.create(AssignmentCreate(**{k:v for k,v in definition.items() if k!='display_id'}), identity)
            with store.transaction() as db:
                db.execute('INSERT OR IGNORE INTO assignment_demo_display VALUES (?,?)', (row['id'],definition['display_id']))
            assignments.publication(row['id'], Mutation(expected_version=row['edit_version'], request_id=key + '-publish'), identity)
    result = {'created_accounts': created, 'preserved_existing_accounts': 7 - len(created), 'credentials_file': str(path), 'online_provider': 'not configured; no replay provider injected'}
    if catalogue is not None: result['catalogue_upgrade'] = catalogue
    return result


def main():
    parser = argparse.ArgumentParser(description='Explicit, additive synthetic demo initialization')
    parser.add_argument('--db', type=Path, required=True)
    parser.add_argument('--credentials-out', type=Path, required=True)
    parser.add_argument('--initialize-demo', action='store_true', required=True)
    parser.add_argument('--production', action='store_true')
    parser.add_argument('--home-intelligence', action='store_true', help='Explicit versioned 59-resource synthetic catalogue upgrade')
    args = parser.parse_args()
    print(json.dumps(initialize_demo(args.db, args.credentials_out, production=args.production, home_intelligence=args.home_intelligence), ensure_ascii=False))


if __name__ == '__main__':
    main()
