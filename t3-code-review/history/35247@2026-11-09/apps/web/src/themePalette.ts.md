# apps/web/src/themePalette.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-11-07. Published themes reach the app when it uses this machine's service. Tests: "reads the shared home identity without creating one", "prefers the primary environment over this machine", "uses the connected background service sharing the app", "uses no environment when that service is not among the connections".
- 2026-11-01. Give non-Latin theme names distinct stable ids. Tests: "gives non-Latin theme names distinct stable ids".
- 2026-10-31. Match HTML render backgrounds to the dark chat theme.
- 2026-10-27. Chip palette test follows the single design.
- 2026-10-27. Chips drop their pill and stay readable on every theme. Tests: "sets its label on the sentence baseline at the sentence size without growing the line", "match the chip surfaces index.css paints", "reads at 5:1 on every chip surface of every built-in theme and keeps each hue", "reads at 5:1 on the standard surfaces as index.css paints them".
- 2026-10-21. Imported VS Code themes keep destructive buttons red. Tests: "keeps the derived status color when the file hides its own".
