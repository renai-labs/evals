# packages/contracts/src/terminal.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-10-27. Keep shared terminal grids in sync. Tests: "tells every attached stream the shared PTY size when attaches disagree", "gives the PTY back to the remaining viewer when the narrowest one detaches", "keeps a viewer", "follows the shared PTY grid from snapshots and activity without disturbing output".
- 2026-10-19. Reset terminal modes a dead shell leaves in inherited history. Tests: "restores dead-process history without resetting a live terminal".
- 2026-10-18. Reconnecting no longer reopens a closed terminal. Tests: "resumed attaches after close never respawn until the terminal is reopened", "resumed attaches respect closes before this server has seen a terminal", "resumed attaches leave exited and evicted terminals stopped", "resumed attaches recreate terminals this server has never seen".
- 2026-03-10. Align terminal restart input type across IPC, WS, and server.
- 2026-03-05. Fix post-rebase typecheck regressions.
