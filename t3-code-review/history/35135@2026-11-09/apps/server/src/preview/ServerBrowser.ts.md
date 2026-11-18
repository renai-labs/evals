# apps/server/src/preview/ServerBrowser.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-11-07. Saved preview screenshots keep full resolution. Tests: "saves the uncapped screenshot while the agent sees the capped one".
- 2026-11-05. Idle agent tabs free a slot when the server's 32-tab browser limit is full. Tests: "re-sends shown to a backend that starts later and when a tab attaches again", "replays an explicit hidden report before announcing another tab", "protects unknown desktop visibility until an explicit hidden report arrives", "a full server takes back the slot of the longest idle agent tab nobody views".
- 2026-11-03. Preview tabs that fail during setup no longer leave their page open.
- 2026-11-03. A preview_open whose first load fails no longer leaves a hidden tab behind. Tests: "an initial download stays available after preview_open reports the navigation error".
- 2026-11-03. Browser setup advice names the server's T3 home. Tests: "names this server".
- 2026-11-02. Streamed Browser clicks no longer wait behind queued wheel bursts.

Past bot comments:
- Lines not changed. High. When the server is full and the requesting agent already has `AGENT_TAB_LIMIT` tabs, `preview_open` closes another session’s idle desktop tab and then still fails with `tabLimit`; the rejected request therefore destroys a tab without opening a replacement. Reply: Right, fixed in 76642bfd9b.
- Lines changed later. Major. Count in-flight opens against the server tab limit. Reply: Not changing this here.
- Lines changed later. Major. Check the caller’s tab limit before evicting another tab. Reply: `freeIdleAgentSlot` returns early when the caller is already at `AGENT_TAB_LIMIT`, and the test asserts nothing is released in that case.
