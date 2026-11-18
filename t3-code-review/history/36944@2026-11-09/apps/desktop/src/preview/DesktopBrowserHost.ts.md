# apps/desktop/src/preview/DesktopBrowserHost.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-11-05. Idle agent tabs free a slot when the server's 32-tab browser limit is full. Tests: "re-sends shown to a backend that starts later and when a tab attaches again", "replays an explicit hidden report before announcing another tab", "protects unknown desktop visibility until an explicit hidden report arrives", "a full server takes back the slot of the longest idle agent tab nobody views".
- 2026-11-01. Keep preview download settings out of app exports. Tests: "captures preview downloads without changing the default browser context", "keeps denial scoped to the preview and restores Electron", "does not publish download events when the connection has disabled them".
- 2026-11-01. Preserve host focus on preview pointer presses.
- 2026-10-30. Oversized preview events no longer take down the app. Tests: "fails only an oversized reply and still returns a large screenshot", "detaches only the tab whose CDP event is too large to relay".
- 2026-10-25. Hidden preview tabs throttle instead of running at full speed. Tests: "acknowledges Playwright", "emulates focus while the server drives a guest, then lets a hidden one throttle", "keeps a guest focused while a command it is running is still pending", "lets a guest throttle once Chromium can no longer answer its pending command".
- 2026-10-23. Reduce app crashes when a preview tab's renderer dies during agent screenshots. Tests: "sends a page one screenshot at a time", "stops waiting on a screenshot the page navigated away from", "drops screenshots a released relay left waiting".

Past bot comments:
- Lines changed later. High. After an oversized event, newly created iframe and worker targets remain paused, so page activity that depends on them hangs.
- Lines changed later. Medium. A screenshot whose session detaches while `tab.focusChange` is pending is still sent; `dropSessionHolds` has already removed its painting hold, so an unanswered capture can keep `screenshotTurn` occupied and block later screenshots. Reply: Owner liveness now sits in the screenshot's `live` predicate, and `forward` checks it right before send, after any pending focus change.
- Lines changed later. High. When a viewer detaches or its relay is released while its screenshot is queued behind an unanswered capture, the queue entry remains and keeps focus emulation and painting active indefinitely, even though no consumer remains. Reply: Each queue entry now carries `live` (relay current and session not detached).
