# packages/source-control-gitlab/src/server/GitLabPullRequestCli.ts

This note comes from main before 2026-10-27. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-10-23. List filters narrow on every host that can. Tests: "reads me as the signed-in account on the host", "keeps me as a literal login when the host has no viewer", "passes any other login through trimmed", "asks Azure for the author".
- 2026-10-21. Merge request diffs page 30 files at a time so GitLab 15.7 to 17.10 answer.
- 2026-10-19. Pin merge actions to the current source SHA.
- 2026-10-18. Load merge request diffs on older GitLab. Tests: "rejects a byte-truncated legacy response", "does not fall back for a missing commit or later MR page", "propagates failure of the legacy endpoint", "does not fall back on an unreadable successful modern response".

Past bot comments:
- Lines not changed. These new CLI-backed service operations lack named `Effect.fn` spans. Reply: Leaving these as they are.
- Lines changed later. High. Excluding a literal label named `Any` drops every labeled merge request, including ones without that label, because GitLab interprets `not[labels]=Any` as the negation of its reserved “any labeled” filter. Reply: names matching `None`/`Any` (any case) no longer go to `labels` or `not[labels]`; the service narrows them as literal names.
