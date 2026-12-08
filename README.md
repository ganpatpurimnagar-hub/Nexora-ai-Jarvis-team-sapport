# Nexora AI · JARVIS AI Team Studio (Support)

Multi-agent AI collaboration studio for **Nexora AI** + **JARVIS AI Ultra Pro Max**, comprising:
- **Web App + Express Backend (`src/`, `server/`, `server.ts`)** — React 19 + Vite + Express + SQLite + `@google/genai`
- **Separate Native Android App (`android-app/`)** — Kotlin + Jetpack Compose (`com.jishantgoswami.nexoraai`), built cleanly via `.github/workflows/android-apk.yml`

Both apps stay cleanly separated and talk over HTTPS to the same hardened Node/Express backend where all Gemini API keys and GitHub secrets live strictly server-side.

## Quick Start (Local)

```bash
# 1. Install dependencies
npm install --legacy-peer-deps
# or: bun install

# 2. Configure server-only secrets
cp .env.example .env
# Fill at minimum:
#   GEMINI_API_KEY=your_google_gemini_key

# 3. Start Express + Vite dev server
npm run dev
```

Open **http://localhost:3000**

## Production & Google Cloud Run

```bash
# Build frontend + bundle Node ESM server
npm run build
npm run build:server
NODE_ENV=production npm run start:prod
```

For full Cloud Run containerization (`Dockerfile`), Secret Manager setup, configurable `GEMINI_MODEL`, optional `NEXORA_API_TOKEN` bearer auth, CORS allowlisting, and API endpoints, see [docs/CLOUD_RUN_DEPLOYMENT.md](./docs/CLOUD_RUN_DEPLOYMENT.md).

## Key Environment Variables (`.env.example`)

| Variable | Required? | Purpose |
|----------|-----------|---------|
| `GEMINI_API_KEY` | **Yes** (server AI) | Google Gemini API key (server-only) |
| `GEMINI_MODEL` | Optional | Primary Gemini model (default `gemini-4-hydrogen`) |
| `GEMINI_FALLBACK_MODEL` | Optional | Fallback Gemini model (default `gemini-3.1-flash-lite`) |
| `GEMINI_TIMEOUT_MS` | Optional | Gemini request timeout in ms (default `60000`) |
| `NEXORA_API_TOKEN` | Optional | Enables Bearer token auth for `/api/*` (recommended on Cloud Run) |
| `ENCRYPTION_SECRET` | Optional | Enables AES-256-GCM encryption for tokens/keys stored in SQLite |
| `APP_URL` / `CORS_ORIGINS` | Optional | Public URL & CORS allowlist |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | Optional | GitHub OAuth integration |
| `DB_PATH` | Optional | SQLite file path (default `./data/jarvis_studio.db`) |
| `PORT` | Optional | HTTP port (default `3000`, Cloud Run injects `8080`) |

## Scripts

| Command | What it does |
|---------|--------------|
| `npm run dev` | Start Express + Vite development server |
| `npm run build` | Build production frontend (`dist/`) |
| `npm run build:server` | Bundle Express server to `dist-server/server.mjs` |
| `npm run start:prod` | Run bundled production server |
| `npm run test:backend` | Run Node backend security & API test suite |
| `npm run lint` | Run TypeScript type check (`tsc --noEmit`) |
| `npm run clean` | Remove `dist/` and `dist-server/` |
