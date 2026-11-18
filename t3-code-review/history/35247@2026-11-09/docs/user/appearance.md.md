# docs/user/appearance.md

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-11-07. Published themes reach the app when it uses this machine's service. Tests: "reads the shared home identity without creating one", "prefers the primary environment over this machine", "uses the connected background service sharing the app", "uses no environment when that service is not among the connections".

Past bot comments:
- Lines changed later. Low. Users with `prefers-reduced-motion: reduce` enabled see no panel motion even after moving Panel animations above `0 ms`, because `usePanelAnimationSettings` forces `active` to `false` for that media query. Reply: updated the motion section to state that the operating system reduced-motion setting disables these animations.
