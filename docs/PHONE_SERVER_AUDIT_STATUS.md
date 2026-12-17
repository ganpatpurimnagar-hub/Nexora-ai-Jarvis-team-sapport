# Phone server audit status (2026-12-17)

Branch: `feature/android-phone-hosted-server` / `audit/nexora-hardening`

## VERIFIED in code

- Opt-in foreground `PhoneServerService` (start / stop / status)
- Notification channel + stop action
- Bearer-gated `GET /api/phone/health` on port 8765
- Per-install token in encrypted SharedPreferences (`SecurityStore`)
- LAN private IPv4 listing (`LanAddressProvider`)
- Keystore TLS **infrastructure** classes (identity, socket factory, pin client)
- Unit tests for authorization, fingerprint helpers, LAN provider, pinned client
- `POST_NOTIFICATIONS` permission declared on `audit/nexora-hardening`

## NOT VERIFIED on device

- Notification visibility on Android 13+
- LAN reachability from a second phone
- Keystore TLS handshake on a live socket

## NOT implemented (do not claim done)

- Express route parity on phone
- Server SQLite schema on Android for studio data
- TLS attached to NanoHTTPD `LocalHealthServer`
- Pairing UI (QR / pin exchange)
- `NexoraApiClient` mode for phone server

## TLS claim policy

Do **not** report TLS as enabled until `LocalHealthServer` uses `AndroidKeystoreTlsSocketFactory` and a pinned client handshake is tested on a real device.
