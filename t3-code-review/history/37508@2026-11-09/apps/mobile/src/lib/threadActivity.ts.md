# apps/mobile/src/lib/threadActivity.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-11-03. Multi-file patches show every changed file. Tests: "counts every file of a multi-file patch".
- 2026-11-01. Cap live work-log summaries for long approval prompts. Tests: "caps live thought previews while preserving reasoning detail".
- 2026-10-29. Show MCP App forms from failed tool results. Tests: "shows a captured MCP app for a failed deferred write", "captures the app of a tool call that defers to its form", "hosts an MCP app whose call failed, as a form-deferring write does".
- 2026-10-29. Fork rows show a readable label instead of a thread ID.
- 2026-10-28. Load long thread history in bounded pages. Tests: "defers completed work above 150 items and keeps conversation and persistent rows", "replaces only the updated visible item and retains its deferred work cursor", "loads a long unwrapped turn through its user message and resumes failed pages", "loads deferred work on demand and resumes a failed page".
- 2026-10-28. Avoid duplicate queued message entries. Tests: "force sends multiple queued messages and can force send a requeued message again".

Past bot comments:
- Lines changed later. High. During an active run, Zen hides a completed steer answer from that same run, so the user cannot read it while the agent handles the steer. Reply: Agreed.
- Lines not changed. Minor. Use the uniform fork label for titled forks.
- Lines not changed. Minor. Keep the interrupt result when no compaction item exists. Reply: Already fixed in 6a835f7.
