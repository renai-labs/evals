# apps/server/src/cloud/ManagedEndpointRuntime.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-11-05. Restart T3 Connect's tunnel client when Cloudflare drops it. Tests: "restarts cloudflared when Cloudflare has no connector but it reports ready", "starts a new streak after a healthy check that a newer check overtook", "rejects a restart when an overtaken healthy check finishes while it waits", "drops the confirming check of a streak that already ended".
- 2026-11-01. T3 Connect keeps a log file of its tunnel connector. Tests: "keeps redacted connector logs bounded even when rotation fails".
- 2026-11-01. Remember T3 Connect HTTP/2 fallback across restarts.
- 2026-10-30. Retain relay unregister events at normal log level. Tests: "classifies connection unregistration apart from registration and routine output", "logs a connection unregistration at info with the connector token redacted".
- 2026-10-19. T3 Connect falls back to HTTP/2 after repeated QUIC stalls. Tests: "falls back after 30 recent QUIC stalls across exits, until the runtime restarts", "preserves an explicit transport choice despite repeated QUIC stalls", "requests recovery after a failed HTTP/2 spawn and retries with HTTP/2", "discards a pending fallback when its connector is replaced or removed".
- 2026-10-14. T3 Connect no longer stays down after a network change.

Past bot comments:
- Lines changed later. Minor. Preserve errors already produced by `RotatingFileSink`. Reply: Fixed: the catch now passes an existing `RotatingFileSinkError` through and wraps only other failures.
- Lines not changed. Minor. Report write failures instead of silently losing the tunnel log.
- Lines not changed. Minor. Enforce the size limit for oversized entries.
