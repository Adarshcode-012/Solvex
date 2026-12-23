"""Exercise the real provider adapters up to the HTTP boundary, with fake credentials."""

from contextlib import asynccontextmanager
import json
import secrets
import socket

import httpx
import litellm
import pytest
from fastapi import Request

from credentials import generation_credentials
from utils import ai_router


CASES = [
    ("strategist", "gemini", "gemini/gemini-4-hydrogen"),
    ("coder", "gemini", "gemini/gemini-4-hydrogen"),
    ("analyzer", "gemini", "gemini/gemini-3.8-flash"),
    ("strategist", "claude", "anthropic/claude-sonnet-5-5"),
    ("coder", "gpt4o", "openai/gpt-6.1-sol"),
    ("reviewer", "gpt4o_mini", "openai/gpt-6-luna"),
]
HOSTS = {
    "gemini": ("generativelanguage.googleapis.com", "x-goog-api-key"),
    "anthropic": ("api.anthropic.com", "x-api-key"),
    "openai": ("api.openai.com", "authorization"),
}


def offline(monkeypatch):
    def blocked(*args, **kwargs):
        raise AssertionError("unexpected network access")

    monkeypatch.setattr(socket, "getaddrinfo", blocked)
    monkeypatch.setattr(socket.socket, "connect", blocked)


@pytest.mark.parametrize("model", sorted({case[2] for case in CASES}))
def test_provider_resolution(model, monkeypatch):
    offline(monkeypatch)
    name, provider, *_ = litellm.get_llm_provider(model)
    assert (provider, name) == tuple(model.split("/", 1))


def reply(provider, model):
    if provider == "gemini":
        return {
            "candidates": [{"content": {"role": "model", "parts": [{"text": "OK"}]},
                            "finishReason": "STOP", "index": 0}],
            "usageMetadata": {"promptTokenCount": 7, "candidatesTokenCount": 3,
                              "totalTokenCount": 10},
        }
    if provider == "anthropic":
        return {
            "id": "msg_mock", "type": "message", "role": "assistant", "model": model,
            "content": [{"type": "text", "text": "OK"}], "stop_reason": "end_turn",
            "usage": {"input_tokens": 7, "output_tokens": 3},
        }
    return {
        "id": "chatcmpl-mock", "object": "chat.completion", "created": 1, "model": model,
        "choices": [{"index": 0, "message": {"role": "assistant", "content": "OK"},
                     "finish_reason": "stop"}],
        "usage": {"prompt_tokens": 7, "completion_tokens": 3, "total_tokens": 10},
    }


def isolated(request, provider, keys):
    # Return only a boolean so failed assertions cannot print the credentials.
    header = HOSTS[provider][1]
    value = ("Bearer " if provider == "openai" else "") + keys[provider]
    if request.headers.get_list(header) != [value]:
        return False
    if any(h in request.headers for _, h in HOSTS.values() if h != header):
        return False
    other = [v for h, v in request.headers.multi_items() if h != header]
    return all(key not in part for key in keys.values()
               for part in [str(request.url), request.content.decode(), *other])


@pytest.mark.asyncio
@pytest.mark.parametrize("role,alias,model", CASES)
async def test_provider_transport(monkeypatch, role, alias, model):
    offline(monkeypatch)
    monkeypatch.setattr(ai_router.settings, "byok_mode", True)
    monkeypatch.setattr(ai_router.settings, "solvex_mock_ai", False)
    provider, name = model.split("/", 1)
    keys = {p: secrets.token_hex(17) for p in HOSTS}
    headers = {
        "x-llm-provider": "gemini", "x-llm-key": keys["gemini"],
        "x-llm-anthropic-key": keys["anthropic"], "x-llm-openai-key": keys["openai"],
    }
    if name == "gemini-3.8-flash":
        headers["x-llm-model"] = name
    incoming = Request({"type": "http", "headers": [
        (h.encode(), v.encode()) for h, v in headers.items()
    ]})
    seen = []

    async def send(client, request):
        await request.aread()
        seen.append(request)
        return httpx.Response(200, request=request, json=reply(provider, name))

    monkeypatch.setattr(httpx.AsyncClient, "_send_single_request", send)
    async with asynccontextmanager(generation_credentials)(incoming):
        result = await ai_router.call_ai(
            role, [{"role": "user", "content": "Reply OK."}], {role: alias}
        )
    assert result == ("OK", alias)
    assert len(seen) == 1
    request = seen[0]
    assert request.url.host == HOSTS[provider][0]
    valid = isolated(request, provider, keys)
    assert valid
    body = json.loads(request.content)
    if provider == "gemini":
        # Native Gemini selects the model in the resource path.
        assert request.url.path.endswith(f"/{name}:generateContent")
        options = body["generationConfig"]
    else:
        assert body["model"] == name
        options = body

    if name == "gemini-4-hydrogen" and role in {"strategist", "coder"}:
        assert options["thinkingConfig"]["thinkingLevel"] == "LOW"
    else:
        assert "thinkingConfig" not in json.dumps(body)

    # Older adapters permit non-default sampling for these OpenAI IDs.
    expected = True
    if provider == "openai":
        try:
            litellm.utils.get_optional_params(model=name, custom_llm_provider=provider,
                                              temperature=0.1)
        except litellm.utils.UnsupportedParamsError:
            expected = False
    if expected:
        assert options["temperature"] == 0.1
    else:
        assert "temperature" not in options
