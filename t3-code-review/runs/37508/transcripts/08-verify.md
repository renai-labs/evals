# Session 8: verify

Model: anthropic/claude-opus-5-5 (high). Time: 2.3 min. Tokens: 36 input, 666119 cached, 11096 output.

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

[10] apps/mobile/src/lib/threadActivity.ts:1753 Live fold moves when a visible activity precedes foldable work
If a run first produces a prominent activity, notification, or another item that remains visible, followed by foldable work, the live row is inserted before that first activity. The settled fold is instead anchored at the first hidden entry in deriveThreadFeedRunFolds, after the visible activity. When the run finishes, the supposedly stable row moves across that activity and changes the feed layout.

[11] apps/mobile/src/lib/threadActivity.ts:1753 Steered turns can replace the live fold with a differently keyed row
When a run has output before a steer but its only foldable work occurs after the steer, the live row uses run-fold:<runId> above the earlier output. On settlement deriveThreadFeedRunFolds skips the empty top segment and creates a Continued fold keyed to the steer after the steer message. Thus a turn with foldable work still loses the live row and inserts a different row lower in the feed, shifting content rather than changing the label in place.

[12] apps/mobile/src/lib/threadActivity.ts:1753 [P2] Anchor the live timer to the eventual fold position
The live row is inserted before the first non-user entry belonging to the run, but the settled fold is anchored at the first hidden entry. Entries such as prominent activities, notifications, handoffs, and live subagent work are deliberately retained rather than hidden. If one precedes foldable work, the timer appears above it and the settled fold appears below it, moving the row and shifting the intervening content when the turn finishes.

[13] apps/mobile/src/lib/threadActivity.ts:1838 [P2] Keep the live row after an optimistic prompt
If work starts before its prompt is present in the projected feed, this fallback appends the live row to the presented feed. Pending messages are appended only afterwards by `appendPendingThreadMessages` in `useThreadFeedPresentation`, so the timer appears above the optimistic prompt. When the projected prompt arrives, the timer moves below it, causing the same kind of feed movement this change is intended to avoid.

[14] apps/mobile/src/lib/threadActivity.ts:1838 Incremental restart at a later runless user message duplicates the live run-fold row (duplicate key run-fold:<runId>)
deriveThreadFeedPresentation can restart from a cached previous build: rows up to a restart (a user message) are reused via previous.rows.slice(0, rowsLength). The props.feed passed in by use-thread-composer-state includes acknowledged pending messages (runId null) appended after the projected feed, and those entries are recreated with `{...entry, acknowledged: true}` on every recompute, so firstChangedIndex lands on them and presentationRestart restarts there (no entry after it belongs to an earlier run, so the restart is allowed). The reused prefix already contains the live fold placed under the active run's prompt. In the new pass, sourceFeed only starts at the ack message, so liveFoldReady is true, no entry of the active run is visited, and the fallback `if (liveFold !== null && !liveFoldPlaced) result.push(liveFold)` appends the live row again. Result: two rows with id `run-fold:<runId>` (duplicate list keys in LegendList) and a second 'Working for' timer after the follow-up message. Reproduced with a probe test: feed [prompt-1, …, prompt-2, reasoning-2, answer-2, ack-1(runId null)] with run-2 running, calling deriveThreadFeedPresentation twice with the same cache gave [..., 'prompt-2', 'run-fold:run-2', work-toggle, 'answer-2', 'ack-1', 'run-fold:run-2', 'live-activity-row'].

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
Let me take a look at the code.


```

**shell** (completed)

```sh
sed -n 1560,1860p apps/mobile/src/lib/threadActivity.ts
```

Output:

```
      userMessages += 1;
      awaitingReply = isSteerMessage(entry.message);
    } else if (reply !== null) {
      replies.push({ message: reply, index });
      lastReplyByResponse.set(reply.runId ?? `runless:${userMessages}`, reply.id);
      if (awaitingReply) {
        candidate = reply.id;
        awaitingReply = false;
      }
    }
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
      if (!firstEntryByRun.has(runId)) firstEntryByR
… (6509 more characters in traces.json.gz)
```

## Turn 2

Thinking:

```
I'm checking whether deriveThreadFeedRunFolds creates a fold for the run that's still active, since that would duplicate the live fold. I'll look at that function next.


```

**grep** (completed)

```json
{
  "pattern": "function deriveThreadFeedRunFolds|function presentationRestart|function unsettledRunId",
  "path": "apps/mobile/src/lib/threadActivity.ts"
}
```

Output:

```
Found 3 matches
/work/apps/mobile/src/lib/threadActivity.ts:
  Line 1013: function unsettledRunId(latestRun: ThreadFeedLatestRun | null): RunId | null {

  Line 1139: function deriveThreadFeedRunFolds(

  Line 1445: function presentationRestart(

```

## Turn 3

**shell** (completed)

```sh
sed -n 1000,1520p apps/mobile/src/lib/threadActivity.ts
```

Output:

```

function computeElapsedMs(startIso: string, endIso: string): number | null {
  const start = Date.parse(startIso);
  const end = Date.parse(endIso);
  return Number.isFinite(start) && Number.isFinite(end) ? Math.max(0, end - start) : null;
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
  activity: Pick<ThreadFeedActivity, "prominent" | "status" | "toolLike"> &
    Partial<Pick<ThreadFeedActivity, "lifecycleStatus">>,
): boolean {
  return (
    activity.prominent ||
    activity.lifecycleStatus === "stopped" ||
    activity.lifecycleStatus === "declined" ||
    activity.lifecycleStatus === "idle" ||
    !(activity.toolLike && activity.status === "neutral")
  );
}

interface ThreadFeedRunFold {
  readonly deferredWorkItemIds?: ReadonlyArray<string>;
  readonly runId: RunId;
  readonly createdAt: string;
  readonly hiddenEntryIds: ReadonlySet<string>;
  readonly label: string;
}

export function failedFeedRunIds(
  feed: ReadonlyArray<ThreadFeedEntry>,
  latestRun: ThreadFeedLatestRun | null,
) {
  const failed = new Set<RunId>();
  if (latestRun?.status === "failed") failed.add(latestRun.runId);
  for (const entry of feed) {
    if (entry.type !== "activity-group") continue;
    for (const activity of entry.activities) {
      const item = activity.projectedItem.item;
      if (
        item.type === "error" &&
        item.status === "failed" &&
        item.parentItemId === null &&
        item.runId !== null
      )
        failed.add(item.runId);
    }
  }
  return failed;
}

/**
 * The key a run fold uses for the message `entryId`: its run, or for an
 * imported message with no run, the runless key of the user message before
 * it, or the segment after its run's last steer when `presented` shows that
 * fold. Null for user messages, which never fold.
 */
export function messageFoldRunId(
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
    return entry.messag
… (16049 more characters in traces.json.gz)
```

## Turn 4

Thinking:

```
I'm checking whether this candidate is a real defect, and the mechanism does hold up. The open question is whether the PR is meant to prevent it, since its title is about keeping the composer area from shifting when the turn and connection status change.

I'm weighing whether the settled fold anchored at a hidden first entry really breaks the PR's promise of no shift. A run that ends with only a final answer would leave no fold at all, and a test change at line 1443 suggests that case may be intentional.

I'm checking which entries count as prominent, since that decides whether a run can start visibly and leave the fold anchored at something shown. A subagent spawn or a user question could plausibly come first, so the mechanism looks sound for those cases too.

I'm working out whether a steered turn breaks the same way. Output before the steer that is hidden, like a non-terminal assistant message, would get folded, but a final answer or prominent activity would leave nothing to fold up top. In that case the live row sits above the earlier output and then vanishes at settle, with a different row appearing lower down, so the fix for the first-entry case wouldn't cover it.

I'm settling on candidate 11 as a distinct trigger: a steered turn whose first segment has only visible output, so no fold sits up top. It shares the root cause with 10, live position not matching settled position, but the steer case needs its own handling, since anchoring at the first hidden entry alone wouldn't cover it.

I'm checking whether the steer case is narrow enough to matter. A steer adds a user message under the same run, which marks the live fold ready again, but the fold is already placed, so nothing moves there. Whether candidate 11 is a separate defect still depends on whether a steered run can start with only visible output before the steer.

I'm weighing whether candidate 11 needs its own verdict or folds into 10. The key difference is that a steered run gets a different row key, so even with the position fixed, the row identity changes. I'll confirm the steer messages carry the active run's ID and check how settled segments are built in the derivation.

I'm confirming the steer case as its own defect: a steered run gets a different row key, so even with the position fixed, the live row's identity changes at settle. Pre-steer output only stays visible if it's a final answer or prominent activity, which keeps that path narrow. Next I'll check how optimistic prompts interact with the live fold when the work starts before the user message appears in the feed.

I'm checking the presentation layer to see whether the live fold and pending messages line up there.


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

## Turn 5

**shell** (completed)

```sh
sed -n 2700,2780p apps/mobile/src/features/threads/ThreadFeed.tsx; sed -n 270,320p apps/mobile/src/state/use-thread-composer-state.ts; sed -n 100,200p apps/mobile/src/features/threads/pending-thread-feed.ts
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
    if (pendingAcknowledgments.length === 0) return feed;
    return appendPendingThreadMessages(feed, feed, pendingAcknowledgments).map((entry) =>
      entry.pendingMessage ? { ...entry, acknowledged: true } : entry,
    );

… (3214 more characters in traces.json.gz)
```

## Turn 6

Thinking:

```
I'm checking the case where the run is marked active and the prompt hasn't appeared in the projected feed yet, which would be a message that was acknowledged and sent to the server but not yet included in the projection. I'm also keeping in mind that acknowledged pending messages get appended to the feed before the presentation step, while queued messages are added after it.

I'm checking whether the prompt can be missing from the projected feed while the run is still active. The acknowledged prompt already sits in the feed with a null run id, and the live fold gets appended after it, so that case lands in the right order. The open question is whether a message still sitting in the queue, not yet acknowledged, can belong to a run that is already running, and I'm looking at where activeWorkStartedAt comes from to answer that.


```

**grep** (completed)

```json
{
  "pattern": "activeWorkStartedAt",
  "path": "apps/mobile/src",
  "include": "*.{ts,tsx}"
}
```

Output:

```
Found 28 matches
/work/apps/mobile/src/state/use-thread-composer-state.ts:
  Line 412:   const activeWorkStartedAt = (() => {

  Line 914:     activeWorkStartedAt,


/work/apps/mobile/src/lib/threadActivity.ts:
  Line 1407:   readonly activeWorkStartedAt: string | null;

  Line 1451:   activeWorkStartedAt: string | null,

  Line 1458:     previous.activeWorkStartedAt !== activeWorkStartedAt ||

  Line 1622:   activeWorkStartedAt: string | null = null,

  Line 1634:     activeWorkStartedAt,

  Line 1659:   const isWorking = activeWorkStartedAt !== null && latestRun?.status !== "preparing";

  Line 1735:     activeWorkStartedAt !== null &&

  Line 1738:       ? liveRunFoldRow(activeRunId, activeWorkStartedAt)

  Line 1841:     activeWorkStartedAt !== null &&

  Line 1856:         activeWorkStartedAt,

  Line 1933:       activeWorkStartedAt,


/work/apps/mobile/src/lib/filePreview.test.ts:
  Line 469:             activeWorkStartedAt: null,

  Line 1461:           activeWorkStartedAt: null,


/work/apps/mobile/src/features/threads/ThreadDetailScreen.tsx:
  Line 247:   readonly activeWorkStartedAt: string | null;

  Line 1481:                   activeWorkStartedAt={props.activeWorkStartedAt}


/work/apps/mobile/src/features/threads/NewTaskDraftScreen.tsx:
  Line 993:         activeWorkStartedAt={null}


/work/apps/mobile/src/features/threads/ThreadRouteScreen.tsx:
  Line 403:     working: composer.activeWorkStartedAt !== null || composer.isCompacting,

  Line 1027:           activeWorkStartedAt={

  Line 1031:               : composer.activeWorkStartedAt

  Line 1040:             composer.activeWorkStartedAt !== null &&

  Line 1045:               ? composer.activeWorkStartedAt

  Line 1053:                   working: composer.activeWorkStartedAt !== null,


/work/apps/mobile/src/features/threads/ThreadFeed.tsx:
  Line 354:   readonly activeWorkStartedAt: string | null;

  Line 2753:       props.activeWorkStartedAt,

  Line 3681:     const working = props.activeWorkStartedAt !== null || props.runlessWorkActive === true;

  Line 4055:         props.activeWorkStartedAt === null &&

```

## Turn 7

**shell** (completed)

```sh
sed -n 380,460p apps/mobile/src/state/use-thread-composer-state.ts; sed -n 1015,1060p apps/mobile/src/features/threads/ThreadRouteScreen.tsx
```

Output:

```
          item.status === "interrupted" ||
          item.status === "cancelled"),
    );
  })();
  const compactionRunning =
    activeRunId !== null &&
    selectedThreadVisibleTurnItems.some(
      ({ item }) =>
        item.runId === activeRunId && item.type === "compaction" && item.status === "running",
    );
  const isCompacting = compactCommandIsActive || compactionRunning;
  const compactionBlocksSteer = compactionBlocksSteering({
    compactCommandIsActive,
    compactionRunning,
    steersDuringCompaction: threadSteersDuringCompaction(selectedThreadProjection?.projection),
    run: selectedThreadProjection?.projection.runs.find((run) => run.id === activeRunId),
    messages: selectedThreadMessages,
  });
  const canSteerActiveTurn = queueWorkflow?.canPromoteToSteer === true && !compactionBlocksSteer;
  // A stop or a restart holds the queue, completion wakes included, until it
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
  const compactTokens =
    selectedDraft.freshContext === true
      ? null
      : resumeCompactionTokens(modelSelection, "", new Date(nowMinuteMs).toISOString());
  const fullHistoryThreadKeys = useAtomValue(fullHistoryThreadKeysAtom);
  const keepFullHistory =
    selectedThreadKey !== null && fullHistoryThreadKeys[selectedThreadKey] === true;
  const interruptibleRunId = threadRuntimeHasInterruptibleRun(selectedThreadRuntime)
    ? (selectedThreadRuntime?.activeRunId ?? null)
    : null;
          contentPresentation={contentPresentation}
          screenTone={connectionTone(
            routeConnectionState,
            routeEnvironmentRuntime?.connectionAwaitingApproval === true,
          )}
          connectionError={routeConnectionError}
          environmentLabel={selectedEnvironmentConnection?.environmentLabel ?? null}
          feedbackSubmissions={composer.feedbackSubmissions}
          onDismissFeedback={composer.dismissFeedback}
          selectedThreadFeed={composer.selectedThreadFeed}
          pendingHandoff={composer.pendingHandoff}
          activityRun={composer.selectedThreadActivityRun}
          activeWorkStartedAt={
            creationState?.kind === "
… (1416 more characters in traces.json.gz)
```

## Turn 8

Thinking:

```
I'm checking where activeWorkStartedAt comes from: it's taken from the server's latestRun/runtime, and if a run is active, its prompt message should normally already be in the projection. I'm wondering whether the run-started event could land before the message item does, and whether pending thread-creation messages or queuedMessages in the ThreadFeed props might cover that gap.

I'm wondering whether the run could be active while its prompt only sits in queuedMessages. Those are outbox messages, and the ack may not have been processed on the client yet when the runtime update arrives, so the timing could leave a gap. I also need to check whether the queued follow-up that became the active run is tracked server-side or only locally.


```

**grep** (completed)

```json
{
  "pattern": "queuedMessages=\\{",
  "path": "apps/mobile/src/features/threads"
}
```

Output:

```
Found 3 matches
/work/apps/mobile/src/features/threads/ThreadDetailScreen.tsx:
  Line 1469:                   queuedMessages={props.queuedMessages}


/work/apps/mobile/src/features/threads/ThreadRouteScreen.tsx:
  Line 1083:           queuedMessages={


/work/apps/mobile/src/features/threads/NewTaskDraftScreen.tsx:
  Line 1016:         queuedMessages={[]}

```

## Turn 9

**shell** (completed)

```sh
sed -n 1078,1095p apps/mobile/src/features/threads/ThreadRouteScreen.tsx; grep -n "selectedThreadQueuedMessages =" -A15 apps/mobile/src/state/use-thread-composer-state.ts; grep -n "function selectPendingAcknowledgedMessages" -A40 -r apps/mobile/src
```

Output:

```
          onRemoveQueuedEditAttachment={composer.onRemoveQueuedEditAttachment}
          environmentId={selectedThread.environmentId}
          projectWorkspaceRoot={selectedThreadProject?.workspaceRoot ?? null}
          threadCwd={selectedThreadCwd}
          selectedThreadQueueCount={composer.selectedThreadQueueCount}
          queuedMessages={
            selectedThreadCreation && selectedThreadCreation.outcome?.kind !== "delivered"
              ? [selectedThreadCreation.message, ...composer.selectedThreadQueuedMessages]
              : composer.selectedThreadQueuedMessages
          }
          dispatchingMessageId={composer.dispatchingQueuedMessageId}
          layoutVariant={layout.variant}
          usesAutomaticContentInsets={usesNativeHeaderGlass}
          onOpenConnectionEditor={handleOpenConnectionEditor}
          onChangeDraftMessage={composer.onChangeDraftMessage}
          onPickDraftMedia={composer.onPickDraftMedia}
          onPickDraftFiles={composer.onPickDraftFiles}
          onNativePasteImages={composer.onNativePasteImages}
236:  const selectedThreadQueuedMessages = selectedThreadKey
237-    ? (queuedMessagesByThreadKey[selectedThreadKey] ?? []).filter(
238-        (message) => message.creation === undefined,
239-      )
240-    : [];
241-  const feedbackSubmissions = selectedThreadKey
242-    ? (feedbackSubmissionsByThreadKey[selectedThreadKey] ?? [])
243-    : [];
244-  const dismissFeedback = (id: MessageId) => {
245-    if (!selectedThreadKey) return;
246-    setFeedbackSubmissionsByThreadKey((current) => ({
247-      ...current,
248-      [selectedThreadKey]: (current[selectedThreadKey] ?? []).filter((entry) => entry.id !== id),
249-    }));
250-  };
251-  const selectedThreadMessages = selectedThreadProjection?.projection.messages;
apps/mobile/src/features/threads/pending-thread-feed.ts:34:export function selectPendingAcknowledgedMessages(
apps/mobile/src/features/threads/pending-thread-feed.ts-35-  acknowledged: ReadonlyArray<AcknowledgedThreadMessage>,
apps/mobile/src/features/threads/pending-thread-feed.ts-36-  thread: {
apps/mobile/src/features/threads/pending-thread-feed.ts-37-    readonly threadKey: string | null;
apps/mobile/src/features/threads/pending-thread-feed.ts-38-    readonly queuedMessages: ReadonlyArray<QueuedThreadMessage>;
apps/mobile/src/features/threads/pending-thread-feed.ts-39-    readonly sequence: number;
apps/mobile/src/features/threads/pending-thread-feed.ts-40-    readonly projectedMessages: ReadonlyArray<{ readonly id: string }> | undefined;
apps/mobile/src/features/threads/pending-thread-feed.ts-41-  },
apps/mobile/src/features/threads/pending-thread-feed.ts-42-): ReadonlyArray<AcknowledgedThreadMessage> {
apps/mobile/src/features/threads/pending-thread-feed.ts-43-  return acknowledged.filter(
apps/mobile/src/features/threads/pending-thread-feed.ts-44-    (message) =>
apps/mobile/src/features/threads/pending-thread-feed.ts-45-      scopedThreadKey(message.environmentId, message.threadId) === thread.threadKey &&
apps/mobile/src/features/threads/pending-thread-feed.ts-46-      !thread.queuedMessages.some((queued) => queued.messageId === message.messageId) &&
apps/mobile/src/features/threads/pending-thread-feed.ts-47-      !threadHasCaughtUpTo(message, {
apps/mobile/src/features/threads/pending-thread-feed.ts-48-        sequence: thread.sequence,
apps/mobile/src/features/threads/pending-thread-feed.ts-49-        messages: thread.projectedMessages,
apps/mobile/src/features/threads/pending-thread-feed.ts-50-      }),
apps/mobile/src/features/threads/pending-thread-feed.ts-51-  );
apps/mobile/src/features/threads/pending-thread-feed.ts-52-}
apps/mobile/src/features/threads/pending-thread-feed.ts-53-
apps/mobile/src/features/threads/pending-thread-feed.ts-54-/** A row of the thread feed's list. */
apps/mobile/src/features/threads/pending-thread-feed.ts-55-export type ThreadFeedRow = PendingThreadFeedEntry | GuestPendingFeedEntry;
apps/mobile/src/features/threads/pending-thr
… (1900 more characters in traces.json.gz)
```

## Turn 10

Thinking:

```
I'm tracing how the thread-creation message reaches the feed. When the creation message isn't delivered, it gets prepended to the queued messages, but buildThreadFeed already anchors it in the feed, so the decoration step just matches it by id. That means the creation prompt is already showing up in the feed, while regular local-outbox messages leave the queue once the server acknowledges them.

I'm checking whether the server could start a run before the client sees the ack. The run only begins after the command commits, but the ack comes back on the RPC while run updates come through the subscription stream, so the order between them could go either way. That makes it timing-dependent, at best plausible. I'm also following how the acked message, which has a null runId, gets placed at the end and then replaced in the same spot once the projected prompt arrives with its runId.

Now I'm checking whether the candidate-13 timing explanation holds, and I'm moving on to candidate 14. On that one, `firstChangedIndex` may land on the acknowledged user message because its object gets recreated each compute, so I'm verifying how the restart is chosen and whether the live fold ends up duplicated.

I'm checking whether the duplicate shows up in practice: the restart could land on the acknowledged message, so I need to confirm `firstChangedIndex` and whether the previous build's cache is actually reused.

I'm checking whether `deriveThreadFeedPresentation` actually reruns when only the acknowledged message changes identity, since a cached projected part would keep the earlier rows and the duplicate depends on that.

I'm checking whether `firstChangedIndex` compares entries by identity, since the acknowledged message is recreated on each compute. If it does, the restart lands on that message and the live fold gets appended a second time.


```

**grep** (completed)

```json
{
  "pattern": "function firstChangedIndex",
  "path": "apps/mobile/src/lib"
}
```

Output:

```
Found 1 matches
/work/apps/mobile/src/lib/threadActivity.ts:
  Line 2367: function firstChangedIndex<T>(previous: ReadonlyArray<T>, next: ReadonlyArray<T>): number {

```

## Turn 11

**shell** (completed)

```sh
sed -n 1860,1960p apps/mobile/src/lib/threadActivity.ts; sed -n 2360,2380p apps/mobile/src/lib/threadActivity.ts
```

Output:

```
      ),
    );
  }
  const checkpointByRunId = new Map<RunId, ThreadCheckpointSummary>();
  for (const entry of sourceFeed) {
    if (entry.type === "message" && entry.message.checkpointSummary) {
      checkpointByRunId.set(entry.message.checkpointSummary.runId, entry.message.checkpointSummary);
    }
  }
  const workRowByRunId = new Map<RunId, number>();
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
    const first = firstEntryByRun.get(runId)!;
    if (first >= last) continue;
    crossings[first - start + 1]! += 1;
    crossings[last - start + 1]! -= 1;
  }
  let crossingRuns = 0;
  let crossingIndex = 0;
  const cleanRestarts = restarts.filter((candidate) => {
    if (candidate.entry < start) return true;
    while (crossingIndex <= candidate.entry - start) {
      crossingRuns += crossings[crossingIndex]!;
      crossingIndex += 1;
    }
    return crossingRuns === 0;
  });
  if (cache) {
    cache.presentation = {
      feed,
      latestRun,
      expandedRunIds,
      expandedWorkGroupIds,
      activeWorkStartedAt,
      runlessWorkActive,
      display,
      rows: result,
      restarts: cleanRestarts,
      firstEntryByRun,
    };
  }
  return result;
}

const continuedWorkLogRows = new WeakMap<ThreadFeedEntry, ThreadFeedEntry>();

function isWorkLogFeedRow(row: ThreadFeedEntry | undefined): boolean {
  return (
    row !== undefined &&
    (row.type === "work-toggle" ||
      row.type === "thinking" ||
      (row.type === "activity-group" &&
        !isContextCompactionActivityGroup(row) &&
        !isContextHandoffActivityGroup(row) &&
        row.activities.every(
          (activity) =>
            !activity.prominent &&
            activity.projectedItem.item.type !== "notification" &&
            activity.projectedItem.item.type !== "subagent",
        )))
  );
    const other = right.get(key);
    if (other === undefined || !setsEqual(values, other)) return false;
  }
  return true;
}

/** Index of the first entry that differs, or the shorter length when one extends the other. */
function firstChangedIndex<T>(previous: ReadonlyArray<T>, next: ReadonlyArray<T>): number {
  const limit = Math.min(previous.length, next.length);
  let index = 0;
  while (index < limit && previous[index] === next[index]) index += 1;
  return index;
}

export functi
… (377 more characters in traces.json.gz)
```

## Turn 12

Thinking:

```
I'm checking whether the restart at ack-1 gets dropped by the crossing filter. Only runs with first < last can cross, and run-2 ends at answer-2, before ack-1, so that restart stays. I'm also working out which restart gets chosen: the last one at or before firstChanged, which would be ack-1 if firstChanged points there.

I'm now checking whether a steer message, which is a user message tagged with run-2, could trigger a restart. If it did, run-2's earlier entries would sit before that restart, so the lookup would return null and the steer case is already guarded. I'm also verifying that the thinking row at the end isn't duplicated from the reused prefix, since the main path has a guard for that but the liveFold fallback doesn't.

I'm checking whether the ack-1 restart can be dropped, and it can't be, since run-2 ends before it and the crossing filter keeps it. I'm also checking the duplicate-row risk: the reused prefix already includes the liveFold placement, and the fallback path has no guard against re-adding the thinking row.

I'm now checking the duplicate-row risk on the next compute: the restart lands at ack-1 and the reused prefix would re-add the thinking row. I'm also asking whether the composer recomputes the feed on every render, since a change to the streamed answer-2 would rebuild the entries and shift firstChanged.

I'm checking whether the ack-1 restart can be dropped and how the duplicate-row risk plays out on the next recompute. I'm also asking whether a change that only touches the ack part, like queued messages or sequence, would rebuild the feed and shift firstChanged to ack-1.

I'm verifying the live fold placement against the settled layout: the live view puts the fold before the first non-user run entry, and the settled view anchors it at the first hidden entry. I want to confirm that a prominent activity item can sit first in a run, so I'm checking what "prominent" covers in practice.


```

**grep** (completed)

```json
{
  "pattern": "prominent:",
  "path": "apps/mobile/src/lib/threadActivity.ts"
}
```

Output:

```
Found 2 matches
/work/apps/mobile/src/lib/threadActivity.ts:
  Line 123:   readonly prominent: boolean;

  Line 873:     prominent: itemIsProminent(item) || (item.type === "error" && item.status === "failed"),

```

## Turn 13

**grep** (completed)

```json
{
  "pattern": "function itemIsProminent",
  "path": "apps/mobile/src/lib/threadActivity.ts",
  "literal": false
}
```

Output:

```
Found 1 matches
/work/apps/mobile/src/lib/threadActivity.ts:
  Line 463: function itemIsProminent(item: OrchestrationV2TurnItem): boolean {

```

## Turn 14

**shell** (completed)

```sh
sed -n 463,490p apps/mobile/src/lib/threadActivity.ts
```

Output:

```
function itemIsProminent(item: OrchestrationV2TurnItem): boolean {
  return (
    item.type === "fork" ||
    item.type === "thread_created" ||
    item.type === "system_notice" ||
    item.type === "proposed_plan" ||
    item.type === "secret_request" ||
    item.type === "link_request"
  );
}

function itemStatus(item: OrchestrationV2TurnItem): ThreadFeedActivity["status"] {
  if (item.type === "notification") return item.outcome === "failed" ? "failure" : null;
  if (item.type === "error") {
    if (item.status === "failed")
      return item.failure.class === "usage_limit" ? "neutral" : "failure";
    return item.status === "completed" ? "success" : "neutral";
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

```

## Turn 15

Thinking:

```
I'm weighing a few cases where a run's first item is something other than a normal message: a system notice like a model fallback, a subagent spawn that's visible while the child is live and then hidden once it finishes, or compaction activity that stays visible at the start of a turn.

I'm checking whether a run can start with a compaction entry that stays visible, so the live fold would sit before it and the hidden work after it. Then I'm treating item 11 as its own case, since steering can replace the live fold with a differently keyed row when the top segment has no hidden work. I'll confirm 11 separately and treat 13 as plausible too.


```

I checked all five candidates against the code. Three are confirmed (10, 11, 14), one is the same defect as 10 (12), and one is plausible (13) because it depends on timing.

- **10 (confirmed):** While a turn is working, the new timer row sits just above the turn's first item. Once the turn finishes, the "Worked for" row sits at the first hidden item instead. Some items stay visible on purpose: system notices, proposed plans, the latest compaction divider, notifications, handoffs, HTML/MCP output and still-running subagents. If one of these comes first, the row jumps below it when the turn ends. That contradicts the code's own comment that the timer shows "where 'Worked for' lands once it settles".
- **12:** The same defect as 10.
- **11 (confirmed):** This is a separate defect. Suppose a run's output before a steer stays visible and its hideable work only comes after the steer. Then no top fold is made at settle, only a "Continued" row under the steer with a different key (`run-fold:<runId>:steer:<id>`). The timer row disappears from above and a new row appears lower down, so even fixing its position would not fix the key change.
- **13 (plausible):** The fallback does put the timer at the end of the list, before not-yet-acknowledged queued messages. But once a message is acknowledged it is already part of the feed, so the timer lands after it. The bug only happens if the server reports the run as working before the client has processed the message's acknowledgement. That ordering can't be settled from the code alone.
- **14 (confirmed):** Acknowledged follow-up messages are rebuilt as new objects on every recompute. That makes the incremental rebuild restart at that message and reuse the earlier rows, which already contain the timer row. The rebuilt part has no entries from the working run, so the fallback adds the timer a second time. The result is two rows keyed `run-fold:<runId>` and a second "Working for" timer. The existing thinking row has a guard against exactly this (`!result.some(row => row.id === LIVE_ACTIVITY_ROW_ID ...)`), but the new fallback has none.

```json
{"verdicts": [{"candidate": 10, "verdict": "confirmed", "file": "apps/mobile/src/lib/threadActivity.ts", "line": 1753, "title": "Live run-fold row is placed above the run's first entry, but the settled fold anchors at the first hidden entry", "body": "Trigger: a working run whose first non-user entry stays visible after settling, e.g. a run that opens with an auto-compaction divider (kept via visibleCompactionId), a prominent system_notice or proposed_plan, a notification or handoff, html-render, sent-message or mcp-app, followed by foldable reasoning or tool work. While working, the loop pushes the live fold before the first entry of the run after its prompt: `} else if (liveFoldReady) { result.push(liveFold); liveFoldPlaced = true; }`. On settle, deriveThreadFeedRunFolds anchors the fold at `const firstHiddenEntry = segment.entries.find((entry) => hiddenEntryIds.has(entry.id));` / `foldsByAnchorId.set(firstHiddenEntry.id, ...)`, which comes after that visible entry. The row with id run-fold:<runId> moves from above the visible entry to below it when the turn finishes, shifting the feed. This contradicts the comment that the timer shows 'where \"Worked for\" lands once it settles'.", "reason": "Live placement uses the first run entry while the settled anchor uses the first hidden entry; these differ whenever a retained entry comes first."}, {"candidate": 11, "verdict": "confirmed", "file": "apps/mobile/src/lib/threadActivity.ts", "line": 1753, "title": "Steered run whose pre-steer output is all retained settles into a differently keyed Continued fold below the steer", "body": "Trigger: a working run produces only retained output before a steer (e.g. a final_answer-phase message, a prominent item, or an html-render) and all of its hideable work comes after the steer. While working, the live row `id: `run-fold:${runId}`` is pushed above the first run entry, before the pre-steer output. On settle, deriveThreadFeedRunFolds splits the run into segments, and the top segment is skipped by `if (!firstHiddenEntry || !hidesNonCompactionWork(segment.entries)) continue;`. Only the steer segment gets a fold, keyed `runId: steerFoldRunId(runId, steer.id)` with a 'Continued for' label and anchored after the steer. The live row disappears from the top and a new row with a different key appears lower in the feed, so the turn shifts content instead of relabelling in place.", "reason": "Steer segmentation gives the settled fold a different key and position from the single live fold."}, {"candidate": 12, "verdict": "confirmed", "same_as": 10, "file": "apps/mobile/src/lib/threadActivity.ts", "line": 1753, "title": "Same as 10: live timer not anchored at eventual fold position", "body": "Same mechanism as candidate 10: the live fold is pushed before the run's first non-user entry, while the settled fold anchors at the first hidden entry, so retained prominent, notification, handoff or live-subagent entries end up on opposite sides of the row.", "reason": "Duplicate of 10."}, {"candidate": 13, "verdict": "plausible", "file": "apps/mobile/src/lib/threadActivity.ts", "line": 1838, "title": "Live fold can land above a still-unacknowledged optimistic prompt", "body": "When no entry in the projected feed belongs to the active run, `if (liveFold !== null && !liveFoldPlaced) result.push(liveFold);` appends the live row at the end, and useThreadFeedPresentation then calls appendPendingThreadMessages, which adds undelivered queued messages after it. Acknowledged messages are already merged into props.feed by use-thread-composer-state, which puts the row after them correctly. Thread-creation prompts are anchored into the feed through anchoredMessages. So the misplacement only happens if the server reports the run as working (activeWorkStartedAt non-null, status not preparing) while the client still holds the prompt in its local outbox queue, i.e. the run update arrives before the client processes the acknowledgement. Confirming it needs the actual ordering of the RPC acknowledgement versus runtime and projection pushes.", "reason": "The mechanism is real, but the trigger depends on the ordering of the acknowledgement versus run-state updates, which the code cannot settle."}, {"candidate": 14, "verdict": "confirmed", "file": "apps/mobile/src/lib/threadActivity.ts", "line": 1838, "title": "Incremental restart at an acknowledged runless follow-up duplicates the live run-fold row", "body": "use-thread-composer-state rebuilds acknowledged pending messages on every recompute (`appendPendingThreadMessages(feed, feed, pendingAcknowledgments).map((entry) => entry.pendingMessage ? { ...entry, acknowledged: true } : entry)`), so firstChangedIndex (identity compare) lands on the acknowledged message, which has runId null. presentationRestart accepts it because no later entry belongs to an earlier run, and the restart survives the crossing filter since the active run ends before it. The reused prefix `previous!.rows.slice(0, restart.rowsLength)` already contains the live fold under the active run's prompt. In the new pass sourceFeed starts at the acknowledged message, so liveFoldReady is true and no entry of the active run is visited, leaving liveFoldPlaced false. `if (liveFold !== null && !liveFoldPlaced) result.push(liveFold);` then appends a second `run-fold:<runId>` row after the follow-up message. The result is duplicate list keys and a second 'Working for' timer. Unlike the thinking row, which checks `!result.some((row) => row.id === LIVE_ACTIVITY_ROW_ID ...)`, the fallback has no guard against a reused prefix.", "reason": "The reused prefix already holds the live fold, and the fallback appends it again without checking."}]}
```
