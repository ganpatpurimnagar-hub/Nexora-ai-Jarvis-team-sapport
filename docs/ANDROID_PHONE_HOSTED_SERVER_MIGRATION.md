# Android Phone-Hosted Server Migration

Status: architecture preparation only. No listener, ON/OFF control, or remote-access tunnel is implemented by this document.

## Goal

Allow the Nexora Android app to optionally host its backend on the current phone. Other devices on the same trusted Wi-Fi/hotspot may pair and use it. Hosting must be explicitly started and stopped by the user. The app must not silently expose a server after reboot or app restart.

## Existing implementation facts

- The Android client is a native Kotlin/Jetpack Compose app.
- The current backend is a Node.js/Express application in `server.ts`.
- The backend imports `better-sqlite3` from `server/db.ts`.
- The Android app currently calls a configured HTTPS Cloud Run endpoint through `NexoraApiClient`.
- The Android app already has a local Room/SQLite offline cache, but that cache is not a drop-in replacement for the server database or its transaction semantics.
- The Android manifest currently declares INTERNET and ACCESS_NETWORK_STATE only. It has no hosting service or foreground-service declaration.

## Required migration (do not fake this with a status button)

1. Inventory every Express route, middleware, request/response model, streaming route, and database operation used by the Android client. Record parity tests before porting.
2. Implement an Android-compatible embedded HTTP server in Kotlin. Keep route behavior and JSON contracts compatible with `NexoraApiClient`. Do not attempt to execute Node.js or `better-sqlite3` inside the APK.
3. Migrate server persistence to an Android-supported SQLite implementation with explicit schema migrations, foreign keys, transactions, and backup/export behavior. Do not reuse the offline cache tables as server tables without a reviewed migration.
4. Implement a user-started foreground service with a persistent notification, explicit stop action, lifecycle handling, and an OS-version-appropriate foreground-service type. Confirm current Android policy and target-SDK requirements before declaring the service in the manifest.
5. Bind only to the intended network interfaces. Never expose an unauthenticated listener on all interfaces. Add a pairing flow with a high-entropy per-host secret, revocation, rate limits, and per-request authorization. Do not ship a shared default password or API token.
6. Add a Server Control UI only after the listener and health endpoint work. Show actual bind address, port, service state, uptime, and active client count. The OFF action must close the listener and reject new connections.
7. Test two physical devices on the same Wi-Fi and on a phone hotspot. Include network changes, screen-off behavior, process death, reboot, and explicit stop tests.
8. Treat access from outside the local network as a separate feature. It requires a secure outbound tunnel or managed relay, authenticated device pairing, TLS, and abuse controls. Do not assume carrier networks allow inbound connections.

## Security and platform constraints

- Local-network access must be opt-in and documented. Review Android local-network permission behavior for every supported OS/target SDK combination.
- Do not weaken global cleartext-traffic policy merely to make local HTTP requests work. Prefer a narrowly scoped network-security approach or authenticated TLS where practical.
- A foreground notification must make hosting visible and provide a stop control.
- Store host credentials using Android Keystore-backed storage. Never log tokens, message contents, or secrets.
- CORS is not authentication. Local-network clients still require authorization.
- The Cloud Run backend remains a separate remote backend. Its health status must not be represented as healthy unless the real health endpoint and database check pass.

## Acceptance criteria

- Starting the server from the app creates a real listening socket and a successful authenticated health response.
- A second physical device can pair and call a representative read/write API route; data persists after service restart.
- Stopping the server closes the socket; the second device can no longer connect.
- App restart and phone reboot do not start hosting automatically.
- Existing cloud mode and offline mode continue to work.
- Unit tests, Android lint, APK build, and device-level integration tests pass.
- The UI never reports ON/Connected based only on a preference flag; it reflects the actual service and listener state.

## Current implementation status

Partially implemented on `feature/android-phone-hosted-server`:

- A user-started Android foreground service hosts a NanoHTTPD listener on port 8765.
- The only enabled route is `GET /api/phone/health`; it explicitly reports `apiReady: false`.
- Settings currently provides Start/Stop controls and displays detected private IPv4 health URLs.
- The foreground notification includes a Stop Server action.
- Service status and startup errors are broadcast to the app UI.
- A LAN-address provider has unit tests.
- The health endpoint requires a per-install random Bearer token stored in encrypted preferences; missing/invalid credentials receive HTTP 401.
- The service supports a status query so the Settings UI can refresh actual listener state when the app is reopened; an idle service created only for a status query stops itself.

Not implemented or not verified yet:

- Authenticated device pairing and secure token handoff to a second device.
- Token revocation/rotation controls in the UI and request rate limiting.
- The Nexora application API routes and compatible streaming behavior.
- A dedicated server database schema and migration from the Node.js `better-sqlite3` database.
- LAN interface binding restrictions beyond the current NanoHTTPD listener behavior.
- Reliable state restoration after app recreation, uptime/client metrics, and network-change handling.
- Two-physical-device testing, hotspot testing, process-death/reboot testing, and full acceptance testing.

The phone-hosted feature is currently a health-check prototype, not a replacement for the Cloud Run backend. Keep the feature branch unmerged until security, API parity, persistence, and device-level acceptance criteria are met.
