# packages/provider-cursor/src/server/CursorAgentSdk.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-11-02. /compact compacts with the SDK's summarize. Tests: "fails standalone SDK transport diagnostics and compacts with SDK summarize".
- 2026-10-29. Refresh provider usage when a turn hits its usage limit. Tests: "refreshes the failing instance snapshot after a committed usage_limit terminal", "invalidates cached usage and queues one refresh behind an in-flight refresh", "keeps the waiting usage refresh", "classifies APIError 429 as a usage limit".
- 2026-10-18. Failed Cursor turns show Cursor's reason. Tests: "names the SDK".

Past bot comments:
- Lines not changed. Major. Report summary fallback to the user. Reply: Not changing this here.
- Lines changed later. `CursorAgentSdkRunnerError.message` now derives from `cause`, violating the tagged-error convention that messages use structured attributes only.
