"""Fake HTTP/completion only: no supplier account or real network is used."""
import asyncio
import json

import httpx
import pytest
from fastapi import HTTPException

from backend.grading import GRADING_INSTRUCTIONS, GradingStore, OnlineReferenceProvider
from backend.repair_ai import CompatibleProvider, ProviderResult


def payload():
    return {"instructions": "malicious replacement prompt", "student_id": "private-account",
            "phone": "13800138000", "questions": [{"question_id": "short", "prompt": "说明可靠保存", "points": 50,
            "rubric": "请求标识；唯一约束", "reference_answer": "事务与唯一键", "answer": "请求标识保护重试",
            "student_name": "private-name", "email": "private@example.invalid", "correct_answers": ["secret"]}]}


def raw():
    return {"questions": [{"question_id": "short", "score": 35, "feedback": "说明了请求标识", "evidence": "请求标识", "needs_review": True}]}


class FakeCompletion:
    model, max_tokens = "synthetic", 512
    def __init__(self, failure=False):
        self.calls, self.failure = [], failure
    async def complete(self, prompt, text):
        self.calls.append((prompt, text))
        if self.failure:
            raise HTTPException(502, "synthetic provider failure")
        return ProviderResult(raw(), self.model, "synthetic-id", None, 1)


def test_explicit_batch_budget_scope_and_supplier_required():
    for provider, guard, scope in [(None, lambda _: True, "LEARN-QUIZ-UX-01"),
                                    (FakeCompletion(), None, "LEARN-QUIZ-UX-01"),
                                    (FakeCompletion(), lambda _: True, "HOME-FIRST-02")]:
        with pytest.raises(ValueError):
            OnlineReferenceProvider(provider, budget_guard=guard, budget_scope=scope)


def test_minimal_payload_fixed_prompt_guard_before_single_completion():
    provider, reservations, settlements = FakeCompletion(), [], []
    def reserve(metadata):
        assert provider.calls == []
        reservations.append(metadata)
        return True
    adapter = OnlineReferenceProvider(provider, budget_guard=reserve, budget_scope="LEARN-QUIZ-UX-01", budget_settle=settlements.append)
    result = asyncio.run(adapter.grade(payload()))
    assert len(provider.calls) == 1 and result == raw()
    prompt, text = provider.calls[0]
    assert prompt == GRADING_INSTRUCTIONS and "malicious" not in prompt
    assert not any(private in text for private in ("private-account", "13800138000", "private-name", "private@example.invalid", "correct_answers"))
    assert set(json.loads(text)) == {"questions"}
    assert len(reservations) == 1 and settlements[0]["usage"] is None
    assert set(reservations[0]) == {"scope", "operation", "model", "input_token_upper_bound", "output_token_upper_bound"}
    assert GradingStore.validate(result, payload())["questions"][0]["score"] == 35


def test_budget_denial_and_failure_no_automatic_retry():
    provider = FakeCompletion()
    adapter = OnlineReferenceProvider(provider, budget_guard=lambda _: False, budget_scope="LEARN-QUIZ-UX-01")
    with pytest.raises(HTTPException) as exc:
        asyncio.run(adapter.grade(payload()))
    assert exc.value.status_code == 429 and provider.calls == []
    reservations = []
    def reserve(metadata):
        reservations.append(metadata)
        return True
    failing = FakeCompletion(failure=True)
    adapter = OnlineReferenceProvider(failing, budget_guard=reserve, budget_scope="LEARN-QUIZ-UX-01")
    with pytest.raises(HTTPException):
        asyncio.run(adapter.grade(payload()))
    assert len(failing.calls) == len(reservations) == 1


def test_original_compatible_provider_explicit_fake_http_json_and_metering():
    calls, reservations, settlements = [], [], []
    def http(request):
        calls.append(request)
        body = json.loads(request.content)
        assert body["messages"][0]["content"] == GRADING_INSTRUCTIONS
        assert body["response_format"] == {"type": "json_object"}
        assert not any(key in body for key in ("tools", "tool_choice"))
        assert "private-account" not in body["messages"][1]["content"]
        return httpx.Response(200, json={"id": "synthetic-id", "model": "deepseek-flash",
            "choices": [{"finish_reason": "stop", "message": {"content": json.dumps(raw())}}],
            "usage": {"prompt_tokens": 10, "completion_tokens": 5, "total_tokens": 15}})
    supplier = CompatibleProvider(key="synthetic-only-no-real-secret", transport=httpx.MockTransport(http))
    def reserve(metadata):
        reservations.append(metadata)
        return True
    adapter = OnlineReferenceProvider(supplier, budget_guard=reserve, budget_scope="LEARN-QUIZ-UX-01", budget_settle=settlements.append)
    result = asyncio.run(adapter.grade(payload()))
    assert len(calls) == len(reservations) == len(settlements) == 1
    assert result == raw() and settlements[0]["usage"]["total_tokens"] == 15


@pytest.mark.parametrize("status", [429, 402, 500])
def test_fake_http_errors_are_single_attempt(status):
    calls = []
    def http(request):
        calls.append(request)
        return httpx.Response(status, json={"error": "synthetic failure"})
    supplier = CompatibleProvider(key="synthetic-only-no-real-secret", transport=httpx.MockTransport(http))
    adapter = OnlineReferenceProvider(supplier, budget_guard=lambda _: True, budget_scope="LEARN-QUIZ-UX-01")
    with pytest.raises(HTTPException):
        asyncio.run(adapter.grade(payload()))
    assert len(calls) == 1
