"""Authenticated HI routing on real API/SQLite, with synthetic replay only.

No private configuration, supplier network, existing accounts or live database is
read. Replay evidence is deliberately labelled replay, never online quality.
"""
from datetime import datetime, timezone
import sqlite3

import httpx
import pytest
from fastapi.testclient import TestClient

from backend.app import create_app
from backend.auth import AUTH_COOKIE
from backend.auth_config import AuthSettings
from backend.online_runtime import make_online_runtime
from backend.repair_ai import ProviderResult, RepairParser
from backend.tests.test_assessment import definition


NOW=datetime(2026,10,12,3,tzinfo=timezone.utc)
PASSWORD='HI-runtime-synthetic-only-2026!'
TABLES=('bookings','repairs','repair_history','administration_applications',
        'administration_requests','learning_submissions','assessment_attempts','assessment_start_requests')


class ConfiguredReplay:
    configured=True
    origin='replay'
    name='synthetic-configured-replay'

    def __init__(self): self.calls=[]

    async def complete(self,prompt,text):
        self.calls.append(('home',prompt,text))
        if '测验' in text:
            plan={'intent':'assessment','action':'start','scope':'all','fields':{},'evidence':{},'uncertain_fields':[]}
            if 'HI集成测验' in text:
                plan['fields']={'assessment_name':'HI集成测验'}
                plan['evidence']={'assessment_name':'HI集成测验'}
        else:
            plan={'intent':'repair','action':'create','scope':'detail',
                  'fields':{'device':'其他','description':'马桶堵了'},
                  'evidence':{'device':'马桶','description':'马桶堵了'},'uncertain_fields':[]}
        return ProviderResult({'plans':[plan],'status':'ready','discard_draft':False},
                              'synthetic-runtime-replay','synthetic-response',None,1)

    async def extract(self,text):
        self.calls.append(('repair',None,text))
        return ProviderResult({'device':'其他','description':'马桶堵了','location':None,
            'missing_fields':['location'],'uncertain_fields':[],'status':'needs_review'},
            'synthetic-runtime-repair','synthetic-repair-response',None,1)


def settings():
    return AuthSettings(bootstrap_development_accounts=True,academic_admin_usernames=['hiadmin'],
        accounts=[dict(username=name,display_name=name,role=role,password=PASSWORD)
                  for name,role in [('hione','student'),('hitwo','student'),('hiadmin','staff'),('histaff','staff')]])


def login(client,name='hione'):
    response=client.post('/api/auth/login',json={'username':name,'password':PASSWORD},headers={'X-SmartCampus-Client':'web'})
    assert response.status_code==200,response.text
    client.headers['X-CSRF-Token']=response.json()['csrf_token']
    return response.json()


def body(text='寝室马桶堵了',**extra):
    return {'text':text,'request_version':7,**extra}


def business_counts(path):
    with sqlite3.connect(path) as db:
        return {table:db.execute(f'SELECT COUNT(*) FROM {table}').fetchone()[0] for table in TABLES}


@pytest.fixture
def api(tmp_path):
    path=tmp_path/'hi-runtime.sqlite3'
    replay=ConfiguredReplay()
    app=create_app(path,testing=True,auth_settings=settings(),repair_parser=RepairParser(replay,per_minute=100),
        entry_provider=replay,learning_clock=lambda:NOW,booking_clock=lambda:NOW)
    with sqlite3.connect(path) as db:
        for name,klass in [('hione','DEMO-2026-CS-1'),('hitwo','DEMO-2026-TE')]:
            db.execute('UPDATE account_profiles SET class_id=? WHERE account_id=(SELECT id FROM auth_accounts WHERE username=?)',(klass,name))
    with TestClient(app) as client:
        yield path,client,replay


def save_contacts(client,phone='13800138000',dorm='南4-203'):
    profile=client.get('/api/profile').json()
    response=client.patch('/api/profile',json={'expected_version':profile['version'],'phone':phone,'dorm':dorm})
    assert response.status_code==200,response.text
    return response.json()


def test_configured_assessment_reaches_semantic_provider_and_cannot_start_attempt(api):
    path,client,replay=api
    login(client,'hiadmin')
    created=client.post('/api/academic/assessments',json=definition(title='HI集成测验',class_ids=['DEMO-2026-CS-1']).model_dump())
    assert created.status_code==201,created.text
    quiz=created.json()
    assert client.post(f'/api/academic/assessments/{quiz["id"]}/publish',json={'expected_version':quiz['edit_version']}).status_code==200
    login(client)
    before=business_counts(path)
    result=client.post('/api/unify/matches',json=body('开始《HI集成测验》'))
    assert result.status_code==200,result.text
    value=result.json()
    assert len(replay.calls)==1 and replay.calls[0][0]=='home'
    assert value['origin']=='replay' and value['provider']==replay.name
    assert value['response_id']=='synthetic-response' and value['model']=='synthetic-runtime-replay'
    plan=value['plans'][0]
    assert plan['intent']=='assessment' and plan['fields']=={'assessment_id':quiz['id']}
    assert 'correct_answers' not in result.text and 'reference_answer' not in result.text
    assert business_counts(path)==before
    # Explicit rules remain separate, and may not consume the configured adapter.
    rules=client.post('/api/unify/matches',json=body('开始《HI集成测验》',mode='rules'))
    assert rules.status_code==200 and rules.json()['origin']=='assessment_server_rules'
    assert len(replay.calls)==1 and business_counts(path)==before
    login(client,'hitwo')
    other=client.post('/api/unify/matches',json=body('开始《HI集成测验》'))
    assert other.status_code==200 and other.json()['plans'][0]['candidates']==[]
    assert 'assessment_id' not in other.json()['plans'][0]['fields']


def test_profile_completed_on_server_without_private_contacts_in_model_context(api):
    path,client,replay=api
    login(client);save_contacts(client)
    before=business_counts(path)
    response=client.post('/api/unify/matches',json=body())
    assert response.status_code==200,response.text
    plan=response.json()['plans'][0]
    assert plan['fields']['phone']=='13800138000' and plan['fields']['location']=='南4栋203'
    assert plan['field_sources']['phone']==plan['field_sources']['location']=='profile'
    assert '13800138000' not in str(replay.calls) and '203' not in str(replay.calls)
    assert business_counts(path)==before
    explicit=client.post('/api/unify/matches',json=body('北2-405马桶堵了，电话13900139000'))
    assert explicit.status_code==200,explicit.text
    plan=explicit.json()['plans'][0]
    assert plan['fields']['phone']=='13900139000' and plan['fields']['location']=='北2栋405'
    assert plan['field_sources']['phone']==plan['field_sources']['location']=='text'
    assert all(word not in str(replay.calls) for word in ('13900139000','405'))
    current=client.get('/api/profile').json()
    assert current['phone']=='13800138000' and current['dorm']=='南4-203'
    assert business_counts(path)==before


def test_regular_repair_parse_exposes_contact_sources_and_conflict_not_profile_default(api):
    path,client,replay=api
    login(client);save_contacts(client)
    before=business_counts(path)
    response=client.post('/api/repair-parses',json=body())
    assert response.status_code==200,response.text
    value=response.json()
    assert value['origin']=='replay' and value['provider']==replay.name
    assert value['model']=='synthetic-runtime-repair' and value['response_id']=='synthetic-repair-response'
    assert value['location']=='南4栋203'
    assert value['contact_fields']=={'phone':'13800138000','location':'南4栋203'}
    assert value['field_sources']['phone']==value['field_sources']['location']=='profile'
    assert value['field_sources']['device']==value['field_sources']['description']=='replay'
    assert 'location' not in value['missing_fields']
    explicit=client.post('/api/repair-parses',json=body('北2-405马桶堵了，电话13900139000'))
    assert explicit.status_code==200,explicit.text
    assert explicit.json()['field_sources']['phone']==explicit.json()['field_sources']['location']=='text'
    conflict=client.post('/api/repair-parses',json=body('马桶堵了，电话13800138000或13900139000'))
    assert conflict.status_code==200,conflict.text
    assert 'phone' in conflict.json()['contact_uncertain']
    assert 'phone' not in conflict.json()['contact_fields']
    assert conflict.json()['field_sources']['phone']=='missing'
    assert business_counts(path)==before


def test_permissions_csrf_logout_and_account_switch_do_not_reuse_prior_profile(api):
    path,client,replay=api
    assert client.post('/api/unify/matches',json=body()).status_code==401
    assert client.post('/api/repair-parses',json=body()).status_code==401
    login(client,'histaff')
    assert client.post('/api/unify/matches',json=body()).status_code==403
    assert client.post('/api/repair-parses',json=body()).status_code==403
    assert replay.calls==[]
    login(client);save_contacts(client)
    old_cookie=client.cookies.get(AUTH_COOKIE)
    old_csrf=client.headers.pop('X-CSRF-Token')
    assert client.post('/api/unify/matches',json=body()).status_code==403
    assert replay.calls==[]
    client.headers['X-CSRF-Token']=old_csrf
    assert client.post('/api/auth/logout',json={}).status_code==200
    assert client.post('/api/unify/matches',json=body()).status_code==401
    login(client,'hitwo');save_contacts(client,'13900139000','北2-405')
    response=client.post('/api/unify/matches',json=body())
    assert response.status_code==200,response.text
    fields=response.json()['plans'][0]['fields']
    assert fields['phone']=='13900139000' and fields['location']=='北2栋405'
    assert '13800138000' not in response.text and '南4栋203' not in response.text
    client.cookies.set(AUTH_COOKIE,old_cookie)
    assert client.post('/api/unify/matches',json=body()).status_code==401


@pytest.mark.parametrize('endpoint',['/api/unify/matches','/api/repair-parses'])
def test_budget_exhaustion_stable_api_code_without_provider_call_or_business_write(tmp_path,endpoint):
    config=tmp_path/'ai.yml';config.write_text('ai: {api_key: synthetic-only-no-network, max_tokens: 2048}',encoding='utf-8')
    calls=[]
    runtime=make_online_runtime(config,tmp_path/'meter.sqlite3',environ={'SMARTCAMPUS_AI_REQUEST_LIMIT':'1'},
        transport=httpx.MockTransport(lambda request:calls.append(request)))
    attempt=runtime.ledger.reserve(provider='deepseek',model='deepseek-flash',input_bytes=100,max_output_tokens=2048)
    # A prior unknown attempt stays charged across the route request.
    runtime.ledger.finish(attempt,error=RuntimeError('synthetic failure'))
    path=tmp_path/'api.sqlite3'
    client=TestClient(create_app(path,testing=True,auth_settings=settings(),
        repair_parser=runtime.repair_parser,entry_provider=runtime.entry_provider,learning_clock=lambda:NOW))
    login(client)
    before=business_counts(path)
    response=client.post(endpoint,json=body())
    assert response.status_code==429,response.text
    assert response.json()['code']=='ai.budget_exhausted' and response.json()['params']=={}
    assert response.headers['X-AI-Origin']=='failure' and response.headers['X-AI-Error']=='ai_budget_exhausted'
    assert calls==[] and runtime.ledger.report()['requests']==1
    assert business_counts(path)==before
