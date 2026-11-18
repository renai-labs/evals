# Session 6: verify

Model: anthropic/claude-opus-5-5 (high). Time: 2.8 min. Tokens: 68 input, 1498912 cached, 12269 output.

## Prompt

````markdown
You verify candidate bugs that other reviewers found in pull request #37508 in pingdotgg/t3code ("fix(mobile): keep turn and connection status from shifting the composer area"). You get a few candidates, so check each one properly in the code before you decide.

# Repository

The working directory is pingdotgg/t3code at commit 9e92d8e0008d0b4615bd7b04b423876d6d459819, the head of this pull request. The branch `main` is at 39e269a37c13e9cef890804609046cfe5f3e7c4e. The changes under review are `git diff main...HEAD`, shown under "Diff" below. You can read any file and run read-only commands such as `rg`, `git` and `sed`. Do not write files and do not run tests: decide each candidate from the code. Other verifiers work in the same checkout at the same time.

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

# Candidates

[0] apps/mobile/src/features/threads/ThreadDetailScreen.tsx:878 Mid-turn statuses (compacting, Stopping…, child-input, background) now add and remove the pill row during a turn
Before, the 'working' status held the floating row for the whole turn. Compacting, stop, child-input and background either replaced the working label inside the same reserved row or were outranked by it. With 'working' gone, showFloatingStatus is false for most of a turn, so an auto-compaction, a user tapping Stop, a subagent question or background work appearing in the middle of the turn now adds FLOATING_WORKING_CONTROL_COVERAGE to the bottom padding and removes it again. That is the ~50pt composer-area shift the PR set out to remove, now happening mid-turn where it did not before.

[1] apps/mobile/src/features/threads/ThreadDetailScreen.tsx:878 New-thread 'Starting…' pill row now collapses when the run starts
For a plain new thread (creationState.kind === 'preparing' without a worktree), floatingStatus is {kind: 'preparing'}, so the pill row is reserved. Before, the 'working' status took over the same row once the run began, so the row was released only once, at the end of the turn. Now, as soon as creation finishes and the run starts, floatingStatus becomes null and the bottom inset shrinks by FLOATING_WORKING_CONTROL_COVERAGE. The removed acknowledged/queued-message reservation no longer covers this. Every new thread therefore gets an extra shift at turn start.

[2] apps/mobile/src/features/threads/ThreadFeed.tsx:2743 Optimistic prompts can appear below their live working row
If the run becomes active before its user message arrives in the projected feed, deriveThreadFeedPresentation appends the live fold to the feed, and appendPendingThreadMessages then appends the optimistic user message after it. The working row therefore appears above the prompt; when the projected message arrives, it moves below the prompt, causing another layout shift.

[3] apps/mobile/src/lib/threadActivity.ts:1732 Live timer claims the agent is working while awaiting user input
If an active run pauses for an approval or question, the former floating-status selection suppressed the Working pill whenever `activePendingApproval` or `activePendingUserInput` was present. The new live row has no equivalent guard and continues to display and increment “Working for …” while the agent is waiting for the user. This can mislead someone reviewing a long-pending request about whether the agent is still executing.

[4] apps/mobile/src/lib/threadActivity.ts:1732 Stopped or failed turns lose the live row at settlement because no settled fold exists for them
deriveThreadFeedRunFolds skips runs in interruptedRunIds (any run_interrupt_result item) and failedRunIds. So when the user stops a running turn, or the turn fails, the live 'Working for …' row is shown during the run and then disappears when the run settles, and the rows below move up. The PR describes only the bare-answer case as losing the row. Stopped and failed turns with plenty of folded work also lose it, which contradicts the claim that the live row's label changes in place at the end of the turn.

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

1. The evaluation is frozen at 2026-11-15T21:47:32-08:00. Do not read the review comments, discussion or later commits of pull request #37508. Do not use content created after 2026-11-15T21:47:32-08:00.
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
I'll check the code next to confirm which of the candidates actually holds up.


```

**shell** (completed)

```sh
sed -n 770,900p apps/mobile/src/features/threads/ThreadDetailScreen.tsx
```

Output:

```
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
          onPress: () => void runStatusAction("stop"),
        },
      };
    }
    if (contentPresentationKind === "ready" && (lifecycleSnoozed || settled || woke)) {
      const state = lifecycleSnoozed ? "snoozed" : settled ? "settled" : "woke";
      const label =
        lifecycleSnoozed && snoozedUntil !== null
          ? `Snoozed, wakes in ${snoozeWakeLabel(snoozedUntil, { now: lifecycleNow })}`
          : settled
            ? "Settled"
            : "Woke from snooze";
      const actionLabel = lifecycleSnoozed ? "Wake now" : settled ? "Un-settle" : "Dismiss";
      return {
        kind: "lifecycle",
        state,
        label,
        action: {
          label: statusPending
            ? lifecycleSnoozed
              ? "Waking..."
              : settled
                ? "Un-settling..."
                : "Dismissing..."
            : actionLabel,
          accessibilityLabel: actionLabel,
          disabled: !props.canOperateThread || statusPending,
          onPress: () =>
            void runStatusAction(lifecycleSnoozed ? "wake" : settled ? "unsettle" : "dismiss"),
        },
      };
    }
    if (props.selectedThread.goal !== null && contentPresentationKind === "ready") {
      const goal = presentProviderGoal(props.selectedThread.goal, false);
      return {
        kind: "goal",
        label: goal.
… (1454 more characters in traces.json.gz)
```

**shell** (completed)

```sh
git log --format='%H %s%n%b' main..HEAD | head -60
```

Output:

```
9e92d8e0008d0b4615bd7b04b423876d6d459819 fix(mobile): show the working timer in the turn's fold row, not above the composer
Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>


```

## Turn 2

Thinking:

```
I'm going back to the earlier part of floatingStatus, the stopping logic, to see how it's set up. I also want to check how showFloatingStatus changes the padding.


```

**shell** (completed)

```sh
sed -n 720,770p apps/mobile/src/features/threads/ThreadDetailScreen.tsx; grep -n "showFloatingStatus\|FLOATING_WORKING_CONTROL_COVERAGE" apps/mobile/src/features/threads/*.tsx
```

Output:

```
              });
    props.setStatusRequests((current) =>
      current[request.threadKey] !== request
        ? current
        : {
            ...current,
            [request.threadKey]:
              action === "stop" && result._tag !== "Failure"
                ? { ...request, retryAt: Date.now() + BACKGROUND_WORK_STOP_RETRY_AFTER_MS }
                : undefined,
          },
    );
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      const error = squashAtomCommandFailure(result);
      Dialog.alert(
        "Could not update thread",
        error instanceof Error ? error.message : "Try again.",
      );
    }
  };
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
apps/mobile/src/features/threads/floating-working-control.tsx:59:export const FLOATING_WORKING_CONTROL_COVERAGE = CONTROL_OVERLAY_OFFSET + CONTROL_GAP;
apps/mobile/src/features/threads/ThreadDetailScreen.tsx:189:  FLOATING_WORKING_CONTROL_COVERAGE,
apps/mobile/src/features/threads/ThreadDetailScreen.tsx:878:  const showFloatingStatus =
apps/mobile/src/features/threads/ThreadDetailScreen.tsx:1044:        (questionInFlow && showFloatingStatus ? FLOATING_WORKING_CONTROL_COVERAGE : 0),
apps/mobile/src/features/threads/ThreadDetailScreen.tsx:1120:  const floatingCoverageTarget = showFloatingStatus ? FLOATING_WORKING_CONTROL_COVERAGE : 0;
apps/mobile/src/features/threads/ThreadDetailScreen.tsx:1496:                        (showFloatingStatus ? FLOATING_WORKING_CONTROL_COVERAGE : 0)

```

## Turn 3

Thinking:

```
Before, 'working' kept the row on screen for the whole turn, and compacting and the other statuses sat ahead of it in the priority order. Now the row drops out during a turn, so a compacting status appearing mid-turn adds a row and shifts the layout. I'm checking whether that shift is actually a defect, given that the PR's goal is to keep the turn's row stable.

I'm checking whether the row disappearing during a turn is a real problem, since a compacting status showing up mid-turn would now add a row and shift the layout. The PR is meant to keep the composer area steady, so that conflict matters. I still need to see how the acknowledged-message clause and the coverage target affect whether the row actually moves.


```

**shell** (completed)

```sh
sed -n 1030,1050p apps/mobile/src/features/threads/ThreadDetailScreen.tsx; sed -n 1110,1150p apps/mobile/src/features/threads/ThreadDetailScreen.tsx; sed -n 1480,1510p apps/mobile/src/features/threads/ThreadDetailScreen.tsx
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
  );
  const composerPopoverLift = useDerivedValue(() =>
    withTiming(
      !composerSlotHidden && composerPopoverHeight.value > 0 ? composerPopoverHeight.value + 8 : 0,
      { duration: 180, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.System },
    ),
  );
  const floatingControlLift = useDerivedValue(
    () =>
      Math.max(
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
                      : estimatedOve
… (814 more characters in traces.json.gz)
```

## Turn 4

Thinking:

```
I'm working out the mechanism: mid-turn compaction or stop now toggles the status row, whereas before the working status held it in place. On Stop, the row now appears and then disappears after the turn ends, which adds a shift that wasn't there before. I'm wondering whether that's intended, given the PR's goal of keeping the composer area from shifting.

I'm weighing whether the new Stop and compaction shifts are a regression or an accepted trade-off of moving working status into the feed. The PR removed the turn-start and turn-end shifts, but now a transient status like "Stopping…" can shift the composer mid-turn, which I need to decide is intended.

I'm checking whether the "preparing" state still exists for new threads, since the Starting pill would now show during that phase. Before this change, the acknowledged and queued clause also held the row, so removing it is part of the same shift I'm tracking.

I'm checking whether the new Starting pill creates a second shift: it appears at send, then drops away once the run starts, so the row is released at turn start instead of turn end. That's still two shifts, just moved earlier. Given the PR's aim of keeping the composer still during a turn, I'm wondering whether that timing is acceptable or a defect.

I'm checking whether the preparing state still shows the Starting pill for new threads, and whether that pill gets released as soon as the run starts. If it does, the row is dropped mid-start instead of at turn end, which might be the same class of shift as the Stop case, but with a different trigger and possibly a different fix.

I'm going to check what creationState is set to, to see whether a new thread actually has a run in progress during the preparing phase.


```

**grep** (completed)

```json
{
  "pattern": "preparingWorktree",
  "path": "apps/mobile/src"
}
```

Output:

```
Found 11 matches
/work/apps/mobile/src/features/threads/ThreadDetailScreen.tsx:
  Line 257:         readonly preparingWorktree: boolean;

  Line 792:       if (props.worktreeSetup || props.creationState.preparingWorktree) return null;

  Line 1464:                   preparingWorktree={

  Line 1466:                     props.creationState.preparingWorktree &&


/work/apps/mobile/src/features/threads/ThreadFeed.tsx:
  Line 340:   readonly preparingWorktree?: boolean;

  Line 3470:     preparingWorktree: props.preparingWorktree,

  Line 3555:       props.worktreeSetup || props.setupWorkingStartedAt || props.preparingWorktree

  Line 3927:           ) : props.preparingWorktree && info.index === setupAnchorIndex ? (

  Line 4026:                 ) : setupAnchorIndex < 0 && props.preparingWorktree ? (


/work/apps/mobile/src/features/threads/ThreadRouteScreen.tsx:
  Line 938:         ? { kind: "preparing", preparingWorktree: true, serverOwned: true }

  Line 950:       preparingWorktree: selectedThreadCreation.message.creation?.workspaceMode === "worktree",

```

## Turn 5

**shell** (completed)

```sh
sed -n 900,975p apps/mobile/src/features/threads/ThreadRouteScreen.tsx
```

Output:

```
    if (result._tag !== "Success" || !result.value.cancelled) {
      localResendBusy.current = false;
      return;
    }
    // V2 accepts launch before setup; cancellation cannot reject that delivery, so reuse server-owned prompt and uploads.
    const metadata = makeTurnCommandMetadata();
    const launched = await startLocalThread({
      environmentId: selectedThread.environmentId,
      input: buildProjectThreadStartTurnInput({
        ...metadata,
        projectId: selectedThread.projectId,
        projectCwd: selectedThreadProject.workspaceRoot,
        text: setupMessage.text,
        titleText: selectedThread.title,
        ...(setupMessage.context ? { context: setupMessage.context } : {}),
        uploadedAttachments: setupMessage.attachments,
        modelSelection: selectedThread.modelSelection,
        runtimeMode: selectedThread.runtimeMode,
        interactionMode: selectedThread.interactionMode,
        workspaceMode: "local",
        branch: null,
        worktreePath: null,
        startFromOrigin: false,
        worktreeBranchName: "",
      }),
    });
    localResendBusy.current = false;
    if (launched._tag !== "Success") return;
    navigation.dispatch(
      StackActions.replace("Thread", {
        environmentId: String(selectedThread.environmentId),
        threadId: metadata.threadId,
      }),
    );
  };
  const creationState = ((): ThreadDetailScreenProps["creationState"] => {
    if (selectedThreadCreation === null) {
      return awaitingBootstrapTurn
        ? { kind: "preparing", preparingWorktree: true, serverOwned: true }
        : null;
    }
    if (selectedThreadCreation.outcome?.kind === "failed") {
      return {
        kind: "failed",
        reason: selectedThreadCreation.outcome.reason,
        onEditTask: handleEditFailedCreation,
      };
    }
    return {
      kind: "preparing",
      preparingWorktree: selectedThreadCreation.message.creation?.workspaceMode === "worktree",
      serverOwned: false,
    };
  })();
  // Queued creation displays its prompt before server creation; temporary not-found is expected.
  const contentPresentation =
    creationState !== null
      ? { kind: "ready" as const }
      : projectThreadContentPresentation({
          hasDetail: selectedThreadDetail !== null,
          detailError: Option.getOrNull(selectedThreadDetailState.error),
          detailDeleted: selectedThreadDetailState.status === "deleted",
          connectionState: routeConnectionState,
        });
  // Shown in the header subtitle so the composer's status slot doesn't jump while history syncs.
  const threadSyncLabel = useDelayedStatus(
    selectedThread === null ? "" : scopedThreadKey(selectedThread.environmentId, selectedThread.id),
    // A thread this client is creating has nothing older to sync.
    creationState === null
      ? threadSyncStatusLabel(selectedThreadDetailState.status, contentPresentation.kind)
      : null,
  );
  const inspectorHeader = props.inspectorPresentation ? (
    <ThreadInspectorHeader
      title={selectedThread?.title ?? "Thread"}
      subtitle={threadSyncLabel ?? undefined}

```

## Turn 6

Thinking:

```
I'm checking whether the new-thread case still holds: a local-workspace thread shows the Starting… pill, and that row gets released when the run starts. Before, the working status kept the row in place through the whole turn, so the collapse now happens at turn start rather than at the end, and I'm weighing whether that shift counts as extra.

I'm weighing whether the Starting pill's row collapsing at turn start counts as a real defect. The PR seems to intend that turn status shouldn't shift the composer area, but the Starting pill's collapse might be by design. I'm also considering whether the fix for both cases is to hold the row during a working turn, which the PR deliberately removed.

I'm going with separate verdicts here, since the two cases have different triggers. On the first one I'm leaning confirmed, though it's possibly plausible rather than certain. Before I settle on that, I want to recheck the earlier claim: the working status held the floating row for the whole turn, and once creation finishes there's no working kind left, so the row collapses at turn start. Next I'll look at the optimistic prompts in ThreadFeed around line 2743 and at appendPendingThreadMessages.


```

**grep** (completed)

```json
{
  "pattern": "appendPendingThreadMessages|deriveThreadFeedPresentation\\(",
  "path": "apps/mobile/src"
}
```

Output:

```
Found 69 matches
/work/apps/mobile/src/state/use-thread-composer-state.ts:
  Line 66:   appendPendingThreadMessages,

  Line 298:     return appendPendingThreadMessages(feed, feed, pendingAcknowledgments).map((entry) =>


/work/apps/mobile/src/lib/threadActivity.test.ts:
  Line 123:   const presented = deriveThreadFeedPresentation(

  Line 147:     deriveThreadFeedPresentation(

  Line 201:   const rows = deriveThreadFeedPresentation(

  Line 221:   const rows = deriveThreadFeedPresentation(

  Line 255:     const rows = deriveThreadFeedPresentation(

  Line 326:   const collapsed = deriveThreadFeedPresentation(feed, latestRun, new Set());

  Line 329:   expect(compactionsIn(deriveThreadFeedPresentation(feed, latestRun, new Set([runId])))).toEqual([

  Line 555:       const presented = deriveThreadFeedPresentation(feed, null, new Set());

  Line 566:         deriveThreadFeedPresentation(feed, null, new Set([runId])).map((entry) => entry.type),

  Line 624:       const fallback = deriveThreadFeedPresentation(

  Line 641:       deriveThreadFeedPresentation(workBefore, null, new Set(), new Set(), null, false, cache);

  Line 644:         const presented = deriveThreadFeedPresentation(

  Line 658:       const active = deriveThreadFeedPresentation(

  Line 946:         deriveThreadFeedPresentation(feed, null, expanded).map((entry) => entry.id);

  Line 950:         deriveThreadFeedPresentation(feed, null, new Set()),

  Line 988:     const collapsed = deriveThreadFeedPresentation(feed, latestRun, new Set());

  Line 1000:     const expanded = deriveThreadFeedPresentation(feed, latestRun, new Set([runId]));

  Line 1015:     const deferredRows = deriveThreadFeedPresentation(deferredFeed, running, new Set());

  Line 1020:       deriveThreadFeedPresentation(deferredFeed, running, new Set([disclosure.runId])).some(

  Line 1026:     const active = deriveThreadFeedPresentation(

  Line 1055:     const presented = deriveThreadFeedPresentation(feed, null, new Set());

  Line 1088:       deriveThreadFeedPresentation(feed, null, new Set()).map((entry) =>

  Line 1095:       deriveThreadFeedPresentation(feed, null, new Set()),

  Line 1098:       deriveThreadFeedPresentation(feed, null, new Set([foldRunId!])).map((entry) =>

  Line 1113:       deriveThreadFeedPresentation(feed, null, expanded, new Set(), null, false, undefined, {

  Line 1170:     const collapsed = deriveThreadFeedPresentation(feed, null, new Set());

  Line 1189:     const expanded = deriveThreadFeedPresentation(feed, null, new Set([runId]));

  Line 1226:       deriveThreadFeedPresentation(

  Line 1308:     const settled = deriveThreadFeedPresentation(feed(false), null, new Set());

  Line 1320:       shape(deriveThreadFeedPresentation(feed(false), null, new Set([launchFold.runId]))),

  Line 1333:         deriveThreadFeedPresentation(

  Line 1358:       deriveThreadFeedPresentation(

  Line 1421:     const presented = deriveThreadFeedPresentation(

  Line 1440:       deriveThreadFeedPresentation(

  Line 1476:       deriveThreadFeedPresentation(

  Line 1509:         deriveThreadFeedPresentation(interrupted, null, new Set()).some(

  Line 1522:       deriveThreadFeedPresentation(continued, null, new Set()).some(

  Line 1575:     const beforePresentation = deriveThreadFeedPresentation(

  Line 1590:     const afterPresentation = deriveThreadFeedPresentation(

  Line 1675:       const presented = deriveThreadFeedPresentation(

  Line 1720:     const presented = deriveThreadFeedPresentation(

  Line 1798:     const presented = deriveThreadFeedPresentation(

  Line 1813:     const live = deriveThreadFeedPresentation(

  Line 1845:     deriveThreadFeedPresentation(

  Line 1914:     const feed = deriveThreadFeedPresentation(

  Line 1919:     const whileWorking = deriveThreadFeedPresentation(

  Line 2145:     deriveThreadFeedPresentation(

  Line 2195:     const presented = deriveThreadFeedPresentation(

  Line 2241:   const rows = deriveThreadFeedPresentation(


/work/
… (1608 more characters in traces.json.gz)
```

## Turn 7

**shell** (completed)

```sh
sed -n 100,200p apps/mobile/src/features/threads/pending-thread-feed.ts; sed -n 2720,2770p apps/mobile/src/features/threads/ThreadFeed.tsx
```

Output:

```

/** Waiting guest messages go after the transcript, oldest first. */
export function appendGuestPendingMessages(
  presentedFeed: ReadonlyArray<PendingThreadFeedEntry>,
  share: ThreadGuestShare | null,
): ReadonlyArray<ThreadFeedRow> {
  const pending = share?.messages.filter((message) => message.status === "pending") ?? [];
  if (share === null || pending.length === 0) return presentedFeed;
  const guestName = share.guestName ?? "Guest";
  return [
    ...presentedFeed,
    ...pending.map((message): GuestPendingFeedEntry => ({
      type: "guest-pending",
      id: `guest-pending:${message.id}`,
      createdAt: message.submittedAt,
      guestName,
      message,
    })),
  ];
}

export function appendPendingThreadMessages(
  presentedFeed: ReadonlyArray<ThreadFeedEntry>,
  feed: ReadonlyArray<ThreadFeedEntry>,
  queuedMessages: ReadonlyArray<QueuedThreadMessage>,
): ReadonlyArray<PendingThreadFeedEntry> {
  if (queuedMessages.length === 0) return presentedFeed;
  const deliveredIds = new Set(
    feed.flatMap((entry) => (entry.type === "message" ? [entry.message.id] : [])),
  );
  return [
    ...presentedFeed.map((entry): PendingThreadFeedEntry => {
      const pendingMessage = queuedMessages.find(
        (message) => message.creation !== undefined && message.messageId === entry.id,
      );
      return pendingMessage ? { ...entry, pendingMessage, acknowledged: false } : entry;
    }),
    ...queuedMessages
      .filter((message) => !deliveredIds.has(message.messageId))
      .map((pendingMessage): PendingThreadFeedEntry => ({
        type: "message",
        id: pendingMessage.messageId,
        createdAt: pendingMessage.createdAt,
        pendingMessage,
        message: {
          id: pendingMessage.messageId,
          role: "user",
          text: pendingMessage.text,
          attachments: [],
          context: pendingMessage.context,
          createdAt: pendingMessage.createdAt,
          updatedAt: pendingMessage.createdAt,
          runId: null,
          streaming: false,
          visibility: "local",
          sourceThreadId: pendingMessage.threadId,
        },
      })),
  ];
}

export function isCompactionCommandFeedEntry(entry: PendingThreadFeedEntry): boolean {
  return (
    entry.type === "message" &&
    entry.pendingMessage === undefined &&
    isCompactionCommandMessage(entry.message)
  );
}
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
… (21 more characters in traces.json.gz)
```

## Turn 8

Thinking:

```
I'm checking whether a pre-existing thinking row also shows up above the optimistic prompt in this scenario, so I'll look at how deriveThreadFeedPresentation builds the feed.


```

**shell** (completed)

```sh
sed -n 1617,1735p apps/mobile/src/lib/threadActivity.ts
```

Output:

```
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
  
… (417 more characters in traces.json.gz)
```

**shell** (completed)

```sh
sed -n 1735,1880p apps/mobile/src/lib/threadActivity.ts
```

Output:

```
    activeWorkStartedAt !== null &&
    activeRunId !== null &&
    !compactionCommandRunIds.has(activeRunId)
      ? liveRunFoldRow(activeRunId, activeWorkStartedAt)
      : null;
  let liveFoldPlaced = false;
  // Earlier turns can hold the run's own items (a subagent it continued), so wait for its prompt.
  let liveFoldReady =
    liveFold !== null &&
    !sourceFeed.some(
      (entry) => isUserMessageEntry(entry) && feedEntryRunId(entry) === liveFold.runId,
    );
  for (let sourceIndex = 0; sourceIndex < sourceFeed.length; sourceIndex += 1) {
    const entry = sourceFeed[sourceIndex]!;
    const feedIndex = retainedFeedIndices[sourceIndex]!;
    if (liveFold !== null && !liveFoldPlaced && feedEntryRunId(entry) === liveFold.runId) {
      if (isUserMessageEntry(entry)) {
        liveFoldReady = true;
      } else if (liveFoldReady) {
        result.push(liveFold);
        liveFoldPlaced = true;
      }
    }
    if (isUserMessageEntry(entry)) {
      restarts.push({ entry: feedIndex, rowsLength: result.length });
    }
    const isActiveTailGroup =
      isWorking &&
      (activeRunId !== null || runlessWorkActive) &&
      entry.type === "activity-group" &&
      activeTailGroup?.type === "activity-group" &&
      activeTailGroup.id === entry.id &&
      entry.runId === activeRunId;
    const fold = foldsByAnchorId.get(entry.id);
    if (fold) {
      const expanded = expandedRunIds.has(fold.runId);
      let row = runFoldRowsCache.get(entry);
      if (
        !row ||
        row.runId !== fold.runId ||
        row.createdAt !== fold.createdAt ||
        row.label !== fold.label ||
        row.expanded !== expanded ||
        row.deferredWorkItemIds?.join("|") !== fold.deferredWorkItemIds?.join("|")
      ) {
        row = {
          type: "run-fold",
          id: `run-fold:${fold.runId}`,
          ...(fold.deferredWorkItemIds ? { deferredWorkItemIds: fold.deferredWorkItemIds } : {}),
          createdAt: fold.createdAt,
          runId: fold.runId,
          label: fold.label,
          expanded,
        };
        runFoldRowsCache.set(entry, row);
      }
      result.push(row);
    }
    if (
      (entry.type === "message" &&
        entry.message.runId !== null &&
        compactionItemRunIds.has(entry.message.runId) &&
        isCompactionCommandMessage(entry.message)) ||
      (entry.type === "activity-group" &&
        entry.runId !== null &&
        compactionItemRunIds.has(entry.runId) &&
        isResumeCompactionAnswerGroup(entry))
    ) {
      continue;
    }
    if (!collapsedEntryIds.has(entry.id)) {
      if (
        entry.type === "activity-group" &&
        entry.runId !== null &&
        failedRunIds.has(entry.runId)
      ) {
        let rows = failedActivityGroupsCache.get(entry);
        if (!rows) {
          rows =
            entry.activities.length === 1
              ? [entry]
              : entry.activities.map((activity) => ({
                  type: "activity-group" as const,
                  id: activity.id,
                  createdAt: activity.createdAt,
                  runId: activity.runId,
                  activities: [activity],
                }));
          failedActivityGroupsCache.set(entry, rows);
        }
        result.push(...rows);
        continue;
      }
      appendPresentedFeedEntry(
        result,
        entry,
        expandedWorkGroupIds,
        activeRunId,
        isWorking,
        isActiveTailGroup,
      );
    }
  }
  if (liveFold !== null && !liveFoldPlaced) result.push(liveFold);
  if (
    isWorking &&
    activeWorkStartedAt !== null &&
    latestRun?.turnEnded !== true &&
    (activeRunId === null || !compactionCommandRunIds.has(activeRunId)) &&
    !result.some(
      (row) =>
        row.id === LIVE_ACTIVITY_ROW_ID ||
        (row.type === "activity-group" &&
          isContextCompactionActivityGroup(row) &&
          row.runId === activeRunId &&
          row.activities[0]?.projectedItem.item.status === "running"),
    )
  ) {
    const
… (1044 more characters in traces.json.gz)
```

## Turn 9

Thinking:

```
I'm checking whether the pre-existing thinking row, which lands above the optimistic prompt, is the same pattern as the new live fold row. Next I need to see whether a queued message can be filtered out once delivered, and whether latestRun can still be running while activeRunId is set.

I'm weighing whether the existing thinking row, which already sits above the optimistic prompt, makes the new live fold row a real regression or just the same pre-existing pattern repeated. I'm also checking whether the user message can lag behind the run, and where activeWorkStartedAt comes from.


```

**grep** (completed)

```json
{
  "pattern": "activeWorkStartedAt[=:]|activeWorkStartedAt =",
  "path": "apps/mobile/src"
}
```

Output:

```
Found 12 matches
/work/apps/mobile/src/lib/threadActivity.ts:
  Line 1407:   readonly activeWorkStartedAt: string | null;

  Line 1451:   activeWorkStartedAt: string | null,

  Line 1622:   activeWorkStartedAt: string | null = null,


/work/apps/mobile/src/lib/filePreview.test.ts:
  Line 469:             activeWorkStartedAt: null,

  Line 1461:           activeWorkStartedAt: null,


/work/apps/mobile/src/features/threads/ThreadDetailScreen.tsx:
  Line 247:   readonly activeWorkStartedAt: string | null;

  Line 1481:                   activeWorkStartedAt={props.activeWorkStartedAt}


/work/apps/mobile/src/features/threads/NewTaskDraftScreen.tsx:
  Line 993:         activeWorkStartedAt={null}


/work/apps/mobile/src/features/threads/ThreadFeed.tsx:
  Line 354:   readonly activeWorkStartedAt: string | null;

  Line 4055:         props.activeWorkStartedAt === null &&


/work/apps/mobile/src/features/threads/ThreadRouteScreen.tsx:
  Line 1027:           activeWorkStartedAt={


/work/apps/mobile/src/state/use-thread-composer-state.ts:
  Line 412:   const activeWorkStartedAt = (() => {

```

## Turn 10

**shell** (completed)

```sh
sed -n 280,310p apps/mobile/src/state/use-thread-composer-state.ts; sed -n 400,450p apps/mobile/src/state/use-thread-composer-state.ts; sed -n 1020,1035p apps/mobile/src/features/threads/ThreadRouteScreen.tsx
```

Output:

```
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
    if (pendingAcknowledgments.length === 0) return feed;
    return appendPendingThreadMessages(feed, feed, pendingAcknowledgments).map((entry) =>
      entry.pendingMessage ? { ...entry, acknowledged: true } : entry,
    );
  })();

  const preferencesResult = useAtomValue(mobilePreferencesAtom);
  const followUpBehavior = AsyncResult.isSuccess(preferencesResult)
    ? (preferencesResult.value.followUpBehavior ?? DEFAULT_FOLLOW_UP_BEHAVIOR)
    : DEFAULT_FOLLOW_UP_BEHAVIOR;
  const queueWorkflow = useAtomValue(
    selectedThreadDetailRef === null
      ? EMPTY_QUEUE_WORKFLOW_ATOM
      : environmentThreadDetails.queueWorkflowAtom(selectedThreadDetailRef),
  // is resumed; the queue sheet lists only the user's own messages.
  const queueHeld = queueWorkflow?.isHeld === true;
  const resumableRunId = selectedThreadProjection
    ? deriveResumableRunId(selectedThreadProjection.projection, selectedThreadRuntime)
    : null;
  const canResume = selectedThreadProjection
    ? canResumeThread(selectedThreadProjection.projection, resumableRunId, queueHeld)
    : queueHeld;

  const runlessWorkStartedAt = selectedThreadProjection
    ? deriveRunlessWorkStartedAt(selectedThreadProjection.projection)
    : null;
  const activeWorkStartedAt = (() => {
    if (!selectedThreadShell) {
      return null;
    }
    return (
      resolveThreadWorkingStartedAt({
        latestRun: selectedThreadActivityRun,
        runtime: selectedThreadRuntime,
      }) ?? runlessWorkStartedAt
    );
  })();
  const runlessWorkActive = runlessWorkStartedAt !== null;

  const providerSubagentStatus = selectedThreadProjection
    ? deriveProviderSubagentStatus(selectedThreadProjection.projection)
    : null;

  const activeThreadBusy = threadRuntimeIsActive(selectedThreadRuntime);
  const resumeCompactionTokens = (selection: ModelSelection | null, text: string, now: string) =>
    selectedEnvironmentRuntime?.connectionState === "connected" &&
    selectedThreadProjection !== null &&
    serverConfig != null &&
    selection !== null
      ? compactBeforeSendTokens({
          projection: selectedThreadProjection.projection,
          visibleTurnItems: selectedThreadVisibleTurnItems,
          selection,
          providers: serverConfig.providers,
          settings: serverConfig.settings,
          text,
          threadIdle:
            !activeThreadBusy &&
            !runlessWorkActive &&
            !isCompacting &&
            selectedThreadQueuedMessages.length === 0,
          now,
        })
      : null;
  const nowMinuteMs = useNowMinuteMs();
          connectionError={routeConnectionError}
          environmentLabel={selectedEnvironmentConnection?.environmentLabel ?? null}
          feedbackSubmissions={composer.feedbackSubmissions}
          onDismissFeedback={composer.dismissFeedback}
          selectedThreadFeed={composer.selectedThreadFeed}
          pendingHandoff={composer.pendingHandoff}
          activityRun={composer.selectedThreadActivityRun}
          activeWorkStartedAt={
            creationState?.kind === "preparing" ||
            (worktreeSetup !== null && setupTurnStartedAt === null)
              ? null
              : composer.activeWorkStartedAt
          }
          isCompacting={composer.isCompacting}
… (115 more characters in traces.json.gz)
```

## Turn 11

Thinking:

```
I'm noting that acknowledged pending messages go into props.feed with a null runId, so the live fold won't match them as its own prompt. That looks like a related case: the message is accepted by the server but not yet projected, and the run is still active. So I'm checking whether any user message has a runId matching liveFold.runId.

So the next step is to check whether any feed user message carries the active run's runId, and the answer is no for acknowledged messages, which leaves liveFoldReady true and the fold appended below the prompt. Queued messages are optimistic and not yet accepted, so they get appended below as well, which is the expected behavior. That leaves the second candidate's case, where the prompt isn't in the feed or acknowledged yet, as a timing question, and the thinking row already behaves this way, so I'm leaning toward calling it refuted as pre-existing.

I'm now checking the second candidate against the pending-approval case: the floating status returned null for pending approval or input before, so I need to see whether the thinking row also shows while awaiting user input, and whether isWorking holds in that state.


```

**grep** (completed)

```json
{
  "pattern": "export function resolveThreadWorkingStartedAt",
  "path": ".",
  "include": "*.ts"
}
```

Output:

```
Found 1 matches
/work/packages/client-runtime/src/state/models.ts:
  Line 384: export function resolveThreadWorkingStartedAt(input: {

```

## Turn 12

**shell** (completed)

```sh
sed -n 340,420p packages/client-runtime/src/state/models.ts
```

Output:

```
    snoozedUntil: nullableIso(thread.snoozedUntil ?? null),
    snoozedAt: nullableIso(thread.snoozedAt ?? null),
    limitRecovery: thread.limitRecovery ?? null,
    pinnedAt: nullableIso(thread.pinnedAt ?? null),
    autoSettleDisabledAt: nullableIso(thread.autoSettleDisabledAt ?? null),
    pinOrderKey: thread.pinOrderKey ?? null,
    activeOrderKey: thread.activeOrderKey ?? null,
    ...(thread.lastVisitedAt === undefined
      ? {}
      : { lastVisitedAt: nullableIso(thread.lastVisitedAt) }),
    opens: thread.opens ?? null,
    titleRegeneration:
      thread.titleRegeneration == null
        ? null
        : {
            requestId: thread.titleRegeneration.requestId,
            startedAt: iso(thread.titleRegeneration.startedAt),
          },
    deletedAt: nullableIso(thread.deletedAt),
    source: thread,
  };
}

export function scopeThreadShell(
  environmentId: EnvironmentId,
  thread: OrchestrationV2ThreadShell,
): EnvironmentThreadShell {
  return presentThreadShell(environmentId, thread);
}

const THREAD_PROVIDER_STACK_LIMIT = 3;

export function resolveThreadProviderStack(
  thread: Pick<EnvironmentThreadShell, "providerInstanceHistory" | "modelSelection" | "runtime">,
): ReadonlyArray<ProviderInstanceId> {
  const current = thread.runtime?.providerInstanceId ?? thread.modelSelection.instanceId;
  const previous = thread.providerInstanceHistory.filter((instanceId) => instanceId !== current);
  return [...previous.slice(-(THREAD_PROVIDER_STACK_LIMIT - 1)), current];
}

/**
 * Both shell and detail timers count from the activity-owning run's work
 * start, never last activity. A wake keeps the start of the work it continues.
 */
export function resolveThreadWorkingStartedAt(input: {
  readonly latestRun: Pick<
    ThreadRunSummary,
    "runId" | "startedAt" | "requestedAt" | "completedAt"
  > | null;
  readonly runtime: Pick<ThreadRuntimeSummary, "activeRunId" | "activityStartedAt"> | null;
}): string | null {
  const valid = (value: string | null | undefined) =>
    value != null && Number.isFinite(Date.parse(value)) ? value : null;
  if (input.runtime?.activityStartedAt !== undefined) return valid(input.runtime.activityStartedAt);
  const run = input.latestRun;
  if (run?.completedAt === null && run.runId === input.runtime?.activeRunId) {
    return valid(run.startedAt) ?? valid(run.requestedAt);
  }
  return null;
}

export function formatWorkingDurationLabel(elapsedMs: number): string {
  const seconds = Number.isFinite(elapsedMs) ? Math.max(0, Math.floor(elapsedMs / 1000)) : 0;
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

```

## Turn 13

Thinking:

```
I'm checking whether the runtime clears activityStartedAt once it starts waiting for input, so I'll look at how the server runtime defines that field.


```

**grep** (completed)

```json
{
  "pattern": "activityStartedAt",
  "path": "packages/contracts/src"
}
```

Output:

```
No matches found
```

## Turn 14

**grep** (completed)

```json
{
  "pattern": "activityStartedAt",
  "path": "packages/client-runtime/src",
  "limit": 30
}
```

Output:

```
Found 7 matches
/work/packages/client-runtime/src/state/threadExecution.ts:
  Line 379:     activityStartedAt:


/work/packages/client-runtime/src/state/models.ts:
  Line 107:   readonly activityStartedAt?: string | null | undefined;

  Line 241:     activityStartedAt:

  Line 389:   readonly runtime: Pick<ThreadRuntimeSummary, "activeRunId" | "activityStartedAt"> | null;

  Line 393:   if (input.runtime?.activityStartedAt !== undefined) return valid(input.runtime.activityStartedAt);


/work/packages/client-runtime/src/state/threadExecution.test.ts:
  Line 207:         ?.activityStartedAt,

  Line 211:         ?.activityStartedAt,

```

## Turn 15

**shell** (completed)

```sh
sed -n 340,395p packages/client-runtime/src/state/threadExecution.ts; sed -n 230,250p packages/client-runtime/src/state/models.ts
```

Output:

```
    ? null
    : { ...runtime, updatedAt: DateTime.formatIso(projection.updatedAt) };
}

/** The runtime summary a thread's structure determines: all of it but `updatedAt`. */
export function deriveThreadStructureRuntime(
  projection: ThreadStructure,
): ThreadStructureRuntime | null {
  const latestRun = deriveLatestThreadRun(projection);
  const providerSession = projection.providerSessions.findLast(
    (session) => session.providerInstanceId === projection.thread.providerInstanceId,
  );
  const usageLimitedRun = presentedUsageLimitRun(projection);
  const latestRunProjection = presentedLatestRun(projection);
  const activityRun = deriveThreadActivityRun(projection);
  const liveActivityRun = latestMatchingRun(projection, (run) =>
    ACTIVITY_RUN_STATUSES.has(run.status),
  );
  const backgroundWorkHoldsRun = backgroundWorkHoldsCompletion(
    derivePendingBackgroundWork({
      latestRun: latestRunProjection,
      providerThreads: projection.providerThreads,
      turnItems: projection.turnItems,
      activeProviderThreadId: projection.thread.activeProviderThreadId,
      runs: projection.runs,
      pullRequests: projection.thread.pullRequests,
    }),
  );
  // A pull request watch can hold a thread that never ran.
  if (latestRun === null && !backgroundWorkHoldsRun) return null;
  const activeRunId =
    latestMatchingRun(projection, (run) => INTERRUPTIBLE_RUN_STATUSES.has(run.status))?.id ?? null;
  return {
    status: usageLimitedRun
      ? "failed"
      : backgroundWorkHoldsRun && latestRunProjection?.status !== "failed"
        ? "idle"
        : (activityRun?.status ?? "idle"),
    activeRunId,
    activityStartedAt:
      liveActivityRun === null
        ? null
        : DateTime.formatIso(orchestrationV2RunWorkStartedAt(liveActivityRun)),
    providerInstanceId: projection.thread.providerInstanceId,
    providerName: providerSession?.driver ?? null,
    ...threadErrorSummary(
      latestRootProviderFailure(latestRunProjection, projection.turnItems),
      providerSession?.lastError ?? null,
    ),
  };
}

export interface UsageLimitNoticeRows {
  readonly itemIds: ReadonlySet<ThreadStructureTurnItem["id"]>;
  /** Hidden only when its text reads as the provider's limit message; see PROVIDER_LIMIT_NOTICE. */
  readonly providerNoticeItemId: ThreadStructureTurnItem["id"] | null;
function shellRuntime(thread: OrchestrationV2ThreadShell): ThreadRuntimeSummary | null {
  const parkAtIdle =
    backgroundWorkHoldsCompletion(thread.pendingBackgroundTasks ?? []) &&
    thread.status !== "failed";
  if (thread.latestRunId === null && !parkAtIdle) {
    return null;
  }
  const status = parkAtIdle ? "idle" : (thread.activityRunStatus ?? thread.status);
  return {
    status,
    activeRunId: thread.activeRunId,
    activityStartedAt:
      thread.activityRunStartedAt === undefined
        ? undefined
        : nullableIso(thread.activityRunStartedAt),
    providerInstanceId: thread.providerInstanceId,
    providerName: null,
    lastError: thread.lastError ?? null,
    lastErrorClass: thread.lastErrorClass ?? null,
    lastErrorCode: thread.lastErrorCode ?? null,
    usageLimitResetAt: thread.usageLimitResetAt ?? null,

```

## Turn 16

**grep** (completed)

```json
{
  "pattern": "ACTIVITY_RUN_STATUSES =",
  "path": "packages/client-runtime/src"
}
```

Output:

```
Found 1 matches
/work/packages/client-runtime/src/state/threadExecution.ts:
  Line 52: const ACTIVITY_RUN_STATUSES = new Set(["preparing", "starting", "running", "waiting"]);

```

## Turn 17

Thinking:

```
I'm checking whether the "Thinking" row also shows up during the waiting status, since it's appended whenever isWorking is true and the turn hasn't ended.

I'm wondering whether the thinking row also appears during waiting, so I'm checking the thinking row's label and whether ThreadFeed hides it while an approval is pending. I'll search ThreadFeed for where the thinking row gets rendered alongside the pending state.


```

**grep** (completed)

```json
{
  "pattern": "pendingApproval|PendingUserInput|awaitingInput|\"waiting\"",
  "path": "apps/mobile/src/features/threads/ThreadFeed.tsx"
}
```

Output:

```
No matches found
```

## Turn 18

**grep** (completed)

```json
{
  "pattern": "\"waiting\"",
  "path": "apps/mobile/src"
}
```

Output:

```
Found 18 matches
/work/apps/mobile/src/lib/threadActivity.ts:
  Line 490:     case "waiting":

  Line 1026:     run.status === "waiting"


/work/apps/mobile/src/lib/threadActivity.test.ts:
  Line 2189:       status: "waiting",


/work/apps/mobile/src/features/threads/threadAgentsPresentation.ts:
  Line 77:     case "waiting":


/work/apps/mobile/src/features/settings/SettingsProviderAccountsRouteScreen.tsx:
  Line 167:     state?.phase === "starting" || state?.phase === "waiting" || state?.phase === "verifying";


/work/apps/mobile/src/features/threads/threadListV2.ts:
  Line 74:   | "waiting"

  Line 287:     return "waiting";

  Line 291:     ["preparing", "queued", "starting", "running", "waiting"].includes(thread.runtime.status)

  Line 296:     return "waiting";


/work/apps/mobile/src/features/threads/threadAgentsPresentation.test.ts:
  Line 277:   it.each(["pending", "running", "waiting"] as const)(

  Line 341:     expect(resolveSubagentStopTarget({ ...native, workflow, status: "waiting" })).toBeNull();


/work/apps/mobile/src/features/threads/threadListV2.test.ts:
  Line 173:     expect(resolveThreadListV2Status(blocked)).toBe("waiting");

  Line 210:     { roster: "awaited command", task: { kind: "command", awaited: true }, status: "waiting" },


/work/apps/mobile/src/features/threads/thread-row-emphasis.ts:
  Line 7:   return !input.selected && (input.status === "working" || input.status === "waiting");


/work/apps/mobile/src/features/threads/pending-thread-feed.test.ts:
  Line 189:     const waiting = { ...pending("waiting"), sequence: 50 };

  Line 198:       "waiting",


/work/apps/mobile/src/features/threads/thread-list-v2-items.tsx:
  Line 793:       statusLabel && (statusLabel.label ?? (status === "waiting" ? "Waiting" : "Working")),

  Line 1289:                 ) : status === "waiting" ? (

```

## Turn 19

**shell** (completed)

```sh
sed -n 1015,1035p apps/mobile/src/lib/threadActivity.ts; sed -n 480,500p apps/mobile/src/lib/threadActivity.ts; grep -n "LIVE_ACTIVITY_ROW_ID\|function thinkingRow" apps/mobile/src/lib/threadActivity.ts | head
```

Output:

```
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
  activity: Pick<ThreadFeedActivity, "prominent" | "status" | "toolLike"> &
    Partial<Pick<ThreadFeedActivity, "lifecycleStatus">>,
): boolean {
  return (
    activity.prominent ||
  }
  if (!itemIsToolLike(item)) return null;
  if (item.status === "failed") return "failure";
  return item.status === "completed" ? "success" : "neutral";
}

function itemLifecycleStatus(item: OrchestrationV2TurnItem): WorkLogToolLifecycleStatus {
  switch (item.status) {
    case "pending":
    case "running":
    case "waiting":
      return "inProgress";
    case "idle":
      return "idle";
    case "completed":
      return "completed";
    case "failed":
      return "failed";
    case "cancelled":
    case "interrupted":
      return "stopped";
1846:        row.id === LIVE_ACTIVITY_ROW_ID ||
1963:const LIVE_ACTIVITY_ROW_ID = "live-activity-row";
1995:function thinkingRow(
2009:      id: LIVE_ACTIVITY_ROW_ID,
2180:  const id = shimmer ? LIVE_ACTIVITY_ROW_ID : `${live ? "work-live" : "work-toggle"}:${groupId}`;

```

## Turn 20

Thinking:

```
I'm checking whether ThreadFeed hides the thinking row when a user input is pending, so I'm grepping for "thinking" in ThreadFeed to see how those rows are rendered.


```

**grep** (completed)

```json
{
  "pattern": "type === \"thinking\"|activeUserInput|questionInFlow",
  "path": "apps/mobile/src/features/threads/ThreadFeed.tsx"
}
```

Output:

```
Found 1 matches
/work/apps/mobile/src/features/threads/ThreadFeed.tsx:
  Line 1860:   if (entry.type === "thinking") {

```

## Turn 21

**shell** (completed)

```sh
sed -n 1855,1900p apps/mobile/src/features/threads/ThreadFeed.tsx; sed -n 1995,2020p apps/mobile/src/lib/threadActivity.ts
```

Output:

```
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

  if (entry.type === "html-render") {
    return (
      <ThreadHtmlRender
        environmentId={props.environmentId}
        threadId={props.threadId}
        render={entry.render}
        frameWidth={props.contentWidth}
        iconColor={iconSubtleColor}
      />
    );
  }

  if (entry.type === "sent-message") {
    return (
      <View className="mb-1 px-1">
        <MarkdownImageAvailableWidthContext value={props.markdownContentWidth}>
          <AssistantMarkdownContent
            markdown={entry.text}
            environmentId={props.environmentId}
            markdownStyles={markdownStyles.assistant}
            linkHandlers={props.markdownLinkHandlers}
            onUseArtifactTemplate={props.onUseArtifactTemplate}
            renderImage={props.renderMarkdownImage}
            skills={props.skills}
          />
        </MarkdownImageAvailableWidthContext>
      </View>
    );
  }

function thinkingRow(
  createdAt: string,
  runId: RunId | null,
  label: string | null,
  providerStartingLabel: string | undefined,
) {
  if (
    cachedThinkingRow?.createdAt !== createdAt ||
    cachedThinkingRow.runId !== runId ||
    (cachedThinkingRow.label ?? null) !== label ||
    cachedThinkingRow.providerStartingLabel !== providerStartingLabel
  ) {
    cachedThinkingRow = {
      type: "thinking",
      id: LIVE_ACTIVITY_ROW_ID,
      createdAt,
      runId,
      ...(label === null ? {} : { label }),
      ...(providerStartingLabel === undefined ? {} : { providerStartingLabel }),
    };
  }
  return cachedThinkingRow;
}

function appendPresentedFeedEntry(
  result: ThreadFeedEntry[],

```

## Turn 22

Thinking:

```
I'm checking whether the thinking row hides during an approval, since the active tail group might be rendering under the live activity row id. The floating "Working" pill was deliberately hidden during approval, and I'm now looking at how the two interact.

I'm weighing whether the "Working for" timer counting through the waiting state is misleading, since the thread list labels that status "Waiting." The PR's comment says the live timer settles into "Worked for," which would presumably include the waiting time. I'm also wondering whether the existing Thinking row already shows during waiting, which would make the feed claim thinking anyway.

I'm now checking whether the live timer's "Working for" label is a real defect or just a design choice, since the run sits in a waiting state while the timer keeps ticking. The thread list labels that status "Waiting," so the mismatch is worth weighing. I'm leaning toward treating it as a behavior change rather than a confirmed bug, and I want to see how the web app handles the same case before deciding.


```

**grep** (completed)

```json
{
  "pattern": "Working for",
  "path": "apps/web/src",
  "limit": 10
}
```

Output:

```
Found 1 matches
/work/apps/web/src/components/chat/TimelineWorkGroupRows.tsx:
  Line 358:       Working for <WorkingTimer createdAt={row.createdAt} />

```

## Turn 23

**shell** (completed)

```sh
sed -n 330,370p apps/web/src/components/chat/TimelineWorkGroupRows.tsx; grep -rn "kind: \"working\"\|\"working-indicator\"\|type: \"working\"" apps/web/src --include=*.ts --include=*.tsx | head
```

Output:

```
          tabIndex={0}
          role="region"
          aria-label="Tool calls"
          data-tool-group-scroll
          style={{ maxHeight: `calc(min(18rem, 50dvh) + ${expandedContentHeight}px)` }}
          className={cn(
            "scrollbar-gutter-stable scroll-py-6 overflow-x-hidden rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70",
            getVirtualizedScrollFadeClassName(fades),
          )}
        />
      </WorkLogList>
    </WorkGroupViewCtx>
  );
}

const workEntryKey = (entry: TimelineWorkEntry) => entry.id;

export function WorkingTimelineRow({ row }: { row: Extract<TimelineRow, { kind: "working" }> }) {
  const { isCompacting, isPreparingWorktree, backgroundWorktreeSetup } =
    use(TimelineRowActivityCtx);
  const compacting = row.compacting === true || isCompacting;
  const shimmer = isPreparingWorktree || compacting;
  const label = isPreparingWorktree ? (
    "Setting up worktree…"
  ) : compacting ? (
    <CompactingLabel createdAt={row.createdAt} />
  ) : row.createdAt ? (
    <>
      Working for <WorkingTimer createdAt={row.createdAt} />
    </>
  ) : (
    "Working..."
  );
  return (
    <div className="border-b border-border/60 pb-2 pt-1">
      <div className="flex h-6 min-w-0 items-baseline gap-2 px-1 text-sm leading-relaxed text-muted-foreground tabular-nums">
        <span
          ref={shimmer ? observeVisibleAnimation : undefined}
          className="relative shrink-0 overflow-hidden whitespace-nowrap"
        >
          {label}
apps/web/src/components/chat/MessagesTimeline.logic.ts:533:      kind: "working";
apps/web/src/components/chat/MessagesTimeline.logic.ts:1839:      kind: "working",
apps/web/src/components/chat/MessagesTimeline.logic.ts:2302:                kind: "working",
apps/web/src/components/chat/TimelineWorkGroupRows.tsx:347:export function WorkingTimelineRow({ row }: { row: Extract<TimelineRow, { kind: "working" }> }) {
apps/web/src/components/chat/MessagesTimeline.logic.test.ts:691:      ["onReturn", { kind: "working", compacting: true }, "Context compacted before sending"],
apps/web/src/components/chat/MessagesTimeline.logic.test.ts:738:        { kind: "working" },
apps/web/src/components/chat/MessagesTimeline.logic.test.ts:948:      { kind: "working", compacting: true, createdAt: DateTime.formatIso(compactionStartedAt) },
apps/web/src/components/chat/MessagesTimeline.logic.test.ts:4513:    { kind: "working", id: "working-indicator-row", createdAt: snapshot.startedAt },

```

## Turn 24

**shell** (completed)

```sh
sed -n 1820,1845p apps/web/src/components/chat/MessagesTimeline.logic.ts; sed -n 2285,2310p apps/web/src/components/chat/MessagesTimeline.logic.ts
```

Output:

```
  // The question is answered mid-turn, so the row times this compaction, not the turn.
  const resumeCompactionEntry =
    activeCompactionEntry?.entry.runId != null &&
    resumeCompactionAgeByEntryId.has(activeCompactionEntry.id)
      ? activeCompactionEntry
      : undefined;
  const activeCompactionRunId = compactsOnReturn
    ? runningCompactionRunId
    : (resumeCompactionEntry?.entry.runId ?? null);
  const endedRunId = input.latestRun?.turnEnded === true ? input.latestRun.runId : null;
  const zenAnswerLanded =
    input.toolCallVisibility === "zen" &&
    endedRunId !== null &&
    timelineEntries.findLastIndex((entry) => timelineEntryRunId(entry) === endedRunId) >=
      activeTurnHeaderIndex;
  const appendWorkingRow = () => {
    if (compactionOnlyRunFinished || zenAnswerLanded) return;
    if (runningCompactionRunId !== null && activeCompactionRunId === null) return;
    nextRows.push({
      kind: "working",
      id: "working-indicator-row",
      createdAt:
        (compactsOnReturn ? undefined : resumeCompactionEntry?.entry.createdAt) ??
        input.activeTurnStartedAt ??
        null,
      ...(activeCompactionRunId !== null ? { compacting: true as const } : {}),
    } as const;
    const firstUserRowIndex = nextRows.findIndex(
      (row) => row.kind === "message" && row.message.role === "user",
    );
    const workingRowIndex = setupOwnsWorkingSlot
      ? nextRows.findIndex((row) => row.kind === "working")
      : -1;
    if (workingRowIndex >= 0) {
      nextRows.splice(workingRowIndex + 1, 0, setupRow);
    } else {
      const insertAt = firstUserRowIndex >= 0 ? firstUserRowIndex + 1 : nextRows.length;
      nextRows.splice(
        insertAt,
        0,
        ...(setupOwnsWorkingSlot
          ? [
              {
                kind: "working",
                id: "working-indicator-row",
                createdAt: input.worktreeSetup.startedAt,
              } as const,
              setupRow,
            ]
          : [setupRow]),
      );
    }

```

## Turn 25

Thinking:

```
I need to see whether the web client hides the working row while an approval is pending, so I'm tracing where appendWorkingRow gets called.


```

**shell** (completed)

```sh
grep -n "appendWorkingRow()\|isWorking\b" apps/web/src/components/chat/MessagesTimeline.logic.ts | head; grep -rn "isWorking=\|isWorking:" apps/web/src/components/ChatView.tsx apps/web/src/components/chat/*.tsx 2>/dev/null | head
```

Output:

```
973:  isWorking: boolean;
981:  if (!input.isWorking) {
1483:    | "isWorking"
1493:    const answering = input.isWorking && input.latestRun?.turnEnded !== true;
1530:    | "isWorking"
1544:    isWorking: input.isWorking,
1551:    runlessWorkActive: input.isWorking && input.runlessWorkActive === true,
1565:  isWorking: boolean;
1625:    isWorking: input.isWorking,
1627:  const runlessWorkActive = input.isWorking && input.runlessWorkActive === true;
apps/web/src/components/ChatView.tsx:3455:                  isWorking={isWorking}
apps/web/src/components/chat/MessagesTimeline.browser.test.tsx:106:    isWorking: false,
apps/web/src/components/chat/MessagesTimeline.browser.test.tsx:348:    const props = { ...baseProps(), isWorking: true };
apps/web/src/components/chat/MessagesTimeline.browser.test.tsx:2061:      isWorking={!completed}
apps/web/src/components/chat/MessagesTimeline.browser.test.tsx:2279:  await screen.rerender(ui({ timelineEntries: [], isWorking: false }));
apps/web/src/components/chat/MessagesTimeline.browser.test.tsx:2288:      isWorking: false,
apps/web/src/components/chat/MessagesTimeline.browser.test.tsx:2315:    ui({ pendingApprovals: [], timelineEntries: entries(true), isWorking: false }),
apps/web/src/components/chat/MessagesTimeline.tsx:234:  isWorking: boolean;
apps/web/src/components/chat/ThreadActivityBanners.tsx:94:  readonly isWorking: boolean;
apps/web/src/components/chat/useThreadLifecycle.browser.test.tsx:119:    isWorking: false,

```

## Turn 26

**shell** (completed)

```sh
grep -n "const isWorking\b\|const isWorking =" -A8 apps/web/src/components/ChatView.tsx | head -30
```

Output:

```
1502:  const isWorking = deriveTimelineWorking({
1503-    phase,
1504-    isSendBusy,
1505-    isCompacting,
1506-    runlessWorkStartedAt,
1507-  });
1508-  const activeContextWindow = deriveLatestContextWindowSnapshot(
1509-    serverVisibleTurnItems ?? [],
1510-    activeThreadLiveTokenUsage,

```

## Turn 27

Thinking:

```
The web timer seems to run for the whole job no matter the approval state, so I'm not going to dig into that. The comment says the fold row's live timer is meant to show for the full run and then settle into "Worked for," which looks deliberate. Since the mobile app already showed the thinking row during waiting, I'm leaning toward ruling candidate 3 out.

I still need to check whether the web working row appears while an approval is pending, so I'll look at how deriveTimelineWorking decides the phase.


```

**grep** (completed)

```json
{
  "pattern": "export function deriveTimelineWorking",
  "path": "apps/web/src"
}
```

Output:

```
Found 1 matches
/work/apps/web/src/components/ChatView.logic.ts:
  Line 1322: export function deriveTimelineWorking(input: {

```

## Turn 28

**shell** (completed)

```sh
sed -n 1322,1340p apps/web/src/components/ChatView.logic.ts; grep -n "const phase =" -A5 apps/web/src/components/ChatView.tsx | head; grep -rn "export function derivePhase" -A15 apps/web/src packages/client-runtime/src | head -30
```

Output:

```
export function deriveTimelineWorking(input: {
  readonly phase: SessionPhase;
  readonly isSendBusy: boolean;
  readonly isCompacting: boolean;
  readonly runlessWorkStartedAt: string | null;
}): boolean {
  return (
    input.phase === "connecting" ||
    input.phase === "running" ||
    input.isSendBusy ||
    input.isCompacting ||
    input.runlessWorkStartedAt !== null
  );
}

/** How a composer send dispatches: where it runs and whether it waits behind other work. */
export function planComposerTurn(input: {
  readonly messageText: string;
  readonly sendQueuesBehindSetup: boolean;
1375:  const phase = derivePhase(activeRuntime);
1376-  const serverThreadId = serverThread?.id;
1377-  const serverThreadEnvironmentId = serverThread?.environmentId;
1378-  const setThreadError = makeThreadErrorSetter({
1379-    routeThreadRef,
1380-    routeThreadKey,
apps/web/src/session-logic.ts:1132:export function derivePhase(runtime: ThreadStructureRuntime | null): SessionPhase {
apps/web/src/session-logic.ts-1133-  if (runtime === null) return "disconnected";
apps/web/src/session-logic.ts-1134-  if (
apps/web/src/session-logic.ts-1135-    runtime.status === "preparing" ||
apps/web/src/session-logic.ts-1136-    runtime.status === "starting" ||
apps/web/src/session-logic.ts-1137-    runtime.status === "queued"
apps/web/src/session-logic.ts-1138-  )
apps/web/src/session-logic.ts-1139-    return "connecting";
apps/web/src/session-logic.ts-1140-  if (runtime.status === "running" || runtime.status === "waiting") return "running";
apps/web/src/session-logic.ts-1141-  return "ready";
apps/web/src/session-logic.ts-1142-}
apps/web/src/session-logic.ts-1143-
apps/web/src/session-logic.ts-1144-/** Preparing and starting runs can be interrupted; Stop need not wait for running. */
apps/web/src/session-logic.ts-1145-export function deriveCanInterruptRunningThread(
apps/web/src/session-logic.ts-1146-  hasActiveThread: boolean,
apps/web/src/session-logic.ts-1147-  runtime: ThreadStructureRuntime | null,

```

## Turn 29

Thinking:

```
The web view also displays "Working for" while waiting, so the new mobile behavior lines up with web's existing design. That undercuts candidate 3: web's working row covers the "waiting" phase, and mobile's Thinking row already appears during waiting. Next I'll check candidate 4, the stopped and failed turns, starting with deriveThreadFeedRunFolds.


```

**grep** (completed)

```json
{
  "pattern": "function deriveThreadFeedRunFolds",
  "path": "apps/mobile/src/lib/threadActivity.ts"
}
```

Output:

```
Found 1 matches
/work/apps/mobile/src/lib/threadActivity.ts:
  Line 1139: function deriveThreadFeedRunFolds(

```

## Turn 30

**shell** (completed)

```sh
sed -n 1139,1260p apps/mobile/src/lib/threadActivity.ts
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
… (1057 more characters in traces.json.gz)
```

## Turn 31

Thinking:

```
I've confirmed that interrupted and failed runs get no fold, so if the user stops a running turn, the live "Working for X" row disappears and the rows below shift up. I can't see the PR description, so I'm weighing the candidate's claim that the PR only drops the row in the bare-answer case. Before this change the floating pill also vanished at the end, and the thinking row did too, so I'm asking whether the new live fold row disappearing counts as a defect.

So the row disappearing at the end of a stopped or failed turn is a feed shift of the same kind the thinking row already caused before this change, so it doesn't look like a regression. Still, the live fold now vanishes alongside the thinking row, which leaves two rows disappearing where there used to be one. I'm leaning toward plausible rather than refuted, since the PR's evident aim is the composer area, not feed rows.

I'm weighing whether the stopped-turn case is the same as the bare-answer case the candidate described as acknowledged. An interrupted run gets no fold, so its work stays expanded and the live "Working for" row simply goes away, which follows the same mechanism. That reads as deliberate rather than a separate defect, though I'm not fully sure.

Now I'm settling the verdicts on candidates 0 and 1, which have different triggers, so they get separate calls. Candidate 0 holds up, since mid-turn compaction is common and so is stopping a run. On candidate 1, the gap between preparing and working is real: once creation finishes and the state clears, the row is released, where before the working status kept it on screen.

Candidate 2 is set aside as pre-existing, since acknowledged messages get merged into the feed before they're presented.


```

I checked all five candidates against the code. Two are confirmed and three are refuted.

**Confirmed**
- **0. Mid-turn statuses now shift the composer area.** Before this PR, the `working` status reserved the pill row for the whole turn. Compacting, Stopping…, child-input and background work then replaced the label inside a row that was already there. Now the row is reserved only while one of those statuses is showing. Tapping Stop or an auto-compaction mid-turn adds the extra bottom space and then removes it, which is the shift the PR set out to remove.
- **1. A new thread's "Starting…" row collapses when its run starts.** A new thread in a local workspace (no worktree) shows the "Starting…" pill. Before, `working` took over the same row and the queued/acknowledged-message check also held it. Both are gone, so once creation finishes the row disappears and the composer area shifts at the start of the turn.

**Refuted**
- **2. Live row above the optimistic prompt.** The existing "Thinking" row is added at the end of the feed the same way, so it already sat above a not-yet-projected prompt before this PR. Acknowledged messages are also merged into the feed earlier, so the live row lands after them.
- **3. "Working for…" keeps counting during an approval or question.** The web app shows the same timer while a run is waiting, and mobile already showed its Thinking row in that state. A timer for the whole run is clearly intended.
- **4. Stopped or failed turns lose the live row.** It's true that these runs get no settled fold row. But that is the same no-fold case as a bare answer, and before this PR the Thinking row also disappeared when the turn ended. It isn't a new kind of problem.

```json
{"verdicts": [{"candidate": 0, "verdict": "confirmed", "file": "apps/mobile/src/features/threads/ThreadDetailScreen.tsx", "line": 878, "title": "Mid-turn Stop/compaction/child-input/background statuses now add and remove the pill row's inset during a turn", "body": "Before the PR, `if (props.activeWorkStartedAt !== null && contentPresentationKind === \"ready\") return { kind: \"working\", ... }` kept floatingStatus non-null for the whole turn, so later statuses (stop, child-input, compacting) replaced its label in a row that was already reserved, and background work was outranked by it. With that branch removed, a running turn with no other status has `floatingStatus === null`, so `showFloatingStatus = showWorkingControl || queuedCount > 0 || ... || props.connectionStateLabel !== \"connected\"` is false. Trigger: during a running turn, the user taps Stop (runStop becomes non-null, giving `{kind: \"stop\"}`), or auto-compaction starts (`isCompacting`), or a subagent asks a question. showFloatingStatus flips to true, and `floatingCoverageTarget = showFloatingStatus ? FLOATING_WORKING_CONTROL_COVERAGE : 0` plus `contentBottomInset={... + (showFloatingStatus ? FLOATING_WORKING_CONTROL_COVERAGE : 0)}` grow the bottom inset. It shrinks again when the status clears, so the composer area shifts mid-turn where it did not before.", "reason": "Removing the 'working' status leaves the row unreserved during turns, so transient mid-turn statuses now toggle the inset"}, {"candidate": 1, "verdict": "confirmed", "file": "apps/mobile/src/features/threads/ThreadDetailScreen.tsx", "line": 878, "title": "Plain new thread's 'Starting…' pill row collapses as soon as the run starts", "body": "For a local-workspace new thread, ThreadRouteScreen sets `creationState = { kind: \"preparing\", preparingWorktree: false }`, and floatingStatus returns `{ kind: \"preparing\", label: \"Starting…\" }`, so the row is reserved. Before the PR, once creation finished the `working` branch (and the removed `!worktreeSetupInFeed && (props.queuedMessages.length > 0 || ...acknowledged...)` clause) kept showFloatingStatus true until the turn ended. Now, when creationState becomes null and the run is working, nothing in `showFloatingStatus = showWorkingControl || queuedCount > 0 || agentsSegment !== null || ... || props.connectionStateLabel !== \"connected\"` holds the row. FLOATING_WORKING_CONTROL_COVERAGE drops out of the inset right at turn start, shifting the composer area on every new thread.", "reason": "Preparing pill still reserves the row, but nothing carries the reservation into the turn any more"}, {"candidate": 2, "verdict": "refuted", "same_as": null, "reason": "Pre-existing ordering: the Thinking row is likewise pushed at the end (`result.push(thinkingRow(activeWorkStartedAt, ...))`) before appendPendingThreadMessages appends unprojected prompts, and acknowledged messages are already merged into props.feed in use-thread-composer-state (`appendPendingThreadMessages(feed, feed, pendingAcknowledgments)`), so the live fold lands after them"}, {"candidate": 3, "verdict": "refuted", "same_as": null, "reason": "Intended run-duration timer: the comment says 'The working run's fold row shows its live timer where \"Worked for\" lands once it settles'. Web's equivalent 'Working for' row also shows while waiting (`if (runtime.status === \"running\" || runtime.status === \"waiting\") return \"running\"`), and mobile's Thinking row already showed during waiting"}, {"candidate": 4, "verdict": "refuted", "same_as": null, "reason": "Interrupted/failed runs never had a fold (`interruptedRunIds.has(runId) || failedRunIds.has(runId) ... continue`). The live row disappearing at settlement is the same no-fold case as a bare answer, and it matches the pre-existing removal of the Thinking row at turn end, so it is not a new kind of defect"}]}
```
