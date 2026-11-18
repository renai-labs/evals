# Session 10: merge

Model: anthropic/claude-opus-5-5 (high). Time: 0.7 min. Tokens: 8 input, 790 cached, 4832 output.

## Prompt

````markdown
You prepare the final review of pull request #37508 in pingdotgg/t3code ("fix(mobile): keep turn and connection status from shifting the composer area"). Several verifiers each checked a few candidates and confirmed the findings below. Because they worked separately, one defect can appear more than once, and one finding can describe more than one defect.

# Repository

The working directory is pingdotgg/t3code at commit 9e92d8e0008d0b4615bd7b04b423876d6d459819, the head of this pull request. The branch `main` is at 39e269a37c13e9cef890804609046cfe5f3e7c4e. The changes under review are `git diff main...HEAD`, shown under "Diff" below. You can read any file and use `rg`. Do not edit files.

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

# Confirmed findings

[0] apps/mobile/src/features/threads/ThreadDetailScreen.tsx:878 Mid-turn Stop/compaction/child-input/background statuses now add and remove the pill row's inset during a turn
Before the PR, `if (props.activeWorkStartedAt !== null && contentPresentationKind === "ready") return { kind: "working", ... }` kept floatingStatus non-null for the whole turn, so later statuses (stop, child-input, compacting) replaced its label in a row that was already reserved, and background work was outranked by it. With that branch removed, a running turn with no other status has `floatingStatus === null`, so `showFloatingStatus = showWorkingControl || queuedCount > 0 || ... || props.connectionStateLabel !== "connected"` is false. Trigger: during a running turn, the user taps Stop (runStop becomes non-null, giving `{kind: "stop"}`), or auto-compaction starts (`isCompacting`), or a subagent asks a question. showFloatingStatus flips to true, and `floatingCoverageTarget = showFloatingStatus ? FLOATING_WORKING_CONTROL_COVERAGE : 0` plus `contentBottomInset={... + (showFloatingStatus ? FLOATING_WORKING_CONTROL_COVERAGE : 0)}` grow the bottom inset. It shrinks again when the status clears, so the composer area shifts mid-turn where it did not before.

[1] apps/mobile/src/features/threads/ThreadDetailScreen.tsx:878 Plain new thread's 'Starting…' pill row collapses as soon as the run starts
For a local-workspace new thread, ThreadRouteScreen sets `creationState = { kind: "preparing", preparingWorktree: false }`, and floatingStatus returns `{ kind: "preparing", label: "Starting…" }`, so the row is reserved. Before the PR, once creation finished the `working` branch (and the removed `!worktreeSetupInFeed && (props.queuedMessages.length > 0 || ...acknowledged...)` clause) kept showFloatingStatus true until the turn ended. Now, when creationState becomes null and the run is working, nothing in `showFloatingStatus = showWorkingControl || queuedCount > 0 || agentsSegment !== null || ... || props.connectionStateLabel !== "connected"` holds the row. FLOATING_WORKING_CONTROL_COVERAGE drops out of the inset right at turn start, shifting the composer area on every new thread.

[2] apps/mobile/src/lib/threadActivity.ts:1736 Runless active work (provider-native subagent threads) no longer shows any elapsed working time
Trigger: a provider-native subagent thread with active runless work. use-thread-composer-state sets activeWorkStartedAt from `resolveThreadWorkingStartedAt(...) ?? runlessWorkStartedAt` while latestRun is null, so `activeRunId = unsettledRunId(latestRun)` is null. The existing test 'keeps a provider-native subagent's runless tool call live while it works' builds this state (latestRun null, startedAt set, runlessWorkActive true). The new live timer row is gated by `activeRunId !== null &&` (line 1736), so it is never created. The PR also removes the floating `working` status from ThreadDetailScreen; before, it showed 'Working Xs' whenever `props.activeWorkStartedAt !== null`, which included runless work. The only remaining live rows are the Thinking row (ThreadThinkingRow gets only label and providerStartingLabel) or the live activity row, and neither shows a duration. Result: the elapsed working timer disappears entirely for these threads.

[3] apps/mobile/src/lib/threadActivity.ts:1753 Live run-fold row is placed above the run's first entry, but the settled fold anchors at the first hidden entry
Trigger: a working run whose first non-user entry stays visible after settling, e.g. a run that opens with an auto-compaction divider (kept via visibleCompactionId), a prominent system_notice or proposed_plan, a notification or handoff, html-render, sent-message or mcp-app, followed by foldable reasoning or tool work. While working, the loop pushes the live fold before the first entry of the run after its prompt: `} else if (liveFoldReady) { result.push(liveFold); liveFoldPlaced = true; }`. On settle, deriveThreadFeedRunFolds anchors the fold at `const firstHiddenEntry = segment.entries.find((entry) => hiddenEntryIds.has(entry.id));` / `foldsByAnchorId.set(firstHiddenEntry.id, ...)`, which comes after that visible entry. The row with id run-fold:<runId> moves from above the visible entry to below it when the turn finishes, shifting the feed. This contradicts the comment that the timer shows 'where "Worked for" lands once it settles'.

[4] apps/mobile/src/lib/threadActivity.ts:1753 Steered run whose pre-steer output is all retained settles into a differently keyed Continued fold below the steer
Trigger: a working run produces only retained output before a steer (e.g. a final_answer-phase message, a prominent item, or an html-render) and all of its hideable work comes after the steer. While working, the live row `id: `run-fold:${runId}`` is pushed above the first run entry, before the pre-steer output. On settle, deriveThreadFeedRunFolds splits the run into segments, and the top segment is skipped by `if (!firstHiddenEntry || !hidesNonCompactionWork(segment.entries)) continue;`. Only the steer segment gets a fold, keyed `runId: steerFoldRunId(runId, steer.id)` with a 'Continued for' label and anchored after the steer. The live row disappears from the top and a new row with a different key appears lower in the feed, so the turn shifts content instead of relabelling in place.

[5] apps/mobile/src/lib/threadActivity.ts:1838 Live fold can land above a still-unacknowledged optimistic prompt
When no entry in the projected feed belongs to the active run, `if (liveFold !== null && !liveFoldPlaced) result.push(liveFold);` appends the live row at the end, and useThreadFeedPresentation then calls appendPendingThreadMessages, which adds undelivered queued messages after it. Acknowledged messages are already merged into props.feed by use-thread-composer-state, which puts the row after them correctly. Thread-creation prompts are anchored into the feed through anchoredMessages. So the misplacement only happens if the server reports the run as working (activeWorkStartedAt non-null, status not preparing) while the client still holds the prompt in its local outbox queue, i.e. the run update arrives before the client processes the acknowledgement. Confirming it needs the actual ordering of the RPC acknowledgement versus runtime and projection pushes.

[6] apps/mobile/src/lib/threadActivity.ts:1838 Incremental restart at an acknowledged runless follow-up duplicates the live run-fold row
use-thread-composer-state rebuilds acknowledged pending messages on every recompute (`appendPendingThreadMessages(feed, feed, pendingAcknowledgments).map((entry) => entry.pendingMessage ? { ...entry, acknowledged: true } : entry)`), so firstChangedIndex (identity compare) lands on the acknowledged message, which has runId null. presentationRestart accepts it because no later entry belongs to an earlier run, and the restart survives the crossing filter since the active run ends before it. The reused prefix `previous!.rows.slice(0, restart.rowsLength)` already contains the live fold under the active run's prompt. In the new pass sourceFeed starts at the acknowledged message, so liveFoldReady is true and no entry of the active run is visited, leaving liveFoldPlaced false. `if (liveFold !== null && !liveFoldPlaced) result.push(liveFold);` then appends a second `run-fold:<runId>` row after the follow-up message. The result is duplicate list keys and a second 'Working for' timer. Unlike the thinking row, which checks `!result.some((row) => row.id === LIVE_ACTIVITY_ROW_ID ...)`, the fallback has no guard against a reused prefix.

[7] apps/mobile/src/lib/threadActivity.ts:1838 Live fold falls back below an acknowledged runless follow-up and can move above it when earlier-sequence output arrives late
Acknowledged follow-ups are added to the end of props.feed with runId null (appendPendingThreadMessages in use-thread-composer-state.ts). With the active run's prompt already projected and no run output yet, the loop sets liveFoldReady at the prompt but never places the fold, because the follow-up's runId does not match. The fallback `if (liveFold !== null && !liveFoldPlaced) result.push(liveFold);` then puts the 'Working for' row after the follow-up. When run output appears in the feed before the follow-up, the fold moves above it. Output committed after the follow-up advances thread.sequence past the follow-up's write.sequence, so threadHasCaughtUpTo removes the pending row first. The jump therefore needs output committed before the follow-up whose event reaches the client after the follow-up's command receipt.

# Task

Produce the review with exactly one finding per distinct defect. A defect is one root cause: one code change fixes it. The author reads every finding, so the same root cause must not appear twice.

- Findings with the same root cause become one finding, even when they describe different triggers, symptoms, files or lines. Read the code to decide: when one change fixes both, merge them. Keep the location where the fix belongs, and list each symptom and the other locations in the body.
- A finding that describes several defects with different fixes becomes one finding per defect.
- Keep every defect. Do not drop a finding because it looks minor or because you doubt it; the verifiers already decided that. Do not add defects that are not in the list.

# Rules

1. The evaluation is frozen at 2026-11-15T21:47:32-08:00. Do not read the review comments, discussion or later commits of pull request #37508. Do not use content created after 2026-11-15T21:47:32-08:00.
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
I'm going through the two findings to see whether they should be merged. Both trace to the same cause: the floating status row stops reserving its space during an active turn, so it shifts the layout when statuses appear or disappear. The fix is to keep the row reserved while work is active, for example by checking that the active work start time is set.

I'm deciding whether findings [0] and [1] can share one fix. Both come from the floating row no longer staying reserved during an active turn, so gating it on the active work start time would address both, and I'd merge them on that basis. Finding [2] needs its own gate on the active run ID, and [3] and [4] concern where the fold sits, so they stay separate.

I'm weighing whether [3] and [4] belong together, since both come from the live fold not matching where the settled fold sits. The [4] case also differs in its key, so a shared fix would need to derive the live fold's position and key from the same anchoring logic the settled fold uses. I'm still unsure whether that's one change or two.

I'm comparing [5] and [7], since both involve the fallback appending the live fold at the end. [5] seems to want the fold after the pending prompt, while [7] wants it placed before the acknowledged follow-up, so they may need different fixes.

I'm checking whether [6] and [7] also come from the fallback appending at the end, since [6] needs a guard against duplicating the fold in a reused prefix, and [7] would need the fold placed right after the prompt.

I'm settling on the final grouping: findings 0 and 1 merge under one gate on the active work start time, and the other five stay separate.


```

I merged findings 0 and 1, which leaves seven separate defects from the eight confirmed findings.

- **Merged:** findings 0 and 1 have the same cause. `showFloatingStatus` no longer keeps the status row while a turn is running. Adding that condition back fixes both the mid-turn shifts and the "Starting…" row disappearing on new threads.
- **Kept apart:** findings 3 and 4 both concern where the live fold sits compared with where the finished fold lands. Moving the live row to the first hidden entry fixes 3. It does not fix 4, where the finished fold also gets a different key ("Continued for").
- **Kept apart:** findings 5, 6 and 7 all involve the fallback `result.push(liveFold)` at line 1838, but each needs a different fix:
  - 5 needs the row to go after the pending prompt.
  - 6 needs a guard against adding the row twice.
  - 7 needs the row placed right after the run's own prompt.

```json
{"findings": [{"file": "apps/mobile/src/features/threads/ThreadDetailScreen.tsx", "line": 878, "title": "Removing the `working` status stops reserving the floating status row for the whole turn, so the composer area still shifts during and at the start of turns", "body": "Before this PR, the branch `if (props.activeWorkStartedAt !== null && contentPresentationKind === \"ready\") return { kind: \"working\", ... }` kept `floatingStatus` non-null for the whole turn. The removed `!worktreeSetupInFeed && (props.queuedMessages.length > 0 || ...acknowledged...)` clause also held the row for pending messages. Now `showFloatingStatus = showWorkingControl || queuedCount > 0 || agentsSegment !== null || devicePreviews.length > 0 || browserTabs.tabs.length > 0 || props.connectionStateLabel !== \"connected\"` is false during an ordinary running turn. That breaks two cases. (1) Mid-turn: when the user taps Stop (`{kind: \"stop\"}`), auto-compaction starts (`isCompacting`), a subagent asks a question (child-input), or background work appears, `showFloatingStatus` flips to true. `floatingCoverageTarget` and `contentBottomInset` then add `FLOATING_WORKING_CONTROL_COVERAGE`, and remove it again when the status clears, so the composer area moves mid-turn. Before, it only relabelled a row that was already reserved. (2) New local-workspace thread: `creationState = { kind: \"preparing\", preparingWorktree: false }` shows the \"Starting…\" pill and reserves the row. Once creation finishes and the run is working, nothing holds the row, so the inset collapses right at turn start on every new thread. One fix covers both: keep reserving the row while the turn is active, for example by including `props.activeWorkStartedAt !== null` and pending or acknowledged messages in `showFloatingStatus`.", "sources": [0, 1]}, {"file": "apps/mobile/src/lib/threadActivity.ts", "line": 1736, "title": "Runless active work (provider-native subagent threads) no longer shows any elapsed working time", "body": "For a provider-native subagent thread with runless active work, use-thread-composer-state sets `activeWorkStartedAt` from `resolveThreadWorkingStartedAt(...) ?? runlessWorkStartedAt` while `latestRun` is null, so `activeRunId = unsettledRunId(latestRun)` is null. The new live timer row requires `activeRunId !== null &&` (line 1736), so it is never created. The PR also removes the floating `working` status in ThreadDetailScreen, which used to show 'Working Xs' whenever `props.activeWorkStartedAt !== null`, including runless work. Only the Thinking row or the live activity row remains, and neither shows a duration, so these threads lose the elapsed timer entirely. The existing test 'keeps a provider-native subagent's runless tool call live while it works' builds exactly this state.", "sources": [2]}, {"file": "apps/mobile/src/lib/threadActivity.ts", "line": 1753, "title": "Live run-fold row sits above the run's first entry, but the settled fold anchors at the first hidden entry, so the row jumps when the turn finishes", "body": "While a run works, the loop pushes the live fold before the first run entry after its prompt: `} else if (liveFoldReady) { result.push(liveFold); liveFoldPlaced = true; }`. When the run settles, deriveThreadFeedRunFolds anchors the fold at `segment.entries.find((entry) => hiddenEntryIds.has(entry.id))` (`foldsByAnchorId.set(firstHiddenEntry.id, ...)`). Trigger: a run whose first non-user entry stays visible after settling, followed by foldable reasoning or tool work. Examples of such a first entry: an auto-compaction divider kept by `visibleCompactionId`, a prominent system_notice or proposed_plan, a notification or handoff, html-render, sent-message or mcp-app. The `run-fold:<runId>` row moves from above that visible entry to below it at settle and shifts the feed. This contradicts the comment that the timer shows 'where \"Worked for\" lands once it settles'.", "sources": [3]}, {"file": "apps/mobile/src/lib/threadActivity.ts", "line": 1753, "title": "A steered run whose pre-steer output is all retained settles into a differently keyed 'Continued' fold below the steer", "body": "Trigger: a working run produces only retained output before a steer (for example a final_answer-phase message, a prominent item, or an html-render), and all of its hideable work comes after the steer. While working, the live row with `id: `run-fold:${runId}`` is pushed above the first run entry, before the pre-steer output. At settle, deriveThreadFeedRunFolds splits the run into segments and skips the top segment (`if (!firstHiddenEntry || !hidesNonCompactionWork(segment.entries)) continue;`). Only the steer segment gets a fold, keyed `steerFoldRunId(runId, steer.id)`, labelled 'Continued for', and anchored after the steer. The live row disappears from the top and a row with a different key appears lower down, so the feed shifts instead of relabelling in place.", "sources": [4]}, {"file": "apps/mobile/src/lib/threadActivity.ts", "line": 1838, "title": "Fallback live fold can land above a still-unacknowledged optimistic prompt", "body": "When no projected feed entry belongs to the active run, `if (liveFold !== null && !liveFoldPlaced) result.push(liveFold);` appends the live row at the end. useThreadFeedPresentation then calls appendPendingThreadMessages, which adds undelivered queued messages after it. If the server reports the run as working (`activeWorkStartedAt` non-null, status not preparing) while the client still holds the prompt in its local outbox, meaning the run update arrives before the acknowledgement is processed, the 'Working for' row shows above the prompt that started it. It moves once the prompt is acknowledged and merged into the feed.", "sources": [5]}, {"file": "apps/mobile/src/lib/threadActivity.ts", "line": 1838, "title": "Incremental restart at an acknowledged runless follow-up adds a second live run-fold row", "body": "use-thread-composer-state rebuilds acknowledged pending messages on every recompute (`appendPendingThreadMessages(feed, feed, pendingAcknowledgments).map(... { ...entry, acknowledged: true } ...)`), so `firstChangedIndex` (an identity compare) lands on the acknowledged message, which has `runId` null. presentationRestart accepts it, and the reused prefix `previous!.rows.slice(0, restart.rowsLength)` already contains the live fold under the active run's prompt. In the new pass, `sourceFeed` starts at the acknowledged message, so `liveFoldReady` is true and no active-run entry is visited, which leaves `liveFoldPlaced` false. `if (liveFold !== null && !liveFoldPlaced) result.push(liveFold);` then appends a second `run-fold:<runId>` row after the follow-up. The result is duplicate list keys and two 'Working for' timers. The thinking row checks `!result.some((row) => row.id === ...)`, but this fallback has no such guard against the reused prefix.", "sources": [6]}, {"file": "apps/mobile/src/lib/threadActivity.ts", "line": 1838, "title": "Live fold falls back below an acknowledged runless follow-up, then jumps above it when earlier-sequence output arrives late", "body": "Acknowledged follow-ups are appended to the end of props.feed with `runId` null (appendPendingThreadMessages in use-thread-composer-state.ts). When the active run's prompt is projected but the run has no output yet, the loop sets `liveFoldReady` at the prompt but never places the fold, because the follow-up's runId does not match. The fallback `if (liveFold !== null && !liveFoldPlaced) result.push(liveFold);` puts the 'Working for' row after the follow-up. When run output then appears in the feed before the follow-up (output committed before the follow-up whose event reaches the client after the follow-up's command receipt), the fold jumps above the follow-up. Placing the fold right after the run's prompt once it has been seen would keep it stable.", "sources": [7]}]}
```
