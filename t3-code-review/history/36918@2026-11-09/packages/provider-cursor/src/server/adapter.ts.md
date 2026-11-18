# packages/provider-cursor/src/server/adapter.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-11-03. Show images from MCP and OpenCode outputs. Tests: "preserves inline raster file content and leaves other files unserved".
- 2026-11-02. /compact compacts with the SDK's summarize. Tests: "fails standalone SDK transport diagnostics and compacts with SDK summarize".
- 2026-11-01. Avoid reporting unfinished tool calls as successful.
- 2026-10-31. Grep count results say "1 match", not "1 matches".
- 2026-10-29. Refresh provider usage when a turn hits its usage limit. Tests: "refreshes the failing instance snapshot after a committed usage_limit terminal", "invalidates cached usage and queues one refresh behind an in-flight refresh", "keeps the waiting usage refresh", "classifies APIError 429 as a usage limit".
- 2026-10-28. Subagent ls, lint and MCP results no longer fail the parent run. Tests: "projects subagent directory trees Cursor serialized without empty lists".

Past bot comments:
- Lines not changed. Minor. Show interrupted reads as unknown in both timelines.
- Lines not changed. Major. Refresh the reused Cursor agent when the thread MCP session changes. Reply: I traced this.
- Lines changed later. Minor. Do not append failed-run text after `turn-ended`. Reply: This targeted a040b20.
