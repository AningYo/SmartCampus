"""HI-02/03/05 controlled context and contacts; synthetic providers only."""
import asyncio
from types import SimpleNamespace

import pytest

from backend.home_context import model_context
from backend.home_fields import complete_contact_fields, private_text
from backend.home_intent import HomeContext, HomeRequest, build_home_plan
from backend.home_recommendations import relative_minutes
from backend.home_recommendations import recommendations_for
from backend.unify import resource_choices, explicit_resource
from backend.tests.test_home_semantics import ACTOR, NOW, SyntheticAI, SyntheticQueries, raw


def run(text, value, context=None, profile=None, queries=None):
    ai=SyntheticAI(value)
    result=asyncio.run(build_home_plan(HomeRequest(text=text,request_version=1,context=context),ai,ACTOR,queries or SyntheticQueries(),NOW,profile=profile))
    return result,ai


def test_server_profile_completion_and_explicit_contact_sources():
    value=raw('repair',{'device':'其他','description':'寝室厕所坏了'},evidence={'device':'厕所','description':'寝室厕所坏了'})
    result,ai=run('寝室厕所坏了',value,profile={'phone':'13800138000','dorm':'南4-203'})
    plan=result['plans'][0]
    assert plan['fields']['device']=='其他' and plan['fields']['description']=='寝室厕所坏了'
    assert plan['fields']['phone']=='13800138000' and plan['fields']['location']=='南4栋203'
    assert plan['field_sources']['phone']==plan['field_sources']['location']=='profile'
    assert '13800138000' not in str(ai.calls) and '203' not in str(ai.calls)


def test_explicit_profile_instruction_does_not_resend_other_draft_values():
    context=HomeContext(intent='repair',fields={'phone':'13900139000','location':'南4栋203','description':'保留故障'},field_sources={'phone':'manual'})
    result=complete_contact_fields('用资料里的电话',{'phone':'13800138000','dorm':'北2-405'},context=context,correct=True,use_profile='phone')
    assert result['fields']=={'phone':'13800138000'} and result['explicit_profile_fields']==['phone']
    assert complete_contact_fields('不要用资料里的电话',{'phone':'13800138000'},use_profile='phone')['fields']=={}


@pytest.mark.parametrize('text,field,expected',[('用资料里的电话','phone','13800138000'),('用资料里的寝室','location','北2栋405')])
def test_captured_create_profile_instruction_is_server_validated_as_partial_correction(text,field,expected):
    # Free replay of the online action=create failure; no supplier call.
    value=raw('repair',{'use_profile':field},action='create',evidence={'use_profile':text})
    context={'intent':'repair','fields':{'phone':'13900139000','location':'南4栋203','description':'人工保留故障'},'field_sources':{'phone':'manual','location':'manual'}}
    result,_=run(text,value,context,{'phone':'13800138000','dorm':'北2-405'})
    plan=result['plans'][0]
    assert plan['action']=='correct' and plan['fields']=={field:expected}
    assert plan['explicit_profile_fields']==[field] and plan['missing_fields']==[]


@pytest.mark.parametrize('text,key',[('电话是12345','phone'),('电话13800138000或13900139000','phone'),('寝室是南4-203，不在这个寝室','location')])
def test_conflicts_never_use_profile_to_resolve(text,key):
    result=complete_contact_fields(text,{'phone':'13800138000','dorm':'南4-203'})
    assert key not in result['fields'] and key in result['uncertain_fields']


def test_context_rechecks_ids_and_never_forwards_contact_answer_or_raw_ids():
    context=HomeContext(intent='learning',fields={'assignment_id':'assignment-own','answer':'private answer','phone':'13800138000','location':'南4栋203'},history=[{'intent':'learning','action':'correct','changed_fields':['answer']}])
    result=model_context(context,ACTOR,SyntheticQueries(),{'phone':'13800138000'})
    assert result['confirmed_fields']['assignment']['title']=='关系模型练习'
    assert result['confirmed_fields']['has_answer'] is True
    assert all(value not in str(result) for value in ('private answer','13800138000','203','assignment-own'))
    assert '13800138000' not in private_text('南4-203，电话13800138000，内容：private answer')
    assert 'private answer' not in private_text('内容：private answer')


@pytest.mark.parametrize('secret_text',[
    '寝室厕所坏了。密码是qa-secret-7；Cookie: session=qa-cookie；我的答案是qa-answer',
    '寝室厕所坏了。password is qa-secret-7；Authorization: Bearer qa-cookie；answer is qa-answer',
    '寝室厕所坏了。密码为qa-secret-7；Cookie: session=qa-cookie；我的答案为qa-answer',
])
def test_qa02_explicit_credentials_and_answer_labels_never_reach_provider(secret_text):
    value=raw('repair',{'device':'其他','description':'寝室厕所坏了'},evidence={'device':'厕所','description':'寝室厕所坏了'})
    result,ai=run(secret_text,value,{'intent':'repair','fields':{'description':secret_text}})
    prompt,sent,_=ai.calls[0]
    for secret in ('qa-secret-7','qa-cookie','qa-answer'):
        assert secret not in prompt and secret not in sent
    assert '寝室厕所坏了' in sent
    assert result['plans'][0]['fields']['description']=='寝室厕所坏了'


def test_relative_time_retains_the_real_resource_and_date():
    context={'intent':'booking','fields':{'resource_id':'discussion-1','date':'2026-10-12','start_at':'2026-10-12T07:00:00Z'}}
    result,_=run('晚一个小时',raw('booking',{'relative_time':'晚一个小时'},action='correct'),context)
    assert result['plans'][0]['fields']=={'date':'2026-10-12','start_at':'2026-10-12T08:00:00Z','end_at':'2026-10-12T09:00:00Z'}
    assert relative_minutes('晚25个小时') is None


def test_captured_create_relative_time_is_corrected_only_for_same_booking_context():
    context={'intent':'booking','fields':{'resource_id':'discussion-1','date':'2026-10-12','start_at':'2026-10-12T10:00:00Z'}}
    value=raw('booking',{'relative_time':'晚一个小时'},action='create',scope=None)
    result,_=run('晚一个小时',value,context)
    plan=result['plans'][0]
    assert plan['action']=='correct' and plan['fields']['start_at']=='2026-10-12T11:00:00Z'
    assert plan['fields']['date']=='2026-10-12' and plan['uncertain_fields']==[]
    other,_=run('晚一个小时',value,{'intent':'repair','fields':{}})
    assert other['plans'][0]['action']=='create' and 'start_at' not in other['plans'][0]['fields']


def test_create_exact_resource_replacement_keeps_current_date_and_hour():
    queries=SyntheticQueries()
    queries.bookings_resources=[{'id':'badminton-1','code':'NH-05','name':'南湖5号场（合成演示）','kind':'badminton'},
                               {'id':'discussion-1','code':'D1','name':'讨论室','kind':'discussion'}]
    context={'intent':'booking','fields':{'resource_id':'discussion-1','date':'2026-10-12','start_at':'2026-10-12T10:00:00Z'}}
    value=raw('booking',{'resource_name':'南湖5号场'},action='create')
    result,_=run('换成南湖5号场',value,context,queries=queries)
    plan=result['plans'][0]
    assert plan['action']=='correct' and plan['fields']['resource_id']=='badminton-1'
    assert plan['fields']['start_at']=='2026-10-12T10:00:00Z' and plan['uncertain_fields']==[]
    new,_=run('改成预约南湖5号场',value,context,queries=queries)
    assert new['plans'][0]['action']=='create' and new['plans'][0]['planning']['recommended_date'] is True
    assert new['plans'][0]['fields']['date']=='2026-10-11'  # new matter, not inherited tomorrow


def test_captured_date_period_relative_hint_preserves_recommendation_without_false_clock_warning():
    queries=SyntheticQueries()
    queries.bookings_resources=[{'id':'discussion-1','code':'N101','name':'N101教室','kind':'classroom'}]
    value=raw('booking',{'resource_kind':'classroom','relative_time':'明天下午'},action='query',scope='available',
              evidence={'resource_kind':'空教室','relative_time':'明天下午'})
    result,_=run('明天下午找间空教室',value,queries=queries)
    plan=result['plans'][0]
    assert plan['recommendations'] and plan['fields']['start_at']=='2026-10-12T04:00:00Z'
    assert plan['messages']==[]  # the card now contains an explicitly labeled proposal
    assert 'start_at' not in plan['uncertain_fields']


def test_real_shift_without_context_and_invalid_clock_still_need_clarification():
    result,_=run('晚一个小时',raw('booking',{'relative_time':'晚一个小时'},action='create'))
    assert 'start_at' in result['plans'][0]['uncertain_fields']
    value=raw('booking',{'resource_kind':'discussion','relative_time':'明天下午25点'},action='query',scope='available',
              evidence={'resource_kind':'讨论室','relative_time':'明天下午25点'})
    result,_=run('明天下午25点找讨论室',value)
    assert 'start_at' in result['plans'][0]['uncertain_fields']
    assert 'start_at' not in result['plans'][0]['fields']


def test_recommendation_uses_live_availability_and_is_marked_suggestion():
    value=raw('booking',{'resource_kind':'discussion'},action='recommend',evidence={'resource_kind':'讨论'})
    result,_=run('我想找个地方讨论',value)
    plan=result['plans'][0]
    assert plan['recommendations'] and plan['selection_origin']=='recommendation'
    assert plan['field_sources']['start_at']=='recommendation' and plan['status']=='needs_review'
    assert plan['fields']['resource_id']=='discussion-1'


def test_switch_discards_only_explicit_current_unsubmitted_draft():
    value=raw('booking',{'resource_kind':'classroom'},evidence={'resource_kind':'教室'})
    value['discard_draft']=True
    result,_=run('先不报修了，我要预约教室',value,{'intent':'repair','fields':{'description':'原故障'}})
    assert result['intents']==['booking'] and result['discard_draft'] is True
    result,_=run('我要预约教室',value)
    assert result['discard_draft'] is False


def test_assessment_model_plan_is_owner_scoped_read_only():
    queries=SyntheticQueries()
    queries.assessments=SimpleNamespace(list_for=lambda actor:{'assessments':[{'id':'QZ-visible','title':'数据库练习','course_name':'数据库系统','open_at':'2026-10-10T00:00:00Z','close_at':'2026-10-14T00:00:00Z','attempt':None}]})
    result,_=run('开始数据库练习',raw('assessment',{'assessment_name':'数据库练习'},action='start'),queries=queries)
    assert result['plans'][0]['fields']=={'assessment_id':'QZ-visible'}


def test_recommendation_never_replaces_a_requested_clock_when_all_are_busy():
    queries=SyntheticQueries()
    value=raw('booking',{'resource_kind':'discussion','date_text':'后天','time_text':'下午三点'},action='recommend',evidence={'resource_kind':'讨论','date_text':'后天','time_text':'下午三点'})
    result,_=run('后天下午三点推荐一个讨论空间',value,queries=queries)
    plan=result['plans'][0]
    assert plan['fields']['requested_start_at']=='2026-10-13T07:00:00Z'
    assert 'start_at' not in plan['fields']
    assert all(row['start_at']!='2026-10-13T07:00:00Z' for row in plan['recommendations'])


def test_recommendation_never_replaces_an_explicit_fully_occupied_resource():
    queries=SyntheticQueries()
    original=queries.bookings.slots
    def slots(resource,day):
        value=original('discussion-1',day)
        return {**value,'slots':[{**row,'available':False} for row in value['slots']]} if resource=='chosen' else value
    queries.bookings.slots=slots
    resources=[{'id':key,'code':key,'kind':'discussion'} for key in ('chosen','other')]
    plan={'status':'needs_review','fields':{'resource_id':'chosen','resource_kind':'discussion'},'uncertain_fields':[],
          'field_sources':{'resource_id':'server_lookup'},'missing_fields':['date','start_at'],'resource_candidates':[]}
    raw_plan=SimpleNamespace(action='recommend',scope='available')
    result=recommendations_for(plan,raw_plan,{'resource_name':'chosen'},set(),'chosen',queries,NOW,resources,None)
    assert result['fields']['resource_id']=='chosen' and 'start_at' not in result['fields']
    assert result['recommendations'][0]['resource_id']=='other'


def test_literal_18_clock_and_real_resource_override_model_advisory_uncertainty():
    queries=SyntheticQueries()
    queries.bookings_resources=[{'id':'badminton-1','code':'NH-03','name':'南湖3号场（合成演示）','kind':'badminton'}]
    value=raw('booking',{'resource_name':'南湖3号场','resource_kind':'badminton','time_text':'18:00','relative_time':'18点'},
              evidence={'resource_name':'南湖3号场','resource_kind':'南湖3号场','time_text':'18点','relative_time':'18点'})
    value['plans'][0]['uncertain_fields']=['resource_kind','time_text']
    result,_=run('明天18点预约南湖3号场',value,queries=queries)
    plan=result['plans'][0]
    assert plan['fields']['resource_id']=='badminton-1' and plan['fields']['resource_kind']=='badminton'
    assert plan['fields']['start_at']=='2026-10-12T10:00:00Z' and plan['uncertain_fields']==[]


@pytest.mark.parametrize('label',['NH3','NH03','NH-03','nh3','南湖3号场'])
def test_real_nh_code_aliases_replay_english_and_chinese(label):
    queries=SyntheticQueries()
    queries.bookings_resources=[{'id':'badminton-1','code':'NH-03','name':'南湖3号场（合成演示）','kind':'badminton'}]
    value=raw('booking',{'resource_name':label},evidence={'resource_name':label})
    text=f'Book {label} tomorrow at 6 pm' if label!='南湖3号场' else f'明天18点预约{label}'
    result,_=run(text,value,queries=queries)
    assert result['plans'][0]['fields']['resource_id']=='badminton-1'
    assert result['plans'][0]['fields']['start_at']=='2026-10-12T10:00:00Z'


def test_nh_aliases_are_directory_bound_exact_and_do_not_pick_between_duplicates():
    row={'id':'real-court','code':'NH-03','name':'南湖3号场','kind':'badminton'}
    for unknown in ('NH30','NH9','NH09','XNH3','NH3X'):
        assert resource_choices('Book '+unknown,[row],unknown)[0]==[]
        assert explicit_resource('Book '+unknown,row) is False
    assert resource_choices('Book NH3',[],'NH3')[0]==[]
    assert resource_choices('Book NH3',[{**row,'code':'OTHER','name':'another'}],'NH3')[0]==[]
    duplicated=[row,{**row,'id':'second-real-court'}]
    assert len(resource_choices('Book NH3',duplicated,'NH3')[0])==2
