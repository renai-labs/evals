# packages/source-control-gitlab/src/server/GitLabSourceControlProvider.ts

This note comes from main before 2026-10-27. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-10-20. Stop Check out here from discarding local pull request work. Tests: "local PR checkout refuses a diverged branch and keeps its extra commit", "local PR checkout fast-forwards a branch the host".
- 2026-10-20. Follow the repository default merge request template. Tests: "ignores unavailable or non-regular GitLab default templates", "bounds GitLab template content and marks truncation".
- 2026-10-19. Self-hosted GitLab projects resolve bare pull request numbers.
- 2026-10-15. Stop re-probing hosting CLIs for unrecognized hosts. Tests: "asks once for every checkout of a server no integration claims", "asks again after a check that could not answer", "asks again once Settings change", "tells a host glab has no login for apart from output that cannot say".

Past bot comments:
- Lines changed later. Minor. Accept absolute-path SCP remotes in the fallback.
