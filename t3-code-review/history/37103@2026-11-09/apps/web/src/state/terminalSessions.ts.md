# apps/web/src/state/terminalSessions.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past bot comments:
- Lines changed later. Medium. The `restart` callback in `useWebTerminalController` always rejects because `terminal.cols` and `terminal.rows` are never defined in the `TerminalAttachInput` object.
