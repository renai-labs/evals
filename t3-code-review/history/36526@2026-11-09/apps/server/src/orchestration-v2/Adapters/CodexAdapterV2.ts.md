# apps/server/src/orchestration-v2/Adapters/CodexAdapterV2.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-11-05. Sharing usage limits offer the existing recovery options. Tests: "treats only ChatGPT sharing allowance limits as usage limits", "does not infer sharing codes from incidental mentions in turn errors", "reads sharing codes from structured errors and exact turn details".
- 2026-11-03. Show images from MCP and OpenCode outputs. Tests: "preserves inline raster file content and leaves other files unserved".
- 2026-11-03. Forking a Codex thread archived outside T3 Code no longer fails. Tests: "unarchives an archived Codex source thread before forking it".
- 2026-11-03. Dev servers a Codex agent starts show under its thread. Tests: "counts the app-server as a running agent until its session closes".
- 2026-11-03. Codex threads open in another client are no longer silently replaced. Tests: "reports a thread another Codex client is writing to as in use", "explains a native thread another client is writing to".
- 2026-11-02. Reject oversized goal objectives before dispatch. Tests: "rejects an oversized /goal objective before any goal request", "sends a /goal objective at the 4000 character limit unchanged", "records a provider".
