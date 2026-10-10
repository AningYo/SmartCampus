"""Offline replay of saved REAL synthetic responses. No API, key, store or token cost.

PM semantic review differs from the earlier substring-only automatic metrics.
Do not overwrite old gold/results or claim this is a new model run.
"""
import argparse
import hashlib
import json
import re
import subprocess
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

from pydantic import ValidationError
from .repair_ai import validate_extraction
from .schemas import RepairCreate

ROOT=Path(__file__).resolve().parents[1]
DATASET=ROOT/'tests/fixtures/repair_ai_cases.json'
SAVED=ROOT/'tests/fixtures/repair_ai_saved_outputs.json'


def location(value):
    if value is None: return None
    return re.sub(r'(?:寝室|宿舍|房间|室)$','',re.sub(r'\s','',value))


def quality(case, result):
    gold=case['gold']
    # PM explicitly accepts C19 invalid_input; preserve the old prelabel file.
    expected_status='invalid_input' if case['id']=='C19' else gold['status']
    description=result['description']
    # Device + copied phenomenon is accepted by PM, e.g. 空调 + 不制冷了.
    fault_correct=description is None if gold['fault'] is None else bool(description and (gold['fault'] in description or gold['fault'] in (result['device'] or '')+description))
    return dict(device=result['device']==gold['device'],location=location(result['location'])==location(gold['location']),fault=fault_correct,status=result['status']==expected_status,
                missing=set(result['missing_fields'])==set(gold['missing']),uncertain=set(result['uncertain_fields'])==set(gold['uncertain']))


def submittability(result):
    if result['status'] in ('invalid_input','out_of_scope'): return 'blocked_input'
    if result['status']!='ready': return 'requires_user_edit'
    try:
        RepairCreate(request_id='replay-only-0001',phone='13800138000',**{n:result[n] for n in ('device','location','description')})
    except ValidationError: return 'requires_user_edit'
    return 'valid_fields_confirmation_required'


def replay():
    dataset=json.loads(DATASET.read_text(encoding='utf-8')); saved=json.loads(SAVED.read_text(encoding='utf-8'))
    assert saved['synthetic_only'] and dataset['synthetic_only']
    dataset_bytes=DATASET.read_bytes()
    # A Windows worktree may check out CRLF; accept only that line-ending change.
    assert saved['dataset_sha256'] in {hashlib.sha256(dataset_bytes).hexdigest(),hashlib.sha256(dataset_bytes.replace(b'\r\n',b'\n')).hexdigest()}
    before={r['id']:r['extraction'] for r in saved['before_rows']}
    original={r['id']:r for r in saved['rows']}
    assert set(before)==set(original)=={c['id'] for c in dataset['cases']}
    rows=[]
    for case in dataset['cases']:
        raw=original[case['id']]['raw']; after=validate_extraction(raw,case['text'])
        versions={'model_raw':raw,'before':before[case['id']],'after':after}
        rows.append({'id':case['id'],'text':case['text'],'response_id':original[case['id']]['response_id'],**versions,
            'quality':{name:quality(case,result) for name,result in versions.items()},
            'submittability':{name:submittability(result) for name,result in versions.items()}})
    totals={name:{'matches':{field:sum(row['quality'][name][field] for row in rows) for field in ('device','location','fault','status','missing','uncertain')},
                  'status_counts':dict(Counter(row[name]['status'] for row in rows)),
                  'submittability':dict(Counter(row['submittability'][name] for row in rows))} for name in ('model_raw','before','after')}
    return {'timestamp_utc':datetime.now(timezone.utc).isoformat(),'code_sha':subprocess.check_output(['git','rev-parse','HEAD'],cwd=ROOT,text=True).strip(),
            'source_code_sha':saved['source_code_sha'],'source_report_sha256':saved['source_report_sha256'],'saved_fixture_sha256':hashlib.sha256(SAVED.read_bytes()).hexdigest(),
            'dataset_sha256':saved['dataset_sha256'],'dataset_checkout_sha256':hashlib.sha256(dataset_bytes).hexdigest(),'prompt_version':saved['prompt_version'],'provider':saved['provider'],'model':saved['model'],
            'new_model_calls':0,'new_token_cost':0,'model_raw_unchanged':True,'pm_review_reference':'产品经理 2026-10-10 独立复核；PO本会话批准FIX01–FIX06',
            'metric_limits':'PM语义对照的可重复代理：地点去空格/寝室后缀，故障允许设备+原文片段；不是新增人工评分或生产准确率；C19分类采用PM可接受判断，不改旧gold。',
            'samples':len(rows),'totals':totals,'rows':rows}


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output',type=Path,default=ROOT/'backend/.runtime/ai-fix-replay.json')
    args=parser.parse_args(); report=replay()
    args.output.parent.mkdir(parents=True,exist_ok=True)
    args.output.write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    print(json.dumps({'report':str(args.output),'samples':report['samples'],'new_model_calls':0,'totals':report['totals']},ensure_ascii=True))


if __name__=='__main__': main()
