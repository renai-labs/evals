# packages/source-control-azure-devops/src/server/AzureDevOpsPullRequestCli.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-11-06. Existing pull requests are found for branches containing #. Tests: "percent-encodes the source branch while preserving recognized ref prefixes", "escapes characters in a file path that would cut the query string".
- 2026-10-23. List filters narrow on every host that can. Tests: "reads me as the signed-in account on the host", "keeps me as a literal login when the host has no viewer", "passes any other login through trimmed", "asks Azure for the author".
- 2026-10-10. List pull requests with token sign-in and check out into worktrees. Tests: "prepares a worktree from the head branch when the host has no pull ref", "marks a pull request from a fork as cross-repository", "names a token sign-in by the viewer", "fails when no sign-in can read pull requests".

Past bot comments:
- Lines not changed. High. When `--creator me` succeeds with an empty list, `getViewer` still fails with `AzureDevOpsViewerUnavailableError`, blocking users with no authored PRs in this repository from loading PR lists they can review. Reply: Keeping this as a failure on purpose.
