# Nexora AI — Full Project Inspection, Feature Mapping & Native Android Architecture

**Project:** Nexora AI — JARVIS AI Team Studio (Support)  
**Target Repository:** `ganpatpurimnagar-hub/Nexora-ai-Jarvis-team-sapport`  
**Owner:** Jishant Goswami  
**Android Package:** `com.jishantgoswami.nexoraai`  
**Android Location:** `android-app/`  
**Target Working Branch:** `feature/nexora-native-android` (never push directly to `main`)

---

## 1. Complete Repository Inspection Inventory

### Root & Build Configuration
- `package.json`: Node ESM project (`"type": "module"`), React `19.0.1`, Vite `8.3.0`, `@google/genai` `3.7.0`, `express` `4.21.2`, `better-sqlite3` `13.2.0`, `tsx` `4.21.0`, `typescript` `5.9.0`. Scripts: `dev`, `start`, `build`, `preview`, `clean`, `lint`.
- `tsconfig.json`: ES2022 + DOM + Node types (`include: ["src", "server", "server.ts", "vite.config.ts"]`, `noEmit: true`).
- `vite.config.ts`: React + Tailwind v4 plugin + `src/assets` copy plugin + `DISABLE_HMR` support.
- `.env.example` & `README.md`: Documents `GEMINI_API_KEY`, `APP_ACCESS_CODE`, `XAI_API_KEY`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `APP_URL`, `DB_PATH`, `PORT`.
- `index.html` & `metadata.json`: SPA entry & AI Studio capability declaration (`MAJOR_CAPABILITY_SERVER_SIDE_GEMINI_API`, `microphone`).

### Frontend (`src/`)
- `src/main.tsx`, `src/index.css`: Dark neon studio theme (`#060911`, `#0B111E`, `#101829`, `#1E2D45`, `#10F5A0`).
- `src/App.tsx`: Top-level data loader (`refreshAll`), network online/offline listener, offline snapshot fallback.
- `src/types/studio.ts`: Canonical interfaces (`ProviderConfig`, `Assistant`, `ReasoningLevel`, `Team`, `Conversation`, `ChatMessage`, `StudioTask`, `ProjectFile`, `PendingPatch`, `MemoryEntry`, `GitHubStatus`, `AuditEntry`, `BuildWorkflowInfo`, `SupportCodingTask`, `AndroidAuditReport`).
- `src/services/api.ts`: Full REST + SSE client (`studioApi`, `streamConversationTurn`) plus `localStorage` offline snapshot/notes/local-tasks helpers.
- `src/components/NexoraChatView.tsx`: Chat stream, voice input/TTS, file attachments, inline diff review, and 5-tab Settings drawer (`Tools & Search`, `Coding Agent`, `AI Brain`, `GitHub & Code`, `Backup & Key`).
- `src/components/MessageMarkdown.tsx`: GFM markdown & copyable code blocks.
- `src/components/CodingAgentPanel.tsx`: Plan -> Clarification -> Security Approval -> Edit -> Static Checks -> Feature Branch Commit & PR workflow.
- `src/components/UltraMaxWorkbench.tsx`: `ProjectCodeWorkbench` (GitHub tree browser, Android APK audit, code editor, bundle export) + `MemoryVaultPanel`.

### Backend & Persistence (`server.ts`, `server/*.ts`)
- `server.ts`: Express server + all REST/SSE endpoints (`/api/health`, `/api/access/status`, `/api/providers*`, `/api/assistants*`, `/api/teams*`, `/api/conversations*`, `/api/tools/quick-search`, `/api/tasks*`, `/api/workspace/*`, `/api/files*`, `/api/patches/*`, `/api/memory*`, `/api/support-team/tasks*`).
- `server/db.ts`: SQLite WAL database (`./data/jarvis_studio.db`) with 12 tables (`providers`, `assistants`, `teams`, `team_members`, `conversations`, `messages`, `tasks`, `project_files`, `pending_patches`, `memory_entries`, `github_connections`, `audit_trail`, `support_tasks`, `app_settings`). Seeds `nexora-ai` (Nexora Core Identity) and `jarvis-ultra-pro-max` + `nexora-jarvis-bridge`.
- `server/providers.ts`: `@google/genai` streaming & tool-calling (`ThinkingLevel` support for `LOW`/`MEDIUM`/`HIGH`/`XHIGH`), plus Anthropic, OpenAI/Grok/Perplexity/Custom API adapters.
- `server/orchestrator.ts`: Single, Multi, Team multi-round orchestration, task decomposition & execution engine, and project memory builder.
- `server/tools.ts`: 11 AI tools (`inspect_workspace_tree`, `search_project_files`, `read_project_file`, `run_code_diagnostics`, `propose_file_change`, `analyze_android_project`, `github_inspect_repo`, `read_website`, `wikipedia_search`, `web_search`, `check_github_builds`), SSRF validation, and `runAndroidApkAuditReport`.
- `server/supportAgent.ts`: Autonomous Support Coding Agent lifecycle & GitHub feature-branch PR workflow.
- `server/github.ts`: GitHub OAuth (`/api/github/auth/url`, `/auth/callback`), PAT/public mode, token revocation, branch protection (`main`/`master` blocked), tree browser, file import, commit/PR, Actions build status & dispatch.
- `server/security.ts`: Credential redaction, sensitive path blocking (`.env`, `.keystore`, `.jks`, etc.), untrusted repo prompt-injection wrapping, static safety scan.

---

## 2. Identified Architecture Differences & Security Safeguards

1. **Backend Separation (Required for Native Android):**  
   Express + `better-sqlite3` (native C++ addon) + Vite cannot run inside a standard Android APK. The Node/Express/SQLite backend must remain deployed on an HTTPS host, and the native Android app connects via a user-configurable HTTPS URL stored in Android `EncryptedSharedPreferences`.
2. **Cleartext & Secret Hygiene:**  
   - `AndroidManifest.xml` enforces `android:usesCleartextTraffic="false"` and `android:allowBackup="false"`.
   - `SecurityStore` validates that any configured server URL uses `https://` (rejecting `http://`, hardcoded `localhost`, or credentials).
   - No `GEMINI_API_KEY`, `GITHUB_CLIENT_SECRET`, tokens, or signing keystores are embedded in the APK.
3. **Minimal Permissions:**  
   - Only `INTERNET` and `ACCESS_NETWORK_STATE` are requested. File import/export uses Android Storage Access Framework (`OpenMultipleDocuments` / `CreateDocument`), requiring zero storage permissions. Voice playback uses native Android `TextToSpeech` (no microphone permission required unless added later).
4. **Local Toolchain Limitation in Sandbox:**  
   - JDK, Android SDK, and Gradle are not installed in this Linux preview container, and `.git` is absent. Local web compilation (`vite build`) and TypeScript (`tsc --noEmit`) run here, while Gradle APK compilation and artifact upload are configured in `.github/workflows/android-apk.yml`.

---

## 3. Feature Mapping (Web App → Native Android Jetpack Compose)

| Web Feature | Endpoint / Storage | Native Android Equivalent (`android-app/`) |
|---|---|---|
| Nexora Chat & JARVIS 2-Way Bridge | `POST /api/conversations/:id/stream` (SSE) | `ChatScreen.kt` + `NexoraApiClient.streamConversationTurn` (`Flow<StreamEvent>`) |
| Markdown, Code Copy & Voice TTS | `MessageMarkdown`, Web `SpeechSynthesis` | Compose monospace code cards + `ClipboardManager` + Android `TextToSpeech` |
| Inline Code Diff Review & Approval | `POST /api/patches/:id/approve\|reject` | Native diff viewer + Approve/Reject actions in `ChatScreen` & `WorkbenchScreen` |
| JARVIS AI Support Coding Agent | `/api/support-team/tasks*` | `SupportAgentScreen.kt` (Planning, Reading, Clarification, Security Gate, Tests, Commit/PR) |
| Assistants, Reasoning & Team Config | `/api/assistants*`, `/api/teams*` | `WorkbenchScreen.kt` (Create/Edit/Duplicate/Delete Assistant + Team Builder) |
| Tasks Execution & Polling | `/api/tasks*` (`/execute`, `/stop`) | `WorkbenchScreen.kt` (Task creation, live subtask progress polling, logs, stop/delete) |
| GitHub OAuth & Repo Browser | `/api/github/*` | `WorkbenchScreen.kt` + Chrome Custom Tabs (`CustomTabsIntent`) for OAuth flow |
| File Upload / Export & APK Audit | `/api/files*`, `/android-audit`, `/diagnostics` | Android SAF `OpenMultipleDocuments` / `CreateDocument` + native Audit & Editor UI |
| Memory Vault & Offline Notes/Cache | `/api/memory*`, `localStorage` snapshot | `NexoraOfflineDb` (`SQLiteOpenHelper`) caching conversations, messages, assistants, files, memory + offline Notes/Tasks |
| Providers, Quick Search & App Settings | `/api/providers*`, `/api/tools/quick-search` | `SettingsScreen.kt` (Configurable HTTPS Server URL, Provider keys via backend, Wiki/Web search, Optional PIN lock in `EncryptedSharedPreferences`) |

---

## 4. Backend Deployment Requirements (For Live APK Usage)

1. Deploy the root Node/Express server (`npm install && npm run build && NODE_ENV=production npm start`) to any HTTPS host (Cloud Run, Railway, Render, Fly.io, or VPS behind Caddy/Nginx TLS).
2. Configure server secrets on that host:
   - `GEMINI_API_KEY` (required for Nexora AI & Coding Agent)
   - `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `APP_URL=https://your-domain` (for GitHub OAuth & private repo PRs)
   - Optional `XAI_API_KEY`, `DB_PATH`, `PORT`
3. Open **Nexora AI** Android app → **Settings** → enter `https://your-domain` → tap **Verify Server**.
