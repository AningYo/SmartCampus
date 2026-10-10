import json
from backend.evaluate_ai import DATASET, evaluate, metrics
import asyncio


def test_fixed_synthetic_dataset_and_real_rule_baseline_only():
    dataset=json.loads(DATASET.read_text(encoding="utf-8"))
    assert not dataset["human_reviewed"] and dataset["synthetic_only"]
    assert len(dataset["cases"])==24 and len({case["id"] for case in dataset["cases"]})==24
    rules,online,checked,usage,_=asyncio.run(evaluate(dataset["cases"]))
    assert len(rules)==24 and online==checked==[] and usage["total_tokens"]==0
    assert rules[0]["raw"]["type"]=="repair"
    result=metrics(dataset["cases"],rules)
    assert result["samples"]==24 and result["accuracy_on_successes"]["device"]<1


def test_evaluation_counts_failures_fabrication_and_uncertainty_separately():
    cases=[{"id":"a","text":"坏了","gold":{"device":None,"location":None,"fault":None,"missing":["device","description","location"],"uncertain":["device"],"status":"needs_review"}},{"id":"b","text":"坏了","gold":{}}]
    rows=[{"id":"a","extraction":{"device":"空调","location":"1栋201","description":"不存在的诊断","missing_fields":[],"uncertain_fields":["device"],"status":"ready"},"latency_ms":10},{"id":"b","error":"ai_timeout"}]
    result=metrics(cases,rows)
    assert result["failure_rate"]==.5 and result["nonnull_fields_where_gold_absent"]==3 and result["ungrounded_fields"]==3
    assert result["field_detection"]["uncertain"]["recall"]==1


def test_online_evaluation_does_not_invent_missing_token_counts(monkeypatch):
    from backend import evaluate_ai
    from backend.repair_ai import CompatibleProvider, ProviderResult
    adapter=CompatibleProvider("unit-only")
    raw=dict(device="空调",location="南湖 3 栋 512",description="空调不制冷了",missing_fields=[],uncertain_fields=[],status="ready")
    async def unmetered(text): return ProviderResult(raw,"deepseek-flash","unit-id",None,1)
    adapter.extract=unmetered
    monkeypatch.setattr(evaluate_ai.CompatibleProvider,"from_env",lambda:adapter)
    cases=json.loads(DATASET.read_text(encoding="utf-8"))["cases"][:1]
    _,online,_,usage,_=asyncio.run(evaluate(cases,live=True))
    assert len(online)==1 and usage["measurement_status"]=="partial"
    assert usage["total_tokens"] is None and usage["unmetered_calls"]==1
