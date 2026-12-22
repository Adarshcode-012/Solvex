# SolveX setup

Use Python 3.13 and Node 22.x. Run the backend and frontend in separate terminals. Keep credentials out of source files, shell history and browser build variables.

## Local BYOK

From the repository root in PowerShell, create an isolated backend environment.

```powershell
Set-Location backend
py -3.13 -m venv venv
.\venv\Scripts\python.exe -m pip install -r requirements.txt
$env:BYOK_MODE = "true"
$env:MEMORY_BACKEND = "json"
$env:JUDGE_MAX_ITERATIONS = "3"
$env:LITELLM_LOCAL_MODEL_COST_MAP = "True"
.\venv\Scripts\python.exe -m uvicorn main:app --host 127.0.0.1 --port 8000
```

Check http://127.0.0.1:8000/health. Development uses in-memory limits by default. Use a local Redis URL for RATE_LIMIT_STORAGE_URI to test Redis-backed retries and limits. BYOK ignores server provider keys. With BYOK_MODE=false the local backend instead needs at least one server provider key. Use backend/.env.example for settings and leave existing private files alone.

In the second terminal from the repository root run

```powershell
Set-Location frontend
npm ci
npm run dev
```

Visit http://localhost:5173. Leave VITE_API_URL unset. Vite forwards /api to the backend. Open AI Config and enter one or more provider keys. Review the automatic solver assignments or select a provider for each role, then save. Blank fields preserve existing keys. Optional Judge0 execution needs a RapidAPI Judge0 key. Only a passed sample run counts as verified. Live Judge0 execution has not been confirmed. Submit a problem and check the generated code. Use Remove and Save changes to discard a single key or refresh to clear all keys. Local HTTP is only for loopback development.

## Production

Follow the [Render and Vercel guide](DEPLOYMENT.md) for the environment table, Redis setup and proxy checks. Never put secrets in frontend variables. The free public configuration accepts one text job at a time. Expect provider quotas on 4–12 calls, about a minute of cold start after 15 minutes idle and ephemeral history. Vercel Hobby is personal and non-commercial.
