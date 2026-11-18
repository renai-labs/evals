# apps/web/src/browser/HostedBrowserWebview.tsx

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-11-05. Idle agent tabs free a slot when the server's 32-tab browser limit is full. Tests: "re-sends shown to a backend that starts later and when a tab attaches again", "replays an explicit hidden report before announcing another tab", "protects unknown desktop visibility until an explicit hidden report arrives", "a full server takes back the slot of the longest idle agent tab nobody views".
- 2026-10-26. Browser viewport resizes work without an open preview panel. Tests: "reports each environment once per config and input", "reports every target again when the profile settings change", "reports an environment again once it becomes operable again", "resizes a tab that no preview panel is showing".
- 2026-10-19. Preview viewports keep their size when the main window is zoomed. Tests: "keeps fixed viewports sized in guest pixels across host zoom and fitted surfaces", "preserves preview scaling with an older bridge or no desktop bridge".
- 2026-09-24. Appearance classes use theme tokens and scale values.
- 2026-09-22. Close menus when clicking into the browser tab.
- 2026-09-03. Keep agent browser preview visible. Tests: "keeps the requested layer with the active surface lease", "only hides the duplicate while the same browser is rendered in the panel", "distinguishes an explicit background request from a disabled preference", "records floating-preview intent whenever an agent uses the tab".
