"""Real authenticated API/SQLite facts; zero supplier calls and no existing data."""
from datetime import datetime
import sqlite3

from backend.tests.test_home_runtime_integration import api,login,business_counts
from backend.resources import ResourceStore
from backend.store import RepairStore
from backend.booking import BEIJING
from backend.academic import AcademicStore


def test_plan_api_fills_complete_morning_choice_without_business_writes(api):
    path,client,replay=api
    store=RepairStore(path);ResourceStore(store).initialize_home_catalogue(academic=AcademicStore(store))
    login(client)
    before=business_counts(path)
    response=client.post('/api/booking-plans',json={'constraints':{'date':'2026-10-13','resource_kind':'badminton','day_parts':['morning']},'request_version':41})
    assert response.status_code==200,response.text
    data=response.json();plan=data['planning'];choice=plan['primary']
    assert data['request_version']==41 and plan['state']=='proposed'
    assert choice['resource_id'] and choice['date']=='2026-10-13' and choice['field_sources']['start_at']=='recommendation'
    assert '合成演示' not in choice['display_name'] and 'synthetic demo' not in choice['display_name_en']
    for row in plan['time_options']+plan['alternatives']:
        start=datetime.fromisoformat(row['start_at'].replace('Z','+00:00')).astimezone(BEIJING)
        end=datetime.fromisoformat(row['end_at'].replace('Z','+00:00')).astimezone(BEIJING)
        assert 8<=start.hour<12 and end.hour<=12 and start.date().isoformat()=='2026-10-13'
    assert plan['metrics']['resources_checked']==8 and business_counts(path)==before and replay.calls==[]
    result=client.post('/api/bookings',json={'request_id':'plan-api-confirm-1','resource_id':choice['resource_id'],'start_at':choice['start_at']})
    assert result.status_code==201 and result.json()['resource_display_name']==choice['display_name']
    repeat=client.post('/api/bookings',json={'request_id':'plan-api-confirm-1','resource_id':choice['resource_id'],'start_at':choice['start_at']})
    assert repeat.status_code==200 and repeat.json()['id']==result.json()['id']
    with sqlite3.connect(path) as db:
        assert db.execute('SELECT COUNT(*) FROM bookings').fetchone()[0]==1
        assert '合成演示' in db.execute('SELECT resource_name FROM booking_resource_snapshots').fetchone()[0]


def test_plan_api_reports_confirm_race_without_replacing_hard_choice(api):
    path,client,replay=api
    store=RepairStore(path);ResourceStore(store).initialize_home_catalogue(academic=AcademicStore(store));login(client)
    goal={'date':'2026-10-13','resource_kind':'badminton','day_parts':['morning']}
    first=client.post('/api/booking-plans',json={'constraints':goal}).json()['planning']['primary']
    login(client,'hitwo')
    assert client.post('/api/bookings',json={'request_id':'race-api-confirm-2','resource_id':first['resource_id'],'start_at':first['start_at']}).status_code==201
    login(client)
    hard={**goal,'resource_id':first['resource_id'],'start_at':first['start_at']}
    before=business_counts(path)
    result=client.post('/api/booking-plans',json={'constraints':hard}).json()['planning']
    assert result['state']=='conflict' and result['primary'] is None
    assert result['constraints']['resource_id']==hard['resource_id'] and result['constraints']['start_at']==hard['start_at']
    assert result['alternatives'] and all(row['relaxed_fields'] for row in result['alternatives'])
    assert business_counts(path)==before and replay.calls==[]


def test_plan_api_requires_student_and_unknown_names_never_recommend(api):
    path,client,replay=api
    assert client.post('/api/booking-plans',json={'constraints':{}}).status_code==401
    login(client,'histaff')
    assert client.post('/api/booking-plans',json={'constraints':{}}).status_code==403
    login(client)
    result=client.post('/api/booking-plans',json={'constraints':{'date':'2026-10-13','resource_kind':'badminton','resource_id':'not-an-actual-resource'}})
    assert result.status_code==200 and result.json()['planning']['state']=='needs_clarification'
    assert result.json()['planning']['primary'] is None and replay.calls==[]
