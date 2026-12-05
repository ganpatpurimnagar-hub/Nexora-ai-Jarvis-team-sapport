# Nexora AI · JARVIS AI Team Studio (Support)

Multi-agent AI collaboration studio for **Nexora AI** + **JARVIS AI Ultra Pro Max**.

## Design goal

Download the project → install once → put only your keys in `.env` → run.  
No extra code changes needed for normal use.

## Quick start (only these steps)

```bash
git clone https://github.com/ganpatpurimnagar-hub/Nexora-ai-Jarvis-team-sapport.git
cd Nexora-ai-Jarvis-team-sapport

# 1. Install dependencies (one time)
npm install --legacy-peer-deps
# or: bun install

# 2. Create env file and put ONLY your keys
cp .env.example .env
# Open .env and fill at least:
#   GEMINI_API_KEY=your_google_gemini_key
# Optional but recommended on first run:
#   APP_ACCESS_CODE=1234          (or any code you want)

# 3. Start
npm run dev
# or: bun run dev
```

Open **http://localhost:3000**

### Unlock screen
- If you set `APP_ACCESS_CODE` in `.env` **before first start**, use that code.
- If you left it empty, a default hash is seeded. You can change the code later from inside the app (Settings).

### Production
```bash
npm run build
NODE_ENV=production npm start
```

## What you need to put in `.env`

| Variable | Required? | Purpose |
|----------|-----------|---------|
| `GEMINI_API_KEY` | **Yes** (for AI) | Google Gemini API key |
| `APP_ACCESS_CODE` | Recommended on first run | Your unlock / access code |
| `XAI_API_KEY` | Optional | xAI Grok models |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | Optional | GitHub OAuth |
| `PORT` | Optional | Default `3000` |
| `DB_PATH` | Optional | Default `./data/jarvis_studio.db` |

Never commit the real `.env` file (it is already in `.gitignore`).

## Scripts

| Command | What it does |
|---------|--------------|
| `npm run dev` / `bun run dev` | Start full app (Express + Vite) |
| `npm run build` | Production frontend build |
| `npm start` | Run server (use after build or for prod) |
| `npm run lint` | TypeScript check |
| `npm run clean` | Remove `dist` |

## Repair status (Dec 2025 / 2026)

Already done:
- vite ↔ esbuild dependency conflict fixed
- TypeScript config fixed for server + client
- Vite config fixed for ESM / Vite 8
- `.env.example` and README made for “download → put keys → run”
- Access gate, security redaction, Nexora + JARVIS assistants, support team flows kept intact

This is a **web application** (not an Android APK).  
Local data is stored in SQLite at `./data/jarvis_studio.db`.

## If something fails after download

1. Delete `node_modules` and lock files, then reinstall:
   ```bash
   rm -rf node_modules package-lock.json
   npm install --legacy-peer-deps
   ```
2. Make sure `GEMINI_API_KEY` is present in `.env`.
3. If unlock code is unknown, set `APP_ACCESS_CODE=yourcode` in `.env`, delete the `data/` folder, and start again (this reseeds the access hash).
