"""Offline fault injection only: no credentials, provider network or accuracy claims."""
import asyncio
import json
import sqlite3

import httpx
import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from backend.app import create_app
from backend.repair_ai import CompatibleProvider, ParseFailure, ParseRequest, RepairParser, validate_extraction

TEXT = "南湖 3 栋 512 寝室空调不制冷了"
RAW = dict(device="空调", description="空调不制冷了", location="南湖 3 栋 512", missing_fields=[], uncertain_fields=[], status="ready")
GRANTS = {"unit-student": {"id": "s1", "role": "student"}, "unit-staff": {"id": "f1", "role": "staff"}}


def envelope(raw=None, **overrides):
    return {"id": "unit-response-1", "model": "deepseek-flash", "choices": [{"finish_reason": "stop", "message": {"content": json.dumps(RAW if raw is None else raw, ensure_ascii=False)}}], "usage": {"prompt_tokens": 100, "completion_tokens": 50, "total_tokens": 150, "prompt_cache_hit_tokens": 20}, **overrides}


def provider(handler):
    return CompatibleProvider("unit-only-not-an-api-key", transport=httpx.MockTransport(handler))


def run(awaitable):
    return asyncio.run(awaitable)


def extract(raw=RAW):
    return provider(lambda request: httpx.Response(200, json=envelope(raw)))


def test_deepseek_wire_contract_privacy_and_no_tools():
    calls = []
    def handler(request):
        calls.append(request)
        return httpx.Response(200, json=envelope())
    result = run(provider(handler).extract(TEXT + " 电话13800138000，邮箱private@example.com"))
    assert result.raw == RAW and result.usage["cached_input_tokens"] == 20
    assert len(calls) == 1 and str(calls[0].url) == "https://api.deepseek.com/chat/completions"
    body = json.loads(calls[0].content)
    assert body["model"] == "deepseek-flash" and body["thinking"] == {"type": "disabled"}
    assert body["response_format"] == {"type": "json_object"} and body["max_tokens"] == 700
    assert set(body) == {"model", "messages", "max_tokens", "stream", "thinking", "response_format"}
    assert [m["role"] for m in body["messages"]] == ["system", "user"]
    assert "13800138000" not in body["messages"][1]["content"] and "private@example.com" not in body["messages"][1]["content"]
    assert "unit-only" not in str(body) and "tools" not in body and "student_id" not in body


@pytest.mark.parametrize("status,code,expected", [(429,"ai_rate_limited",429),(401,"ai_credentials",503),(403,"ai_credentials",503),(402,"ai_balance",503),(500,"ai_provider_error",502),(307,"ai_provider_error",502)])
def test_provider_failures_sanitized_and_never_retried(status, code, expected):
    calls = []
    def handler(request):
        calls.append(request)
        return httpx.Response(status, text="private description and secret", headers={"Location":"https://untrusted.invalid"})
    with pytest.raises(ParseFailure) as caught: run(provider(handler).extract(TEXT))
    assert caught.value.code == code and caught.value.status == expected and len(calls) == 1
    assert "private" not in str(caught.value) + caught.value.message


@pytest.mark.parametrize("exception,code", [(httpx.ReadTimeout,"ai_timeout"),(httpx.ConnectError,"ai_network")])
def test_transport_failures(exception, code):
    def handler(request): raise exception("private transport data", request=request)
    with pytest.raises(ParseFailure) as caught: run(provider(handler).extract(TEXT))
    assert caught.value.code == code and "private" not in str(caught.value)


@pytest.mark.parametrize("response", [
    {"choices":[]}, envelope(choices=[{"finish_reason":"stop","message":{"content":""}}]),
    envelope(choices=[{"finish_reason":"stop","message":{"content":"```json {} ```"}}]),
    envelope(choices=[{"finish_reason":"stop","message":{"content":"[]"}}]),
    envelope(choices=[{"finish_reason":"tool_calls","message":{"tool_calls":[{}]}}]),
    envelope(choices=[{"finish_reason":"stop","message":{"content":"{}","tool_calls":[{}]}}]),
    envelope(usage={"prompt_tokens":-1}), envelope(usage={"prompt_tokens":1,"prompt_cache_hit_tokens":2}),
    envelope(id="private\ntext"), envelope(model="bad model"),
])
def test_invalid_transport_envelopes(response):
    with pytest.raises(ParseFailure) as caught: run(provider(lambda r: httpx.Response(200,json=response)).extract(TEXT))
    assert caught.value.code == "ai_invalid_output"


def test_missing_metering_is_unknown_not_measured_zero():
    absent = envelope(); absent.pop("usage")
    assert run(provider(lambda r:httpx.Response(200,json=absent)).extract(TEXT)).usage is None
    assert run(provider(lambda r:httpx.Response(200,json=envelope(usage={"prompt_tokens":100}))).extract(TEXT)).usage is None
    no_cache = envelope(usage={"prompt_tokens":100,"completion_tokens":50,"total_tokens":150})
    assert run(provider(lambda r:httpx.Response(200,json=no_cache)).extract(TEXT)).usage["cached_input_tokens"] is None
    inconsistent = envelope(usage={"prompt_tokens":100,"completion_tokens":50,"total_tokens":0})
    with pytest.raises(ParseFailure): run(provider(lambda r:httpx.Response(200,json=inconsistent)).extract(TEXT))


def test_truncated_refused_oversized_non_json_responses():
    for response, code in [
        (httpx.Response(200,json=envelope(choices=[{"finish_reason":"length","message":{"content":"{"}}])),"ai_incomplete"),
        (httpx.Response(200,json=envelope(choices=[{"finish_reason":"stop","message":{"refusal":"no","content":""}}])),"ai_refused"),
        (httpx.Response(200,text="x"*65537),"ai_invalid_output"),
        (httpx.Response(200,text="not JSON"),"ai_invalid_output"),
    ]:
        with pytest.raises(ParseFailure) as caught: run(provider(lambda r: response).extract(TEXT))
        assert caught.value.code == code


@pytest.mark.parametrize("overrides", [dict(device="电视"),dict(status="done"),dict(extra="create_ticket"),dict(device=123),dict(missing_fields=["phone"]),dict(uncertain_fields=["device","device"]),dict(description="x"*501)])
def test_pydantic_rejects_invalid_business_output(overrides):
    with pytest.raises(ParseFailure): validate_extraction({**RAW,**overrides},TEXT)


def test_missing_uncertain_hallucination_and_forged_ready():
    checked = validate_extraction({**RAW,"device":None,"location":None,"description":"原因是压缩机损坏了"},"不知道什么坏了")
    assert checked["status"] == "needs_review" and checked["device"] is None and checked["location"] is None
    assert checked["description"] is None and checked["missing_fields"] == ["device","location"]
    assert checked["uncertain_fields"] == ["description"]
    checked = validate_extraction({**RAW,"location":"南湖 8 栋 999"},TEXT)
    assert checked["location"] is None and "location" in checked["uncertain_fields"]
    checked = validate_extraction({**RAW,"description":" ","location":""},TEXT)
    assert checked["status"] == "needs_review" and checked["missing_fields"] == ["description"]
    assert checked["location"] == "南湖3栋512"  # FIX05: explicit original location is not missing.
    checked = validate_extraction({**RAW,"device":"其他"},TEXT)
    assert checked["device"] is None and "device" in checked["uncertain_fields"]


def test_multidevice_negation_scope_and_aircon_leaking():
    checked = validate_extraction(RAW, TEXT+"，灯也坏了")
    assert checked["device"] is None and checked["status"] == "needs_review"
    checked = validate_extraction({**RAW,"device":"照明","description":"灯不亮了"},"空调没坏，是灯不亮了")
    assert checked["device"] == "照明" and "device" not in checked["uncertain_fields"]
    checked = validate_extraction({**RAW,"description":"空调一直漏水"},"南湖 3 栋 512 空调一直漏水")
    assert checked["device"] == "空调" and checked["status"] == "ready"
    assert validate_extraction(RAW, "教室空调不制冷") ["status"] == "out_of_scope"


@pytest.mark.parametrize("text", ["3栋512还是3栋513寝室空调不制冷了，我记不清房间了", "3栋512或513空调不制冷了", "3栋512和4栋512空调不制冷了"])
def test_same_building_or_shorthand_room_ambiguity_overrides_forged_ready(text):
    checked = validate_extraction({**RAW,"location":"3栋512"},text)
    assert checked["location"] is None and checked["uncertain_fields"] == ["location"] and checked["status"] == "needs_review"


def test_repeated_identical_location_is_not_ambiguity():
    assert validate_extraction({**RAW,"location":"3栋512"},"3栋512空调不制冷了，地点就是3栋512")["status"] == "ready"


def test_provider_configuration_is_server_only_and_manual_survives(monkeypatch,tmp_path):
    for name in ("SMARTCAMPUS_AI_API_KEY","DEEPSEEK_API_KEY"): monkeypatch.delenv(name,raising=False)
    with pytest.raises(ParseFailure) as caught: run(CompatibleProvider().extract(TEXT))
    assert caught.value.code == "ai_not_configured"
    monkeypatch.setenv("SMARTCAMPUS_AI_BASE_URL","http://insecure.invalid")
    with TestClient(create_app(tmp_path/"config.sqlite3",GRANTS,testing=True)) as client:
        client.post("/api/demo/session",json={"code":"unit-student"})
        assert client.post("/api/repair-parses",json={"text":TEXT,"request_version":0}).status_code == 503
        assert client.get("/api/repairs").status_code == 200
        assert client.post("/api/repairs",json=dict(request_id="manual-0001",device="空调",description="空调不制冷了",location="南湖 3 栋 512",phone="13800138000")).status_code == 201
    monkeypatch.setenv("SMARTCAMPUS_AI_PROVIDER","openai_compatible")
    monkeypatch.setenv("SMARTCAMPUS_AI_BASE_URL","https://example.invalid/v1")
    monkeypatch.setenv("SMARTCAMPUS_AI_MODEL","another-model")
    monkeypatch.setenv("SMARTCAMPUS_AI_API_KEY","unit-only")
    configured = CompatibleProvider.from_env()
    assert configured.name == "openai_compatible" and configured.model == "another-model"
    assert "unit-only" not in repr(configured.key)


def snapshot(path):
    with sqlite3.connect(path) as db:
        return [db.execute("SELECT * FROM " + name + " ORDER BY rowid").fetchall() for name in ("repairs","repair_history")]


@pytest.mark.parametrize("raw", [RAW,{**RAW,"device":None,"location":None}, {**RAW,"device":"电视"}])
def test_endpoint_role_origin_and_zero_business_writes(tmp_path,raw):
    path = tmp_path/"read-only.sqlite3"
    with TestClient(create_app(path,GRANTS,testing=True,repair_parser=RepairParser(extract(raw)))) as client:
        body = {"text":TEXT,"request_version":7}
        assert client.post("/api/repair-parses",json=body).status_code == 401
        client.post("/api/demo/session",json={"code":"unit-staff"})
        assert client.post("/api/repair-parses",json=body).status_code == 403
        client.post("/api/demo/session",json={"code":"unit-student"})
        client.post("/api/repairs",json=dict(request_id="existing-0001",device="空调",description="旧工单空调不制冷了",location="南湖 3 栋 512",phone="13800138000"))
        before = snapshot(path)
        assert client.post("/api/repair-parses",json=body,headers={"Origin":"https://untrusted.invalid"}).status_code == 403
        result = client.post("/api/repair-parses",json=body)
        assert result.status_code == (502 if raw["device"] == "电视" else 200)
        if result.status_code == 200:
            assert result.json()["request_version"] == 7 and result.json()["origin"] == "online_ai"
            assert result.json()["provider"] == "deepseek"
        assert snapshot(path) == before


@pytest.mark.parametrize("body", [dict(text="x"*501,request_version=0),dict(text="",request_version=0),dict(text=" ",request_version=0),dict(text=TEXT,request_version=-1),dict(text=TEXT,request_version=True),dict(text=TEXT,request_version=0,phone="13800138000")])
def test_input_validation_does_not_call_provider(tmp_path,body):
    calls = []
    adapter = provider(lambda request: calls.append(request) or httpx.Response(200,json=envelope()))
    with TestClient(create_app(tmp_path/"input.sqlite3",GRANTS,testing=True,repair_parser=RepairParser(adapter))) as client:
        client.post("/api/demo/session",json={"code":"unit-student"})
        assert client.post("/api/repair-parses",json=body).status_code == 422
    assert not calls


def test_outside_is_not_sent_to_provider():
    adapter = provider(lambda request: pytest.fail("Out-of-scope text sent externally"))
    result = run(RepairParser(adapter).parse(ParseRequest(text="教室空调不制冷了",request_version=1),"s1"))
    assert result["origin"] == "server_validation" and result["provider"] is None


def test_deadline_inflight_and_rate_limits_release_resources():
    class Slow:
        name = "injection"
        async def extract(self,text):
            await asyncio.sleep(1)
    async def scenario():
        parser = RepairParser(Slow(),deadline=.02,per_minute=1)
        data = ParseRequest(text=TEXT,request_version=0)
        task = asyncio.create_task(parser.parse(data,"s1"))
        await asyncio.sleep(.001)
        with pytest.raises(HTTPException) as busy: await parser.parse(data,"s1")
        assert busy.value.status_code == 429
        with pytest.raises(HTTPException) as timeout: await task
        assert timeout.value.status_code == 504 and not parser.active
        with pytest.raises(HTTPException) as rate: await parser.parse(data,"s1")
        assert rate.value.status_code == 429
    run(scenario())


def test_unexpected_provider_error_is_sanitized():
    class Broken:
        name = "injection"
        async def extract(self,text): raise RuntimeError("sensitive text")
    with pytest.raises(HTTPException) as caught: run(RepairParser(Broken()).parse(ParseRequest(text=TEXT,request_version=0),"s1"))
    assert caught.value.status_code == 502 and "sensitive" not in caught.value.detail
