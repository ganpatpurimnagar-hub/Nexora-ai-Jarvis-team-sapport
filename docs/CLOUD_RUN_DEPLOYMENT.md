# Nexora AI — Google Cloud Run Deployment & API Reference

## Architecture Summary

- **Web App (`src/`)** and **Native Android App (`android-app/`)** communicate only with the **Nexora Node/Express Backend (`server.ts`)**.
- **Gemini AI Calls (`server/providers.ts`)** execute strictly on the server via `@google/genai` using `process.env.GEMINI_API_KEY`.
- The Gemini model is configurable at runtime without rebuilding Web or Android clients via:
  - `GEMINI_MODEL` (default: `gemini-4-hydrogen`)
  - `GEMINI_FALLBACK_MODEL` (default: `gemini-3.1-flash-lite`)
  - `GEMINI_TIMEOUT_MS` (clamped `5000–180000`, default: `60000`)

---

## Security & Access Hardening

1. **Server-Side Secrets Only**: Store `GEMINI_API_KEY`, `ENCRYPTION_SECRET`, `NEXORA_API_TOKEN`, `GITHUB_CLIENT_SECRET`, and `XAI_API_KEY` in Google Secret Manager or Cloud Run environment secrets — never in `VITE_*` variables or Android `BuildConfig`.
2. **Optional API Authentication (`NEXORA_API_TOKEN`)**: When set, all `/api/*` endpoints (except `GET /api/health` and `GET /api/github/status` / `GET /auth/callback` — note: `/api/health` is always public for Cloud Run health probes) require `Authorization: Bearer <token>` or `X-Nexora-Token`. Leave unset for open local/preview mode.
3. **CORS Allowlist**: Configure `APP_URL` and/or `CORS_ORIGINS` (comma-separated). Disallowed browser origins hitting `/api/*` receive `HTTP 403`.
4. **Rate Limiting**: Applied to `/api/conversations/:id/stream`, `/api/conversations/:id/summarize`, `/api/workspace/*`, `/api/tools/quick-search`, and `/api/download/*.zip`.
5. **SQLite At-Rest Encryption**: Set `ENCRYPTION_SECRET` (32+ characters) so stored GitHub OAuth/PAT tokens and third-party provider keys in SQLite are encrypted with AES-256-GCM.

---

## SQLite Persistence Note on Cloud Run

Cloud Run container filesystems are ephemeral across revisions and scale-to-zero restarts.
- For **single-instance stateful persistence** without changing the database engine, mount a Cloud Storage FUSE volume to `/app/data` and set `DB_PATH=/app/data/jarvis_studio.db`, and keep `--max-instances=1` (to avoid SQLite multi-writer lock contention).
- For **multi-instance autoscaling**, migrate persistence to Google Cloud SQL (PostgreSQL) or Firestore.

---

## Deploying to Google Cloud Run (Manual Command Checklist)

> Only run these commands when you have a GCP project, billing enabled, and explicit deployment approval.

```bash
# 1. Authenticate & set target project/region
gcloud config set project YOUR_GCP_PROJECT_ID
gcloud services enable run.googleapis.com artifactregistry.googleapis.com cloudbuild.googleapis.com secretmanager.googleapis.com

# 2. Store secrets in Google Secret Manager
printf '%s' 'YOUR_GEMINI_KEY' | gcloud secrets create GEMINI_API_KEY --data-file=-
printf '%s' "$(openssl rand -hex 32)" | gcloud secrets create ENCRYPTION_SECRET --data-file=-
printf '%s' "$(openssl rand -hex 24)" | gcloud secrets create NEXORA_API_TOKEN --data-file=-

# 3. Build & deploy from source using Dockerfile
gcloud run deploy nexora-ai-backend \
  --source . \
  --region asia-south1 \
  --allow-unauthenticated \
  --min-instances=0 \
  --max-instances=1 \
  --memory=1Gi \
  --set-env-vars="NODE_ENV=production,GEMINI_MODEL=gemini-4-hydrogen,GEMINI_FALLBACK_MODEL=gemini-3.1-flash-lite,DB_PATH=/app/data/jarvis_studio.db" \
  --set-secrets="GEMINI_API_KEY=GEMINI_API_KEY:latest,ENCRYPTION_SECRET=ENCRYPTION_SECRET:latest,NEXORA_API_TOKEN=NEXORA_API_TOKEN:latest"
```

After Cloud Run prints the HTTPS service URL (e.g. `https://nexora-ai-backend-xxxx.a.run.app`):
1. Set `APP_URL` on Cloud Run (`gcloud run services update nexora-ai-backend --update-env-vars="APP_URL=https://..."`).
2. Verify `GET https://YOUR_URL/api/health` returns `{"ok":true,"status":"healthy",...}`.
3. Enter that HTTPS URL and your `NEXORA_API_TOKEN` in the **Nexora Android App** (`Settings` or First-Run Setup) and/or Web Settings.

---

## Backend API Endpoints Reference

| Method & Path | Purpose | Rate Limited |
|---|---|---|
| `GET /api/health` | Cloud Run liveness & SQLite health check (always exempt from token auth) | No |
| `GET /api/providers`, `POST /api/providers`, `DELETE /api/providers/:id`, `POST /api/providers/test` | Inspect, save, test AI providers | No |
| `GET/POST /api/assistants`, `PUT/DELETE /api/assistants/:id`, `POST /api/assistants/:id/duplicate` | Manage Nexora / JARVIS & custom assistants | No |
| `GET/POST /api/teams`, `PUT/DELETE /api/teams/:id` | Manage multi-agent teams | No |
| `GET/POST /api/conversations`, `PUT/DELETE /api/conversations/:id`, `GET /api/conversations/:id/messages`, `POST /api/conversations/:id/clear` | Manage chats & message history | No |
| `POST /api/conversations/:id/stream` | SSE streaming AI responses & tool execution | Yes (`aiLimiter`) |
| `POST /api/conversations/:id/summarize` | Coordinator summary & optional Memory Vault save | Yes (`aiLimiter`) |
| `PUT/DELETE /api/messages/:id` | Edit or delete chat messages | No |
| `POST /api/tools/quick-search` | Wikipedia & public Web lookup | Yes (`searchLimiter`) |
| `GET/POST /api/tasks`, `PUT/DELETE /api/tasks/:id`, `POST /api/tasks/:id/execute`, `POST /api/tasks/:id/stop` | Autonomous multi-step studio tasks | No |
| `GET/POST /api/files`, `DELETE /api/files/:id`, `GET /api/files/export`, `POST /api/files/diagnostics`, `POST /api/files/android-audit`, `POST /api/files/propose-patch`, `POST /api/patches/:id/approve`, `POST /api/patches/:id/reject` | Workspace files, static scanner, Android audit, safe diff patches | No |
| `GET/POST /api/memory`, `PUT/DELETE /api/memory/:id` | Project Memory Vault | No |
| `GET /api/github/status`, `GET /api/github/auth/url`, `GET /auth/callback`, `POST /api/github/connect-pat`, `POST /api/github/disconnect`, `PUT /api/github/config`, `GET /api/github/repos`, `GET /api/github/branches`, `GET /api/github/tree`, `POST /api/github/import`, `POST /api/github/import-file`, `POST /api/github/prepare-commit`, `GET /api/github/builds`, `POST /api/github/builds/dispatch` | GitHub OAuth/PAT, repo browser, safe feature-branch PRs, GitHub Actions CI | No |
| `GET/POST/DELETE /api/support-team/tasks`, `POST /api/support-team/tasks/:id/clarify`, `POST /api/support-team/tasks/:id/approve-plan`, `POST /api/support-team/tasks/:id/commit` | JARVIS AI Support Coding Agent | `approve-plan` (`aiLimiter`) |
| `POST /api/workspace/plan`, `POST /api/workspace/run-step`, `POST /api/workspace/cancel/:runId` | Multi-AI workspace planner & runner | Yes (`aiLimiter`) |
| `GET /api/audit` | Action & security audit log | No |
| `GET /api/download/android-app.zip`, `GET /api/download/project.zip` | Source bundle downloads | Yes (`zipLimiter`) |

---

## Known deployed-URL failure (verified 2026-12-17)

The CI probe currently targets:

`https://ais-dev-75ls6wk2jdp7z2ed2gmanq-456759311556.asia-east1.run.app/api/health`

Live probing of that host shows:

1. HTTP **302** with `content-type: text/html`
2. `Location: /__cookie_check.html?return_url=.../api/health`
3. Response body is an nginx/AI Studio **cookie-check HTML page**, not the Express JSON health payload
4. Following redirects still yields HTML (Google AI Studio iframe cookie gate), never `{"ok":true,"database":"ok",...}`

**Root cause:** the configured URL is **not** a deployment of this repository’s `Dockerfile` / `server.ts`. It is an AI Studio (or AI Studio-proxied) front door that intercepts all paths with a cookie auth flow.

**What is correct in this repo:** `GET /api/health` in `server.ts` returns JSON and is exempt from bearer auth. That route works when this container is actually running.

**Required fix (operations, not app code):**

1. Deploy **this** repository with the included `Dockerfile` to a **new** Cloud Run service (do not reuse the `ais-dev-...` AI Studio URL).
2. Set `GEMINI_API_KEY` (and optionally `NEXORA_API_TOKEN`, `ENCRYPTION_SECRET`) via Secret Manager.
3. Confirm `curl -sS https://YOUR_NEW_SERVICE.run.app/api/health` returns JSON with `"ok": true`.
4. Update `.github/workflows/backend-verify.yml` `NEXORA_BACKEND_URL` and Android default/settings URL to the new service.
5. Do not treat HTML 302 from the old URL as an application bug in `server.ts`.

Until a real Nexora container is deployed, Android chat against Cloud Run will fail at the network/auth layer regardless of APK quality.
