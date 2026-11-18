# packages/provider-opencode/src/server/adapter.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-11-06. Tools stopped mid-run show as interrupted, not failed.
- 2026-11-03. Show images from MCP and OpenCode outputs. Tests: "preserves inline raster file content and leaves other files unserved".
- 2026-11-03. A command that exits non-zero is stored as failed, not completed. Tests: "stores a shell command that exits non-zero as failed".
- 2026-11-03. Nested custom commands like /git/commit run as commands.
- 2026-11-01. Steers keep the turn's agent, variant and instructions. Tests: "steers with the turn".
- 2026-10-31. Show a readable message when a provider error is <none>.

Past bot comments:
- Lines not changed. Major. Maintainability & Code Quality. Reply: Extended the existing legacy question test in 5b2be36e13 to assert that turn_item.updated precedes runtime_request.updated.
- Lines not changed. High. A child downgraded from Full access to Supervised remains able to run shell commands without approval: the parent's current rules do not match the child's previously installed `*: allow`, so that rule survives filtering and is appended after the new rules, where OpenCode's last-matching-rule behavio...
- Lines changed later. Minor. Advance `inheritedParentRules` on the no-op child path.
