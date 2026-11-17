# apps/server/src/config.ts

This note comes from main before 2026-10-27. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-10-25. Resources add OTel semconv runtime and browser keys. Tests: "describes the Node runtime and the desktop mode under semantic or t3code keys".
- 2026-10-25. Restore files reverted by 5f1f604. Tests: "resolveWsl carries the kill switch and resource attributes into the distro", "dispatch records the command outcome and its duration", "records the outcome and duration of a committed project command", "reports a deleted worktree".
- 2026-10-25. Every exported resource names its service instance. Tests: "exports the operator", "stays the same for the process unless the operator set one".
- 2026-10-25. Every app reports its own environment and release channel. Tests: "resolveWsl carries the kill switch and resource attributes into the distro".
- 2026-10-23. Custom resource attributes use the t3code prefix. Tests: "exports a resource that names whether the desktop app launched the server".
- 2026-10-21. Server tests resolve the macOS temp dir symlink.

Past bot comments:
- Lines changed later. The server now derives its exported deployment environment from `devUrl`, but the shared helper tests only cover an explicit boolean; they do not verify this server mapping.
- Lines not changed. This changes the server's exported telemetry resource, but the focused tests cover only the ID helper, desktop, and mobile; none checks the server resource.
- Lines changed later. Minor. Use an explicit development-build signal for server telemetry.
