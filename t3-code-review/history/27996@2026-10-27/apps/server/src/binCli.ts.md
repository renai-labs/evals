# apps/server/src/binCli.ts

This note comes from main before 2026-10-27. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-10-19. ACP Registry loads on networks with slow IPv4 connects. Tests: "raises a default below the floor to 1000 ms", "keeps a larger configured timeout".
- 2026-10-15. A dropped HTTP/2 connection no longer crashes the server. Tests: "makes the global dispatcher negotiate HTTP/1.1 and keeps the env proxy agent".
- 2026-10-04. Reject accidental server launches. Tests: "rejects unknown command words without creating a home or project", "shows help without creating state", "refuses manual startup over a live server before creating directories", "keeps stale records and supervised startup out of the manual launch preflight".

Past bot comments:
- Lines changed later. High. `runCli()` always resets Node's auto-select-family attempt timeout to `1_000` ms, so a longer value configured with `--network-family-autoselection-attempt-timeout` or `NODE_OPTIONS` is silently ignored and slow IPv4 connections can still be abandoned. Reply: Valid.
- Lines changed later. Minor. Expose a safe registry failure reason. Reply: Out of scope for this PR.
