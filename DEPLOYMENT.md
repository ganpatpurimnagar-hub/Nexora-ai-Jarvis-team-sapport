# Nexora AI — Backend & Android deployment guide

This app is a **Node.js Express backend + React UI**. The Android APK only embeds the static UI (`dist/`). All unlock, chat, and tool calls require a **reachable backend**.

Do **not** put `GEMINI_API_KEY`, `SESSION_SECRET`, or the access code into the APK, `VITE_*` variables, or git.

---

## 1. Required environment variables (server)

Set these on the **host** (panel secrets / env file). Never commit real values.

| Name | Required | Purpose |
|------|----------|---------|
| `GEMINI_API_KEY` | **Yes** (for AI) | Official Gemini API key. Server-side only. |
| `PORT` | No | Listen port (default `3000`). Many hosts inject this. |
| `NODE_ENV` | Recommended | Set to `production` on the host. |
| `APP_ACCESS_CODE` | First boot only | Seeds the access-gate hash **only when the SQLite DB is created**. After that, change the code from the unlocked app UI. Min 4 characters. |
| `SESSION_SECRET` | Recommended | HMAC secret for session tokens. If omitted, one is generated and stored in SQLite (fine on persistent disk; set explicitly on multi-instance hosts). |
| `DB_PATH` | Recommended | Absolute path to SQLite file on a **persistent volume** (e.g. `/data/jarvis_studio.db`). Default `./data/jarvis_studio.db`. |
| `APP_URL` | Recommended | Public HTTPS origin of the UI or API (also added to CORS allow-list), e.g. `https://nexora.example.com`. |
| `CORS_ORIGINS` | Recommended | Comma-separated extra browser/WebView origins, e.g. `https://nexora.example.com,capacitor://localhost`. |
| `CORS_ALLOW_ANY` | No | Set `true` only for short-lived debugging. Prefer explicit origins. |
| `XAI_API_KEY` | No | Optional Grok provider. |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | No | Optional GitHub OAuth. |
| `VITE_API_BASE_URL` | **APK build only** | Public **HTTPS** base URL of this backend, no trailing slash (e.g. `https://api.example.com`). Used at **frontend build time**. Not a secret. |

---

## 2. Hosting requirements

### Runtime

- **Node.js 20+** (22 recommended; matches CI).
- Ability to compile native modules: `better-sqlite3` needs build tools (`python3`, `make`, `g++` / build-essential) **or** a prebuilt binary for the host platform.
- Start command (after `npm install` and optional `npm run build`):

```bash
NODE_ENV=production npm start
```

`npm start` runs `tsx server.ts`. In production the server serves `dist/` if present and exposes `/api/*`.

### Storage (important)

The project uses **SQLite via `better-sqlite3`**.

| Host type | Suitable? | What to do |
|-----------|-----------|------------|
| VPS / dedicated / always-on VM with disk | Yes | Point `DB_PATH` at a path on disk. Backup the file. |
| PaaS with **persistent volume** (many Railway/Render/Fly setups) | Yes | Mount a volume and set `DB_PATH` to a path on that volume. |
| PaaS with **ephemeral filesystem only** | **No** for durable data | DB and session secret would reset on every deploy/restart. Use a host with persistent disk, or run on your own VPS. This repo does **not** ship a Postgres adapter; do not invent one without a deliberate migration. |

### HTTPS

Terminate TLS at the reverse proxy / platform. Keep `trust proxy` enabled (already set in `server.ts`) so secure cookies and client IPs work behind the proxy.

---

## 3. Auth model for Android / Capacitor

1. App calls `POST /api/access/unlock` with `{ "code": "..." }`.
2. Server returns `{ unlocked: true, sessionToken: "..." }` (and may set an httpOnly cookie for same-origin web).
3. App stores `sessionToken` in **sessionStorage** and sends header **`x-nexora-session`** on every API and stream request.

Cross-origin WebViews often block third-party cookies. **Do not rely on cookies for the APK** — the header path is the supported one.

CORS allows configured origins and exposes `x-nexora-session`. Capacitor origins `capacitor://localhost` and `http://localhost` are allowed by default.

---

## 4. Deploy backend (checklist)

1. Provision a Node host with **persistent disk**.
2. Clone branch `android/apk-build` (or the branch you run in production).
3. Install deps: `npm install --legacy-peer-deps`.
4. Build UI if this host should also serve the website: `npm run build`.
5. Set env vars from the table above (at least `GEMINI_API_KEY`, `SESSION_SECRET`, `DB_PATH`, `APP_URL` / `CORS_ORIGINS`).
6. Start: `NODE_ENV=production npm start`.
7. Verify: `curl -sS https://YOUR_HOST/api/health` → `{"ok":true,...}`.
8. Unlock once from the web UI or APK, then change the access code in-app if needed.

You must create the host account, DNS, and secrets yourself. Do not paste API keys or access codes into chat or git.

---

## 5. Build the Android APK against your backend

The APK embeds the UI only. It must be built with your public API origin:

```bash
# Local example (replace with your real HTTPS origin, no trailing slash)
export VITE_API_BASE_URL=https://YOUR_PUBLIC_BACKEND_HOST
npm install --legacy-peer-deps
npm run build
# then Capacitor + Gradle, or use GitHub Actions
```

### GitHub Actions

Workflow: `.github/workflows/android-apk.yml` on branch `android/apk-build`.

1. In the GitHub repo: **Settings → Secrets and variables → Actions → Variables**.
2. Add variable **`VITE_API_BASE_URL`** = `https://YOUR_PUBLIC_BACKEND_HOST` (not a secret; it is baked into the JS bundle).
3. Run workflow **Android APK (debug)** (push to the branch or **workflow_dispatch**).
4. Download artifact **`Nexora-AI-debug-APK`**.

If `VITE_API_BASE_URL` is empty, the APK will call relative `/api` paths and **will not** reach your remote server.

---

## 6. Smoke test after deploy

```bash
# Health
curl -sS https://YOUR_HOST/api/health

# Unlock (use your real code only on your machine; do not share it)
curl -sS -X POST https://YOUR_HOST/api/access/unlock \
  -H 'Content-Type: application/json' \
  -d '{"code":"YOUR_ACCESS_CODE"}'
# Expect: unlocked true + sessionToken

# Authenticated call
curl -sS https://YOUR_HOST/api/providers \
  -H "x-nexora-session: PASTE_TOKEN_HERE"
```

On the phone: install APK → enter access code → chat should hit the same host.

---

## 7. Security reminders

- Never commit `.env`, SQLite DB files, or real keys.
- Prefer HTTPS only for production and for `VITE_API_BASE_URL`.
- Rotate `SESSION_SECRET` only if you accept invalidating all sessions.
- Rate limiting exists on unlock (per IP); still use a strong access code.
