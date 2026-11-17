# apps/server/src/orchestration-v2/ProjectionStore.ts

This note comes from main before 2026-10-27. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-10-25. Background compactions no longer flip threads to Working.
- 2026-10-25. Ended roots no longer leave provider turns running. Tests: "startup ends the provider turn of a native child root it cancels".
- 2026-10-24. Long agent turns no longer load whole when a thread opens. Tests: "pages long turns without duplicating or skipping messages", "keeps a human turn whole up to the turn row budget and pages a longer one from inside", "preserves oversized actionable state", "rejects thread snapshots saved before human history was bounded, but not shells".
- 2026-10-23. A fork's first /compact compacts its inherited history.
- 2026-10-23. Avoid full shell read on resume. Tests: "lists only active subagent IDs without loading shell data".
- 2026-10-23. Route SQLite reads around writer contention. Tests: "routes projection node lookups to the reader connection", "loads a shell snapshot while the writer connection is occupied", "records the writer connection owner on a waiting query".

Past bot comments:
- Lines not changed. Medium. Failed idle-compaction runs are treated as silent, so `threadShellFromProjection` retains the preceding successful run and hides the failure from lists and notifications. Reply: a failed run is never silent, in both the in-memory predicate and the SQL fragment.
- Lines not changed. Major. Keep failed idle-compaction runs visible without a failed compaction item.
- Lines not changed. Minor. Data Integrity & Integration. Reply: Not changing this.
