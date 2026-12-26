import asyncio
import uuid
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

import main
from redis_fakes import FakeRedis
from utils import ai_router


@pytest.fixture
def redis(monkeypatch, tmp_path):
    fake = FakeRedis()
    monkeypatch.setattr(main, "_redis_client", fake)
    monkeypatch.setattr(main.job_store, "DB_PATH", tmp_path / "jobs.sqlite")
    main.limiter._storage.reset()
    yield fake
    main.limiter._storage.reset()


def test_hydrogen_strategy_timeout_identifies_stage_and_releases_slot(redis, monkeypatch):
    from test_job_persistence import _mock_ai_response, _poll_until_terminal

    monkeypatch.setattr(main.settings, "byok_mode", True)
    calls = []

    async def completion(**options):
        calls.append(options.get("thinkingConfig"))
        if len(calls) == 1:
            text = _mock_ai_response("analyzer")
            return SimpleNamespace(usage=None, choices=[SimpleNamespace(message=SimpleNamespace(content=text))])
        raise ai_router.LiteLLMTimeout("private upstream error", model=options["model"], llm_provider="gemini")

    monkeypatch.setattr(ai_router, "acompletion", completion)
    with TestClient(main.app) as client:
        start = client.post("/solve/jobs", json={"problem": "sum", "language": "cpp"},
                            headers={"X-LLM-Provider": "gemini", "X-LLM-Key": uuid.uuid4().hex})
        job = _poll_until_terminal(client, start.json()["job_id"]).json()
        assert client.get("/solve/availability").json()["available"]
    assert calls == [None, {"thinkingLevel": "LOW"}]
    assert job["events"][-1] == {"agent": "strategist", "status": "failed"}
    assert job["error"]["code"] == "ai_provider_timeout"
    assert "Strategist timed out waiting for gemini-4-hydrogen" in job["error"]["message"]
    assert "private upstream error" not in job["error"]["message"]
    assert job["error"]["request_id"] == start.headers["x-request-id"]


def test_coder_exhausting_budget_without_text_fails_at_coder(redis, monkeypatch):
    from test_job_persistence import _mock_ai_response, _poll_until_terminal

    monkeypatch.setattr(main.settings, "byok_mode", True)
    monkeypatch.setattr(main.settings, "coder_max_tokens", 4096)
    calls = []

    async def completion(**options):
        role = ("analyzer", "strategist", "coder")[len(calls)]
        calls.append((options["max_tokens"], options.get("thinkingConfig")))
        text = None if role == "coder" else _mock_ai_response(role)
        return SimpleNamespace(
            usage=SimpleNamespace(completion_tokens=4097 if role == "coder" else 100),
            choices=[SimpleNamespace(message=SimpleNamespace(content=text))],
        )

    monkeypatch.setattr(ai_router, "acompletion", completion)
    with TestClient(main.app) as client:
        start = client.post("/solve/jobs", json={"problem": "sum"},
                            headers={"X-LLM-Provider": "gemini", "X-LLM-Key": uuid.uuid4().hex})
        assert start.status_code == 202
        job = _poll_until_terminal(client, start.json()["job_id"]).json()
    assert calls[:2] == [(main.settings.analyzer_max_tokens, None),
                         (main.settings.strategist_max_tokens, {"thinkingLevel": "LOW"})]
    assert calls[2:] == [(4096, {"thinkingLevel": "LOW"})]
    assert job["status"] == "failed"
    assert job["events"][-1] == {"agent": "coder", "status": "failed"}
    assert job["error"]["code"] == "ai_output_limit"
    assert job["error"]["request_id"] == start.headers["x-request-id"]
    assert "Coder" in job["error"]["message"]


def test_gemini_flash_is_opt_in_and_request_scoped(redis, monkeypatch):
    from test_job_persistence import _poll_until_terminal

    monkeypatch.setattr(main.settings, "byok_mode", True)
    monkeypatch.setitem(ai_router.MODELS, "gemini", "gemini/server-override")
    models = []

    async def completion(model, **kwargs):
        models.append(model)
        return SimpleNamespace(usage=None, choices=[SimpleNamespace(message=SimpleNamespace(content="ok"))])

    async def solve(**kwargs):
        await ai_router.call_ai("strategist", [])
        return {"status": "unverified"}

    monkeypatch.setattr(ai_router, "acompletion", completion)
    monkeypatch.setattr(main, "solve_problem", solve)
    with TestClient(main.app) as client:
        client.get("/brain/stats")
        headers = {"X-LLM-Provider": "gemini", "X-LLM-Key": uuid.uuid4().hex,
                   "X-CSRF-Token": client.cookies["solvex_csrf"]}
        for model in ("gemini-3.8-flash", None):
            extra = {"X-LLM-Model": model} if model else {}
            start = client.post("/solve/jobs", json={"problem": "sum"}, headers=headers | extra)
            assert start.status_code == 202
            assert _poll_until_terminal(client, start.json()["job_id"]).json()["status"] == "complete"
        for provider, model in [("openai", "gemini-3.8-flash"), ("gemini", "arbitrary-model")]:
            invalid = headers | {"X-LLM-Provider": provider, "X-LLM-Model": model}
            assert client.post("/solve/jobs", json={"problem": "sum"}, headers=invalid).status_code == 422
    assert models == ["gemini/gemini-3.8-flash", ai_router.BYOK_MODELS["gemini"]]


@pytest.mark.parametrize("with_claude", [False, True])
def test_multi_provider_job(redis, monkeypatch, with_claude, capsys):
    from test_job_persistence import _poll_until_terminal
    from logger import redact
    from credentials import judge_key

    monkeypatch.setattr(main.settings, "byok_mode", True)
    keys = {name: uuid.uuid4().hex for name in ("gemini", "openai", "anthropic", "judge")}
    headers = {
        "X-LLM-Provider": "gemini", "X-LLM-Key": keys["gemini"],
        "X-LLM-OpenAI-Key": keys["openai"], "X-Judge0-Key": keys["judge"],
        "X-LLM-Model": "gemini-3.8-flash",
    }
    if with_claude:
        headers["X-LLM-Anthropic-Key"] = keys["anthropic"]
    sent = [value for value in headers.values() if value in keys.values()]
    calls = []

    async def completion(model, api_key, **kwargs):
        provider = model.split("/")[0]
        assert api_key == keys[provider]
        if provider == "openai":
            assert kwargs["client"].api_key == api_key
        calls.append(model)
        return SimpleNamespace(usage=None, choices=[SimpleNamespace(message=SimpleNamespace(content=" ".join(sent)))])

    async def solve(**kwargs):
        assert judge_key(main.settings) == keys["judge"]
        assert all(value not in redact(" ".join(sent)) for value in sent)
        for role in ("analyzer", "strategist", "coder", "reviewer"):
            text, _ = await ai_router.call_ai(role, [])
            assert all(value not in text for value in sent)
        await ai_router.call_ai("coder", [], {"coder": "gemini"})
        return {"status": "unverified"}

    monkeypatch.setattr(ai_router, "acompletion", completion)
    monkeypatch.setattr(main, "solve_problem", solve)
    with TestClient(main.app) as client:
        routes = client.get("/ai-config").json()["byok_routes"]
        assert routes["strategist"] == ["anthropic", "openai", "gemini"]
        headers["X-CSRF-Token"] = client.cookies["solvex_csrf"]
        start = client.post("/solve/jobs", headers=headers, json={"problem": "sum"})
        assert start.status_code == 202
        end = _poll_until_terminal(client, start.json()["job_id"])
        assert end.json()["status"] == "complete"
        for bad in ({"X-LLM-Gemini-Key": keys["gemini"]}, {"X-LLM-OpenAI-Key": "invalid key"}):
            assert client.post("/solve/jobs", headers=headers | bad, json={"problem": "sum"}).status_code == 422
    flash = "gemini/gemini-3.8-flash"
    strategy = ai_router.BYOK_MODELS["claude" if with_claude else "gpt4o"]
    assert calls == [flash, strategy, ai_router.BYOK_MODELS["gpt4o"], strategy, flash]
    output = str((capsys.readouterr(), start.text, end.text)).encode() + main.job_store.DB_PATH.read_bytes()
    assert all(key.encode() not in output for key in sent)


def test_public_keyless_job_checks(redis, monkeypatch):
    monkeypatch.setattr(main.settings, "byok_mode", True)
    monkeypatch.setattr(main.settings, "app_env", "production")
    monkeypatch.setattr(main.settings, "trusted_proxies", "10.0.0.0/8")
    with TestClient(main.app, base_url="https://test", client=("10.0.0.4", 1234)) as client:
        client.get("/ai-config")
        body = {"problem": "sum"}
        assert client.post("/solve/jobs", json=body).status_code == 403
        headers = {"X-CSRF-Token": client.cookies["solvex_csrf"]}
        for i in range(12):
            headers["X-Forwarded-For"] = f"192.0.2.{i}, 203.0.113.9, 10.0.0.3"
            response = client.post("/solve/jobs", json=body, headers=headers)
            assert response.status_code == (401 if i < 10 else 429)
            if i >= 10:
                assert int(response.headers["Retry-After"]) > 0
        headers["X-Forwarded-For"] = "203.0.113.10, 10.0.0.3"
        assert client.post("/solve/jobs", json=body, headers=headers).status_code == 401


def test_returning_guest_job_retry(redis, monkeypatch):
    calls = []

    async def solve(**kwargs):
        calls.append(kwargs)
        return {"status": "unverified"}

    monkeypatch.setattr(main, "solve_problem", solve)
    with TestClient(main.app) as client:
        client.get("/brain/stats")
        headers = {"X-CSRF-Token": client.cookies["solvex_csrf"], "Idempotency-Key": str(uuid.uuid4())}
        for _ in range(2):
            response = client.post("/solve/jobs", json={"problem": "sum"}, headers=headers)
            assert response.status_code == 202
            assert "x-ratelimit-limit" in response.headers
            assert response.json()["job_id"] == next(iter(redis.cache.values()))
    assert len(calls) == 1
    assert 600 in redis.values.values()

@pytest.mark.parametrize("budget", [1, 12])
def test_graph_budget_and_isolation(redis, monkeypatch, capsys, caplog, budget):
    from test_job_persistence import _mock_ai_response, _poll_until_terminal
    from credentials import current

    monkeypatch.setattr(main.settings, "byok_mode", True)
    monkeypatch.setattr(main.settings, "ai_max_calls_per_solve", budget)
    monkeypatch.setattr(main.settings, "judge0_api_key", "unused-server-value")
    keys = [uuid.uuid4().hex for _ in range(5)]
    calls = []
    roles = ("analyzer", "strategist", "coder", "reviewer")

    async def completion(api_key, model, **kwargs):
        calls.append((api_key, model))
        await asyncio.sleep(0.01)
        text = _mock_ai_response(roles[(len(calls) - 1) % min(4, budget)])
        return SimpleNamespace(usage=None, choices=[SimpleNamespace(message=SimpleNamespace(content=text))])

    monkeypatch.setattr(ai_router, "acompletion", completion)
    responses = []
    with TestClient(main.app) as client:
        for key in keys:
            client.cookies.clear()
            headers = {"X-LLM-Provider": "gemini", "X-LLM-Key": key, "Idempotency-Key": str(uuid.uuid4())}
            start = client.post("/solve/jobs", json={"problem": "sum"}, headers=headers)
            assert start.status_code == 202
            end = _poll_until_terminal(client, start.json()["job_id"])
            responses.extend([start.text, end.text])
            if budget == 1:
                assert end.json()["error"]["code"] == "ai_call_limit"
            else:
                assert end.json()["result"]["verified"] is False
    assert current.get() is None
    assert calls == [(key, ai_router.MODELS["gemini"]) for key in keys for _ in range(min(4, budget))]
    output = capsys.readouterr()
    data = str((responses, output, caplog.text, redis.cache, redis.values, main._solve_jobs)).encode()
    data += main.job_store.DB_PATH.read_bytes()
    assert all(key.encode() not in data for key in keys)


def test_rejected_credential_and_bounds(redis, monkeypatch, capsys):
    from test_job_persistence import _poll_until_terminal

    monkeypatch.setattr(main.settings, "byok_mode", True)
    calls = []
    key = uuid.uuid4().hex

    async def fail(**kwargs):
        calls.append(1)
        main.log.warning("provider", detail=key)
        raise ai_router.AuthenticationError(key, llm_provider="openai", model="test")

    monkeypatch.setattr(ai_router, "acompletion", fail)
    with TestClient(main.app) as client:
        post = lambda: client.post("/solve/jobs", json={"problem": "one"})
        assert post().status_code == 401
        client.headers.update({"X-LLM-Provider": "openai", "X-LLM-Key": "invalid value"})
        assert post().status_code == 422
        client.headers.update({"X-LLM-Key": key})
        for path in ("/solve/jobs", "/solve"):
            response = client.post(path, json={"problem": "x" * 50001})
            assert response.status_code == 422 and "xxxx" not in response.text
        assert client.post("/solve-image", headers={"content-length": "10485761"}).status_code == 413
        response = post()
        snapshot = _poll_until_terminal(client, response.json()["job_id"])
        assert "Your key was rejected by OpenAI" in snapshot.text
        assert client.get("/usage").json() == {}
    assert len(calls) == 1
    assert key not in str(capsys.readouterr()) + snapshot.text
    assert key.encode() not in main.job_store.DB_PATH.read_bytes()


@pytest.mark.asyncio
async def test_concurrent_submissions(redis, monkeypatch):
    import httpx
    from credentials import current

    monkeypatch.setattr(main.settings, "byok_mode", True)
    release = asyncio.Event()
    keys = [uuid.uuid4().hex for _ in range(5)]
    seen = []

    async def completion(api_key, **kwargs):
        seen.append(api_key)
        await release.wait()
        return SimpleNamespace(usage=None, choices=[SimpleNamespace(message=SimpleNamespace(content="ok"))])

    async def solve(**kwargs):
        await ai_router.call_ai("coder", [])
        return {"status": "unverified"}

    monkeypatch.setattr(main, "solve_problem", solve)
    monkeypatch.setattr(ai_router, "acompletion", completion)
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=main.app), base_url="http://test") as client:
        responses = await asyncio.gather(*(client.post("/solve/jobs", json={"problem": "sum"},
            headers={"X-LLM-Provider": "gemini", "X-LLM-Key": key}) for key in keys))
        busy = await client.get("/solve/availability")
        release.set()
        for _ in range(100):
            if not main._solve_slot.locked():
                break
            await asyncio.sleep(0.01)
        assert busy.json() == {"available": False}
        assert busy.headers["cache-control"] == "no-store"
        assert (await client.get("/solve/availability")).json() == {"available": True}
    for response in responses:
        if response.status_code == 429:
            assert response.json()["detail"]["code"] == "server_busy"
            assert response.headers["x-request-id"]
    assert [r.status_code for r in responses].count(202) == 1
    assert all(r.status_code == 202 or (r.status_code == 429 and "retry-after" in r.headers) for r in responses)
    assert seen == [k for k, r in zip(keys, responses) if r.status_code == 202]
    assert current.get() is None


def test_production_byok_settings(monkeypatch):
    from config import Settings
    from pydantic import ValidationError

    with pytest.raises(ValidationError):
        Settings(_env_file=None, APP_ENV="prodution")
    settings = Settings(
        _env_file=None, APP_ENV="production", BYOK_MODE=True, MEMORY_BACKEND="json",
        GUEST_SESSION_SECRET=uuid.uuid4().hex, CORS_ORIGINS="https://example.org",
        REDIS_URL="redis://:testing@localhost/0", RATE_LIMIT_STORAGE_URI="redis://:testing@localhost/0",
    )
    assert not settings.gemini_api_key and not settings.available_keys
    assert settings.judge_max_iterations == 3


def test_snapshot_expiry_and_allowlist(redis, monkeypatch):
    store = main.job_store
    store.save("example", {"status": "complete", "unexpected": "private"})
    assert "unexpected" not in store.load("example")
    future = store.time.time() + 3601
    monkeypatch.setattr(store.time, "time", lambda: future)
    assert store.load("example") is None


def test_chunked_limit(redis):
    with TestClient(main.app) as client:
        response = client.post("/solve/jobs", content=iter([b" " * 700000] * 2),
                               headers={"Content-Type": "application/json"})
        assert response.status_code == 413


@pytest.mark.asyncio
async def test_five_overlapping_graph_contexts(redis, monkeypatch, capsys):
    from credentials import current, Credentials
    from test_job_persistence import _mock_ai_response

    monkeypatch.setattr(main.settings, "byok_mode", True)
    keys = [uuid.uuid4().hex for _ in range(5)]
    roles = ["analyzer", "strategist", "coder", "reviewer"]
    seen = {key: [] for key in keys}

    async def completion(api_key, model, **kwargs):
        await asyncio.sleep(0.01)
        assert current.get().key == api_key
        assert model.startswith(current.get().provider + "/")
        role = roles[len(seen[api_key])]
        seen[api_key].append(role)
        return SimpleNamespace(usage=None, choices=[SimpleNamespace(message=SimpleNamespace(content=_mock_ai_response(role)))])

    async def job(index, key):
        provider = ("anthropic", "openai", "gemini")[index % 3]
        token = current.set(Credentials(provider, key, None))
        job_id = uuid.uuid4().hex
        main._solve_jobs[job_id] = dict(user_id="guest_" + job_id, request_id=job_id, events=[], error=None)
        try:
            await main._execute_solve_job(job_id, "sum", "python", {"coder": "claude"}, "guest_" + job_id)
            assert main._solve_jobs[job_id]["status"] == "complete"
        finally:
            current.reset(token)
            main._solve_jobs.pop(job_id)

    monkeypatch.setattr(ai_router, "acompletion", completion)
    await asyncio.gather(*(job(i, key) for i, key in enumerate(keys)))
    assert all(calls == roles for calls in seen.values())
    output = str(capsys.readouterr()).encode() + main.job_store.DB_PATH.read_bytes()
    assert all(key.encode() not in output for key in keys)


def test_library_filter_scrubs_and_preserves_access_format():
    import logging
    from credentials import Credentials, current
    from logger import credential_filter

    value = uuid.uuid4().hex
    token = current.set(Credentials("openai", value, None))
    try:
        record = logging.makeLogRecord({"msg": "provider %s", "args": (value,)})
        assert credential_filter.filter(record)
        assert record.getMessage() == "provider [redacted]"
        access = logging.makeLogRecord({"name": "uvicorn.access", "args": ("peer", "GET", "/", "1.1", 200)})
        assert credential_filter.filter(access)
        assert len(access.args) == 5
    finally:
        current.reset(token)
