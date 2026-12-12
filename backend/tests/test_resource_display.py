"""Controlled resource display metadata never changes raw catalogue/history."""
from datetime import timedelta

from backend.home_catalogue import definitions
from backend.resource_display import resource_display
from backend.resources import ResourceEdit
from backend.tests.test_home_catalogue import snapshot
from backend.tests.test_workspace_resources import ADMIN, NOW, domain, book, resource_edit, verify


def test_current_59_display_fields_and_raw_rows_unchanged(domain):
    store, academic, _, resources = domain
    resources.initialize_home_catalogue(academic)
    tables = ('resources', 'resource_changes', 'resource_migrations', 'academic_instances')
    before = snapshot(store, tables)
    raw = resources.catalogue()
    display = resources.catalogue(display=True)
    assert len(display) == 59
    for source, dto in zip(raw, display):
        assert all(dto[key] == value for key, value in source.items())
        assert '（合成演示）' not in dto['display_name']
        assert '（合成演示）' not in dto['display_location']
        assert 'synthetic demo' not in dto['display_name_en']
        assert dto['display_location_en']
    assert snapshot(store, tables) == before
    with store.connection() as db:
        assert resources.get(db, 'demo-n101') == next(row for row in raw if row['id'] == 'demo-n101')
        assert resources.get(db, 'demo-n101', display=True)['display_name'] == 'N101教室'


def test_prior_official_seed_supported_without_catalogue_upgrade(domain):
    _, _, _, resources = domain
    rows = {row['id']: row for row in resources.catalogue(display=True)}
    assert rows['demo-nanhu-1']['display_name'] == '南湖1号场'
    assert rows['demo-n101']['display_name_en'] == 'Classroom N101'
    assert rows['demo-n101']['display_location'] == '演示教学楼1层'
    assert rows['discussion-1']['display_name'] == rows['discussion-1']['name'] == '讨论室'


def test_admin_custom_suffix_and_rename_back_preserved(domain):
    _, _, _, resources = domain
    resources.save('resources', resource_edit(resources, name='自填房间（合成演示）',
        name_en='My room (synthetic demo)', location='用户自填地点（合成演示）'), ADMIN)
    row = next(row for row in resources.catalogue(display=True) if row['id'] == 'demo-n101')
    assert row['display_name'] == row['name'] == '自填房间（合成演示）'
    assert row['display_name_en'] == row['name_en'] == 'My room (synthetic demo)'
    assert row['display_location'] == row['location'] == '用户自填地点（合成演示）'
    official = definitions()[0]
    resources.save('resources', resource_edit(resources, name=official['name'],
        name_en=official['name_en'], location=official['location']), ADMIN)
    row = next(row for row in resources.catalogue(display=True) if row['id'] == 'demo-n101')
    assert row['display_name'] == official['name']
    assert row['display_name_en'] == official['name_en']
    assert row['display_location'] == official['location']


def test_admin_created_same_identity_and_suffix_not_claimed_as_seed(domain):
    _, academic, _, resources = domain
    official = definitions()[2]
    resources.save('resources', ResourceEdit(**official, request_id='user-created-n103', expected_version=0), ADMIN)
    resources.initialize_home_catalogue(academic)
    row = next(row for row in resources.catalogue(display=True) if row['id'] == official['id'])
    assert row['display_name'] == official['name']
    assert row['display_name_en'] == official['name_en']
    assert row['display_location'] == official['location']


def test_original_snapshot_display_uses_then_provenance_not_current_resource(domain):
    store, _, bookings, resources = domain
    verify(resources)
    receipt, _ = book(bookings)
    before = snapshot(store, ('bookings', 'booking_resource_snapshots'))
    resources.clock = lambda: NOW + timedelta(seconds=2)
    resources.save('resources', resource_edit(resources, name='新管理员房间（合成演示）',
        name_en='New custom room (synthetic demo)', location='新自填地点（合成演示）'), ADMIN)
    with store.connection() as db:
        dto = resource_display(receipt, db, snapshot=True)
    assert dto['resource_name'] == receipt['resource_name'] == 'N101教室（合成演示）'
    assert dto['resource_display_name'] == 'N101教室'
    assert dto['resource_display_name_en'] == 'Classroom N101'
    assert dto['resource_display_location'] == '演示教学楼1层'
    assert snapshot(store, tuple(before)) == before
    current = next(row for row in resources.catalogue(display=True) if row['id'] == 'demo-n101')
    assert current['display_name'] == '新管理员房间（合成演示）'


def test_custom_snapshot_keeps_text_even_if_current_resource_restored(domain):
    store, _, bookings, resources = domain
    verify(resources)
    resources.save('resources', resource_edit(resources, name='管理员命名（合成演示）'), ADMIN)
    bookings.clock = lambda: NOW + timedelta(seconds=1)
    receipt, _ = book(bookings)
    resources.clock = lambda: NOW + timedelta(seconds=2)
    resources.save('resources', resource_edit(resources, name=definitions()[0]['name']), ADMIN)
    with store.connection() as db:
        dto = resource_display(receipt, db, snapshot=True)
    assert dto['resource_display_name'] == '管理员命名（合成演示）'


def test_fixed_timestamp_later_rename_does_not_change_original_receipt_display(domain):
    store, _, bookings, resources = domain
    verify(resources)
    receipt, _ = book(bookings)
    with store.connection() as db:
        original = resource_display(receipt, db, snapshot=True)
    resources.save('resources', resource_edit(resources, name='后来手填（合成演示）'), ADMIN)
    with store.connection() as db:
        assert resource_display(receipt, db, snapshot=True) == original


def test_missing_provenance_unknown_and_mismatched_identity_keep_raw(domain):
    store, _, _, _ = domain
    official = definitions()[0]
    assert resource_display(official)['display_name'] == official['name']
    with store.connection() as db:
        for changes in ({'id': 'unknown'}, {'code': 'OTHER'}, {'kind': 'discussion'}, {'name': '手填（合成演示）'}):
            row = {**official, **changes}
            assert resource_display(row, db)['display_name'] == row['name']
        receipt = {'resource_id': official['id'], 'resource_code': official['code'],
                   'resource_kind': official['kind'], 'resource_name': official['name']}
        assert resource_display(receipt, db, snapshot=True)['resource_display_name'] == official['name']
        assert resource_display({**receipt, 'created_at': 'not-a-date'}, db, snapshot=True)['resource_display_name'] == official['name']
