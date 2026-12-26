# SolveX

SolveX analyzes a programming problem, plans an algorithm, generates code and reviews the result. Local development supports text and screenshots. Public BYOK accepts text jobs only. Sample execution requires Judge0.

## Bring your own key

Open AI Config and add any combination of Gemini, OpenAI and Anthropic keys. Choose Save changes. Blank fields keep existing keys. Use Remove and save to forget one key, or refresh to forget them all. Providers can bill your account. With all three keys and automatic routing, Gemini analyzes, Anthropic plans and reviews, and OpenAI writes code. Solver assignments show the available alternatives for each role.

The [free deployment](DEPLOYMENT.md) supports text jobs only. Render sleeps after 15 idle minutes, takes about a minute to wake and loses local history on restart. One solve runs at a time. A typical first pass uses four model calls. The default cap is 12 attempts including retries, and an error can stop a run earlier. Vercel Hobby is for personal, non-commercial use.

## How it works

LangGraph coordinates up to five stages. A provider error can stop a job before judging.

1. **Analyzer** — parses the problem statement into structured constraints, category, and sample I/O.
2. **Strategist** — picks an algorithmic approach given the constraints.
3. **Coder** — writes the solution in the requested language.
4. **Reviewer** — checks the solution for correctness/style issues before it's judged.
5. **Judge** — uses [Judge0](https://rapidapi.com/judge0-official/api/judge0-ce) when configured. A failing test can send the code back for revision within the iteration limit. Missing or unavailable judging ends the run without verification.

A memory layer (episodic, semantic, procedural, temporal — backed by local JSON + ChromaDB) lets the pipeline learn from past attempts over time, and the router selects available model aliases for each role. BYOK uses only the keys submitted for that request. If a preferred key is missing, automatic selection tries Anthropic, OpenAI and Gemini in that order. Provider errors do not trigger a switch to another provider.

## Stack

- **Backend**: FastAPI, LangGraph, LiteLLM (multi-provider AI routing), ChromaDB
- **Frontend**: React, TypeScript, Vite, Tailwind
- **Runtime**: Python 3.13 and Node.js 22.x (22.20 or later in that series for the full toolchain)

## Getting started

Follow [SETUP.md](./SETUP.md) for local BYOK setup with Python 3.13 and Node 22.x. Start the backend and frontend in separate terminals. Enter provider keys in AI Config. Keep them out of frontend environment variables.

## Configuration

See `backend/.env.example` and `frontend/.env.example` for example settings. In server-key mode, generation requires a configured provider key. Production also requires a guest session secret, HTTPS origins and Redis configuration. See [DEPLOYMENT.md](DEPLOYMENT.md) for the settings for each mode.

Only a result with status `passed` counts as verified against the supplied samples. Without a Judge0 key, generated code can still be returned as `unverified`. Gemini was tested live (partially). OpenAI and Anthropic were mocked only. Live Judge0 execution remains unverified.

The router omits temperature for OpenAI and Anthropic. Temperature handling for both providers was tested with mocked HTTP only. Acceptance by their real APIs remains unverified. See the [offline compatibility checks](docs/CHECK_MODELS.md).

### If you see a rate limit

Gemini quotas are applied to the Google Cloud project, so replacing an API key
from the same project does not reset the quota. In Google AI Studio, open the
project's **Rate limits** page and check the model row and the request-per-minute,
token-per-minute, and request-per-day limits against current usage. A few solves
can exhaust a free-tier quota. Server-key mode supports `MODEL_FAST` for the Analyzer and Reviewer when the provider matches. BYOK uses the approved model list. For Gemini 4 Hydrogen, the Strategist and Coder request a low thinking level. Token limits and `JUDGE_MAX_ITERATIONS` also affect usage.

## Deployment

A `Dockerfile` and `docker-compose.yml` are included for the backend. In production, set `APP_ENV=production` — the app will refuse to start unless a guest session secret and valid HTTPS `CORS_ORIGINS` are set. If `MEMORY_BACKEND=chroma`, Chroma must also start successfully; otherwise production boot fails instead of silently falling back to JSON.

## License

MIT

# Run locally on Windows

The optional development launcher below uses port 8001. For local BYOK, first complete the environment setup in [SETUP.md](SETUP.md) and use the same backend shell. Restart the backend after changing process environment variables. BYOK ignores server provider keys.

Backend terminal:

```powershell
cd .\backend
$env:BACKEND_PORT = '8001'
.\venv\Scripts\python.exe -u dev_server.py 2>&1 | Tee-Object -FilePath .\dev.log
```

Frontend terminal:

```powershell
cd .\frontend
$env:DEV_API_PORT = '8001'
npm run dev -- --host 127.0.0.1
```

Open `http://127.0.0.1:5173`; the backend is at `http://127.0.0.1:8001`.
The Vite proxy targets `127.0.0.1` so `localhost` cannot resolve to a different
IPv6 listener. Docker Desktop may hold port 8000; this setup uses 8001 instead.
Before starting, check for port clashes with `netstat -ano | findstr :8001`
and `netstat -ano | findstr :5173`. The launcher
`powershell -ExecutionPolicy Bypass -File .\scripts\dev.ps1` checks both ports,
clears placeholder-looking inherited values in its own process, and prints the
two commands and URLs. Run the backend command in a visible
terminal so Windows can deliver Uvicorn's reload control event; run the frontend
command in a second terminal.

With BYOK, startup logs cannot confirm per-request routing. After an intentional solve, check the provider labels in the result or the model and role in the backend `ai_call` events. Keep credentials and request bodies out of logs.

If the browser shows a Vite “Not Found” response, verify that the backend is
running on 8001, the frontend terminal has `DEV_API_PORT` set to 8001, and the
proxy request uses `/api/...` (for example, `/api/health`). Restart Vite after
changing its environment variable. Check the backend with
`curl.exe http://127.0.0.1:8001/health` and the proxy with
`curl.exe http://127.0.0.1:5173/api/health`.
# Local solve jobs

Solve jobs are stored in local SQLite (`backend/memory/data/solve_jobs.sqlite3`).
This job runner supports a single instance only. A restart loses running jobs;
their next poll returns `job_not_found`. Completed snapshots are guest-scoped and expire after one hour. Restart recovery requires the database and the guest session to survive.
