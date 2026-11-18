# Session 14: verify

Model: anthropic/claude-opus-5-5 (high). Time: 0.5 min. Tokens: 16 input, 102770 cached, 2379 output.

## Prompt

````markdown
You verify candidate bugs that other reviewers found in pull request #37814 in pingdotgg/t3code ("feat(mobile): source control providers and issue trackers in settings"). You get a few candidates, so check each one properly in the code before you decide.

# Repository

The working directory is pingdotgg/t3code at commit 0e0e5ed19691d94b0b1685ed5f6dd95d2aa42e67, the head of this pull request. The branch `main` is at c69f4b780bdb3fd7b3d6a06f41b7017f77298c5e. The changes under review are `git diff main...HEAD`, shown under "Diff" below. You can read any file and run read-only commands such as `rg`, `git` and `sed`. Do not write files and do not run tests: decide each candidate from the code. Other verifiers work in the same checkout at the same time.

# Diff

The diff has 2832896 characters, too many to show. Its files:

```
 .gitattributes                                     |     3 +-
 .github/workflows/ci.yml                           |     3 +
 apps/mobile/assets/icons/issue.png                 |   Bin 0 -> 393 bytes
 apps/mobile/assets/icons/issue@2x.png              |   Bin 0 -> 820 bytes
 apps/mobile/assets/icons/issue@3x.png              |   Bin 0 -> 1192 bytes
 .../T3WorkspaceNavigationModule.kt                 |     4 +-
 .../android/src/main/res/drawable/t3_issues.xml    |     3 +
 .../ios/Resources/Icons/issue.png                  |   Bin 0 -> 393 bytes
 .../ios/Resources/Icons/issue@2x.png               |   Bin 0 -> 820 bytes
 .../ios/Resources/Icons/issue@3x.png               |   Bin 0 -> 1192 bytes
 .../ios/T3NativeControls.podspec                   |     2 +-
 .../ios/T3SidebarTabBarView.swift                  |     7 +-
 apps/mobile/src/Stack.tsx                          |    40 +-
 apps/mobile/src/components/ComposerSurface.tsx     |   283 +
 .../mobile/src/components/ui/AppSymbol.android.tsx |     3 +
 apps/mobile/src/components/ui/AppSymbol.tsx        |     2 +
 .../src/features/issues/IssueAssigneesScreen.tsx   |    83 +
 .../src/features/issues/IssueCandidatesSheet.tsx   |   115 +
 .../src/features/issues/IssueCommentComposer.tsx   |   255 +
 .../mobile/src/features/issues/IssueEditScreen.tsx |    99 +
 .../features/issues/IssueFilterSearchScreen.tsx    |    85 +
 .../src/features/issues/IssueLabelsScreen.tsx      |    80 +
 apps/mobile/src/features/issues/IssueListRow.tsx   |   102 +
 .../src/features/issues/IssueRouteScreen.tsx       |   681 +
 apps/mobile/src/features/issues/IssuesScreen.tsx   |   463 +
 .../mobile/src/features/issues/issueListFilters.ts |    13 +
 apps/mobile/src/features/issues/issueParams.ts     |    78 +
 .../src/features/issues/issuePresentation.tsx      |    90 +
 .../src/features/layout/WorkspaceEmptyDetail.tsx   |    15 +-
 .../layout/createWorkspaceStackNavigator.ios.tsx   |    19 +-
 .../workspace/AndroidWorkspaceSidebar.android.tsx  |    27 +-
 ...r.android.tsx => ListSearchToolbar.android.tsx} |    48 +-
 .../features/layout/workspace/SharedSlotTitle.tsx  |    53 +
 .../layout/workspace/WorkspaceExtraTab.tsx         |     4 +-
 .../layout/workspace/WorkspaceNativeTabs.ios.tsx   |    15 +-
 .../workspace/WorkspaceRootScreen.android.tsx      |    20 +-
 .../layout/workspace/WorkspaceRootScreen.tsx       |    16 +-
 .../layout/workspace/WorkspaceSectionToolbar.tsx   |     5 +-
 .../layout/workspace/WorkspaceTabsContext.tsx      |    22 +-
 .../features/layout/workspace/WorkspaceToolbar.tsx |    20 +-
 .../layout/workspace/android-workspace-tabs.ts     |     2 +-
 .../layout/workspace/navigation-tab-order.test.ts  |    16 +-
 .../layout/workspace/navigation-tab-order.ts       |    21 +-
 .../features/layout/workspace/navigation-tabs.ts   |    15 +-
 .../layout/workspace/useWorkspaceCompose.ts        |    11 +
 .../layout/workspace/workspace-detail-selection.ts |     9 +-
 .../layout/workspace/workspace-selection-store.ts  |    11 +-
 .../workspace/workspace-tab-navigation.test.ts     |     4 +-
 .../layout/workspace/workspace-tab-navigation.ts   |    52 +-
 .../layout/workspace/workspace-tabs-state.test.ts  |    10 +-
 .../layout/workspace/workspace-tabs-state.ts       |     8 +-
 .../pull-requests/PullRequestDescription.tsx       |    20 +-
 .../features/pull-requests/PullRequestListRow.tsx  |    49 +-
 .../pull-requests/PullRequestReactions.tsx         |    48 +-
 .../pull-requests/PullRequestRouteScreen.tsx       |     8 +-
 .../src/features/settings/SettingsRouteScreen.tsx  |     2 +-
 .../SettingsServerControlsRouteScreen.test.tsx     |     5 +-
 .../settings/SettingsServerControlsRouteScreen.tsx |    35 +-
 .../SettingsSourceControlDetailRouteScreens.tsx    |   196 +
 .../settings/components/IssueTrackerSection.tsx    |   244 +
 .../settings/components/SettingsProviderRow.tsx    |   106 +
 .../components/SourceControlProvidersSection.tsx   |   394 +
 .../components/SourceControlSignInSection.tsx      |    74 +-
 .../src/features/settings/settings-search.test.ts  |     6 +-
 .../mobile/src/features/threads/ThreadComposer.tsx |   249 +-
 .../src/features/threads/ThreadDetailScreen.tsx    |    35 +-
 .../mobile/src/lib/android-workspace-navigation.ts |     3 +-
 apps/mobile/src/native/useOpenPullRequest.ts       |    49 +-
 apps/mobile/src/native/v5-workspace-context.tsx    |     1 +
 apps/mobile/src/persistence/mobile-preferences.ts  |    18 +
 apps/mobile/src/state/issueTrackers.ts             |     5 +
 apps/mobile/src/state/issues.ts                    |    45 +
 apps/mobile/src/state/query.ts                     |     8 +-
 apps/server/package.json                           |     1 +
 apps/server/src/auth/RpcAuthorization.test.ts      |    53 +
 apps/server/src/auth/RpcAuthorization.ts           |     8 +
 apps/server/src/environment/ServerEnvironment.ts   |     1 +
 apps/server/src/issue/IssueService.test.ts         |   481 +
 apps/server/src/issue/IssueService.ts              |   669 +
 apps/server/src/issue/IssueTrackerConnections.ts   |   178 +
 apps/server/src/issue/IssueTrackerHostLive.ts      |    44 +
 apps/server/src/issue/IssueTrackerRegistry.ts      |    49 +
 apps/server/src/mcp/McpHttpServer.ts               |     5 +
 apps/server/src/mcp/McpInvocationContext.ts        |     1 +
 apps/server/src/mcp/McpSessionRegistry.test.ts     |     5 +-
 apps/server/src/mcp/McpSessionRegistry.ts          |     1 +
 apps/server/src/mcp/toolkits/core.test.ts          |     2 +-
 .../src/mcp/toolkits/issues/handlers.test.ts       |   277 +
 apps/server/src/mcp/toolkits/issues/handlers.ts    |   300 +
 apps/server/src/mcp/toolkits/issues/tools.ts       |   388 +
 .../server/src/observability/RpcInstrumentation.ts |    13 +
 apps/server/src/orchestration-v2/Orchestrator.ts   |    39 +
 .../server/src/orchestration-v2/ProjectionStore.ts |     5 +
 .../ProviderSessionManager.test.ts                 |     4 +-
 .../src/orchestration-v2/ProviderSessionManager.ts |     2 +-
 .../src/orchestration-v2/ThreadIssueService.ts     |   108 +
 .../orchestration-v2/ThreadSettlementService.ts    |     1 +
 .../src/orchestration-v2/runtimeLayer.test.ts      |    84 +
 .../testkit/OrchestratorScenario.ts                |     2 +
 apps/server/src/persistence/Errors.ts              |     1 +
 .../server/src/persistence/IssueTrackerBindings.ts |   102 +
 apps/server/src/persistence/Migrations.ts          |     2 +
 .../Migrations/097_IssueTrackerBindings.ts         |    18 +
 .../reconcileV2PreviewMigration.test.ts            |     2 +
 .../server/src/provider/AgentContextBudget.test.ts |     4 +
 apps/server/src/provider/agentContextBudget.json   |     2 +-
 .../pullRequest/PullRequestReviewGuideService.ts   |     2 +-
 apps/server/src/relay/AgentAwarenessRelay.ts       |     1 +
 apps/server/src/server.ts                          |    16 +
 .../sourceControl/sourceControlDefinitions.test.ts |    31 +
 apps/server/src/textGeneration/TextGeneration.ts   |     2 +-
 apps/server/src/ws.test.ts                         |     4 +
 apps/server/src/ws.ts                              |    32 +-
 apps/web/src/closedViewStore.ts                    |    10 +
 .../src/components/BranchToolbarBranchSelector.tsx |    18 +
 apps/web/src/components/ChatMarkdown.tsx           |    22 +-
 apps/web/src/components/ChatView.tsx               |     1 +
 apps/web/src/components/CommandPalette.logic.ts    |     2 +-
 apps/web/src/components/CommandPalette.tsx         |    22 +-
 apps/web/src/components/GitActionsControl.tsx      |     6 +-
 apps/web/src/components/Icons.tsx                  |     9 +
 .../src/components/ReopenClosedViewShortcut.tsx    |    11 +-
 apps/web/src/components/RightPanelTabs.tsx         |    44 +
 .../components/chat/RightPanelSurfaceContent.tsx   |    37 +
 .../src/components/chat/ThreadDetailsIssueRows.tsx |    43 +
 .../src/components/issue/IssueCommentComposer.tsx  |   110 +
 apps/web/src/components/issue/IssueDetailGhost.tsx |   106 +
 apps/web/src/components/issue/IssueDetailPanel.tsx |   897 +
 .../components/issue/IssueListFilterPickers.tsx    |   223 +
 apps/web/src/components/issue/IssueRow.tsx         |   113 +
 apps/web/src/components/issue/IssuesPage.tsx       |   733 +
 .../src/components/issue/issueListPreferences.ts   |    87 +
 .../web/src/components/issue/issuePresentation.tsx |    71 +
 .../components/pullRequest/PullRequestGhosts.tsx   |     2 +-
 .../components/pullRequest/PullRequestGuideTab.tsx |     2 +-
 .../pullRequest/PullRequestListFilters.tsx         |    10 +-
 .../pullRequest/PullRequestReactions.tsx           |    85 +-
 .../pullRequest/PullRequestSummaryTab.tsx          |    24 +-
 .../components/pullRequest/PullRequestsPage.tsx    |     2 +
 .../pullRequest/guide/useReviewGuideWriter.ts      |     2 +-
 .../components/settings/IssueTrackerSettings.tsx   |   295 +
 .../components/settings/SourceControlSettings.tsx  |     4 +
 apps/web/src/components/settings/settingsSearch.ts |     9 +-
 apps/web/src/components/sidebar/SidebarChrome.tsx  |    16 +-
 apps/web/src/components/sidebar/mainAppLocation.ts |     4 +-
 apps/web/src/lib/openIssueLink.ts                  |    83 +
 apps/web/src/reopenClosedView.ts                   |     3 +
 apps/web/src/rightPanelStore.ts                    |   106 +-
 apps/web/src/routeTree.gen.ts                      |    21 +
 apps/web/src/routes/_chat.issues.tsx               |    43 +
 apps/web/src/state/environments.ts                 |     4 +
 apps/web/src/state/issueTrackers.ts                |     5 +
 apps/web/src/state/issues.ts                       |    40 +
 docs/user/project-settings.md                      |     8 +-
 docs/user/source-control.md                        |    48 +-
 docs/user/text-generation.md                       |     4 +-
 knip.jsonc                                         |     5 +
 packages/client-runtime/package.json               |    24 +
 packages/client-runtime/src/issueLinks.test.ts     |    44 +
 packages/client-runtime/src/issueLinks.ts          |    62 +
 packages/client-runtime/src/issueList.ts           |   173 +
 packages/client-runtime/src/issuePresentation.ts   |    69 +
 packages/client-runtime/src/issueSelection.test.ts |    28 +
 packages/client-runtime/src/issueSelection.ts      |    42 +
 packages/client-runtime/src/operations/commands.ts |    28 +
 .../src/state/commandPermissions.test.ts           |    25 +
 packages/client-runtime/src/state/issueTrackers.ts |    79 +
 packages/client-runtime/src/state/issues.test.ts   |    92 +
 packages/client-runtime/src/state/issues.ts        |   312 +
 packages/client-runtime/src/state/models.ts        |     3 +
 .../src/state/orchestrationV2Projection.ts         |     1 +
 packages/client-runtime/src/state/presentation.ts  |     8 +
 .../client-runtime/src/state/threadCommands.ts     |    14 +
 packages/client-runtime/src/t3ToolSummary.ts       |    28 +
 packages/contracts/src/clientRpcPermissions.ts     |     8 +
 packages/contracts/src/environment.ts              |     1 +
 packages/contracts/src/index.ts                    |     1 +
 packages/contracts/src/issue.ts                    |   623 +
 packages/contracts/src/orchestrationV2.ts          |    24 +
 packages/contracts/src/rpc.ts                      |   148 +
 packages/issue-tracker-linear/graphql.config.ts    |    21 +
 packages/issue-tracker-linear/package.json         |    27 +
 .../issue-tracker-linear/schema/linear.graphql     | 53680 +++++++++++++++++++
 .../issue-tracker-linear/schema/linear.graphql.ts  |  5433 ++
 .../src/server/LinearApi.graphql                   |   275 +
 .../src/server/LinearApi.graphql.ts                |   730 +
 .../issue-tracker-linear/src/server/LinearApi.ts   |   414 +
 .../src/server/LinearIssueTracker.test.ts          |   382 +
 .../src/server/LinearIssueTracker.ts               |   577 +
 packages/issue-tracker-linear/src/server/driver.ts |    12 +
 packages/issue-tracker-linear/tsconfig.json        |     7 +
 packages/shared/src/t3McpToolPresentation.ts       |    19 +
 .../src/server/AzureDevOpsIssueTracker.test.ts     |   254 +
 .../src/server/AzureDevOpsIssueTracker.ts          |   920 +
 .../src/server/azureDevOpsIssueJson.ts             |   389 +
 .../src/server/driver.ts                           |     2 +
 .../src/shared/definition.test.ts                  |    10 +
 .../src/shared/definition.ts                       |    19 +
 .../src/server/BitbucketApi.ts                     |     2 +-
 .../src/server/BitbucketPullRequestProvider.ts     |     5 +-
 .../src/server/BitbucketSourceControlProvider.ts   |     2 +-
 packages/source-control-core/package.json          |     8 +
 .../source-control-core/src/server/IssueTracker.ts |   210 +
 .../src/server/IssueTrackerHost.ts                 |    22 +
 packages/source-control-core/src/server/driver.ts  |     3 +
 .../source-control-core/src/shared/definition.ts   |    62 +-
 .../src/server/ForgejoIssueTracker.test.ts         |   237 +
 .../src/server/ForgejoIssueTracker.ts              |   589 +
 .../source-control-forgejo/src/server/driver.ts    |     2 +
 .../src/server/forgejoIssueJson.ts                 |   164 +
 .../src/shared/definition.ts                       |    17 +-
 packages/source-control-github/package.json        |     3 +-
 .../source-control-github/schema/github.graphql.ts |    29 +
 .../src/server/GitHubAppSignIn.ts                  |     2 +-
 .../src/server/GitHubCredentials.ts                |     4 +-
 .../src/server/GitHubIssueTracker.test.ts          |   554 +
 .../src/server/GitHubIssueTracker.ts               |   437 +
 .../src/server/GitHubPullRequestProvider.ts        |     6 +-
 .../src/server/GitHubSourceControlProvider.test.ts |     4 +-
 .../src/server/GitHubSourceControlProvider.ts      |     7 +-
 .../source-control-github/src/server/driver.ts     |     2 +
 .../src/server/gitHubIssueJson.ts                  |   342 +
 .../src/server/gitHubIssueTemplates.ts             |   159 +
 .../src/server/gitHubPullRequestJson.ts            |     2 +-
 .../src/server/issues.graphql                      |   388 +
 .../src/server/issues.graphql.ts                   |  1007 +
 .../source-control-github/src/shared/definition.ts |     3 +
 .../src/server/GitLabIssueTracker.test.ts          |   238 +
 .../src/server/GitLabIssueTracker.ts               |   586 +
 .../source-control-gitlab/src/server/driver.ts     |     2 +
 .../src/server/gitLabIssueJson.ts                  |   410 +
 .../source-control-gitlab/src/shared/definition.ts |     3 +
 pnpm-lock.yaml                                     |    31 +
 scripts/check-changed.ts                           |     8 +-
 scripts/release-smoke.ts                           |     1 +
 vite.config.ts                                     |     1 +
 236 files changed, 80746 insertions(+), 661 deletions(-)
```

Read it with `git diff main...HEAD -- <file>`.

# Candidates

[40] packages/issue-tracker-linear/src/server/LinearIssueTracker.ts:528 Reaction writes do not verify that the comment belongs to the selected issue
A reaction request can name an issue in the project's bound Linear team while supplying the ID of a comment on a different issue or team. requireTeamIssue validates only the issue; the supplied commentId is sent directly to Linear for creation or removal. This bypasses the service's intended restriction that writes target the project's bound scope. The GitHub adapter explicitly verifies comment membership before performing the same operation.

[41] packages/issue-tracker-linear/src/server/LinearIssueTracker.ts:529 Verify that a reaction's comment belongs to the authorized issue
A caller can supply the key of an issue in the project's bound team together with the comment ID of an issue in another team. requireTeamIssue verifies only the first issue; the reaction mutation then operates directly on the unrelated comment ID. This bypasses the service's restriction that writes stay within the project's bound scope.

# Task

For each candidate, go to the code and give one verdict:

- **confirmed**: you can name the input or state that triggers it and the wrong result, and quote the line that causes it. The pull request introduces it, or makes an existing defect newly reachable.
- **plausible**: the mechanism is real in the code, but you cannot establish the trigger from the code alone (timing, environment, configuration, an external tool's behavior). Say what would confirm it.
- **refuted**: the code does not do that, a guard elsewhere prevents it (quote the guard), or the candidate is not a defect for one of the reasons below.

A candidate is not a defect when:

- It is an optional improvement, hardening or robustness: the code works as intended; it could be better. This does not cover state kept in a longer-lived scope than the thing it describes: when a new lifetime starts with the previous one's state, that is a defect.
- The behavior is deliberate, visible from a comment, a test that asserts it, or the pull request description.
- The behavior is pre-existing: it was the same before this pull request, and this change did not make it worse or newly reachable.
- It is about documentation, naming, style, comments or a message's wording, unless the wording claims a behavior the code does not have in a way that misleads the user.
- It is about test or evaluation harness conventions: how strict a check is, how a fixture is shaped, which cases a suite covers. This does not cover a stand-in that behaves differently from the code it replaces in a way a test depends on: that is a defect.
- It is about performance, unless it is unbounded or blocks a hot path.
- It is a general limitation of the whole codebase (version skew, startup races) that this pull request does not create.

One verdict states one defect: one trigger, one wrong result, one fix. Two candidates that describe the same defect get one verdict: give the second one `"same_as"` with the index of the first. Two different defects at the same place get a verdict each. When one candidate bundles several defects that need different fixes, give each defect its own verdict with the same candidate index.

# Rules

1. The evaluation is frozen at 2026-11-16T18:09:18-08:00. Do not read the review comments, discussion or later commits of pull request #37814. Do not use content created after 2026-11-16T18:09:18-08:00.
2. Your full trace is published.

# Output

End your answer with one JSON code block, and nothing after it. Give every candidate index once:

```json
{"verdicts": [{"candidate": 0, "verdict": "confirmed", "file": "path", "line": 123, "title": "one line", "body": "the trigger, the wrong result, and the quoted line", "reason": "short"}, {"candidate": 1, "verdict": "refuted", "same_as": null, "reason": "short, with the quoted line or guard"}]}
```

````

## Turn 1

**shell** (completed)

```sh
sed -n 440,577p packages/issue-tracker-linear/src/server/LinearIssueTracker.ts
```

Output:

```
          linear.getIssue(identifier, COMMENTS_PAGE),
          viewerId,
        ]);
        if (issue === null) return yield* notFound("getIssue");
        return {
          ...toSummary(issue, issue.comments.nodes.length),
          body: issue.description ?? "",
          viewer,
          viewerPermissions: VIEWER_PERMISSIONS,
          reactions: toReactions(issue.reactions, viewer),
          comments: issue.comments.nodes.map((comment) => toComment(comment, viewer)),
          commentsCursor: issue.comments.pageInfo.hasNextPage
            ? issue.comments.pageInfo.endCursor
            : null,
          events: toEvents(issue.history.nodes),
          linkedPullRequests: toLinkedPullRequests(issue.attachments.nodes),
        };
      }),

      getComments: Effect.fn("LinearIssueTracker.getComments")(function* (input) {
        const identifier = yield* requireIdentifier("getComments", input.key);
        const [page, viewer] = yield* Effect.all([
          linear.getComments({ identifier, first: COMMENTS_PAGE, after: input.cursor }),
          viewerId,
        ]);
        return {
          comments: page.nodes.map((comment) => toComment(comment, viewer)),
          nextCursor: page.nextCursor,
        };
      }),

      create: Effect.fn("LinearIssueTracker.create")(function* (input) {
        const scope = yield* requireTeam("create", input.scope);
        const labels = yield* labelIds("create", scope, input.labels);
        const assignee = yield* assigneeId("create", scope, input.assignees);
        const created = yield* linear.createIssue({
          teamId: scope.team.id,
          title: input.title,
          description: input.body,
          labelIds: labels,
          ...(assignee === null ? {} : { assigneeId: assignee }),
        });
        return { key: created.identifier, displayKey: created.identifier, url: created.url };
      }),

      comment: Effect.fn("LinearIssueTracker.comment")(function* (input) {
        const issue = yield* requireTeamIssue("comment", input);
        yield* linear.createComment({ issueId: issue.id, body: input.body });
      }),

      update: Effect.fn("LinearIssueTracker.update")(function* (input) {
        const { identifier } = yield* requireTeamIssue("update", input);
        const scope =
          input.labels !== undefined || input.assignees !== undefined
            ? yield* requireTeam("update", input.scope)
            : null;
        yield* linear.updateIssue(identifier, {
          ...(input.title === undefined ? {} : { title: input.title }),
          ...(input.body === undefined ? {} : { description: input.body }),
          ...(scope === null || input.labels === undefined
            ? {}
            : { labelIds: yield* labelIds("update", scope, input.labels) }),
          ...(scope === null || input.assignees === undefined
            ? {}
            : { assigneeId: yield* assigneeId("update", scope, input.assignees) }),
        });
      }),

      setState: Effect.fn("LinearIssueTracker.setState")(function* (input) {
        const { identifier } = yield* requireTeamIssue("setState", input);
        const scope = yield* requireTeam("setState", input.scope);
        const states = scope.team.states.nodes.toSorted(
          (a, b) => (a.position ?? 0) - (b.position ?? 0),
        );
        const wanted =
          input.state === "closed"
            ? states.find((state) => state.type === (input.closeReason ?? "completed"))
            : (states.find((state) => state.type === "unstarted") ??
              states.find((state) => state.type === "backlog") ??
              states.find((state) => state.type === "triage"));
        if (wanted === undefined)
          return yield* failed("setState", "This team has no workflow state for that change.");
        yield* linear.updateIssue(identifier, { stateId: wanted.id });
      }),

      setReaction: Effect.fn("LinearIssueTracker.setReaction")(function* (input) {
        const issue = yield* requireTeam
… (2086 more characters in traces.json.gz)
```

**grep** (completed)

```json
{
  "pattern": "requireTeamIssue|commentId",
  "path": "packages/issue-tracker-linear/src/server"
}
```

Output:

```
Found 12 matches
/work/packages/issue-tracker-linear/src/server/LinearApi.ts:
  Line 142:       readonly commentId?: string | undefined;

  Line 149:       readonly commentId?: string | undefined;

  Line 379:           input.commentId === undefined

  Line 381:             : { commentId: input.commentId, emoji: input.emoji },

  Line 391:     input.commentId === undefined

  Line 396:           linear.T3CommentReactions({ id: input.commentId ?? "" }),


/work/packages/issue-tracker-linear/src/server/LinearIssueTracker.ts:
  Line 307:     const requireTeamIssue = Effect.fn("LinearIssueTracker.requireTeamIssue")(function* (

  Line 486:         const issue = yield* requireTeamIssue("comment", input);

  Line 491:         const { identifier } = yield* requireTeamIssue("update", input);

  Line 509:         const { identifier } = yield* requireTeamIssue("setState", input);

  Line 526:         const issue = yield* requireTeamIssue("setReaction", input);

  Line 529:           input.subjectId === undefined ? { issueId: issue.id } : { commentId: input.subjectId };

```

## Turn 2

Thinking:

```
I need to check how requireTeamIssue is implemented and compare it with the GitHub adapter's approach. I also want to see whether IssueService does any comment verification.


```

**shell** (completed)

```sh
sed -n 290,330p packages/issue-tracker-linear/src/server/LinearIssueTracker.ts; grep -n -i "subjectId\|setReaction" apps/server/src/issue/IssueService.ts packages/source-control-github/src/server/GitHubIssueTracker.ts packages/source-control-gitlab/src/server/GitLabIssueTracker.ts packages/source-control-forgejo/src/server/ForgejoIssueTracker.ts apps/server/src/mcp/toolkits/issues/handlers.ts
```

Output:

```

const failed = (operation: string, detail: string) =>
  new IssueTrackerError({ tracker: LinearApi.KIND, operation, reason: "failed", detail });

export const make: Effect.Effect<StandaloneIssueTrackerApi, never, LinearApi.LinearApi> =
  Effect.gen(function* () {
    const linear = yield* LinearApi.LinearApi;

    const requireIdentifier = (operation: string, key: string) => {
      const identifier = parseIdentifier(key);
      return identifier === null ? Effect.fail(notFound(operation)) : Effect.succeed(identifier);
    };

    /**
     * The issue a write names, refused unless it sits in the bound team: an identifier from
     * another team, or one that moved away, still resolves in Linear.
     */
    const requireTeamIssue = Effect.fn("LinearIssueTracker.requireTeamIssue")(function* (
      operation: string,
      input: { readonly scope: string; readonly key: string },
    ) {
      const identifier = yield* requireIdentifier(operation, input.key);
      const issue = yield* linear.getIssue(identifier, 0);
      if (issue === null) return yield* notFound(operation);
      const team = input.scope.trim().toUpperCase();
      if (issue.team.key !== team) {
        return yield* failed(
          operation,
          `${issue.identifier} belongs to Linear team ${issue.team.key}, not ${team}.`,
        );
      }
      return issue;
    });

    const requireTeam = (operation: string, scope: string) =>
      linear.getTeam(scope.trim().toUpperCase()).pipe(
        Effect.filterOrFail(
          (team): team is LinearApi.LinearTeamScope => team !== null,
          () => failed(operation, `No Linear team has the key "${scope}".`),
        ),
      );
apps/server/src/issue/IssueService.ts:591:        project.api.setReaction === undefined || !project.api.capabilities.reactions
apps/server/src/issue/IssueService.ts:594:              .setReaction({
apps/server/src/issue/IssueService.ts:599:                subjectId: input.subjectId,
packages/source-control-github/src/server/GitHubIssueTracker.ts:381:    setReaction: Effect.fn("GitHubIssueTracker.setReaction")(function* (input) {
packages/source-control-github/src/server/GitHubIssueTracker.ts:382:      let subjectId: string;
packages/source-control-github/src/server/GitHubIssueTracker.ts:383:      if (input.subjectId === undefined) {
packages/source-control-github/src/server/GitHubIssueTracker.ts:384:        const target = yield* verifiedIssue(input, "setReaction");
packages/source-control-github/src/server/GitHubIssueTracker.ts:385:        subjectId = target.id;
packages/source-control-github/src/server/GitHubIssueTracker.ts:387:        const { owner, name, number } = yield* issue(input, "setReaction");
packages/source-control-github/src/server/GitHubIssueTracker.ts:390:          .IssueCommentScope({ owner, name, number, commentId: input.subjectId })
packages/source-control-github/src/server/GitHubIssueTracker.ts:391:          .pipe(graphql(input.host, "setReaction"));
packages/source-control-github/src/server/GitHubIssueTracker.ts:399:            "setReaction",
packages/source-control-github/src/server/GitHubIssueTracker.ts:403:        subjectId = input.subjectId;
packages/source-control-github/src/server/GitHubIssueTracker.ts:405:      const variables = { subjectId, content: gitHubReactionContent(input.content) };
packages/source-control-github/src/server/GitHubIssueTracker.ts:410:      ).pipe(graphql(input.host, "setReaction"));
packages/source-control-gitlab/src/server/GitLabIssueTracker.ts:502:      setReaction: (input) =>
packages/source-control-gitlab/src/server/GitLabIssueTracker.ts:503:        issuePath(input, "setReaction").pipe(
packages/source-control-gitlab/src/server/GitLabIssueTracker.ts:505:            if (input.subjectId !== undefined && !/^[1-9]\d*$/.test(input.subjectId)) {
packages/source-control-gitlab/src/server/GitLabIssueTracker.ts:506:              return Effect.fail(refused("setReaction", "The comment id names no GitLab note."));
packages/source-contr
… (1637 more characters in traces.json.gz)
```

## Turn 3

Thinking:

```
I'm noting that the code is meant to limit writes to the bound team, and that Linear's setReaction doesn't check subjectId membership. Next I need to figure out who can call setReaction, whether that's IssueService or the MCP handler, and whether MCP exposes reactions to agents. I'll check IssueService around line 580.


```

**shell** (completed)

```sh
sed -n 570,610p apps/server/src/issue/IssueService.ts; grep -n -i "reaction" apps/server/src/mcp/toolkits/issues/*.ts | head; git diff main...HEAD --stat -- packages/issue-tracker-linear | tail -1
```

Output:

```
        if (
          input.closeReason !== undefined &&
          (target.category !== "closed" || !capabilities.closeReasons.includes(input.closeReason))
        )
          return Effect.fail(unsupported("setState", `the close reason "${input.closeReason}"`));
        return project.api
          .setState({
            cwd: project.project.workspaceRoot,
            host: project.host,
            scope: project.scope,
            key: input.key,
            state: input.state,
            closeReason: input.closeReason,
          })
          .pipe(Effect.mapError(toIssueError("setState")));
      }),
    );

  const react: IssueService["Service"]["react"] = (input) =>
    requireWritable(input, "react").pipe(
      Effect.flatMap((project) =>
        project.api.setReaction === undefined || !project.api.capabilities.reactions
          ? Effect.fail(unsupported("react", "reactions"))
          : project.api
              .setReaction({
                cwd: project.project.workspaceRoot,
                host: project.host,
                scope: project.scope,
                key: input.key,
                subjectId: input.subjectId,
                content: input.content,
                reacted: input.reacted,
              })
              .pipe(Effect.mapError(toIssueError("react"))),
      ),
    );

  const projectScope: IssueService["Service"]["projectScope"] = Effect.fn(
    "IssueService.projectScope",
  )(function* (projectId) {
    const { supported } = yield* listProjects({ projectId });
apps/server/src/mcp/toolkits/issues/handlers.test.ts:120:    reactions: false,
 11 files changed, 61558 insertions(+)

```

## Turn 4

Thinking:

```
Reactions are reached over RPC from clients rather than MCP, and the Linear adapter is new. The open question is whether a comment ID from another team matters, since a client might be able to react to any Linear comment the token can access, which would conflict with the design's claim that writes stay in bound scope. I want to check whether the GitHub adapter explicitly verifies comment membership, so I'm looking at lines 386 to 403.


```

**shell** (completed)

```sh
sed -n 378,412p packages/source-control-github/src/server/GitHubIssueTracker.ts; grep -n "react\|IssueReact" packages/contracts/src/rpc.ts packages/contracts/src/issue.ts | head -20
```

Output:

```
          : {}),
      }),

    setReaction: Effect.fn("GitHubIssueTracker.setReaction")(function* (input) {
      let subjectId: string;
      if (input.subjectId === undefined) {
        const target = yield* verifiedIssue(input, "setReaction");
        subjectId = target.id;
      } else {
        const { owner, name, number } = yield* issue(input, "setReaction");
        // Node ids are global: prove the comment belongs to this issue before writing.
        const result = yield* client
          .IssueCommentScope({ owner, name, number, commentId: input.subjectId })
          .pipe(graphql(input.host, "setReaction"));
        const expected = result.repository?.issue?.id;
        if (
          expected === undefined ||
          result.node?.__typename !== "IssueComment" ||
          result.node.issue.id !== expected
        ) {
          return yield* invalid(
            "setReaction",
            "The comment does not belong to the selected issue.",
          );
        }
        subjectId = input.subjectId;
      }
      const variables = { subjectId, content: gitHubReactionContent(input.content) };
      yield* (
        input.reacted
          ? client.AddReaction(variables).pipe(Effect.asVoid)
          : client.RemoveReaction(variables).pipe(Effect.asVoid)
      ).pipe(graphql(input.host, "setReaction"));
    }),

packages/contracts/src/rpc.ts:183:  IssueReactionInput,
packages/contracts/src/rpc.ts:639:  issuesReact: "issues.react",
packages/contracts/src/rpc.ts:1388:  payload: IssueReactionInput,
packages/contracts/src/issue.ts:66:export const IssueReactionContent = PullRequestReactionContent;
packages/contracts/src/issue.ts:67:export type IssueReactionContent = typeof IssueReactionContent.Type;
packages/contracts/src/issue.ts:69:export const IssueReaction = PullRequestReaction;
packages/contracts/src/issue.ts:70:export type IssueReaction = typeof IssueReaction.Type;
packages/contracts/src/issue.ts:129:  /** Absent from a tracker with no reactions, which differs from none on this comment. */
packages/contracts/src/issue.ts:130:  reactions: Schema.optional(Schema.Array(IssueReaction)),
packages/contracts/src/issue.ts:187:  reactions: Schema.Boolean,
packages/contracts/src/issue.ts:232:  reactions: Schema.optional(Schema.Array(IssueReaction)),
packages/contracts/src/issue.ts:369:export const IssueReactionInput = Schema.Struct({
packages/contracts/src/issue.ts:371:  /** Absent reacts to the issue itself; present names a comment id as the detail carried it. */
packages/contracts/src/issue.ts:373:  content: IssueReactionContent,
packages/contracts/src/issue.ts:374:  reacted: Schema.Boolean,
packages/contracts/src/issue.ts:376:export type IssueReactionInput = typeof IssueReactionInput.Type;

```

## Turn 5

Thinking:

```
So the design deliberately checks scope here, as GitHub does, but Linear skips that check. Because Linear comment IDs are global UUIDs, a reaction sent with a key for this team can land on a comment from a different team's issue. I'll confirm that this is a real defect and not a hardening measure.

I'm checking whether candidates 40 and 41 are the same, since they appear to be duplicates.


```

I checked both candidates in the code. They describe the same defect, so both get one verdict: **confirmed**.

**How the Linear adapter checks scope.** Writes are supposed to stay inside the project's bound Linear team. `requireTeamIssue` enforces this. Its doc comment says the issue a write names is "refused unless it sits in the bound team", and it compares `issue.team.key !== team`.

**Where the reaction path skips it.** `setReaction` (`LinearIssueTracker.ts:526-538`) runs `requireTeamIssue` on `input.key` only. It then passes the caller's comment ID straight to Linear:

```ts
const target =
  input.subjectId === undefined ? { issueId: issue.id } : { commentId: input.subjectId };
if (input.reacted) {
  yield* linear.createReaction({ ...target, emoji });
```

When reacting to a comment, the checked `issue` is never compared with the comment. `IssueService.react` passes `input.subjectId` through without checking it either.

**Trigger.** A client sends an `issues.react` RPC call with:
- `key`: an issue in the bound team, e.g. `ENG-1`
- `subjectId`: the ID of a comment on another team's issue, e.g. `OPS-5`

Linear comment IDs are workspace-wide, so the token can reach that comment. Linear adds the reaction to it, or removes the viewer's own matching reaction from it, even though it is outside the bound team.

**Comparison with GitHub.** The GitHub adapter blocks exactly this case. It looks up the comment with `IssueCommentScope` and fails with "The comment does not belong to the selected issue." if the comment's issue doesn't match. Its comment says why: "Node ids are global: prove the comment belongs to this issue before writing." The Linear adapter is new in this pull request, so the gap is new too.

**Fix.** Before writing, confirm the comment belongs to `issue.id`, for example by checking the comment's parent issue.

```json
{"verdicts": [{"candidate": 40, "verdict": "confirmed", "file": "packages/issue-tracker-linear/src/server/LinearIssueTracker.ts", "line": 529, "title": "Linear setReaction acts on any comment ID without checking it belongs to the team-verified issue", "body": "setReaction calls requireTeamIssue(\"setReaction\", input), which checks only input.key against the bound team. It then builds `input.subjectId === undefined ? { issueId: issue.id } : { commentId: input.subjectId }` and calls linear.createReaction / listReactions + deleteReaction with that commentId. Nothing checks that the comment belongs to `issue`. Trigger: an issues.react RPC call with key = an issue in the bound team (e.g. ENG-1) and subjectId = the ID of a comment on another team's issue (OPS-5). Linear comment IDs are workspace-wide, so the reaction is added to or removed from a comment outside the project's bound scope. requireTeamIssue's doc says writes are \"refused unless it sits in the bound team\", and the GitHub adapter explicitly checks this case with IssueCommentScope (\"Node ids are global: prove the comment belongs to this issue before writing.\"). The Linear adapter is new in this PR.", "reason": "The scope check covers only the issue key; the comment ID goes to Linear unchecked, unlike the GitHub adapter's explicit check."}, {"candidate": 41, "verdict": "confirmed", "same_as": 40, "reason": "Same missing comment-to-issue check in Linear setReaction."}]}
```
