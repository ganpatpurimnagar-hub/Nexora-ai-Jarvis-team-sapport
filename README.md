# Nexora AI · JARVIS AI Team Studio (Support)

Multi-agent AI collaboration studio for Nexora AI + JARVIS AI Ultra Pro Max.

## Status (after repair – Dec 2025)

- Dependency conflict (vite ↔ esbuild) **fixed**
- TypeScript config improved for server + client
- Vite config updated for ESM / Vite 8+ compatibility
- `bun install` / `npm install` succeeds
- `tsc --noEmit` (lint) passes
- `vite build` succeeds
- Server starts cleanly (`tsx server.ts`)

## Quick start

```bash
git clone https://github.com/ganpatpurimnagar-hub/Nexora-ai-Jarvis-team-sapport.git
cd Nexora-ai-Jarvis-team-sapport

# Install (either works)
bun install
# or
npm install --legacy-peer-deps

# Create env file
cp .env.example .env
# Edit .env and add at least:
# GEMINI_API_KEY=your_key_here

# Run in development
bun run dev
# or
npm run dev
```

Open **http://localhost:3000** (or the port shown in the terminal).

### Unlock the app
The studio is protected by an access code gate.
- If you previously set a code, use that.
- On first run a default hash is seeded. You can change it later from inside the app (Settings) or by setting `APP_ACCESS_CODE` in `.env` before the first start.

### Production build
```bash
bun run build
NODE_ENV=production bun run start
```

## Required secrets

| Variable | Required | Purpose |
|----------|----------|---------|
| `GEMINI_API_KEY` | Yes (for AI) | Google Gemini API key |
| `XAI_API_KEY` | Optional | xAI / Grok models |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | Optional | GitHub OAuth |
| `APP_ACCESS_CODE` | Optional | Sets initial unlock code |
| `PORT` | Optional | Default 3000 |
| `DB_PATH` | Optional | SQLite location |

## Scripts

- `dev` / `start` – run the full server (Express + Vite middleware)
- `build` – production frontend build
- `lint` – TypeScript check (`tsc --noEmit`)
- `clean` – remove dist

## Notes

- This is a **web application**, not an Android APK project.
- Better-sqlite3 is used for local persistence (`./data/jarvis_studio.db`).
- Never commit real API keys or `.env` files.
