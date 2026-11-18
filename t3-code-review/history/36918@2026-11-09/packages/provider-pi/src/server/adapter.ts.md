# packages/provider-pi/src/server/adapter.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-11-07. Preserve explicit thinking when switching models.
- 2026-11-03. Extension errors name folder extensions instead of "index".
- 2026-11-03. Short-lived Pi processes no longer lose rotated OAuth tokens. Tests: "runs Pi offline, since the process is stopped as soon as it answers".
- 2026-11-02. Hold messages until compaction ends. Tests: "delivers a turn-start prompt sent during detached compaction once it ends", "delivers a steer sent during in-turn compaction once it ends".
- 2026-11-01. Show an extension dialog's title once. Tests: "keeps an input dialog".
- 2026-10-30. Nest tools called through another tool under their caller. Tests: "nests tools called through another tool under their caller".

Past bot comments:
- Lines not changed. Minor. Restore statuses after non-cancellation lifecycle failures.
- Lines not changed. Minor. Retry a compaction rejection that arrives after `compaction_end`. Reply: Not reachable with Pi 1.4.0.
- Lines changed later. High. During a runtime-restart Stop, `compaction_end` sends held prompts for the still-active turn even after that turn is marked interrupted, so cancelled messages can start new Pi work before termination. Reply: compaction_end now skips held prompts when their turn is interrupted or stopRequested is set.
