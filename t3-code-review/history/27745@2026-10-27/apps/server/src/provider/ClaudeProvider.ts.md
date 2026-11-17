# apps/server/src/provider/ClaudeProvider.ts

This note comes from main before 2026-10-27. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-10-25. Restore files reverted by 5f1f604. Tests: "resolveWsl carries the kill switch and resource attributes into the distro", "dispatch records the command outcome and its duration", "records the outcome and duration of a committed project command", "reports a deleted worktree".
- 2026-10-19. Older probes no longer overwrite live usage limits. Tests: "keeps live usage through a refresh of cached Claude capabilities", "uses read order for windows while taking metadata from the successful probe".
- 2026-10-19. Custom Claude endpoint no longer reads as logged out.
- 2026-10-19. A slow Claude CLI is no longer reported as failing to run.
- 2026-10-18. Recover after Claude capability probe failures. Tests: "fails a hung initialization probe with a timeout", "scopes Claude".
- 2026-10-14. Claude works next to an enterprise managed-mcp.json. Tests: "drops strict MCP mode, and only that, next to an administrator".

Past bot comments:
- Lines changed later. Minor. Do not classify invalid URLs as custom endpoints. Reply: An unparseable `ANTHROPIC_BASE_URL` now returns `false` from `usesCustomClaudeApiEndpoint`, so it cannot stand in for a confirmed endpoint and the logged-out verdict still applies.
- Lines changed later. Minor. Require an HTTP(S) URL with a hostname before classifying a custom endpoint.
- Lines changed later. Major. Check the `"none"` API key source before reporting authentication.
