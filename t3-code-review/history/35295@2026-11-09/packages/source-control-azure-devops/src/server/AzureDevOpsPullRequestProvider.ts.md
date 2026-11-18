# packages/source-control-azure-devops/src/server/AzureDevOpsPullRequestProvider.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-11-05. Reviewer menu searches past the first page and keeps GitLab's requested reviewers. Tests: "narrows the loaded candidates by login or name", "adds candidates only the host", "keeps the loaded entry for somebody both lists name, since a request updates that one", "keeps a host match on a field absent from the loaded row".
- 2026-10-23. List filters narrow on every host that can. Tests: "reads me as the signed-in account on the host", "keeps me as a literal login when the host has no viewer", "passes any other login through trimmed", "asks Azure for the author".
- 2026-10-18. Expose the latest source revision for review guides. Tests: "reports the latest pushed source commit even while the trial merge is stale", "preserves the newest head when file counting fails".
