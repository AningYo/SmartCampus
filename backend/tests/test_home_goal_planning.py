"""Goal planning uses fixed clocks / live-style occupancy; never a supplier."""
import asyncio
from datetime import datetime,timedelta
from types import SimpleNamespace

import pytest

from backend.booking import BEIJING,utc_text
from backend.home_intent import HomeRequest,build_home_plan
from backend.home_recommendations import plan_booking_goal,BookingGoalConstraints
from backend.home_context import model_context
from backend.home_intent import HomeContext
from fastapi import HTTPException
from backend.tests.test_home_semantics import ACTOR,SyntheticAI,raw
from backend.tests.test_workspace_resources import domain,book

NOW=datetime(2026,10,26,7,tzinfo=BEIJING)


class GoalBookings:
    def __init__(self,rows=None,blocked=()):
        self.rows=rows or [{'id':f'court-{n}','code':f'NH-0{n}','name':f'南湖{n}号场','kind':'badminton','location':'南湖运动区','capacity':4,'active':True,'booking_enabled':True,'verified':True} for n in range(1,4)]
        self.blocked=set(blocked); self.reads=[]; self.writes=[]
    def resources(self): return self.rows
    def now(self): return NOW
    def slots(self,resource,day):
        assert resource in {row['id'] for row in self.rows}
        self.reads.append((resource,day)); rows=[]
        for hour in range(8,22):
            start=datetime.fromisoformat(day).replace(hour=hour,tzinfo=BEIJING)
            rows.append({'start_at':utc_text(start),'end_at':utc_text(start+timedelta(hours=1)),
                         'available':(resource,day,hour) not in self.blocked,'past':start<=NOW})
        return {'resource_id':resource,'date':day,'slots':rows,'timezone':'Asia/Shanghai'}


def run(text,fields=None,*,action='create',scope='date',context=None,bookings=None,evidence=None):
    bookings=bookings or GoalBookings()
    queries=SimpleNamespace(bookings=bookings)
    ai=SyntheticAI(raw('booking',fields or {'resource_kind':'badminton'},action=action,scope=scope,
                       evidence=evidence or {'resource_kind':'羽毛球场'}))
    result=asyncio.run(build_home_plan(HomeRequest(text=text,request_version=1,context=context),ai,ACTOR,queries,NOW))
    return result['plans'][0],bookings


@pytest.mark.parametrize('text,morning',[('帮我预定一个羽毛球场，明天的',False),('帮我订明天上午的羽毛球场',True)])
def test_po_original_create_requests_produce_confirmable_live_goal_plan(text,morning):
    plan,bookings=run(text)
    assert plan['planning']['state']=='proposed'
    assert plan['fields']['resource_id'] and plan['fields']['date']=='2026-10-27'
    assert plan['fields']['start_at'] and plan['fields']['end_at']
    assert plan['field_sources']['date']=='text' and plan['field_sources']['resource_kind']=='text'
    assert plan['field_sources']['resource_id']==plan['field_sources']['start_at']=='recommendation'
    assert plan['missing_fields']==[] and not plan['uncertain_fields']
    assert set(bookings.reads)=={(row['id'],'2026-10-27') for row in bookings.rows}
    assert not bookings.writes
    if morning:
        assert all(8 <= datetime.fromisoformat(row['start_at'].replace('Z','+00:00')).astimezone(BEIJING).hour < 12
                   and datetime.fromisoformat(row['end_at'].replace('Z','+00:00')).astimezone(BEIJING).hour <= 12
                   for row in plan['planning']['options'])


def context_for(plan):
    return {'intent':'booking','fields':plan['fields'],'field_sources':plan['field_sources'],'booking_goal':plan['planning']['constraints']}


@pytest.mark.parametrize('text,hours',[
    ('明天16点到19点都行，帮我订羽毛球场',{16,17,18}),
    ('明早九点到十一点找个羽毛球场',{9,10}),
    ('明天上午九点半至十一点之间找羽毛球场',{10}),
    ('明天三点到四点的羽毛球场',{15}),
    ('Find a 羽毛球场 tomorrow between 4 and 7 pm',{16,17,18}),
    ('明早九点以后找个羽毛球场',{9,10,11}),
    ('另外订明天下午三点的羽毛球场，只有三点能去',{15}),
    ('说清楚一点，我想订明天下午三点的羽毛球场，只有三点能去',{15}),
])
def test_clock_window_limits_every_proposal(text,hours):
    plan,bookings=run(text)
    assert plan['planning']['state']=='proposed'
    assert {datetime.fromisoformat(value).astimezone(BEIJING).hour
            for value in plan['planning']['available_hours']}==hours
    assert not bookings.writes


def test_fixed_clock_window_never_widens_when_occupied():
    bookings=GoalBookings(blocked=[(f'court-{n}','2026-10-27',15) for n in range(1,4)])
    plan,_=run('明天三点到四点的羽毛球场',bookings=bookings)
    assert not plan['planning']['primary']
    assert not plan['planning']['available_hours']
    assert not bookings.writes


def test_unsupported_clock_correction_does_not_keep_previous_primary():
    old,bookings=run('明天上午九点的羽毛球场')
    assert old['planning']['primary']
    text='我其实得十点半开始，要是没有十点半的就算了，别往整点挪。'
    plan,_=run(text,action='correct',scope='detail',context=context_for(old),
               bookings=bookings,fields={'time_text':'十点半'},evidence={'time_text':'十点半'})
    assert plan['planning']['state']=='needs_clarification'
    assert plan['planning']['primary'] is None
    assert 'start_at' not in plan['planning']['constraints']
    assert not bookings.writes


def test_booking_does_not_inherit_an_unsupported_model_after_class_hint():
    text='明天16点到19点都行，帮我挑个空着的羽毛球场'
    plan,_=run(text,fields={'resource_kind':'badminton','after_class':'true'},
               evidence={'resource_kind':'羽毛球场','after_class':'下课后'})
    assert plan['planning']['state']=='proposed'
    assert 'after_class' not in plan['planning']['constraints']


def test_earliest_preference_is_not_a_relative_time_correction():
    text='明天下午找个羽毛球场，越早越好'
    plan,_=run(text,fields={'resource_kind':'badminton','time_preference':'earlier'},
               evidence={'resource_kind':'羽毛球场','time_preference':'越早越好'})
    assert plan['planning']['state']=='proposed'
    assert datetime.fromisoformat(plan['planning']['primary']['start_at']).astimezone(BEIJING).hour==12


@pytest.mark.parametrize('text',['晚一个小时的呢？','这档往后推一小时，场地还是刚才那个。',
                                  'Move it back by an hour.'])
def test_spoken_relative_clock_updates_existing_draft_without_model_field(text):
    old,bookings=run('明天上午九点的羽毛球场')
    corrected,_=run(text,action='recommend',context=context_for(old),bookings=bookings)
    assert corrected['planning']['state']=='proposed'
    start=datetime.fromisoformat(corrected['planning']['primary']['start_at']).astimezone(BEIJING)
    assert start.hour==10 and not bookings.writes


@pytest.mark.parametrize('text,action',[('请安排明天羽毛球场','create'),('明天找个地方打羽毛球','query'),('明天帮我选个羽毛球场','recommend')])
def test_goals_are_planned_independently_of_model_action(text,action):
    plan,_=run(text,action=action)
    assert plan['planning']['state']=='proposed' and len(plan['planning']['time_options'])==14
    assert len({row['start_at'] for row in plan['recommendations']})>1


def test_live_cross_resource_morning_occupancy_and_complete_hour_facets():
    blocked=[('court-1','2026-10-27',hour) for hour in range(8,12)]
    plan,bookings=run('明天上午帮我订羽毛球场',bookings=GoalBookings(blocked=blocked))
    assert plan['fields']['resource_id']=='court-2'
    assert len(plan['planning']['options'])==8 and len(plan['planning']['time_options'])==4
    assert len(bookings.reads)==3 and plan['planning']['metrics']['resources_checked']==3
    assert len({row['start_at'] for row in plan['recommendations']})==4
    assert all(row['source']=='recommendation' for row in plan['recommendations'])


def test_morning_no_solution_does_not_widen_and_read_failure_is_distinct():
    blocked=[(f'court-{n}','2026-10-27',hour) for n in range(1,4) for hour in range(8,12)]
    plan,_=run('明天上午羽毛球场',bookings=GoalBookings(blocked=blocked))
    assert plan['planning']['state']=='no_availability' and plan['planning']['constraints']['day_parts']==['morning']
    assert not plan['recommendations'] and 'start_at' not in plan['fields']
    broken=GoalBookings()
    def failure(*args): raise HTTPException(503,'read unavailable')
    broken.slots=failure
    with pytest.raises(HTTPException) as error: run('明天上午羽毛球场',bookings=broken)
    assert error.value.status_code==503


def test_exact_unavailable_resource_or_clock_remains_hard_with_labeled_alternatives():
    bookings=GoalBookings(blocked=[('court-1','2026-10-27',10)])
    plan,_=run('明天上午十点预约南湖1号场',{'resource_name':'南湖1号场'},evidence={'resource_name':'南湖1号场'},bookings=bookings)
    assert plan['planning']['state']=='conflict' and plan['planning']['primary'] is None
    assert plan['fields']['resource_id']=='court-1' and plan['fields']['requested_start_at']=='2026-10-27T02:00:00Z'
    assert 'start_at' not in plan['fields']
    assert plan['recommendations'] and all(row['relaxed_fields'] for row in plan['recommendations'])
    assert all(row['date']=='2026-10-27' and row['kind']=='badminton' for row in plan['recommendations'])


def test_vague_later_replans_inside_morning_then_explicit_period_extension():
    first,_=run('明天上午帮我订羽毛球场')
    later,_=run('晚一点',{'time_preference':'later'},action='correct',context=context_for(first),evidence={'time_preference':'晚一点'})
    assert later['planning']['constraints']['day_parts']==['morning']
    assert later['planning']['primary']['start_at']=='2026-10-27T01:00:00Z'
    assert all(row['end_at']<='2026-10-27T04:00:00Z' for row in later['planning']['options'])
    extended,_=run('下午也行',{'day_part':'afternoon','window_mode':'extend'},action='correct',context=context_for(later),evidence={'day_part':'下午','window_mode':'也行'})
    assert extended['planning']['constraints']['day_parts']==['morning','afternoon']
    assert any(row['start_at']=='2026-10-27T04:00:00Z' for row in extended['planning']['time_options'])
    strict,_=run('只要上午',{'day_part':'morning','window_mode':'replace'},action='correct',context=context_for(extended),evidence={'day_part':'上午','window_mode':'只要'})
    assert strict['planning']['constraints']['day_parts']==['morning']
    assert len(strict['planning']['time_options'])==4


def test_explicit_clock_and_resource_edits_replace_recommendations_not_hard_window():
    first,_=run('明天上午帮我订羽毛球场')
    clock,_=run('十点的',{'time_text':'十点'},action='create',context=context_for(first),evidence={'time_text':'十点'})
    assert clock['action']=='correct' and clock['planning']['primary']['start_at']=='2026-10-27T02:00:00Z'
    assert clock['planning']['constraints']['start_at']=='2026-10-27T02:00:00Z'
    assert clock['field_sources']['start_at']=='text'
    changed,_=run('换南湖3号场',{'resource_name':'南湖3号场'},action='create',context=context_for(clock),evidence={'resource_name':'南湖3号场'})
    assert changed['action']=='correct' and changed['planning']['primary']['resource_id']=='court-3'
    assert changed['planning']['primary']['start_at']=='2026-10-27T02:00:00Z'


def test_new_manual_resource_is_not_lost_when_replanning_an_older_soft_goal():
    first,_=run('明天上午帮我订羽毛球场')
    context=context_for(first)
    context['fields'].update(resource_id='court-3',start_at='2026-10-27T02:00:00Z',end_at='2026-10-27T03:00:00Z')
    context['field_sources'].update(resource_id='manual',start_at='manual',end_at='manual')
    later,_=run('晚一点',{'time_preference':'later'},action='correct',context=context,evidence={'time_preference':'晚一点'})
    assert later['planning']['primary']['resource_id']=='court-3'
    assert later['planning']['primary']['start_at']=='2026-10-27T03:00:00Z'
    assert later['planning']['primary']['field_sources']['resource_id']=='manual'


def test_floor_capacity_exclusion_and_local_control_plan_share_same_facts():
    rows=[{'id':'room1','code':'N101','name':'N101教室','kind':'classroom','capacity':40},
          {'id':'room2','code':'N201','name':'N201教室','kind':'classroom','capacity':40},
          {'id':'small','code':'N202','name':'N202教室','kind':'classroom','capacity':8}]
    bookings=GoalBookings(rows=rows)
    first,_=run('明天上午找空教室',{'resource_kind':'classroom'},evidence={'resource_kind':'空教室'},bookings=bookings)
    second,_=run('换二楼的',{'floor':'2'},action='correct',context=context_for(first),evidence={'floor':'二楼'},bookings=bookings)
    assert second['planning']['primary']['code'] in ('N201','N202')
    assert all(row['code'] in ('N201','N202') for row in second['planning']['options'])
    constraints=BookingGoalConstraints(date='2026-10-27',resource_kind='classroom',floor=2,capacity=20,exclude_resource_ids=['small'],day_parts=['morning'])
    result=plan_booking_goal(SimpleNamespace(bookings=bookings),rows,NOW,constraints=constraints)
    assert {row['resource_id'] for row in result['options']}=={'room2'} and len(result['time_options'])==4
    assert len(result['resource_options'])==1


@pytest.mark.parametrize('changes,reason',[({'date':'2026-11-04'},'date_window'),({'start_at':'2026-10-27T17:00:00Z'},'invalid_start'),({'resource_id':'not-real'},'unknown_resource'),({'day_parts':['morning'],'start_at':'2026-10-27T04:00:00Z'},'time_window_conflict')])
def test_invalid_constraints_are_not_covered_by_recommendations(changes,reason):
    bookings=GoalBookings()
    result=plan_booking_goal(SimpleNamespace(bookings=bookings),bookings.rows,NOW,constraints={'date':'2026-10-27','resource_kind':'badminton',**changes})
    assert result['state']=='needs_clarification' and result['reason']==reason
    assert not result['primary'] and not bookings.reads


def test_exact_window_boundaries_adjacent_slots_and_recheck_after_occupancy_change():
    bookings=GoalBookings(blocked=[('court-1','2026-10-27',9)])
    args={'date':'2026-10-27','resource_kind':'badminton','resource_id':'court-1','day_parts':['morning']}
    first=plan_booking_goal(SimpleNamespace(bookings=bookings),bookings.rows,NOW,constraints=args)
    assert [row['start_at'] for row in first['time_options']]==['2026-10-27T00:00:00Z','2026-10-27T02:00:00Z','2026-10-27T03:00:00Z']
    chosen=first['primary']; bookings.blocked.add(('court-1','2026-10-27',8))
    second=plan_booking_goal(SimpleNamespace(bookings=bookings),bookings.rows,NOW,constraints={**args,'start_at':chosen['start_at']})
    assert second['state']=='conflict' and second['primary'] is None and second['alternatives']
    assert all(row['start_at']!=chosen['start_at'] or row['resource_id']!='court-1' for row in second['alternatives'])
    assert not bookings.writes


def test_real_sqlite_catalogue_occupancy_query_cost_and_zero_planning_writes(domain):
    store,academic,bookings,resources=domain
    resources.initialize_home_catalogue(academic)
    receipt,_=book(bookings,resource='demo-n101',key='goal-planning-existing',start='2026-10-12T00:00:00Z')
    with store.connection() as db:
        before=[tuple(row) for row in db.execute('SELECT * FROM bookings ORDER BY id')]
    rows=bookings.resources()
    result=plan_booking_goal(SimpleNamespace(bookings=bookings),rows,bookings.now(),constraints={
        'date':'2026-10-12','resource_kind':'classroom','day_parts':['morning']})
    assert result['primary']['resource_id']=='demo-n102'
    assert result['metrics']['resources_checked']==48 and result['metrics']['slots_checked']==672
    assert len(result['options'])==191 and len(result['time_options'])==4 and len(result['resource_options'])==48
    assert result['options_truncated'] is False
    with store.connection() as db:
        assert [tuple(row) for row in db.execute('SELECT * FROM bookings ORDER BY id')]==before
    print('goal-planning SQLite metrics:',result['metrics'])


def test_unverified_goal_strings_never_enter_model_context_or_become_silent_defaults():
    bookings=GoalBookings(); queries=SimpleNamespace(bookings=bookings)
    context=HomeContext(intent='booking',fields={'resource_kind':'badminton'},booking_goal={
        'date':'bad-date','start_at':'password: qa-goal-secret','resource_kind':'badminton'})
    public=model_context(context,ACTOR,queries)
    assert 'qa-goal-secret' not in str(public) and 'bad-date' not in str(public)
    invalid,_=run('换100楼的',{'floor':'100'},context={'intent':'booking','fields':{'resource_kind':'badminton'}},action='correct',evidence={'floor':'100楼'})
    assert invalid['planning']['state']=='needs_clarification' and 'floor' in invalid['uncertain_fields']
