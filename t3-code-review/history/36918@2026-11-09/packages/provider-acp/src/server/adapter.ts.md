# packages/provider-acp/src/server/adapter.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-11-08. Refresh linking tools in existing agent sessions.
- 2026-11-07. Preserve native form questions and typed answers. Tests: "asks form fields with their fixed choices and answers in the declared types", "keeps explicit empty selections and checks selection counts", "answers a field named __proto__ like any other field", "declines a form whose selection counts the client cannot answer, without asking".
- 2026-11-07. Retain streamed child tool output. Tests: "retains streamed child tool output through the generic Devin route", "keeps stopped child tools interrupted when a late output chunk arrives", "keeps native child tools interrupted after idle and late output".
- 2026-11-06. ACP agents get T3CODE_THREAD_ID like Claude and Codex sessions. Tests: "the agent process env names the thread it serves".
- 2026-11-05. Time out silent Antigravity prompts. Tests: "fails a prompt its agent leaves silent past the inactivity timeout", "holds the inactivity timeout while the agent waits on an approval", "fails a running prompt once when its agent process exits".
- 2026-11-03. Show images from MCP and OpenCode outputs. Tests: "preserves inline raster file content and leaves other files unserved".

Past bot comments:
- Lines changed later. Minor. Add a Git header before each structured patch when Git patches are present.
- Lines not changed. Minor. Keep the second file's preview when a legacy entry has no recorded change.
- Lines not changed. Major. Reapply Kiro policy configuration when `runtimeMode` changes. Reply: An active Kiro session never sees a runtime-mode-only change, so neither path can keep `autopilot` stale. - Kiro keeps the shared ACP default `supportsRuntimeModeSwitchInSession: false` (`KiroProvider...
