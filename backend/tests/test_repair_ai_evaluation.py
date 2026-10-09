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
