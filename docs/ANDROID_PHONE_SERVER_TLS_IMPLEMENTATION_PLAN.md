# Android Phone Server TLS Implementation Plan

Status: implementation design only. The current listener remains HTTP and must not be advertised as secure or used for pairing.

Related documents:
- `ANDROID_PHONE_SERVER_PAIRING_PROTOCOL.md`
- `ANDROID_PHONE_SERVER_CLIENT_ROUTE_MAP.md`

## Current verified baseline

- Android minimum SDK is 26; target SDK is 35.
- The embedded listener is NanoHTTPD 2.3.1 on port 8765.
- `PhoneServerService.LocalHealthServer` currently uses plain HTTP.
- The listener currently creates/reuses a 256-bit random Bearer token in encrypted preferences.
- The only registered route is `GET /api/phone/health`; all other paths return 404.
- The existing `NexoraApiClient` OkHttp instance is configured for the HTTPS cloud backend and must not be weakened or repurposed for LAN certificate exceptions.
- The app currently has `android:usesCleartextTraffic="false"`; do not change this global policy to enable local HTTP.

## TLS identity decision

Use a per-installation server identity generated and retained by Android Keystore. Do not bundle a private key, certificate, or shared password in the APK.

Proposed identity lifecycle:
1. Generate an RSA-2048 key pair under a dedicated Android Keystore alias, with signing and key-management purposes limited to TLS server use.
2. Generate a self-signed X.509 certificate for that key, with a bounded validity period and a stable installation identity.
3. Keep the private key non-exportable in Android Keystore. Persist only the alias and public certificate metadata needed to recover the identity.
4. Compute the SHA-256 fingerprint of the DER-encoded leaf certificate. Display it for pairing and include it in the one-time QR payload.
5. If the key/certificate is missing, invalid, or the Keystore entry is invalidated, stop the listener and require a new pairing identity. Never silently downgrade to HTTP.
6. Explicitly revoke all paired-device credentials when the host identity is rotated.

Certificate subject alternative names and local-IP address changes must be handled deliberately. Do not assume the LAN IP remains stable. The pairing client must authenticate the exact certificate fingerprint before trusting the host, rather than trusting a network name supplied by QR data.

## Server TLS adapter

- Build a dedicated TLS identity provider around Android Keystore and Java `KeyStore`, `KeyManagerFactory`, and `SSLContext`.
- Initialize a server-only TLS context from the Keystore-backed private key and certificate chain.
- Pass its `SSLServerSocketFactory` to NanoHTTPD's secure-listener API.
- Retain platform TLS protocol and cipher defaults; do not enable obsolete SSL/TLS protocols or custom weak cipher suites.
- Fail startup closed if identity creation, key-manager initialization, secure socket creation, or certificate fingerprinting fails.
- Do not log private-key material, pairing secrets, bearer credentials, or full QR payloads.
- Bind to an explicitly selected local network interface where supported. Avoid unintentionally exposing the listener on every interface; test Wi-Fi and hotspot behavior separately.

## Dedicated pinned client

Do not alter the cloud `NexoraApiClient` trust configuration.

Create a separate phone-host client that receives the expected certificate fingerprint from the completed pairing flow:
- Use a dedicated OkHttp client instance and dedicated certificate-pinning trust manager.
- Trust only the exact leaf certificate whose SHA-256 fingerprint matches the stored pairing record.
- Any mismatch, missing certificate, expired pairing, or TLS handshake error must fail closed.
- If a custom hostname verifier is required for changing private LAN IP addresses, it may accept only after the same dedicated trust manager has validated the exact pinned certificate. It must never be installed globally or on the cloud client.
- Never accept all certificates, all hostnames, or user-supplied arbitrary trust anchors.
- Never fall back to HTTP after a TLS failure.
- Keep the pin separate from the session credential; certificate identity and device authorization are different checks.

## Pairing and credential separation

The existing `phone_server_token` is a prototype per-install Bearer token. It is not suitable as the final multi-device session credential and must not be placed in QR codes.

After TLS passes:
1. Host creates a short-lived one-time pairing secret and stores only a verifier.
2. QR contains the local HTTPS endpoint, pairing ID, one-time secret, and leaf certificate fingerprint.
3. Client validates the pinned certificate before sending the one-time secret.
4. Host requires explicit user approval.
5. Host issues a unique high-entropy credential for that paired device.
6. Store the credential securely on the client and only a verifier/hash on the host.
7. Support per-device listing, immediate revocation, expiry, and host-wide rotation.

## Required tests before enabling pairing

### Unit tests
- Stable fingerprint for identical DER certificate bytes.
- Fingerprint changes when certificate changes.
- Wrong-length, malformed, or wrong fingerprint is rejected.
- Missing Keystore alias and invalidated key fail closed.
- No HTTP fallback path exists in the phone-host client.
- Cloud client configuration remains unchanged.

### Android instrumentation tests
- Generate and reload the identity on API 26 and a current Android API.
- Confirm private key remains accessible only through Android Keystore operations.
- Start NanoHTTPD with TLS and verify an HTTPS health request.
- Confirm wrong pin fails before any HTTP route is reached.
- Confirm the health route still requires authorization.
- Confirm the server stops cleanly and does not restart as plaintext after TLS startup failure.
- Exercise Wi-Fi, hotspot, network changes, screen-off, process death, and reboot.

### Release gate
Do not enable QR pairing, application API routes, or claim the phone server is secure until the instrumentation suite passes on at least two physical Android devices. Keep the health-only route and PR unmerged until then.
