"""Owner-scoped CR-03/04/07/08/09 checks on isolated SQLite; no provider calls."""
import asyncio
from datetime import timedelta
import sqlite3

from backend.academic import AcademicStore
from backend.administration import AdministrationStore, ApplicationCreate, ApplicationReview
from backend.assessment import AssessmentStore, RequestKey, VersionRequest
from backend.booking import BookingStore, utc_text
from backend.home_journeys import after_class_requested, explicit_class_listing, instant, journey_kind, journey_query
from backend.home_intent import HomeRequest, build_home_plan
from backend.learning import LearningStore
from backend.store import RepairStore
from backend.tests.test_assessment import definition
from backend.tests.test_home_runtime_integration import NOW, api, business_counts, login
from backend.tests.test_home_semantics import SyntheticAI, raw
from backend.unify import UnifiedQueries


DATE = '2026-10-16'
DAY = '10月16日'


def facts(path):
    store=RepairStore(path)
    bookings=BookingStore(store,clock=lambda:NOW)
    return UnifiedQueries(store,bookings,LearningStore(store,clock=lambda:NOW),
        AdministrationStore(store),AssessmentStore(store,clock=lambda:NOW))


def schedule_fixture(path, own, other):
    with sqlite3.connect(path) as db:
        for account,course,name,lesson,begin,end in (
            (own,'cr-own','合成本人课程','cr-class','2026-10-16T06:00:00Z','2026-10-16T07:00:00Z'),
            (other,'cr-other','他人不可见课程','cr-hidden','2026-10-16T08:00:00Z','2026-10-16T11:00:00Z'),
        ):
            db.execute('UPDATE account_profiles SET class_id=NULL WHERE account_id=?',(account,))
            db.execute('DELETE FROM learning_enrollments WHERE student_id=?',(account,))
            db.execute('INSERT INTO learning_courses VALUES (?,?,?,?,?,?)',(course,name,course,'合成课程','',''))
            db.execute('INSERT INTO learning_enrollments VALUES (?,?)',(account,course))
            db.execute('INSERT INTO learning_sessions VALUES (?,?,?,?,?)',(lesson,course,begin,end,'合成教室'))


def test_after_class_and_confirmed_personal_booking_filter_manual_replans(api):
    path, client, replay=api
    other=login(client,'hitwo')
    own=login(client)
    schedule_fixture(path,own['account_id'],other['account_id'])
    queries=facts(path)
    queries.bookings.resource_store.initialize_home_catalogue(academic=AcademicStore(queries.repairs))
    goal={'date':DATE,'resource_kind':'badminton','after_class':True}
    before=business_counts(path)
    first=client.post('/api/booking-plans',json={'constraints':goal}).json()['planning']
    assert first['state']=='proposed',first
    assert first['schedule_anchor']['end_at']=='2026-10-16T07:00:00Z'
    assert [x['id'] for x in first['related_schedule']['sessions']]==['cr-class']
    assert first['primary']['start_at']=='2026-10-16T07:00:00Z'
    assert before==business_counts(path)
    # Already booked at 15:00 on one court; all other courts at that hour are
    # now personal conflicts, even though many are venue-available.
    choice=first['primary']
    saved=client.post('/api/bookings',json={'request_id':'cr-personal-booking',
        'resource_id':choice['resource_id'],'start_at':choice['start_at']})
    assert saved.status_code==201,saved.text
    second=client.post('/api/booking-plans',json={'constraints':goal}).json()['planning']
    assert second['primary']['start_at']=='2026-10-16T08:00:00Z'
    conflict=client.post('/api/booking-plans',json={'constraints':{
        **goal,'start_at':choice['start_at']}}).json()['planning']
    assert conflict['state']=='conflict' and conflict['reason']=='personal_schedule_conflict'
    assert conflict['primary'] is None and all(x['start_at']!=choice['start_at'] for x in conflict['alternatives'])
    early=client.post('/api/booking-plans',json={'constraints':{
        **goal,'start_at':'2026-10-16T06:00:00Z'}}).json()['planning']
    assert early['reason']=='before_class_end' and early['primary'] is None
    absent=client.post('/api/booking-plans',json={'constraints':{
        **goal,'date':'2026-10-17'}}).json()['planning']
    assert absent['reason']=='after_class_no_course' and absent['related_schedule']['sessions']==[]
    named=client.post('/api/booking-plans',json={'constraints':{
        **goal,'after_class_course':'他人不可见课程'}}).json()['planning']
    assert named['reason']=='after_class_course_not_found' and named['primary'] is None
    assert client.post('/api/bookings/'+saved.json()['id']+'/cancel',json={}).status_code==200
    freed=client.post('/api/booking-plans',json={'constraints':goal}).json()['planning']
    assert freed['primary']['start_at']==choice['start_at'] and replay.calls==[]


def test_agenda_availability_and_next_actions_use_owned_records_and_real_status(api):
    path, client, replay=api
    other=login(client,'hitwo')
    own=login(client)
    schedule_fixture(path,own['account_id'],other['account_id'])
    queries=facts(path)
    queries.bookings.resource_store.initialize_home_catalogue(academic=AcademicStore(queries.repairs))
    courts=[r['id'] for r in queries.bookings.resources() if r['kind']=='badminton' and r['active']]
    from backend.booking import BookingCreate
    ours,_=queries.bookings.create(BookingCreate(request_id='cr-owned-booking',
        resource_id=courts[0],start_at='2026-10-16T08:00:00Z'),own['id'])
    queries.bookings.create(BookingCreate(request_id='cr-other-booking',
        resource_id=courts[1],start_at='2026-10-16T10:00:00Z'),other['id'])
    material,_=queries.administration.create(ApplicationCreate(request_id='cr-material-test',
        material='在读证明',language='中文',purpose='合成验收'),own)
    reviewer=login(client,'histaff')
    # Workflow permission is handled by the HTTP route; store review uses the
    # authenticated Staff role and exact expected version/status.
    queries.administration.review(material['id'],ApplicationReview(expected_version=1,
        expected_status='review',status='returned',note='补充信息'),reviewer)
    reviewing,_=queries.administration.create(ApplicationCreate(request_id='cr-material-reviewing',
        material='成绩单',language='中文',purpose='合成审核'),own)
    before=business_counts(path)
    agenda=journey_query(DAY+'我有哪些安排',queries,own,NOW)
    assert [x['id'] for x in agenda['items']]==['cr-class',ours['id']]
    combined=journey_query('把我'+DAY+'的课跟已经定下来的活动放到一个时间表，我只看一眼。',queries,own,NOW)
    assert combined['kind']=='agenda'
    assert [x['id'] for x in combined['items']]==['cr-class',ours['id']]
    availability=journey_query(DAY+'下午什么时候有空？',queries,own,NOW)
    assert [(x['start_at'],x['end_at']) for x in availability['free_intervals']]==[
        ('2026-10-16T04:00:00Z','2026-10-16T06:00:00Z'),
        ('2026-10-16T07:00:00Z','2026-10-16T08:00:00Z'),
        ('2026-10-16T09:00:00Z','2026-10-16T10:00:00Z')]
    chat=SyntheticAI({'plans':[],'status':'ready','dialogue_reply':{'kind':'chat','text':'我来看看。'}})
    english_agenda=asyncio.run(build_home_plan(HomeRequest(
        text='Can you lay out my whole day tomorrow in time order? Put my classes and the reservation I already made on the same timeline.',
        language='en',request_version=2),chat,own,queries,NOW+timedelta(days=3)))['query_result']
    assert english_agenda['kind']=='agenda' and english_agenda['start_date']==DATE
    assert [row['id'] for row in english_agenda['items']]==['cr-class',ours['id']]
    agenda_shift=asyncio.run(build_home_plan(HomeRequest(
        text='再给我换成明天的行程，已经约定的活动也合到一起。',
        schedule_date='2026-10-15',request_version=3),SyntheticAI(raw('booking',action='correct')),
        own,queries,NOW+timedelta(days=3)))
    assert agenda_shift['plans']==[] and agenda_shift['query_result']['kind']=='agenda'
    assert agenda_shift['schedule_date']==DATE
    assert [row['id'] for row in agenda_shift['query_result']['items']]==['cr-class',ours['id']]
    english_agenda=asyncio.run(build_home_plan(HomeRequest(
        text='What have I already got lined up for tomorrow? Put both my classes and confirmed bookings on one agenda.',
        language='en',request_version=2),chat,own,queries,NOW+timedelta(days=3)))['query_result']
    assert english_agenda['kind']=='agenda' and english_agenda['start_date']==DATE
    assert [row['id'] for row in english_agenda['items']]==['cr-class',ours['id']]
    gaps=asyncio.run(build_home_plan(HomeRequest(
        text='好。周五下午要跟人碰个面，先算算我除了课和已有的预约还空几段。',
        request_version=2),chat,own,queries,NOW))['query_result']
    assert gaps['kind']=='availability' and gaps['start_date']==DATE and gaps['day_part']=='afternoon'
    assert gaps['free_intervals']==availability['free_intervals']
    english=asyncio.run(build_home_plan(HomeRequest(
        text="Can you tell me when I have a gap on Friday afternoon, taking both classes and existing reservations into account? I'm only checking.",
        request_version=2,language='en'),chat,own,queries,NOW))['query_result']
    assert english['kind']=='availability' and english['start_date']==DATE and english['day_part']=='afternoon'
    assert english['free_intervals']==availability['free_intervals']
    sunday=journey_query('When do I have a free period on Sunday afternoon?',queries,own,NOW)
    assert sunday['start_date']=='2026-10-18' and sunday['day_part']=='afternoon'
    timetable=asyncio.run(build_home_plan(HomeRequest(text='今天上午学校给我排了什么课？',
        request_version=2),SyntheticAI({'plans':[],'status':'ready','journey':'agenda'}),own,queries,NOW))
    assert 'query_result' not in timetable
    assert timetable['plans'][0]['query_result']['kind']=='schedule'
    for weekday,day,sessions in (('周五',DATE,['cr-class']),('周日','2026-10-18',[])):
        timetable=asyncio.run(build_home_plan(HomeRequest(text=f'我{weekday}要上的那几门，按上课时间给我列下。',
            request_version=2),SyntheticAI({'plans':[],'status':'ready','journey':'agenda'}),own,queries,NOW))
        schedule=timetable['plans'][0]['query_result']
        assert schedule['kind']=='schedule' and timetable['schedule_date']==day
        assert [row['id'] for row in schedule['sessions']]==sessions
    for text,clock in (
        ('我今天的课都是什么时候？列下我的课表就行。',NOW+timedelta(days=4)),
        ('先调出我明天的课表，预约暂时不用列。',NOW+timedelta(days=3)),
        ('先调出我明天的课表，不用列我的预约。',NOW+timedelta(days=3)),
        ('先调出我明天的课表，不要把我的预约加进来。',NOW+timedelta(days=3)),
        ("Show my timetable tomorrow. Don't include my bookings.",NOW+timedelta(days=3)),
    ):
        timetable=asyncio.run(build_home_plan(HomeRequest(text=text,request_version=3),
            SyntheticAI({'plans':[],'status':'ready','journey':'agenda'}),own,queries,clock))
        assert 'query_result' not in timetable
        assert timetable['schedule_date']==DATE
        schedule=timetable['plans'][0]['query_result']
        assert schedule['kind']=='schedule' and [row['id'] for row in schedule['sessions']]==['cr-class']
        for addition in (
            '那把那天已经订好的也加进来，和课程合在一个日程里。',
            "Now include the things I've booked that day as well, so I can see my whole agenda.",
        ):
            merged=asyncio.run(build_home_plan(HomeRequest(text=addition,request_version=4,
                schedule_date=timetable['schedule_date']),SyntheticAI(raw('booking',action='query')),
                own,queries,NOW))['query_result']
            assert merged['kind']=='agenda' and merged['start_date']==DATE
            assert [row['id'] for row in merged['items']]==['cr-class',ours['id']]
    prior=asyncio.run(build_home_plan(HomeRequest(text='我周五都排了啥来着？已经约好的也一起列出来。',
        request_version=2),chat,own,queries,NOW))
    assert prior['query_result']['kind']=='agenda' and prior['schedule_date']==DATE
    assert [row['id'] for row in prior['query_result']['items']]==['cr-class',ours['id']]
    follow=asyncio.run(build_home_plan(HomeRequest(text='那只看下午，哪会儿没被这些事占上？',
        request_version=3,schedule_date=prior['schedule_date']),chat,own,queries,NOW))['query_result']
    assert follow['kind']=='availability' and follow['start_date']==DATE
    assert follow['free_intervals']==availability['free_intervals']
    follow=asyncio.run(build_home_plan(HomeRequest(text='下午呢，课程和已经订的都扣掉以后，我还剩哪些空档？',
        request_version=3,schedule_date=prior['schedule_date']),chat,own,queries,NOW))['query_result']
    assert follow['kind']=='availability' and follow['start_date']==DATE and follow['day_part']=='afternoon'
    assert follow['free_intervals']==availability['free_intervals']
    actions=journey_query('有什么要我处理？',queries,own,NOW)
    assert {x['action'] for x in actions['items']} >= {'resubmit_material','view_booking'}
    assert all(x['kind'] not in ('repair','class') for x in actions['items'])
    for text in ('学校这边有啥事等我本人补材料或者动手办？',
                 '那些还需要我自己做什么？','有哪个申请得我本人补充？',
                 '这几天我得亲自处理什么校内事项？已经在别人那儿审核的就先不用我管。',
                 '有没有卡在我这儿、要我补交东西的校内事项？给我个清单。',
                 '有我必须自己补完再交的校内事项吗？退回来的先给我标出来。',
                 'Do I have any campus paperwork waiting for me to do something? Show me whatever was sent back.',
                 'Is anything on my side waiting for action, like campus paperwork I need to fix or send back?'):
        chat=SyntheticAI({'plans':[],'status':'ready',
            'dialogue_reply':{'kind':'chat','text':'请打开校园服务看看。'}})
        found=asyncio.run(build_home_plan(HomeRequest(text=text,request_version=3,
            dialogue=[{'role':'user','text':'想看看我的校园事务有哪些'}]),
            chat,own,queries,NOW))
        assert found['query_result']['kind']=='action_items'
        ids={item['id'] for item in found['query_result']['items']}
        assert material['id'] in ids and reviewing['id'] not in ids
    assert before==business_counts(path) and replay.calls==[]
    with sqlite3.connect(path) as db:
        db.execute('INSERT INTO learning_sessions VALUES (?,?,?,?,?)',
            ('cr-noon-class','cr-own','2026-10-16T04:00:00Z','2026-10-16T05:30:00Z','合成教室'))
    hour_free=asyncio.run(build_home_plan(HomeRequest(
        text="Do I have an hour free after lunch tomorrow? Check my classes and the court I already reserved. I'm just asking about my time.",
        language='en',request_version=4),chat,own,queries,NOW+timedelta(days=3)))['query_result']
    assert hour_free['kind']=='availability' and hour_free['start_date']==DATE and hour_free['day_part']=='afternoon'
    assert hour_free['free_intervals']==availability['free_intervals'][1:]


def test_learning_deadlines_combine_active_effective_quiz_and_pending_assignment(api):
    path,client,_=api
    staff=login(client,'hiadmin')
    other=login(client,'hitwo')
    own=login(client)
    queries=facts(path)
    with sqlite3.connect(path) as db:
        for identifier,offset in (('cr-sooner',1),('cr-due',2),('cr-later',8),('cr-cutoff',9),('cr-expired',-1)):
            db.execute('INSERT INTO learning_assignments VALUES (?,?,?,?,?)',
                (identifier,'CSIT881',identifier,'合成题',utc_text(NOW+timedelta(days=offset))))
    quiz,_=queries.assessments.create(definition(title='CR本班测验',class_ids=['DEMO-2026-CS-1']),staff)
    quiz=queries.assessments.publication(quiz['id'],VersionRequest(expected_version=quiz['edit_version']),staff)
    attempt,_=queries.assessments.start(quiz['id'],RequestKey(request_id='cr-assessment-start'),own)
    before=business_counts(path)
    result=journey_query('我最近有什么要交的？',queries,own,NOW)
    ids={row['id']:row for row in result['items']}
    assert ids['cr-due']['action']=='submit_assignment'
    assert ids[quiz['id']]['due_at']==attempt['effective_deadline']
    assert ids[quiz['id']]['action']=='resume_assessment'
    assert 'cr-later' not in ids and 'cr-expired' not in ids
    assert [instant(x['due_at']) for x in result['items']]==sorted(instant(x['due_at']) for x in result['items'])
    assert quiz['id'] not in {x['id'] for x in journey_query('我最近有什么要交的？',queries,other,NOW)['items']}
    for text in ('What assignments or quizzes are due in the next week?',
                 'Can you see what I still owe for my classes in the next seven days—homework and quizzes both?',
                 'Which coursework and assessments are outstanding over the coming week?',
                 "I'm not asking you to turn anything in. Just show the coursework and tests I still need to finish this coming week.",
                 '再看看还有啥作业或测验要完成',
                 '快到期的课业帮我捋一下，要交的和还得做的小测都放一块儿看。'):
        chat=SyntheticAI({'plans':[],'status':'ready',
            'dialogue_reply':{'kind':'chat','text':'Please check your student portal.'}})
        found=asyncio.run(build_home_plan(HomeRequest(text=text,language='en',request_version=4),
            chat,own,queries,NOW))['query_result']
        assert found['kind']=='learning_tasks'
        assert found['start_date']=='2026-10-12' and found['end_date']=='2026-10-18'
        assert {'cr-due',quiz['id']} <= {item['id'] for item in found['items']}
    for text in ('把我接下来一周要交的作业和要做的测验列出来',
                 '快到截止的学习任务我还没做哪些？要交的作业、要做的测验都帮我挑出来。',
                 'Can you pull together my unfinished homework and quizzes, the ones due in the next week? I just need a list.'):
        wrong_submit=SyntheticAI(raw('learning',action='submit'))
        found=asyncio.run(build_home_plan(HomeRequest(text=text,request_version=5),wrong_submit,own,queries,NOW))
        assert found['plans']==[] and found['query_result']['kind']=='learning_tasks'
        assert {'cr-due',quiz['id']} <= {item['id'] for item in found['query_result']['items']}
    cases=(
        ("What's left for me to finish for class before Wednesday? Please include both homework and short tests.",
         '2026-10-13',{'cr-sooner'}),
        ('Show pending assignments and quizzes due before Wednesday in one list.',
         '2026-10-13',{'cr-sooner'}),
        ("I'm making a study plan for the next few days. Which assignments and quizzes on my account haven't been done yet?",
         '2026-10-14',{'cr-sooner','cr-due'}),
    )
    for text,end,assignments in cases:
        chat=SyntheticAI({'plans':[],'status':'ready',
            'dialogue_reply':{'kind':'chat','text':'Please check your student portal.'}})
        found=asyncio.run(build_home_plan(HomeRequest(text=text,language='en',request_version=4),
            chat,own,queries,NOW))['query_result']
        assert found['kind']=='learning_tasks' and found['end_date']==end
        assert {row['id'] for row in found['items'] if row['id'].startswith('cr-')}==assignments
        assert quiz['id'] in {row['id'] for row in found['items']}
    saturday=journey_query('Show pending assignments and quizzes due before Wednesday in one list.',
        queries,own,NOW+timedelta(days=5))
    assert saturday['start_date']=='2026-10-17' and saturday['end_date']=='2026-10-20'
    assert {row['id'] for row in saturday['items'] if row['id'].startswith('cr-')}=={'cr-later'}
    rest=journey_query('我怕漏ddl，给我过一遍这周往后没弄完的课业，作业、小测都算。',
        queries,own,NOW+timedelta(days=1))
    assert rest['kind']=='learning_tasks' and rest['start_date']=='2026-10-13' and rest['end_date']=='2026-10-19'
    assert 'cr-due' in {item['id'] for item in rest['items']}
    assert before==business_counts(path)


def test_read_grammar_does_not_turn_mutation_or_plain_record_listing_into_todos():
    for text in ('Submit my homework now','我的校园事务有哪些',
                 '作业答案写成What assignments are due this week?',
                 "Don't submit it yet. Submit the coursework I still need to finish.",
                 'Submit my homework. Which coursework is left to complete?',
                 '帮我查羽毛球场明天下午还有哪些空档',
                 '下周把作业交了'):
        assert journey_kind(text) is None
    assert explicit_class_listing('我周日要上的那几门，按上课时间给我列下。')
    assert not explicit_class_listing('按上课时间列一下课程和预约')
    assert not explicit_class_listing('按上课时间列一下作业')
    assert not explicit_class_listing('列出我明天的课表和已有预约')
    for text in (
        '换成查看今天课表并申请在读证明',
        '先调出明天的课表，再准备一个厕所报修单',
        '查看今天课表和未完成的测验',
        'Show my timetable and prepare a proof of enrollment application.',
        'List my class schedule and upcoming assignments.',
    ):
        assert not explicit_class_listing(text)
    assert after_class_requested('等这天上完了，给我挑个能打羽毛球的场地吧。')


def test_one_turn_compound_and_followup_share_own_grounded_schedule(api):
    path,client,_=api
    other=login(client,'hitwo')
    own=login(client)
    schedule_fixture(path,own['account_id'],other['account_id'])
    queries=facts(path)
    queries.bookings.resource_store.initialize_home_catalogue(academic=AcademicStore(queries.repairs))
    learning=raw('learning',action='query',scope='date')['plans'][0]
    booking=raw('booking',{'resource_kind':'badminton'},evidence={'resource_kind':'羽毛球场'})['plans'][0]
    before=business_counts(path)
    for suffix,day,state in ((DAY,DATE,'proposed'),('10月17日','2026-10-17','needs_clarification')):
        ai=SyntheticAI({'plans':[learning,booking],'status':'ready'})
        result=asyncio.run(build_home_plan(HomeRequest(text=f'看看{suffix}的课，顺便下课后订羽毛球场',
            request_version=1),ai,own,queries,NOW))
        assert result['origin']=='replay'
        assert result['intents']==['booking']
        assert result['schedule_date']==day
        plan=result['plans'][0]['planning']
        assert plan['state']==state
        assert plan['related_schedule']['start_date']==day
        assert all(x['id']!='cr-hidden' for x in plan['related_schedule']['sessions'])
        if state=='needs_clarification':
            assert plan['reason']=='after_class_no_course' and plan['primary'] is None
    for text,evidence in (('下课后帮我约个羽毛球场','羽毛球场'),
                          ('那下课打会儿羽毛球，给我挑一个，尽早去。','羽毛球'),
                          ('课一散就帮我找个羽毛球场','羽毛球场'),
                          ("Could you find me a badminton court once I'm out of class?",'badminton court'),
                          ('Then find me a badminton court after class as early as possible.','badminton court'),
                          ('等这天上完了，给我挑个能打羽毛球的场地吧。','羽毛球')):
        supplied=raw('booking',{'resource_kind':'badminton'},evidence={'resource_kind':evidence})
        if '尽早' in text or 'as early as possible' in text:
            supplied['plans'][0]['uncertain_fields']=['date_text','time_preference']
        ai=SyntheticAI(supplied)
        follow=asyncio.run(build_home_plan(HomeRequest(text=text,request_version=2,
            schedule_date=DATE),ai,own,queries,NOW))
        plan=follow['plans'][0]['planning']
        assert plan['primary']['date']==DATE and plan['primary']['start_at']=='2026-10-16T07:00:00Z'
    for text in ('下周挑一天下课后帮我尽早找个羽毛球场。','下周下课后最早的羽毛球场，帮我找一个。',
                 'Find a badminton court after class next week.'):
        ambiguous=asyncio.run(build_home_plan(HomeRequest(text=text,request_version=2,
            schedule_date=DATE),SyntheticAI({'plans':[],'status':'ready'}),own,queries,NOW))
        plan=ambiguous['plans'][0]['planning']
        assert plan['state']=='needs_clarification' and plan['primary'] is None
        assert 'date' not in plan['constraints']
    colloquial=asyncio.run(build_home_plan(HomeRequest(
        text='明天的课程帮我列一下，散课以后再挑个能打羽毛球的场子，我先核对。',
        request_version=3),SyntheticAI({'plans':[],'status':'ready','journey':'agenda'}),
        own,queries,NOW+timedelta(days=3)))
    plan=colloquial['plans'][0]['planning']
    assert plan['related_schedule']['start_date']==DATE
    assert plan['schedule_anchor']['end_at']=='2026-10-16T07:00:00Z'
    assert plan['primary']['start_at']=='2026-10-16T07:00:00Z'
    assert before==business_counts(path)
    from backend.booking import BookingCreate
    courts=[row for row in queries.bookings.resources() if row['kind']=='badminton' and row['active']]
    queries.bookings.create(BookingCreate(request_id='cr-after-lecture-hold',
        resource_id=courts[0]['id'],start_at='2026-10-16T07:00:00Z'),own['id'])
    before=business_counts(path)
    lecture=asyncio.run(build_home_plan(HomeRequest(
        text="Tomorrow I'd like a badminton court for when my last lecture finishes. Any court is fine, but work around my other booking.",
        language='en',request_version=4),SyntheticAI(raw('booking',{'resource_kind':'badminton'},
            evidence={'resource_kind':'badminton court'})),own,queries,NOW+timedelta(days=3)))
    plan=lecture['plans'][0]['planning']
    assert plan['schedule_anchor']['end_at']=='2026-10-16T07:00:00Z'
    assert plan['primary']['start_at']=='2026-10-16T08:00:00Z'
    assert before==business_counts(path)


def test_colloquial_date_and_period_remain_hard_constraints(api):
    path,client,_=api
    other=login(client,'hitwo')
    own=login(client)
    schedule_fixture(path,own['account_id'],other['account_id'])
    queries=facts(path)
    queries.bookings.resource_store.initialize_home_catalogue(academic=AcademicStore(queries.repairs))
    before=business_counts(path)
    ai=SyntheticAI(raw('booking',{'resource_kind':'badminton'},action='query',
        scope='available',evidence={'resource_kind':'羽毛球'}))
    result=asyncio.run(build_home_plan(HomeRequest(text='球场明儿上午还有位么，羽毛球的',
        request_version=1),ai,own,queries,NOW))
    planning=result['plans'][0]['planning']
    assert planning['constraints']['date']=='2026-10-13'
    assert planning['constraints']['day_parts']==['morning']
    assert planning['primary']['date']=='2026-10-13'
    assert instant(planning['primary']['start_at']).hour==8
    assert before==business_counts(path)
