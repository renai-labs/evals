# apps/server/src/orchestration-v2/RunExecutionService.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-11-01. Token telemetry counts each request once and only confirmed models. Tests: "leaves models unknown when a step ends without a seen start", "measures Claude ledger growth only from a known, nondecreasing baseline", "keeps a request partial when its start, a steered segment, or a counter is missing", "confirms only the models a provider reported".
- 2026-11-01. Show why Codex hooks stopped a turn.
- 2026-10-31. Show the database error instead of "Provider turn failed." when event ingestion can't write.
- 2026-10-30. Codex generated images show in chat, including on Android with a Windows host. Tests: "keeps ingesting until queued background work clears after the probe goes idle".
- 2026-10-25. Hidden preview tabs throttle instead of running at full speed. Tests: "acknowledges Playwright", "emulates focus while the server drives a guest, then lets a hidden one throttle", "keeps a guest focused while a command it is running is still pending", "lets a guest throttle once Chromium can no longer answer its pending command".
- 2026-10-25. Ended roots no longer leave provider turns running. Tests: "startup ends the provider turn of a native child root it cancels".

Past bot comments:
- Lines not changed. Minor. Check `agentTurnsSettled` for events that are not accepted. Reply: The settle check now runs in its own `Stream.tap` after the accepted-event tap, so unaccepted handover events also reach it.
- Lines changed later. Minor. Preserve an already-terminal provider turn.
- Lines not changed. Major. Persist a known terminal snapshot even when interruption fails. Reply: Not changing this.
