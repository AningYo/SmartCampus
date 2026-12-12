"""Isolated synthetic accounting / wire checks. Never use the normal ledger or network."""
import asyncio
from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal
import json
import sqlite3

import httpx
import pytest
from fastapi import HTTPException

from backend.administration_ai import ReadAI
from backend.online_runtime import BudgetPolicy, OnlineBudget, make_online_runtime
from backend.repair_ai import ParseFailure, ProviderResult, validate_extraction
from backend.unify import unavailable_read_ai


KEY='synthetic-only-no-network'


def test_explicit_po_amendment_preserves_attempts_cost_and_restart_limit(tmp_path):
    ledger=OnlineBudget(tmp_path/'meter.sqlite3',BudgetPolicy(36,'2'))
    attempt=ledger.reserve(provider='deepseek',model='deepseek-flash',input_bytes=100,max_output_tokens=128)
    before=ledger.report()
    ledger.approve_request_limit(100,expected_limit=36,approval_reference='PO-2026-10-26-explicit-100-total-2-CNY')
    after=OnlineBudget(ledger.path).report()
    assert after['request_limit']==100 and after['requests']==before['requests']==1
    assert after['cost_cny_conservative']==before['cost_cny_conservative']
    assert after['unknown_usage_attempts']==1 and after['cost_limit_cny']=='2'
    with pytest.raises(ValueError):ledger.approve_request_limit(100,expected_limit=36,approval_reference='PO-2026-10-26-stale')
    with sqlite3.connect(ledger.path) as db:
        assert db.execute('SELECT COUNT(*) FROM hi_online_attempts').fetchone()[0]==1
        assert db.execute('SELECT previous_limit,new_limit,budget_cny FROM hi_online_approvals').fetchall()==[(36,100,'2')]


def config(tmp_path):
    path=tmp_path/'ai.yml'
    path.write_text(f'ai: {{api_key: "{KEY}", max_tokens: 2048, timeout: 25}}',encoding='utf-8')
    return path


def envelope(raw=None, usage=True):
    data={'id':'unit-response','model':'deepseek-flash','choices':[{'finish_reason':'stop','message':{'content':json.dumps(raw or {'kind':'query'})}}]}
    if usage: data['usage']={'prompt_tokens':100,'completion_tokens':20,'total_tokens':120}
    return data


def test_runtime_shared_paths_metadata_and_construction_never_calls_provider(tmp_path):
    calls=[]
    def wire(request):
        calls.append(json.loads(request.content))
        return httpx.Response(200,json=envelope())
    runtime=make_online_runtime(config(tmp_path),tmp_path/'meter.sqlite3',environ={},transport=httpx.MockTransport(wire))
    assert calls==[] and runtime.public_mode['mode']=='online_configured'
    assert KEY not in repr(runtime.public_mode)
    ai=ReadAI(runtime.repair_parser,runtime.entry_provider)
    assert not unavailable_read_ai(ai)
    first=asyncio.run(ai.complete('HOME schema instructions','合成需求', 'synthetic'))
    second=asyncio.run(runtime.repair_parser.provider.extract('合成故障'))
    assert len(calls)==2 and calls[0]['messages'][0]['content']=='HOME schema instructions'
    assert calls[1]['messages'][0]['content']!=calls[0]['messages'][0]['content']
    assert first.response_id==second.response_id=='unit-response'
    report=runtime.ledger.report()
    assert report['requests']==2 and report['unknown_usage_attempts']==0
    assert Decimal(report['cost_cny_conservative'])==Decimal('0.00108')
    with sqlite3.connect(runtime.ledger.path) as db:
        rows=db.execute('SELECT * FROM hi_online_attempts').fetchall()
    assert all(word not in str(rows) for word in (KEY,'合成需求','合成故障','HOME schema'))


def test_unconfigured_explicit_and_no_ledger_created(tmp_path):
    runtime=make_online_runtime(tmp_path/'missing.yml',tmp_path/'unused.sqlite3',environ={})
    assert runtime.public_mode['mode']=='server_rules' and runtime.ledger is None
    assert not (tmp_path/'unused.sqlite3').exists()
    assert unavailable_read_ai(ReadAI(runtime.repair_parser,runtime.entry_provider))
    with pytest.raises(HTTPException) as failed:
        asyncio.run(ReadAI(runtime.repair_parser,runtime.entry_provider).complete('schema','text','synthetic'))
    assert failed.value.status_code==503 and failed.value.headers['X-AI-Origin']=='failure'


def test_unknown_usage_failure_and_restart_do_not_refund_or_renew(tmp_path):
    ledger=OnlineBudget(tmp_path/'meter.sqlite3',BudgetPolicy(2,'2'))
    args=dict(provider='deepseek',model='deepseek-flash',input_bytes=100,max_output_tokens=2048)
    first=ledger.reserve(**args)
    ledger.finish(first,result=ProviderResult({},'deepseek-flash','unit-no-usage',None,0))
    second=ledger.reserve(**args)
    ledger.finish(second,error=ParseFailure('ai_network',502,'safe message'))
    before=ledger.report()
    reopened=OnlineBudget(ledger.path,BudgetPolicy(36,'2'))
    assert reopened.report()==before
    assert before['unknown_usage_attempts']==2 and before['failures']==1 and before['request_limit']==2
    assert Decimal(before['cost_cny_conservative'])>0
    with pytest.raises(HTTPException) as failure: reopened.reserve(**args)
    assert failure.value.status_code==429 and failure.value.headers['X-AI-Error']=='ai_budget_exhausted'


def test_concurrent_process_style_reservations_are_atomic(tmp_path):
    path=tmp_path/'meter.sqlite3'
    OnlineBudget(path,BudgetPolicy(1,'2'))
    def reserve(_):
        ledger=OnlineBudget(path)
        try: return ledger.reserve(provider='deepseek',model='deepseek-flash',input_bytes=50,max_output_tokens=700)
        except HTTPException: return None
    with ThreadPoolExecutor(max_workers=6) as pool: results=list(pool.map(reserve,range(6)))
    assert sum(value is not None for value in results)==1
    assert OnlineBudget(path).report()['requests']==1


@pytest.mark.parametrize('policy',[dict(max_requests=101),dict(max_requests=0),dict(budget_cny='2.01'),dict(budget_cny='NaN'),dict(budget_cny='0')])
def test_ceiling_cannot_be_expanded(policy):
    with pytest.raises(ValueError): BudgetPolicy(**policy)


def test_cost_reservation_blocks_before_network_and_error_is_not_rules(tmp_path):
    calls=[]
    runtime=make_online_runtime(config(tmp_path),tmp_path/'meter.sqlite3',environ={'SMARTCAMPUS_AI_BUDGET_CNY':'0.001'},
        transport=httpx.MockTransport(lambda request:calls.append(request)))
    ai=ReadAI(runtime.repair_parser,runtime.entry_provider)
    assert not unavailable_read_ai(ai)
    with pytest.raises(HTTPException) as failure: asyncio.run(ai.complete('schema','text','synthetic'))
    assert failure.value.status_code==429 and calls==[] and runtime.ledger.report()['requests']==0


def test_failed_supplier_attempt_is_traced_without_secrets_or_retry(tmp_path):
    calls=[]
    def wire(request):
        calls.append(request)
        raise httpx.ReadTimeout('secret body contact address',request=request)
    runtime=make_online_runtime(config(tmp_path),tmp_path/'meter.sqlite3',environ={},transport=httpx.MockTransport(wire))
    with pytest.raises(HTTPException) as failure:
        asyncio.run(ReadAI(runtime.repair_parser,runtime.entry_provider).complete('schema','private user original','synthetic'))
    assert failure.value.status_code==504 and failure.value.headers['X-AI-Error']=='ai_timeout'
    assert len(calls)==1 and runtime.ledger.report()['failures']==1
    with sqlite3.connect(runtime.ledger.path) as db: data=str(db.execute('SELECT * FROM hi_online_attempts').fetchall())
    assert all(word not in data for word in (KEY,'contact','address','private user original'))


def test_toilet_other_has_evidence_but_unknown_device_is_not_guessed():
    raw=dict(device='其他',description='马桶堵了',location=None,missing_fields=['location'],uncertain_fields=[],status='needs_review')
    assert validate_extraction(raw,'寝室马桶堵了')['device']=='其他'
    checked=validate_extraction({**raw,'description':'未知机器坏了'},'未知机器坏了')
    assert checked['device'] is None
    raw=dict(device='照明',description='灯坏了',location=None,missing_fields=['location'],uncertain_fields=[],status='needs_review')
    assert validate_extraction(raw,'卫生间灯坏了')['device']=='照明'


def test_cancelled_request_keeps_original_reservation(tmp_path):
    from backend.online_runtime import MeteredProvider
    from backend.repair_ai import CompatibleProvider
    ledger=OnlineBudget(tmp_path/'meter.sqlite3')
    class Cancelled:
        async def complete(self,*_): raise asyncio.CancelledError()
    wrapped=MeteredProvider(Cancelled(),ledger,CompatibleProvider(KEY))
    with pytest.raises(asyncio.CancelledError): asyncio.run(wrapped.complete('schema','text'))
    report=OnlineBudget(ledger.path).report()
    assert report['requests']==1 and report['unknown_usage_attempts']==1 and report['failures']==1
    assert Decimal(report['cost_cny_conservative'])>0


def test_corrupt_policy_disables_online_without_recreating_ledger(tmp_path):
    path=tmp_path/'meter.sqlite3'
    OnlineBudget(path)
    with sqlite3.connect(path) as db: db.execute("UPDATE hi_online_policy SET budget_cny='broken' WHERE id=1")
    runtime=make_online_runtime(config(tmp_path),path,environ={})
    assert runtime.public_mode['mode']=='server_rules' and runtime.ledger is None
    with sqlite3.connect(path) as db: assert db.execute('SELECT budget_cny FROM hi_online_policy').fetchone()[0]=='broken'


def test_explicit_environment_config_and_meter_path_are_respected(tmp_path):
    runtime=make_online_runtime(environ={'SMARTCAMPUS_AI_CONFIG':str(config(tmp_path)),
        'SMARTCAMPUS_AI_BUDGET_PATH':str(tmp_path/'meter.sqlite3')})
    assert runtime.public_mode['mode']=='online_configured'
    assert runtime.ledger.path==(tmp_path/'meter.sqlite3').resolve()
    assert runtime.ledger.report()['requests']==0


@pytest.mark.parametrize('requests,cny,previous_calls',[('1','2',1),('10','0.001',0)])
def test_unlimited_cloud_keeps_metering_and_leaves_bounded_mode_intact(tmp_path,requests,cny,previous_calls):
    path = tmp_path/'meter.sqlite3'
    calls = []
    def wire(request):
        calls.append(request)
        return httpx.Response(200,json=envelope())
    opts = dict(environ={'SMARTCAMPUS_AI_REQUEST_LIMIT':requests, 'SMARTCAMPUS_AI_BUDGET_CNY':cny,
        'SMARTCAMPUS_AI_UNLIMITED':'true'}, transport=httpx.MockTransport(wire))
    cfg = config(tmp_path)
    local = make_online_runtime(cfg,path,**opts)
    for _ in range(previous_calls):
        asyncio.run(local.entry_provider.complete('schema','synthetic'))
    with pytest.raises(HTTPException) as bounded:
        asyncio.run(local.entry_provider.complete('schema','synthetic'))
    assert bounded.value.headers['X-AI-Error']=='ai_budget_exhausted'
    cloud = make_online_runtime(cfg,path,allow_unlimited=True,**opts)
    assert cloud.public_mode['request_limit'] is None and cloud.public_mode['cost_limit_cny'] is None
    asyncio.run(cloud.entry_provider.complete('schema','synthetic'))
    assert len(calls)==previous_calls+1
    assert cloud.ledger.report()['requests']==previous_calls+1
    assert Decimal(cloud.ledger.report()['cost_cny_conservative'])>0
    opts['environ']['SMARTCAMPUS_AI_UNLIMITED']='false'
    reopened=make_online_runtime(cfg,path,allow_unlimited=True,**opts)
    assert reopened.ledger.report()['requests']==previous_calls+1
    assert reopened.public_mode['request_limit']==int(requests)
    with pytest.raises(HTTPException) as restored:
        asyncio.run(reopened.entry_provider.complete('schema','synthetic'))
    assert restored.value.headers['X-AI-Error']=='ai_budget_exhausted'
