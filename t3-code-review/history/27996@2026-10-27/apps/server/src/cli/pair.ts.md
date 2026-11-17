# apps/server/src/cli/pair.ts

This note comes from main before 2026-10-27. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-10-23. Reject pairing with an incompatible server protocol. Tests: "rejects a server on another protocol before opening its database".
- 2026-10-21. T3 pair in a worktree no longer falls back to the live install. Tests: "does not fall back to the shared home from a linked worktree".
- 2026-10-20. T3 Connect and Tailscale Serve reach servers bound to ::1. Tests: "publishes an IPv6-only server through Tailscale Serve when pairing", "registers and starts a managed tunnel at the bound IPv6 loopback address".
- 2026-10-19. Explain a disabled tailnet Serve instead of timing out. Tests: "explains a tailnet without HTTPS serve instead of running tailscale serve", "reads the HTTPS serve capability from the status capability map".
- 2026-10-06. Preserve explicitly granted pairing scopes. Tests: "preserves pairing grants after rejecting scopes they do not grant", "narrows seeded desktop grants to the requested scopes", "mints a pairing grant with only the selected scopes", "exchanges a root URL token after caching an authenticated state".

Past bot comments:
- Lines not changed. Major. Maintainability & Code Quality. Reply: Not changing this here.
- Lines not changed. Major. Do not pass an unsupported IPv6 target to Tailscale Serve. Reply: not changing this.
