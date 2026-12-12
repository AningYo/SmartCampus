"""WS-05/08 limited server grammar with real SQL, explicitly NOT online eval."""
import asyncio
from datetime import datetime, timedelta

import pytest

from backend.academic import AcademicStore
from backend.administration import AdministrationStore
from backend.administration_ai import ReadAI
from backend.booking import BEIJING, BookingCreate, BookingStore, utc_text
from backend.home_intent import HomeRequest, build_home_plan
from backend.learning import LearningStore
from backend.repair_ai import RepairParser, UnavailableProvider
from backend.store import RepairStore
from backend.unify import UnifiedQueries, resource_choices, temporal_text

NOW = datetime(2026,10,13,7,tzinfo=BEIJING)
ACTOR = {'id':'one','account_id':'one','role':'student'}


@pytest.fixture
def domain(tmp_path, monkeypatch):
    base = RepairStore(tmp_path / 'rules.sqlite3')
    with base.connection() as db:
        db.executescript("""
            CREATE TABLE auth_accounts(id TEXT PRIMARY KEY,username TEXT,display_name TEXT,role TEXT);
            INSERT INTO auth_accounts VALUES ('one','one','合成学生一','student');
            INSERT INTO auth_accounts VALUES ('two','two','合成学生二','student');
        """)
    learning = LearningStore(base,clock=lambda:NOW)
    AcademicStore(base,clock=lambda:NOW)
    with base.connection() as db:
        db.executescript("""
            CREATE TABLE account_profiles(account_id TEXT PRIMARY KEY,class_id TEXT,student_number TEXT);
            INSERT INTO account_profiles VALUES ('one','DEMO-2026-CS-1','DEMO-1');
            INSERT INTO account_profiles VALUES ('two','DEMO-2026-CS-2','DEMO-2');
        """)
    bookings = BookingStore(base,clock=lambda:NOW)
    bookings.resource_store.initialize_demo()
    queries = UnifiedQueries(base,bookings,learning,AdministrationStore(base))
    guard = RepairParser(UnavailableProvider())
    ai = ReadAI(guard)
    async def forbidden(*args):
        pytest.fail('Limited server grammar must never invoke a provider')
    monkeypatch.setattr(ai,'complete',forbidden)
    return base,queries,ai


def run(domain,text,context=None):
    _,queries,ai = domain
    result = asyncio.run(build_home_plan(HomeRequest(text=text,request_version=4,context=context),ai,ACTOR,queries,NOW))
    assert result['origin'] == 'server_rules' and result['model'] is None and result['usage'] is None
    assert ai.guard.attempts == {} and ai.guard.active == set()
    return result


@pytest.mark.parametrize('old_intent,text,new_intent,scope',[
    ('repair','换成查看今天课表','learning','today'),
    ('booking','改成查看今天课表','learning','today'),
    ('booking','换成申请在读证明','material','detail'),
    ('material','改为报修寝室空调','repair','detail'),
    ('repair','Change to book NH-02 tomorrow at 3pm','booking','detail'),
    ('booking','换成查看办理进度','progress','detail'),
])
def test_explicit_other_business_is_new_matter_not_old_card_correction(domain,old_intent,text,new_intent,scope):
    base,_,_=domain
    with base.connection() as db:
        before={table:db.execute(f'SELECT COUNT(*) FROM {table}').fetchone()[0]
                for table in ('repairs','bookings','administration_applications','learning_submissions')}
    context={'intent':old_intent,'fields':{'phone':'13800138000','location':'旧草稿地点',
        'purpose':'旧草稿用途','resource_id':'demo-nanhu-1','answer':'旧草稿答案'}}
    result=run(domain,text,context)
    assert result['intents']==[new_intent]
    plan=result['plans'][0]
    assert plan['action']!='correct'
    assert (plan['scope']['kind'] if isinstance(plan['scope'],dict) else plan['scope'])==scope
    assert not any(value in ('旧草稿地点','旧草稿用途','旧草稿答案','13800138000') for value in plan['fields'].values())
    with base.connection() as db:
        assert before=={table:db.execute(f'SELECT COUNT(*) FROM {table}').fetchone()[0] for table in before}


def test_correction_prefix_does_not_collapse_multiple_new_businesses(domain):
    result=run(domain,'换成查看今天课表并申请在读证明',{'intent':'repair','fields':{'description':'旧故障'}})
    assert result['status']=='needs_review'
    assert set(result['intents'])=={'learning','material'}
    assert all(plan['action']!='correct' for plan in result['plans'])


def test_material_language_only_stays_in_current_draft(domain):
    plan=run(domain,'要英文版',{'intent':'material','fields':{'service':'enrollment','purpose':'旧用途','language':'中文'}})['plans'][0]
    assert plan['intent']=='material' and plan['action']=='correct'
    assert plan['fields']['language']=='英文'
    assert not plan['fields'].get('purpose')


@pytest.mark.parametrize('text',[
    '明天下午一点预约南湖2号场',
    'Reserve NH-02 tomorrow at 1pm',
    'Book Nanhu court 2 tomorrow at 1pm',
    'Book demo-nanhu-2 tomorrow at 13:00',
])
def test_exact_live_resource_label_code_id_no_provider(domain,text):
    # The fixture's owner has a class 14:55–15:40; use an actual free
    # hour for this test of equivalent, exact resource identifiers.
    plan = run(domain,text)['plans'][0]
    assert plan['status'] == 'ready'
    assert plan['fields']['resource_id'] == 'demo-nanhu-2'
    assert plan['fields']['date'] == '2026-10-14'
    assert plan['fields']['start_at'] == '2026-10-14T05:00:00Z'
    assert not plan['resource_candidates']
    assert all(slot['source']=='recommendation' for slot in plan['candidates'])


@pytest.mark.parametrize('text,count,kind',[
    ('三天后下午三点打羽毛球',3,'badminton'),
    ('Reserve a badminton court in three days at 3pm',3,'badminton'),
    ('明天下午三点预约教室',2,'classroom'),
    ('Book a classroom tomorrow at 3pm',2,'classroom'),
])
def test_generic_resource_plans_live_suggestion_or_reports_no_verified_solution(domain,text,count,kind):
    plan = run(domain,text)['plans'][0]
    assert plan['status']=='needs_review'
    if kind=='badminton':
        assert plan['planning']['state']=='proposed'
        verified=[row for row in domain[1].bookings.resources() if row['kind']==kind and row['verified'] and row['booking_enabled']]
        assert {row['resource_id'] for row in plan['planning']['resource_options']}=={row['id'] for row in verified}
        assert plan['field_sources']['resource_id']=='recommendation'
        assert plan['fields']['start_at']==plan['fields']['requested_start_at']
    else:
        assert plan['planning']['state']=='no_availability' and not plan['fields'].get('resource_id')
        assert len(plan['resource_candidates'])==count


def test_three_days_date_and_exact_hour_preserved_until_resource_selected(domain):
    plan = run(domain,'Reserve a badminton court in three days at 3pm')['plans'][0]
    assert plan['fields']['date']=='2026-10-16'
    assert plan['fields']['requested_start_at']=='2026-10-16T07:00:00Z'
    assert not plan['uncertain_fields'] and plan['field_sources']['resource_id']=='recommendation'
    # The goal amendment permits a labeled live proposal, preserving the clock.
    assert plan['planning']['primary']['start_at']==plan['fields']['requested_start_at']
    assert plan['field_sources']['start_at']=='text'


@pytest.mark.parametrize('text',[
    'Book N999 tomorrow at 3pm', '明天下午三点预约南湖9号场',
    'Reserve N101 and N102 tomorrow at 3pm', '明天下午三点预约南湖1号场和南湖2号场',
])
def test_unknown_or_multiple_concrete_resources_never_invent_id(domain,text):
    plan=run(domain,text)['plans'][0]
    assert plan['status']=='needs_review' and not plan['fields'].get('resource_id')


@pytest.mark.parametrize('text',[
    'Reserve NH-02 tomorrow at 3:30pm',
    'Reserve NH-02 in eight days at 3pm',
    'Reserve NH-02 tomorrow at 3pm for two hours',
    '明天下午三点到五点预约南湖2号场',
    'Reserve NH-02 today or tomorrow at 3pm',
])
def test_invalid_slot_window_duration_or_ambiguity_not_changed(domain,text):
    plan=run(domain,text)['plans'][0]
    assert plan['status']=='needs_review' and not plan['fields'].get('start_at')


def test_unverified_classroom_cannot_claim_available(domain):
    plan=run(domain,'Book N101 tomorrow at 3pm')['plans'][0]
    assert plan['fields']['resource_id']=='demo-n101'
    assert plan['status']=='needs_review' and not plan['fields'].get('start_at')
    assert not plan['candidates']
    assert all(not slot['available'] for slot in plan['query_result']['slots'])
    assert any('尚未核对' in message for message in plan['messages'])


def test_meeting_alias_is_existing_legacy_discussion_with_review_message(domain):
    plan=run(domain,'Book a meeting room tomorrow at 3pm')['plans'][0]
    assert plan['fields']['resource_kind']=='discussion' and not plan['fields'].get('resource_id')
    assert [row['id'] for row in plan['resource_candidates']]==['discussion-1']
    assert any('核对' in message and '旧讨论室' in message for message in plan['messages'])


def test_partial_correction_uses_any_actual_resource_not_two_ids(domain):
    context={'intent':'booking','fields':{'resource_id':'demo-nanhu-2','date':'2026-10-14','start_at':'2026-10-14T07:00:00Z'}}
    plan=run(domain,'Change to 4pm',context)['plans'][0]
    assert plan['action']=='correct' and plan['fields']['start_at']=='2026-10-14T08:00:00Z'
    assert not plan['fields'].get('resource_id') and not plan['fields'].get('date')
    assert plan['query_result']['resource_id']=='demo-nanhu-2'
    stale={**context,'fields':{**context['fields'],'resource_id':'invented'}}
    plan=run(domain,'Change to 4pm',stale)['plans'][0]
    assert plan['status']=='needs_review' and 'resource_id' in plan['uncertain_fields']
    assert plan['query_result'] is None


@pytest.mark.parametrize('text,start,end,part',[
    ('今天下午有什么课','2026-10-13','2026-10-13','afternoon'),
    ('Show my classes today afternoon','2026-10-13','2026-10-13','afternoon'),
    ('Show my timetable tomorrow','2026-10-14','2026-10-14',None),
    ('Show my timetable this week','2026-10-12','2026-10-18',None),
])
def test_owned_schedule_scope_actual_data_no_model(domain,text,start,end,part):
    plan=run(domain,text)['plans'][0]
    assert plan['query_result']['kind']=='schedule'
    assert plan['query_result']['start_date']==start and plan['query_result']['end_date']==end
    assert plan['query_result']['day_part']==part


def test_unrecognized_relative_query_does_not_default_today(domain):
    plan=run(domain,'Show my timetable next month')['plans'][0]
    assert plan['status']=='needs_review' and plan['query_result'] is None
    assert 'date' in plan['uncertain_fields']


def test_progress_uses_own_actual_records_and_never_writes(domain):
    base,queries,_=domain
    own,_=queries.bookings.create(BookingCreate(request_id='own-booking-only',resource_id='demo-nanhu-2',start_at='2026-10-14T07:00:00Z'),'one')
    other,_=queries.bookings.create(BookingCreate(request_id='other-booking-only',resource_id='demo-nanhu-2',start_at='2026-10-14T08:00:00Z'),'two')
    with base.connection() as db:
        tables=['bookings','booking_resource_snapshots','resources','learning_assignments','learning_submissions','repairs','administration_applications']
        before={table:[tuple(row) for row in db.execute(f'SELECT * FROM {table} ORDER BY 1')] for table in tables}
    result=run(domain,'Show my bookings status')
    assert result['plans'][0]['query_result']['detail']['id']==own['id']
    assert other['id'] not in str(result)
    run(domain,'Reserve NH-01 tomorrow at 3pm')
    run(domain,'今天下午有什么课')
    with base.connection() as db:
        after={table:[tuple(row) for row in db.execute(f'SELECT * FROM {table} ORDER BY 1')] for table in tables}
    assert before==after


def test_live_directory_rename_pause_and_archive_not_cached(domain):
    base,_,_=domain
    with base.connection() as db:
        db.execute("UPDATE resources SET name='校区定名新球场',name_en='Renamed court',booking_enabled=0 WHERE id='demo-nanhu-2'")
    plan=run(domain,'Reserve Renamed court tomorrow at 3pm')['plans'][0]
    assert plan['fields']['resource_id']=='demo-nanhu-2' and not plan['fields'].get('start_at')
    assert plan['status']=='needs_review'
    with base.connection() as db:
        db.execute("UPDATE resources SET active=0 WHERE id='demo-nanhu-2'")
    plan=run(domain,'Reserve NH-02 tomorrow at 3pm')['plans'][0]
    assert not plan['fields'].get('resource_id')


def test_negation_and_unknown_prose_do_not_claim_model_quality(domain):
    assert run(domain,"Don't reserve N101 tomorrow at 3pm")['plans'][0]['status']=='invalid_input'
    result=run(domain,'Could you arrange something nice for me?')
    assert result['plans']==[] and result['status']=='needs_review'


def test_temporal_grammar_preserves_original_and_rejectable_ranges():
    text='Reserve NH-02 in three days at 3pm for two hours'
    normalized=temporal_text(text)
    assert '3天后' in normalized and '下午15点00分' in normalized and '2小时' in normalized
    assert text=='Reserve NH-02 in three days at 3pm for two hours'


def test_known_course_code_and_unknown_code_grounded_in_own_list(domain):
    plan=run(domain,'Show my CSIT881 timetable today')['plans'][0]
    assert plan['fields']['course_id']=='CSIT881'
    assert all(row['course_id']=='CSIT881' for row in plan['query_result']['sessions'])
    plan=run(domain,'Show my CSIT000 timetable today')['plans'][0]
    assert plan['status']=='needs_review' and 'course_id' in plan['uncertain_fields']
    assert not plan['fields'].get('course_id')


def test_occupied_explicit_time_not_silently_recommended(domain):
    base,queries,_=domain
    queries.bookings.create(BookingCreate(request_id='occupy-explicit-slot',resource_id='demo-nanhu-2',start_at='2026-10-14T07:00:00Z'),'two')
    plan=run(domain,'Reserve NH-02 tomorrow at 3pm')['plans'][0]
    assert plan['status']=='needs_review' and not plan['fields'].get('start_at')
    assert plan['fields']['requested_start_at']=='2026-10-14T07:00:00Z'
    assert all(row['start_at']!='2026-10-14T07:00:00Z' for row in plan['candidates'])
    with base.connection() as db:
        assert db.execute('SELECT count(*) FROM bookings').fetchone()[0]==1


def test_contradictory_type_and_concrete_id_require_choice(domain):
    plan=run(domain,'Reserve a badminton court N101 tomorrow at 3pm')['plans'][0]
    assert plan['status']=='needs_review' and not plan['fields'].get('resource_id')
    assert not plan['resource_candidates']
    assert {'badminton','classroom'} <= {row['kind'] for row in plan['resource_conflict']}


def test_cancellation_plan_only_queries_owned_record_no_write(domain):
    base,queries,_=domain
    own,_=queries.bookings.create(BookingCreate(request_id='cancel-plan-owned',resource_id='demo-nanhu-2',start_at='2026-10-14T07:00:00Z'),'one')
    plan=run(domain,'Cancel booking ' + own['id'])['plans'][0]
    assert plan['intent']=='progress' and plan['action']=='cancel' and plan['fields']['record_id']==own['id']
    with base.connection() as db:
        assert db.execute('SELECT status FROM bookings WHERE id=?',(own['id'],)).fetchone()[0]=='confirmed'
