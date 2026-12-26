# Checking model configuration

`backend/scripts/check_models.py` loads the backend environment and sends a request for each configured model alias with a server key. Multiple aliases can use the same model. A 503 can trigger one retry after ten seconds. The API server uses a separate retry policy. This script cannot check browser BYOK credentials. Run it only when you intend to contact providers. Never paste a key into a command, chat, issue or document.

## Safe mocked example

The following PowerShell commands set the requested placeholders and run the script with the dotenv loader and provider client replaced in memory. The mock raises an error instead of opening a network connection. Run them from the repository root:

```powershell
$env:GEMINI_API_KEY = 'invalid-placeholder'
$env:MODEL_GEMINI = 'gemini/placeholder-model'
@'
import os, runpy, sys, types
dotenv = types.ModuleType('dotenv')
dotenv.load_dotenv = lambda *args, **kwargs: None
sys.modules['dotenv'] = dotenv
config = types.ModuleType('config')
config.settings = types.SimpleNamespace(anthropic_api_key=None, openai_api_key=None, gemini_api_key=os.environ['GEMINI_API_KEY'])
sys.modules['config'] = config
litellm = types.ModuleType('litellm')
def completion(**kwargs):
    raise RuntimeError('mocked completion; network disabled')
litellm.completion = completion
sys.modules['litellm'] = litellm
router = types.ModuleType('utils.ai_router')
router.MODELS = {'gemini': os.environ['MODEL_GEMINI']}
sys.modules['utils.ai_router'] = router
runpy.run_path('backend/scripts/check_models.py', run_name='__main__')
'@ | python -
Remove-Item Env:GEMINI_API_KEY
Remove-Item Env:MODEL_GEMINI
```

This deliberately does not verify provider access. Its expected result is:

| Role | Model | Result |
| --- | --- | --- |
| gemini | gemini/placeholder-model | `ERROR`: mocked completion; network disabled |

These identifiers come from `backend/config.py` and `backend/credentials.py`. Gemini was tested live (partially). Hydrogen returned responses, timed out and returned HTTP 503 on different requests. Successful generation with Gemini 3.8 Flash remains unverified. OpenAI and Anthropic were mocked only. Live Judge0 execution remains unverified.

| Configuration | Model identifier | Reference |
| --- | --- | --- |
| Claude | `anthropic/claude-sonnet-5-5` | [Anthropic models overview](https://docs.anthropic.com/en/docs/about-claude/models/overview) |
| GPT-4o role | `openai/gpt-6.1-sol` | [OpenAI models](https://platform.openai.com/docs/models) |
| GPT-4o-mini role | `openai/gpt-6-luna` | [OpenAI models](https://platform.openai.com/docs/models) |
| Gemini defaults (`gemini_model` and `gemini_flash_model`) | `gemini/gemini-4-hydrogen` | [Gemini API models](https://ai.google.dev/gemini-api/docs/models) |
| Optional BYOK Flash selection | `gemini/gemini-3.8-flash` | [Gemini API models](https://ai.google.dev/gemini-api/docs/models) |

Server model settings accept IDs with or without a provider prefix. BYOK uses the approved defaults and supports the explicit Gemini Flash selection. Changing server model overrides does not change the BYOK defaults.

### Offline checks with LiteLLM 1.101.3

All five identifiers in the table resolve to their intended provider with `get_llm_provider`. The bundled cost map has an entry for Gemini 3.8 Flash. It lacks entries for Hydrogen, Claude Sonnet 5.5, GPT 6.1 Sol and GPT 6 Luna. Treat these misses as missing cost metadata. Provider resolution alone cannot establish account access.

LiteLLM 1.101.3 lists temperature for Claude Sonnet 5.5, but the downloaded model map disables sampling for that model. With this map, LiteLLM rejects 0.1 before sending the request. Both default OpenAI models also reject 0.1 during local validation with reasoning active.

The configuration allowlist sends temperature only to Gemini 4 Hydrogen. Gemini Flash omits it even when the adapter would supply a default. Downloaded metadata does not select the sampling policy. If LiteLLM raises an UnsupportedParamsError naming temperature, the router retries once without that field. OpenAI and Anthropic temperature handling was tested with mocked HTTP only. Acceptance by their real APIs remains unverified.

## Step 3: Run it

This command sends a real request only for roles whose provider key is set. Run it only when you intend to contact those providers. Open PowerShell in the `backend` folder, then run:

```powershell
.\venv\Scripts\python.exe scripts\check_models.py
```

Run it from `backend`, not from `scripts`. The script loads `.env` from the backend directory when it is run. It retries a 503 once after 10 seconds and exits with code 1 if any configured role fails. Never paste your key.

In development, leave `REDIS_URL` empty unless Redis is running locally. A non-empty URL makes app components attempt Redis operations and can make startup or requests fail when Redis is unavailable.

## Step 4: Read the result

| You see | Meaning | What to do |
| --- | --- | --- |
| `OK` for a role | The completion call returned without an exception | Check response quality and end-to-end solving separately. |
| `SKIPPED <role> (no key)` | That provider has no configured key | No request was sent for that role. |
| Model not found / 404 | The ID may be incorrect or unavailable to the project | Check the provider’s model list and account permissions. |
| Authentication / 401 / 403 | Credentials or permissions may be invalid | Check the provider, project, key restrictions and access. |
| 429 / quota | A rate or usage limit was reached | Check the provider limits and retry instructions. |
| `ModuleNotFoundError` | The wrong Python environment is running the script | Run it with the backend virtual environment's Python from the `backend` directory. |
| No configured key | The role lacks a usable server key | Check the active environment and mode. BYOK ignores server provider keys. |

A missing price entry can affect cost estimates. Check usage in the provider dashboard.
