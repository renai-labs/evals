# Issue URL resolution lacks support for standalone tracker URLs.

opencode: `apps/server/src/issue/IssueService.ts:620` resolveUrl cannot parse Linear issue URLs, so URLs from list_issues are rejected by the issue tools

Fixed by the t3code authors in [d35ec21cdd0](https://github.com/pingdotgg/t3code/commit/d35ec21cdd0) (main).

Adds `findStandaloneIssueUrl(trackers, value)`, which calls each standalone tracker's `api.parseIssueUrl(url)`, and changes resolveUrl to `const gitHost = sourceControlDefinitions.parseIssueUrl(url); const standalone = gitHost === null ? findStandaloneIssueUrl(registry.standalone, url) : null; const parsed = gitHost === null ? standalone : {...}`, matching projects by `project.tracker === tracker`. Linear URLs from list_issues/create_issue are now parsed by Linear's tracker and resolved to the Linear-bound project instead of being rejected as unrecognised.
