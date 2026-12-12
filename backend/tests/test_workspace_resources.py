"""Synthetic SQLite migration, exact historical receipts and cross-domain atomic occupancy."""
import json
import sqlite3
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from threading import Barrier

import pytest
from fastapi import HTTPException

from backend.academic import AcademicStore, BEIJING
from backend.auth_config import AuthSettings
from backend.booking import BookingStore, BookingCreate
from backend.learning import LearningStore
from backend.occupancy import conflicts
from backend.resources import ResourceStore, ResourceEdit, MaintenanceEdit, MappingEdit
from backend.store import RepairStore

NOW = datetime(2026, 10, 11, 12, tzinfo=BEIJING)
START = '2026-10-12T00:00:00Z'
ADMIN = {'account_id': 'admin', 'role': 'staff'}


@pytest.fixture
def domain(tmp_path):
    store = RepairStore(tmp_path / 'workspace.sqlite3')
    with store.connection() as db:
        db.executescript('''CREATE TABLE auth_accounts(id TEXT PRIMARY KEY,username TEXT,display_name TEXT,role TEXT);
            CREATE TABLE account_permissions(account_id TEXT,permission TEXT,PRIMARY KEY(account_id,permission));
            CREATE TABLE account_profiles(account_id TEXT PRIMARY KEY,student_number TEXT,gender TEXT,class_id TEXT,version INTEGER);
            INSERT INTO auth_accounts VALUES ('admin','admin','合成管理','staff');
            INSERT INTO auth_accounts VALUES ('student','student','合成学生','student');
            INSERT INTO account_permissions VALUES ('admin','academic_admin');
            INSERT INTO account_permissions VALUES ('admin','resource_admin');''')
    LearningStore(store)
    academic = AcademicStore(store, clock=lambda: NOW)
    bookings = BookingStore(store, clock=lambda: NOW)
    resources = bookings.resource_store
    resources.initialize_demo()
    with store.transaction() as db:
        db.execute('UPDATE academic_patterns SET active=0')
        for identifier in ('A', 'B'):
            db.execute("INSERT INTO academic_classes VALUES (?, ?,NULL,'class-book',1,1)", (identifier, identifier))
            db.execute("INSERT INTO academic_links VALUES (?,'CSIT881',1,1)", (identifier,))
        academic._regenerate(db)
    return store, academic, bookings, resources


def pattern(identifier='shared', room='demo-n101', classes=None):
    return {'id': identifier, 'expected_version': 0, 'course_id': 'CSIT881', 'weekday': 1,
            'period_start': 1, 'period_end': 2, 'weeks_start': 6, 'weeks_end': 6,
            'location': '准确旧地点', 'room_id': room, 'class_ids': classes or ['A', 'B']}


def book(bookings, resource='demo-n101', key='booking-original', student='student', start=START):
    return bookings.create(BookingCreate(request_id=key, resource_id=resource, start_at=start), student)


def resource_edit(resources, identifier='demo-n101', **changes):
    current = next(r for r in resources.catalogue(include_archived=True) if r['id'] == identifier)
    current['expected_version'] = current.pop('version')
    return ResourceEdit(**{**current, 'request_id': f"resource-change-{identifier}-{current['expected_version']}", **changes})


def verify(resources, identifier='demo-n101'):
    return resources.save('resources', resource_edit(resources, identifier, verified=True), ADMIN)


def rejected(code, action):
    with pytest.raises(HTTPException) as exc:
        action()
    assert exc.value.status_code == code
    return exc.value.detail


def test_production_startup_no_seed_and_explicit_only_missing(domain):
    store, academic, bookings, resources = domain
    original = resources.catalogue(include_archived=True)
    resources.save('resources', resource_edit(resources, name='管理员改名', booking_enabled=False), ADMIN)
    expected = resources.catalogue(include_archived=True)
    for _ in range(3):
        resources.initialize_demo()
        AcademicStore(store, AuthSettings(environment='production'), clock=lambda: NOW + timedelta(days=90))
    assert resources.catalogue(include_archived=True) == expected
    assert next(r for r in original if r['id'] == 'badminton-1')['name'] == '羽毛球场'
    with store.connection() as db:
        before = [tuple(r) for r in db.execute('SELECT * FROM academic_instances ORDER BY id')]
    AcademicStore(store, AuthSettings(environment='production'), clock=lambda: NOW + timedelta(days=100))
    with store.connection() as db:
        assert [tuple(r) for r in db.execute('SELECT * FROM academic_instances ORDER BY id')] == before


def test_fresh_production_schema_has_no_synthetic_teaching_or_new_assets(tmp_path):
    store = RepairStore(tmp_path / 'production-empty.sqlite3')
    LearningStore(store)
    academic = AcademicStore(store, AuthSettings(environment='production'), clock=lambda: NOW)
    BookingStore(store, clock=lambda: NOW)
    with store.connection() as db:
        assert db.execute('SELECT COUNT(*) FROM academic_courses').fetchone()[0] == 0
        assert db.execute('SELECT COUNT(*) FROM academic_instances').fetchone()[0] == 0
        assert db.execute('SELECT COUNT(*) FROM academic_seed_ledger').fetchone()[0] == 0
        assert {r[0] for r in db.execute('SELECT id FROM resources')} == {'badminton-1', 'discussion-1'}
    academic.initialize_seed()
    with store.connection() as db:
        assert db.execute('SELECT COUNT(*) FROM academic_courses').fetchone()[0] == 20


def test_unverified_not_advertised_and_history_rename_pause_original_key(domain):
    _, _, bookings, resources = domain
    assert not any(r['available'] for r in bookings.slots('demo-n101', '2026-10-12')['slots'])
    rejected(409, lambda: book(bookings))
    verify(resources)
    receipt, created = book(bookings)
    assert created and receipt['resource_code'] == 'N101'
    edit = resource_edit(resources, name='改名教室', location='新地点', booking_enabled=False, request_id='rename-request-002')
    resources.save('resources', edit, ADMIN)
    assert book(bookings)[0] == receipt
    assert bookings.get(receipt['id'], 'student')['resource_location'] == receipt['resource_location']
    rejected(409, lambda: book(bookings, key='new-after-pause'))
    cancelled = bookings.cancel(receipt['id'], 'student')
    bookings.clock = lambda: NOW + timedelta(days=10)
    assert book(bookings)[0] == cancelled
    assert bookings.cancel(receipt['id'], 'student') == cancelled


def test_lesson_first_rejects_two_hour_slots_combined_event_deduplicated(domain):
    store, academic, bookings, resources = domain
    verify(resources)
    academic.save('patterns', pattern(), ADMIN)
    slots = bookings.slots('demo-n101', '2026-10-12')['slots']
    assert not slots[0]['available'] and not slots[1]['available'] and slots[2]['available']
    assert slots[0]['occupancy'][0]['kind'] == 'lesson'
    detail = rejected(409, lambda: book(bookings))
    assert len(detail['conflicts']) == 1
    with store.connection() as db:
        events = conflicts(db, 'demo-n101', START, '2026-10-12T02:00:00Z')
        assert len(events) == 1
        assert db.execute("SELECT COUNT(*) FROM academic_instances WHERE pattern_id='shared'").fetchone()[0] == 2


def test_booking_first_schedule_and_maintenance_rejected_full_rollback(domain):
    store, academic, bookings, resources = domain
    verify(resources)
    receipt, _ = book(bookings)
    before = academic.admin_snapshot(ADMIN)
    rejected(409, lambda: academic.save('patterns', pattern(), ADMIN))
    assert academic.admin_snapshot(ADMIN) == before
    maintenance = MaintenanceEdit(request_id='maintenance-write', expected_version=0, id='maintenance-1',
        resource_id='demo-n101', start_at=START, end_at='2026-10-12T02:00:00Z', reason='合成维护')
    rejected(409, lambda: resources.save('maintenance', maintenance, ADMIN))
    assert resources.snapshot(ADMIN)['maintenance'] == []
    bookings.cancel(receipt['id'], 'student')
    resources.save('maintenance', maintenance, ADMIN)
    rejected(409, lambda: academic.save('patterns', pattern(), ADMIN))
    assert not bookings.slots('demo-n101', '2026-10-12')['slots'][0]['available']


def test_explicit_mapping_only_future_and_started_history_preserved(domain):
    store, academic, bookings, resources = domain
    academic.save('patterns', pattern(room=None), ADMIN)
    with store.connection() as db:
        before_started = [tuple(r) for r in db.execute('SELECT * FROM academic_instances WHERE start_at<=? ORDER BY id', (NOW.isoformat(),))]
    resources.save('mappings', MappingEdit(request_id='mapping-original', expected_version=0,
                                          location='准确旧地点', resource_id='demo-n101'), ADMIN, academic)
    with store.connection() as db:
        mapped = db.execute("SELECT room_id,event_id FROM academic_instances WHERE pattern_id='shared'").fetchall()
        assert {r['room_id'] for r in mapped} == {'demo-n101'}
        assert len({r['event_id'] for r in mapped}) == 1
        assert before_started == [tuple(r) for r in db.execute('SELECT * FROM academic_instances WHERE start_at<=? ORDER BY id', (NOW.isoformat(),))]


def test_half_open_distinct_resource_and_conflicting_teaching_events(domain):
    _, academic, bookings, resources = domain
    verify(resources)
    verify(resources, 'demo-n102')
    academic.save('patterns', pattern(classes=['A']), ADMIN)
    rejected(409, lambda: academic.save('patterns', pattern(identifier='different', classes=['B']), ADMIN))
    academic.save('patterns', pattern(identifier='other-room', room='demo-n102', classes=['B']), ADMIN)
    assert book(bookings, start='2026-10-12T02:00:00Z')[1]
    rejected(409, lambda: book(bookings, start='2026-10-12T01:00:00Z', key='cross-half-hour'))


def test_concurrent_booking_and_schedule_only_one_writer_wins(domain):
    store, academic, bookings, resources = domain
    verify(resources)
    barrier = Barrier(2)
    def run(operation):
        barrier.wait(timeout=5)
        try:
            operation()
            return 200
        except HTTPException as exc:
            return exc.status_code
    with ThreadPoolExecutor(max_workers=2) as workers:
        results = list(workers.map(run, [lambda: book(bookings), lambda: academic.save('patterns', pattern(), ADMIN)]))
    assert sorted(results) == [200, 409]
    with store.connection() as db:
        assert len(conflicts(db, 'demo-n101', START, '2026-10-12T01:00:00Z')) == 1


def test_legacy_check_migration_exact_backup_cancelled_receipts_and_restart(tmp_path):
    store = RepairStore(tmp_path / 'legacy.sqlite3')
    with store.connection() as db:
        db.executescript('''CREATE TABLE bookings (
            id TEXT PRIMARY KEY,student_id TEXT NOT NULL,request_id TEXT NOT NULL,payload TEXT NOT NULL,
            resource_id TEXT NOT NULL CHECK(resource_id IN ('badminton-1','discussion-1')),start_at TEXT NOT NULL,end_at TEXT NOT NULL,
            status TEXT NOT NULL CHECK(status IN ('confirmed','cancelled')),created_at TEXT NOT NULL,cancelled_at TEXT,
            UNIQUE(student_id,request_id),CHECK((status='confirmed' AND cancelled_at IS NULL) OR (status='cancelled' AND cancelled_at IS NOT NULL)));
            CREATE UNIQUE INDEX booking_active_slot ON bookings(resource_id,start_at) WHERE status='confirmed';
            CREATE INDEX booking_student_list ON bookings(student_id,created_at);''')
        canonical = json.dumps({'resource_id': 'badminton-1', 'start_at': START}, sort_keys=True, separators=(',', ':'))
        db.execute('INSERT INTO bookings VALUES (?,?,?,?,?,?,?,?,?,?)', ('old-id', 'student', 'legacy-original', canonical,
            'badminton-1', START, '2026-10-12T01:00:00Z', 'cancelled', '2026-10-10T00:00:00Z', '2026-10-10T01:00:00Z'))
        before = [tuple(r) for r in db.execute('SELECT * FROM bookings')]
    bookings = BookingStore(store, clock=lambda: NOW)
    assert bookings.migration_backup.exists()
    with sqlite3.connect(bookings.migration_backup) as backup:
        assert backup.execute('PRAGMA integrity_check').fetchone()[0] == 'ok'
        assert backup.execute('SELECT * FROM bookings').fetchall() == before
    receipt, created = book(bookings, resource='badminton-1', key='legacy-original')
    assert not created and receipt['id'] == 'old-id' and receipt['status'] == 'cancelled'
    assert receipt['resource_code'] == 'LEGACY-B1'
    with store.connection() as db:
        assert [tuple(r) for r in db.execute('SELECT * FROM bookings')] == before
    assert BookingStore(store, clock=lambda: NOW).migration_backup is None
    bookings.resource_store.initialize_demo()
    assert book(bookings, resource='demo-nanhu-2', key='new-resource')[1]


def test_mutation_idempotency_versions_types_and_actual_permission(domain):
    store, _, _, resources = domain
    edit = resource_edit(resources, name='管理员改名')
    first = resources.save('resources', edit, ADMIN)
    assert resources.save('resources', edit, ADMIN) == first
    rejected(409, lambda: resources.save('resources', edit.model_copy(update={'name': '另一名字'}), ADMIN))
    rejected(409, lambda: resources.save('resources', edit.model_copy(update={'request_id': 'stale-write-key'}), ADMIN))
    rejected(409, lambda: resources.save('resources', resource_edit(resources, kind='discussion', request_id='kind-change-key'), ADMIN))
    with store.connection() as db:
        db.execute("INSERT INTO account_permissions VALUES ('student','resource_admin')")
    rejected(403, lambda: resources.save('resources', edit, {'account_id': 'student', 'role': 'staff'}))
    rejected(403, lambda: resources.snapshot({'account_id': 'student', 'role': 'student'}))


def test_mapping_conflict_rollback_and_back_to_back_booking(domain):
    _, academic, bookings, resources = domain
    verify(resources)
    academic.save('patterns', pattern(room=None), ADMIN)
    # Unmapped original text does not guess a room, so one real booking can exist.
    receipt, _ = book(bookings)
    before = academic.admin_snapshot(ADMIN)
    mapping = MappingEdit(request_id='explicit-map-conflict', expected_version=0,
                          location='准确旧地点', resource_id='demo-n101')
    rejected(409, lambda: resources.save('mappings', mapping, ADMIN, academic))
    assert academic.admin_snapshot(ADMIN) == before
    assert resources.snapshot(ADMIN)['mappings'] == []
    assert book(bookings, key='adjacent-booking', start='2026-10-12T01:00:00Z')[1]
    assert bookings.get(receipt['id'], 'student')['status'] == 'confirmed'


def test_maintenance_disable_releases_only_itself_and_cancellation_keeps_lesson(domain):
    _, academic, bookings, resources = domain
    verify(resources)
    academic.save('patterns', pattern(), ADMIN)
    receipt, _ = book(bookings, start='2026-10-12T02:00:00Z')
    bookings.cancel(receipt['id'], 'student')
    assert not bookings.slots('demo-n101', '2026-10-12')['slots'][0]['available']
    assert bookings.slots('demo-n101', '2026-10-12')['slots'][2]['available']
    edit = MaintenanceEdit(request_id='maintenance-original', expected_version=0, id='maintenance-1',
        resource_id='demo-n101', start_at='2026-10-12T02:00:00Z', end_at='2026-10-12T03:00:00Z', reason='合成维护')
    resources.save('maintenance', edit, ADMIN)
    assert not bookings.slots('demo-n101', '2026-10-12')['slots'][2]['available']
    resources.save('maintenance', edit.model_copy(update={'expected_version': 1, 'request_id': 'disable-maintenance', 'active': False}), ADMIN)
    assert bookings.slots('demo-n101', '2026-10-12')['slots'][2]['available']
    assert not bookings.slots('demo-n101', '2026-10-12')['slots'][0]['available']
