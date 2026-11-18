# packages/client-runtime/src/state/terminalSession.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-11-03. Terminals fit their pane again after a reconnect.
- 2026-10-27. Keep shared terminal grids in sync. Tests: "tells every attached stream the shared PTY size when attaches disagree", "gives the PTY back to the remaining viewer when the narrowest one detaches", "keeps a viewer", "follows the shared PTY grid from snapshots and activity without disturbing output".
- 2026-10-19. Reset terminal modes a dead shell leaves in inherited history. Tests: "restores dead-process history without resetting a live terminal".
