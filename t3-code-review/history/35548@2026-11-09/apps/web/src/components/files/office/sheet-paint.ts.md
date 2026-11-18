# apps/web/src/components/files/office/sheet-paint.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past bot comments:
- Lines not changed. Medium. When a pending worker frame is shifted, the first non-frozen cell’s header and hit-test interval includes space where that cell is not painted, so clicks in the blank strip select it. Reply: Spreadsheet hit testing now excludes the uncovered strip between the frozen boundary and a positively shifted pending frame.
