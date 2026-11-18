# Session 5: sweep

Model: anthropic/claude-opus-5-5 (high). Time: 3.8 min. Tokens: 68 input, 1721855 cached, 17757 output.

## Prompt

````markdown
You are the last reviewer of pull request #37508 in pingdotgg/t3code. Other reviewers already went through the change; their candidates are listed below. Your job is the gaps: find the defects that are not on that list. Another reviewer verifies every candidate afterwards, so a wrong candidate costs nothing and a missed bug is the expensive mistake. Return every candidate with a nameable failure scenario, even when you are unsure.

# Pull request

fix(mobile): keep turn and connection status from shifting the composer area

On mobile, every turn put a "Working 12s" pill above the composer. Its row was reserved as soon as a message was sent, and released when the turn ended, so the feed's bottom padding grew and shrank by about 50pt on every turn. That was the most common reason the composer area shifted.

While a run works, the feed now shows a "Working for 12s" row in the slot where the turn's "Worked for …" fold lands once the run settles: right after the run's prompt. The live row uses the fold's key and height, so at the end of the turn its label changes in place. The `working` floating status is removed, and so is the row that a sent message reserved for it. The pill row now only appears for statuses that need it: queue, subagents, previews, stop, lifecycle, goal, compacting, and connection.

Notes:
- Zen visibility never folds, so it keeps only its existing Thinking row; a live row there would vanish at the end of every turn.
- A turn with nothing to fold (a bare answer) still loses its row when it settles, as the pill did before.
- In long turns the timer scrolls away with the top of the turn; the live Thinking row at the end of the feed stays visible.

Verified on an iOS 27.2 iPhone 17 Pro simulator with the `Replay (dev)` showcase scenario, the same turn on `main` and on this branch.

![before: pill above the composer · after: live row under the prompt · settled: same slot shows Worked for](https://gh-file-drop-api-prod-mi5fy3sowv63ufte.pinglabs.workers.dev/f/ee8ef063cdb1b4dc/working-ba.png)

Before: https://gh-file-drop-api-prod-mi5fy3sowv63ufte.pinglabs.workers.dev/f/5e3926025b7895fa/before-working-sm.mp4

After: https://gh-file-drop-api-prod-mi5fy3sowv63ufte.pinglabs.workers.dev/f/b77583c05182478a/after-working-sm.mp4

Done with Claude Opus 5.5 in Claude Code via T3 Code.

🤖 Generated with [Claude Code](https://claude.com/claude-code)

# Repository

The working directory is pingdotgg/t3code at commit 9e92d8e0008d0b4615bd7b04b423876d6d459819, the head of this pull request. The branch `main` is at 39e269a37c13e9cef890804609046cfe5f3e7c4e, where the pull request starts. The changes to review are `git diff main...HEAD`, shown under "Diff" below. You can read any file, run commands and tests, read the git history and use the web. GitHub and its mirrors are blocked. `rg` (ripgrep) is installed. Dependencies are installed: when a suspicion can be tested, write a few lines under `/tmp/hunt` or a small test beside the code and run it with the repository's test runner, then delete what you added.

# Diff

```diff
diff --git a/apps/mobile/src/features/threads/ThreadDetailScreen.tsx b/apps/mobile/src/features/threads/ThreadDetailScreen.tsx
index 25b8894cc..334814a00 100644
--- a/apps/mobile/src/features/threads/ThreadDetailScreen.tsx
+++ b/apps/mobile/src/features/threads/ThreadDetailScreen.tsx
@@ -810,13 +810,6 @@ function ThreadDetailBody(
     if (props.isCompacting && contentPresentationKind === "ready") {
       return { kind: "compacting" };
     }
-    if (props.activeWorkStartedAt !== null && contentPresentationKind === "ready") {
-      return {
-        kind: "working",
-        environmentId: props.environmentId,
-        startedAt: props.activeWorkStartedAt,
-      };
-    }
     if (pendingBackgroundWork !== null && contentPresentationKind === "ready") {
       return {
         kind: "background",
@@ -882,23 +875,13 @@ function ThreadDetailBody(
     return null;
   })();
   const showWorkingControl = floatingStatus !== null;
-  // A pending message holds the pill's row for its Starting/Working pill. Worktree setup reports
-  // progress in the feed instead, so holding the row there only leaves a gap that later closes.
-  const worktreeSetupInFeed =
-    props.worktreeSetup?.snapshot.phase === "running" ||
-    (props.creationState?.kind === "preparing" && props.creationState.preparingWorktree);
   const showFloatingStatus =
     showWorkingControl ||
     queuedCount > 0 ||
     agentsSegment !== null ||
     devicePreviews.length > 0 ||
     browserTabs.tabs.length > 0 ||
-    props.connectionStateLabel !== "connected" ||
-    (!worktreeSetupInFeed &&
-      (props.queuedMessages.length > 0 ||
-        props.selectedThreadFeed.some(
-          (entry) => "acknowledged" in entry && entry.acknowledged === true,
-        )));
+    props.connectionStateLabel !== "connected";
   const selectedThreadFeed = props.selectedThreadFeed;
   // A palette message result opens the thread at that message: earlier
   // history loads until the message is in the feed, which then scrolls to it.
@@ -1603,8 +1586,7 @@ function ThreadDetailBody(
                     status={floatingStatus}
                     extensionStatus={
                       floatingStatus !== null &&
-                      (floatingStatus.kind === "working" ||
-                        floatingStatus.kind === "compacting" ||
+                      (floatingStatus.kind === "compacting" ||
                         floatingStatus.kind === "background" ||
                         floatingStatus.kind === "goal" ||
                         floatingStatus.kind === "lifecycle")
diff --git a/apps/mobile/src/features/threads/ThreadFeed.tsx b/apps/mobile/src/features/threads/ThreadFeed.tsx
index 2a173816d..61de6d2de 100644
--- a/apps/mobile/src/features/threads/ThreadFeed.tsx
+++ b/apps/mobile/src/features/threads/ThreadFeed.tsx
@@ -1,7 +1,10 @@
+import { toServerClock } from "@t3tools/client-runtime/clock";
+import { formatDuration } from "@t3tools/shared/orchestrationTiming";
 import { Button } from "../../components/ui/Button";
 import * as Dialog from "../../components/ui/Dialog";
 import { useOpenPullRequest } from "../../native/useOpenPullRequest";
 import { useWorkspaceSettledContentWidth } from "../layout/workspace-content-width";
+import { useVisibleSecondClock } from "./use-visible-second-clock";
 import {
   ThreadMarkdownVideo,
   ThreadMediaRetainContext,
@@ -1644,6 +1647,29 @@ function compactionLabel(label: string, title: string | undefined) {
     : label;
 }
 
+function RunFoldWorking(props: {
+  environmentId: EnvironmentId;
+  startedAt: string;
+  rowSizing: ReturnType<typeof deriveThreadWorkLogSizing>;
+}) {
+  const nowMs = toServerClock(props.environmentId, useVisibleSecondClock(true));
+  const seconds = Math.floor((nowMs - Date.parse(props.startedAt)) / 1_000);
+  return (
+    <View
+      className="min-h-11 min-w-0 flex-1 flex-row items-center"
+      style={{ minHeight: Math.max(TURN_FOLD_HEIGHT - 3.5, props.rowSizing.estimatedRowHeight) }}
+    >
+      <Text
+        key={props.rowSizing.textSizeKey}
+        numberOfLines={1}
+        className="shrink font-t3-medium text-sm tabular-nums text-foreground-muted"
+      >
+        Working for {seconds > 0 ? formatDuration(seconds * 1_000) : "0s"}
+      </Text>
+    </View>
+  );
+}
+
 function RunFoldButton({
   entry,
   environmentId,
@@ -1804,15 +1830,23 @@ function renderFeedEntry(
   if (entry.type === "run-fold") {
     return (
       <View className="mb-1 flex-row items-center border-b border-border-subtle px-2">
-        <RunFoldButton
-          key={entry.id}
-          entry={entry}
-          environmentId={props.environmentId}
-          threadId={props.threadId}
-          onToggle={props.onToggleTurnFold}
-          rowSizing={props.workRowSizing}
-          iconColor={iconSubtleColor}
-        />
+        {entry.workingSince ? (
+          <RunFoldWorking
+            environmentId={props.environmentId}
+            startedAt={entry.workingSince}
+            rowSizing={props.workRowSizing}
+          />
+        ) : (
+          <RunFoldButton
+            key={entry.id}
+            entry={entry}
+            environmentId={props.environmentId}
+            threadId={props.threadId}
+            onToggle={props.onToggleTurnFold}
+            rowSizing={props.workRowSizing}
+            iconColor={iconSubtleColor}
+          />
+        )}
         {entry.checkpointSummary ? (
           <TurnDiffStat
             checkpoint={entry.checkpointSummary}
diff --git a/apps/mobile/src/features/threads/floating-working-control.tsx b/apps/mobile/src/features/threads/floating-working-control.tsx
index 0f83743f9..c7f011fc2 100644
--- a/apps/mobile/src/features/threads/floating-working-control.tsx
+++ b/apps/mobile/src/features/threads/floating-working-control.tsx
@@ -1,16 +1,7 @@
-import { toServerClock } from "@t3tools/client-runtime/clock";
 import type { SubagentPillSegment } from "@t3tools/client-runtime/state/thread-subagents";
-import type { EnvironmentId } from "@t3tools/contracts";
-import { formatDuration } from "@t3tools/shared/orchestrationTiming";
 import { GlassContainer, GlassView } from "expo-glass-effect";
 import { type ReactNode, useEffect, useRef, useState } from "react";
-import {
-  type LayoutChangeEvent,
-  Pressable,
-  Text as SystemText,
-  useWindowDimensions,
-  View,
-} from "react-native";
+import { type LayoutChangeEvent, Pressable, useWindowDimensions, View } from "react-native";
 import Animated, {
   Easing,
   FadeIn,
@@ -33,7 +24,6 @@ import { BrowserPreviewButton } from "../browser/browser-preview-button";
 import { DevicePreviewButton } from "../devices/device-preview-button";
 import type { FloatingWorkingStatus } from "./floating-working-status";
 import { ShimmeringWorkContent } from "./thread-work-log";
-import { useVisibleSecondClock } from "./use-visible-second-clock";
 
 const CONTROL_HEIGHT = 38.5;
 const CONTROL_GAP = 8;
@@ -199,9 +189,7 @@ export function FloatingWorkingControl(props: {
         >
           <FloatingStatusLabel
             key={
-              props.status.kind === "working" ||
-              props.status.kind === "compacting" ||
-              props.status.kind === "extension"
+              props.status.kind === "compacting" || props.status.kind === "extension"
                 ? props.status.kind
                 : `${props.status.kind}:${props.status.label}`
             }
@@ -557,39 +545,29 @@ function FloatingStatusLabel(props: {
       </StatusLabelRow>
     );
   }
-  if (props.status.kind === "preparing") {
-    return (
-      <StatusLabelRow
-        key="preparing"
-        accessibilityLabel={props.status.label}
-        className="gap-1.5"
-        onLayout={props.onLayout}
-      >
-        <SymbolView
-          name="arrow.triangle.branch"
-          size={13}
-          tintColorClassName="accent-foreground"
-          type="monochrome"
-        />
-        <ShimmeringWorkContent
-          className="flex-none"
-          textClassName="font-t3-medium"
-          compact
-          icon="arrow.triangle.branch"
-          iconSubtleColor="transparent"
-          label={props.status.label}
-          showIcon={false}
-        />
-      </StatusLabelRow>
-    );
-  }
   return (
-    <WorkingDuration
-      key="working"
-      environmentId={props.status.environmentId}
-      startedAt={props.status.startedAt}
+    <StatusLabelRow
+      key="preparing"
+      accessibilityLabel={props.status.label}
+      className="gap-1.5"
       onLayout={props.onLayout}
-    />
+    >
+      <SymbolView
+        name="arrow.triangle.branch"
+        size={13}
+        tintColorClassName="accent-foreground"
+        type="monochrome"
+      />
+      <ShimmeringWorkContent
+        className="flex-none"
+        textClassName="font-t3-medium"
+        compact
+        icon="arrow.triangle.branch"
+        iconSubtleColor="transparent"
+        label={props.status.label}
+        showIcon={false}
+      />
+    </StatusLabelRow>
   );
 }
 
@@ -629,53 +607,6 @@ function StatusLabelRow(props: {
   );
 }
 
-function WorkingDuration(props: {
-  readonly environmentId: EnvironmentId;
-  readonly startedAt: string;
-  readonly onLayout: (event: LayoutChangeEvent) => void;
-}) {
-  return (
-    <StatusLabelRow onLayout={props.onLayout}>
-      <WorkingTimer environmentId={props.environmentId} startedAt={props.startedAt} />
-    </StatusLabelRow>
-  );
-}
-
-function WorkingTimer(props: {
-  readonly environmentId: EnvironmentId;
-  readonly startedAt: string;
-}) {
-  const nowMs = useVisibleSecondClock(true);
-  return (
-    <SystemText
-      className="shrink text-xs text-foreground"
-      numberOfLines={1}
-      style={{ fontVariant: ["tabular-nums"], fontWeight: "500" }}
-    >
-      Working {formatWorkingDuration(props.startedAt, toServerClock(props.environmentId, nowMs))}
-    </SystemText>
-  );
-}
-
-function formatWorkingDuration(startedAt: string, nowMs: number): string {
-  const startedAtMs = Date.parse(startedAt);
-  if (!Number.isFinite(startedAtMs) || nowMs <= startedAtMs) {
-    return "0s";
-  }
-
-  const totalSeconds = Math.floor((nowMs - startedAtMs) / 1_000);
-  if (totalSeconds < 60) {
-    return `${totalSeconds}s`;
-  }
-  if (totalSeconds >= 3_600) {
-    return formatDuration(totalSeconds * 1_000);
-  }
-
-  const minutes = Math.floor(totalSeconds / 60);
-  const seconds = String(totalSeconds % 60).padStart(2, "0");
-  return `${minutes}m ${seconds}s`;
-}
-
 function ScrollToEndButton(props: { readonly disabled?: boolean; readonly onPress: () => void }) {
   return (
     <ControlPill
diff --git a/apps/mobile/src/features/threads/floating-working-status.ts b/apps/mobile/src/features/threads/floating-working-status.ts
index 941a875c9..57bb168a3 100644
--- a/apps/mobile/src/features/threads/floating-working-status.ts
+++ b/apps/mobile/src/features/threads/floating-working-status.ts
@@ -1,5 +1,4 @@
 import type { EnvironmentConnectionPhase } from "@t3tools/client-runtime/connection";
-import type { EnvironmentId } from "@t3tools/contracts";
 
 export interface FloatingStatusAction {
   readonly label: string;
@@ -9,7 +8,6 @@ export interface FloatingStatusAction {
 }
 
 export type FloatingWorkingStatus =
-  | { readonly kind: "working"; readonly environmentId: EnvironmentId; readonly startedAt: string }
   | { readonly kind: "compacting" }
   | {
       readonly kind: "child-input";
diff --git a/apps/mobile/src/lib/threadActivity.test.ts b/apps/mobile/src/lib/threadActivity.test.ts
index cfc228a98..0c77a77c1 100644
--- a/apps/mobile/src/lib/threadActivity.test.ts
+++ b/apps/mobile/src/lib/threadActivity.test.ts
@@ -1443,8 +1443,8 @@ describe("buildThreadFeed", () => {
         new Set(),
         new Set(),
         startedAt,
-      ),
-    ).toEqual([]);
+      ).map((row) => row.type),
+    ).toEqual(["run-fold"]);
   });
   it("hides tool calls or everything but the final answer", () => {
     const at = (second: number) => `2026-06-20T00:00:${String(second).padStart(2, "0")}.000Z`;
@@ -1794,8 +1794,9 @@ describe("subagent continued by a later turn", () => {
   ];
 
   it("keeps each turn's fold between its own prompt and answer", () => {
+    const feed = buildThreadFeed(items.map((entry, index) => projected(entry, index)));
     const presented = deriveThreadFeedPresentation(
-      buildThreadFeed(items.map((entry, index) => projected(entry, index))),
+      feed,
       { runId: run2, status: "completed", startedAt: at(30), completedAt: at(41) },
       new Set(),
     );
@@ -1807,6 +1808,22 @@ describe("subagent continued by a later turn", () => {
       `run-fold:${run2}`,
       "closing-2",
     ]);
+
+    // While the run works, its fold row already holds that slot with a live timer.
+    const live = deriveThreadFeedPresentation(
+      feed,
+      { runId: run2, status: "running", startedAt: at(30), completedAt: null },
+      new Set(),
+      new Set(),
+      at(30),
+    );
+    expect(live.slice(3, 6).map((entry) => entry.id)).toEqual([
+      "prompt-2",
+      `run-fold:${run2}`,
+      expect.not.stringMatching(/^run-fold:/),
+    ]);
+    expect(live[4]).toMatchObject({ workingSince: at(30) });
+    expect(live.filter((entry) => entry.type === "run-fold")).toHaveLength(2);
   });
 });
 
diff --git a/apps/mobile/src/lib/threadActivity.ts b/apps/mobile/src/lib/threadActivity.ts
index ed85709f3..917678d44 100644
--- a/apps/mobile/src/lib/threadActivity.ts
+++ b/apps/mobile/src/lib/threadActivity.ts
@@ -248,6 +248,8 @@ type ThreadFeedEntryContent =
   | {
       readonly type: "run-fold";
       readonly deferredWorkItemIds?: ReadonlyArray<string>;
+      /** Set while the run works: the row shows a live timer and does not toggle. */
+      readonly workingSince?: string;
       readonly id: string;
       readonly createdAt: string;
       readonly runId: RunId;
@@ -1725,9 +1727,34 @@ export function deriveThreadFeedPresentation(
       for (const entryId of fold.hiddenEntryIds) collapsedEntryIds.add(entryId);
     }
   }
+  // The working run's fold row shows its live timer where "Worked for" lands once it settles.
+  // Zen never folds, so it keeps only the Thinking row.
+  const liveFold =
+    !zen &&
+    isWorking &&
+    activeWorkStartedAt !== null &&
+    activeRunId !== null &&
+    !compactionCommandRunIds.has(activeRunId)
+      ? liveRunFoldRow(activeRunId, activeWorkStartedAt)
+      : null;
+  let liveFoldPlaced = false;
+  // Earlier turns can hold the run's own items (a subagent it continued), so wait for its prompt.
+  let liveFoldReady =
+    liveFold !== null &&
+    !sourceFeed.some(
+      (entry) => isUserMessageEntry(entry) && feedEntryRunId(entry) === liveFold.runId,
+    );
   for (let sourceIndex = 0; sourceIndex < sourceFeed.length; sourceIndex += 1) {
     const entry = sourceFeed[sourceIndex]!;
     const feedIndex = retainedFeedIndices[sourceIndex]!;
+    if (liveFold !== null && !liveFoldPlaced && feedEntryRunId(entry) === liveFold.runId) {
+      if (isUserMessageEntry(entry)) {
+        liveFoldReady = true;
+      } else if (liveFoldReady) {
+        result.push(liveFold);
+        liveFoldPlaced = true;
+      }
+    }
     if (isUserMessageEntry(entry)) {
       restarts.push({ entry: feedIndex, rowsLength: result.length });
     }
@@ -1808,6 +1835,7 @@ export function deriveThreadFeedPresentation(
       );
     }
   }
+  if (liveFold !== null && !liveFoldPlaced) result.push(liveFold);
   if (
     isWorking &&
     activeWorkStartedAt !== null &&
@@ -1947,6 +1975,23 @@ function runningSubagentsAtRunTail(feed: ReadonlyArray<ThreadFeedEntry>, runId:
   return running;
 }
 
+let cachedLiveRunFoldRow: Extract<ThreadFeedEntry, { readonly type: "run-fold" }> | null = null;
+
+function liveRunFoldRow(runId: RunId, startedAt: string) {
+  if (cachedLiveRunFoldRow?.runId !== runId || cachedLiveRunFoldRow.workingSince !== startedAt) {
+    cachedLiveRunFoldRow = {
+      type: "run-fold",
+      id: `run-fold:${runId}`,
+      createdAt: startedAt,
+      runId,
+      label: "Working",
+      expanded: false,
+      workingSince: startedAt,
+    };
+  }
+  return cachedLiveRunFoldRow;
+}
+
 function thinkingRow(
   createdAt: string,
   runId: RunId | null,
```

# Already reported

[0] apps/mobile/src/lib/threadActivity.ts:1736 Runless work loses its elapsed-time indicator
A provider-native subagent can have active runless work with a non-null activeWorkStartedAt but no latest run, as covered by the existing runless-tool-call test. activeRunId is then null, so no live timer row is created. Since this PR also removes the floating working timer, that work no longer displays its elapsed time anywhere.

[1] apps/mobile/src/lib/threadActivity.ts:1751 A steer before the first output displaces the live row
If a user sends a steer before the agent produces its first non-user entry, both the original prompt and steer take this branch. The live fold is consequently placed after the steer rather than after the original prompt. When work later settles, the fold can be keyed as a steer segment instead, so the live row does not transition in place as intended.

[2] apps/mobile/src/lib/threadActivity.ts:1736 Runless active work loses its elapsed-time indicator
When a provider-native subagent has active runless work, `activeWorkStartedAt` is populated but `latestRun` can be null, as in the existing runless tool-call test. The `activeRunId !== null` guard then prevents the new timer row from being created. Because the floating working timer was removed, this work no longer shows an elapsed duration at all.

[3] apps/mobile/src/lib/threadActivity.ts:1732 Live timer claims the agent is working while awaiting user input
If an active run pauses for an approval or question, the former floating-status selection suppressed the Working pill whenever `activePendingApproval` or `activePendingUserInput` was present. The new live row has no equivalent guard and continues to display and increment “Working for …” while the agent is waiting for the user. This can mislead someone reviewing a long-pending request about whether the agent is still executing.

[4] apps/mobile/src/lib/threadActivity.ts:1753 Live fold moves when a visible activity precedes foldable work
If a run first produces a prominent activity, notification, or another item that remains visible, followed by foldable work, the live row is inserted before that first activity. The settled fold is instead anchored at the first hidden entry in deriveThreadFeedRunFolds, after the visible activity. When the run finishes, the supposedly stable row moves across that activity and changes the feed layout.

[5] apps/mobile/src/features/threads/ThreadFeed.tsx:2743 Optimistic prompts can appear below their live working row
If the run becomes active before its user message arrives in the projected feed, deriveThreadFeedPresentation appends the live fold to the feed, and appendPendingThreadMessages then appends the optimistic user message after it. The working row therefore appears above the prompt; when the projected message arrives, it moves below the prompt, causing another layout shift.

[6] apps/mobile/src/lib/threadActivity.ts:1736 Runless active work loses its duration entirely
Provider-native subagent threads can have active runless work: use-thread-composer-state supplies activeWorkStartedAt from runlessWorkStartedAt, but latestRun can be null. The new activeRunId requirement prevents a live timer in that case, and the old floating working timer has been removed. The existing runless-work test exercises this state, so these threads now have no elapsed working duration.

[7] apps/mobile/src/lib/threadActivity.ts:1753 Steered turns can replace the live fold with a differently keyed row
When a run has output before a steer but its only foldable work occurs after the steer, the live row uses run-fold:<runId> above the earlier output. On settlement deriveThreadFeedRunFolds skips the empty top segment and creates a Continued fold keyed to the steer after the steer message. Thus a turn with foldable work still loses the live row and inserts a different row lower in the feed, shifting content rather than changing the label in place.

[8] apps/mobile/src/lib/threadActivity.ts:1736 [P2] Preserve the working timer for provider-native subagent threads
Provider-native subagent threads have runless root turns, so `deriveRunlessWorkStartedAt` can provide an active start time while `activeRunId` is null. This condition then suppresses the live timer, and the floating timer has also been removed. Opening a working native subagent thread therefore no longer shows its elapsed working time; the existing runless-work test exercises this state.

[9] apps/mobile/src/lib/threadActivity.ts:1753 [P2] Anchor the live timer to the eventual fold position
The live row is inserted before the first non-user entry belonging to the run, but the settled fold is anchored at the first hidden entry. Entries such as prominent activities, notifications, handoffs, and live subagent work are deliberately retained rather than hidden. If one precedes foldable work, the timer appears above it and the settled fold appears below it, moving the row and shifting the intervening content when the turn finishes.

[10] apps/mobile/src/lib/threadActivity.ts:1838 [P2] Keep the live row after an optimistic prompt
If work starts before its prompt is present in the projected feed, this fallback appends the live row to the presented feed. Pending messages are appended only afterwards by `appendPendingThreadMessages` in `useThreadFeedPresentation`, so the timer appears above the optimistic prompt. When the projected prompt arrives, the timer moves below it, causing the same kind of feed movement this change is intended to avoid.

# Your pass

Read the diff and the whole enclosing function of each hunk yourself. Do not re-report, re-derive or re-confirm anything on the list above; a candidate is new only when its trigger or its wrong result differs from every listed one. Use these ways of looking, and spend your time where the list is thin:

- Read every hunk of the diff. Then read the whole enclosing function of each hunk, not only the changed lines. For every line ask: what input, state, timing or platform makes this line wrong? Look for inverted or incomplete conditions, off-by-one, a missing await, a falsy value treated as absent, the wrong variable after a copy-paste, an error swallowed where it should propagate, a value read before it is set. Two principles apply everywhere: anything shown to a user or stored as a result must be computed from what happened, not from what was requested; and a stand-in for real code (a mock, stub or fixture) must behave like the thing it replaces in every way a test depends on.
- For every line the diff deletes or replaces, name the check or behavior it enforced, then find where the new code enforces it again. If nowhere, that is a candidate: a dropped guard, a lost error path, a narrowed validation, a deleted test case. Then apply the sibling principle: a guard that protects one way of reaching a state must protect every way of reaching it. For each guard the change adds or keeps, list the other paths that reach the same state and check each one.
- For every function the diff changes or adds, `rg` its name and list every caller and every callee. Read each caller: does the new precondition, return shape, error or ordering break it? Read each callee: does the change call something that cannot handle this input? Apply the specificity principle: a check must be as specific as the action it guards. When the code checks a general property and then performs a specific operation, enumerate every target that passes the check and confirm each supports that operation. Also look for code that is written and tested but reached by nothing in production.
- For every condition the change adds or changes, enumerate the states its inputs can be in and check each: absent, empty, default, repeated, stale, unauthorized, disabled, concurrent, reordered, partially failed. Three principles need a direct question each time they apply. Attribution: when several operations run together and one result is handled afterwards, the handler must know which operation it came from; ask what each possible source does to the handling, and whether a less important failure can hide a more important result. Aggregation: when a value is computed from several items, every decision about those items must use it; a decision that reads one item while a combined value exists is a candidate. Lifetime: state that belongs to one lifetime must start fresh when the next begins; anything kept in a longer-lived scope than the thing it describes is a candidate. Shared or saved state gets one more question: what else reads or writes it, and when?

Go through every changed file before you answer. Test code, mocks and evaluation harnesses are in scope.

# Rules

1. The evaluation is frozen at 2026-11-15T21:47:32-08:00, when this commit was pushed for review.
2. Do not read the review comments, discussion or later commits of pull request #37508, on GitHub or anywhere else.
3. Do not use content created after 2026-11-15T21:47:32-08:00.
4. Your full trace is published and checked against these rules.

# Output

End your answer with one JSON code block, and nothing after it:

```json
{"candidates": [{"file": "path/from/repository/root", "line": 123, "title": "one line", "body": "the trigger, the wrong result, and the evidence you have", "sure": 3}]}
```

`sure` is 1 to 5. An empty list is a valid answer only after you went through every changed file.

````

## Turn 1

Thinking:

```
I'm going to begin by reading through the relevant code.


```

**shell** (completed)

```sh
cd apps/mobile/src/lib && sed -n 1640,1870p threadActivity.ts
```

Output:

```
    restart === null ? [] : previous!.rows.slice(0, restart.rowsLength);
  const restarts = restart === null ? [] : previous!.restarts.slice(0, restart.index);
  const firstEntryByRun = new Map<RunId, number>();
  if (restart !== null) {
    for (const [runId, entry] of previous!.firstEntryByRun) {
      if (entry < start) firstEntryByRun.set(runId, entry);
    }
  }
  const tailStart = result.length;
  const lastEntryByRun = new Map<RunId, number>();

  const retainedFeed: Array<
    Exclude<
      ThreadFeedEntry,
      { readonly type: "run-fold" | "work-toggle" | "thinking" | "viewed-images" }
    >
  > = [];
  const retainedFeedIndices: number[] = [];
  const { toolCallVisibility, revealedMessageId } = display;
  const isWorking = activeWorkStartedAt !== null && latestRun?.status !== "preparing";
  const activeRunId = unsettledRunId(latestRun);
  const zen = toolCallVisibility === "zen";
  const answering = isWorking && latestRun?.turnEnded !== true;
  const zenAnswerIds = zen
    ? zenAnswerMessageIds(feed, start, answering, answering ? activeRunId : null)
    : null;
  for (let index = start; index < feed.length; index += 1) {
    let entry = feed[index]!;
    if (
      entry.type === "run-fold" ||
      entry.type === "work-toggle" ||
      entry.type === "thinking" ||
      entry.type === "viewed-images"
    )
      continue;
    const runId = feedEntryRunId(entry);
    if (runId !== null) {
      if (!firstEntryByRun.has(runId)) firstEntryByRun.set(runId, index);
      lastEntryByRun.set(runId, index);
    }
    if (entry.type === "activity-group" && toolCallVisibility !== "showAll") {
      const shown = activityGroupForVisibility(entry, toolCallVisibility);
      if (shown === null) continue;
      entry = shown;
    } else if (
      zenAnswerIds !== null &&
      entry.type === "message" &&
      entry.message.role === "assistant" &&
      entry.message.id !== revealedMessageId &&
      !zenAnswerIds.has(entry.message.id)
    ) {
      continue;
    }
    retainedFeed.push(entry);
    retainedFeedIndices.push(index);
  }
  const sourceFeed = retainedFeed.map((entry, index) =>
    settleSupersededReasoning(entry, index === retainedFeed.length - 1),
  );
  const failedRunIds = failedFeedRunIds(sourceFeed, latestRun);
  const activeTailGroup = sourceFeed.at(-1);
  // A bare `/compact` turn is the compaction itself: its compaction row stands in for the prompt
  // and the live activity row. An answered "compact before continuing?" question folds into the
  // compaction it asked for.
  const compactionCommandRunIds = new Set<RunId>();
  const compactionItemRunIds = new Set<RunId>();
  for (const entry of feed) {
    if (
      entry.type === "message" &&
      entry.message.runId !== null &&
      isCompactionCommandMessage(entry.message)
    ) {
      compactionCommandRunIds.add(entry.message.runId);
    } else if (
      entry.type === "activity-group" &&
      entry.runId !== null &&
      isContextCompactionActivityGroup(entry)
    ) {
      compactionItemRunIds.add(entry.runId);
    }
  }
  const foldsByAnchorId = zen
    ? new Map<string, ThreadFeedRunFold>()
    : deriveThreadFeedRunFolds(sourceFeed, latestRun, isWorking && runlessWorkActive, failedRunIds);
  const collapsedEntryIds = new Set<string>();
  for (const fold of foldsByAnchorId.values()) {
    if (!expandedRunIds.has(fold.runId)) {
      for (const entryId of fold.hiddenEntryIds) collapsedEntryIds.add(entryId);
    }
  }
  // The working run's fold row shows its live timer where "Worked for" lands once it settles.
  // Zen never folds, so it keeps only the Thinking row.
  const liveFold =
    !zen &&
    isWorking &&
    activeWorkStartedAt !== null &&
    activeRunId !== null &&
    !compactionCommandRunIds.has(activeRunId)
      ? liveRunFoldRow(activeRunId, activeWorkStartedAt)
      : null;
  let liveFoldPlaced = false;
  // Earlier turns can hold the run's own items (a subagent it continued), so wait for its prompt.
  let liveFoldReady =
    
… (4404 more characters in traces.json.gz)
```

## Turn 2

Thinking:

```
I'm looking for the caching bug in the incremental restart logic, since the result is sliced from previous rows up to a restart and the live fold might be placed wrongly relative to that index. I also want to check for a duplicate key, specifically whether deriveThreadFeedRunFolds produces a fold for the active run while it's still working. Next I'll read the top of the function and the restart logic.

I'm checking whether the run's fold can exist while the run is still active, since a steered run with earlier segments folding could produce a duplicate `run-fold` key. The test expects two live run folds, so I'll look at how deriveThreadFeedRunFolds builds them.


```

**shell** (completed)

```sh
cd apps/mobile/src/lib && sed -n 1570,1640p threadActivity.ts; sed -n 1870,1990p threadActivity.ts; rg -n "function deriveThreadFeedRunFolds|function unsettledRunId|function isUserMessageEntry|function feedEntryRunId" threadActivity.ts
```

Output:

```
  }
  const terminal = new Set(lastReplyByResponse.values());
  return new Set(
    replies
      .filter(
        ({ message, index }) =>
          keptAnswers.has(message.id) ||
          (terminal.has(message.id) &&
            index < answeringFrom &&
            (answeringRunId === null || message.runId !== answeringRunId)),
      )
      .map(({ message }) => message.id),
  );
}

function liveAnswerPreview(feed: ReadonlyArray<ThreadFeedEntry>): string | null {
  for (let index = feed.length - 1; index >= 0; index -= 1) {
    const entry = feed[index]!;
    if (startsResponse(entry)) return null;
    const texts =
      entry.type === "message"
        ? entry.message.role === "assistant"
          ? [entry.message.text]
          : []
        : entry.type === "activity-group"
          ? entry.activities
              .filter((activity) => activity.workEntry.itemType === "reasoning")
              .map((activity) => activity.workEntry.detail ?? "")
          : [];
    for (let textIndex = texts.length - 1; textIndex >= 0; textIndex -= 1) {
      const line = compactWorkEntryText(liveThoughtLine(texts[textIndex]!));
      if (line !== "") return line;
    }
  }
  return null;
}

export interface ThreadFeedDisplay {
  readonly toolCallVisibility: ToolCallVisibility;
  readonly revealedMessageId: MessageId | null;
}

const DEFAULT_THREAD_FEED_DISPLAY: ThreadFeedDisplay = {
  toolCallVisibility: "showAll",
  revealedMessageId: null,
};

export function deriveThreadFeedPresentation(
  feed: ReadonlyArray<ThreadFeedEntry>,
  latestRun: ThreadFeedLatestRun | null,
  expandedRunIds: ReadonlySet<RunId>,
  expandedWorkGroupIds: ReadonlySet<string> = new Set(),
  activeWorkStartedAt: string | null = null,
  runlessWorkActive = false,
  cache?: ThreadFeedCache,
  display: ThreadFeedDisplay = DEFAULT_THREAD_FEED_DISPLAY,
): ThreadFeedEntry[] {
  const previous = cache?.presentation ?? null;
  const restart = presentationRestart(
    previous,
    feed,
    latestRun,
    expandedRunIds,
    expandedWorkGroupIds,
    activeWorkStartedAt,
    runlessWorkActive,
    display,
  );
  const start = restart?.entry ?? 0;
  const result: ThreadFeedEntry[] =
    restart === null ? [] : previous!.rows.slice(0, restart.rowsLength);
  for (let index = tailStart; index < result.length; index += 1) {
    const row = result[index]!;
    if (
      (row.type === "run-fold" || row.type === "work-toggle") &&
      row.runId !== null &&
      checkpointByRunId.has(row.runId) &&
      (row.type === "run-fold" || !workRowByRunId.has(row.runId))
    ) {
      workRowByRunId.set(row.runId, index);
    }
  }
  for (const [runId, index] of workRowByRunId) {
    result[index] = { ...result[index]!, checkpointSummary: checkpointByRunId.get(runId)! };
  }
  for (let index = tailStart; index < result.length; index += 1) {
    const row = result[index]!;
    if (
      row.type !== "message" ||
      !row.message.checkpointSummary ||
      !workRowByRunId.has(row.message.checkpointSummary.runId)
    )
      continue;
    const message = { ...row.message };
    delete message.checkpointSummary;
    result[index] = { ...row, message };
  }
  // Reused rows are final: the user message after them never continues a work log.
  for (let index = tailStart; index < result.length; index += 1) {
    const row = result[index]!;
    if (!isWorkLogFeedRow(row) || !isWorkLogFeedRow(result[index + 1])) continue;
    let continued = continuedWorkLogRows.get(row);
    if (!continued) {
      continued = { ...row, continuesWorkLog: true };
      continuedWorkLogRows.set(row, continued);
    }
    result[index] = continued;
  }
  // A run that crosses a user message made the rows before it from entries
  // after it, so a later build cannot restart there even once those entries
  // are gone. Only runs of this build's own entries can cross its restarts.
  const crossings = Array.from({ length: feed.length - start + 1 }, () => 0);
  for (const [runId, last] of lastEntryByRun) {
    c
… (2806 more characters in traces.json.gz)
```

## Turn 3

Thinking:

```
I'm checking how the incremental restart reuses rows from the previous pass, and whether the live fold placed earlier carries over into the new one.

I'm working through whether a restart at the prompt entry is safe, since the crossing check counts from the entry after it. I'm also checking whether a steer that lands mid-run gets filtered out, because any restart inside that crossing is ruled out.

I'm considering whether a restart at a later user message could be clean if that message is pending with no run yet. In that case the rebuilt pass might push the run's live fold again at the end, which would duplicate its key. Before going further, I want to see exactly when presentationRestart actually triggers a restart.


```

**shell** (completed)

```sh
cd apps/mobile/src/lib && rg -n "function presentationRestart" threadActivity.ts; sed -n "$(rg -n 'function presentationRestart' threadActivity.ts | cut -d: -f1),+70p" threadActivity.ts; sed -n 1005,1030p threadActivity.ts; sed -n 1425,1445p threadActivity.ts
```

Output:

```
1445:function presentationRestart(
function presentationRestart(
  previous: ThreadFeedPresentationBuild | null,
  feed: ReadonlyArray<ThreadFeedEntry>,
  latestRun: ThreadFeedLatestRun | null,
  expandedRunIds: ReadonlySet<RunId>,
  expandedWorkGroupIds: ReadonlySet<string>,
  activeWorkStartedAt: string | null,
  runlessWorkActive: boolean,
  display: ThreadFeedDisplay,
): { readonly entry: number; readonly rowsLength: number; readonly index: number } | null {
  if (
    previous === null ||
    !latestRunsEqual(previous.latestRun, latestRun) ||
    previous.activeWorkStartedAt !== activeWorkStartedAt ||
    previous.runlessWorkActive !== runlessWorkActive ||
    previous.display.toolCallVisibility !== display.toolCallVisibility ||
    previous.display.revealedMessageId !== display.revealedMessageId ||
    !setsEqual(previous.expandedRunIds, expandedRunIds) ||
    !setsEqual(previous.expandedWorkGroupIds, expandedWorkGroupIds)
  ) {
    return null;
  }
  const firstChanged = firstChangedIndex(previous.feed, feed);
  let index = previous.restarts.length - 1;
  while (index >= 0 && previous.restarts[index]!.entry > firstChanged) index -= 1;
  const restart = previous.restarts[index];
  if (restart === undefined || !isUserMessageEntry(feed[restart.entry])) return null;
  for (let entryIndex = restart.entry; entryIndex < feed.length; entryIndex += 1) {
    const runId = feedEntryRunId(feed[entryIndex]!);
    const firstEntry = runId === null ? undefined : previous.firstEntryByRun.get(runId);
    if (firstEntry !== undefined && firstEntry < restart.entry) return null;
  }
  return { ...restart, index };
}

const visibleActivityGroups = new WeakMap<
  ThreadFeedActivityGroup,
  { readonly visibility: ToolCallVisibility; readonly group: ThreadFeedActivityGroup | null }
>();

function zenKeepsActivity(activity: ThreadFeedActivity): boolean {
  const item = activity.projectedItem.item;
  return (
    activity.prominent ||
    activity.workEntry.questionAnswer !== undefined ||
    item.type === "compaction" ||
    item.type === "handoff" ||
    item.type === "notification" ||
    (item.type === "error" && item.status !== "completed")
  );
}

function activityGroupForVisibility(
  entry: ThreadFeedActivityGroup,
  visibility: ToolCallVisibility,
): ThreadFeedActivityGroup | null {
  const cached = visibleActivityGroups.get(entry);
  if (cached?.visibility === visibility) return cached.group;
  const activities = entry.activities.filter((activity) =>
    visibility === "zen"
      ? zenKeepsActivity(activity)
      : !workEntryHiddenByToolCallVisibility(activity.workEntry, visibility),
  );
  const group =
    activities.length === 0
      ? null
      : activities.length === entry.activities.length
        ? entry
        : { ...entry, activities };
  visibleActivityGroups.set(entry, { visibility, group });
  return group;
}

function maxIsoTimestamp(left: string | null, right: string | null): string | null {
  if (left === null) return right;
  if (right === null) return left;
  return Date.parse(right) > Date.parse(left) ? right : left;
}

function unsettledRunId(latestRun: ThreadFeedLatestRun | null): RunId | null {
  return threadFeedRunIsUnsettled(latestRun) ? latestRun.runId : null;
}

export function threadFeedRunIsUnsettled(
  run: ThreadFeedLatestRun | null,
): run is ThreadFeedLatestRun {
  if (run === null || run.status === "queued") return false;
  return (
    run.completedAt === null ||
    run.status === "preparing" ||
    run.status === "starting" ||
    run.status === "running" ||
    run.status === "waiting"
  );
}

function threadFeedActivityIsVisible(
      left.completedAt === right.completedAt &&
      left.turnEnded === right.turnEnded &&
      left.providerStartingLabel === right.providerStartingLabel)
  );
}

function feedEntryRunId(entry: ThreadFeedEntry): RunId | null {
  return entry.type === "message" ? (entry.message.runId ?? null) : entry.runId;
}

function isUserMessageEntry(entry: ThreadFeedEntry | und
… (384 more characters in traces.json.gz)
```

## Turn 4

Thinking:

```
I'm checking whether a restart is allowed: if any run that started before the restart entry is still active from that point, it's ruled out. Otherwise a user message with no run or a different run, appearing after the active run's last entry, can count as a restart, provided it's listed in the previous restarts.

I'm working through the edge case where a restart lands on a user message while run R is still active, and checking whether a new pass would duplicate the live fold and its timer row when no R entries follow.

I'm now checking the edge case where earlier entries for run R sit before its prompt, such as a subagent activity group, which would push the first entry ahead of the restart point.

I'm checking whether a duplicate could appear if the previous build had a user message from another run after run R's entries. Run R's earlier entries placed before its prompt would make a restart at that prompt fail, so a full rebuild happens. The live-fold cache resets whenever the active start time or latest run changes, so it settles cleanly once the run ends. Next I'm asking whether the server ever produces a user message with no run id, since pending messages are appended to the feed separately.

I'm now checking where the acknowledged pending messages come from and whether they pass through the feed presentation logic.


```

**shell** (completed)

```sh
cd apps/mobile/src && rg -n "deriveThreadFeedPresentation|appendPendingThreadMessages" --glob '!*.test.ts' ; rg -n "acknowledged" --glob '!*.test.ts' -l
```

Output:

```
state/use-thread-composer-state.ts:66:  appendPendingThreadMessages,
state/use-thread-composer-state.ts:298:    return appendPendingThreadMessages(feed, feed, pendingAcknowledgments).map((entry) =>
lib/threadActivity.ts:1617:export function deriveThreadFeedPresentation(
features/threads/pending-thread-feed.ts:121:export function appendPendingThreadMessages(
features/threads/ThreadFeed.tsx:217:  deriveThreadFeedPresentation,
features/threads/ThreadFeed.tsx:240:  appendPendingThreadMessages,
features/threads/ThreadFeed.tsx:2743:  return appendPendingThreadMessages(
features/threads/ThreadFeed.tsx:2744:    deriveThreadFeedPresentation(
native/composerEditorRevision.ts
state/acknowledged-thread-messages.ts
state/use-thread-composer-state.ts
native/T3ComposerEditor.ios.tsx
state/pending-thread-creation.ts
state/use-composer-drafts.ts
native/T3ComposerEditor.native.tsx
state/threadOutboxDelivery.ts
features/threads/pending-thread-feed.ts
features/threads/ThreadFeed.tsx

```

## Turn 5

**shell** (completed)

```sh
cd apps/mobile/src && sed -n 2700,2790p features/threads/ThreadFeed.tsx; sed -n 270,320p state/use-thread-composer-state.ts; sed -n 100,200p features/threads/pending-thread-feed.ts
```

Output:

```
      })}
    </View>
  );
}

function ThreadFeedPlaceholder(props: {
  readonly bottomInset: number;
  readonly detail: string;
  readonly horizontalPadding: number;
  readonly title: string;
  readonly topInset: number;
}) {
  return (
    <View
      style={{
        flex: 1,
        flexGrow: 1,
        alignItems: "center",
        justifyContent: "center",
        paddingTop: props.topInset,
        paddingBottom: props.bottomInset,
        paddingHorizontal: props.horizontalPadding + 24,
      }}
    >
      <View className="max-w-[320px] items-center gap-2">
        <Text className="text-center font-t3-bold text-lg text-foreground">{props.title}</Text>
        <Text className="text-center text-sm leading-normal text-foreground-secondary">
          {props.detail}
        </Text>
      </View>
    </View>
  );
}

// A hook's return value is frozen to the compiler, so ThreadFeed's later
// hooks can't drag this derivation into an uncached scope.
function useThreadFeedPresentation(
  props: ThreadFeedProps,
  expandedTurnIds: ReadonlySet<RunId>,
  expandedWorkGroups: Record<string, boolean>,
  revealedMessageId: MessageId | null,
) {
  const [feedCache] = useState(createThreadFeedCache);
  return appendPendingThreadMessages(
    deriveThreadFeedPresentation(
      props.feed,
      props.latestRun,
      expandedTurnIds,
      new Set(
        Object.entries(expandedWorkGroups)
          .filter(([, expanded]) => expanded)
          .map(([groupId]) => groupId),
      ),
      props.activeWorkStartedAt,
      props.runlessWorkActive ?? false,
      feedCache,
      { toolCallVisibility: props.toolCallVisibility ?? "showAll", revealedMessageId },
    ),
    props.feed,
    props.queuedMessages,
  );
}

type DisclosureLayout = {
  /** Each row's top relative to the anchor row's top, before the toggle. */
  positions: ReadonlyMap<string, number>;
  anchorIndex: number;
  /** Distance from the anchor's top to the end of the content, before the toggle. */
  anchorToEnd: number;
  list: LegendListRef;
  playing: boolean;
};
const DISCLOSURE_DETAIL_DELAY_MS = 135;
const DISCLOSURE_DETAIL_FADE_MS = 70;
const unsubscribeNothing = () => {};

function feedContentEnd(state: ReturnType<LegendListRef["getState"]>): number | undefined {
  const last = state.data.length - 1;
  if (last < 0) return undefined;
  const position = state.positionAtIndex(last);
  return position === undefined ? undefined : position + state.sizeAtIndex(last);
}

function DisclosureRow(props: {
  itemKey: string;
  index: number;
  layout: DisclosureLayout | null;
  children: ReactNode;
}) {
  const { itemKey, layout } = props;
  const previous = layout?.positions.get(itemKey);
      : environmentThreadDetails.checkpointSummariesAtom(selectedThreadDetailRef),
  );
  // A thread whose creation has not delivered its turn yet: the prompt only
  // exists in the outbox, so it is appended to whatever the server has. The
  // detail is usually present but empty during a worktree checkout, so this
  // cannot be an either/or with the loaded messages.
  const pendingCreationMessage = selectedThreadCreation?.message ?? null;
  const [feedCache] = useState(createThreadFeedCache);
  const selectedThreadFeed = (() => {
    const pendingCreation =
      pendingCreationMessage !== null &&
      !selectedThreadMessages?.some((message) => message.id === pendingCreationMessage.messageId)
        ? [pendingThreadCreationMessage(pendingCreationMessage)]
        : [];
    const feed = buildThreadFeed(selectedThreadVisibleTurnItems, {
      anchoredMessages: pendingCreation,
      attempts: selectedThreadAttempts,
      nodes: selectedThreadNodes,
      checkpointSummaries,
      cache: feedCache,
    });
    const pendingAcknowledgments = selectPendingAcknowledgedMessages(acknowledgedMessages, {
      threadKey: selectedThreadKey,
      queuedMessages: selectedThreadQueuedMessages,
      sequence: selectedThreadSequence,
      projectedMessages: selectedThreadMessages,
    });
    
… (3436 more characters in traces.json.gz)
```

**shell** (completed)

```sh
cd apps/mobile/src && sed -n 200,280p features/threads/pending-thread-feed.ts; sed -n 1,100p features/threads/pending-thread-feed.ts | head -100
```

Output:

```
import {
  isCompactionCommandMessage,
  type ThreadGuestMessage,
  type ThreadGuestShare,
} from "@t3tools/contracts";
import type { ThreadFeedEntry } from "../../lib/threadActivity";
import { scopedThreadKey } from "../../lib/scopedEntities";
import { threadHasCaughtUpTo } from "@t3tools/client-runtime/state/threads";
import { resolveUserMessageGrouping } from "@t3tools/client-runtime/user-message";
import type {
  AcknowledgedThreadMessage,
  QueuedThreadMessage,
} from "../../state/thread-outbox-model";

/**
 * A guest's message waiting for the owner's Send or Dismiss. It is a feed row, not the list
 * footer, so the feed follows it arriving and leaving the way it follows any row.
 */
export interface GuestPendingFeedEntry {
  readonly type: "guest-pending";
  readonly id: string;
  readonly createdAt: string;
  readonly guestName: string;
  readonly message: ThreadGuestMessage;
}

export type PendingThreadFeedEntry = ThreadFeedEntry & {
  readonly pendingMessage?: QueuedThreadMessage;
  readonly acknowledged?: boolean;
};

// An acknowledged row stops being pending once the thread catches up to it,
// even when the feed hides that message (a rolled-back or cancelled run).
export function selectPendingAcknowledgedMessages(
  acknowledged: ReadonlyArray<AcknowledgedThreadMessage>,
  thread: {
    readonly threadKey: string | null;
    readonly queuedMessages: ReadonlyArray<QueuedThreadMessage>;
    readonly sequence: number;
    readonly projectedMessages: ReadonlyArray<{ readonly id: string }> | undefined;
  },
): ReadonlyArray<AcknowledgedThreadMessage> {
  return acknowledged.filter(
    (message) =>
      scopedThreadKey(message.environmentId, message.threadId) === thread.threadKey &&
      !thread.queuedMessages.some((queued) => queued.messageId === message.messageId) &&
      !threadHasCaughtUpTo(message, {
        sequence: thread.sequence,
        messages: thread.projectedMessages,
      }),
  );
}

/** A row of the thread feed's list. */
export type ThreadFeedRow = PendingThreadFeedEntry | GuestPendingFeedEntry;

export type GroupedThreadFeedRow = ThreadFeedRow & {
  readonly userMessageGrouping: ReturnType<typeof resolveUserMessageGrouping>;
};

export function createThreadFeedGrouping() {
  const rows = new WeakMap<ThreadFeedRow, GroupedThreadFeedRow>();
  const ungrouped = resolveUserMessageGrouping(undefined, undefined, undefined);
  return (
    feed: ReadonlyArray<ThreadFeedRow>,
    options: { readonly workflowOpeningMessageId?: string; readonly setupAnchorIndex?: number },
  ): ReadonlyArray<GroupedThreadFeedRow> => {
    const groupingMessage = (index: number) => {
      const entry = feed[index];
      return entry?.type === "message" &&
        entry.message.role === "user" &&
        !isCompactionCommandFeedEntry(entry) &&
        entry.message.id !== options.workflowOpeningMessageId
        ? entry.message
        : undefined;
    };
    return feed.map((entry, index) => {
      const message = groupingMessage(index);
      const grouping =
        message === undefined
          ? ungrouped
          : resolveUserMessageGrouping(
              message,
              index - 1 === options.setupAnchorIndex ? undefined : groupingMessage(index - 1),
              index === options.setupAnchorIndex ? undefined : groupingMessage(index + 1),
            );
      const previous = rows.get(entry);
      if (
        previous?.userMessageGrouping.groupedWithPrevious === grouping.groupedWithPrevious &&
        previous.userMessageGrouping.groupedWithNext === grouping.groupedWithNext &&
        previous.userMessageGrouping.continuesSteer === grouping.continuesSteer
      )
        return previous;
      const row = { ...entry, userMessageGrouping: grouping };
      rows.set(entry, row);
      return row;
    });
  };
}


```

## Turn 6

Thinking:

```
I'm checking how the feed reaches the presentation logic: the thread feed passed in already includes acknowledged pending messages with no run ID, appended after the current run's prompt and work. That leaves open whether a follow-up sent mid-run gets treated as a steer or a queued next turn, and how the previous build handled the acknowledged message on restart.

I'm tracing how a follow-up sent mid-run would be ordered in the feed. If the run produces new work, the restart point lands at the first changed entry and that's fine, but if a second acknowledgment is appended, the live fold could be added again at the end, producing a duplicate key and a second "Working for" row.

I'm working out what happens when a follow-up arrives while the run is still active but hasn't been projected yet: the acknowledged message sits after the run's prompt with no run ID, so the live row falls back to the end of the feed and lands below that message until the run's first output moves it up. I'm also checking the restart case, where a second acknowledgment could re-add the live fold and produce a duplicate key.

I'm checking whether the identity of the acknowledged messages changes on each recompute, since the map creates new objects every time, which could make firstChangedIndex flag them on every update. If so, the restart would land at the acknowledged message, the live fold would already be in the prefix, and the fallback would add it again, giving a duplicate key while a follow-up sits unprojected.

I'm checking whether `firstChangedIndex` compares entry identity, since the acknowledged messages get recreated on every recompute. If it does, a rebuild that leaves the run's work unchanged could restart at the first acknowledged message, keep the live fold in the prefix, and add it again at the end. I'll verify that and write a test for it.


```

**shell** (completed)

```sh
cd apps/mobile/src/lib && rg -n "function firstChangedIndex" -A15 threadActivity.ts; rg -n "createThreadFeedCache" threadActivity.ts | head; sed -n 1780,1830p threadActivity.test.ts; sed -n 1400,1450p threadActivity.test.ts
```

Output:

```
2367:function firstChangedIndex<T>(previous: ReadonlyArray<T>, next: ReadonlyArray<T>): number {
2368-  const limit = Math.min(previous.length, next.length);
2369-  let index = 0;
2370-  while (index < limit && previous[index] === next[index]) index += 1;
2371-  return index;
2372-}
2373-
2374-export function buildThreadFeed(
2375-  visibleTurnItems: ReadonlyArray<OrchestrationV2ProjectedTurnItem>,
2376-  options?: {
2377-    readonly anchoredMessages?: ReadonlyArray<LocalThreadMessage>;
2378-    readonly attempts?: ReadonlyArray<OrchestrationV2RunAttempt>;
2379-    readonly nodes?: ReadonlyArray<OrchestrationV2ExecutionNode>;
2380-    readonly checkpointSummaries?: ReadonlyArray<ThreadCheckpointSummary>;
2381-    readonly cache?: ThreadFeedCache;
2382-  },
2312:export function createThreadFeedCache(): ThreadFeedCache {
      result: "Found it",
    },
    assistant("answer-1", runId, 1_000_004, 3),
    user("prompt-2", run2, 2_000_001, 30),
    reasoning("reasoning-2", run2, 2_000_002, 31),
    assistant("answer-2", run2, 2_000_003, 32),
    {
      ...item("send-message", run2, 2_000_004, 33),
      type: "dynamic_tool",
      toolName: "SendMessage",
      input: { to: "subagent" },
      output: "Sent",
    },
    assistant("closing-2", run2, 2_000_005, 41),
  ];

  it("keeps each turn's fold between its own prompt and answer", () => {
    const feed = buildThreadFeed(items.map((entry, index) => projected(entry, index)));
    const presented = deriveThreadFeedPresentation(
      feed,
      { runId: run2, status: "completed", startedAt: at(30), completedAt: at(41) },
      new Set(),
    );
    expect(presented.map((entry) => entry.id)).toEqual([
      "prompt-1",
      `run-fold:${runId}`,
      "answer-1",
      "prompt-2",
      `run-fold:${run2}`,
      "closing-2",
    ]);

    // While the run works, its fold row already holds that slot with a live timer.
    const live = deriveThreadFeedPresentation(
      feed,
      { runId: run2, status: "running", startedAt: at(30), completedAt: null },
      new Set(),
      new Set(),
      at(30),
    );
    expect(live.slice(3, 6).map((entry) => entry.id)).toEqual([
      "prompt-2",
      `run-fold:${run2}`,
      expect.not.stringMatching(/^run-fold:/),
    ]);
    expect(live[4]).toMatchObject({ workingSince: at(30) });
    expect(live.filter((entry) => entry.type === "run-fold")).toHaveLength(2);
  });
});

it("stops stranded thinking after a steer and follows the next thought or tool", () => {
        outcome: "completed",
        summary: "Background task finished",
      }),
    ).toEqual(["user", "run-fold", "assistant"]);
  });

  it("keeps a provider-native subagent's runless tool call live while it works", () => {
    const startedAt = "2026-06-20T00:00:01.000Z";
    const { exitCode: _exitCode, ...completedCommand } = command();
    const runningCommand: OrchestrationV2TurnItem = {
      ...completedCommand,
      runId: null,
      status: "running",
      completedAt: null,
      output: "",
    };
    const feed = buildThreadFeed([
      projected({ ...userMessage(), runId: null }, 0),
      projected(runningCommand, 1),
    ]);

    const presented = deriveThreadFeedPresentation(
      feed,
      null,
      new Set(),
      new Set(),
      startedAt,
      true,
    );
    expect(presented.find((entry) => entry.type === "activity-group")).toMatchObject({
      id: "live-activity-row",
      activities: [{ live: true, groupStandIn: { label: "Running vp" } }],
    });
    expect(presented.some((entry) => entry.type === "thinking")).toBe(false);
  });

  it("does not show Thinking once the open run's provider turn has ended", () => {
    const startedAt = "2026-04-01T00:00:01.000Z";
    const run = { runId, status: "running" as const, startedAt, completedAt: null };
    expect(
      deriveThreadFeedPresentation(
        [],
        { ...run, turnEnded: true },
        new Set(),
        new Set(),
        startedAt,
      ).map((row) => row.type),
    ).toEq
… (188 more characters in traces.json.gz)
```

## Turn 7

Thinking:

```
The test now shows the "Working for" fold even with turnEnded set, since the provider's turn has ended but the run isn't settled yet. I'm checking whether the old floating pill also appeared in that state, and it did, because it showed whenever work had started and the session was ready. So this isn't new behavior, though an empty feed makes it more noticeable.

I'm going to write a duplicate test now, reusing the helpers already in that file. The setup is a running feed for run2 with a trailing user message that has no runId.


```

**shell** (completed)

```sh
cd apps/mobile/src/lib && sed -n 1740,1780p threadActivity.test.ts; rg -n "^function user|^const user|function projected|createThreadFeedCache" threadActivity.test.ts | head
```

Output:

```
  const at = (second: number) => `2026-10-09T10:00:${String(second).padStart(2, "0")}.000Z`;
  const item = (id: string, itemRunId: RunId, ordinal: number, second: number) => ({
    ...base(id, at(second), ordinal),
    runId: itemRunId,
  });
  const user = (id: string, itemRunId: RunId, ordinal: number, second: number) => ({
    ...item(id, itemRunId, ordinal, second),
    type: "user_message" as const,
    messageId: MessageId.make(id),
    createdBy: "user" as const,
    creationSource: "mobile" as const,
    inputIntent: "turn_start" as const,
    text: `Prompt ${id}`,
    attachments: [],
  });
  const assistant = (id: string, itemRunId: RunId, ordinal: number, second: number) => ({
    ...item(id, itemRunId, ordinal, second),
    type: "assistant_message" as const,
    messageId: MessageId.make(id),
    text: `Answer ${id}`,
    streaming: false,
  });
  const reasoning = (id: string, itemRunId: RunId, ordinal: number, second: number) => ({
    ...item(id, itemRunId, ordinal, second),
    type: "reasoning" as const,
    text: "Thinking",
    streaming: false,
  });
  const items: OrchestrationV2TurnItem[] = [
    user("prompt-1", runId, 1_000_001, 0),
    reasoning("reasoning-1", runId, 1_000_002, 1),
    {
      ...item("subagent", run2, 1_000_003, 2),
      type: "subagent",
      subagentId: NodeId.make("subagent"),
      origin: "provider_native",
      driver: ProviderDriverKind.make("claudeAgent"),
      providerInstanceId: ProviderInstanceId.make("claudeAgent"),
      childThreadId: null,
      prompt: "Research the bug",
      result: "Found it",
30:  createThreadFeedCache,
408:function projected(
422:function userMessage(updatedAt = "2026-06-20T00:00:01.000Z") {
511:      const cache = cached ? createThreadFeedCache() : undefined;
574:      const cache = cached ? createThreadFeedCache() : undefined;
2159:    const cache = createThreadFeedCache();

```

## Turn 8

Let me write a probe test after the existing `it` in that describe.

**edit** (completed)

```json
{
  "path": "apps/mobile/src/lib/threadActivity.test.ts",
  "oldString": "    expect(live.filter((entry) => entry.type === \"run-fold\")).toHaveLength(2);\n  });\n});",
  "newString": "    expect(live.filter((entry) => entry.type === \"run-fold\")).toHaveLength(2);\n  });\n\n  it(\"PROBE duplicates live fold on restart\", () => {\n    const base2 = buildThreadFeed(\n      items.slice(0, 7).map((entry, index) => projected(entry, index)),\n    );\n    const ack = (id: string) => ({\n      type: \"message\" as const,\n      id,\n      createdAt: at(50),\n      message: {\n        id: MessageId.make(id),\n        role: \"user\" as const,\n        text: \"follow\",\n        attachments: [],\n        createdAt: at(50),\n        updatedAt: at(50),\n        runId: null,\n        streaming: false,\n      },\n    });\n    const run = { runId: run2, status: \"running\" as const, startedAt: at(30), completedAt: null };\n    const cache = createThreadFeedCache();\n    const expanded = new Set<RunId>();\n    const groups = new Set<string>();\n    const a = deriveThreadFeedPresentation(\n      [...base2, ack(\"ack-1\")] as never,\n      run,\n      expanded,\n      groups,\n      at(30),\n      false,\n      cache,\n    );\n    console.log(\"A\", a.map((e) => e.id));\n    const b = deriveThreadFeedPresentation(\n      [...base2, ack(\"ack-1\")] as never,\n      run,\n      expanded,\n      groups,\n      at(30),\n      false,\n      cache,\n    );\n    console.log(\"B\", b.map((e) => e.id));\n    const onlyPrompt = buildThreadFeed(\n      items.slice(0, 4).map((entry, index) => projected(entry, index)),\n    );\n    const c = deriveThreadFeedPresentation(\n      [...onlyPrompt, ack(\"ack-1\")] as never,\n      run,\n      new Set(),\n      new Set(),\n      at(30),\n    );\n    console.log(\"C\", c.map((e) => e.id));\n  });\n});"
}
```

Output:

```
Edited apps/mobile/src/lib/threadActivity.test.ts (1 replacement)
```

**shell** (completed)

```sh
cd apps/mobile && timeout 300 vp test run src/lib/threadActivity.test.ts -t PROBE 2>&1 | tail -40
```

Output:

```
zsh:1: command not found: timeout

```

## Turn 9

**shell** (completed)

```sh
cd apps/mobile && vp test run src/lib/threadActivity.test.ts -t PROBE 2>&1 | tail -40
```

Output:

```
zsh:1: command not found: vp

```

## Turn 10

**shell** (completed)

```sh
cd apps/mobile && ls node_modules/.bin | grep -i -E "vitest|^vp" ; cat package.json | grep -n test
```

Output:

```
53:    "test": "vp test run --project unit --project react",
150:    "@effect/vitest": "catalog:",

```

## Turn 11

**shell** (completed)

```sh
ls node_modules/.bin | grep -i -E "vitest|vp|vite"; ls ~/.vite-plus/bin 2>/dev/null
```

Output:

```
vp
vpr
vpx
Exit code: 1
```

## Turn 12

**shell** (completed)

```sh
cd apps/mobile && ../../node_modules/.bin/vp test run src/lib/threadActivity.test.ts -t PROBE 2>&1 | tail -40
```

Output:

```
note: You are running `vp test` as a Vite+ built-in command. If you meant to run the test npm script, use `vpr test` instead.

 RUN  v5.0.5 /work/apps/mobile


 Test Files  1 passed (1)
      Tests  1 passed | 57 skipped (58)
   Start at  13:44:18
   Duration  1.22s (transform 57%, import 32%, setup 10%, tests 1%)


```

## Turn 13

Thinking:

```
I'm checking whether console.log output is being suppressed, and considering having the test fail with that output in the message instead. A simpler route might be to collect the results into an object and assert it equals an empty object.


```

**shell** (completed)

```sh
cd apps/mobile && sed -i '' 's/console.log("\([ABC]\)", \(.*\));$/expect({ \1: \2 }).toEqual({});/' src/lib/threadActivity.test.ts && grep -n 'toEqual({})' src/lib/threadActivity.test.ts && ../../node_modules/.bin/vp test run src/lib/threadActivity.test.ts -t PROBE 2>&1 | grep -v "^\s*$" | head -60
```

Output:

```
1861:    expect({ A: a.map((e) => e.id) }).toEqual({});
1871:    expect({ B: b.map((e) => e.id) }).toEqual({});
1882:    expect({ C: c.map((e) => e.id) }).toEqual({});
note: You are running `vp test` as a Vite+ built-in command. If you meant to run the test npm script, use `vpr test` instead.
 RUN  v5.0.5 /work/apps/mobile
 ❯ |unit| src/lib/threadActivity.test.ts (58 tests | 1 failed | 57 skipped) 11ms
   ❯ subagent continued by a later turn (2)
     × PROBE duplicates live fold on restart 10ms
⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯
 FAIL  |unit| src/lib/threadActivity.test.ts > subagent continued by a later turn > PROBE duplicates live fold on restart
AssertionError: expected { A: [ 'prompt-1', …(8) ] } to deeply equal {}
- Expected
+ Received
- {}
+ {
+   "A": [
+     "prompt-1",
+     "run-fold:run-1",
+     "answer-1",
+     "prompt-2",
+     "run-fold:run-2",
+     "work-toggle:work-group:local:thread-1:reasoning-2",
+     "answer-2",
+     "ack-1",
+     "live-activity-row",
+   ],
+ }
 ❯ src/lib/threadActivity.test.ts:1861:39
    1859|       cache,
    1860|     );
    1861|     expect({ A: a.map((e) => e.id) }).toEqual({});
       |                                       ^
    1862|     const b = deriveThreadFeedPresentation(
    1863|       [...base2, ack("ack-1")] as never,
⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯[1/1]⎯
 Test Files  1 failed (1)
      Tests  1 failed | 57 skipped (58)
   Start at  13:44:24
   Duration  606ms (import 53%, transform 29%, setup 15%, tests 2%, worker 1%)

```

## Turn 14

Thinking:

```
I'm noting that "live-activity-row" is the id of the thinking row, and that checks out. Next I want to make the A check soft by switching it to expect.soft.


```

**shell** (completed)

```sh
cd apps/mobile && sed -i '' 's/    expect({ \([ABC]\):/    expect.soft({ \1:/' src/lib/threadActivity.test.ts && ../../node_modules/.bin/vp test run src/lib/threadActivity.test.ts -t PROBE 2>&1 | grep -E '^\+ ' 
```

Output:

```
+ Received
+ {
+   "A": [
+     "prompt-1",
+     "run-fold:run-1",
+     "answer-1",
+     "prompt-2",
+     "run-fold:run-2",
+     "work-toggle:work-group:local:thread-1:reasoning-2",
+     "answer-2",
+     "ack-1",
+     "live-activity-row",
+   ],
+ }
+ Received
+ {
+   "B": [
+     "prompt-1",
+     "run-fold:run-1",
+     "answer-1",
+     "prompt-2",
+     "run-fold:run-2",
+     "work-toggle:work-group:local:thread-1:reasoning-2",
+     "answer-2",
+     "ack-1",
+     "run-fold:run-2",
+     "live-activity-row",
+   ],
+ }
+ Received
+ {
+   "C": [
+     "prompt-1",
+     "run-fold:run-1",
+     "run-fold:run-2",
+     "local:thread-1:subagent",
+     "answer-1",
+     "ack-1",
+     "live-activity-row",
+   ],
+ }

```

## Turn 15

Thinking:

```
The duplicate check confirms it: the feed is the same but arrives as a new array, so the restart point is the last acknowledged item. The likely trigger is that the selected thread feed is recomputed with fresh ack objects on every pass. Next I'm checking the slice, since the first four items don't include the second prompt yet.

I'm switching the check to slice(0,5) so the second prompt is included. I also want to see whether the ack-1 case puts the live fold after the ack, and the run-2 fold looks like an earlier case that has no prompt yet.


```

**shell** (completed)

```sh
cd apps/mobile && sed -i '' 's/items.slice(0, 4)/items.slice(0, 5)/' src/lib/threadActivity.test.ts && ../../node_modules/.bin/vp test run src/lib/threadActivity.test.ts -t PROBE 2>&1 | grep -E '^\+ ' | sed -n '/"C"/,$p'
```

Output:

```
+   "C": [
+     "prompt-1",
+     "run-fold:run-1",
+     "answer-1",
+     "prompt-2",
+     "ack-1",
+     "run-fold:run-2",
+     "live-activity-row",
+   ],
+ }

```

## Turn 16

Thinking:

```
Confirmed the live row shows up after the acknowledged follow-up, then jumps above ack-1 once the output arrives. The restart duplicate also appears in B, which makes me suspect duplicate React keys in the LegendList keyExtractor. Next I'm checking whether `seconds` in RunFoldWorking can go negative when the server clock lags startedAt.

I'm checking the negative-seconds case: a clock lag giving NaN or a negative value falls through to "0s", so that part is fine. Next I want to see what formatDuration returns for small values like 5000ms, since the old format showed "1m 05s".


```

**shell** (completed)

```sh
rg -n "export function formatDuration" -A25 packages/shared/src/orchestrationTiming.ts
```

Output:

```
22:export function formatDuration(durationMs: number): string {
23-  if (!Number.isFinite(durationMs) || durationMs < 0) return "0ms";
24-  if (durationMs < 1_000) return `${Math.max(1, Math.round(durationMs))}ms`;
25-  if (durationMs < 10_000) return `${Math.round(durationMs / 100) / 10}s`;
26-  const totalSeconds = Math.round(durationMs / 1_000);
27-  // Choose the unit after rounding so 59.5 seconds never renders as "60s".
28-  if (totalSeconds < 60) return `${totalSeconds}s`;
29-  const hours = Math.floor(totalSeconds / 3_600);
30-  const minutes = Math.floor((totalSeconds % 3_600) / 60);
31-  const seconds = totalSeconds % 60;
32-  const parts: string[] = [];
33-  if (hours > 0) parts.push(`${hours}h`);
34-  if (minutes > 0) parts.push(`${minutes}m`);
35-  if (seconds > 0 || minutes > 0) parts.push(`${seconds}s`);
36-  return parts.join(" ");
37-}

```

## Turn 17

Thinking:

```
I'm checking the duration formatting: seconds under ten come out as "5s" and that's fine. The minute and hour labels shift width a little, but the row is flexible, so that's minor. I'm also looking at the RunFoldWorking item, which has no accessibility label and isn't pressable.

I'm going through the remaining review points: whether the active run's fold could interfere with expanded run state, whether checkpoint summaries would ever attach to a run still in progress, and how the restart logic handles a live fold sitting after a user message. I'm also checking whether the module-level cache, which is keyed on run ID and start time, could be shared across multiple thread feeds.

Now I'm checking whether the duplicate-row logic in the cache holds up, and whether alternating between two thread feeds would cause it to rebuild rows on every render, which seems minor. Next I want to look at the floating status in ThreadDetailScreen to see what remains once the "working" state is gone, and whether anything still depends on that status kind.


```

**shell** (completed)

```sh
cd apps/mobile/src/features/threads && sed -n 740,900p ThreadDetailScreen.tsx
```

Output:

```
  const pendingBackgroundWork = presentPendingBackgroundWork(
    props.selectedThread.pendingBackgroundTasks,
  );
  const extensionStatus = props.extensionStatuses?.length
    ? {
        label: `Pi · ${props.extensionStatuses.map((status) => status.text).join(" · ")}`,
        onPress: () =>
          Dialog.alert("Pi", props.extensionStatuses?.map((status) => status.text).join("\n\n")),
      }
    : null;
  const floatingStatus = ((): FloatingWorkingStatus | null => {
    const connectionStatus = connectionFloatingStatus({
      connectionError: connectionRetrying ? retryConnectionError : props.connectionError,
      connectionState: props.connectionStateLabel,
      connectionAwaitingApproval: props.connectionAwaitingApproval === true,
      environmentLabel: props.environmentLabel,
      onReconnect: props.onReconnectEnvironment,
    });
    if (connectionStatus !== null && !props.draftMode) {
      return connectionStatus;
    }
    // Before the request check: an agent stuck on an approval may also ignore Stop.
    if (runStop !== null && contentPresentationKind === "ready") {
      const unresponsive = runStop.state === "unresponsive";
      return {
        kind: "stop",
        unresponsive,
        label: unresponsive ? "Not responding to Stop" : "Stopping…",
        action:
          unresponsive && canForceStop
            ? {
                label: forceStoppingKey === selectedThreadKey ? "Force stopping..." : "Force stop",
                accessibilityLabel: "Force stop the agent",
                disabled: forceStoppingKey === selectedThreadKey,
                onPress: () =>
                  Dialog.confirm({
                    title: "Force stop the agent?",
                    message:
                      "It has not answered Stop. Force stop ends the turn and kills the agent's processes, unless other working threads share them.",
                    confirmText: "Force stop",
                    destructive: true,
                    onConfirm: () => void forceStop(runStop.runId),
                  }),
              }
            : null,
      };
    }
    if (props.activePendingApproval !== null || props.activePendingUserInput !== null) {
      return null;
    }
    if (props.creationState?.kind === "preparing") {
      // The feed shows worktree setup in place, so only a plain start needs the pill.
      if (props.worktreeSetup || props.creationState.preparingWorktree) return null;
      return { kind: "preparing", label: "Starting…" };
    }
    if (props.creationState?.kind === "failed") {
      return null;
    }
    const childInput = childThreadInputs[0];
    if (childInput && contentPresentationKind === "ready") {
      return {
        kind: "child-input",
        label: childThreadInputsTitle(childThreadInputs),
        accessibilityLabel: `Open ${childInput.hasPendingApprovals ? "approval" : "question"} from ${childInput.title}`,
        onPress: () => {
          Keyboard.dismiss();
          openLinkedThread({ environmentId: childInput.environmentId, threadId: childInput.id });
        },
      };
    }
    if (props.isCompacting && contentPresentationKind === "ready") {
      return { kind: "compacting" };
    }
    if (pendingBackgroundWork !== null && contentPresentationKind === "ready") {
      return {
        kind: "background",
        label: pendingBackgroundWork.title,
        accessibilityLabel: `${pendingBackgroundWork.title}: ${pendingBackgroundWork.items
          .map((item) => item.label)
          .join(", ")}`,
        waiting: pendingBackgroundWork.waiting,
        onPress: () => {
          Keyboard.dismiss();
          navigation.navigate("ThreadBackgroundWork", {
            environmentId: props.environmentId,
            threadId: props.selectedThread.id,
          });
        },
        action: {
          label: statusPending ? "Stopping..." : "Stop",
          accessibilityLabel: "Stop background work",
          disabled: !props.canOperateThread || statusPending,
… (2802 more characters in traces.json.gz)
```

## Turn 18

Thinking:

```
Earlier, while working, the floating status preempted the lower-priority ones like background, lifecycle, goal, and extension. Now the goal pill, lifecycle, and the "Pi · ..." extension status can show during working, which may be intended since the pill row only shows statuses that need it. I still need to check how the extension status was handled before, since working used to take precedence over it and the extensionStatus prop was rendering it.

I'm checking whether the working pill was the thing carrying the Stop button for the running turn. If it was, dropping that status from the mobile view would also drop the ability to stop a turn from there, so I need to look at FloatingWorkingControl.


```

**shell** (completed)

```sh
cd apps/mobile/src/features/threads && sed -n 100,330p floating-working-control.tsx
```

Output:

```
    Math.min(overlayWidth, windowWidth) -
      reservedWidth -
      (action !== null ? actionWidth : 0) -
      (hasQueue ? queueWidth : 0) -
      (hasAgents ? agentsWidth : 0) -
      (hasPreview ? previewWidth : 0),
  );
  const labelWidth = Math.max(
    0,
    availableLabelWidth - (extensionStatus === null ? 0 : extensionWidth),
  );
  const separationProgress = useSharedValue(props.showScrollToEnd ? 1 : 0);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- animates the Reanimated separation value when scroll-to-end visibility changes
  useEffect(() => {
    separationProgress.set(withTiming(props.showScrollToEnd ? 1 : 0, CONTROL_TIMING));
  }, [props.showScrollToEnd, separationProgress]);

  const lift = props.lift;
  const liftStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: -(lift?.value ?? 0) }],
  }));
  const arrowTransformStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: -CONTROL_SEPARATION * (1 - separationProgress.value) }],
  }));
  const arrowContentStyle = useAnimatedStyle(() => ({
    opacity: separationProgress.value,
  }));

  // Animate an in-flow sizer for native glass layout. Measure labels at fixed width to avoid repeated animation retargeting.
  const capsuleWidth = useSharedValue<number | null>(null);
  const measuredWidthRef = useRef<number | null>(null);
  const handleLabelLayout = (event: LayoutChangeEvent) => {
    const width = event.nativeEvent.layout.width;
    if (width === measuredWidthRef.current) {
      return;
    }
    const first = measuredWidthRef.current === null;
    measuredWidthRef.current = width;
    capsuleWidth.set(first ? width : withTiming(width, CONTROL_TIMING));
  };
  const hasStatus = props.status !== null;
  const hasCapsule = hasStatus || hasQueue || hasAgents || hasPreview;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- clears the Reanimated capsule width value and measured width when the status goes away
  useEffect(() => {
    if (!hasStatus) {
      measuredWidthRef.current = null;
      capsuleWidth.set(null);
    }
  }, [capsuleWidth, hasStatus]);
  const capsuleStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: CONTROL_SEPARATION * (1 - separationProgress.value) }],
  }));
  const capsuleSizerStyle = useAnimatedStyle(() => ({
    width: capsuleWidth.value ?? 0,
  }));

  if (!hasCapsule && !props.showScrollToEnd) {
    return null;
  }

  const previewCompact =
    hasStatus ||
    hasAgents ||
    hasQueue ||
    (props.devicePreview !== null && props.browserPreview !== null);
  const statusInteractive =
    props.status?.kind === "connection" ||
    props.status?.kind === "extension" ||
    props.status?.kind === "child-input" ||
    props.status?.kind === "background";
  const capsuleInteractive =
    statusInteractive ||
    extensionStatus !== null ||
    action !== null ||
    hasQueue ||
    hasAgents ||
    hasPreview;
  const statusContent =
    props.status !== null ? (
      <View
        pointerEvents={statusInteractive ? "box-none" : "none"}
        className="h-11 items-center justify-center overflow-hidden"
      >
        <Animated.View className="h-11" style={capsuleSizerStyle} />
        <View
          pointerEvents={statusInteractive ? "box-none" : "none"}
          className="absolute h-11 items-center justify-center"
          style={{ width: labelWidth }}
        >
          <FloatingStatusLabel
            key={
              props.status.kind === "compacting" || props.status.kind === "extension"
                ? props.status.kind
                : `${props.status.kind}:${props.status.label}`
            }
            status={props.status}
            onLayout={handleLabelLayout}
          />
        </View>
      </View>
    ) : null;

  const capsuleContent = (
    <View className="flex-row items-center">
      {statusContent}
      {extensionStatus !== null ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={extensionSta
… (5474 more characters in traces.json.gz)
```

## Turn 19

Thinking:

```
I'm checking how the Pi extension status shows up in the capsule now: it appears alongside the compacting, background, goal, and lifecycle kinds, and when no status is set but an extension status exists, the floating status takes the extension kind. That means it still shows while working, just as a segment next to "Working" did before, so that looks fine. Next I'm looking at how the floating control handles the scroll-to-end button.

Next I'm checking whether the floating control still renders when `showFloatingStatus` is false, since that also decides how much bottom padding is reserved and where the scroll-to-end button sits.


```

**shell** (completed)

```sh
cd apps/mobile/src/features/threads && rg -n "showFloatingStatus|showWorkingControl" ThreadDetailScreen.tsx
```

Output:

```
877:  const showWorkingControl = floatingStatus !== null;
878:  const showFloatingStatus =
879:    showWorkingControl ||
1044:        (questionInFlow && showFloatingStatus ? FLOATING_WORKING_CONTROL_COVERAGE : 0),
1120:  const floatingCoverageTarget = showFloatingStatus ? FLOATING_WORKING_CONTROL_COVERAGE : 0;
1496:                        (showFloatingStatus ? FLOATING_WORKING_CONTROL_COVERAGE : 0)

```

## Turn 20

**shell** (completed)

```sh
cd apps/mobile/src/features/threads && sed -n 1030,1050p ThreadDetailScreen.tsx; sed -n 1110,1140p ThreadDetailScreen.tsx; sed -n 1480,1510p ThreadDetailScreen.tsx; sed -n 1570,1620p ThreadDetailScreen.tsx
```

Output:

```
  const screenAreaHeight = screenHeight ?? windowHeight;
  const draftViewportHeight = screenAreaHeight - navigationHeaderHeight - liveKeyboardHeight;
  // The question card reads the keyboard frame on the UI thread, in the same frame the sticky
  // view translates, so it gets the full height while the keyboard is closed and never crosses
  // the header while the keyboard moves.
  const { height: keyboardTranslation } = useReanimatedKeyboardAnimation();
  const pendingUserInputMaxHeight = useDerivedValue(() =>
    derivePendingUserInputMaxHeight({
      windowHeight: screenAreaHeight,
      keyboardHeight: keyboardStickyEnabled ? -keyboardTranslation.value : 0,
      navigationHeaderHeight,
      // An in-flow question shares the room above it with the floating control.
      composerOverlapHeight:
        composerBottomInset +
        (questionInFlow && showFloatingStatus ? FLOATING_WORKING_CONTROL_COVERAGE : 0),
    }),
  );
  // A question pads itself clear of the bottom inset, below the card's own height limit.
  const questionBottomInset = activeUserInputRequestId !== null ? composerBottomInset : 0;
  const composerPanelsHeightStyle = useAnimatedStyle(() => ({
    maxHeight: pendingUserInputMaxHeight.value + questionBottomInset,
  // being revealed, and animating the inset downward drifted the short-content
  // end anchor.
  const userInputInsetProgress = useDerivedValue<number>(() => {
    if (userInputMotion === "collapsed") return 0;
    return userInputMotion === "fresh" ? 1 : withTiming(1, USER_INPUT_TOGGLE_TIMING);
  }, [userInputMotion]);
  const userInputCardCoverage = useSharedValue(0);
  const composerPopoverHeight = useSharedValue(0);
  const { freeze, scrollMessageToEnd } = useKeyboardScrollToEnd({ listRef });
  const reduceMotion = useReducedMotion();
  const floatingCoverageTarget = showFloatingStatus ? FLOATING_WORKING_CONTROL_COVERAGE : 0;
  const floatingControlCoverage = useDerivedValue(
    () => withTiming(floatingCoverageTarget, { duration: 180, reduceMotion: ReduceMotion.System }),
    [floatingCoverageTarget],
  );
  const userInputCoverageApplies = Platform.OS === "ios" && activeUserInputRequestId !== null;
  const questionStatusSpace = useAnimatedStyle(() => ({ height: floatingControlCoverage.value }));
  const combinedContentInsetEndAdjustment = useSharedValue(estimatedOverlayHeight);
  useAnimatedReaction(
    () =>
      questionInFlow
        ? 0
        : contentInsetEndAdjustment.value +
          floatingControlCoverage.value +
          (userInputCoverageApplies
            ? userInputInsetProgress.value * userInputCardCoverage.value
            : 0),
    (value) => {
      combinedContentInsetEndAdjustment.set(value);
    },
    [questionInFlow, userInputCoverageApplies],
                  latestRun={props.activityRun}
                  activeWorkStartedAt={props.activeWorkStartedAt}
                  runlessWorkActive={props.runlessWorkActive ?? false}
                  listRef={listRef}
                  freeze={freeze}
                  anchorMessageId={anchorMessageId}
                  jumpToMessageId={jumpMessageLoaded ? jumpMessageId : null}
                  onJumpedToMessage={() => finishThreadMessageJump(selectedThreadKey)}
                  contentInsetEndAdjustment={combinedContentInsetEndAdjustment}
                  keyboardOffset={composerKeyboardOffset}
                  sendingWithKeyboard={sendingWithKeyboard}
                  fitShortFeedToViewport={questionInFlow && !isKeyboardVisible}
                  contentBottomInset={
                    questionInFlow
                      ? 0
                      : estimatedOverlayHeight +
                        (showFloatingStatus ? FLOATING_WORKING_CONTROL_COVERAGE : 0)
                  }
                  contentMaxWidth={contentMaxWidth}
                  historyControls={props.historyControls}
                  contentSideInsets={deriveContentSideInsets(nativeMetrics)}
                  layoutVariant={layoutVariant}
… (2944 more characters in traces.json.gz)
```

## Turn 21

Thinking:

```
I'm checking the "preparing" status, the "Starting…" pill, which earlier was kept in place by the pending message so the row wouldn't shift. I removed that reservation, so a plain start that creates a thread still shows the status, which looks fine. I also need to look at the child-input and stop statuses, since the PR keeps the "preparing" pill and I'm wondering when it goes away.

I'm checking whether removing the reservation makes the preparing pill drop out once the run starts, which would shift the row mid-turn. Before, preparing went straight into working and the row held still; now it seems to release early, a shift of about 50pt on every new non-worktree thread. The stop status may add and remove a row too, and auto compaction mid-turn could cause a similar shift, which would be a regression.

I'm weighing whether the "Starting…" pill dropping out once the run begins would shift the row mid-turn, since removing the reservation makes that release earlier. Several other mid-turn statuses, like compacting, child-input, and the stop pill, now add and remove a row during the turn where before they just swapped the label within the already-held row. That looks like a candidate regression worth checking, though I still need to find where the stop button lives.

Next I'm checking how RunFoldWorking compares to RunFoldButton in height, since the swap happens at the end of the turn and the row has to stay put. I'm also confirming the per-second clock only ticks on the one live row, which looks fine.


```

**shell** (completed)

```sh
cd apps/mobile/src/features/threads && sed -n 1670,1760p ThreadFeed.tsx; rg -n "TURN_FOLD_HEIGHT" ThreadFeed.tsx
```

Output:

```
  );
}

function RunFoldButton({
  entry,
  environmentId,
  threadId,
  onToggle,
  rowSizing,
  iconColor,
}: {
  entry: Extract<ThreadFeedEntry, { type: "run-fold" }>;
  environmentId: EnvironmentId;
  threadId: ThreadId;
  onToggle: (runId: RunId) => void;
  rowSizing: ReturnType<typeof deriveThreadWorkLogSizing>;
  iconColor: ColorValue;
}) {
  const loadWork = useAtomCommand(threadEnvironment.loadEarlierHistory, { reportFailure: false });
  const anchorsKey = entry.deferredWorkItemIds?.join("\n") ?? "";
  const [failed, setFailed] = useState(false);
  const load = () => {
    if (!anchorsKey) return;
    void Promise.all(
      anchorsKey
        .split("\n")
        .map((workAnchorId) => loadWork({ environmentId, input: { threadId, workAnchorId } })),
    ).then((results) =>
      setFailed(
        results.some((result) => result._tag === "Failure" || result.value._tag === "error"),
      ),
    );
  };
  const loadOnExpand = useEffectEvent(load);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Restored expanded folds load their deferred server history on mount.
  useEffect(() => {
    if (entry.expanded && anchorsKey && environmentId && threadId) loadOnExpand();
  }, [entry.expanded, anchorsKey, environmentId, threadId]);
  const error = anchorsKey && failed ? "Couldn't load work. Tap to retry." : null;
  const loading = entry.expanded && anchorsKey !== "" && !failed;
  const toggle = () => {
    setFailed(false);
    if (error && entry.expanded) load();
    else onToggle(entry.runId);
  };

  return (
    <View className="min-w-0 flex-1">
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: entry.expanded, busy: loading }}
        onPress={toggle}
        hitSlop={4}
        className="min-h-11 min-w-0 flex-1 flex-row items-center gap-2"
        style={{ minHeight: Math.max(TURN_FOLD_HEIGHT - 3.5, rowSizing.estimatedRowHeight) }}
      >
        <Text
          key={rowSizing.textSizeKey}
          numberOfLines={1}
          className="shrink font-t3-medium text-sm tabular-nums text-foreground-muted"
        >
          {entry.label}
          {error ? ` · ${error}` : ""}
        </Text>
        <ThreadDisclosureChevron
          expanded={entry.expanded}
          collapsedDirection="right"
          size={15}
          tintColor={iconColor}
        />
      </Pressable>
      {loading ? (
        <View
          accessible={false}
          importantForAccessibility="no-hide-descendants"
          className="gap-2 px-1 pb-2"
        >
          {(["40%", "60%", "33%"] as const).map((width) => (
            <View key={width} className="flex-row items-center gap-2">
              <View className="size-3 rounded bg-subtle-strong" />
              <View className="h-2.5 rounded-full bg-subtle-strong" style={{ width }} />
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

function renderFeedEntry(
  info: { item: ThreadFeedRow; index: number },
315:const TURN_FOLD_HEIGHT = 42;
1660:      style={{ minHeight: Math.max(TURN_FOLD_HEIGHT - 3.5, props.rowSizing.estimatedRowHeight) }}
1724:        style={{ minHeight: Math.max(TURN_FOLD_HEIGHT - 3.5, rowSizing.estimatedRowHeight) }}

```

## Turn 22

Thinking:

```
I'm checking whether anything in the mobile code treats run-fold rows specially, by id or by type, such as item types, size estimates, scroll anchoring, or the latest-prompt anchoring. I'll search mobile src for "run-fold" to find out.


```

**shell** (completed)

```sh
cd apps/mobile/src && rg -n '"run-fold"|run-fold:' --glob '!*.test.*'
```

Output:

```
lib/threadActivity.ts:249:      readonly type: "run-fold";
lib/threadActivity.ts:356:  Extract<ThreadFeedEntry, { readonly type: "run-fold" }>
lib/threadActivity.ts:1100:      return presented.some((row) => row.type === "run-fold" && row.runId === steerKey)
lib/threadActivity.ts:1375:    { readonly type: "run-fold" | "work-toggle" | "thinking" | "viewed-images" }
lib/threadActivity.ts:1654:      { readonly type: "run-fold" | "work-toggle" | "thinking" | "viewed-images" }
lib/threadActivity.ts:1669:      entry.type === "run-fold" ||
lib/threadActivity.ts:1781:          type: "run-fold",
lib/threadActivity.ts:1782:          id: `run-fold:${fold.runId}`,
lib/threadActivity.ts:1873:      (row.type === "run-fold" || row.type === "work-toggle") &&
lib/threadActivity.ts:1876:      (row.type === "run-fold" || !workRowByRunId.has(row.runId))
lib/threadActivity.ts:1978:let cachedLiveRunFoldRow: Extract<ThreadFeedEntry, { readonly type: "run-fold" }> | null = null;
lib/threadActivity.ts:1983:      type: "run-fold",
lib/threadActivity.ts:1984:      id: `run-fold:${runId}`,
lib/threadActivity.ts:2023:    { readonly type: "run-fold" | "work-toggle" | "thinking" | "viewed-images" }
features/threads/ThreadFeed.tsx:1681:  entry: Extract<ThreadFeedEntry, { type: "run-fold" }>;
features/threads/ThreadFeed.tsx:1830:  if (entry.type === "run-fold") {
features/threads/ThreadFeed.tsx:3772:    preserveDisclosurePosition(`run-fold:${runId}`);
features/threads/ThreadFeed.tsx:3801:      case "run-fold":
features/threads/thread-feed-item-size.ts:13:    case "run-fold":

```

## Turn 23

**shell** (completed)

```sh
cd apps/mobile/src/lib && sed -n 1080,1115p threadActivity.ts; sed -n 340,370p threadActivity.ts; rg -n "steerKey|function .*Steer" threadActivity.ts | head -20
```

Output:

```
  feed: ReadonlyArray<ThreadFeedEntry>,
  entryId: string,
  presented: ReadonlyArray<{ readonly type: string; readonly runId?: RunId | null }>,
): RunId | null {
  let runlessKey: RunId | null = null;
  const lastSteerIdByRunId = new Map<RunId, string>();
  for (const entry of feed) {
    if (entry.type !== "message") continue;
    if (entry.message.role === "user") {
      if (entry.id === entryId) return null;
      if (isSteerMessage(entry.message) && entry.message.runId != null) {
        lastSteerIdByRunId.set(entry.message.runId, entry.id);
      }
      runlessKey = entry.message.runId == null ? RunId.make(`runless:${entry.id}`) : null;
    } else if (entry.id === entryId) {
      const runId = entry.message.runId ?? runlessKey;
      const steerId = runId === null ? undefined : lastSteerIdByRunId.get(runId);
      if (runId === null || steerId === undefined) return runId;
      // Tool visibility can drop all output before the steer, leaving no split.
      const steerKey = steerFoldRunId(runId, steerId);
      return presented.some((row) => row.type === "run-fold" && row.runId === steerKey)
        ? steerKey
        : runId;
    }
  }
  return null;
}

function steerFoldRunId(runId: RunId, steerEntryId: string): RunId {
  return RunId.make(`${runId}:steer:${steerEntryId}`);
}

function feedEntryFoldRunId(entry: ThreadFeedEntry, runlessKey: RunId | null): RunId | null {
  if (entry.type === "message") {
    return entry.message.role === "assistant" ? (entry.message.runId ?? runlessKey) : null;
  }
const activityGroupsCache = new WeakMap<ThreadFeedActivity, ThreadFeedActivityGroup>();
const failedActivityGroupsCache = new WeakMap<
  ThreadFeedActivityGroup,
  ReadonlyArray<ThreadFeedActivityGroup>
>();
const presentedActivityGroupsCache = new WeakMap<
  ThreadFeedActivityGroup,
  {
    readonly activeRunId: RunId | null;
    readonly isWorking: boolean;
    readonly activeTail: boolean;
    readonly rows: ReadonlyArray<ThreadFeedEntry>;
  }
>();
const runFoldRowsCache = new WeakMap<
  ThreadFeedEntry,
  Extract<ThreadFeedEntry, { readonly type: "run-fold" }>
>();
let cachedThinkingRow: Extract<ThreadFeedEntry, { readonly type: "thinking" }> | null = null;

export function isContextCompactionActivityGroup(entry: ThreadFeedActivityGroup): boolean {
  return (
    entry.activities.length === 1 && entry.activities[0]?.projectedItem.item.type === "compaction"
  );
}

export function threadFeedCompactionLabels(feed: ReadonlyArray<ThreadFeedEntry>) {
  const labelsByRunId = new Map<RunId, { title: string; compacting: string }>();
  const labelsByEntryId = new Map<string, { title: string; compacting: string }>();
  const pendingResumeAgeByRunId = new Map<RunId, string>();
  for (const entry of feed) {
1099:      const steerKey = steerFoldRunId(runId, steerId);
1100:      return presented.some((row) => row.type === "run-fold" && row.runId === steerKey)
1101:        ? steerKey
1518:function isSteerMessage(message: ThreadFeedMessage): boolean {

```

## Turn 24

Thinking:

```
I'm checking whether deriveThreadFeedRunFolds folds the earlier segments of a steered run while it's still working, and if so, whether those folds use the R:steer ids or the plain R id. The first segment's fold would be run-fold:R, which could clash with the live fold, so I'll read the function, especially the active-run path.


```

**shell** (completed)

```sh
cd apps/mobile/src/lib && sed -n 1139,1300p threadActivity.ts
```

Output:

```
function deriveThreadFeedRunFolds(
  feed: ReadonlyArray<ThreadFeedEntry>,
  latestRun: ThreadFeedLatestRun | null,
  runlessWorkActive: boolean,
  feedFailedRunIds: ReadonlySet<RunId>,
): ReadonlyMap<string, ThreadFeedRunFold> {
  const terminalAssistantMessageIdByRun = new Map<RunId, string>();
  const retainedAnswerIds = finalAnswerIds(feed);
  const interruptedRunIds = new Set<RunId>();
  const failedRunIds = new Set(feedFailedRunIds);
  const promptIndexByRunId = new Map<RunId, number>();
  for (const [index, entry] of feed.entries()) {
    if (
      entry.type !== "message" ||
      entry.message.role !== "user" ||
      entry.message.inputIntent === "steer" ||
      entry.message.inputIntent === "promoted_queued_to_steer"
    ) {
      continue;
    }
    const runId = entry.message.runId;
    if (runId != null && !promptIndexByRunId.has(runId)) promptIndexByRunId.set(runId, index);
  }
  const groupsByRunId = new Map<
    RunId,
    {
      entries: ThreadFeedEntry[];
      startBoundary: string | null;
      /** Each steer after the run has output starts a segment at this index into `entries`. */
      steerSegments: Array<{ startIndex: number; steer: ThreadFeedEntry }>;
    }
  >();
  let runlessKey: RunId | null = null;
  let responseKey: RunId | null = null;
  let pendingUserBoundary: string | null = null;
  for (const [index, entry] of feed.entries()) {
    if (entry.type === "message" && entry.message.role === "user") {
      const steerGroup =
        isSteerMessage(entry.message) && entry.message.runId != null
          ? groupsByRunId.get(entry.message.runId)
          : undefined;
      if (steerGroup && steerGroup.entries.length > 0) {
        // Back-to-back steers split once, after the last of them.
        if (steerGroup.steerSegments.at(-1)?.startIndex === steerGroup.entries.length) {
          steerGroup.steerSegments.pop();
        }
        steerGroup.steerSegments.push({ startIndex: steerGroup.entries.length, steer: entry });
      }
      pendingUserBoundary = entry.message.createdAt;
      runlessKey = entry.message.runId == null ? RunId.make(`runless:${entry.id}`) : null;
      responseKey = entry.message.runId ?? runlessKey;
      continue;
    }
    const ownRunId = feedEntryFoldRunId(entry, runlessKey);
    if (!ownRunId) continue;
    // Resumed subagents keep their original turn position and fold, leaving later run folds under their own prompts.
    const runId =
      responseKey !== null && (promptIndexByRunId.get(ownRunId) ?? -1) > index
        ? responseKey
        : ownRunId;
    let group = groupsByRunId.get(runId);
    if (!group) {
      group = { entries: [], startBoundary: pendingUserBoundary, steerSegments: [] };
      pendingUserBoundary = null;
      groupsByRunId.set(runId, group);
    }
    group.entries.push(entry);
    if (entry.type === "message") {
      terminalAssistantMessageIdByRun.set(runId, entry.id);
    }
    if (entry.type !== "activity-group") continue;
    for (const activity of entry.activities) {
      const item = activity.projectedItem.item;
      if (item.type === "run_interrupt_result") interruptedRunIds.add(runId);
      if (
        runId === runlessKey &&
        item.type === "error" &&
        item.status === "failed" &&
        item.parentItemId === null
      ) {
        failedRunIds.add(runId);
      }
    }
  }

  const activeRunId = unsettledRunId(latestRun);
  const foldsByAnchorId = new Map<string, ThreadFeedRunFold>();
  for (const [runId, group] of groupsByRunId) {
    if (
      runId === activeRunId ||
      (runlessWorkActive && runId === runlessKey) ||
      interruptedRunIds.has(runId) ||
      failedRunIds.has(runId) ||
      group.entries.some((entry) => entry.type === "message" && entry.message.streaming)
    ) {
      continue;
    }
    const terminalAssistantId = terminalAssistantMessageIdByRun.get(runId);
    // Folded dividers lose their place in the turn, so only the latest stays visible.
    const visibleCompactionId = group.e
… (2744 more characters in traces.json.gz)
```

## Turn 25

Thinking:

```
Skipping the active run left no duplicates to worry about. I'm noticing that resumed subagents keep their original turn position, so entries tied to a run that appear before that run's prompt get grouped under the earlier response key. The live fold logic stays unready until the prompt arrives, which looks right. I'm now turning to the reverse case in the run-folds derivation.

I'm checking the interrupted-run path next. Runs that end failed or get stopped by the user lose their fold once they settle, so the live row could vanish and shift the layout. I want to confirm whether a stop actually creates the interrupt result item that triggers this.


```

**shell** (completed)

```sh
cd apps/mobile/src/lib && rg -n "run_interrupt_result" threadActivity.ts threadActivity.test.ts | head; rg -n "You stopped" threadActivity.test.ts | head
```

Output:

```
threadActivity.test.ts:195:      type: "run_interrupt_result",
threadActivity.test.ts:227:          type: "run_interrupt_result",
threadActivity.test.ts:249:  ).toContain("run_interrupt_result");
threadActivity.ts:573:    case "run_interrupt_result":
threadActivity.ts:641:    case "run_interrupt_result":
threadActivity.ts:701:    case "run_interrupt_result":
threadActivity.ts:1212:      if (item.type === "run_interrupt_result") interruptedRunIds.add(runId);
threadActivity.ts:2474:      (item.type === "run_interrupt_result" &&

```

## Turn 26

**shell** (completed)

```sh
cd apps/mobile/src/lib && sed -n 2465,2485p threadActivity.ts; sed -n 185,250p threadActivity.test.ts
```

Output:

```
    )
      continue;
    if (
      item.type === "user_message" &&
      foldedAnswerRunIdByMessageId.get(item.messageId) === item.runId
    )
      continue;
    if (
      item.type === "run_interrupt_request" ||
      (item.type === "run_interrupt_result" &&
        item.runId !== null &&
        compactPromptRunIds.has(item.runId) &&
        compactedRunIds.has(item.runId))
    ) {
      continue;
    }
    const attemptId = resolveAttemptId(item);
    const cached = projectedEntriesCache.get(row);
    if (cached?.attemptId === attemptId) {
      for (const entry of cached.entries) {
        entries.push(entry);
      ...base("compaction", "2026-06-20T00:00:02.000Z", 1),
      type: "compaction",
      driver: ProviderDriverKind.make("claude"),
      status: "interrupted",
    },
    1,
  );
  const interrupted = projected(
    {
      ...base("interrupt-result", "2026-06-20T00:00:03.000Z", 2),
      type: "run_interrupt_result",
      status: "interrupted",
      message: "Skipped compaction to send a queued message",
    },
    2,
  );
  const rows = deriveThreadFeedPresentation(
    buildThreadFeed([prompt, compaction, interrupted]),
    {
      runId,
      status: "interrupted",
      startedAt: "2026-06-20T00:00:01.000Z",
      completedAt: "2026-06-20T00:00:03.000Z",
    },
    new Set(),
  );

  expect(rows.map((entry) => entry.type)).toEqual(["activity-group"]);
  expect(
    rows[0]?.type === "activity-group"
      ? rows[0].activities.map((a) => a.projectedItem.item.type)
      : null,
  ).toEqual(["compaction"]);
});

it("keeps the interrupted row for a compaction stopped before its provider started", () => {
  const rows = deriveThreadFeedPresentation(
    buildThreadFeed([
      projected({ ...userMessage(), text: "/compact" }, 0),
      projected(
        {
          ...base("interrupt-result", "2026-06-20T00:00:03.000Z", 1),
          type: "run_interrupt_result",
          status: "interrupted",
          message: "Run interrupted before provider start",
        },
        1,
      ),
    ]),
    {
      runId,
      status: "interrupted",
      startedAt: "2026-06-20T00:00:01.000Z",
      completedAt: "2026-06-20T00:00:03.000Z",
    },
    new Set(),
  );

  expect(
    rows.flatMap((entry) =>
      entry.type === "activity-group"
        ? entry.activities.map((activity) => activity.projectedItem.item.type)
        : [],
    ),
  ).toContain("run_interrupt_result");
});

```

## Turn 27

Thinking:

```
I'm checking whether a user hitting Stop produces a run_interrupt_result, which I think it does ("Run interrupted"), meaning stopped turns would lose the fold. That makes it a strong candidate, about a 3 out of 3 on my confidence scale. I also need to confirm that a run_interrupt_result arriving while the run is still running, before it settles, is handled, and it looks fine. Next I'll look at how thread-feed-item-size.ts sizes run folds, specifically whether the estimate depends on the label.


```

**shell** (completed)

```sh
cd apps/mobile/src/features/threads && sed -n 1,40p thread-feed-item-size.ts; sed -n 3760,3810p ThreadFeed.tsx; sed -n 1825,1870p ThreadFeed.tsx
```

Output:

```
import { THREAD_WORK_ROW_MIN_HEIGHT } from "../../lib/layout";
import type { ThreadFeedEntry } from "../../lib/threadActivity";

// Content-driven rows must be measured by LegendList: returning a fixed size
// makes the list skip native measurement entirely.
const TURN_FOLD_HEIGHT = 42;
const WORK_GROUP_TOGGLE_HEIGHT = THREAD_WORK_ROW_MIN_HEIGHT;

export function resolveThreadFeedFixedItemSize(
  entryType: ThreadFeedEntry["type"],
): number | undefined {
  switch (entryType) {
    case "run-fold":
      return TURN_FOLD_HEIGHT;
    case "work-toggle":
      return WORK_GROUP_TOGGLE_HEIGHT;
    case "activity-group":
    case "message":
      return undefined;
  }
}
      const expanded = !(current.expandedWorkRows[rowId] ?? false);
      return {
        ...current,
        expandedWorkRows: { ...current.expandedWorkRows, [rowId]: expanded },
        ...(groupId === undefined
          ? {}
          : { expandedWorkGroups: { ...current.expandedWorkGroups, [groupId]: expanded } }),
      };
    });
  };

  const onToggleTurnFold = (runId: RunId) => {
    preserveDisclosurePosition(`run-fold:${runId}`);
    setInteractionState((current) => {
      const next = new Set(current.expandedTurnIds);
      if (next.has(runId)) {
        next.delete(runId);
      } else {
        next.add(runId);
      }
      return { ...current, expandedTurnIds: next };
    });
  };

  const onPressPreview = (source: FilePreviewSource) => {
    markdownLinkRequest.current?.abort();
    openPreview(markdownLinkScope, { file: source });
  };

  // Without this, every row above the viewport is assumed to be
  // estimatedItemSize tall, and scrolling up through unmeasured content
  // corrects each row's height as it mounts — the feed visibly jumps.
  const getFixedItemSize = (entry: ThreadFeedRow) => {
    if (entry.type === "guest-pending") return undefined;
    if (entry.type === "html-render") {
      return htmlRenderRowHeight(htmlRenderFrameHeight(entry.render, contentWidth));
    }
    if (workRowSizing.fixedRowHeight === undefined || entry.checkpointSummary) {
      return undefined;
    }
    switch (entry.type) {
      case "run-fold":
        return resolveThreadFeedFixedItemSize(entry.type);
      case "work-toggle":
        return entry.thought ? undefined : WORK_GROUP_TOGGLE_HEIGHT;
      case "thinking":
        return WORK_GROUP_TOGGLE_HEIGHT;
      case "activity-group":
        if (entry.activities[0]?.projectedItem.item.type === "subagent") {
          return undefined;
        }
        )}
      />
    );
  }

  if (entry.type === "run-fold") {
    return (
      <View className="mb-1 flex-row items-center border-b border-border-subtle px-2">
        {entry.workingSince ? (
          <RunFoldWorking
            environmentId={props.environmentId}
            startedAt={entry.workingSince}
            rowSizing={props.workRowSizing}
          />
        ) : (
          <RunFoldButton
            key={entry.id}
            entry={entry}
            environmentId={props.environmentId}
            threadId={props.threadId}
            onToggle={props.onToggleTurnFold}
            rowSizing={props.workRowSizing}
            iconColor={iconSubtleColor}
          />
        )}
        {entry.checkpointSummary ? (
          <TurnDiffStat
            checkpoint={entry.checkpointSummary}
            onOpenTurnDiff={props.onOpenTurnDiff}
          />
        ) : null}
      </View>
    );
  }

  if (entry.type === "thinking") {
    return (
      <ThreadThinkingRow
        rowSizing={props.workRowSizing}
        iconSubtleColor={iconSubtleColor}
        label={entry.label}
        providerStartingLabel={entry.providerStartingLabel}
      />
    );
  }


```

## Turn 28

Thinking:

```
I'm checking a few likely spots for bugs here: getItemType and the RunFoldButton keys look fine. The duplicate-key concern stands, since LegendList's keyExtractor relies on id and duplicates would cause rendering problems. I'm also checking whether liveFoldReady correctly depends on a user message matching the current run id.

Now I'm checking whether the thread-level feed instances could thrash the cached live run fold row in split view. That seems low-impact, so I'll either skip it or note it as a minor candidate. I'm also comparing the removed queued-message check against the offline outbox case, and it looks fine since the row still shows when disconnected.

I'm treating the collapse of the row at creation-finish as a separate candidate, since it has a different trigger. I also want to check that removing the acknowledged reservation is intended for existing threads, where no pill shows now. Last, I'm looking at whether the floating status label's fallback to "preparing" could catch kinds that should not show it.


```

**shell** (completed)

```sh
cd apps/mobile/src/features/threads && sed -n 400,560p floating-working-control.tsx | rg -n "props.status.kind" ; sed -n 1,80p floating-working-status.ts | rg -n "kind"
```

Output:

```
2:  if (props.status.kind === "extension") {
19:  if (props.status.kind === "compacting") {
22:  if (props.status.kind === "child-input") {
39:  if (props.status.kind === "connection") {
63:  if (props.status.kind === "lifecycle") {
83:  if (props.status.kind === "background") {
105:  if (props.status.kind === "stop") {
129:  if (props.status.kind === "goal") {
11:  | { readonly kind: "compacting" }
13:      readonly kind: "child-input";
19:      readonly kind: "background";
27:      readonly kind: "lifecycle";
33:      readonly kind: "stop";
38:  | { readonly kind: "goal"; readonly label: string; readonly accessibilityLabel: string }
39:  | { readonly kind: "extension"; readonly label: string; readonly onPress: () => void }
40:  | { readonly kind: "preparing"; readonly label: string }
42:      readonly kind: "connection";
57:    kind: "connection",
65:      kind: "connection",
75:        kind: "connection",

```

## Turn 29

Thinking:

```
Checking whether anything else depends on the "working" kind of FloatingWorkingStatus, such as tests or the web app, since a typecheck would surface those. I'll run a quick search for `kind: "working"` in the mobile code.


```

**shell** (completed)

```sh
cd apps/mobile && rg -n 'kind === "working"|kind: "working"' src | head; rg -n "useVisibleSecondClock" src --glob '!*.test.*' | head; sed -n 1,60p src/features/threads/use-visible-second-clock.ts
```

Output:

```
src/features/threads/ThreadWorkflowGroup.tsx:35:import { useVisibleSecondClock } from "./use-visible-second-clock";
src/features/threads/ThreadWorkflowGroup.tsx:285:  const nowMs = useVisibleSecondClock(isActiveSubagentStatus(timing.status));
src/features/threads/ThreadFeed.tsx:7:import { useVisibleSecondClock } from "./use-visible-second-clock";
src/features/threads/ThreadFeed.tsx:1655:  const nowMs = toServerClock(props.environmentId, useVisibleSecondClock(true));
src/features/threads/thread-subagent-group.tsx:29:import { useVisibleSecondClock } from "./use-visible-second-clock";
src/features/threads/thread-subagent-group.tsx:40:  const nowMs = useVisibleSecondClock(live);
src/features/threads/worktree-setup-card.tsx:18:import { useVisibleSecondClock } from "./use-visible-second-clock";
src/features/threads/worktree-setup-card.tsx:50:  const now = useVisibleSecondClock(running || working);
src/features/threads/worktree-setup-card.tsx:181:  const now = useVisibleSecondClock(true);
src/features/threads/ProviderSubagentBar.tsx:13:import { useVisibleSecondClock } from "./use-visible-second-clock";
import { useIsFocused } from "@react-navigation/native";
import { secondTick } from "@t3tools/client-runtime/clock";
import { useSyncExternalStore } from "react";

import { useAppActive } from "../../lib/appState";
import { usePaneRole } from "../../components/ui/Pane";

const subscribeNever = () => () => undefined;

/**
 * Retained routes stay mounted when hidden, so an ungated tick would keep
 * re-rendering them. Every visible label shares one module-level tick.
 */
export function useVisibleSecondClock(enabled: boolean): number {
  const focused = useIsFocused();
  // The sidebar's route stays unfocused under the page beside it.
  const inSidebar = usePaneRole() === "sidebar";
  const appActive = useAppActive();
  const ticking = enabled && (focused || inSidebar) && appActive;
  // While paused the snapshot still reads the shared tick, so resuming shows
  // the current second rather than the one the clock stopped on.
  return useSyncExternalStore(
    ticking ? secondTick.subscribe : subscribeNever,
    secondTick.getSnapshot,
    secondTick.getSnapshot,
  );
}

```

## Turn 30

Thinking:

```
I'm checking whether ThreadFeed ever renders outside a navigation container, such as in a share or guest view, a preview, or tests, since useIsFocused would throw there. The feed's ThreadWorkflowGroup already relies on it, so that part is fine. I also recall that the old WorkingTimer's duration formatting handled the case where the current time is at or before the start time, so that's covered.

Next I'm checking the remaining smaller details: the duration format now reads "Working for 1m 5s" and shows "1m 0s" on whole minutes, which looks right. The test expectation for an ended provider turn now expects only the run fold on an empty feed, and since the PR is mobile-only I don't need a web counterpart. I'm also weighing a timer edge case where the turn has ended but the run stays unsettled for a long time, though the old pill behaved the same way, so I'll set it aside.

I'm checking the other places ThreadFeed might render, like a share view or tests, and whether checkpoint summaries could attach wrongly to a live run row. The checkpoint attach only applies from the tail start onward, so duplicate rows from a restart are handled too.

Confirming the restart case holds: the acknowledged entries are rebuilt as new objects, so the checkpoint attach starts at the acknowledgement index. Queued messages and pending thread creation don't enter the feed here, so there's no run to account for in those paths. Next I'll remove the probe test.


```

**shell** (completed)

```sh
git checkout apps/mobile/src/lib/threadActivity.test.ts && git status --short
```

Output:

```
Updated 1 path from the index
 D .repos/alchemy-effect/packages/cloudflare-runtime/src/rolldown/test/fixtures/cloudflare-imports/node_modules/@fixtures/cloudflare-builtins/index.js
 D .repos/alchemy-effect/packages/cloudflare-runtime/src/rolldown/test/fixtures/cloudflare-imports/node_modules/@fixtures/cloudflare-builtins/package.json
 D .repos/alchemy-effect/packages/cloudflare-runtime/src/rolldown/test/fixtures/module-resolution/node_modules/@fixtures/legacy-main-fields-package/browser.js
 D .repos/alchemy-effect/packages/cloudflare-runtime/src/rolldown/test/fixtures/module-resolution/node_modules/@fixtures/legacy-main-fields-package/main.js
 D .repos/alchemy-effect/packages/cloudflare-runtime/src/rolldown/test/fixtures/module-resolution/node_modules/@fixtures/legacy-main-fields-package/module.js
 D .repos/alchemy-effect/packages/cloudflare-runtime/src/rolldown/test/fixtures/module-resolution/node_modules/@fixtures/legacy-main-fields-package/package.json
 D .repos/alchemy-effect/packages/cloudflare-runtime/src/rolldown/test/fixtures/module-resolution/node_modules/@fixtures/module-resolution-package/feature.js
 D .repos/alchemy-effect/packages/cloudflare-runtime/src/rolldown/test/fixtures/module-resolution/node_modules/@fixtures/module-resolution-package/index.js
 D .repos/alchemy-effect/packages/cloudflare-runtime/src/rolldown/test/fixtures/module-resolution/node_modules/@fixtures/module-resolution-package/package.json
?? .review-history/

```

## Turn 31

Thinking:

```
Those two deletions were already there before me, so I'm leaving them alone. Next I'm drafting candidate findings: a restart duplicate at threadActivity.ts:1838 that I rate at certainty 4, and a live row after an acknowledged follow-up at the same line, rated 3. That second one differs from candidates 5 and 10, which are about the run's own prompt arriving late, since here the prompt is already projected and a later follow-up has been acknowledged. It resembles 10's fallback but is triggered differently.

I'm going through the remaining candidates: the mid-turn status changes that add and remove the pill row at ThreadDetailScreen line 878, the "Starting…" preparing pill that collapses once the run begins, and live rows that disappear when a run is stopped, interrupted, or fails. I'm leaving out the background-status one as not worth reporting, and the module-level shared cache as a low-certainty note.


```

I went through all five changed files and found five new defects, plus one weaker one. None of them repeats an item on the list.

**Confirmed with a test**
- **Duplicate "Working for" row.** Each new presentation pass can reuse rows from the previous one. The reused part can already hold the live row. If it ends at a follow-up message the server hasn't recorded yet, the fallback in `deriveThreadFeedPresentation` adds the live row again. My probe test called the function twice with the same entries and the same cache. The second result had two `run-fold:run-2` rows: one under the prompt and one after the follow-up.
- **Live row placed below a follow-up message.** If the run's prompt has arrived but its first output hasn't, and the user has already sent a follow-up, the live row lands after the follow-up. My probe gave `[…, "prompt-2", "ack-1", "run-fold:run-2", "live-activity-row"]`. Once the first output arrives, the row jumps up under the prompt. This differs from list items 5 and 10: there the run's own prompt is missing.

**Found by reading the code (not run)**
- **Pill row still shifts mid-turn.** The "Working" pill used to reserve the row for the whole turn. Compacting, Stopping…, a subagent's question and background work only swapped the label. Now each one adds and removes the row by itself, so the composer area shifts during the turn.
- **New threads shift when the run starts.** For a plain new thread, "Starting…" now reserves the row and releases it as soon as the run starts. Before, the Working pill took over the row, so it was released only once, at the end of the turn.
- **Stopped and failed turns lose the row.** The function that builds the settled folds makes none for runs that were stopped or failed. The live timer row then disappears when such a turn settles. The PR only mentions the bare-answer case.
- **Weaker: shared cache.** The live row is cached in one module-level variable shared by every feed on screen. Two feeds with working threads would keep replacing it, so both rows re-render on every pass.

I deleted my probe test afterwards. The deleted `.repos/...` files and `.review-history/` in `git status` were there before I started.

```json
{"candidates": [{"file": "apps/mobile/src/lib/threadActivity.ts", "line": 1838, "title": "Incremental restart at a later runless user message duplicates the live run-fold row (duplicate key run-fold:<runId>)", "body": "deriveThreadFeedPresentation can restart from a cached previous build: rows up to a restart (a user message) are reused via previous.rows.slice(0, rowsLength). The props.feed passed in by use-thread-composer-state includes acknowledged pending messages (runId null) appended after the projected feed, and those entries are recreated with `{...entry, acknowledged: true}` on every recompute, so firstChangedIndex lands on them and presentationRestart restarts there (no entry after it belongs to an earlier run, so the restart is allowed). The reused prefix already contains the live fold placed under the active run's prompt. In the new pass, sourceFeed only starts at the ack message, so liveFoldReady is true, no entry of the active run is visited, and the fallback `if (liveFold !== null && !liveFoldPlaced) result.push(liveFold)` appends the live row again. Result: two rows with id `run-fold:<runId>` (duplicate list keys in LegendList) and a second 'Working for' timer after the follow-up message. Reproduced with a probe test: feed [prompt-1, …, prompt-2, reasoning-2, answer-2, ack-1(runId null)] with run-2 running, calling deriveThreadFeedPresentation twice with the same cache gave [..., 'prompt-2', 'run-fold:run-2', work-toggle, 'answer-2', 'ack-1', 'run-fold:run-2', 'live-activity-row'].", "sure": 4}, {"file": "apps/mobile/src/lib/threadActivity.ts", "line": 1838, "title": "Live timer placed below an acknowledged follow-up message before the run's first output, then jumps up", "body": "When the active run's prompt is already projected but the run has no non-user entry yet, and the user has sent a follow-up that is acknowledged but not yet projected (it is in props.feed with runId null), the loop never places the live fold. The end fallback then appends it after the follow-up message. Probe result: ['prompt-1', 'run-fold:run-1', 'answer-1', 'prompt-2', 'ack-1', 'run-fold:run-2', 'live-activity-row']. As soon as the run's first output arrives, the row moves above the follow-up under prompt-2, so the feed shifts mid-turn. This is a different trigger from the optimistic-prompt reports: here the run's own prompt is present and a later follow-up is not.", "sure": 3}, {"file": "apps/mobile/src/features/threads/ThreadDetailScreen.tsx", "line": 878, "title": "Mid-turn statuses (compacting, Stopping…, child-input, background) now add and remove the pill row during a turn", "body": "Before, the 'working' status held the floating row for the whole turn. Compacting, stop, child-input and background either replaced the working label inside the same reserved row or were outranked by it. With 'working' gone, showFloatingStatus is false for most of a turn, so an auto-compaction, a user tapping Stop, a subagent question or background work appearing in the middle of the turn now adds FLOATING_WORKING_CONTROL_COVERAGE to the bottom padding and removes it again. That is the ~50pt composer-area shift the PR set out to remove, now happening mid-turn where it did not before.", "sure": 3}, {"file": "apps/mobile/src/features/threads/ThreadDetailScreen.tsx", "line": 878, "title": "New-thread 'Starting…' pill row now collapses when the run starts", "body": "For a plain new thread (creationState.kind === 'preparing' without a worktree), floatingStatus is {kind: 'preparing'}, so the pill row is reserved. Before, the 'working' status took over the same row once the run began, so the row was released only once, at the end of the turn. Now, as soon as creation finishes and the run starts, floatingStatus becomes null and the bottom inset shrinks by FLOATING_WORKING_CONTROL_COVERAGE. The removed acknowledged/queued-message reservation no longer covers this. Every new thread therefore gets an extra shift at turn start.", "sure": 3}, {"file": "apps/mobile/src/lib/threadActivity.ts", "line": 1732, "title": "Stopped or failed turns lose the live row at settlement because no settled fold exists for them", "body": "deriveThreadFeedRunFolds skips runs in interruptedRunIds (any run_interrupt_result item) and failedRunIds. So when the user stops a running turn, or the turn fails, the live 'Working for …' row is shown during the run and then disappears when the run settles, and the rows below move up. The PR describes only the bare-answer case as losing the row. Stopped and failed turns with plenty of folded work also lose it, which contradicts the claim that the live row's label changes in place at the end of the turn.", "sure": 3}, {"file": "apps/mobile/src/lib/threadActivity.ts", "line": 1978, "title": "Module-level cachedLiveRunFoldRow is shared across all mounted feeds", "body": "liveRunFoldRow keeps one cached object for the whole module. With two thread feeds mounted at once (for example split panes, or a retained route plus the visible one), each with a working run, every presentation pass replaces the other feed's cached row. Each recompute then returns a new run-fold object, which defeats row identity memoization and makes that row re-render on every pass instead of only when runId or startedAt changes.", "sure": 1}]}
```
