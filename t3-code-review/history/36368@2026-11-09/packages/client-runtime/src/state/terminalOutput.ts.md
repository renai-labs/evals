# packages/client-runtime/src/state/terminalOutput.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-10-19. Reset terminal modes a dead shell leaves in inherited history. Tests: "restores dead-process history without resetting a live terminal".

Past bot comments:
- Lines changed later. High. With `maxBufferBytes <= 0`, `appendOutput` encodes the entire event and creates one `TerminalOutputChunk` per byte before discarding them, so a large ASCII write can exhaust or freeze the client even though retention is disabled. Reply: Fixed in `1f8681114`.
