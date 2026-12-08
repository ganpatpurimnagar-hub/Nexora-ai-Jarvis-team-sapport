# Security Summary

**Reviewed Files**: 28
**Issues Resolved**: 11

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Redirect Server Request Bypass | `server/tools.ts` | 1098 | The website reader tool validated the initial URL but allowed `fetch()` to follow HTTP redirects automatically, potentially reaching internal metadata endpoints. | High | Fixed | Switched to `redirect: 'manual'` (up to 3 hops) and re-verified every `Location` target through `validatePublicHttpUrl()`. |
| Missing Server API Authentication Option | `server/middleware.ts` | 76 | `/api/*` routes had no optional bearer token enforcement when exposed publicly (such as on Cloud Run). | High | Fixed | Added `createOptionalApiAuthMiddleware()` enforcing timing-safe SHA-256 comparison for `NEXORA_API_TOKEN` across `/api/*` (leaving `/api/health` open for liveness probes and remaining transparent when unset locally). |
| Unrestricted Browser Origins | `server/middleware.ts` | 26 | The server lacked an explicit origin allowlist for browser requests. | Medium | Fixed | Added `createCorsMiddleware()` allowing only same-origin hosts and configured `APP_URL`/`CORS_ORIGINS`, returning HTTP 403 for disallowed `/api/*` origins. |
| Missing AI & Export Rate Limits | `server/middleware.ts` | 109 | AI streaming, search, and ZIP archive download endpoints had no per-IP request throttling. | Medium | Fixed | Added sliding-window `createRateLimiter()` guards returning HTTP 429 with `Retry-After` headers on AI, search, and ZIP routes. |
| Unencrypted Tokens at Rest in SQLite | `server/security.ts` | 80 | GitHub OAuth/PAT tokens and third-party API keys stored in SQLite were written in plaintext even when a server encryption key was desired. | High | Fixed | Added AES-256-GCM `encryptSecretValue()` / `decryptSecretValue()` keyed by `ENCRYPTION_SECRET` and integrated it into provider and GitHub persistence. |
| Static Salt Access Code Hashing | `server/db.ts` | 1151 | Access codes were hashed with a fixed application salt via SHA-256. | Medium | Fixed | Upgraded `hashAccessCode()` and `verifyAccessCode()` to random 16-byte salted `crypto.scryptSync` (`scrypt$<salt>$<digest>`) while preserving legacy verification. |
| Repo & Path Traversal Validation Gaps | `server/security.ts` | 49 | File upload/patch/GitHub parameters needed strict cross-route traversal and `owner/repo` checks, and all-invalid upload batches returned HTTP 201. | High | Fixed | Applied `isValidGitHubRepo()` and `sanitizeSafeRepoPath()` across routes/tools and returned HTTP 400 when all uploaded paths are rejected as unsafe or traversal attempts. |
| Unsafe Markdown / External Link Schemes | `src/services/api.ts` | 86 | Markdown links and tool-returned URLs rendered directly in `<a href>` without protocol filtering. | Medium | Fixed | Added `toSafeExternalUrl()` restricting `<a href>` targets in Markdown, search results, sources, builds, and PR links to `http:` and `https:` only. |
| Broad OAuth Window Origin Check | `server/github.ts` | 199 | OAuth popup completion and the browser `message` listener trusted broad `.run.app` wildcards rather than the resolved app origin. | Medium | Fixed | Restricted `window.opener.postMessage` target origin to the resolved server origin and tightened the React listener to `event.origin === window.location.origin`. |
| Unbounded ZIP Archive Assembly | `server/zipDownload.ts` | 89 | Source ZIP downloads had no explicit file-count or total-byte cap before inflating into memory. | Medium | Fixed | Enforced `MAX_ZIP_FILES = 350` and `MAX_ZIP_TOTAL_BYTES = 40MB` limits during archive construction while excluding `.env*`, databases, and `dist-server`. |
| Missing Android Client Data & Token Layer | `android-app/app/src/main/java/com/jishantgoswami/nexoraai/data/local/SecurityStore.kt` | 29 | Core Android data files (`SecurityStore`, `NexoraOfflineDb`, `StudioModels`, `NexoraApiClient`) were missing in the workspace snapshot, and the client needed optional backend token auth. | High | Fixed | Restored all 4 native data files, wired Android Keystore-backed `EncryptedSharedPreferences` for optional `NEXORA_API_TOKEN` storage, and enforced HTTPS-only non-private backend URLs. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Gemini API Key Isolation | `server/providers.ts` | `GEMINI_API_KEY` is read strictly on the server via `@google/genai`, wrapped with bounded timeouts (`GEMINI_TIMEOUT_MS`), and configured via `GEMINI_MODEL` without rebuilding clients. |
| Secret Redaction in Logs & Errors | `server/security.ts` | Both backend (`redactSecrets`) and Android (`SecurityStore.redactSecrets`) strip `AIza*`, GitHub tokens, and `Bearer` credentials before logging or displaying errors. |
| Database Queries | `server/db.ts` | All SQLite reads and writes use parameterized prepared statements (`db.prepare(...).run/get/all`). |
| Native Android Network Security | `android-app/app/src/main/AndroidManifest.xml` | Disables device backups (`allowBackup="false"`) and blocks cleartext HTTP traffic (`usesCleartextTraffic="false"`). |

---

## PoC Verification

### Path Traversal Upload Rejection

#### Summary
| Field | Value |
|---|---|
| Issue Type | Path Traversal / Unsafe File Upload Path |
| Impact | High |
| Affected File | `server.ts:1365` |
| Test Scenario | `POST /api/files` with JSON payload `{"files":[{"path":"../../etc/passwd","content":"x"}]}` |

#### How It Was Fixed
Each uploaded entry passes through `sanitizeSafeRepoPath()` (`server/security.ts:49`), which strips control characters, splits path segments, and rejects `.` or `..` traversal components. When zero valid files remain in the request (`insertedCount === 0 && skippedSensitive > 0`), the handler aborts with HTTP `400`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `POST /api/files` receives `{"files":[{"path":"../../etc/passwd","content":"x"}]}` at `server.ts:1358`. | Input enters route handler |
| 2 | `sanitizeSafeRepoPath("../../etc/passwd")` at `server/security.ts:55` detects `..` segments and returns `null`. | Path rejected & counted in `skippedSensitive` |
| 3 | Transaction finishes with `insertedCount === 0 && skippedSensitive > 0` at `server.ts:1414`. | **Handled Safely (HTTP 400 returned, 0 rows written)** |

#### Conclusion
**Fix Verified** - Verified by automated integration test (`server/__tests__/audit.test.ts`, HTTP status `400` asserted) that traversal file paths cannot be persisted or silently succeed.

---

### Server-Side Request Forgery & Redirect Guard

#### Summary
| Field | Value |
|---|---|
| Issue Type | SSRF / Internal Metadata Target & Redirect Bypass |
| Impact | High |
| Affected File | `server/tools.ts:1098` |
| Test Scenario | Calling `validatePublicHttpUrl()` against `http://169.254.169.254/latest/meta-data/`, `http://metadata.google.internal/computeMetadata/v1/`, and `http://127.0.0.1:8080/` |

#### How It Was Fixed
`validatePublicHttpUrl()` rejects non-HTTP(S) schemes, loopback/private/link-local hostnames and DNS-resolved IPv4/IPv6 ranges, and `read_website` sets `redirect: 'manual'` to validate every redirect `Location` URL before following up to 3 hops.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Target URL enters `validatePublicHttpUrl(rawUrl)` in `server/tools.ts`. | Protocol & hostname inspected |
| 2 | Private, loopback, link-local, or cloud metadata hosts (`169.254.169.254`, `metadata.google.internal`, `127.0.0.1`) throw an Error. | Blocked before network socket open |
| 3 | Redirect responses (`3xx`) in `read_website` are intercepted via `redirect: 'manual'` and each `Location` header is re-checked with `validatePublicHttpUrl()`. | **Handled Safely (Redirect target blocked)** |

#### Conclusion
**Fix Verified** - Verified by automated unit tests (`server/__tests__/audit.test.ts`), confirming metadata and loopback targets reject cleanly.

---

### Disallowed CORS Origin & Optional Bearer Auth Enforcement

#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing API Auth Guard / Cross-Origin Enforcement |
| Impact | High |
| Affected File | `server/middleware.ts:26` |
| Test Scenario | Sending `Origin: https://evil-attacker.example` to `GET /api/providers`, and sending unauthenticated vs authenticated `GET /api/providers` when `NEXORA_API_TOKEN` is set |

#### How It Was Fixed
`createCorsMiddleware()` rejects cross-origin `/api/*` requests outside the same host or `APP_URL`/`CORS_ORIGINS` with HTTP `403`. `createOptionalApiAuthMiddleware()` enforces constant-time Bearer token matching on `/api/*` whenever `NEXORA_API_TOKEN` is configured, while keeping `/api/health` accessible.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Cross-origin browser request hits `createCorsMiddleware()` at `server/middleware.ts:26` with `Origin: https://evil-attacker.example`. | Origin not in same-origin or allowlist -> **HTTP 403 returned** |
| 2 | With `NEXORA_API_TOKEN` set, unauthenticated `GET /api/providers` hits `createOptionalApiAuthMiddleware()` at `server/middleware.ts:76`. | Missing/mismatched token -> **HTTP 401 returned** |
| 3 | Request with valid `Authorization: Bearer <token>` matches `timingSafeTokenMatch()`. | **Handled Safely (HTTP 200 returned)** |

#### Conclusion
**Fix Verified** - Verified both via automated integration tests (`server/__tests__/audit.test.ts`) and live `curl` checks against the running Express server (`cors_evil=403`, `providers=200`).
