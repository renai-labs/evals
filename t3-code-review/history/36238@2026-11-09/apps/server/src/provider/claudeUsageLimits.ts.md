# apps/server/src/provider/claudeUsageLimits.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-10-19. Map monthly account spending limits. Tests: "maps the captured Enterprise budget precisely, preferring spend beside rolling windows", "falls back to enabled extra usage amounts or utilization when spend is unusable", "omits disabled budgets and refuses invalid money without an enabled fallback".
- 2026-10-19. A Claude account with no rate-limit data no longer stays unsupported.

Past bot comments:
- Lines changed later. Minor. Keep `probeFailed` snapshots out of sparse event merging. Reply: Verified against the source: the case is real, but it is the open #15116 (fixes #12170), not something this PR introduces.
