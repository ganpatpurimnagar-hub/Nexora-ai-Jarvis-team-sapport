# Android Client Route Map for Phone-Hosted Server

Status: static client audit. This is not evidence that any application route is implemented by the phone server.

Source: `android-app/app/src/main/java/com/jishantgoswami/nexoraai/data/remote/NexoraApiClient.kt` on `feature/android-phone-hosted-server`.

## Current phone-server coverage

| Method | Path | Current phone-host status |
|---|---|---|
| GET | `/api/phone/health` | Implemented; Bearer token required; reports `apiReady: false` |
| All other paths | Any | Not implemented; return 404 |

The phone listener's current per-install token is a temporary single-host credential, not a paired-device credential. Do not reuse it as the final device-pairing design.

## Routes called by the Android client

| Client operation | Method | Path template | Data / risk |
|---|---|---|---|
| `checkHealth` | GET | `/api/health` | Cloud backend health contract; separate from phone health |
| `getProviders` | GET | `/api/providers` | Provider configuration; may expose integration metadata |
| `saveProvider` | POST | `/api/providers` | Writes provider settings; request may include provider API key |
| `testProvider` | POST | `/api/providers/test` | Makes outbound provider calls; secret-bearing request |
| `getAssistants` | GET | `/api/assistants` | Assistant configuration |
| `createAssistant` | POST | `/api/assistants` | Persistent write |
| `updateAssistant` | PUT | `/api/assistants/:id` | Persistent write |
| `duplicateAssistant` | POST | `/api/assistants/:id/duplicate` | Persistent write |
| `deleteAssistant` | DELETE | `/api/assistants/:id` | Destructive write |
| `getTeams` | GET | `/api/teams` | Team configuration |
| `createTeam` | POST | `/api/teams` | Persistent write |
| `deleteTeam` | DELETE | `/api/teams/:id` | Destructive write |
| `getConversations` | GET | `/api/conversations` | User content |
| `createConversation` | POST | `/api/conversations` | Persistent write |
| `deleteConversation` | DELETE | `/api/conversations/:id` | Destructive write |
| `getMessages` | GET | `/api/conversations/:id/messages` | User content |
| `clearConversation` | POST | `/api/conversations/:id/clear` | Destructive write |
| `deleteMessage` | DELETE | `/api/messages/:id` | Destructive write |
| `summarizeConversation` | POST | `/api/conversations/:id/summarize` | AI call; may write memory |
| `streamConversationTurn` | POST | `/api/conversations/:id/stream` | Server-sent events; long-running AI operation |
| `getTasks` | GET | `/api/tasks` | Task data |
| `createTask` | POST | `/api/tasks` | Persistent write |
| `executeTask` | POST | `/api/tasks/:id/execute` | Long-running action |
| `stopTask` | POST | `/api/tasks/:id/stop` | Cancellation |
| `deleteTask` | DELETE | `/api/tasks/:id` | Destructive write |
| `getSupportTasks` | GET | `/api/support-team/tasks` | Support-team task data |
| `createSupportTask` | POST | `/api/support-team/tasks` | Starts a coding-support workflow |
| `clarifySupportTask` | POST | `/api/support-team/tasks/:id/clarify` | Workflow mutation |
| `approveSupportPlan` | POST | `/api/support-team/tasks/:id/approve-plan` | Approval gate |
| `commitSupportTask` | POST | `/api/support-team/tasks/:id/commit` | Repository write; explicit approval required |
| `deleteSupportTask` | DELETE | `/api/support-team/tasks/:id` | Destructive write |
| `getFilesAndPatches` | GET | `/api/files` | Project source and patch metadata |
| `uploadFiles` | POST | `/api/files` | Writes source content |
| `deleteFile` | DELETE | `/api/files/:id` | Destructive write |
| `proposeManualPatch` | POST | `/api/files/propose-patch` | Creates code patch |
| `approvePatch` | POST | `/api/patches/:id/approve` | Code mutation |
| `rejectPatch` | POST | `/api/patches/:id/reject` | Workflow mutation |
| `runStaticDiagnostics` | POST | `/api/files/diagnostics` | Project analysis |
| `runAndroidAudit` | POST | `/api/files/android-audit` | Project analysis |
| `exportFilesBundleRaw` | GET | `/api/files/export` | Potentially sensitive project export |
| `getMemory` | GET | `/api/memory` | User memory |
| `createMemory` | POST | `/api/memory` | Sensitive persistent write |
| `deleteMemory` | DELETE | `/api/memory/:id` | Destructive write |
| `getGitHubStatus` | GET | `/api/github/status` | GitHub account state |
| `getGitHubAuthUrl` | GET | `/api/github/auth/url` | OAuth initiation |
| `disconnectGitHub` | POST | `/api/github/disconnect` | Account mutation |
| `getGitHubRepos` | GET | `/api/github/repos` | Private repository metadata |
| `getGitHubBranches` | GET | `/api/github/branches` | Repository metadata |
| `updateGitHubConfig` | PUT | `/api/github/config` | Changes selected repository/branch |
| `importGitHubFiles` | POST | `/api/github/import` | Reads repository source |
| `browseGitHubTree` | GET | `/api/github/tree` | Reads repository source metadata |
| `importSingleGitHubFile` | POST | `/api/github/import-file` | Reads repository source |
| `prepareGitHubCommit` | POST | `/api/github/prepare-commit` | Repository mutation preparation |
| `getGitHubBuilds` | GET | `/api/github/builds` | CI metadata |
| `dispatchGitHubBuild` | POST | `/api/github/builds/dispatch` | Starts CI workflow |
| `getAuditTrail` | GET | `/api/audit` | Security/audit data |
| `quickSearch` | POST | `/api/tools/quick-search` | Outbound web/search integration |

## Recommended implementation sequence

### Phase A — pairing foundation (no application routes)
Implement TLS identity, certificate pinning, one-time pairing, host-side approval, per-device credentials, revocation, and rate limits as specified in `ANDROID_PHONE_SERVER_PAIRING_PROTOCOL.md`. Keep all application API routes disabled.

### Phase B — smallest persisted API slice
After pairing passes security tests, implement only:
1. `GET /api/phone/health` authenticated by the paired device credential.
2. `GET /api/phone/profile` or another non-sensitive capability/read endpoint with a stable JSON contract.
3. One narrowly scoped create/read/delete test resource backed by a dedicated Room schema and migrations.

Do not expose conversations, provider settings, memory, GitHub, source files, support tasks, or arbitrary code mutation as part of the first slice. Add explicit authorization and ownership checks for every route.

### Phase C — parity and expansion
For each route, add request/response contract tests against the Node backend, persistence tests, authorization tests, and Android instrumentation tests. Port SSE streaming separately; do not buffer it into a normal JSON response. Long-running GitHub, AI, task, and patch operations require cancellation, timeouts, quotas, and explicit user approval.

## Client implementation notes

- `NexoraApiClient.buildRequest` currently attaches one configured backend Bearer token to requests. It is designed for the configured HTTPS backend, not a multi-device phone-hosted pairing session.
- The streaming call expects SSE event names and line framing. A Kotlin port must preserve those semantics.
- `followRedirects(false)` is intentional; local TLS or auth failures must not be hidden by redirects.
- Before supporting phone-hosted mode, introduce a distinct paired-host client/credential provider. Never overwrite or reuse the Cloud Run API token for local device pairing.
- Keep Cloud Run and phone-hosted server health states separate in UI and telemetry.
