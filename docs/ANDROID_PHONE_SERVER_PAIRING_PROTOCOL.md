# Nexora Android Phone-Server Pairing Protocol

Status: design specification only. No pairing endpoint or QR flow is enabled by this document.

## Security boundary

The current listener exposes only the authenticated health route. Do not add chat, GitHub, file, memory, task, or database routes until this protocol is implemented and tested. CORS is not authentication. A LAN address is not a trust boundary.

## Required transport

- Pairing and all post-pairing API traffic must use TLS.
- The host generates an installation-specific TLS key pair and certificate. Keep the private key in Android Keystore where supported.
- The QR payload carries the host address/port and the SHA-256 certificate public-key fingerprint. The client must pin and verify that fingerprint before sending any credential.
- Never silently fall back to plain HTTP if TLS setup or certificate verification fails.
- If the chosen embedded-server library cannot provide TLS with the required certificate handling, replace or extend it before enabling pairing.

## Pairing flow

1. The user explicitly starts hosting and selects **Pair a device**.
2. The host creates a cryptographically random, single-use pairing secret with at least 128 bits of entropy, a unique pairing ID, and a short expiry (maximum two minutes). Store only a verifier/hash of the secret.
3. The QR contains only: protocol version, host URL, pairing ID, one-time secret, and TLS certificate fingerprint. It must not contain a permanent API token or refresh credential.
4. The client scans the QR, validates the protocol version and pinned TLS fingerprint, then submits the pairing ID and one-time secret over the pinned TLS connection.
5. The host atomically consumes the pairing record. Expired, already-used, revoked, or invalid records are rejected. A successful attempt must not be replayable.
6. The host displays the requesting device name and asks the host user to approve it. Do not issue a session before explicit approval.
7. After approval, mint a unique high-entropy random credential for that device. Return it once over the pinned TLS channel. Store the credential only in encrypted client storage; store only a verifier/hash on the host.
8. The client sends the credential on every protected request. Use constant-time verifier comparison and never put credentials in URLs, QR codes, logs, analytics, or crash reports.

## Abuse controls

- Apply per-source and global rate limits to pairing attempts; use bounded exponential backoff.
- Limit active pairing requests and pending approvals. Expire pending requests automatically.
- Use generic authentication errors so responses do not reveal whether a pairing ID exists.
- Enforce request size limits, read timeouts, and a maximum number of concurrent clients.
- Do not trust client-provided device names as identifiers; assign a host-generated device ID.
- Require user confirmation on the host for every new device.

## Device management

- Settings must list paired devices with host-generated ID, user-visible name, creation time, and last-seen time.
- Revoke must invalidate the credential immediately, close that device's active sessions, and reject its next request.
- Provide **Revoke all** and **Rotate host identity** actions. Rotating the host identity invalidates pending pairings and all device credentials.
- Do not expose credential values in the device list or provide a reveal/copy action.
- Keep an audit trail of pair, approve, reject, and revoke events without storing secrets or message content.

## Credential and session rules

- Use a separate credential per device; never share one installation-wide bearer token among clients.
- Persist credential verifiers transactionally. A restart must not resurrect revoked credentials.
- Protect state with Android Keystore-backed encryption and database access controls.
- Add expiry/rotation policy and define behavior for lost devices before release.
- All protected routes must authenticate and authorize the device. A successful health check is not proof that application APIs are safe.

## Required tests before enabling routes

- Correct pairing succeeds only after host approval.
- Wrong secret, expired secret, reused secret, wrong TLS fingerprint, and rejected approval all fail.
- Repeated guesses trigger rate limits without crashing or blocking the host UI.
- A paired device can access only the allowed route set.
- Revocation takes effect immediately, including for existing connections.
- Restart preserves valid pairings and revocations.
- Host identity rotation invalidates every old pairing and credential.
- Credentials never appear in logs, QR payloads after first pairing, URLs, or exported diagnostics.
- Test two physical Android devices on trusted Wi-Fi and hotspot networks, including network changes and screen-off behavior.

## Implementation order

1. Select and verify a TLS-capable embedded HTTP server on the supported Android API range.
2. Implement the host identity/certificate lifecycle and certificate-pinned client transport.
3. Implement one-time pairing storage, expiry, atomic consumption, host approval, and rate limits.
4. Implement per-device credential issuance, encrypted storage, authentication, and revocation.
5. Add QR UI and paired-device management.
6. Add a minimal persisted read/write API with migration and parity tests.
7. Only then consider porting AI streaming, GitHub, files, tasks, and other application APIs.

Until all acceptance tests pass, keep the server health-only and keep this feature branch unmerged.
