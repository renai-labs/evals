# packages/provider-grok/src/server/adapter.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-10-24. Invoke leading picked skills through native commands.
- 2026-10-20. Retain Grok command completion before prompt settles.
- 2026-10-19. Keep model discovery and selection on the same option. Tests: "opens a model from the catalog by writing the first usable model select", "rejects a later-option model before writing any configuration".
- 2026-10-18. Report model windows for handoff budgets. Tests: "budgets handoffs with the selected Grok model".
- 2026-10-18. Preserve native question multi-select. Tests: "keeps x.ai multi-select questions live and returns all selected answers".
