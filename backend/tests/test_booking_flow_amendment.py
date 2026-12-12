"""Approved type/entity distinction and verified-resource gates, no supplier."""
import json
import pytest
from fastapi import HTTPException
from backend.booking import BookingStore, BookingCreate
from backend.resources import ResourceStore
from backend.store import RepairStore
from backend.tests.test_workspace_home_rules import domain, run, NOW


def test_single_unverified_discussion_does_not_become_a_bookable_recommendation(domain):
    store, _, _ = domain
    with store.connection() as db:
        before = db.execute('SELECT COUNT(*) FROM bookings').fetchone()[0]
    plan = run(domain, '预约讨论室')['plans'][0]
    assert plan['fields']['resource_kind'] == 'discussion'
    assert 'resource_id' not in plan['fields']
    assert plan['planning']['state'] == 'no_availability'
    assert plan['planning']['primary'] is None and not plan['recommendations']
    assert [r['id'] for r in plan['resource_candidates']] == ['discussion-1']
    assert 'date' in plan['missing_fields'] and 'resource_id' in plan['uncertain_fields']
    with store.connection() as db:
        assert db.execute('SELECT COUNT(*) FROM bookings').fetchone()[0] == before


def test_type_correction_cannot_reuse_old_badminton_resource(domain):
    context = {'intent':'booking','fields':{'resource_id':'demo-nanhu-2','resource_kind':'badminton',
        'date':'2026-10-14','start_at':'2026-10-14T10:00:00Z'}}
    plan = run(domain, '改成讨论室', context)['plans'][0]
    assert plan['fields']['resource_kind'] == 'discussion'
    assert not plan['fields'].get('resource_id') and not plan['fields'].get('start_at')
    assert plan['query_result'] is None
    assert all(row['kind'] == 'discussion' for row in plan['resource_candidates'])


def test_type_entity_conflict_is_not_a_mixed_type_selection(domain):
    plan = run(domain, '明天18点预约南湖2号场教室')['plans'][0]
    assert plan['status'] == 'needs_review'
    assert 'resource_kind' in plan['uncertain_fields']
    assert not plan['resource_candidates'] and plan['resource_conflict']
    assert plan['query_result'] is None and not plan['fields'].get('start_at')


def test_incomplete_classroom_code_is_a_choice_not_a_guessed_first_room(domain):
    plan = run(domain, '明天10点预约N10')['plans'][0]
    assert plan['fields']['resource_kind'] == 'classroom'
    assert not plan['fields'].get('resource_id') and plan['query_result'] is None
    assert {row['code'] for row in plan['resource_candidates']} == {'N101','N102'}


def test_resource_correction_preserves_explicit_clock_but_rechecks_actual_resource(domain):
    context = {'intent':'booking','fields':{'resource_id':'demo-nanhu-2','resource_kind':'badminton',
        'date':'2026-10-14','start_at':'2026-10-14T10:00:00Z'}}
    plan = run(domain, '改成南湖1号场', context)['plans'][0]
    assert plan['fields']['resource_id'] == 'demo-nanhu-1'
    assert plan['fields']['start_at'] == '2026-10-14T10:00:00Z'
    assert plan['query_result']['resource_id'] == 'demo-nanhu-1'
    assert plan['status'] == 'ready'


def test_unverified_legacy_rejects_new_write_but_keeps_original_key_and_cancel(tmp_path):
    store = RepairStore(tmp_path / 'legacy.sqlite3')
    bookings = BookingStore(store, clock=lambda: NOW)
    body = BookingCreate(request_id='legacy-original-write',resource_id='discussion-1',start_at='2026-10-14T02:00:00Z')
    assert not any(s['available'] for s in bookings.slots('discussion-1','2026-10-14')['slots'])
    with pytest.raises(HTTPException) as exc:
        bookings.create(body, 'student')
    assert exc.value.status_code == 409 and exc.value.detail['code'] == 'resource_unverified'
    with store.transaction() as db:
        db.execute("UPDATE resources SET verified=1,location='合成已核对地点',version=version+1 WHERE id='discussion-1'")
    record, created = bookings.create(body, 'student')
    assert created
    with store.transaction() as db:
        db.execute("UPDATE resources SET verified=0,version=version+1 WHERE id='discussion-1'")
    assert bookings.create(body, 'student') == (record, False)
    assert bookings.cancel(record['id'], 'student')['status'] == 'cancelled'
    with pytest.raises(HTTPException):
        bookings.create(body.model_copy(update={'request_id':'legacy-new-after-unverify'}), 'student')


def test_early_untouched_metadata_only_is_corrected_once(tmp_path):
    store = RepairStore(tmp_path / 'defaults.sqlite3')
    resources = ResourceStore(store)
    with store.transaction() as db:
        db.execute("DELETE FROM resource_migrations WHERE id='legacy-verification-v1'")
        db.execute("UPDATE resources SET verified=1 WHERE id='badminton-1'")
        db.execute("UPDATE resources SET verified=1,name='管理员已改名',version=2 WHERE id='discussion-1'")
    ResourceStore(store)
    with store.connection() as db:
        first = dict(db.execute("SELECT * FROM resources WHERE id='badminton-1'").fetchone())
        second = dict(db.execute("SELECT * FROM resources WHERE id='discussion-1'").fetchone())
        assert first['verified'] == 0 and first['version'] == 2
        assert second['verified'] == 1 and second['name'] == '管理员已改名'
        assert json.loads(db.execute("SELECT details FROM resource_migrations WHERE id='legacy-verification-v1'").fetchone()[0]) == ['badminton-1']
    ResourceStore(store)
    with store.connection() as db:
        assert dict(db.execute("SELECT * FROM resources WHERE id='badminton-1'").fetchone()) == first
