# apps/server/src/vcs/GitVcsDriver.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-11-06. Reverting files removes what a new .gitignore from the turn was hiding.
- 2026-11-03. Diffs keep submodule changes under diff.submodule=log.
- 2026-11-03. Turn checkpoints keep LF files when core.safecrlf is true. Tests: "checkpoint capture keeps LF files that core.safecrlf would refuse to commit".
- 2026-11-03. Reverting files before the first commit no longer leaves them staged. Tests: "restores a checkpoint before the first commit without staging its files".
- 2026-11-02. Checkpoints no longer rehash every file when one entry is skip-worktree or assume-unchanged.
- 2026-11-03. Diffs keep blank context lines under diff.suppressBlankEmpty. Tests: "keeps the patch format clients parse when the repository changes it", "keeps the patch format clients parse when the repository changes it".

Past bot comments:
- Lines changed later. Minor. Data Integrity & Integration. Reply: Agreed, fixed in 6bd5263aa6.
- Lines changed later. High. Restoring a checkpoint fails when `git clean -fd` encounters a protected nested repository, even if all removable files were cleaned: `cleaned.stdout` contains `Skipping repository ...` and the dry run contains `Would skip repository ...`, so both are treated as leftover files and restore returns an...
- Lines not changed. Major. Data Integrity & Integration. Reply: Addressed in e7ac911 by maria-rcks.
