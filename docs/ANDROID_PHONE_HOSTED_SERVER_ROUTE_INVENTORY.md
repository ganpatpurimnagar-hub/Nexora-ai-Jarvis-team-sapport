# Existing Nexora API Route Inventory

Source inspected: `server.ts` on `feature/android-phone-hosted-server`.
Purpose: estimate the Kotlin server migration surface. This is a static route inventory, not proof that any route has been ported.

## Route count

There are 59 Express route declarations in `server.ts`, including the final web-app fallback. The Android-hosted server must preserve the API contract consumed by `NexoraApiClient.kt`; it must not blindly expose every administrative route to LAN clients.

## Route groups

| Area | Routes |
|---|---|
| Health and access | `GET /api/health`, `GET /api/access/status` |
| Providers | `GET/POST /api/providers`, `DELETE /api/providers/:id`, `POST /api/providers/test` |
| Assistants | `GET/POST /api/assistants`, `PUT /api/assistants/:id`, `POST /api/assistants/:id/duplicate`, `DELETE /api/assistants/:id` |
| Teams | `GET/POST /api/teams`, `PUT/DELETE /api/teams/:id` |
| Conversations and messages | `GET/POST /api/conversations`, `PUT/DELETE /api/conversations/:id`, `GET /api/conversations/:id/messages`, `POST /api/conversations/:id/clear`, `PUT/DELETE /api/messages/:id` |
| Chat and search | `POST /api/tools/quick-search`, `POST /api/conversations/:id/stream`, `POST /api/conversations/:id/summarize` |
| Tasks and workspace | `GET/POST /api/tasks`, `PUT/DELETE /api/tasks/:id`, `POST /api/tasks/:id/execute`, `POST /api/tasks/:id/stop`, `GET /api/workspace/active`, `POST /api/workspace/cancel/:runId`, `POST /api/workspace/plan`, `POST /api/workspace/run-step` |
| Files, diagnostics and patches | `POST /api/files/diagnostics`, `GET/POST /api/files`, `DELETE /api/files/:id`, `POST /api/files/android-audit`, `GET /api/files/export`, `POST /api/files/propose-patch`, `POST /api/patches/:id/approve`, `POST /api/patches/:id/reject` |
| Memory | `GET/POST /api/memory`, `PUT/DELETE /api/memory/:id`, `GET /api/memory/export` |
| Support team | `GET/POST /api/support-team/tasks`, `POST /api/support-team/tasks/:id/clarify`, `POST /api/support-team/tasks/:id/approve-plan`, `POST /api/support-team/tasks/:id/commit`, `DELETE /api/support-team/tasks/:id` |
| Downloads | `GET /api/download/android-app.zip`, `GET /api/download/project.zip` |

## Migration risks requiring dedicated tests

1. `POST /api/conversations/:id/stream` is a long-running streaming endpoint. A port that buffers the response or changes event framing will break chat streaming.
2. AI provider calls, GitHub operations, file ZIP generation, task execution, and support-team actions are long-running operations. Cancellation, timeouts, and concurrent requests need explicit handling.
3. The current server has middleware for CORS, optional API auth, rate limiting, and security headers. The LAN host must not treat CORS as access control; require paired-client authentication on every protected route.
4. The current server's `better-sqlite3` schema and transactions need a reviewed migration to Android SQLite. The existing offline cache is not the server database.
5. The catch-all `GET *` serves the web application and should not be copied into a native-only embedded server unless a deliberate local web UI is required.

## Next engineering step

Map the Android client's actual `NexoraApiClient` calls to this inventory, then prioritize the smallest complete API subset needed for a second phone to authenticate, read health, and perform a persisted read/write operation. Add parity tests before expanding to AI streaming and GitHub operations.
