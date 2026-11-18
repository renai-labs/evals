# apps/server/src/orchestration-v2/CheckpointService.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-11-06. A late checkpoint keeps the stopped run's baselines.
- 2026-10-19. Checkpoints skip a project folder its parent repo ignores. Tests: "checkpoint capture skips an ignored project while keeping its allowed sibling".
- 2026-10-09. Pulls and rebases no longer flood a turn's changed files. Tests: "leaves Git imports out of large turn diffs", "limits a diff to repository paths from a subdirectory workspace", "leaves out paths that only a merged upstream changed", "leaves out paths that only a rebase onto upstream brought in".

Past bot comments:
- Lines not changed. Minor. Remove raw error text from the new log annotations.
- Lines changed later. High. `makeRootRunScope` derives `scopeId` from only `threadId` and the constant name `"root"`, so every root run in the same thread receives the same checkpoint-scope id.
