# packages/shared/src/observability.ts

This note comes from main before 2026-10-27. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-10-25. Resources add OTel semconv runtime and browser keys. Tests: "describes the Node runtime and the desktop mode under semantic or t3code keys".
- 2026-10-25. Restore files reverted by 5f1f604. Tests: "resolveWsl carries the kill switch and resource attributes into the distro", "dispatch records the command outcome and its duration", "records the outcome and duration of a committed project command", "reports a deleted worktree".
- 2026-10-25. Every exported resource names its service instance. Tests: "exports the operator", "stays the same for the process unless the operator set one".
- 2026-10-05. A failing trace disk no longer stalls the server. Tests: "drops records after a failed write and logs once per failure episode".
- 2026-09-26. The renderer trace proxy stops tracing itself. Tests: "does not trace browser OTLP trace exports on the server", "clamps oversized renderer span and event attributes".
- 2026-08-06. Prevent reconnect loops during server stalls. Tests: "memoizes editor discovery and refreshes after the cache window", "reconnects immediately when the foreground liveness probe fails", "keeps normal backoff when a reconnect after a failed wake probe also fails", "uses the full tolerance window for a stalled desktop foreground probe".

Past bot comments:
- Lines not changed. Minor. Preserve each write-outcome transition. Reply: Keeping this as is.
- Lines changed later. Minor. Accept the full IPv4 loopback range. Reply: 2c922f84
- Lines changed later. Major. Sensitive Data Exposure Exploitability: Moderate CWE: CWE-319 — Cleartext Transmission of Sensitive Information Restrict `127.` matching to numeric IPv4 addresses. Reply: 5ea7a51
