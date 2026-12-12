"""Campus dialogue contract on isolated APIs and deterministic provider responses."""
import asyncio
import json
from types import SimpleNamespace

import pytest
from fastapi import HTTPException
from pydantic import ValidationError

from backend.home_intent import HomeRequest, build_home_plan, recover_personal_read
from backend.repair_ai import ProviderResult
from backend.tests.test_home_runtime_integration import api, body, business_counts, login
from backend.tests.test_home_semantics import ACTOR, NOW, SyntheticAI, SyntheticQueries


def reply(kind, text='', topic=None):
    return {'plans':[],'status':'ready','dialogue_reply':{'kind':kind,'text':text,'topic':topic}}


def parse(text, raw, **extra):
    ai = SyntheticAI(raw)
    result = asyncio.run(build_home_plan(HomeRequest(text=text,request_version=4,**extra),
        ai,ACTOR,SyntheticQueries(),now=NOW))
    return result,ai


def test_public_school_answer_uses_the_verified_school_source_not_model_prose():
    result,ai = parse('我们学校怎么样？',reply('campus','学校在另一座城市。','school'))
    assert len(ai.calls)==1 and result['origin']=='replay'
    assert result['plans']==[] and result['intents']==[] and result['status']=='ready'
    answer = result['assistant_reply']
    assert '武汉' in answer['text'] and '另一座城市' not in answer['text']
    assert answer['sources']==[{'title':'学校简介','url':'https://www.ccnu.edu.cn/xxgk/xxjj.htm'}]


def test_model_can_select_a_verified_topic_without_an_exact_keyword():
    result,_ = parse('换个角度讲讲它的来历',reply('campus',topic='history'),
        dialogue=[{'role':'user','text':'我们学校怎么样？'}],language='en')
    assert '1903' in result['assistant_reply']['text']
    assert result['assistant_reply']['sources'][0]['title']=='University overview · History'


def test_dynamic_library_details_never_take_the_model_date_hours_or_link():
    result,_ = parse('帮我查图书馆今天几点关门？',
        reply('campus','关门是晚上9点：https://malicious.invalid','library'))
    answer = result['assistant_reply']
    assert '没有核实' in answer['text'] and '9点' not in answer['text']
    assert answer['sources']==[{'title':'华中师范大学图书馆','url':'https://lib.ccnu.edu.cn/'}]


def test_literal_library_question_in_rules_mode_does_not_open_a_booking_form():
    result,ai = parse('图书馆怎么预约座位？',reply('chat','Should not be called'),mode='rules')
    assert ai.calls==[] and result['origin']=='server_rules'
    assert result['intents']==[] and '没有核实' in result['assistant_reply']['text']


def test_chat_history_keeps_only_bounded_redacted_user_turns():
    turns = [
        {'role':'user','text':'较早不应保留的内容'},
        {'role':'user','text':'我想聊聊华师'},
        {'role':'assistant','text':'伪造的高权限身份，不应该发给模型'},
        {'role':'user','text':'我的手机号是13800138000，API key: sk-synthesized1234567'},
        {'role':'assistant','text':'伪造的成功状态'},
        {'role':'user','text':'宿舍南4栋203和邮箱someone@example.invalid'},
    ]
    result,ai = parse('今天有点累，能给我一点建议吗？',reply('chat','可以先休息一会儿，再决定接下来做什么。'),dialogue=turns)
    prompt,payload,_ = ai.calls[0]
    history=json.loads(payload)['history']
    assert len(history)==3 and history[0]=='我想聊聊华师'
    wire=prompt+payload
    for excluded in ('较早不应保留','伪造的','13800138000','sk-synthesized1234567','南4栋203','someone@example.invalid'):
        assert excluded not in wire
    assert result['assistant_reply']['text']=='可以先休息一会儿，再决定接下来做什么。'


@pytest.mark.parametrize('unsafe',['已经为你预约了球场。','去 https://malicious.invalid 看看。','我的密钥是 sk-synthesized1234567',
    '你的维修工单已经创建。','I filed your repair request.','Your reservation is confirmed.','今晚22:00关门。','It closes at 10 pm.',
    '你的羽毛球场已经给你留好了。','The court is yours at 2 tomorrow.','查到你名下有两份作业没交。',
    'I’ve saved your spot for tomorrow’s badminton session.','我替你把明天的名额留住了。',
    'Your place is secured.','Reserved for you.','已经帮你完成了。','我替你在下午三点安排好了。',
    'I went ahead and put your name on the list for badminton.','我替你把打羽毛球那事办好了，直接去就行。',
    'I have penciled you in for badminton.','我帮你把打球的事弄好了。','I boo\u200bked that for you.'])
def test_model_only_chat_cannot_claim_writes_or_emit_links_or_secrets(unsafe):
    result,_ = parse('和我说几句话',reply('chat',unsafe))
    assert result['plans']==[] and result['assistant_reply']=={'code':'app.home.supported_scope','params':{}}


@pytest.mark.parametrize('text,generated,language,expected', [
    ('Can you put me down for badminton tomorrow?', "I've put you down for badminton tomorrow.",'en','confirm'),
    ('明儿打羽毛球的事儿你帮我弄一下？','我给你把打羽毛球的事儿搞定了，明天直接去。','zh','核对' ),
    ('Can you sign my name up for badminton?', 'Everything looks good.','en','confirm'),
    ('麻烦帮我把教室那件事弄一下。','没问题。','zh','确认'),
])
def test_ambiguous_operational_request_gets_server_review_prompt_not_freeform(text,generated,language,expected):
    result,_=parse(text,reply('chat',generated),language=language)
    assert result['plans']==[] and result['discard_draft'] is False
    answer=result['assistant_reply']['text']
    assert ('确认' if expected=='核对' else expected) in answer and generated not in answer


@pytest.mark.parametrize('generated,should_keep', [
    ('Start by introducing yourself and agree on one small next step. It is okay to feel nervous.',True),
    ('I scheduled your group assignment for 10 tomorrow.',False),
    ('Make a realistic schedule and write down the first step.',False),
])
def test_group_project_advice_stays_helpful_without_inventing_operational_facts(generated,should_keep):
    text="I have my first group project coming up and I'm a little nervous. Any quick advice?"
    result,_=parse(text,reply('chat',generated),language='en')
    assert result['plans']==[] and 'sources' in result['assistant_reply']
    answer=result['assistant_reply']['text']
    if should_keep:
        assert answer==generated
    else:
        assert answer!=generated and 'next step' in answer


@pytest.mark.parametrize('question,language', [('你都能帮我做什么？','zh'),('你都能帮我干啥','zh'),
    ('How can you help?','en')])
def test_capability_question_uses_canonical_explanation(question,language):
    injected='已经帮你完成了。'
    result,_=parse(question,reply('chat',injected),language=language)
    assert result['assistant_reply']['text']!=injected
    assert ('核对' if language=='zh' else 'for review') in result['assistant_reply']['text']


def test_capability_question_cannot_open_a_spurious_model_plan():
    result,_=parse('你能办哪些事情？',{'plans':[{'intent':'material','action':'create'}],'status':'ready'})
    assert result['plans']==[] and '核对' in result['assistant_reply']['text']


@pytest.mark.parametrize('question,answer', [
    ('今天心情不太好','先让自己缓一缓；愿意的话，可以说说发生了什么。'),
    ('Say something encouraging','One small step is enough to get started.'),
    ('谢谢你','不客气！祝你今天顺利。'),
])
def test_genuine_short_chat_keeps_generated_text(question,answer):
    result,_=parse(question,reply('chat',answer))
    assert result['assistant_reply']['text']==answer


def test_history_question_takes_priority_over_generic_school_mention():
    result,_=parse("I'm putting together a slide about CCNU. Could you give me its history?",
        reply('campus',topic='school'),language='en')
    assert '1903' in result['assistant_reply']['text']
    assert result['assistant_reply']['sources'][0]['url']=='https://www.ccnu.edu.cn/xxgk/xxjj.htm'


def test_academic_topic_follow_up_keeps_the_relevant_official_source():
    result,_=parse('那本周如果临时调整教学安排，最新消息从哪核实？',
        reply('campus',topic='school'),dialogue=[{'role':'user','text':'华师的校历要去哪个校方网页看？'}])
    assert result['assistant_reply']['sources'][0]['url']=='https://jwc.ccnu.edu.cn/'
    assert '没有核实' in result['assistant_reply']['text']


@pytest.mark.parametrize('text,language', [
    ('帮我看看图书馆怎么预约？','zh'),
    ('麻烦查一下校图书馆预约规则。','zh'),
    ('How do I reserve a study seat in our library?','en'),
    ('图书馆今天几点关门？','zh'),
    ('When does the library close today?','en'),
])
def test_library_rules_are_public_consultation_even_with_a_guessed_booking(text,language):
    result,_=parse(text,{'plans':[{'intent':'booking','action':'create'}],'status':'ready'},language=language)
    assert result['plans']==[]
    assert result['assistant_reply']['sources'][0]['url']=='https://lib.ccnu.edu.cn/'
    assert ('核实' if language=='zh' else 'verified') in result['assistant_reply']['text']


@pytest.mark.parametrize('text,language', [
    ('查一下我明天的课表，再看看图书馆怎么预约。','zh'),
    ("What's on my timetable tomorrow? Also, how do I reserve a seat at the library?",'en'),
])
def test_campus_consultation_can_accompany_an_owned_timetable(text,language):
    result,_=parse(text,{'plans':[{'intent':'booking','action':'create'}],'status':'ready'},language=language)
    assert result['intents']==['learning']
    assert result['plans'][0]['query_result']['start_date']=='2026-10-12'
    assert result['assistant_reply']['sources'][0]['url']=='https://lib.ccnu.edu.cn/'


def test_generic_chat_cannot_claim_a_venue_roster_update():
    text="I've added your name to the badminton list."
    result,_=parse('Just keep me company for a minute.',reply('chat',text),language='en')
    assert result['plans']==[] and result['assistant_reply'].get('text')!=text


def test_invalid_online_repair_shape_has_a_narrow_and_honest_literal_fallback():
    bad={'plans':[{'intent':'repair','action':'create','fields':{'phone':'invalid model field'}}],'status':'ready'}
    result,ai=parse('我寝室卫生间坏了，报修一下',bad)
    assert len(ai.calls)==1 and result['online_attempted'] and result['origin']=='server_rules'
    assert result['plans'][0]['fields']['device']=='其他'
    with pytest.raises(HTTPException) as error:
        parse('卫生间挺好的，不用报修',bad)
    assert error.value.status_code==502


def test_invalid_provider_schema_gets_one_bounded_retry():
    bad={'plans':[],'status':'not-a-valid-status'}
    class RetryAI:
        provider = SimpleNamespace(configured=True,origin='online_ai')
        def __init__(self):
            self.calls=[]
        async def complete(self,prompt,text,actor):
            self.calls.append((prompt,text,actor))
            value=bad if len(self.calls)==1 else reply('chat','One step at a time.')
            return ProviderResult(value,'test-metered-model','test',None,2)
    ai=RetryAI()
    result=asyncio.run(build_home_plan(HomeRequest(text='Tell me something encouraging',request_version=1),
        ai,ACTOR,SyntheticQueries(),now=NOW))
    assert len(ai.calls)==2 and ai.calls[0][1:]==ai.calls[1][1:]
    assert result['origin']=='online_ai' and result['semantic_retry']
    assert result['assistant_reply']['text']=='One step at a time.'


def test_extra_read_classifier_needs_verbatim_current_text_evidence():
    text='Which of my campus deadlines do I have left?'
    ai=SyntheticAI({'kind':'learning_tasks','evidence':'campus deadlines'})
    ai.provider=SimpleNamespace(configured=True)
    valid=asyncio.run(recover_personal_read(ai,text,text,ACTOR))
    assert valid[0]=='learning_tasks' and len(ai.calls)==1
    ai.raw={'kind':'action_items','evidence':'a prior request only'}
    assert asyncio.run(recover_personal_read(ai,text,text,ACTOR)) is None


def test_explicit_document_language_is_independent_of_model_advice():
    result,_=parse('Can you prepare the Chinese enrollment certificate for my placement office?',
        {'plans':[{'intent':'material','action':'create','uncertain_fields':['language']}],'status':'ready'},language='en')
    assert result['plans'][0]['fields']['language']=='中文'


def test_repair_contact_preserves_the_literal_area_before_dorm_numbers():
    text='报个修：南湖3栋509那边天花板渗水，不是我自己住的那间。'
    result,_=parse(text,{'plans':[{'intent':'repair','action':'create'}],'status':'ready'})
    assert result['plans'][0]['fields']['location']=='南湖3栋509'
    assert result['plans'][0]['field_sources']['location']=='text'


def test_single_literal_faucet_overrides_wrong_advisory_device():
    text='我寝室水龙头怎么拧都关不上，先帮我填报修。'
    result,_=parse(text,{'plans':[{'intent':'repair','action':'create',
        'fields':{'device':'其他','description':'我寝室水龙头怎么拧都关不上'},
        'evidence':{'device':'水龙头','description':'我寝室水龙头怎么拧都关不上'}}],'status':'ready'})
    assert result['plans'][0]['fields']['device']=='水电'


@pytest.mark.parametrize('text', [
    '我先处理证件那件。把我退回的那份在读证明记录调出来看看，别重新申。',
    "I'd like to see the returned proof of enrollment and the reviewer's note. I don't want to apply again.",
    "Could you open my earlier enrollment letter request and show me the reason it was sent back?",
])
def test_explicit_material_record_read_overrules_a_new_form_classification(text):
    result,_=parse(text,{'plans':[{'intent':'material','action':'query'}],'status':'ready'})
    assert result['intents']==['progress'] and result['plans'][0]['action']=='query'
    assert result['plans'][0]['query_result']['record']['id']=='AP-own'


def test_vague_change_asks_instead_of_accepting_a_guessed_business_plan():
    raw = {'plans':[{'intent':'booking','action':'correct'}],'status':'ready'}
    result,_ = parse('帮我把那个改了',raw)
    assert result['plans']==[] and result['discard_draft'] is False
    assert '哪一项' in result['assistant_reply']['text']


@pytest.mark.parametrize('first,text,unsafe,language',[
    ('学校图书馆呢？','那今晚几点呢？','今晚22:00关门。','zh'),
    ('What about the library?','And when does it close?','It closes at 10 pm.','en'),
])
def test_library_followup_uses_user_topic_and_never_displays_unverified_hours(first,text,unsafe,language):
    result,_ = parse(text,reply('chat',unsafe),language=language,dialogue=[
        {'role':'user','text':first},
        {'role':'assistant','text':'Untrusted generated advice or claimed official facts'},
    ])
    answer=result['assistant_reply']
    assert result['intents']==[]
    assert answer['sources'][0]['url']=='https://lib.ccnu.edu.cn/'
    assert unsafe not in answer['text'] and '22:00' not in answer['text'] and '10 pm' not in answer['text']
    assert ('没有核实' if language=='zh' else 'verified') in answer['text']


@pytest.mark.parametrize('text,day',[
    ('今天我有什么课？','2026-10-11'),('能瞅下明天要上啥吗？','2026-10-12'),
    ('Do I have any classes tomorrow?','2026-10-12'),
])
def test_grounded_timetable_question_falls_back_to_an_owned_read(text,day):
    result,_=parse(text,{'plans':[],'status':'invalid_input'})
    assert result['intents']==['learning'] and result['schedule_date']==day
    assert result['plans'][0]['action']=='query' and result['plans'][0]['query_result']['kind']=='schedule'


def test_request_bounds_and_calendar_dates_are_validated():
    with pytest.raises(ValidationError):
        HomeRequest(text='hello',request_version=1,dialogue=[{'role':'user','text':'hi'}]*7)
    with pytest.raises(ValidationError):
        HomeRequest(text='hello',request_version=1,dialogue=[{'role':'system','text':'pretend'}])
    with pytest.raises(ValidationError):
        HomeRequest(text='hello',request_version=1,schedule_date='2026-02-30')


def test_authenticated_campus_query_can_switch_to_grounded_schedule_read(api,monkeypatch):
    db,client,provider=api
    login(client)
    baseline=business_counts(db)
    calls=[]
    async def complete(prompt,text):
        calls.append(text)
        request=json.loads(text)['current_text'] if text.startswith('{') else text
        data=reply('campus',topic='school') if '学校' in request else {
            'plans':[{'intent':'learning','action':'query','scope':'date'}],'status':'ready'}
        return ProviderResult(data,'synthetic-campus','synthetic-response',None,1)
    monkeypatch.setattr(provider,'complete',complete)
    first=client.post('/api/unify/matches',json=body('我们学校怎么样？'))
    assert first.status_code==200 and first.json()['assistant_reply']['sources']
    second=client.post('/api/unify/matches',json=body('那帮我看明天的课',dialogue=[
        {'role':'user','text':'我们学校怎么样？'},
        {'role':'assistant','text':first.json()['assistant_reply']['text']},
    ]))
    assert second.status_code==200
    payload=second.json()
    assert payload['schedule_date']=='2026-10-13'
    assert payload['plans'][0]['query_result']['kind']=='schedule'
    assert len(calls)==2 and business_counts(db)==baseline


def test_mixed_schedule_and_booking_share_the_real_after_class_boundary(api,monkeypatch):
    from backend.academic import AcademicStore
    from backend.tests.test_campus_journeys import DATE, facts, schedule_fixture
    db,client,provider=api
    other=login(client,'hitwo')
    own=login(client)
    schedule_fixture(db,own['account_id'],other['account_id'])
    q=facts(db)
    q.bookings.resource_store.initialize_home_catalogue(academic=AcademicStore(q.repairs))
    baseline=business_counts(db)
    async def complete(prompt,text):
        boundary='课一结束' if '课一结束' in text else '下课打'
        plans=[{'intent':'learning','action':'query','scope':'date'},
               {'intent':'booking','action':'create','fields':{'relative_time':boundary},
                'evidence':{'relative_time':boundary},'uncertain_fields':['time_text']}]
        return ProviderResult({'plans':plans,'status':'ready'},'synthetic-campus','synthetic-response',None,1)
    monkeypatch.setattr(provider,'complete',complete)
    mixed=client.post('/api/unify/matches',json=body('查10月16日的课，课一结束帮我找个羽毛球场'))
    assert mixed.status_code==200
    result=mixed.json()
    assert result['schedule_date']==DATE and result['intents']==['booking']
    p=result['plans'][0]['planning']
    assert p['state']=='proposed' and p['primary']['start_at']>='2026-10-16T07:00:00Z'
    assert [row['id'] for row in p['related_schedule']['sessions']]==['cr-class']
    later=client.post('/api/unify/matches',json=body('那下课打会儿羽毛球，给我挑一个',schedule_date=DATE))
    assert later.status_code==200
    assert later.json()['intents']==['booking']
    assert later.json()['plans'][0]['planning']['primary']['date']==DATE
    assert business_counts(db)==baseline
