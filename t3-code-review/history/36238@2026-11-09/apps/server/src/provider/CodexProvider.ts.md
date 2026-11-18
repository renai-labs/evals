# apps/server/src/provider/CodexProvider.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-10-31. The Codex plan badge updates after a ChatGPT downgrade. Tests: "labels the plan the usage read reports over the cached login plan".
- 2026-10-30. Recover CLI version after failed app-server probe. Tests: "reads the version of a Codex CLI too old to run app-server (#20351)", "keeps a prerelease --version unclassified instead of reading it as stable", "keeps the probe failure without a version when --version also fails", "bounds a hanging Codex --version fallback and releases its process scope".
- 2026-10-23. Codex accounts show ChatGPT's current plan names.
- 2026-10-22. Preserve Codex sign-in guidance in usage notices.
- 2026-10-20. Retain Codex authentication when discovery times out. Tests: "keeps the first complete catalog when its refresh never answers", "warns with authentication and custom models when no catalog arrives", "bounds stalled skills and usage discovery by the remaining account probe budget", "retains a completed probe when cleanup exceeds the work budget".
- 2026-10-19. Display inherited service tiers across models. Tests: "displays the inherited global Fast tier on every discovered model".

Past bot comments:
- Lines not changed. Major. Normalize the configured Fast tier before matching model options. Reply: Confirmed with native Codex 0.160.0 in an isolated home: `config/read` returned `fast`, while `model/list` advertised Fast as `priority`.
