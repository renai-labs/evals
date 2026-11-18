# Session 15: merge

Model: anthropic/claude-opus-5-5 (high). Time: 1.3 min. Tokens: 10 input, 11547 cached, 9079 output.

## Prompt

````markdown
You prepare the final review of pull request #37814 in pingdotgg/t3code ("feat(mobile): source control providers and issue trackers in settings"). Several verifiers each checked a few candidates and confirmed the findings below. Because they worked separately, one defect can appear more than once, and one finding can describe more than one defect.

# Repository

The working directory is pingdotgg/t3code at commit 0e0e5ed19691d94b0b1685ed5f6dd95d2aa42e67, the head of this pull request. The branch `main` is at c69f4b780bdb3fd7b3d6a06f41b7017f77298c5e. The changes under review are `git diff main...HEAD`, shown under "Diff" below. You can read any file and use `rg`. Do not edit files.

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

# Confirmed findings

[0] apps/mobile/src/features/issues/IssueCommentComposer.tsx:85 Two quick sends can post the same comment twice
send() checks only the render-time `canSend` (`if (!canSend) return;`) and then awaits `editorRef.current?.flushPendingInput()`. On iOS that is a round trip to the native view (`nativeRef.current?.readState()`). Nothing sets state or a ref before the await. The parent's `setBusy(kind)` runs only inside `run()`, which is reached after the flush. A second tap on Send, or a Return-key submit, during that window uses the same render's closures, so it also passes `canSend`. It then calls the same `submitComment`, whose guard `if (busy !== null) return false;` still sees the stale `busy === null`. Both calls run `postComment` with the same body, so the comment is created twice. The thread composer avoids this with `if (inFlightThreadIdsRef.current.has(threadKey)) return; inFlightThreadIdsRef.current.add(threadKey);` before its flush. IssueEditScreen uses an `inFlight` ref the same way. This needs the second tap or Return to land inside one native readState round trip, before React re-renders, so it depends on timing. A device or simulator test with two rapid taps on Post comment, or Return followed by a tap, and a check that two comments were created would confirm it.

[1] apps/mobile/src/features/issues/IssueCommentComposer.tsx:165 Pasting copied T3 context or a thread link into an issue comment inserts nothing
On iOS, T3ComposerEditorView.paste intercepts a clipboard holding a T3 context fragment (`onPasteContext?(context); return`), and also a single-item thread link. It skips `super.paste`, so the native text is unchanged and the editor relies on JS to insert. ComposerEditor always wires `onPasteContext={(clipboard) => void pasteContext(clipboard)}`, but pasteContext begins with `if (!draftKey || ...) return;`. IssueCommentComposer renders `<ComposerEditor ref={editorRef} multiline value={draft} ...>` with no draftKey, so the paste is silently dropped: neither the clipboard text nor the context is inserted into the comment.

[2] apps/mobile/src/features/issues/IssueRouteScreen.tsx:199 Mobile issue page shows Linear user IDs instead of names
The new Linear adapter maps actors with `login: user.id, name: user.displayName ?? user.name` (LinearIssueTracker.ts toActor). The mobile issue page renders `{issue.author?.login ?? "Unknown author"}` (line 199), `{actor.login}` for assignees (line 237), `{comment.author?.login ?? "Unknown author"}` (line 315) and `{event.actor?.login ?? "Someone"}` (line 337). For a Linear issue, every author, assignee, commenter and event actor appears as an opaque Linear user ID instead of the person's name. The fix is to show `name ?? login`, as the mobile list's assignee chip already does.

[3] apps/mobile/src/features/settings/components/IssueTrackerSection.tsx:228 Selecting the already-selected 'Not bound' deletes a binding to a different tracker
For a project bound to another standalone tracker, `const value = bound?.tracker === tracker.tracker ? bound.scope : UNBOUND;` shows the row as Not bound. The mobile Menu fires `onPressAction` even for the item already marked on, and `change` sends `binding: scope === UNBOUND ? null : ...`. The repository then runs `DELETE FROM issue_tracker_bindings WHERE project_id = ${input.projectId}` without checking the tracker, which removes the other tracker's binding. The comment above says 'A project bound to another tracker keeps that binding'. Web avoids this because Select does not fire onValueChange for the current value.

[4] apps/mobile/src/features/settings/components/IssueTrackerSection.tsx:239 Android binding menu ignores disabled/pending state
IssueTrackerProjectRows passes `disabled={props.disabled || binding === project.id}` to the SettingsRow inside `<Menu>`. On Android, Menu renders AndroidAnchoredMenu, which wraps the child in `<Pressable ... onPress={open}><View pointerEvents="none">{props.children}</View></Pressable>` and has no disabled prop, and Menu never receives one. A read-only user (where `disabled = !canWrite || !canEdit`) can still open the menu and send bindProject, and any user can send a second binding change for a project while the first is still pending.

[5] apps/mobile/src/features/settings/components/IssueTrackerSection.tsx:228 Disabled/pending project binding rows still open the menu and dispatch bindProject on Android
IssueTrackerProjectRows passes `disabled={props.disabled || binding === project.id}` only to the SettingsRow child, while `onPressAction={({ nativeEvent }) => void change(project.id, nativeEvent.event)}` is unconditional. On Android, Menu renders AndroidAnchoredMenu, which wraps children in its own `<Pressable ... onPress={open}>` with `<View pointerEvents="none">{props.children}</View>`, so the row's disabled state never blocks the tap. A read-only session (no settings-write scope / no connect permission) or a row whose bind is still in flight can open the menu and call `change`, sending another bindProject request (the server rejects unauthorized ones, but in-flight rows can be re-submitted).

[6] apps/mobile/src/features/settings/components/SourceControlProvidersSection.tsx:102 Offer switches ignore the managed-policy lock on offeredSourceControlProviders
The removed 'Project sources' switches used `disabled={disabledFor("offeredSourceControlProviders")}`, where disabledFor includes `managed(key) !== undefined` (managedSettingReason: "the server refuses the whole write then"). The new toggle uses `const disabled = props.disabled || !canUpdate;` with no managedPolicy check. On a server whose managed policy locks offeredSourceControlProviders, the switch stays enabled, the user flips it, and the server refuses the write with no 'Managed by <org>' explanation. The same applies to the new token/host-field forms for sourceControlHosts.

[7] apps/mobile/src/features/settings/components/SourceControlSignInSection.tsx:85 App sign-in/sign-out does not refresh source-control discovery, leaving stale auth status
Trigger: on the new mobile provider detail page (or the providers list), sign in with T3 Code for GitHub via AppSignInRow, or sign out. `const finished = await wait({ environmentId, input });` only clears local pending state, and `signOut` only calls `updateSettings`. Neither refreshes `sourceControlEnvironment.discovery`, which is a plain query atom family that waitForSignIn/updateSettings do not invalidate. The server's discovery result depends on the sign-in (`const signedIn = appSignIn.enabled && !savedToken && (settings.signIns["github.com"] ?? "").trim() !== ""` in GitHubSourceControlProvider.ts), so the page summary (`sourceControlProviderSummary(item)`) and the list row's ready dot keep showing e.g. 'Not authenticated on this server…' while the row itself shows 'Signed in'. Token and host-field saves pass `onSaved={discovery.refresh}`; the app sign-in path has no equivalent. The provider page and list showing this status are new in this PR.

[8] apps/server/src/issue/IssueService.ts:354 Viewer lookup cached per host from the first checkout gates listing for every scope on that host
`if (viewerRequests.has(project.host)) continue;` caches one `getViewer({ cwd: project.project.workspaceRoot, host })` per host, and every scope's listIssues runs `viewerRequests.get(project.host)!.pipe(Effect.flatMap(...))`, even when involvement is 'all'. A failure for the first checkout therefore fails every scope on that host. Azure DevOps getViewer runs `az devops invoke --detect true` from the cwd, so it uses the first checkout's organization. Whether credentials can differ per checkout or organization on one host (for example two Azure DevOps orgs on dev.azure.com with only one logged in) cannot be established from the code alone; reproducing that setup with the signed-out org first would confirm it.

[9] apps/server/src/issue/IssueService.ts:620 Linear issue URLs returned by list_issues cannot be passed back to issue tools
For a project bound to Linear, list_issues returns entries with `url: issue.url` (a linear.app URL). The tool schema describes `url` as "Preferred when you have it." and resolveTarget does `if (input.url !== undefined) { ... yield* issues.resolveUrl(input.url, preferred) }`. resolveUrl only does `const parsed = sourceControlDefinitions.parseIssueUrl(url);`, which iterates the built-in source-control definitions (GitHub, GitLab, Forgejo, Azure DevOps, ...). No Linear parser is registered, so parsed is null and read_issue, comment_on_issue or link_issue fail with 'This is not a recognised issue URL.'

[10] apps/server/src/issue/IssueService.ts:620 resolveUrl cannot parse Linear issue URLs, so URL-based MCP issue tools reject them
resolveUrl starts with `const parsed = sourceControlDefinitions.parseIssueUrl(url);` and `sourceControlDefinitions` is `builtInSourceControlDefinitions`, which holds only git hosts (GitHub, GitLab, Forgejo, Bitbucket, Azure DevOps, ...). Linear is a standalone tracker (`isStandaloneIssueTracker`, host `linear.app`) with no source-control definition, so no URL parser claims it. Trigger: a project bound to Linear team ENG; list_issues or create_issue returns `url` = Linear's issue URL; passing that URL to read_issue, comment_on_issue, set_issue_state, link_issue or unlink_issue (the tool text says the URL is 'Preferred when you have it') hits `if (parsed === null) return yield* new IssueOperationError({ ... detail: "This is not a recognised issue URL." })`. A URL the toolkit handed out cannot be used to reach the same issue.

[11] apps/server/src/mcp/toolkits/issues/handlers.ts:113 Key-only MCP issue operations always pick the standalone (Linear) tracker for a dual-bound project
For a project with a Linear binding and a GitHub remote, `resolveProjectTracker` puts the standalone binding first, and list_issues returns entries from both. A key-only target then does `const scope = yield* requireProjectScope(input.projectId);`, and `projectScope` picks `const [own] = supported;`, which is the Linear binding. The input schema (url/key/projectId) has no tracker or scope field. So calling read_issue / comment_on_issue / set_issue_state / link_issue with key `123` from a GitHub entry in the list builds a Linear ref. Linear then fails because `123` is not an identifier like `ENG-123` (or a matching key would hit a different issue). An identity returned by list_issues cannot be addressed by its key.

[12] apps/server/src/mcp/toolkits/issues/handlers.ts:282 unlink_issue resolves the target before matching stored links, so Linear or orphaned links cannot be unlinked
unlink_issue always runs `const target = yield* resolveTarget({...input, projectId: input.projectId ?? thread.projectId})` before it checks thread.issues. Trigger 1: the agent passes a Linear link's url (list_thread_issues returns it, and the tool says url is 'Preferred when you have it'). resolveUrl calls sourceControlDefinitions.parseIssueUrl, which only has git-host parsers, so it fails with 'This is not a recognised issue URL.' Trigger 2: the user disconnects Linear, which runs bindings.removeTracker. A key-only call then resolves through projectScope to the git host, so threadIssueKeysEqual never matches and the tool returns wasLinked:false. If the project has no tracker left, it errors instead. The stored link already has tracker, host, scope and key, which is enough to unlink, but the agent cannot remove it.

[13] apps/server/src/persistence/IssueTrackerBindings.ts:78 Issue tracker bindings outlive deleted projects and inflate the 'projects linked' count
Rows in issue_tracker_bindings are deleted only by `set` with a null binding or by `removeTracker` (`DELETE FROM issue_tracker_bindings WHERE tracker = ${tracker}`) on disconnect. Nothing removes a row when a project is deleted with project.delete. IssueTrackerConnections.list returns every row, and issueTrackerSummary counts them all: `Object.values(bindings).filter((binding) => binding.tracker === tracker.tracker).length`. Bind two projects to Linear and delete one: web and mobile settings still show 'Connected as X · 2 projects linked' until the tracker is disconnected.

[14] apps/web/src/components/issue/IssuesPage.tsx:384 Issues page hides one environment's failure when another environment answered
The merged list keeps the first environment failure in `error` ('The first environment that failed outright; the others may still have answered'), and a failed environment adds no answer. IssuesPage only shows it under `noneAnswered && list.error ? (<PullRequestsUnavailableState ...`, and nothing else in the body renders list.error. With two environments where one listing fails outright and the other succeeds, only the working environment's groups and rows appear, with no sign that the other is missing. The Pull Requests page shows a `listError && shownCount > 0` banner for this same case.

[15] packages/client-runtime/src/issueList.ts:122 Standalone tracker list errors are attributed to the project's git-host group
IssueListProjectError carries only projectId, projectTitle and message. groupIssues picks the group from the project's repository identity: `(host ? byTracker.get(`${kind} ${host.toLowerCase()}`) : undefined) ?? [...byTracker.values()][0]`. Take a project with a GitHub remote and a Linear binding. When Linear's listIssues fails with a non-auth error, so the tracker stays configured, the error appears under the GitHub group. The Linear group has no rows and no errors, so it shows 'No issues under these filters.'

[16] packages/client-runtime/src/issueList.ts:153 Linear (standalone tracker) scopes never become filter candidate scopes
IssueService.resolveProjectTracker returns the bound standalone tracker (Linear) and the git host binding for a project, so the list shows Linear issues. issueFilterScopes builds scopes only from the project's repositoryIdentity: `const scope = sourceControlClients.issueScope(identity); if (!identity || !kind || scope === null) continue;` and then matches a tracker by `String(t.tracker) === kind`. A Linear binding never produces a scope. Linear declares labels and assignees capabilities, supports `labels` and `assignee` list filters and serves team labels and members as candidates, yet its labels and assignees never reach the pickers. A project bound only to Linear with no supported git remote gives an empty scope list, so the pickers show no candidates.

[17] packages/client-runtime/src/state/issues.ts:57 Recovered scope's continuation error stays displayed after a successful retry
When a continuation for a scope fails, the server keeps its cursor (`if (cursor !== undefined) nextCursors[key] = cursor;`) and returns an error for the project. continueIssuePage merges it into page.errors. Load more again: the retry for that scope succeeds with `errors: []`, and mergeIssueListErrors returns `if (page.length === 0) return held;`, so the stale error stays. groupIssues still pushes it into group.errors and IssuesPage renders it next to the recovered rows until a new first page arrives.

[18] packages/client-runtime/src/state/issues.ts:58 Continuation error for one scope replaces another scope's error of the same project
resolveProjectTracker gives one project both a Linear and a GitHub binding. If GitHub fails on the first page (no cursor kept) and a later Load more for the Linear scope fails, the continuation error has the same projectId. `const replaced = new Set(page.map((error) => error.projectId)); return [...held.filter((error) => !replaced.has(error.projectId)), ...page];` drops the GitHub failure. IssueListProjectError carries only projectId, projectTitle and message, so the merge cannot tell the scopes apart.

[19] packages/client-runtime/src/state/issues.ts:229 Module-level `asked` map of issue listings is never pruned
`const asked = new Map<string, ReadonlyArray<IssueListTarget>>();` lives as long as the app, and `atom()` does `asked.set(key, targets)` for every distinct target set. The key is JSON of the input with query, labels, assignee, sort, state and host. Entries are never deleted. Each debounced search term or filter change on web or mobile adds one, and mobile's refreshIssueLists to refreshEnvironment iterates all of them, calling `family(key)` and checking liveness. Memory and per-write work grow without bound over a session.

[20] packages/issue-tracker-linear/src/server/LinearApi.graphql:87 Linear team list capped at the first 250 teams, so later teams cannot be bound
`query T3Viewer { ... teams(first: 250) { nodes { id key name } } }` requests no pageInfo, and LinearApi.ts maps it straight to `teams: data.teams.nodes`. probeCredential turns that into `scopes: data.teams.map(...)`, and IssueTrackerConnections returns `scopes: probe.scopes`. Both settings pickers (web IssueTrackerSettings `tracker.scopes.map(...)`, mobile IssueTrackerSection `...tracker.scopes.map(...)`) list only those scopes, so in a workspace with more than 250 teams the teams past the first page can never be picked to bind a project.

[21] packages/issue-tracker-linear/src/server/LinearIssueTracker.ts:391 Identifier search ignores the team prefix and matches the bound team's issue with the same number
listIssues parses the query with `/^(?:[A-Za-z][A-Za-z0-9]*-|#)?(\d+)$/`, which accepts any team prefix and keeps only the number, then adds `{ number: { eq: Number(reference[1]) } }` to an OR inside `team: { key: { eq: input.scope... } }`. Searching `OPS-12` in a project bound to ENG returns ENG-12, a different issue. The code comment says the search is meant to cover this team only: "`ENG-12`, `#12` or `12` asks for one issue of this team by number."

[22] packages/issue-tracker-linear/src/server/LinearIssueTracker.ts:408 Explicit assignee filter overwrites the assigned-to-me constraint
`...involvementFilter(input)` returns `{ assignee: { id: { eq: input.viewer } } }` for "assigned". A later spread, `...(input.assignee === undefined ? {} : { assignee: { id: { eq: input.assignee } } })`, writes the same `assignee` key and replaces it. The web IssuesPage sends both `involvement: search.who` and `assignee: search.assignee`, so with "Assigned to me" on and another person selected, the list shows that person's issues instead of the (empty) set matching both filters.

[23] packages/issue-tracker-linear/src/server/LinearIssueTracker.ts:438 getIssue does not check the issue's team, so another team's issue is reported as writable under the bound scope
getIssue only runs `requireIdentifier("getIssue", input.key)` and `linear.getIssue(identifier, ...)`, with no team check; only the write path's requireTeamIssue checks `issue.team.key !== team`. The MCP handler's key-only resolveTarget uses the project's own scope (`...scope, key: input.key, ... writable: true`), and IssueService.requireProject sets `writable = scope.toLowerCase() === own.scope.toLowerCase()`, so read_issue with key OPS-12 in an ENG project returns the OPS issue labelled scope ENG and writable. Later writes fail with the 'belongs to Linear team OPS' error, and linking persists scope ENG for OPS-12.

[24] packages/issue-tracker-linear/src/server/LinearIssueTracker.ts:529 Linear setReaction acts on any comment ID without checking it belongs to the team-verified issue
setReaction calls requireTeamIssue("setReaction", input), which checks only input.key against the bound team. It then builds `input.subjectId === undefined ? { issueId: issue.id } : { commentId: input.subjectId }` and calls linear.createReaction / listReactions + deleteReaction with that commentId. Nothing checks that the comment belongs to `issue`. Trigger: an issues.react RPC call with key = an issue in the bound team (e.g. ENG-1) and subjectId = the ID of a comment on another team's issue (OPS-5). Linear comment IDs are workspace-wide, so the reaction is added to or removed from a comment outside the project's bound scope. requireTeamIssue's doc says writes are "refused unless it sits in the bound team", and the GitHub adapter explicitly checks this case with IssueCommentScope ("Node ids are global: prove the comment belongs to this issue before writing."). The Linear adapter is new in this PR.

# Task

Produce the review with exactly one finding per distinct defect. A defect is one root cause: one code change fixes it. The author reads every finding, so the same root cause must not appear twice.

- Findings with the same root cause become one finding, even when they describe different triggers, symptoms, files or lines. Read the code to decide: when one change fixes both, merge them. Keep the location where the fix belongs, and list each symptom and the other locations in the body.
- A finding that describes several defects with different fixes becomes one finding per defect.
- Keep every defect. Do not drop a finding because it looks minor or because you doubt it; the verifiers already decided that. Do not add defects that are not in the list.

# Rules

1. The evaluation is frozen at 2026-11-16T18:09:18-08:00. Do not read the review comments, discussion or later commits of pull request #37814. Do not use content created after 2026-11-16T18:09:18-08:00.
2. Your full trace is published.

# Output

End your answer with one JSON code block, and nothing after it. List in `sources` the indexes of the confirmed findings each one comes from; every index appears at least once:

```json
{"findings": [{"file": "path", "line": 123, "title": "one line", "body": "the trigger, the wrong result, and the quoted line", "sources": [0, 3]}]}
```

````

## Turn 1

Thinking:

```
I'm checking for duplicate issues to merge. Items 4 and 5 share the same defect, where the Android menu ignores disabled state, so they become one. Items 9 and 10 have the same root cause, since resolveUrl can't parse Linear URLs. Item 12 overlaps with that root cause but also has a separate trigger from orphaned key-only links, and matching stored links before resolving the target would fix both.

I'm keeping item 12 separate from the 9/10 merge, since its fix of matching stored links before resolving the target is different and its second trigger is unique. I'm also weighing whether 15 and 18 should merge, since both come from the error carrying only a project ID, though they sit in different functions.

I'm keeping 17 and 18 apart, since one is stale errors left behind after a successful retry and the other is errors replaced across scopes by project ID, even though both sit in mergeIssueListErrors. The rest are standalone items.

I'm going to pin down the exact lines for the Android disabled-state fix in items 4 and 5, which I've already decided to merge, and check whether the disabled prop is at line 239 or 228.


```

**shell** (completed)

```sh
sed -n 215,244p apps/mobile/src/features/settings/components/IssueTrackerSection.tsx; sed -n 610,630p apps/server/src/issue/IssueService.ts
```

Output:

```
    const value = bound?.tracker === tracker.tracker ? bound.scope : UNBOUND;
    return (
      <Menu
        key={project.id}
        title={`${tracker.displayName} ${tracker.scopeNoun} for ${project.title}`}
        actions={[
          { id: UNBOUND, title: "Not bound", state: value === UNBOUND ? "on" : "off" },
          ...tracker.scopes.map((scope) => ({
            id: scope.key,
            title: `${scope.name} (${scope.key})`,
            state: scope.key === value ? ("on" as const) : ("off" as const),
          })),
        ]}
        onPressAction={({ nativeEvent }) => void change(project.id, nativeEvent.event)}
      >
        <SettingsRow
          icon="folder"
          label={project.title}
          valuePosition="trailing"
          value={
            value === UNBOUND
              ? "Not bound"
              : (tracker.scopes.find((scope) => scope.key === value)?.name ?? value)
          }
          disabled={props.disabled || binding === project.id}
        />
      </Menu>
    );
  });
}
    const { supported } = yield* listProjects({ projectId });
    const [own] = supported;
    if (own === undefined) {
      return yield* new IssueUnavailableError({ reason: "tracker-unsupported" });
    }
    return { projectId, tracker: own.tracker, host: own.host, scope: own.scope };
  });

  const resolveUrl: IssueService["Service"]["resolveUrl"] = Effect.fn("IssueService.resolveUrl")(
    function* (url, preferredProjectId) {
      const parsed = sourceControlDefinitions.parseIssueUrl(url);
      if (parsed === null) {
        return yield* new IssueOperationError({
          operation: "resolveUrl",
          reason: "not-found",
          detail: "This is not a recognised issue URL.",
        });
      }
      const { definition, link } = parsed;
      const { supported } = yield* listProjects({ host: link.host });
      const onTracker = supported.filter(

```

## Turn 2

Thinking:

```
I'm merging items 4 and 5, which are the same, and 9 and 10, which match too. Item 12 is a different fix from 9 and 10: unlink resolves the target first, so I need to match stored links before resolving, and I'll keep it separate and mention it. Item 11 is a standalone case where key-only picks, so it stays apart. Items 17 and 18 both sit in mergeIssueListErrors; 17 is the case where an empty page returns held and a stale error isn't cleared on success.

I'm keeping 17 and 18 apart, since they need different code changes even though both come from errors lacking scope identity. Item 15 also needs that identity on the tracker error, but its fix is grouping attribution, so it stays separate too. I'll settle the line for item 3 at 228 and the line for 4 and 5 at 239.


```

I merged the 25 confirmed findings into 23 distinct defects. Two pairs described the same bug:

- **[4] and [5]:** both are the Android binding menu ignoring the row's disabled/pending state. Passing the disabled state to the `Menu` and guarding `onPressAction` fixes both.
- **[9] and [10]:** both are `resolveUrl` having no Linear URL parser. Adding one fixes both.

I kept these separate even though they touch the same code, because each needs its own change:

- **[12] vs [9]/[10]:** `unlink_issue` resolves the target before it looks at the stored links. A Linear URL parser fixes only the first trigger. Matching the thread's stored links first fixes both triggers.
- **[11] vs [9]/[10]:** key-only targets always picking the standalone tracker is a missing tracker/scope field in the tool input. It has nothing to do with URL parsing.
- **[15], [17] and [18]:** all three trace back to `IssueListProjectError` carrying only a project ID. They break in different places, though: the grouping in `groupIssues`, the "empty page keeps old errors" early return, and the merge by project ID. Each needs its own edit.

```json
{"findings": [
{"file": "apps/mobile/src/features/issues/IssueCommentComposer.tsx", "line": 85, "title": "Two quick sends can post the same comment twice", "body": "send() checks only the render-time `canSend` (`if (!canSend) return;`) and then awaits `editorRef.current?.flushPendingInput()`, which on iOS is a native `readState()` round trip. Nothing marks a send as in flight before that await, and the parent's `setBusy(kind)` runs only later inside `run()`. A second tap on Send, or a Return-key submit, during that window uses the same render's closures and passes `canSend`. It then reaches `submitComment`, whose `if (busy !== null) return false;` still sees the stale `busy === null`, so `postComment` runs twice with the same body. ThreadComposer (`inFlightThreadIdsRef`) and IssueEditScreen (an `inFlight` ref) set a ref before the flush to prevent this. Fix: add a synchronous in-flight ref guard before awaiting the flush.", "sources": [0]},
{"file": "apps/mobile/src/features/issues/IssueCommentComposer.tsx", "line": 165, "title": "Pasting copied T3 context or a thread link into an issue comment inserts nothing", "body": "On iOS, T3ComposerEditorView.paste intercepts a clipboard holding a T3 context fragment or a single thread link (`onPasteContext?(context); return`) and skips `super.paste`, so the native text is unchanged and JS must do the insert. ComposerEditor always wires `onPasteContext={(clipboard) => void pasteContext(clipboard)}`, but pasteContext starts with `if (!draftKey || ...) return;`. IssueCommentComposer renders `<ComposerEditor ref={editorRef} multiline value={draft} ...>` with no draftKey, so the paste is silently dropped: neither the clipboard text nor the context reaches the comment.", "sources": [1]},
{"file": "apps/mobile/src/features/issues/IssueRouteScreen.tsx", "line": 199, "title": "Mobile issue page shows Linear user IDs instead of names", "body": "The Linear adapter maps actors as `login: user.id, name: user.displayName ?? user.name`. The mobile issue page renders `{issue.author?.login ?? \"Unknown author\"}` (line 199), `{actor.login}` for assignees (line 237), `{comment.author?.login ?? \"Unknown author\"}` (line 315) and `{event.actor?.login ?? \"Someone\"}` (line 337). On a Linear issue, every author, assignee, commenter and event actor appears as an opaque Linear user ID. Fix: show `name ?? login`, as the mobile list's assignee chip already does.", "sources": [2]},
{"file": "apps/mobile/src/features/settings/components/IssueTrackerSection.tsx", "line": 228, "title": "Selecting the already-selected 'Not bound' deletes a binding to a different tracker", "body": "For a project bound to another standalone tracker, `const value = bound?.tracker === tracker.tracker ? bound.scope : UNBOUND;` shows this tracker's row as Not bound. The mobile Menu fires `onPressAction` even for the item already marked on. `change` then sends `binding: scope === UNBOUND ? null : ...`, and the repository runs `DELETE FROM issue_tracker_bindings WHERE project_id = ${input.projectId}` without checking the tracker, so the other tracker's binding is removed. The comment above says 'A project bound to another tracker keeps that binding'. Web avoids this because Select does not fire onValueChange for the current value. Fix: make choosing the current value a no-op, or only clear a binding that belongs to this tracker.", "sources": [3]},
{"file": "apps/mobile/src/features/settings/components/IssueTrackerSection.tsx", "line": 239, "title": "Android binding menu ignores the disabled/pending state, so read-only or in-flight rows can still dispatch bindProject", "body": "IssueTrackerProjectRows passes `disabled={props.disabled || binding === project.id}` only to the SettingsRow child, while `onPressAction={({ nativeEvent }) => void change(project.id, nativeEvent.event)}` (line 228) runs unconditionally. On Android, Menu renders AndroidAnchoredMenu, which wraps children in its own `<Pressable ... onPress={open}><View pointerEvents=\"none\">{props.children}</View></Pressable>` and has no disabled prop, and Menu never receives one. A read-only session (`disabled = !canWrite || !canEdit`) can still open the menu and send bindProject (the server rejects unauthorized writes), and a row whose bind is still pending can send a second binding change. Fix: pass the disabled state to Menu/AndroidAnchoredMenu, or guard `change`.", "sources": [4, 5]},
{"file": "apps/mobile/src/features/settings/components/SourceControlProvidersSection.tsx", "line": 102, "title": "Offer switches and host forms ignore the managed-policy lock", "body": "The removed 'Project sources' switches used `disabled={disabledFor(\"offeredSourceControlProviders\")}`, which includes `managed(key) !== undefined` (managedSettingReason: \"the server refuses the whole write then\"). The new toggle uses `const disabled = props.disabled || !canUpdate;` with no managed-policy check. When a managed policy locks offeredSourceControlProviders, the switch stays enabled, the user flips it, and the server refuses the write with no 'Managed by <org>' explanation. The same applies to the new token and host-field forms for sourceControlHosts.", "sources": [6]},
{"file": "apps/mobile/src/features/settings/components/SourceControlSignInSection.tsx", "line": 85, "title": "App sign-in/sign-out does not refresh source-control discovery, leaving stale auth status", "body": "After signing in with T3 Code for GitHub via AppSignInRow, `const finished = await wait({ environmentId, input });` only clears local pending state, and `signOut` only calls `updateSettings`. Neither refreshes `sourceControlEnvironment.discovery`, yet the server's discovery result depends on sign-in (`const signedIn = appSignIn.enabled && !savedToken && (settings.signIns[\"github.com\"] ?? \"\").trim() !== \"\"`). The new provider page summary (`sourceControlProviderSummary(item)`) and the list row's ready dot keep showing e.g. 'Not authenticated on this server…' while the row itself says 'Signed in'. Token and host-field saves pass `onSaved={discovery.refresh}`; the app sign-in path needs the same.", "sources": [7]},
{"file": "apps/server/src/issue/IssueService.ts", "line": 354, "title": "Viewer lookup cached per host from the first checkout gates listing for every scope on that host", "body": "`if (viewerRequests.has(project.host)) continue;` keeps one `getViewer({ cwd: project.project.workspaceRoot, host })` per host, from the first checkout, and every scope's listIssues runs through `viewerRequests.get(project.host)!.pipe(Effect.flatMap(...))`, even when involvement is 'all'. If that first checkout's viewer lookup fails, every scope on the host fails. Azure DevOps getViewer runs `az devops invoke --detect true` from the cwd, so it resolves against the first checkout's organization (e.g. two orgs on dev.azure.com with only one logged in). Fix: skip the viewer when involvement is 'all', and key or isolate lookups per checkout or scope.", "sources": [8]},
{"file": "apps/server/src/issue/IssueService.ts", "line": 620, "title": "resolveUrl cannot parse Linear issue URLs, so URLs from list_issues are rejected by the issue tools", "body": "For a project bound to Linear, list_issues and create_issue return `url: issue.url` (a linear.app URL), and the tool schema calls url \"Preferred when you have it.\" resolveTarget then calls `issues.resolveUrl(input.url, preferred)`, which only does `const parsed = sourceControlDefinitions.parseIssueUrl(url);`. That covers only the built-in git hosts (GitHub, GitLab, Forgejo, Bitbucket, Azure DevOps). Linear is a standalone tracker with no URL parser, so read_issue, comment_on_issue, set_issue_state, link_issue and unlink_issue fail with 'This is not a recognised issue URL.' A URL the toolkit handed out cannot reach the same issue. Fix: let standalone trackers parse their own issue URLs in resolveUrl.", "sources": [9, 10]},
{"file": "apps/server/src/mcp/toolkits/issues/handlers.ts", "line": 113, "title": "Key-only MCP issue operations always pick the standalone (Linear) tracker for a dual-bound project", "body": "For a project with a Linear binding and a GitHub remote, `resolveProjectTracker` puts the standalone binding first, and list_issues returns entries from both trackers. A key-only target runs `const scope = yield* requireProjectScope(input.projectId);`, and `projectScope` takes `const [own] = supported;`, which is the Linear binding. The input schema (url/key/projectId) has no tracker or scope field. So read_issue / comment_on_issue / set_issue_state / link_issue with key `123` from a GitHub entry builds a Linear ref: it fails because `123` is not an `ENG-123` identifier, or a matching key hits a different issue. Fix: let key targets name the tracker/scope that list_issues returned.", "sources": [11]},
{"file": "apps/server/src/mcp/toolkits/issues/handlers.ts", "line": 282, "title": "unlink_issue resolves the target before matching stored links, so Linear or orphaned links cannot be unlinked", "body": "unlink_issue always runs `const target = yield* resolveTarget({...input, projectId: input.projectId ?? thread.projectId})` before it checks thread.issues. Trigger 1: passing a Linear link's url (as returned by list_thread_issues) fails in resolveUrl with 'This is not a recognised issue URL.' Trigger 2: after the user disconnects Linear (`bindings.removeTracker`), a key-only call resolves through projectScope to the git host, so threadIssueKeysEqual never matches and the tool returns wasLinked:false, or errors when no tracker is left. The stored link already has tracker, host, scope and key, which is enough to unlink. Fix: match the input against the thread's stored links before resolving through a live tracker.", "sources": [12]},
{"file": "apps/server/src/persistence/IssueTrackerBindings.ts", "line": 78, "title": "Issue tracker bindings outlive deleted projects and inflate the 'projects linked' count", "body": "Rows in issue_tracker_bindings are deleted only by `set` with a null binding or by `removeTracker` (`DELETE FROM issue_tracker_bindings WHERE tracker = ${tracker}`). Nothing removes a row when project.delete deletes a project. IssueTrackerConnections.list returns every row, and issueTrackerSummary counts them all: `Object.values(bindings).filter((binding) => binding.tracker === tracker.tracker).length`. Bind two projects to Linear and delete one: web and mobile settings still say 'Connected as X · 2 projects linked'.", "sources": [13]},
{"file": "apps/web/src/components/issue/IssuesPage.tsx", "line": 384, "title": "Issues page hides one environment's failure when another environment answered", "body": "The merged list keeps the first environment failure in `error` ('the others may still have answered'), and a failed environment adds no answer. IssuesPage shows it only under `noneAnswered && list.error ? (<PullRequestsUnavailableState ...`, and nothing else renders list.error. With two environments where one listing fails outright and the other succeeds, only the working environment's rows appear, with no sign the other is missing. The Pull Requests page shows a `listError && shownCount > 0` banner for this case.", "sources": [14]},
{"file": "packages/client-runtime/src/issueList.ts", "line": 122, "title": "Standalone tracker list errors are attributed to the project's git-host group", "body": "IssueListProjectError carries only projectId, projectTitle and message, so groupIssues places it by the project's repository identity: `(host ? byTracker.get(`${kind} ${host.toLowerCase()}`) : undefined) ?? [...byTracker.values()][0]`. For a project with a GitHub remote and a Linear binding, a non-auth Linear listIssues failure (tracker stays configured) appears under the GitHub group, while the Linear group has no rows or errors and shows 'No issues under these filters.' Fix: carry the tracker/host on the error and group by it.", "sources": [15]},
{"file": "packages/client-runtime/src/issueList.ts", "line": 153, "title": "Linear (standalone tracker) scopes never become filter candidate scopes", "body": "IssueService.resolveProjectTracker returns the bound standalone tracker (Linear) as well as the git host, so the list shows Linear issues. issueFilterScopes, however, builds scopes only from the project's repositoryIdentity: `const scope = sourceControlClients.issueScope(identity); if (!identity || !kind || scope === null) continue;`, then matches by `String(t.tracker) === kind`. A Linear binding never yields a scope. Linear declares label and assignee capabilities and serves team labels and members as candidates, but they never reach the pickers. A project bound only to Linear with no supported git remote has no scopes at all, so the pickers are empty.", "sources": [16]},
{"file": "packages/client-runtime/src/state/issues.ts", "line": 57, "title": "Recovered scope's continuation error stays displayed after a successful retry", "body": "When a scope's continuation fails, the server keeps its cursor (`if (cursor !== undefined) nextCursors[key] = cursor;`) and returns an error for the project, which continueIssuePage merges into page.errors. On the next Load more the retry succeeds with `errors: []`, but mergeIssueListErrors does `if (page.length === 0) return held;`, so the stale error is kept. groupIssues still pushes it into group.errors, and IssuesPage shows it next to the recovered rows until a new first page arrives. Fix: clear held errors for the scopes that were retried.", "sources": [17]},
{"file": "packages/client-runtime/src/state/issues.ts", "line": 58, "title": "Continuation error for one scope replaces another scope's error of the same project", "body": "One project can have both a Linear and a GitHub binding. If GitHub fails on the first page (no cursor kept) and a later Load more for the Linear scope fails, both errors have the same projectId, and `const replaced = new Set(page.map((error) => error.projectId)); return [...held.filter((error) => !replaced.has(error.projectId)), ...page];` drops the GitHub failure. IssueListProjectError carries only projectId, projectTitle and message, so the merge cannot tell the scopes apart. Fix: key the merge by scope, not only by project.", "sources": [18]},
{"file": "packages/client-runtime/src/state/issues.ts", "line": 229, "title": "Module-level `asked` map of issue listings is never pruned", "body": "`const asked = new Map<string, ReadonlyArray<IssueListTarget>>();` lives for the whole app session, and `atom()` does `asked.set(key, targets)` for every distinct key (JSON of query, labels, assignee, sort, state, host). Entries are never deleted, so every debounced search term or filter change on web or mobile adds one. Mobile's refreshIssueLists → refreshEnvironment walks all of them, calling `family(key)` and checking liveness. Memory and per-write work grow without bound over a session.", "sources": [19]},
{"file": "packages/issue-tracker-linear/src/server/LinearApi.graphql", "line": 87, "title": "Linear team list capped at the first 250 teams, so later teams cannot be bound", "body": "`query T3Viewer { ... teams(first: 250) { nodes { id key name } } }` requests no pageInfo, and LinearApi.ts maps it straight to `teams: data.teams.nodes`. probeCredential turns that into `scopes: data.teams.map(...)`, and IssueTrackerConnections returns `scopes: probe.scopes`. The web (`tracker.scopes.map(...)`) and mobile (`...tracker.scopes.map(...)`) settings pickers list only those, so in a workspace with more than 250 teams the rest can never be bound to a project. Fix: paginate the team list.", "sources": [20]},
{"file": "packages/issue-tracker-linear/src/server/LinearIssueTracker.ts", "line": 391, "title": "Identifier search ignores the team prefix and matches the bound team's issue with the same number", "body": "listIssues parses the query with `/^(?:[A-Za-z][A-Za-z0-9]*-|#)?(\\d+)$/`, which accepts any team prefix and keeps only the number, then adds `{ number: { eq: Number(reference[1]) } }` inside `team: { key: { eq: input.scope... } }`. Searching `OPS-12` in a project bound to ENG returns ENG-12, a different issue. The code comment says only \"`ENG-12`, `#12` or `12`\" for this team should match. Fix: match by number only when the prefix is absent or equals the bound team key.", "sources": [21]},
{"file": "packages/issue-tracker-linear/src/server/LinearIssueTracker.ts", "line": 408, "title": "Explicit assignee filter overwrites the assigned-to-me constraint", "body": "`...involvementFilter(input)` returns `{ assignee: { id: { eq: input.viewer } } }` for \"assigned\", and the later spread `...(input.assignee === undefined ? {} : { assignee: { id: { eq: input.assignee } } })` writes the same `assignee` key and replaces it. Web IssuesPage sends both `involvement: search.who` and `assignee: search.assignee`, so with \"Assigned to me\" on and another person selected, the list shows that person's issues instead of the empty intersection. Fix: combine the two constraints (e.g. with `and`) instead of letting one overwrite the other.", "sources": [22]},
{"file": "packages/issue-tracker-linear/src/server/LinearIssueTracker.ts", "line": 438, "title": "getIssue does not check the issue's team, so another team's issue is reported as writable under the bound scope", "body": "getIssue only runs `requireIdentifier(\"getIssue\", input.key)` and `linear.getIssue(identifier, ...)`; only the write path's requireTeamIssue checks `issue.team.key !== team`. The MCP key-only resolveTarget uses the project's own scope (`...scope, key: input.key, ... writable: true`), and IssueService.requireProject sets `writable = scope.toLowerCase() === own.scope.toLowerCase()`. So read_issue with key OPS-12 in an ENG project returns the OPS issue labelled scope ENG and writable. Later writes then fail with 'belongs to Linear team OPS', and link_issue stores scope ENG for OPS-12. Fix: apply the team check, or report the issue's real team, in getIssue.", "sources": [23]},
{"file": "packages/issue-tracker-linear/src/server/LinearIssueTracker.ts", "line": 529, "title": "Linear setReaction acts on any comment ID without checking it belongs to the team-verified issue", "body": "setReaction calls requireTeamIssue(\"setReaction\", input), which checks only input.key against the bound team, then builds `input.subjectId === undefined ? { issueId: issue.id } : { commentId: input.subjectId }` and calls createReaction or listReactions + deleteReaction. Nothing checks that the comment belongs to `issue`. An issues.react call with key ENG-1 and subjectId set to a comment on OPS-5 adds or removes a reaction outside the bound team, since Linear comment IDs are workspace-wide. The GitHub adapter guards this case with IssueCommentScope (\"Node ids are global: prove the comment belongs to this issue before writing.\"). Fix: verify the comment's issue before reacting.", "sources": [24]}
]}
```
