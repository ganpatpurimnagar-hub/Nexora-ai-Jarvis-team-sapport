# Existing Nexora API Route Inventory

Source inspected: `server.ts` on `feature/android-phone-hosted-server`.
Purpose: estimate the Kotlin server migration surface. This is a static route inventory, not proof that any route has been ported.

## Route count

The first pass found 59 route-registration statements directly in `server.ts` (including the final web-app fallback). A second pass found another 15 registrations in `server/github.ts`, which are attached through `registerGitHubRoutes(app)` at startup. One registration handles two OAuth callback paths. Therefore the first-pass list below was incomplete; use the additional GitHub group below when estimating migration scope. The Android-hosted server must preserve the API contract consumed by `NexoraApiClient.kt`; it must not blindly expose every administrative route to LAN clients.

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
| GitHub and audit (registered by `server/github.ts`) | `GET /api/github/status`, `GET /api/audit`, `GET /api/github/auth/url`, `GET /api/github/repos`, `GET /api/github/branches`, `GET /api/github/tree`, `POST /api/github/connect-pat`, `POST /api/github/disconnect`, `PUT /api/github/config`, `POST /api/github/import`, `POST /api/github/import-file`, `POST /api/github/prepare-commit`, `GET /api/github/builds`, `POST /api/github/builds/dispatch`; OAuth callback is served at `GET /auth/callback` and `/auth/callback/` |\n| Downloads | `GET /api/download/android-app.zip`, `GET /api/download/project.zip` |

## Migration risks requiring dedicated tests

1. `POST /api/conversations/:id/stream` is a long-running streaming endpoint. A port that buffers the response or changes event framing will break chat streaming.
2. AI provider calls, GitHub operations, file ZIP generation, task execution, and support-team actions are long-running operations. Cancellation, timeouts, and concurrent requests need explicit handling.
3. The current server has middleware for CORS, optional API auth, rate limiting, and security headers. The LAN host must not treat CORS as access control; require paired-client authentication on every protected route.
4. The current server's `better-sqlite3` schema and transactions need a reviewed migration to Android SQLite. The existing offline cache is not the server database.
5. The catch-all `GET *` serves the web application and should not be copied into a native-only embedded server unless a deliberate local web UI is required.

## Next engineering step

Map the Android client's actual `NexoraApiClient` calls to this inventory, then prioritize the smallest complete API subset needed for a second phone to authenticate, read health, and perform a persisted read/write operation. Add parity tests before expanding to AI streaming and GitHub operations.


## Additional integration detail

The GitHub routes are not declared inline in `server.ts`; that file imports `registerGitHubRoutes` from `server/github.ts` and invokes it during server setup. A route audit that scans only `server.ts` will miss GitHub operations. The Android client also calls these GitHub endpoints, so the Kotlin port must account for them or explicitly disable the corresponding UI with a clear unsupported status until parity is implemented.

The Android client uses interpolated path segments for IDs and query parameters. The migration test should compare normalized route templates (for example `/api/tasks/:id/execute`) rather than searching only for literal string matches in the Kotlin source.
