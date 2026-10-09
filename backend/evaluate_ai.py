"""Repeatable synthetic evaluation. --live is explicit, costs tokens and needs a key.

Never opens a business database. Raw fixture-only responses go to ignored .runtime.
Human review status travels with metrics: provisional labels are NOT a gold baseline.
"""
import argparse
import asyncio
import hashlib
import json
import statistics
import subprocess
from datetime import datetime, timezone
from pathlib import Path

from .repair_ai import CompatibleProvider, DEVICE_WORDS, ModelExtraction, ParseFailure, PROMPT_VERSION, validate_extraction
from pydantic import ValidationError
import re

ROOT = Path(__file__).resolve().parents[1]
DATASET = ROOT / "tests/fixtures/repair_ai_cases.json"


def normalized_rule(raw):
    repair = raw.get("type") in ("repair", "clarifyRepair")
    values = {key: (raw.get(key) or None) if repair else None for key in ("device","location","description")}
    return {**values, "missing_fields":[key for key,value in values.items() if value is None], "uncertain_fields":[], "status":"ready" if all(values.values()) else "needs_review" if repair else "invalid_input"}


def metrics(cases, rows):
    successes = []
    for row in rows:
        try: ModelExtraction.model_validate(row.get("extraction"))
        except ValidationError: continue
        successes.append(row)
    golds = {case["id"]:case for case in cases}
    matches = dict(device=0,location=0,fault=0,status=0)
    totals = {name:{"tp":0,"fp":0,"fn":0} for name in ("missing","uncertain")}
    hallucinations = 0
    grounding = 0
    for row in successes:
        case = golds[row["id"]]; gold = case["gold"]; output = row["extraction"]
        for name in ("device","location","status"):
            a,b = output.get(name),gold[name]
            if name == "location" and isinstance(a,str) and isinstance(b,str): a,b=re.sub(r"\s","",a),re.sub(r"\s","",b)
            matches[name] += a == b
        description = output.get("description")
        matches["fault"] += (description is None if gold["fault"] is None else isinstance(description,str) and gold["fault"] in description)
        for name in ("missing","uncertain"):
            actual,expected = set(output.get(name+"_fields",[])),set(gold[name])
            totals[name]["tp"] += len(actual & expected); totals[name]["fp"] += len(actual-expected); totals[name]["fn"] += len(expected-actual)
        for name,gold_name in (("device","device"),("location","location"),("description","fault")):
            value = output.get(name)
            if value is not None and gold[gold_name] is None: hallucinations += 1
            if value is not None:
                if name == "device": grounded = isinstance(value,str) and value in DEVICE_WORDS and re.search(DEVICE_WORDS[value],case["text"],re.I)
                else: grounded = isinstance(value,str) and re.sub(r"\s","",value) in re.sub(r"\s","",case["text"])
                grounding += not bool(grounded)
    latency = sorted(row["latency_ms"] for row in rows if "latency_ms" in row)
    return {"samples":len(rows),"successes":len(successes),"failure_rate":(len(rows)-len(successes))/len(rows) if rows else None,
        "accuracy_on_successes":{name:value/len(successes) if successes else None for name,value in matches.items()},
        "field_detection":{name:{**values,"precision":values["tp"]/(values["tp"]+values["fp"]) if values["tp"]+values["fp"] else None,"recall":values["tp"]/(values["tp"]+values["fn"]) if values["tp"]+values["fn"] else None} for name,values in totals.items()},
        "nonnull_fields_where_gold_absent":hallucinations,"ungrounded_fields":grounding,
        "latency_ms":{"mean":statistics.mean(latency) if latency else None,"p50":statistics.median(latency) if latency else None,"p95":latency[min(len(latency)-1,int(len(latency)*.95))] if latency else None}}


async def evaluate(cases, live=False):
    process = subprocess.run(["node",str(ROOT/"tests/helpers/repair-rule-baseline.mjs")],input=json.dumps(cases,ensure_ascii=False),text=True,encoding="utf-8",capture_output=True,check=True,cwd=ROOT)
    rule = [{**row,"extraction":normalized_rule(row["raw"])} for row in json.loads(process.stdout)]
    online = []; checked = []; usage = {name:0 for name in ("input_tokens","output_tokens","total_tokens","cached_input_tokens")}
    unmetered = 0; cache_unknown = 0
    adapter = CompatibleProvider.from_env()
    if live:
        if not isinstance(adapter,CompatibleProvider) or not adapter.key.get_secret_value(): raise SystemExit("Online evaluation not run: configure server API key/settings first. Never paste a key into chat.")
        for case in cases:
            try:
                # RAW provider call on exactly the same samples, even outside-domain ones.
                # Bypass endpoint prefilter for comparison only; still no business store/tools.
                result = await asyncio.wait_for(adapter.extract(case["text"]),timeout=20)
                if result.usage is None: unmetered += 1
                else:
                    for name in ("input_tokens","output_tokens","total_tokens"): usage[name] += result.usage[name]
                    if result.usage["cached_input_tokens"] is None: cache_unknown += 1
                    else: usage["cached_input_tokens"] += result.usage["cached_input_tokens"]
                online.append({"id":case["id"],"raw":result.raw,"extraction":result.raw,"model":result.model,"response_id":result.response_id,"usage":result.usage,"latency_ms":result.latency_ms})
                try: checked.append({"id":case["id"],"extraction":validate_extraction(result.raw,case["text"]),"latency_ms":result.latency_ms})
                except ParseFailure as error: checked.append({"id":case["id"],"error":error.code})
            except (ParseFailure,asyncio.TimeoutError) as error:
                unmetered += 1  # A failed paid call can still consume unreported tokens.
                code = error.code if isinstance(error,ParseFailure) else "ai_timeout"
                online.append({"id":case["id"],"error":code}); checked.append({"id":case["id"],"error":code})
                if code in ("ai_credentials","ai_balance","ai_rate_limited","ai_not_configured"): break
    partial = usage.copy()
    if unmetered:
        for name in usage: usage[name] = None
    elif cache_unknown: usage["cached_input_tokens"] = None
    usage.update(unmetered_calls=unmetered,cache_unknown_calls=cache_unknown,known_partial_tokens=partial,measurement_status="not_run" if not live else "partial" if unmetered or cache_unknown else "complete")
    return rule,online,checked,usage,adapter


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--live",action="store_true",help="Explicit paid calls; never enabled by tests or startup")
    parser.add_argument("--limit",type=int,default=24)
    parser.add_argument("--output",type=Path,default=ROOT/"backend/.runtime/ai-evaluation.json")
    args=parser.parse_args()
    if not 1 <= args.limit <= 32: parser.error("limit must be 1..32")
    dataset=json.loads(DATASET.read_text(encoding="utf-8")); cases=dataset["cases"][:args.limit]
    assert dataset["synthetic_only"] and all(0<len(case["text"])<=500 for case in cases)
    rule,online,checked,usage,adapter=asyncio.run(evaluate(cases,args.live))
    # Observed 2026-10-09 official USD rates. Report a range because billing peak
    # hours/holidays/discounts are provider-side; never call it an actual invoice.
    cost=None
    if online and usage["measurement_status"]=="complete" and adapter.name=="deepseek" and adapter.model=="deepseek-flash":
        peak=((usage["input_tokens"]-usage["cached_input_tokens"])*.30+usage["cached_input_tokens"]*.006+usage["output_tokens"]*1.20)/1e6
        cost={"currency":"USD","estimated_off_peak":peak/2,"estimated_peak":peak,"rates_observed":"2026-10-09","source":"https://api-docs.deepseek.com/quick_start/pricing/","actual_invoice":False}
    report={"timestamp_utc":datetime.now(timezone.utc).isoformat(),"code_sha":subprocess.check_output(["git","rev-parse","HEAD"],cwd=ROOT,text=True).strip(),"dataset_version":dataset["version"],"dataset_sha256":hashlib.sha256(DATASET.read_bytes()).hexdigest(),"human_reviewed":dataset["human_reviewed"],"annotation":dataset["annotation"],"prompt_version":PROMPT_VERSION,"provider":adapter.name,"model":getattr(adapter,"model",None),"live_requested":args.live,"online_complete":len(online)==len(cases),"fixture_only_not_fault_injection":True,
        "rules":{"metrics":metrics(cases,rule),"rows":rule},"online_raw":{"metrics":metrics(cases,online),"rows":online},"server_checked":{"metrics":metrics(cases,checked),"rows":checked},"usage":usage,"estimated_cost":cost}
    args.output.parent.mkdir(parents=True,exist_ok=True)
    args.output.write_text(json.dumps(report,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
    print(json.dumps({"report":str(args.output),"human_reviewed":report["human_reviewed"],"online_complete":report["online_complete"],"rule_metrics":report["rules"]["metrics"],"online_metrics":report["online_raw"]["metrics"],"usage":usage,"cost":cost},ensure_ascii=False))


if __name__=="__main__": main()
