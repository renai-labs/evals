# packages/provider-core/src/server/ProviderAdapter.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-11-08. Refresh linking tools in existing agent sessions.
- 2026-11-03. Codex threads open in another client are no longer silently replaced. Tests: "reports a thread another Codex client is writing to as in use", "explains a native thread another client is writing to".
- 2026-11-02. Publish ordered pending-work snapshots. Tests: "clears a nested report cancelled during a held wake", "clears the caller".
- 2026-11-01. Show why Codex hooks stopped a turn.
- 2026-11-01. Claude threads revert to the message after a /compact.
- 2026-10-30. Codex generated images show in chat, including on Android with a Windows host. Tests: "keeps ingesting until queued background work clears after the probe goes idle".

Past bot comments:
- Lines changed later. `session_stopped` now drives caller control flow in `McpAppRequests.adapterFailure`, rather than serving only as diagnostics. Reply: added `ProviderAdapterSessionStoppedError` to the adapter error union.
- Lines not changed. Major. Preserve the request error as the cause. Reply: `ProviderAdapterThreadInUseError` now requires `cause`, and the adapter passes the Codex request error.
