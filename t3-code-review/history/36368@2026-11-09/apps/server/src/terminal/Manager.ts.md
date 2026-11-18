# apps/server/src/terminal/Manager.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-11-08. MacOS Bash terminals now start as login shells. Tests: "starts bash as a login shell on macOS only".
- 2026-11-03. Terminal history keeps text with C1 characters.
- 2026-11-03. Terminal history keeps output after an unterminated OSC.
- 2026-11-01. Terminal labels keep the whole name of a command with spaces. Tests: "labels a running command by its whole process name, spaces included".
- 2026-10-31. Release drained terminal output while queue stays busy. Tests: "releases delivered output while the process queue stays busy".
- 2026-10-30. Setup scripts follow terminal shell fallbacks. Tests: "writes immediately when the spawned fallback is PowerShell", "closes an idle cmd fallback before rejecting its completion wrapper".

Past bot comments:
- Lines not changed. Minor. Reprocess the second ESC before scanning the CSI query. Reply: `findEscapeSequenceEndIndex` now stops before a second ESC, so it starts a new sequence and the `CSI ? 2026 $ p` query is stripped from history.
- Lines not changed. Minor. Preserve a viewer’s reported grid on repeated attaches.
