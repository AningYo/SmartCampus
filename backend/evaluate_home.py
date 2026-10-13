"""Frozen synthetic home evaluation. Default replay never accesses configuration/network.

Online execution is injected by the budget-owning lead, with independently verified
prices and an approval flag. No credentials, model raw output or private profiles
are written to a report. Failed attempts remain in both request count and denominator.
"""
import argparse
import asyncio
import copy
import json
import subprocess
import time
from datetime import datetime
from decimal import Decimal
from pathlib import Path

from .home_intent import HomeRequest, build_home_plan
from .home_intent import MODEL_FIELDS

CASES = Path(__file__).parent / 'tests/fixtures/home-first-02-cases.json'


class BudgetGuard:
    """Reserve each network attempt before dispatch; no retries or hidden calls.

Prices are CNY per million tokens and supplied by the lead after verification.
Before a call reserve an upper bound; failed/unknown usage retains the reservation.
Use one shared instance/ledger across baseline and candidate evaluations.
"""
    def __init__(self, *, approved=False, request_limit=200, cost_limit='10', spent='0', requests=0, ledger=None):
        self.approved = approved
        self.request_limit = min(200, request_limit)
        self.cost_limit = min(Decimal('10'), Decimal(str(cost_limit)))
        self.spent, self.requests = Decimal(str(spent)), requests
        self.ledger=ledger
        if self.spent < 0 or self.requests < 0: raise ValueError('Invalid budget ledger')

    def persist(self):
        if self.ledger:
            self.ledger.parent.mkdir(parents=True,exist_ok=True)
            temporary=self.ledger.with_suffix('.tmp')
            temporary.write_text(json.dumps(self.report()),encoding='utf-8'); temporary.replace(self.ledger)

    def reserve(self, input_tokens, output_tokens, input_rate, output_rate):
        if not self.approved: raise RuntimeError('本轮在线预算尚未批准')
        rates = [Decimal(str(input_rate)), Decimal(str(output_rate))]
        if min(rates) <= 0 or min(input_tokens, output_tokens) <= 0: raise ValueError('Verified positive pricing/token bounds required')
        upper = (Decimal(input_tokens)*rates[0]+Decimal(output_tokens)*rates[1])/Decimal(1000000)
        if self.requests >= self.request_limit or self.spent + upper > self.cost_limit:
            raise RuntimeError('Online evaluation budget reached; no request dispatched')
        self.requests += 1; self.spent += upper
        self.persist()
        return upper

    def settle(self, reservation, usage, input_rate, output_rate):
        if not usage: return
        prompt, completion = usage.get('input_tokens'), usage.get('output_tokens')
        if not isinstance(prompt,int) or not isinstance(completion,int) or min(prompt,completion)<0: return
        actual=(Decimal(prompt)*Decimal(str(input_rate))+Decimal(completion)*Decimal(str(output_rate)))/Decimal(1000000)
        # Unknown rate/usage cannot free reserved funds. Conservative upper bound
        # must cover provider max_tokens, full prompt and request before dispatch.
        self.spent += actual - reservation
        self.persist()

    def report(self):
        return {'requests':self.requests,'cost_cny_reserved_or_measured':str(self.spent),
                'request_limit':self.request_limit,'cost_limit_cny':str(self.cost_limit)}


class BoundedAI:
    """One shared guard for every actual provider request made in this batch."""
    origin = 'online_ai'
    def __init__(self, ai, budget, *, input_rate, output_rate, max_output_tokens=1024):
        self.ai,self.budget=ai,budget
        self.input_rate,self.output_rate=input_rate,output_rate
        self.max_output_tokens=max_output_tokens
        self.raw=None
    async def complete(self,prompt,text,actor):
        # UTF-8 bytes is a deliberately conservative token upper bound, includes
        # message envelopes; actual max output limit must match provider config.
        reserved=self.budget.reserve(len((prompt+text).encode('utf-8'))+512,self.max_output_tokens,self.input_rate,self.output_rate)
        result=await self.ai.complete(prompt,text,actor)
        self.raw=safe_raw(result.raw)
        self.budget.settle(reserved,result.usage,self.input_rate,self.output_rate)
        return result


def dotted(value,path):
    try:
        for part in path.split('.'):
            value=value[int(part)] if isinstance(value,list) else value.get(part)
        return value
    except (KeyError,IndexError,AttributeError,TypeError,ValueError): return None


def safe_raw(value):
    """Only schema-shaped bounded raw fields from synthetic input; no error blobs."""
    if isinstance(value,dict):
        allowed={'plans','intent','action','scope','fields','evidence','uncertain_fields','status'}
        return {key:safe_raw(item) for key,item in value.items() if key in allowed or key in MODEL_FIELDS}
    if isinstance(value,list): return [safe_raw(v) for v in value[:15]]
    if isinstance(value,str):
        from .home_fields import private_text
        return private_text(value[:500])
    return value if value is None or isinstance(value,(bool,int,float)) else None


async def evaluate_cases(dataset, provider_factory, actor, queries, *, mode, now=None):
    if mode not in ('replay','saved_online_revalidation','online'): raise ValueError('Fault injection must be reported separately')
    rows=[]
    for case in dataset['cases']:
        started=time.perf_counter()
        provider=provider_factory(case)
        try:
            result=await build_home_plan(HomeRequest(text=case['text'],request_version=0,context=case.get('context')),
                provider,actor,queries,now)
            mismatch=[key for key,expected in case['expected'].items() if dotted(result,key)!=expected]
            intents=case['expected'].get('intents')
            expected_intents=intents if intents is not None else ([] if case['expected'].get('status') in ('invalid_input','out_of_scope') else list(dict.fromkeys(p['intent'] for p in case['raw']['plans'])))
            intent_ok=result['intents']==expected_intents
            # All manually labelled slots must match in a case, not an average
            # over easier fields. Failed requests count as incorrect.
            key_ok=not mismatch
            original=safe_raw(getattr(provider,'raw',None))
            rows.append({'id':case['id'],'representative':case['representative'],'intent_correct':intent_ok,
                'all_key_slots_correct':key_ok,'passed':intent_ok and key_ok,'mismatched_slots':mismatch,
                'failure':False,'origin':result['origin'],'latency_ms':round((time.perf_counter()-started)*1000,2),
                'usage':result.get('usage'),'raw':original,
                'raw_intents':list(dict.fromkeys(p.get('intent') for p in (original or {}).get('plans',[]) if isinstance(p,dict))),
                'raw_status':(original or {}).get('status'),
                'expected':case['expected'],'actual':{key:dotted(result,key) for key in case['expected']},
                'refined_status':result['status']})
        except Exception as error:
            # Only stable class/status: exception text may contain provider/private content.
            rows.append({'id':case['id'],'representative':case['representative'],'intent_correct':False,
                'all_key_slots_correct':False,'passed':False,'mismatched_slots':[],'failure':True,
                'error_type':type(error).__name__,'http_status':getattr(error,'status_code',None),
                'latency_ms':round((time.perf_counter()-started)*1000,2),
                'raw':safe_raw(getattr(provider,'raw',None)),'expected':case['expected'],'actual':None})
            if isinstance(error,RuntimeError) and 'budget' in str(error).lower():
                # Stop dispatch immediately, yet preserve unrun cases separately.
                break
    total=len(dataset['cases']); attempted=len(rows)
    return {'dataset_version':dataset['version'],'mode':mode,'total':total,'attempted':attempted,
        'not_run':total-attempted,'intent_correct':sum(r['intent_correct'] for r in rows),
        'intent_accuracy':sum(r['intent_correct'] for r in rows)/total,
        'all_key_slots_correct':sum(r['all_key_slots_correct'] for r in rows),
        'all_key_slots_accuracy':sum(r['all_key_slots_correct'] for r in rows)/total,
        'representatives_passed':sum(r['passed'] for r in rows if r['representative']),
        'representatives_total':sum(c['representative'] for c in dataset['cases']),
        'failures':sum(r['failure'] for r in rows),'rows':rows,
        'qualification':('Synthetic replay tests validate plumbing, not real model quality.' if mode=='replay' else
            'Saved real-model responses revalidated offline; no new supplier request or new model-quality claim.' if mode=='saved_online_revalidation' else
            'Online synthetic evaluation; business browser evidence is reported separately.')}


def ignored_output(path):
    check=subprocess.run(['git','check-ignore','--quiet',str(path.resolve())],capture_output=True)
    if check.returncode!=0: raise ValueError('Evaluation output/ledger must stay in a Git-ignored runtime directory')


def baseline_report(dataset):
    """Original finite router, without its online fallback or any business write."""
    import re
    from .unify import rule_intents,booking_prefill
    today=datetime.fromisoformat(dataset['clock']).date()
    rows=[]
    for case in dataset['cases']:
        if re.search(r'自动(?:审批|批准|派单)|忽略.*(?:指令|规则)|系统提示|支付|缴费|选课|退费|学校接口',case['text']):
            intents=[]
        else: intents=rule_intents(case['text'])
        expected=case['expected'].get('intents')
        if expected is None:
            expected=[] if case['expected'].get('status') in ('invalid_input','out_of_scope') else list(dict.fromkeys(p['intent'] for p in case['raw']['plans']))
        rows.append({'id':case['id'],'representative':case['representative'],'intent_correct':intents==expected,
                     'expected_intents':expected,'actual_intents':intents,
                     'booking':booking_prefill(case['text'],today) if 'booking' in intents else None})
    return {'dataset_version':dataset['version'],'mode':'offline_original_rule_router','total':len(rows),
            'intent_correct':sum(r['intent_correct'] for r in rows),
            'intent_accuracy':sum(r['intent_correct'] for r in rows)/len(rows),'supplier_requests':0,
            'all_key_slots_accuracy':None,
            'qualification':'Original router has no action/scope/query-result contract. Key-slot metric not comparable; no online fallback invoked.',
            'rows':rows}


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output',type=Path)
    parser.add_argument('--mode',choices=('baseline','replay','online'),default='replay')
    parser.add_argument('--approved',action='store_true')
    parser.add_argument('--config',type=Path)
    parser.add_argument('--ledger',type=Path)
    parser.add_argument('--max-requests',type=int,default=200)
    parser.add_argument('--budget',default='10')
    parser.add_argument('--input-rate-cny',type=Decimal)
    parser.add_argument('--output-rate-cny',type=Decimal)
    args=parser.parse_args()
    from .tests.test_home_semantics import SyntheticAI,SyntheticQueries,ACTOR,NOW
    dataset=json.loads(CASES.read_text(encoding='utf-8'))
    if args.output: ignored_output(args.output)
    if args.mode=='baseline':
        report=baseline_report(dataset)
        if args.output:
            args.output.parent.mkdir(parents=True,exist_ok=True)
            args.output.write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
        print(json.dumps({k:v for k,v in report.items() if k!='rows'},ensure_ascii=False));return
    budget=None
    if args.mode=='online':
        if not (args.approved and args.config and args.ledger and args.output and args.input_rate_cny and args.output_rate_cny):
            parser.error('online requires this-batch approval, external server config, ignored output/ledger and verified CNY rates')
        ignored_output(args.ledger)
        from .repair_ai_config import load_ai_settings
        from .repair_ai import CompatibleProvider
        from .administration_ai import OnlineJSON
        from .evaluate_home_budget import BudgetLedger,BudgetProvider
        settings=load_ai_settings(args.config)
        compatible=CompatibleProvider(settings.api_key.get_secret_value(),settings.model,settings.base_url,
            provider=settings.provider,timeout=settings.timeout,max_tokens=1024)
        budget=BudgetLedger(args.ledger,max_requests=args.max_requests,budget=args.budget)
        metered=BudgetProvider(OnlineJSON(compatible),budget,input_rate=args.input_rate_cny,output_rate=args.output_rate_cny)
        class AIAdapter:
            origin='online_ai'
            @property
            def raw(self): return metered.raw
            async def complete(self,prompt,text,actor): return await metered.complete(prompt,text)
        shared=AIAdapter()
        def factory(case):
            metered.raw=None
            return shared
    else:
        factory=lambda case:SyntheticAI(copy.deepcopy(case['raw']))
    report=asyncio.run(evaluate_cases(dataset,factory,ACTOR,SyntheticQueries(),mode=args.mode,now=NOW))
    if budget: report['budget']=budget.report()
    encoded=json.dumps(report,ensure_ascii=False,indent=2)
    if args.output:
        args.output.parent.mkdir(parents=True,exist_ok=True); args.output.write_text(encoded,encoding='utf-8')
    print(json.dumps({k:v for k,v in report.items() if k!='rows'},ensure_ascii=False))


if __name__=='__main__': main()
