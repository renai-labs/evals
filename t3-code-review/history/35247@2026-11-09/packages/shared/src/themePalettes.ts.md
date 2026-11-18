# packages/shared/src/themePalettes.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-10-08. Distinguish thread search matches from code tints. Tests: "keeps built-in and standard search pairs readable and distinct from inline code".
- 2026-09-18. Align built-in theme colors with desktop. Tests: "keeps the default runtime bridge and generated CSS on the same palette", "uses the shared default light terminal colors", "uses the shared default dark terminal colors", "matches the standard base palette to the generated stylesheet".
