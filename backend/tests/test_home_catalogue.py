"""HI-04 isolated catalogue upgrade, historical protection and shared occupancy."""
import json
import sqlite3

import pytest
from fastapi import HTTPException

from backend.academic import AcademicStore, BEIJING
from backend.booking import BookingStore
from backend.home_catalogue import VERSION, definitions, exact_room_code
from backend.learning import LearningStore
from backend.occupancy import conflicts, instant
from backend.resources import ResourceStore, MaintenanceEdit
from backend.store import RepairStore
from backend.tests.test_workspace_resources import (
    ADMIN, NOW, START, domain, pattern, book, resource_edit, verify,
)


def snapshot(store, tables):
    with store.connection() as db:
        return {table: [tuple(row) for row in db.execute('SELECT * FROM ' + table + ' ORDER BY rowid')]
                for table in tables}


def test_explicit_upgrade_standard_59_and_idempotence(domain):
    store, academic, _, resources = domain
    assert len(resources.catalogue()) == 6
    assert resources.home_catalogue_report() is None
    report = resources.initialize_home_catalogue(academic)
    assert report['active_catalogue_count'] == report['bookable_catalogue_count'] == 59
    rows = resources.catalogue()
    assert {kind: sum(row['kind'] == kind for row in rows) for kind in ('classroom', 'badminton', 'discussion')} == {'classroom': 48, 'badminton': 8, 'discussion': 3}
    assert report['code_ids']['N101'] == 'demo-n101'
    assert report['code_ids']['N102'] == 'demo-n102'
    assert report['code_ids']['NH-01'] == 'demo-nanhu-1'
    assert report['code_ids']['NH-02'] == 'demo-nanhu-2'
    assert all('会议室' in row['name'] for row in rows if row['kind'] == 'discussion')
    assert {row['id'] for row in resources.catalogue(include_archived=True)} >= {'discussion-1', 'badminton-1'}
    with sqlite3.connect(report['backup_file']) as backup:
        assert backup.execute('PRAGMA integrity_check').fetchone()[0] == 'ok'
        assert backup.execute('SELECT COUNT(*) FROM resources').fetchone()[0] == 6
    before = snapshot(store, ('resources', 'resource_migrations', 'academic_patterns', 'academic_instances'))
    for _ in range(2):
        assert resources.initialize_home_catalogue(academic)['already_applied']
        ResourceStore(store, lambda: NOW)
    assert snapshot(store, tuple(before)) == before
    assert resources.home_catalogue_report()['version'] == VERSION


def test_administrator_metadata_pause_and_external_rows_preserved(domain):
    store, academic, _, resources = domain
    resources.save('resources', resource_edit(resources, name='管理员自定义教室', booking_enabled=False), ADMIN)
    with store.transaction() as db:
        ResourceStore._insert_missing(db, {**definitions()[3], 'id': 'user-room', 'code': 'CUSTOM-1', 'name': '自建教室'})
    expected = next(row for row in resources.catalogue() if row['id'] == 'demo-n101')
    report = resources.initialize_home_catalogue(academic)
    assert next(row for row in resources.catalogue() if row['id'] == 'demo-n101') == expected
    assert report['preserved_edits'] == [{'id': 'demo-n101', 'code': 'N101'}]
    assert report['external_active_resources'][0]['id'] == 'user-room'
    assert report['bookable_catalogue_count'] == 58
    assert len(resources.catalogue()) == 60
    resources.save('resources', resource_edit(resources, name='升级后的人工修改'), ADMIN)
    resources.initialize_home_catalogue(academic)
    assert next(row for row in resources.catalogue() if row['id'] == 'demo-n101')['name'] == '升级后的人工修改'


def test_exact_code_custom_id_reused_and_wrong_kind_rolls_back(domain):
    store, academic, _, resources = domain
    with store.transaction() as db:
        ResourceStore._insert_missing(db, {**definitions()[2], 'id': 'custom-n103'})
        ResourceStore._insert_missing(db, {**definitions()[3], 'id': 'wrong-kind', 'kind': 'discussion'})
    before = snapshot(store, ('resources', 'resource_migrations'))
    with pytest.raises(HTTPException) as rejected:
        resources.initialize_home_catalogue(academic)
    assert rejected.value.detail['code'] == 'catalogue_code_conflict'
    assert snapshot(store, tuple(before)) == before
    with store.transaction() as db:
        db.execute("UPDATE resources SET kind='classroom' WHERE id='wrong-kind'")
    report = resources.initialize_home_catalogue(academic)
    assert report['code_ids']['N103'] == 'custom-n103'
    assert report['code_ids']['N104'] == 'wrong-kind'


def test_old_receipts_payload_keys_and_unmapped_future_retained(domain):
    store, academic, bookings, resources = domain
    # Compatibility resources start unverified; administrator explicitly enables.
    verify(resources, 'badminton-1')
    first, _ = book(bookings, resource='badminton-1', key='old-future')
    cancelled, _ = book(bookings, resource='badminton-1', key='old-cancelled', start='2026-10-12T01:00:00Z')
    bookings.cancel(cancelled['id'], 'student')
    before = snapshot(store, ('bookings', 'booking_resource_snapshots'))
    report = resources.initialize_home_catalogue(academic)
    assert snapshot(store, tuple(before)) == before
    assert any(row['kind'] == 'booking' and row['id'] == first['id'] for row in report['pending'])
    assert book(bookings, resource='badminton-1', key='old-future')[0] == first
    receipt = bookings.cancel(first['id'], 'student')
    assert receipt['status'] == 'cancelled'
    assert book(bookings, resource='badminton-1', key='old-future')[0] == receipt
    with pytest.raises(HTTPException):
        book(bookings, resource='badminton-1', key='new-write-after-archive')


def test_exact_mapping_shared_event_history_and_half_open_occupancy(domain):
    store, academic, bookings, resources = domain
    academic.save('patterns', {**pattern(room=None), 'location': 'N101'}, ADMIN)
    historical = snapshot(store, ('academic_instances',))['academic_instances']
    report = resources.initialize_home_catalogue(academic)
    assert report['mapped_patterns'] == [{'id': 'shared', 'resource_id': 'demo-n101', 'source_location': 'N101'}]
    with store.connection() as db:
        events = conflicts(db, 'demo-n101', START, '2026-10-12T02:00:00Z')
        assert len(events) == 1 and events[0]['kind'] == 'lesson'
        assert db.execute("SELECT COUNT(*) FROM academic_instances WHERE pattern_id='shared' AND room_id='demo-n101'").fetchone()[0] == 2
    with pytest.raises(HTTPException):
        book(bookings)
    assert book(bookings, key='adjacent', start='2026-10-12T02:00:00Z')[1]
    started = [row for row in historical if instant(row[4]) <= NOW]
    with store.connection() as db:
        after = [tuple(row) for row in db.execute('SELECT * FROM academic_instances ORDER BY rowid')
                 if instant(row['start_at']) <= NOW]
    assert after == started


def test_mapping_conflict_does_not_move_booking_or_claim_verified(domain):
    store, academic, bookings, resources = domain
    verify(resources)
    booked, _ = book(bookings)
    academic.save('patterns', {**pattern(room=None), 'location': 'N101'}, ADMIN)
    before = snapshot(store, ('bookings', 'booking_resource_snapshots', 'academic_instances'))
    report = resources.initialize_home_catalogue(academic)
    assert any(item['reason'] == 'mapping_conflict' for item in report['pending'])
    assert snapshot(store, tuple(before)) == before
    assert not next(row for row in resources.catalogue() if row['id'] == 'demo-n101')['verified']
    assert bookings.get(booked['id'], 'student')['status'] == 'confirmed'


@pytest.mark.parametrize('code', [item['code'] for item in definitions() if item['kind'] == 'classroom'])
def test_each_new_classroom_enforces_atomic_maintenance_and_booking(domain, code):
    _, _, bookings, resources = domain
    report = resources.initialize_home_catalogue()
    room = report['code_ids'][code]
    resources.save('maintenance', MaintenanceEdit(request_id='hi-maintenance-' + code, expected_version=0,
        id='maintenance-' + code, resource_id=room, start_at=START,
        end_at='2026-10-12T01:00:00Z', reason='合成维护'), ADMIN)
    with pytest.raises(HTTPException):
        book(bookings, resource=room, key='blocked-' + code)
    assert book(bookings, resource=room, key='adjacent-' + code, start='2026-10-12T01:00:00Z')[1]


def test_synthetic_lessons_explicit_origin_actual_resource_and_dedup(tmp_path):
    store = RepairStore(tmp_path / 'fresh.sqlite3')
    LearningStore(store)
    academic = AcademicStore(store, clock=lambda: NOW)
    bookings = BookingStore(store, clock=lambda: NOW)
    bookings.resource_store.initialize_demo()
    report = bookings.resource_store.initialize_home_catalogue(academic, synthetic_lessons=True)
    assert len(report['synthetic_patterns']) == 6
    with store.connection() as db:
        for pattern_row in report['synthetic_patterns']:
            row = db.execute('SELECT * FROM academic_patterns WHERE id=?', (pattern_row['id'],)).fetchone()
            assert json.loads(row['source_json'])['synthetic_demo'] is True
            assert row['room_id'] == pattern_row['resource_id']
            lesson = db.execute('SELECT * FROM academic_instances WHERE pattern_id=? ORDER BY start_at LIMIT 1', (row['id'],)).fetchone()
            assert len(conflicts(db, lesson['room_id'], lesson['start_at'], lesson['end_at'])) == 1
            # The chosen period may not start on an hour; inspect its enclosing fixed slot.
            day = instant(lesson['start_at']).astimezone(BEIJING).date().isoformat()
            slot = next(slot for slot in bookings.slots(lesson['room_id'], day)['slots']
                        if instant(slot['start_at']) <= instant(lesson['start_at']) < instant(slot['end_at']))
            assert not slot['available']
    assert any(row['kind'] == 'lesson' and row['reason'] == 'unmapped_location' for row in report['pending'])
    assert exact_room_code('N101') == 'N101'
    assert exact_room_code('N101/N102') is None
    assert exact_room_code('N510') is None


def test_explicit_bootstrap_flag_and_repeat_preserves_accounts_and_lessons(tmp_path):
    from backend.demo_bootstrap import initialize_demo
    path = tmp_path / 'bootstrap.sqlite3'
    credentials = tmp_path / 'private' / 'test-accounts.json'
    report = initialize_demo(path, credentials, home_intelligence=True)
    assert report['catalogue_upgrade']['bookable_catalogue_count'] == 59
    assert len(report['catalogue_upgrade']['synthetic_patterns']) == 6
    store = RepairStore(path)
    tables = ('auth_accounts', 'account_permissions', 'account_profiles', 'resources',
              'academic_patterns', 'academic_instances', 'resource_migrations')
    before = snapshot(store, tables)
    private = credentials.read_bytes()
    second = initialize_demo(path, credentials, home_intelligence=True)
    assert second['created_accounts'] == []
    assert second['catalogue_upgrade']['already_applied'] is True
    assert snapshot(store, tables) == before
    assert credentials.read_bytes() == private
