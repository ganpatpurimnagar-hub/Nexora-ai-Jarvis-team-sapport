# Cloud Run operator checklist (verified 2026-12-17)

## Without GCP billing

| Check | Result |
|-------|--------|
| `GET /api/health` in `server.ts` returns JSON (`ok`, `status`, `service`, `database`) | **Code verified** + unit tests |
| Health exempt from bearer auth when `NEXORA_API_TOKEN` is set | **Code + unit test** |
| Live URL `ais-dev-75ls6wk2jdp7z2ed2gmanq-456759311556.asia-east1.run.app` | **HTTP 302 HTML** AI Studio cookie gate — not this app |
| Android `DEFAULT_CLOUD_RUN_URL` on branch `audit/nexora-hardening` | Cleared (empty); pass `-PNEXORA_CLOUD_RUN_URL=...` after a real deploy |

## Requires your Google Cloud project (billing may apply)

1. `gcloud auth login` and select a project with Cloud Run enabled.
2. Create secrets: `GEMINI_API_KEY`, optional `NEXORA_API_TOKEN`, optional `ENCRYPTION_SECRET`.
3. Deploy **this** repository Dockerfile:

```bash
gcloud run deploy nexora-ai-backend \
  --source . \
  --region asia-south1 \
  --allow-unauthenticated \
  --min-instances=0 \
  --max-instances=1 \
  --memory=1Gi \
  --set-env-vars="NODE_ENV=production,DB_PATH=/app/data/jarvis_studio.db" \
  --set-secrets="GEMINI_API_KEY=GEMINI_API_KEY:latest,NEXORA_API_TOKEN=NEXORA_API_TOKEN:latest"
```

4. Confirm JSON health:

```bash
curl -sS "https://YOUR_SERVICE.run.app/api/health"
# Expect: {"ok":true,"status":"healthy","service":"nexora-ai-studio-backend","database":"ok",...}
```

5. Update `.github/workflows/backend-verify.yml` `NEXORA_BACKEND_URL`.
6. Rebuild Android with `-PNEXORA_CLOUD_RUN_URL=https://YOUR_SERVICE.run.app` or set URL in Settings.

## Phone-hosted server is not a Cloud Run substitute

- TLS is **not** enabled on the live NanoHTTPD listener (HTTP + bearer only).
- Express route parity and Android server SQLite schema are **not** implemented.
- `NexoraApiClient` rejects LAN HTTP/HTTPS private URLs until TLS + pairing land.
