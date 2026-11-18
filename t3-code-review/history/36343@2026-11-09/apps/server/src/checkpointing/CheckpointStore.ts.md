# apps/server/src/checkpointing/CheckpointStore.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-10-19. Cap checkpoint diffs across all batches. Tests: "shares the turn and full-thread diff budget across real Git batches", "truncates a storage-cut UTF-8 character without replacement text", "preserves an exact-fit filtered patch across batches without a marker".
- 2026-10-09. Pulls and rebases no longer flood a turn's changed files. Tests: "leaves Git imports out of large turn diffs", "limits a diff to repository paths from a subdirectory workspace", "leaves out paths that only a merged upstream changed", "leaves out paths that only a rebase onto upstream brought in".
