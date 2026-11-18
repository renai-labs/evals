# apps/desktop/src/preview/Manager.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-11-05. Idle agent tabs free a slot when the server's 32-tab browser limit is full. Tests: "re-sends shown to a backend that starts later and when a tab attaches again", "replays an explicit hidden report before announcing another tab", "protects unknown desktop visibility until an explicit hidden report arrives", "a full server takes back the slot of the longest idle agent tab nobody views".
- 2026-11-03. Ctrl+R on macOS reaches the preview page instead of reloading it.
- 2026-11-01. Mod+L focuses the browser address bar from a focused page. Tests: "forwards address-bar focus from a focused desktop page", "focuses and selects the address from forwarded desktop actions only while visible".
- 2026-10-31. Data: popups no longer replace the preview tab. Tests: "opens HTTP links in preview tabs", "denies local and inline schemes that no page could open in place itself".
- 2026-10-30. A stalled capture no longer freezes picture-in-picture.
- 2026-10-25. Hidden preview tabs throttle instead of running at full speed. Tests: "acknowledges Playwright", "emulates focus while the server drives a guest, then lets a hidden one throttle", "keeps a guest focused while a command it is running is still pending", "lets a guest throttle once Chromium can no longer answer its pending command".

Past bot comments:
- Lines not changed. Minor. Bound the page promise used by `Runtime.evaluate`. Reply: Confirmed against the source and addressed in 0702402836d1e0520d6fc2b9a5b30fc92c805fa8.
- Lines changed later. Minor. Maintainability & Code Quality. Reply: the span now uses `PreviewManager.restoreControlSession`, matching the service and its other operations.
