"""Fixed synthetic evaluation, explicit bounded live opt-in, no database or retry.

Raw outputs are runtime artifacts, never Git. Existing private settings are read
by the server loader only; credentials/config content are not printed or copied.
"""
import argparse
import asyncio
import hashlib
import json
import math
import statistics
import subprocess
from datetime import datetime, timezone
from pathlib import Path

from fastapi import HTTPException

from .administration_ai import OnlineJSON, PROMPT, keyword_match, validate_match
from .repair_ai import CompatibleProvider
from .repair_ai_config import load_ai_settings
from .unify import PROMPT as ENTRY_PROMPT, EntryMatch, rule_intents

ROOT = Path(__file__).resolve().parents[1]
DATASET = ROOT / 'backend/tests/fixtures/administration-eval.json'
RATE_SOURCE = 'https://api-docs.deepseek.com/zh-cn/quick_start/pricing/'


def quality(sample, output):
    expected = sample['expected']
    if sample['id'].startswith('U') or sample['id'] == 'A13':
        return {'intents': set(output.get('intents', [])) == set(expected['intents'])}
    purpose = output.get('purpose')
    return {'service': output.get('service') == expected['service'],
            'purpose': purpose is None if expected['purpose'] is None else purpose in expected['acceptable_purposes'],
            'language': output.get('language') == expected['language'],
            'status': output.get('status') == expected['status'],
            'missing': set(output.get('missing_fields', [])) == set(expected['missing_fields']),
            'uncertain': set(output.get('uncertain_fields', [])) == set(expected['uncertain_fields']),
            'unsupported_fill': sum(output.get(k) is not None and expected[k] is None for k in ('service','purpose','language'))}


def totals(rows, field):
    success = [r[field] for r in rows if isinstance(r.get(field), dict)]
    metrics = {}
    for key in ('service','purpose','language','status','missing','uncertain','intents'):
        values = [row[key] for row in success if key in row]
        metrics[key] = {'correct': sum(values), 'count': len(values)}
    metrics['unsupported_fills'] = sum(r.get('unsupported_fill',0) for r in success)
    return metrics


async def evaluate(*, live=False, config=None, limit=28, max_cny=2, saved=None):
    dataset = json.loads(DATASET.read_text(encoding='utf-8')); samples = dataset['samples'][:limit]
    assert all(len(s['input']) <= 500 for s in samples)
    adapter = None
    if live:
        settings = load_ai_settings(config)
        if settings.provider != 'deepseek' or settings.model != 'deepseek-flash' or settings.base_url.rstrip('/') != 'https://api.deepseek.com':
            raise SystemExit('Live evaluation stopped: this approval covers the existing DeepSeek official Flash only.')
        adapter = CompatibleProvider(settings.api_key.get_secret_value(), settings.model, settings.base_url,
                     provider=settings.provider, timeout=settings.timeout, max_tokens=settings.max_tokens)
    rows=[]; calls=0; reserved=0; input_tokens=0; output_tokens=0; latencies=[]
    previous = {row['id']:row for row in json.loads(saved.read_text(encoding='utf-8'))['rows']} if saved else {}
    for sample in samples:
        text=sample['input']; entry=sample['id'].startswith('U') or sample['id']=='A13'
        baseline={'intents':rule_intents(text)} if entry else keyword_match(text)
        row={'id':sample['id'],'mode':'entry' if entry else 'material','baseline':baseline,'baseline_quality':quality(sample,baseline)}
        if not text.strip():
            raw={'service':None,'candidates':[],'purpose':None,'language':None,'missing_fields':[], 'uncertain_fields':[], 'status':'invalid_input'}
            row.update(raw=raw,raw_quality=quality(sample,raw),checked=raw,checked_quality=quality(sample,raw),online_call=False)
        elif live or saved:
            try:
                if saved:
                    prior=previous[sample['id']]
                    if 'raw' not in prior: row['error']=prior.get('error','source_failed');rows.append(row);continue
                    raw=prior['raw'];row.update({k:prior[k] for k in ('model','response_id','usage','latency_ms') if k in prior})
                else:
                    prompt=ENTRY_PROMPT if entry else PROMPT
                    # UTF-8 byte count is a conservative upper token reservation;
                    # peak CNY rates (2 input / 8 output per million) bound cost.
                    reserve=((len(prompt.encode())+len(text.encode())+512)*2+adapter.max_tokens*8)/1e6
                    if reserved+reserve>max_cny or calls>=28: row['error']='budget_stop';rows.append(row);break
                    reserved+=reserve;calls+=1
                    result=await asyncio.wait_for(OnlineJSON(adapter).complete(prompt,text),timeout=20)
                    if result.usage is None: raise HTTPException(502,'metering_unavailable')
                    raw=result.raw;input_tokens+=result.usage['input_tokens'];output_tokens+=result.usage['output_tokens'];latencies.append(result.latency_ms)
                    row.update(model=result.model,response_id=result.response_id,usage=result.usage,latency_ms=result.latency_ms,online_call=True)
                row.update(raw=raw,raw_quality=quality(sample,raw))
                checked=EntryMatch.model_validate(raw).model_dump() if entry else validate_match(raw,text)
                row.update(checked=checked,checked_quality=quality(sample,checked))
            except Exception as error:
                row['error']='validation_or_transport_failure'
                if isinstance(error,HTTPException):row['http_status']=error.status_code
                # No retries; billing/credentials/rate/network failures stop the
                # paid batch when cost cannot be established. Schema failures
                # already have metering and raw evidence, so remain comparable.
                if live and 'raw' not in row:
                    rows.append(row);break
        rows.append(row)
    return {'timestamp_utc':datetime.now(timezone.utc).isoformat(),'code_sha':subprocess.check_output(['git','rev-parse','HEAD'],cwd=ROOT,text=True).strip(),
        'dataset_sha256':hashlib.sha256(DATASET.read_bytes()).hexdigest(),'dataset_version':dataset['version'],
        'live_requested':live,'replay':bool(saved),'attempted_online_calls':calls,'sample_count':len(rows),'planned_samples':len(samples),
        'provider':'deepseek' if live else None,'model':adapter.model if adapter else None,'input_tokens':input_tokens,'output_tokens':output_tokens,
        'reserved_max_cny':reserved,'peak_cost_upper_cny':(input_tokens*2+output_tokens*8)/1e6 if live else None,
        'price_source':RATE_SOURCE,'price_observed':'2026-10-11','actual_invoice':False,
        'latency_ms':{'p50':statistics.median(latencies) if latencies else None,'p95':sorted(latencies)[max(0,math.ceil(.95*len(latencies))-1)] if latencies else None},
        'baseline_metrics':totals(rows,'baseline_quality'),'raw_metrics':totals(rows,'raw_quality'),'checked_metrics':totals(rows,'checked_quality'),
        'failure_count':sum('error' in r for r in rows),'rows':rows}


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--live',action='store_true');parser.add_argument('--config',type=Path)
    parser.add_argument('--limit',type=int,default=28);parser.add_argument('--max-cny',type=float,default=2)
    parser.add_argument('--replay',type=Path);parser.add_argument('--output',type=Path,default=ROOT/'backend/.runtime/administration-evaluation.json')
    args=parser.parse_args()
    if not 1<=args.limit<=28 or not 0<args.max_cny<=2 or args.live and args.replay:parser.error('Bounded batch only: 1..28 samples, max 2 CNY, live and replay exclusive.')
    if not args.output.resolve().is_relative_to((ROOT/'backend/.runtime').resolve()):parser.error('Evaluation outputs must remain in ignored backend/.runtime.')
    report=asyncio.run(evaluate(live=args.live,config=args.config,limit=args.limit,max_cny=args.max_cny,saved=args.replay))
    args.output.parent.mkdir(parents=True,exist_ok=True);args.output.write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    print(json.dumps({k:v for k,v in report.items() if k!='rows'},ensure_ascii=False))


if __name__=='__main__':main()
