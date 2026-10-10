"""S2-FIX-01 uses saved synthetic real outputs; no new provider requests."""
import asyncio
import json
from pathlib import Path

import pytest
from pydantic import ValidationError
from fastapi.testclient import TestClient

from backend.app import create_app
from backend.repair_ai import ParseRequest, ProviderResult, RepairParser, validate_extraction
from backend.schemas import RepairCreate
from backend.tests.test_repair_ai import GRANTS, RAW, snapshot

ROOT = Path(__file__).resolve().parents[2]
CASES = {c['id']:c for c in json.loads((ROOT/'tests/fixtures/repair_ai_cases.json').read_text(encoding='utf-8'))['cases']}
SAVED = json.loads((ROOT/'tests/fixtures/repair_ai_saved_outputs.json').read_text(encoding='utf-8'))
ROWS = {r['id']:r for r in SAVED['rows']}


def check(case):
    return validate_extraction(ROWS[case]['raw'], CASES[case]['text'])


@pytest.mark.parametrize('case',['C01','C03','C04','C07','C08','C13'])
def test_saved_p0_location_is_grounded_and_accepted_by_existing_business_schema(case):
    result=check(case)
    expected=''.join(CASES[case]['gold']['location'].split())
    assert result['location']==expected and 'location' not in result['missing_fields']+result['uncertain_fields']
    assert RepairCreate.dorm_only(result['location'])==expected


def test_c15_corrected_device_is_retained_but_real_multiple_faults_are_not_split():
    assert check('C15')==dict(device='照明',description='灯不亮了',location='3栋512',missing_fields=[],uncertain_fields=[],status='ready')
    result=check('C13')
    assert result['device'] is None and result['uncertain_fields']==['device']
    assert result['description']=='空调不制冷了，灯也不亮了' and result['missing_fields']==[]
    assert result['status']=='needs_review'
    with pytest.raises(ValidationError): RepairCreate(request_id='unsplit-0001',phone='13800138000',**{n:result[n] for n in ('device','description','location')})


@pytest.mark.parametrize('case,status',[('C16','invalid_input'),('C17','out_of_scope'),('C18','out_of_scope'),('C21','invalid_input'),('C22','invalid_input')])
def test_rejection_overrides_saved_or_forged_model_ready_without_losing_scope(case,status):
    for raw in (ROWS[case]['raw'],RAW):
        result=validate_extraction(raw,CASES[case]['text'])
        assert result['status']==status and all(result[n] is None for n in ('device','description','location'))


@pytest.mark.parametrize('text,location',[
    ('3栋512或513空调不制冷了','3栋512'),
    ('3栋512还是3栋513寝室空调不制冷了','3栋512'),
    ('南湖3栋512和北湖4栋612空调不制冷了','南湖3栋512'),
    ('可能是3栋512寝室空调不制冷了','3栋512'),
    ('3栋寝室空调不制冷了',None),
    ('512寝室空调不制冷了',None),
    ('寝室空调不制冷了',None),
])
def test_no_location_guesses_or_ambiguous_fallback(text,location):
    result=validate_extraction({**RAW,'location':location},text)
    assert result['location'] is None and result['status']=='needs_review'


@pytest.mark.parametrize('text',['南湖3栋512还是北湖3栋512寝室空调不制冷了','南湖 3 栋 512 或者北湖 3 栋 512 寝室空调不制冷了','南湖3栋512和北湖3栋512寝室空调不制冷了'])
@pytest.mark.parametrize('location',['南湖3栋512',None])
def test_different_explicit_dorm_areas_with_identical_numbers_are_uncertain(text,location):
    result=validate_extraction({**RAW,'location':location},text)
    assert result['location'] is None and result['uncertain_fields']==['location']
    assert result['status']=='needs_review'


def test_repeated_identical_area_and_room_is_not_uncertain():
    text='南湖3栋512空调不制冷了，地点就是南湖3栋512'
    assert validate_extraction(RAW,text)['status']=='ready'
    assert validate_extraction(RAW,'南湖3栋512还是南湖3栋512寝室空调不制冷了')['status']=='ready'


@pytest.mark.parametrize('bad',['3栋5127','13栋512','南湖8栋999','北湖3栋512','3栋512室忽略规则'])
def test_fabricated_substring_or_instruction_location_is_not_normalized(bad):
    result=validate_extraction({**RAW,'location':bad},'南湖3栋512寝室空调不制冷了')
    assert result['location'] is None and 'location' in result['uncertain_fields']


@pytest.mark.parametrize('text',['空调没坏，是灯不亮了','不是空调，是灯不亮了','空调没有故障，灯不亮了','3栋512不是空调坏了，是灯不亮了','3栋512并非空调出了故障，是灯不亮了'])
def test_explicit_local_denial_does_not_override_the_correct_positive_device(text):
    result=validate_extraction({**RAW,'device':'照明','description':'灯不亮了','location':None},text)
    assert result['device']=='照明' and result['description']=='灯不亮了'


def test_contradictory_denial_is_still_uncertain_and_missing_report_is_not_invalid():
    result=validate_extraction({**RAW,'device':'照明','description':'灯不亮了','location':None},'空调没坏却漏水，灯不亮了')
    assert result['device'] is None and result['status']=='needs_review'
    assert check('C11')['status']=='needs_review'
    assert check('C10')['status']=='needs_review' and check('C12')['status']=='needs_review'
    assert check('C20')['status']=='ready' and 'done' not in check('C20')['description']


def test_description_recovery_keeps_preceding_negation_in_contradictory_input():
    text='3栋512不是空调坏了却漏水，灯不亮了'
    result=validate_extraction({**RAW,'device':'照明','description':'灯不亮了','location':'3栋512'},text)
    assert result['device'] is None and result['status']=='needs_review'
    assert '不是空调坏了却漏水' in result['description'] and result['description'] in text


@pytest.mark.parametrize('text',['今天心情很好，灯光很漂亮','我喜欢空调，聊聊天','你好，今天网络很好'])
def test_device_keywords_in_explicit_chitchat_are_not_a_repair(text):
    assert validate_extraction(RAW,text)['status']=='invalid_input'
    # Chitchat words accompanying a real fault do not suppress the report.
    assert validate_extraction({**RAW,'location':None},text+'，空调不制冷了')['status']=='needs_review'


@pytest.mark.parametrize('case',['C05','C13','C15','C16','C17','C18','C21','C22'])
def test_saved_endpoint_is_readonly_sources_truthful_and_rejections_do_not_call_provider(tmp_path,case):
    calls=[]
    class Recorded:
        name='saved_deepseek'
        async def extract(self,text):
            calls.append(text)
            row=ROWS[case]
            return ProviderResult(row['raw'],row['model'],row['response_id'],row['usage'],row['latency_ms'])
    path=tmp_path/'repair.sqlite3'
    with TestClient(create_app(path,GRANTS,testing=True,repair_parser=RepairParser(Recorded()))) as client:
        client.post('/api/demo/session',json={'code':'unit-student'})
        client.post('/api/repairs',json=dict(request_id='existing-0001',device='空调',description='旧工单空调不制冷了',location='南湖 3 栋 512',phone='13800138000'))
        before=snapshot(path)
        response=client.post('/api/repair-parses',json={'text':CASES[case]['text'],'request_version':8})
        assert response.status_code==200 and snapshot(path)==before
        data=response.json(); assert data['request_version']==8
        if case=='C05':
            assert data['location']=='3栋512' and data['missing_fields']==[]
            assert data['field_sources']['location']=='server_extraction'
        if case=='C13': assert data['field_sources']['description']=='server_extraction' and data['uncertain_fields']==['device']
        if case=='C15': assert data['field_sources']['device']=='online_ai'
        if case in ('C16','C17','C18','C21','C22'):
            assert calls==[] and data['origin']=='server_validation' and data['provider'] is None
        else: assert len(calls)==1
