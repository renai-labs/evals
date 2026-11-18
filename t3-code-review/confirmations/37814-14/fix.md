# Filter candidate scopes are derived only from git remotes, excluding standalone tracker bindings.

opencode: `packages/client-runtime/src/issueList.ts:153` Linear (standalone tracker) scopes never become filter candidate scopes

Fixed by the t3code authors in [6f3dca40fc4](https://github.com/pingdotgg/t3code/commit/6f3dca40fc4) (same pull request).

Added `// A tracker bound in settings (a Linear team) is no repository's; its rows name its scope.` followed by `for (const entry of page.entries) { const tracker = page.answer.trackers.find((t) => t.tracker === entry.tracker && ...); if (!tracker?.configured) continue; if (!tracker.capabilities?.labels && !tracker.capabilities?.assignees) continue; ... scopes.push({ environmentId, input: { projectId: entry.projectId, tracker: entry.tracker, host: entry.host, scope: entry.scope } }); }`. Scopes now also come from listed Linear rows, not only from repositoryIdentity, so a bound Linear team gets a filter scope and its labels and members reach the pickers. b78914e4f3d later fixed the case where a search lists no Linear rows by using page.answer.scopes.
