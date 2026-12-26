# Deploy SolveX

Use PowerShell 7 from the repository root. The account and hosting steps below are for the project owner. Everything involving a hosted service must be confirmed **after deploy**. Keep the public site private until the checks pass.

## 1. Generate a session secret

In a private terminal with transcription disabled, run the following command. It prints a fresh 32-byte session secret and the names of the settings. Store the secret in a password manager. Do not paste the output in chat, a ticket or a Git file.

```powershell
pwsh -NoProfile -File ./scripts/generate_secrets.ps1
```

## 2. Create Redis

Choose **Upstash Redis Free** for this small deployment. The [pricing page](https://upstash.com/pricing/redis) lists 500,000 commands per month. Budget for 250 MB of data. The page also lists 256 MB in its comparison table. [Upstash's comparison](https://upstash.com/kb/render-key-value-vs-upstash-redis-which-redis-for-your-render-app-2026) describes persistence and TLS. Each solve can consume multiple Redis commands. Monitor usage, latency and possible free-plan changes. A Redis outage can return 503 on protected routes.

[Render Key Value Free](https://render.com/pricing) offers 25 MB and 50 connections, with proximity to the backend in the same region. Its free data is in memory only. The [internal connection](https://render.com/docs/key-value) defaults to no password and fails this app's production password check. An authenticated URL with a password passes. External connections use TLS. Do not turn off the password guard.

1. Sign in to the Upstash console. Select **Redis → Create Database**, name it, choose a region near Singapore and select Free. Check the plan before creating it.
2. Open the database, then **Connect → TCP**. Copy the authenticated TLS URL for the read/write user. Use the [TCP URI](https://upstash.com/docs/redis/howto/connectclient) with the password included and the `rediss` scheme. REST endpoints and read-only tokens cannot perform rate-limit writes. Preserve URL encoding.
3. Save the URI privately. Its parsed password satisfies the guard. Connectivity, script support, eviction behavior and actual quotas need testing after deploy.

## 3. Create the backend

In Render, choose **New → Blueprint**, connect the GitHub repository, select the branch with the reviewed changes and choose the root `render.yaml`. Review the Docker service, Singapore region, Free plan, backend root and `/health` check. Use a single instance and one worker.

## 4. Supply Render environment settings

Fill the Blueprint prompts. To update them later, open **Dashboard → service → Environment**. Keep secret fields out of the repository.

| Name | Value |
| --- | --- |
| GUEST_SESSION_SECRET | `<generated-session-secret>` |
| REDIS_URL | `<authenticated-tls-tcp-uri>` |
| RATE_LIMIT_STORAGE_URI | `<same-authenticated-tls-tcp-uri>` |
| CORS_ORIGINS | `https://example.invalid` temporarily |
| TRUSTED_PROXIES | Empty until you have verified the addresses of all trusted hops |

Keep ADMIN_TOKEN unset. No provider keys or model overrides belong here. The Blueprint sets production mode, BYOK, JSON memory, three judge iterations and the bundled model map. Click **Apply** and wait for a healthy deployment. If the dashboard requires a nonempty proxy value, obtain verified proxy CIDRs first. Never trust the entire internet. With no trusted proxies, clients can share a proxy's rate budget.

## 5. Copy the Render origin

Open the service overview and copy its HTTPS address ending in `.onrender.com`. Open `/health` on that origin. Expect HTTP 200 and an OK status after deploy.

## 6. Configure the frontend rewrite

The script replaces exactly `https://replace-with-render-service.onrender.com`. Review the diff. Only the destination host should change.

```powershell
$render = Read-Host 'Paste the Render HTTPS origin'
./scripts/set_render_url.ps1 -RenderUrl $render
git status --short
git diff -- frontend/vercel.json
```

## 7. Commit the origin

On the deployment branch, with an otherwise empty index, run the commands below. Use the branch selected for deployment. The example assumes byok-deploy is still the deployment branch.

```powershell
git branch --show-current
git add -- frontend/vercel.json
git diff --cached --check
git diff --cached --stat
git commit -m "point frontend at render service"
git push origin byok-deploy
```

## 8. Create the Vercel frontend

Vercel [Hobby](https://vercel.com/legal/terms) is for personal, non-commercial use. Choose **Add New → Project → Import** and select the repository. Select Vite, set **Root Directory** to `frontend`, install command to `npm ci`, build to `npm run build`, output to `dist`, and Node.js to 22.x. Leave VITE_API_URL unset. Never add secrets to the frontend. Click **Deploy**. Check **Settings → Environments → Production** and the deployment's source commit to ensure the chosen branch includes the rewrite. Redeploy that branch if necessary.

## 9. Use the actual public URL

Open the successful deployment. Copy its stable production origin, including HTTPS and excluding a path or trailing slash. Preview domains change. In Render **Environment**, replace CORS_ORIGINS with that exact origin. Save and redeploy. Wait until the health check succeeds.

## 10. Check after deploy

Use a fresh one-minute rate window. These probes create a guest and exercise the missing-key counter without submitting a solve or calling a provider.

```powershell
$site = Read-Host 'Paste the Vercel HTTPS origin'
./scripts/post_deploy_check.ps1 -VercelUrl $site
```

Investigate any FAIL before sharing the site. The 12 spoofed requests should end in 429 with Retry-After. This establishes a shared limit across spoofed values. Confirm separate real clients have independent limits after deploy using a second network. Verify proxy addresses and forwarding behavior with the hosting providers before setting TRUSTED_PROXIES. Check that the proxy discards untrusted client forwarding headers.

## 11. Check one real solve after deploy

Open DevTools → Network, enter your own key in AI Config, save, and submit a small problem. Inspect header **names** privately. Generation credentials are allowed only on POSTs to `/api/solve`, `/api/solve/jobs`, `/api/solve-image` and `/api/explain`. Public mode uses jobs and hides image and explain. No GET may carry credentials. Refresh and confirm the panel has empty fields. Never export a HAR with credentials.

In Render **Logs**, find the request ID and check for unexpected header dumps, credential text, stack traces or repeated 5xx responses. Do not paste a secret into log search. If exposed, revoke the key immediately.

## 12. Operate and recover

- [Render Free](https://render.com/docs/free) sleeps after 15 idle minutes. A cold start takes about a minute. Local SQLite jobs and JSON memory can reset on restart or redeploy. A missing job requires a fresh submission.
- Only one solve runs at once. Provider free-tier quotas and timeouts still apply. Without the user's Judge0 key, results are **not verified**. Only passed samples count. Gemini was tested live partially. OpenAI and Anthropic were mocked only and remain untested live. Live Judge0 execution is unverified.
- For rollback, select the last healthy deployment in Vercel **Deployments** and use **Rollback**. In Render **Events**, select a compatible successful deployment and use **Rollback** if available. Otherwise revert the offending commit on a review branch, run CI and redeploy. Confirm the origin settings and repeat the checks.
- To rotate, generate a fresh session secret, replace it in Render and redeploy. Existing sessions expire. Reset Redis credentials in the provider console and replace both URI settings together. Verify health and revoke old credentials. Revoke AI and Judge0 keys in their respective dashboards and enter replacements only in the browser. Keep ADMIN_TOKEN unset.
