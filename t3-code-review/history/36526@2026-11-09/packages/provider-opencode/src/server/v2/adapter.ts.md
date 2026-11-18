# packages/provider-opencode/src/server/v2/adapter.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-11-03. Show images from MCP and OpenCode outputs. Tests: "preserves inline raster file content and leaves other files unserved".
- 2026-11-03. A command that exits non-zero is stored as failed, not completed. Tests: "stores a shell command that exits non-zero as failed".
- 2026-11-03. Nested custom commands like /git/commit run as commands.
- 2026-11-02. Publish ordered pending-work snapshots. Tests: "clears a nested report cancelled during a held wake", "clears the caller".
- 2026-11-02. OpenCode no longer drops a $skill read before its directory scan ends. Tests: "sends a $skill that appears once OpenCode finishes scanning the directory".
- 2026-11-03. Forks from compacted threads no longer fail. Tests: "rejects unreadable rollback history before cutting the native session".

Past bot comments:
- Lines changed later. Minor. Data Integrity & Integration. Reply: Both wake replay paths now refresh the full descendant subtree in reverse order, matching reconnect reconciliation.
- Lines not changed. Minor. Refresh ancestors after replaying a child wake.
- Lines not changed. Major. Do not treat a timed-out model read as scan completion. Reply: Intended.
