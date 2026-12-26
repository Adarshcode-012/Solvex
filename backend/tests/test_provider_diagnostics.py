import asyncio
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

from credentials import Credentials, current
from utils import ai_router


@pytest.mark.parametrize("status,code", [
    (400, "ai_request_rejected"),
    (404, "ai_model_unavailable"),
    (503, "ai_unavailable"),
    (None, "ai_provider_failed"),
])
def test_safe_byok_failure(monkeypatch, capsys, status, code):
    monkeypatch.setattr(ai_router.settings, "byok_mode", True)
    monkeypatch.setattr(asyncio, "sleep", AsyncMock())
    secret = "synthetic-private-credential"

    async def fail(**kwargs):
        error = RuntimeError(f"{secret} private-prompt")
        error.status_code = status
        raise error

    completion = AsyncMock(side_effect=fail)
    monkeypatch.setattr(ai_router, "acompletion", completion)
    token = current.set(Credentials("gemini", secret, None))
    try:
        with pytest.raises(ai_router.AIProviderError) as caught:
            asyncio.run(ai_router.call_ai("analyzer", [{"role": "user", "content": "private-prompt"}]))
    finally:
        current.reset(token)

    assert caught.value.code == code
    assert completion.await_count == (3 if status == 503 else 1)
    if status:
        assert f"HTTP {status}" in str(caught.value)
    output = str(caught.value) + str(capsys.readouterr())
    assert secret not in output
    assert "private-prompt" not in output


@pytest.mark.asyncio
@pytest.mark.parametrize("budget", [1, 3])
async def test_strategist_retries_within_solve_budget(monkeypatch, budget):
    monkeypatch.setattr(ai_router.settings, "byok_mode", True)
    monkeypatch.setattr(ai_router.settings, "ai_max_calls_per_solve", budget)
    monkeypatch.setattr(ai_router.settings, "ai_min_seconds_between_calls", 0)
    sleep = AsyncMock()
    monkeypatch.setattr(asyncio, "sleep", sleep)
    unavailable = ai_router.ServiceUnavailableError(
        "temporarily unavailable", model=ai_router.MODELS["gemini"], llm_provider="gemini"
    )
    unavailable.response = SimpleNamespace(headers={"retry-after": "3"})
    response = SimpleNamespace(usage=None, choices=[SimpleNamespace(message=SimpleNamespace(content="ok"))])
    completion = AsyncMock(side_effect=[unavailable, response])
    monkeypatch.setattr(ai_router, "acompletion", completion)
    events = []
    token = current.set(Credentials("gemini", "synthetic-private-credential", None))
    try:
        with ai_router.ai_request_scope(), ai_router.ai_progress_scope(events.append):
            if budget == 1:
                with pytest.raises(ai_router.AIProviderError) as caught:
                    await ai_router.call_ai("strategist", [])
                assert caught.value.code == "ai_unavailable"
                sleep.assert_not_awaited()
                assert completion.await_count == 1
            else:
                assert await ai_router.call_ai("strategist", []) == ("ok", "gemini")
                sleep.assert_awaited_once_with(3)
                assert completion.await_count == 2
    finally:
        current.reset(token)
    assert [event["status"] for event in events] == ["started", "failed" if budget == 1 else "done"]
