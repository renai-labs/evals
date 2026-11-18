# Session 10: verify

Model: anthropic/claude-opus-5-5 (high). Time: 1.0 min. Tokens: 22 input, 292542 cached, 3881 output.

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

[20] apps/server/src/issue/IssueService.ts:620 Linear issue URLs cannot be resolved by MCP issue tools
resolveUrl only calls the source-control definitions' issue URL parsers; Linear is registered as a standalone issue tracker rather than a source-control definition. Thus a Linear URL returned by list_issues or create_issue is rejected as unrecognised by read_issue, link_issue and other URL-based tools, even when its team is bound to the project.

[21] apps/server/src/issue/IssueTrackerConnections.ts:125 Avoid leaving bindings behind after a partially failed disconnect
Disconnect removes the credential before deleting project bindings. If removing the bindings fails, the request reports failure but the credential is already gone; the client subsequently shows the tracker as disconnected and no longer offers Disconnect, while the surviving bindings continue causing issue-list failures. Reconnecting also silently revives those old bindings.

[22] apps/server/src/mcp/toolkits/issues/handlers.ts:96 Every projectScope failure is reported to agents as 'project not found'
requireProjectScope maps any error from issues.projectScope to IssueProjectNotFoundError. That includes tracker-unsupported (a project with no remote or with an unsupported host) and a project-list read failure. An agent calling list_issues or create_issue for an existing project without a supported tracker is told the project does not exist, and may retry with other IDs instead of reporting that issues are unavailable for that project.

[23] apps/server/src/mcp/toolkits/issues/handlers.ts:113 Key-only issue tools cannot target the git host when Linear is bound
list_issues returns both a project's Linear and git-host issues, but a subsequent key-only read or mutation always uses projectScope, which selects the standalone binding first. For example, reading GitHub issue 123 returned by the list instead tries to resolve 123 as a Linear identifier. The input schema has no tracker or scope field to select the returned git-host identity; users must discover and pass its URL instead.

[24] apps/server/src/mcp/toolkits/issues/handlers.ts:113 Key-only MCP operations select the wrong tracker for a dual-bound project
For a project bound to Linear as well as GitHub, list_issues returns issues from both trackers, but a subsequent key-only read, comment, state change, or link always resolves via projectScope, which chooses the Linear binding first. A GitHub issue key returned by the list is consequently sent to Linear rather than to GitHub. Passing its GitHub URL works, but the listed key alone does not identify the same issue.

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

Thinking:

```
I'm going to begin by checking the relevant files.


```

**read** (completed)

```json
{
  "path": "apps/server/src/issue/IssueService.ts"
}
```

Output:

```
Read file apps/server/src/issue/IssueService.ts, lines 1-669
1: // A project bound to a standalone tracker (Linear) in settings lists it beside its git host's.
2: // References outside the project's canonical repository may be read on the same host,
3: // but every write must pass through requireWritable.
4: import * as Context from "effect/Context";
5: import * as Effect from "effect/Effect";
6: import * as Layer from "effect/Layer";
7: import * as Option from "effect/Option";
8: import {
9:   IssueOperationError,
10:   IssueTrackerKind,
11:   IssueUnavailableError,
12:   type IssueCandidates,
13:   type IssueCommentInput,
14:   type IssueCommentsPage,
15:   type IssueCommentsPageInput,
16:   type IssueCreateInput,
17:   type IssueCreateResult,
18:   type IssueDetail,
19:   type IssueError,
20:   type IssueListEntry,
21:   type IssueListInput,
22:   type IssueListProjectError,
23:   type IssueListResult,
24:   type IssueReactionInput,
25:   type IssueRef,
26:   type IssueScopeRef,
27:   type IssueSetStateInput,
28:   type IssueTemplateList,
29:   type IssueTrackerSummary,
30:   type IssueUpdateInput,
31:   type OrchestrationProjectShell,
32:   type ProjectId,
33: } from "@t3tools/contracts";
34: import * as SourceControlRateLimit from "@t3tools/source-control-core/server/SourceControlRateLimit";
35: import {
36:   IssueTrackerError,
37:   isStandaloneIssueTracker,
38:   type IssueTrackerApi,
39: } from "@t3tools/source-control-core/server/IssueTracker";
40: 
41: import * as IssueTrackerBindings from "../persistence/IssueTrackerBindings.ts";
42: import * as ProjectService from "../project/ProjectService.ts";
43: import * as RepositoryIdentityResolver from "../project/RepositoryIdentityResolver.ts";
44: import { sourceControlDefinitions } from "../sourceControl/sourceControlDefinitions.ts";
45: import * as IssueTrackerRegistry from "./IssueTrackerRegistry.ts";
46: 
47: const DEFAULT_LIST_LIMIT = 50;
48: const SCOPE_CONCURRENCY = 4;
49: 
50: const interactive =
51:   <I, A>(call: (input: I) => Effect.Effect<A, IssueError>) =>
52:   (input: I) =>
53:     call(input).pipe(Effect.provideService(SourceControlRateLimit.Interactive, true));
54: 
55: const traced =
56:   <I, A>(operation: string, call: (input: I) => Effect.Effect<A, IssueError>) =>
57:   (input: I) =>
58:     call(input).pipe(Effect.withSpan(`IssueService.${operation}`));
59: 
60: /** A tracker may fail with no detail; the wire errors carry a non-empty one. */
61: export function trackerDetail(error: IssueTrackerError): string {
62:   return error.detail.trim() || "The issue tracker request failed.";
63: }
64: 
65: /** One project's resolved tracker: which driver, where it is served from, and its container. */
66: interface ProjectTrackerBinding {
67:   readonly tracker: IssueTrackerKind;
68:   readonly host: string;
69:   readonly scope: string;
70: }
71: 
72: /** A project the registry has a tracker for, ready to serve reads and writes. */
73: interface SupportedProject extends ProjectTrackerBinding {
74:   readonly project: OrchestrationProjectShell;
75:   readonly api: IssueTrackerApi;
76: }
77: 
78: /**
79:  * The git-host path of resolution: the tracker is the host's own, named like the remote's
80:  * provider kind. Null for a project with no remote or a kind no tracker claims.
81:  */
82: function resolveGitHostBinding(project: OrchestrationProjectShell): ProjectTrackerBinding | null {
83:   const identity = project.repositoryIdentity;
84:   const scope = sourceControlDefinitions.issueScope(identity);
85:   const kind = identity?.provider;
86:   if (!identity || kind === undefined || kind === "unknown" || scope === null) return null;
87:   return {
88:     tracker: IssueTrackerKind.make(kind),
89:     host: sourceControlDefinitions.changeRequestHost(identity, kind),
90:     scope,
91:   };
92: }
93: 
94: function listCursorKey(host: string, scope: string): string {
95:   return `${host} ${scope}`;
96: }
97: 
98: function isTrackerUnusable(error: IssueTrackerErr
… (24963 more characters in traces.json.gz)
```

**read** (completed)

```json
{
  "path": "apps/server/src/mcp/toolkits/issues/handlers.ts"
}
```

Output:

```
Read file apps/server/src/mcp/toolkits/issues/handlers.ts, lines 1-300
1: import {
2:   threadIssueKeysEqual,
3:   type IssueDetail,
4:   type IssueRef,
5:   type OrchestrationV2ThreadShell,
6:   type ProjectId,
7:   type ThreadId,
8: } from "@t3tools/contracts";
9: import * as Cause from "effect/Cause";
10: import * as Effect from "effect/Effect";
11: import * as Option from "effect/Option";
12: 
13: import * as IssueService from "../../../issue/IssueService.ts";
14: import * as Orchestrator from "../../../orchestration-v2/Orchestrator.ts";
15: import * as ThreadIssueService from "../../../orchestration-v2/ThreadIssueService.ts";
16: import * as McpInvocationContext from "../../McpInvocationContext.ts";
17: import * as McpToolAccess from "../../McpToolAccess.ts";
18: import {
19:   IssueLinkFailedError,
20:   IssueProjectNotFoundError,
21:   IssueProjectRequiredError,
22:   IssuesToolkit,
23:   IssueTargetIncompleteError,
24:   type IssueTargetInput,
25:   IssueThreadNotFoundError,
26:   IssueThreadRequiredError,
27:   type ListThreadIssuesResult,
28: } from "./tools.ts";
29: 
30: /** A resolved reference, with the host the link stores and whether it may be written. */
31: interface ResolvedTarget extends IssueRef {
32:   readonly host: string;
33:   readonly url: string | null;
34:   readonly writable: boolean;
35: }
36: 
37: /** What the tools report from a thread shell; exported so the shape is testable without a layer. */
38: function listThreadIssues(
39:   thread: Pick<OrchestrationV2ThreadShell, "issues">,
40: ): ListThreadIssuesResult {
41:   return {
42:     issues: (thread.issues ?? []).map((link) => ({
43:       projectId: link.projectId,
44:       tracker: link.tracker,
45:       host: link.host,
46:       scope: link.scope,
47:       key: link.key,
48:       url: link.url,
49:       source: link.source,
50:       displayKey: link.displayKey,
51:       title: link.title,
52:     })),
53:   };
54: }
55: 
56: const make = Effect.gen(function* () {
57:   const engine = yield* Orchestrator.OrchestratorV2;
58:   const issues = yield* IssueService.IssueService;
59:   const threadIssues = yield* ThreadIssueService.ThreadIssueService;
60: 
61:   /** The caller's own thread, read when a tool defaults to it. */
62:   const callerThread = Effect.fn("IssuesToolkit.callerThread")(function* () {
63:     const scope = yield* McpInvocationContext.requireMcpCapability("issues");
64:     return scope.thread === undefined
65:       ? undefined
66:       : yield* engine.getThreadShell(scope.thread.threadId).pipe(
67:           Effect.orElseSucceed(() => null),
68:           Effect.map((shell) => shell ?? undefined),
69:         );
70:   });
71: 
72:   const requireThread = Effect.fn("IssuesToolkit.requireThread")(function* (
73:     requested: ThreadId | undefined,
74:   ) {
75:     const scope = yield* McpInvocationContext.requireMcpCapability("issues");
76:     const threadId = requested ?? scope.thread?.threadId;
77:     if (threadId === undefined) return yield* new IssueThreadRequiredError();
78:     const thread = yield* engine.getThreadShell(threadId).pipe(
79:       Effect.map(Option.fromNullishOr),
80:       Effect.mapError((cause) => new IssueLinkFailedError({ cause })),
81:     );
82:     if (Option.isNone(thread) || thread.value.deletedAt !== null) {
83:       return yield* new IssueThreadNotFoundError({ threadId });
84:     }
85:     return thread.value;
86:   });
87: 
88:   /** Where a key-only reference is read: the named project's tracker, or the caller's thread's. */
89:   const requireProjectScope = Effect.fn("IssuesToolkit.requireProjectScope")(function* (
90:     requested: ProjectId | undefined,
91:   ) {
92:     const projectId = requested ?? (yield* callerThread())?.projectId;
93:     if (projectId === undefined) return yield* new IssueProjectRequiredError();
94:     return yield* issues
95:       .projectScope(projectId)
96:       .pipe(Effect.mapError(() => new IssueProjectNotFoundError({ projectId })));
97:  
… (8751 more characters in traces.json.gz)
```

## Turn 2

Thinking:

```
I'm checking candidate 20, sourceControlDefinitions.parseIssueUrl, to see whether it handles Linear URLs.


```

**grep** (completed)

```json
{
  "pattern": "parseIssueUrl|issueUrl",
  "path": "apps/server/src"
}
```

Output:

```
Found 4 matches
/work/apps/server/src/issue/IssueService.ts:
  Line 620:       const parsed = sourceControlDefinitions.parseIssueUrl(url);


/work/apps/server/src/sourceControl/sourceControlDefinitions.test.ts:
  Line 44:   const parsed = sourceControlDefinitions.parseIssueUrl(url);

  Line 54:   expect(sourceControlDefinitions.parseIssueUrl(url)).toBeNull();


/work/apps/server/src/assets/AttachmentUpload.ts:
  Line 67: export const issueAttachmentUploadUrl = Effect.fn("AttachmentUpload.issueUrl")(function* (

```

**grep** (completed)

```json
{
  "pattern": "parseIssueUrl|linear",
  "path": "packages/source-control-core/src",
  "caseSensitive": false
}
```

Output:

```
Found 7 matches
/work/packages/source-control-core/src/shared/definition.ts:
  Line 278:   readonly parseIssueUrl?: (url: URL) => IssueLink | null;

  Line 674:   readonly parseIssueUrl: (

  Line 795:     parseIssueUrl: (value) => {

  Line 799:         const link = definition.parseIssueUrl?.(url) ?? null;


/work/packages/source-control-core/src/server/IssueTracker.ts:
  Line 58:  * read; `host` is where the tracker is served from (`github.com`, a GHE install, `linear.app`);

  Line 68:   /** The issue's native id within the scope: `"123"` on GitHub, `"ENG-123"` on Linear. */

  Line 189:  * A tracker reached with its own credential rather than a checkout's: Linear, Jira. The server

```

## Turn 3

**read** (completed)

```json
{
  "path": "packages/source-control-core/src/server/IssueTracker.ts",
  "offset": 180
}
```

Output:

```
Read file packages/source-control-core/src/server/IssueTracker.ts, lines 180-210
180:   ) => Effect.Effect<IssueTemplateList, IssueTrackerError>;
181: 
182:   /** Only called when `capabilities.labels` or `capabilities.assignees` is true. */
183:   readonly listCandidates?: (
184:     input: IssueScopeTarget,
185:   ) => Effect.Effect<IssueCandidates, IssueTrackerError>;
186: }
187: 
188: /**
189:  * A tracker reached with its own credential rather than a checkout's: Linear, Jira. The server
190:  * stores one credential per kind and offers the connect flow from `standalone`; a project reads
191:  * the tracker by binding one of the scopes `probeCredential` lists. The `cwd` on every target is
192:  * then only the project's root, which such a tracker ignores.
193:  */
194: export interface StandaloneIssueTrackerApi extends IssueTrackerApi {
195:   readonly standalone: StandaloneIssueTrackerDescriptor;
196:   /**
197:    * Who a credential signs in as and which scopes it reaches, asked of the tracker itself. Run on
198:    * a credential before it is stored, and on the stored one to report connection status.
199:    */
200:   readonly probeCredential: (
201:     token: string,
202:   ) => Effect.Effect<
203:     { readonly account: string; readonly scopes: ReadonlyArray<IssueTrackerScope> },
204:     IssueTrackerError
205:   >;
206: }
207: 
208: export function isStandaloneIssueTracker(api: IssueTrackerApi): api is StandaloneIssueTrackerApi {
209:   return "standalone" in api;
210: }
```

**read** (completed)

```json
{
  "path": "packages/source-control-core/src/shared/definition.ts",
  "offset": 780,
  "limit": 40
}
```

Output:

```
Read file packages/source-control-core/src/shared/definition.ts, lines 780-819
780:       (kind == null ? definitions[0] : byKind.get(kind)) ?? UNKNOWN_SOURCE_CONTROL_CLIENT,
781:     find: (kind) => byKind.get(kind),
782:     findByPublicHost: (hostname) => {
783:       const host = hostname.toLowerCase();
784:       return definitions.find((definition) => definition.publicHost === host);
785:     },
786:     findByPublicDomain: (hostname) => {
787:       const host = hostname.toLowerCase();
788:       return definitions.find(
789:         (definition) =>
790:           definition.publicHost !== null &&
791:           (host === definition.publicHost || host.endsWith(`.${definition.publicHost}`)),
792:       );
793:     },
794:     parseChangeRequestUrl,
795:     parseIssueUrl: (value) => {
796:       const url = httpUrl(value);
797:       if (url === null) return null;
798:       for (const definition of claimOrder) {
799:         const link = definition.parseIssueUrl?.(url) ?? null;
800:         if (link !== null) return { definition, link };
801:       }
802:       return null;
803:     },
804:     parseCommitUrl: (value, kind) => {
805:       const url = httpUrl(value);
806:       if (url === null) return null;
807:       const preferred = kind === undefined ? undefined : byKind.get(kind);
808:       for (const definition of kind === undefined ? claimOrder : preferred ? [preferred] : []) {
809:         const link = definition.parseCommitUrl?.(url, preferred !== undefined);
810:         if (link != null) return { definition, link };
811:       }
812:       return null;
813:     },
814:     findByChangeRequestUrl: (url) => parseChangeRequestUrl(url)?.definition,
815:     hostLabelForChangeRequestUrl: (url) =>
816:       parseChangeRequestUrl(url)?.definition.label ?? "the host",
817:     isSameChangeRequest: (left, right) => {
818:       const a = parseChangeRequestUrl(left)?.link;
819:       const b = parseChangeRequestUrl(right)?.link;
[Output truncated. Continue reading with offset: 820]
```

## Turn 4

Thinking:

```
I'm checking whether the source control definitions file has any Linear entries, so I'll look at apps/server/src/sourceControl/sourceControlDefinitions.ts.


```

**shell** (completed)

```sh
cat apps/server/src/sourceControl/sourceControlDefinitions.ts; grep -rn "linear" -i packages/issue-tracker-linear/src/server/LinearIssueTracker.ts | head -40; grep -rn "parseIssueUrl\|issueUrl\|linear" -i packages/client-runtime/src/issueLinks.ts apps/web/src/lib/openIssueLink.ts | head -30
```

Output:

```
import * as AzureDevOpsDriver from "@t3tools/source-control-azure-devops/server/driver";
import * as BitbucketDriver from "@t3tools/source-control-bitbucket/server/driver";
import * as CursorOriginDriver from "@t3tools/source-control-cursor-origin/server/driver";
import { builtInSourceControlDefinitions } from "@t3tools/source-control-definitions/registry";
import * as ForgejoDriver from "@t3tools/source-control-forgejo/server/driver";
import * as GitCafeDriver from "@t3tools/source-control-gitcafe/server/driver";
import * as GitHubDriver from "@t3tools/source-control-github/server/driver";
import * as GitLabDriver from "@t3tools/source-control-gitlab/server/driver";

/** In the shared registry's order, which is the order hosts are listed and probed in. */
export const BUILT_IN_SOURCE_CONTROL_DRIVER_LIST = [
  GitHubDriver.driver,
  CursorOriginDriver.driver,
  GitLabDriver.driver,
  GitCafeDriver.driver,
  ForgejoDriver.driver,
  BitbucketDriver.driver,
  AzureDevOpsDriver.driver,
] as const;

export const sourceControlDefinitions = builtInSourceControlDefinitions;
packages/issue-tracker-linear/src/server/LinearIssueTracker.ts:2: * Linear as an issue tracker. A scope is a team key (`ENG`) and an issue key its identifier
packages/issue-tracker-linear/src/server/LinearIssueTracker.ts:4: * picks the team's first state of that type, as Linear's own "Done" and "Canceled" do.
packages/issue-tracker-linear/src/server/LinearIssueTracker.ts:29:import * as LinearApi from "./LinearApi.ts";
packages/issue-tracker-linear/src/server/LinearIssueTracker.ts:32:  tracker: LinearApi.KIND,
packages/issue-tracker-linear/src/server/LinearIssueTracker.ts:33:  displayName: "Linear",
packages/issue-tracker-linear/src/server/LinearIssueTracker.ts:34:  host: "linear.app",
packages/issue-tracker-linear/src/server/LinearIssueTracker.ts:38:    helpUrl: "https://linear.app/settings/account/security",
packages/issue-tracker-linear/src/server/LinearIssueTracker.ts:43: * Only the two categories here: Linear's actual columns differ per team and are offered to the
packages/issue-tracker-linear/src/server/LinearIssueTracker.ts:66:/** Everything granted: Linear's API reports no per-issue permissions and refuses with a message. */
packages/issue-tracker-linear/src/server/LinearIssueTracker.ts:78:/** Linear reacts with the emoji itself; GitHub's names are the contract's vocabulary. */
packages/issue-tracker-linear/src/server/LinearIssueTracker.ts:96:/** `ENG-123`, or null for anything that is not a Linear identifier. */
packages/issue-tracker-linear/src/server/LinearIssueTracker.ts:101:function toState(state: LinearApi.LinearWorkflowState): IssueState {
packages/issue-tracker-linear/src/server/LinearIssueTracker.ts:107:/** Linear identifies people by id, so that is the login; the display name is what people see. */
packages/issue-tracker-linear/src/server/LinearIssueTracker.ts:108:function toActor(user: LinearApi.LinearUser): IssueActor {
packages/issue-tracker-linear/src/server/LinearIssueTracker.ts:117:function userName(user: LinearApi.LinearUser): string {
packages/issue-tracker-linear/src/server/LinearIssueTracker.ts:121:/** Linear's connections report no totals, so a listing shows no comment count. */
packages/issue-tracker-linear/src/server/LinearIssueTracker.ts:122:function toSummary(issue: LinearApi.LinearIssue, commentCount = 0): TrackerIssueSummary {
packages/issue-tracker-linear/src/server/LinearIssueTracker.ts:140:  reactions: ReadonlyArray<LinearApi.LinearReaction>,
packages/issue-tracker-linear/src/server/LinearIssueTracker.ts:165:function toComment(comment: LinearApi.LinearComment, viewerId: string | null): IssueComment {
packages/issue-tracker-linear/src/server/LinearIssueTracker.ts:176:function toEvents(history: ReadonlyArray<LinearApi.LinearHistoryEntry>): IssueEvent[] {
packages/issue-tracker-linear/src/server/LinearIssueTracker.ts:210:/** Linear's GitHub and GitLab integrations record change requests as attachments. */
packages/issue-tracker-lin
… (2617 more characters in traces.json.gz)
```

## Turn 5

Thinking:

```
I've confirmed candidate 20: a Linear URL in the form https://linear.app/team/issue/ENG-123/... isn't parsed, and resolveUrl rejects it as "not a recognised issue URL." Next I want to see whether the MCP tool description claims URLs are accepted for any tracker, so I'll check tools.ts.


```

**shell** (completed)

```sh
grep -n -i "url\|key\|projectId\|linear" apps/server/src/mcp/toolkits/issues/tools.ts | head -80
```

Output:

```
10:  ProjectId,
36: * Either the issue's URL, or its key within a project's tracker. A key alone is read through the
37: * project named, or the caller's own thread's project; a URL is read through whichever project
41:  url: Schema.optional(
43:      description: "The issue's web URL. Preferred when you have it.",
46:  key: Schema.optional(
48:      description: "The issue's key in the project's tracker, such as its number.",
51:  projectId: Schema.optional(
52:    ProjectId.annotate({
53:      description: "Project whose tracker holds key. Defaults to this thread's project.",
70:    return "Pass either url, or key (with projectId when not running inside a T3 thread).";
79:    return "Pass projectId: this MCP client is not running inside a T3 thread.";
103:  { projectId: Schema.String },
106:    return `Project ${this.projectId} was not found or has no issue tracker.`;
135:  projectId: ProjectId,
139:  key: Schema.String,
140:  url: Schema.String,
145:  displayKey: Schema.String,
160:  errors: Schema.Array(Schema.Struct({ projectId: ProjectId, message: Schema.String })),
166:  displayKey: Schema.String,
191:      url: Schema.String,
202:  displayKey: Schema.String,
212:  displayKey: Schema.String,
242:    projectId: Schema.optional(
243:      ProjectId.annotate({ description: "Defaults to this thread's project." }),
266:    "Read an issue: body, state, labels, assignees, recent comments and linked pull requests. Pass its url, or its key.",
281:    projectId: Schema.optional(
282:      ProjectId.annotate({ description: "Defaults to this thread's project." }),

```

## Turn 6

Thinking:

```
Checking the IssueProjectNotFoundError message: it reads "Project X was not found or has no issue tracker," so the wording in candidate 22 is covered, since that phrasing already accounts for an unsupported tracker. Read failures are mapped too, so this looks mostly like a wording issue and I'm leaning toward refuting 22.

I'm checking whether the key-only path breaks for GitHub issues under a project with two trackers: the bare key "123" would be resolved against Linear, and Linear's parser returns null for it, so reading the issue by key fails. The tool description does say to pass a URL or a key, so this looks like a real gap where a listed issue can't be read back by its key, and I'm treating candidate 23 as confirmed with 24 matching it.


```

**read** (completed)

```json
{
  "path": "apps/server/src/issue/IssueTrackerConnections.ts"
}
```

Output:

```
Read file apps/server/src/issue/IssueTrackerConnections.ts, lines 1-178
1: /**
2:  * Standalone issue trackers as Settings manages them: one credential per tracker kind in the
3:  * secret store, and the per-project binding that puts a tracker's scope beside the project's
4:  * git-host issues. Disconnecting clears the bindings that pointed at the tracker.
5:  */
6: import * as Context from "effect/Context";
7: import * as Effect from "effect/Effect";
8: import * as Layer from "effect/Layer";
9: import * as Option from "effect/Option";
10: import * as DateTime from "effect/DateTime";
11: import {
12:   IssueTrackerConnectionError,
13:   IssueTrackerKind,
14:   type IssueTrackerBindProjectInput,
15:   type IssueTrackerConnectInput,
16:   type IssueTrackerConnection,
17:   type IssueTrackerConnectionList,
18: } from "@t3tools/contracts";
19: import type { StandaloneIssueTrackerApi } from "@t3tools/source-control-core/server/IssueTracker";
20: 
21: import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
22: import * as IssueTrackerBindings from "../persistence/IssueTrackerBindings.ts";
23: import * as IssueService from "./IssueService.ts";
24: import { issueTrackerSecretName } from "./IssueTrackerHostLive.ts";
25: import * as IssueTrackerRegistry from "./IssueTrackerRegistry.ts";
26: 
27: const encoder = new TextEncoder();
28: 
29: export class IssueTrackerConnections extends Context.Service<
30:   IssueTrackerConnections,
31:   {
32:     /** Every standalone tracker, each probed against its stored credential, and the bindings. */
33:     readonly list: Effect.Effect<IssueTrackerConnectionList, IssueTrackerConnectionError>;
34:     /**
35:      * Vets the credential with the tracker and stores it only when the tracker accepts it. A null
36:      * token removes the stored one and unbinds every project that pointed at the tracker.
37:      */
38:     readonly connect: (
39:       input: IssueTrackerConnectInput,
40:     ) => Effect.Effect<IssueTrackerConnection, IssueTrackerConnectionError>;
41:     /** Binds a project to one of a tracker's scopes, or unbinds it with a null binding. */
42:     readonly bindProject: (
43:       input: IssueTrackerBindProjectInput,
44:     ) => Effect.Effect<void, IssueTrackerConnectionError>;
45:   }
46: >()("t3/issue/IssueTrackerConnections") {}
47: 
48: const make = Effect.gen(function* () {
49:   const registry = yield* IssueTrackerRegistry.IssueTrackerRegistry;
50:   const secrets = yield* ServerSecretStore.ServerSecretStore;
51:   const bindings = yield* IssueTrackerBindings.IssueTrackerBindingsRepository;
52: 
53:   const requireTracker = (
54:     tracker: IssueTrackerKind,
55:   ): Effect.Effect<StandaloneIssueTrackerApi, IssueTrackerConnectionError> => {
56:     const found = registry.standalone.find((api) => api.kind === tracker);
57:     return found === undefined
58:       ? Effect.fail(
59:           new IssueTrackerConnectionError({
60:             tracker,
61:             reason: "unknown-tracker",
62:             detail: "This server has no such issue tracker.",
63:           }),
64:         )
65:       : Effect.succeed(found);
66:   };
67: 
68:   /** The kind an error about no tracker in particular is filed under. */
69:   const anyTracker = registry.standalone[0]?.kind ?? IssueTrackerKind.make("none");
70: 
71:   const secretFailure = (tracker: IssueTrackerKind, detail: string) => (cause: unknown) =>
72:     new IssueTrackerConnectionError({ tracker, reason: "failed", detail, cause });
73: 
74:   const disconnected = (api: StandaloneIssueTrackerApi): IssueTrackerConnection => ({
75:     ...api.standalone,
76:     connected: false,
77:     account: null,
78:     detail: null,
79:     scopes: [],
80:   });
81: 
82:   /** The tracker's view of a stored credential; a refusal is status, not a failure. */
83:   const status = (api: StandaloneIssueTrackerApi, token: string) =>
84:     api.probeCredential(token).pipe(
85:       Effect.map((probe): IssueTrackerConnection => ({
8
… (3980 more characters in traces.json.gz)
```

## Turn 7

Thinking:

```
I'm weighing candidate 21, a SQL delete failure, as error-path robustness that is plausible at best. The trigger would be removeTracker failing on a SQLite error, which is environmental. I'm also checking whether the client can still unbind per project, likely yes via bindProject with a null binding, and I'm leaning toward calling it refuted as hardening, though I'm not settled on that.

I'm going back and forth on candidate 21, since the DB failure that would trigger it is rare and can't be established from the code alone. I'm leaning toward calling it refuted as a robustness hardening point. Candidate 20 is confirmed, and I still need to check whether a test covers the Linear URL.


```

**grep** (completed)

```json
{
  "pattern": "linear\\.app|resolveUrl",
  "path": "apps/server/src"
}
```

Output:

```
Found 10 matches
/work/apps/server/src/issue/IssueService.ts:
  Line 156:     readonly resolveUrl: (

  Line 618:   const resolveUrl: IssueService["Service"]["resolveUrl"] = Effect.fn("IssueService.resolveUrl")(

  Line 623:           operation: "resolveUrl",

  Line 665:     resolveUrl,


/work/apps/server/src/issue/IssueService.test.ts:
  Line 46:       host: "linear.app",

  Line 429:       expect(listed.sort()).toEqual(["github github.com acme/web", "linear linear.app ENG"]);

  Line 438:         ["linear", "linear.app"],

  Line 447:       expect(yield* bound.detail(linearRef)).toMatchObject({ host: "linear.app", writable: true });


/work/apps/server/src/mcp/toolkits/issues/handlers.ts:
  Line 109:       const resolved = yield* issues.resolveUrl(input.url, preferred);


/work/apps/server/src/mcp/toolkits/issues/handlers.test.ts:
  Line 158:       resolveUrl: (url) =>

```

## Turn 8

Thinking:

```
I have the Linear issue URL from the LinearApi response, something like linear.app/acme/issue/ENG-123. No issue definition parses it yet, so I'm checking whether a source-control definition's parseIssueUrl could match linear.app. GitHub seems to claim only github.com and GHE hosts, so I'm looking at GitLab or Forgejo, whose parsers might accept any host with an /-/issues path.

I'm checking whether any source-control definition's parseIssueUrl would claim a linear.app URL, and it looks like none do. Linear's singular "issue" path doesn't match the plural pattern I'd expect. Next I'll confirm that Linear's getIssue fails on a bare "123" identifier, since the parse at line 96 returns null.


```

I checked all five candidates against the code. Two defects are real (20, and 23/24 which describe the same thing); 21 and 22 are not defects.

- **Confirmed — 20:** MCP URL lookup only knows git-host URL formats. Linear is registered as a standalone tracker, so its URLs (`https://linear.app/...`) are rejected as "not a recognised issue URL".
- **Confirmed — 23 (24 is the same defect):** For a project bound to both Linear and a git host, the key-only path always picks Linear. A GitHub key like `123` that `list_issues` returned gets sent to Linear and fails.
- **Refuted — 21:** It only triggers if the database delete fails partway through a disconnect. That is a general error-handling hardening point, not a defect in the normal flow.
- **Refuted — 22:** The error message already reads "was not found or has no issue tracker", so agents are not misled.

```json
{"verdicts": [
{"candidate": 20, "verdict": "confirmed", "file": "apps/server/src/issue/IssueService.ts", "line": 620, "title": "resolveUrl cannot parse Linear issue URLs, so URL-based MCP issue tools reject them", "body": "resolveUrl starts with `const parsed = sourceControlDefinitions.parseIssueUrl(url);` and `sourceControlDefinitions` is `builtInSourceControlDefinitions`, which holds only git hosts (GitHub, GitLab, Forgejo, Bitbucket, Azure DevOps, ...). Linear is a standalone tracker (`isStandaloneIssueTracker`, host `linear.app`) with no source-control definition, so no URL parser claims it. Trigger: a project bound to Linear team ENG; list_issues or create_issue returns `url` = Linear's issue URL; passing that URL to read_issue, comment_on_issue, set_issue_state, link_issue or unlink_issue (the tool text says the URL is 'Preferred when you have it') hits `if (parsed === null) return yield* new IssueOperationError({ ... detail: \"This is not a recognised issue URL.\" })`. A URL the toolkit handed out cannot be used to reach the same issue.", "reason": "resolveUrl only consults git-host definitions; standalone Linear URLs are never parsed"},
{"candidate": 21, "verdict": "refuted", "same_as": null, "reason": "Only triggers if the SQLite delete in `bindings.removeTracker(api.kind)` fails after `secrets.remove` succeeds. That is an infrastructure-failure path; making the two steps atomic or reordering them is hardening. The normal disconnect flow removes both correctly."},
{"candidate": 22, "verdict": "refuted", "same_as": null, "reason": "The mapped error's message reads `Project ${this.projectId} was not found or has no issue tracker.` (tools.ts:106), which covers tracker-unsupported. So the agent is not told the project doesn't exist. This is about message precision, not a behavior defect."},
{"candidate": 23, "verdict": "confirmed", "file": "apps/server/src/mcp/toolkits/issues/handlers.ts", "line": 113, "title": "Key-only MCP issue operations always pick the standalone (Linear) tracker for a dual-bound project", "body": "For a project with a Linear binding and a GitHub remote, `resolveProjectTracker` puts the standalone binding first, and list_issues returns entries from both. A key-only target then does `const scope = yield* requireProjectScope(input.projectId);`, and `projectScope` picks `const [own] = supported;`, which is the Linear binding. The input schema (url/key/projectId) has no tracker or scope field. So calling read_issue / comment_on_issue / set_issue_state / link_issue with key `123` from a GitHub entry in the list builds a Linear ref. Linear then fails because `123` is not an identifier like `ENG-123` (or a matching key would hit a different issue). An identity returned by list_issues cannot be addressed by its key.", "reason": "projectScope always returns the first (standalone) binding and the key-only input cannot name a tracker"},
{"candidate": 24, "verdict": "confirmed", "same_as": 23, "reason": "Same defect as 23: key-only targets resolve through projectScope's first (Linear) binding."}
]}
```
