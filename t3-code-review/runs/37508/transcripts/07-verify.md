# Session 7: verify

Model: anthropic/claude-opus-5-5 (high). Time: 0.9 min. Tokens: 26 input, 317598 cached, 3828 output.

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

[5] apps/mobile/src/lib/threadActivity.ts:1736 Runless work loses its elapsed-time indicator
A provider-native subagent can have active runless work with a non-null activeWorkStartedAt but no latest run, as covered by the existing runless-tool-call test. activeRunId is then null, so no live timer row is created. Since this PR also removes the floating working timer, that work no longer displays its elapsed time anywhere.

[6] apps/mobile/src/lib/threadActivity.ts:1736 Runless active work loses its elapsed-time indicator
When a provider-native subagent has active runless work, `activeWorkStartedAt` is populated but `latestRun` can be null, as in the existing runless tool-call test. The `activeRunId !== null` guard then prevents the new timer row from being created. Because the floating working timer was removed, this work no longer shows an elapsed duration at all.

[7] apps/mobile/src/lib/threadActivity.ts:1736 Runless active work loses its duration entirely
Provider-native subagent threads can have active runless work: use-thread-composer-state supplies activeWorkStartedAt from runlessWorkStartedAt, but latestRun can be null. The new activeRunId requirement prevents a live timer in that case, and the old floating working timer has been removed. The existing runless-work test exercises this state, so these threads now have no elapsed working duration.

[8] apps/mobile/src/lib/threadActivity.ts:1736 [P2] Preserve the working timer for provider-native subagent threads
Provider-native subagent threads have runless root turns, so `deriveRunlessWorkStartedAt` can provide an active start time while `activeRunId` is null. This condition then suppresses the live timer, and the floating timer has also been removed. Opening a working native subagent thread therefore no longer shows its elapsed working time; the existing runless-work test exercises this state.

[9] apps/mobile/src/lib/threadActivity.ts:1751 A steer before the first output displaces the live row
If a user sends a steer before the agent produces its first non-user entry, both the original prompt and steer take this branch. The live fold is consequently placed after the steer rather than after the original prompt. When work later settles, the fold can be keyed as a steer segment instead, so the live row does not transition in place as intended.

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
I'm going to take a look at the code to see what's going on.


```

**grep** (completed)

```json
{
  "pattern": "activeRunId|activeWorkStartedAt|runlessWorkStartedAt|deriveRunlessWorkStartedAt",
  "path": "apps/mobile/src"
}
```

Output:

```
Found 77 matches
/work/apps/mobile/src/state/use-thread-composer-state.ts:
  Line 21:   deriveRunlessWorkStartedAt,

  Line 353:   const activeRunId =

  Line 354:     selectedThreadRuntime?.activeRunId && threadRuntimeIsActive(selectedThreadRuntime)

  Line 355:       ? selectedThreadRuntime.activeRunId

  Line 365:     if (!activeRunId) return false;

  Line 368:         item.runId === activeRunId &&

  Line 376:         item.runId === activeRunId &&

  Line 385:     activeRunId !== null &&

  Line 388:         item.runId === activeRunId && item.type === "compaction" && item.status === "running",

  Line 395:     run: selectedThreadProjection?.projection.runs.find((run) => run.id === activeRunId),

  Line 409:   const runlessWorkStartedAt = selectedThreadProjection

  Line 410:     ? deriveRunlessWorkStartedAt(selectedThreadProjection.projection)

  Line 412:   const activeWorkStartedAt = (() => {

  Line 420:       }) ?? runlessWorkStartedAt

  Line 423:   const runlessWorkActive = runlessWorkStartedAt !== null;

  Line 459:     ? (selectedThreadRuntime?.activeRunId ?? null)

  Line 914:     activeWorkStartedAt,


/work/apps/mobile/src/state/use-thread-selection.ts:
  Line 88:     activeRunId: runtime?.activeRunId ?? null,


/work/apps/mobile/src/test-fixtures.ts:
  Line 38:     activeRunId: null,


/work/apps/mobile/src/state/pending-thread-creation.ts:
  Line 192:     activeRunId: null,


/work/apps/mobile/src/lib/threadActivity.ts:
  Line 348:     readonly activeRunId: RunId | null;

  Line 1224:   const activeRunId = unsettledRunId(latestRun);

  Line 1228:       runId === activeRunId ||

  Line 1407:   readonly activeWorkStartedAt: string | null;

  Line 1451:   activeWorkStartedAt: string | null,

  Line 1458:     previous.activeWorkStartedAt !== activeWorkStartedAt ||

  Line 1622:   activeWorkStartedAt: string | null = null,

  Line 1634:     activeWorkStartedAt,

  Line 1659:   const isWorking = activeWorkStartedAt !== null && latestRun?.status !== "preparing";

  Line 1660:   const activeRunId = unsettledRunId(latestRun);

  Line 1664:     ? zenAnswerMessageIds(feed, start, answering, answering ? activeRunId : null)

  Line 1735:     activeWorkStartedAt !== null &&

  Line 1736:     activeRunId !== null &&

  Line 1737:     !compactionCommandRunIds.has(activeRunId)

  Line 1738:       ? liveRunFoldRow(activeRunId, activeWorkStartedAt)

  Line 1763:       (activeRunId !== null || runlessWorkActive) &&

  Line 1767:       entry.runId === activeRunId;

  Line 1832:         activeRunId,

  Line 1841:     activeWorkStartedAt !== null &&

  Line 1843:     (activeRunId === null || !compactionCommandRunIds.has(activeRunId)) &&

  Line 1849:           row.runId === activeRunId &&

  Line 1853:     const waitingOn = activeRunId === null ? 0 : runningSubagentsAtRunTail(feed, activeRunId);

  Line 1856:         activeWorkStartedAt,

  Line 1857:         activeRunId,

  Line 1933:       activeWorkStartedAt,

  Line 2026:   activeRunId: RunId | null,

  Line 2047:     cached.activeRunId !== activeRunId ||

  Line 2055:     appendActivityGroupRows(rows, entry, expandedWorkGroupIds, activeRunId, isWorking, activeTail);

  Line 2056:     cached = { activeRunId, isWorking, activeTail, rows };

  Line 2068:   activeRunId: RunId | null,

  Line 2086:       (isWorking && activity.lifecycleStatus === "inProgress" && activity.runId === activeRunId),

  Line 2102:       activeRunId,

  Line 2143:   activeRunId: RunId | null,

  Line 2150:       isWorking && activity.lifecycleStatus === "inProgress" && activity.runId === activeRunId,

  Line 2256:         activity.runId === activeRunId,


/work/apps/mobile/src/lib/filePreview.test.ts:
  Line 469:             activeWorkStartedAt: null,

  Line 1461:           activeWorkStartedAt: null,


/work/apps/mobile/src/features/home/useThreadListActions.test.ts:
  Line 647:         activeRunId: RunId.make("active-run"),


/work/apps/mobile/src/connection/environment-cache-store.test.ts:
  Line 79:  
… (1541 more characters in traces.json.gz)
```

## Turn 2

**read** (completed)

```json
{
  "path": "apps/mobile/src/lib/threadActivity.ts",
  "offset": 1610,
  "limit": 300
}
```

Output:

```
Read file apps/mobile/src/lib/threadActivity.ts, lines 1610-1909
1610: }
1611: 
1612: const DEFAULT_THREAD_FEED_DISPLAY: ThreadFeedDisplay = {
1613:   toolCallVisibility: "showAll",
1614:   revealedMessageId: null,
1615: };
1616: 
1617: export function deriveThreadFeedPresentation(
1618:   feed: ReadonlyArray<ThreadFeedEntry>,
1619:   latestRun: ThreadFeedLatestRun | null,
1620:   expandedRunIds: ReadonlySet<RunId>,
1621:   expandedWorkGroupIds: ReadonlySet<string> = new Set(),
1622:   activeWorkStartedAt: string | null = null,
1623:   runlessWorkActive = false,
1624:   cache?: ThreadFeedCache,
1625:   display: ThreadFeedDisplay = DEFAULT_THREAD_FEED_DISPLAY,
1626: ): ThreadFeedEntry[] {
1627:   const previous = cache?.presentation ?? null;
1628:   const restart = presentationRestart(
1629:     previous,
1630:     feed,
1631:     latestRun,
1632:     expandedRunIds,
1633:     expandedWorkGroupIds,
1634:     activeWorkStartedAt,
1635:     runlessWorkActive,
1636:     display,
1637:   );
1638:   const start = restart?.entry ?? 0;
1639:   const result: ThreadFeedEntry[] =
1640:     restart === null ? [] : previous!.rows.slice(0, restart.rowsLength);
1641:   const restarts = restart === null ? [] : previous!.restarts.slice(0, restart.index);
1642:   const firstEntryByRun = new Map<RunId, number>();
1643:   if (restart !== null) {
1644:     for (const [runId, entry] of previous!.firstEntryByRun) {
1645:       if (entry < start) firstEntryByRun.set(runId, entry);
1646:     }
1647:   }
1648:   const tailStart = result.length;
1649:   const lastEntryByRun = new Map<RunId, number>();
1650: 
1651:   const retainedFeed: Array<
1652:     Exclude<
1653:       ThreadFeedEntry,
1654:       { readonly type: "run-fold" | "work-toggle" | "thinking" | "viewed-images" }
1655:     >
1656:   > = [];
1657:   const retainedFeedIndices: number[] = [];
1658:   const { toolCallVisibility, revealedMessageId } = display;
1659:   const isWorking = activeWorkStartedAt !== null && latestRun?.status !== "preparing";
1660:   const activeRunId = unsettledRunId(latestRun);
1661:   const zen = toolCallVisibility === "zen";
1662:   const answering = isWorking && latestRun?.turnEnded !== true;
1663:   const zenAnswerIds = zen
1664:     ? zenAnswerMessageIds(feed, start, answering, answering ? activeRunId : null)
1665:     : null;
1666:   for (let index = start; index < feed.length; index += 1) {
1667:     let entry = feed[index]!;
1668:     if (
1669:       entry.type === "run-fold" ||
1670:       entry.type === "work-toggle" ||
1671:       entry.type === "thinking" ||
1672:       entry.type === "viewed-images"
1673:     )
1674:       continue;
1675:     const runId = feedEntryRunId(entry);
1676:     if (runId !== null) {
1677:       if (!firstEntryByRun.has(runId)) firstEntryByRun.set(runId, index);
1678:       lastEntryByRun.set(runId, index);
1679:     }
1680:     if (entry.type === "activity-group" && toolCallVisibility !== "showAll") {
1681:       const shown = activityGroupForVisibility(entry, toolCallVisibility);
1682:       if (shown === null) continue;
1683:       entry = shown;
1684:     } else if (
1685:       zenAnswerIds !== null &&
1686:       entry.type === "message" &&
1687:       entry.message.role === "assistant" &&
1688:       entry.message.id !== revealedMessageId &&
1689:       !zenAnswerIds.has(entry.message.id)
1690:     ) {
1691:       continue;
1692:     }
1693:     retainedFeed.push(entry);
1694:     retainedFeedIndices.push(index);
1695:   }
1696:   const sourceFeed = retainedFeed.map((entry, index) =>
1697:     settleSupersededReasoning(entry, index === retainedFeed.length - 1),
1698:   );
1699:   const failedRunIds = failedFeedRunIds(sourceFeed, latestRun);
1700:   const activeTailGroup = sourceFeed.at(-1);
1701:   // A bare `/compact` turn is the compaction itself: its compaction row stands in for the prompt
1702:   // and the live activity row. An answered "compact before continuing?" question folds into the
1703:   // compaction it a
… (8713 more characters in traces.json.gz)
```

**read** (completed)

```json
{
  "path": "apps/mobile/src/state/use-thread-composer-state.ts",
  "offset": 395,
  "limit": 40
}
```

Output:

```
Read file apps/mobile/src/state/use-thread-composer-state.ts, lines 395-434
395:     run: selectedThreadProjection?.projection.runs.find((run) => run.id === activeRunId),
396:     messages: selectedThreadMessages,
397:   });
398:   const canSteerActiveTurn = queueWorkflow?.canPromoteToSteer === true && !compactionBlocksSteer;
399:   // A stop or a restart holds the queue, completion wakes included, until it
400:   // is resumed; the queue sheet lists only the user's own messages.
401:   const queueHeld = queueWorkflow?.isHeld === true;
402:   const resumableRunId = selectedThreadProjection
403:     ? deriveResumableRunId(selectedThreadProjection.projection, selectedThreadRuntime)
404:     : null;
405:   const canResume = selectedThreadProjection
406:     ? canResumeThread(selectedThreadProjection.projection, resumableRunId, queueHeld)
407:     : queueHeld;
408: 
409:   const runlessWorkStartedAt = selectedThreadProjection
410:     ? deriveRunlessWorkStartedAt(selectedThreadProjection.projection)
411:     : null;
412:   const activeWorkStartedAt = (() => {
413:     if (!selectedThreadShell) {
414:       return null;
415:     }
416:     return (
417:       resolveThreadWorkingStartedAt({
418:         latestRun: selectedThreadActivityRun,
419:         runtime: selectedThreadRuntime,
420:       }) ?? runlessWorkStartedAt
421:     );
422:   })();
423:   const runlessWorkActive = runlessWorkStartedAt !== null;
424: 
425:   const providerSubagentStatus = selectedThreadProjection
426:     ? deriveProviderSubagentStatus(selectedThreadProjection.projection)
427:     : null;
428: 
429:   const activeThreadBusy = threadRuntimeIsActive(selectedThreadRuntime);
430:   const resumeCompactionTokens = (selection: ModelSelection | null, text: string, now: string) =>
431:     selectedEnvironmentRuntime?.connectionState === "connected" &&
432:     selectedThreadProjection !== null &&
433:     serverConfig != null &&
434:     selection !== null
[Output truncated. Continue reading with offset: 435]
```

## Turn 3

Thinking:

```
I'm looking at the runless case now: activeWorkStartedAt is set but activeRunId is null. The floating "working" status used to show the timer whenever activeWorkStartedAt was set, but liveFold now requires activeRunId, though a thinking row still appears for runless work. I want to see whether that thinking row displays elapsed time.

Checking how the thinking row renders, to see whether it shows elapsed time.


```

**grep** (completed)

```json
{
  "pattern": "function thinkingRow|LIVE_ACTIVITY_ROW_ID =|entry.type === \"thinking\"",
  "path": "apps/mobile/src"
}
```

Output:

```
Found 5 matches
/work/apps/mobile/src/lib/threadActivity.test.ts:
  Line 1433:     expect(presented.some((entry) => entry.type === "thinking")).toBe(false);


/work/apps/mobile/src/lib/threadActivity.ts:
  Line 1671:       entry.type === "thinking" ||

  Line 1963: const LIVE_ACTIVITY_ROW_ID = "live-activity-row";

  Line 1995: function thinkingRow(


/work/apps/mobile/src/features/threads/ThreadFeed.tsx:
  Line 1860:   if (entry.type === "thinking") {

```

## Turn 4

**read** (completed)

```json
{
  "path": "apps/mobile/src/features/threads/ThreadFeed.tsx",
  "offset": 1855,
  "limit": 40
}
```

Output:

```
Read file apps/mobile/src/features/threads/ThreadFeed.tsx, lines 1855-1894
1855:         ) : null}
1856:       </View>
1857:     );
1858:   }
1859: 
1860:   if (entry.type === "thinking") {
1861:     return (
1862:       <ThreadThinkingRow
1863:         rowSizing={props.workRowSizing}
1864:         iconSubtleColor={iconSubtleColor}
1865:         label={entry.label}
1866:         providerStartingLabel={entry.providerStartingLabel}
1867:       />
1868:     );
1869:   }
1870: 
1871:   if (entry.type === "html-render") {
1872:     return (
1873:       <ThreadHtmlRender
1874:         environmentId={props.environmentId}
1875:         threadId={props.threadId}
1876:         render={entry.render}
1877:         frameWidth={props.contentWidth}
1878:         iconColor={iconSubtleColor}
1879:       />
1880:     );
1881:   }
1882: 
1883:   if (entry.type === "sent-message") {
1884:     return (
1885:       <View className="mb-1 px-1">
1886:         <MarkdownImageAvailableWidthContext value={props.markdownContentWidth}>
1887:           <AssistantMarkdownContent
1888:             markdown={entry.text}
1889:             environmentId={props.environmentId}
1890:             markdownStyles={markdownStyles.assistant}
1891:             linkHandlers={props.markdownLinkHandlers}
1892:             onUseArtifactTemplate={props.onUseArtifactTemplate}
1893:             renderImage={props.renderMarkdownImage}
1894:             skills={props.skills}
[Output truncated. Continue reading with offset: 1895]
```

**read** (completed)

```json
{
  "path": "apps/mobile/src/lib/threadActivity.ts",
  "offset": 1990,
  "limit": 30
}
```

Output:

```
Read file apps/mobile/src/lib/threadActivity.ts, lines 1990-2019
1990:     };
1991:   }
1992:   return cachedLiveRunFoldRow;
1993: }
1994: 
1995: function thinkingRow(
1996:   createdAt: string,
1997:   runId: RunId | null,
1998:   label: string | null,
1999:   providerStartingLabel: string | undefined,
2000: ) {
2001:   if (
2002:     cachedThinkingRow?.createdAt !== createdAt ||
2003:     cachedThinkingRow.runId !== runId ||
2004:     (cachedThinkingRow.label ?? null) !== label ||
2005:     cachedThinkingRow.providerStartingLabel !== providerStartingLabel
2006:   ) {
2007:     cachedThinkingRow = {
2008:       type: "thinking",
2009:       id: LIVE_ACTIVITY_ROW_ID,
2010:       createdAt,
2011:       runId,
2012:       ...(label === null ? {} : { label }),
2013:       ...(providerStartingLabel === undefined ? {} : { providerStartingLabel }),
2014:     };
2015:   }
2016:   return cachedThinkingRow;
2017: }
2018: 
2019: function appendPresentedFeedEntry(
[Output truncated. Continue reading with offset: 2020]
```

## Turn 5

Thinking:

```
The thinking row has no timer now, and zen mode drops the timer too, though a comment says that's deliberate. The runless case doesn't have a comment explaining it, so I'll check whether it was meant to lose the timer by looking at the runless test.


```

**grep** (completed)

```json
{
  "pattern": "runless",
  "path": "apps/mobile/src/lib/threadActivity.test.ts"
}
```

Output:

```
Found 10 matches
/work/apps/mobile/src/lib/threadActivity.test.ts:
  Line 939:     for (const runless of [false, true]) {

  Line 942:           projected(runless ? { ...item, runId: null } : item, position),

  Line 952:       expect(foldRunId, String(runless)).toBe(runless ? "runless:message-user" : runId);

  Line 1267:     const runless = <T extends OrchestrationV2TurnItem>(item: T, id: string, ordinal: number) => ({

  Line 1274:       runless(

  Line 1280:       runless({ ...assistantMessage(at), messageId: MessageId.make(id) }, id, ordinal);

  Line 1286:           runless(command("2026-06-20T00:00:04.000Z"), "launch-ls", 2),

  Line 1290:             ? runless(

  Line 1295:             : runless(command("2026-06-20T00:01:17.000Z"), "resume-ls", 5),

  Line 1406:   it("keeps a provider-native subagent's runless tool call live while it works", () => {

```

## Turn 6

**read** (completed)

```json
{
  "path": "apps/mobile/src/lib/threadActivity.test.ts",
  "offset": 1400,
  "limit": 50
}
```

Output:

```
Read file apps/mobile/src/lib/threadActivity.test.ts, lines 1400-1449
1400:         outcome: "completed",
1401:         summary: "Background task finished",
1402:       }),
1403:     ).toEqual(["user", "run-fold", "assistant"]);
1404:   });
1405: 
1406:   it("keeps a provider-native subagent's runless tool call live while it works", () => {
1407:     const startedAt = "2026-06-20T00:00:01.000Z";
1408:     const { exitCode: _exitCode, ...completedCommand } = command();
1409:     const runningCommand: OrchestrationV2TurnItem = {
1410:       ...completedCommand,
1411:       runId: null,
1412:       status: "running",
1413:       completedAt: null,
1414:       output: "",
1415:     };
1416:     const feed = buildThreadFeed([
1417:       projected({ ...userMessage(), runId: null }, 0),
1418:       projected(runningCommand, 1),
1419:     ]);
1420: 
1421:     const presented = deriveThreadFeedPresentation(
1422:       feed,
1423:       null,
1424:       new Set(),
1425:       new Set(),
1426:       startedAt,
1427:       true,
1428:     );
1429:     expect(presented.find((entry) => entry.type === "activity-group")).toMatchObject({
1430:       id: "live-activity-row",
1431:       activities: [{ live: true, groupStandIn: { label: "Running vp" } }],
1432:     });
1433:     expect(presented.some((entry) => entry.type === "thinking")).toBe(false);
1434:   });
1435: 
1436:   it("does not show Thinking once the open run's provider turn has ended", () => {
1437:     const startedAt = "2026-04-01T00:00:01.000Z";
1438:     const run = { runId, status: "running" as const, startedAt, completedAt: null };
1439:     expect(
1440:       deriveThreadFeedPresentation(
1441:         [],
1442:         { ...run, turnEnded: true },
1443:         new Set(),
1444:         new Set(),
1445:         startedAt,
1446:       ).map((row) => row.type),
1447:     ).toEqual(["run-fold"]);
1448:   });
1449:   it("hides tool calls or everything but the final answer", () => {
[Output truncated. Continue reading with offset: 1450]
```

## Turn 7

Thinking:

```
I'm checking whether runless work used to show the floating "Working" timer, which it did whenever activeWorkStartedAt was set. Next I need to see how ThreadRouteScreen passes activeWorkStartedAt into ThreadDetailScreen.


```

**read** (completed)

```json
{
  "path": "apps/mobile/src/features/threads/ThreadRouteScreen.tsx",
  "offset": 1020,
  "limit": 40
}
```

Output:

```
Read file apps/mobile/src/features/threads/ThreadRouteScreen.tsx, lines 1020-1059
1020:           connectionError={routeConnectionError}
1021:           environmentLabel={selectedEnvironmentConnection?.environmentLabel ?? null}
1022:           feedbackSubmissions={composer.feedbackSubmissions}
1023:           onDismissFeedback={composer.dismissFeedback}
1024:           selectedThreadFeed={composer.selectedThreadFeed}
1025:           pendingHandoff={composer.pendingHandoff}
1026:           activityRun={composer.selectedThreadActivityRun}
1027:           activeWorkStartedAt={
1028:             creationState?.kind === "preparing" ||
1029:             (worktreeSetup !== null && setupTurnStartedAt === null)
1030:               ? null
1031:               : composer.activeWorkStartedAt
1032:           }
1033:           isCompacting={composer.isCompacting}
1034:           compactBeforeSend={composer.compactBeforeSend}
1035:           runlessWorkActive={composer.runlessWorkActive}
1036:           extensionStatuses={composer.extensionStatuses}
1037:           providerSubagentStatus={composer.providerSubagentStatus}
1038:           creationState={creationState}
1039:           setupWorkingStartedAt={
1040:             composer.activeWorkStartedAt !== null &&
1041:             worktreeSetupSnapshot !== null &&
1042:             composer.selectedThreadFeed.filter(
1043:               (entry) => entry.type === "message" && entry.message.role === "user",
1044:             ).length <= 1
1045:               ? composer.activeWorkStartedAt
1046:               : null
1047:           }
1048:           worktreeSetup={
1049:             worktreeSetup
1050:               ? {
1051:                   snapshot: worktreeSetup,
1052:                   turnStartedAt: setupTurnStartedAt,
1053:                   working: composer.activeWorkStartedAt !== null,
1054:                   turnStarted: setupTurnStartedAt !== null,
1055:                   onCancel: handleCancelWorktreeSetup,
1056:                   onWorkLocally: setupMessage && selectedThreadProject ? handleWorkLocally : null,
1057:                 }
1058:               : null
1059:           }
[Output truncated. Continue reading with offset: 1060]
```

## Turn 8

Thinking:

```
I'm confirming that the earlier runless case had a floating timer and that the newer version doesn't, and the same defect shows up in cases 5 through 8. Next is candidate 9, where a steer arrives before any output. I need to check whether steer messages carry the same runId as the prompt, and how the feed handles user-message entries, since if nothing non-user has been placed yet, the live fold may only get appended at the end.

The steer's runId and how the feed orders user-message entries are what decide where the live fold lands. Once the agent produces output after the steer, that output sorts after it, so the live fold would sit before the first output and after the steer. The open question is where the settled fold goes, and whether folds anchored to steers need to be keyed as a steer segment.


```

**grep** (completed)

```json
{
  "pattern": "steer|segment",
  "path": "apps/mobile/src/lib/threadActivity.ts"
}
```

Output:

```
Found 39 matches
/work/apps/mobile/src/lib/threadActivity.ts:
  Line 1076:  * it, or the segment after its run's last steer when `presented` shows that

  Line 1096:       const steerId = runId === null ? undefined : lastSteerIdByRunId.get(runId);

  Line 1097:       if (runId === null || steerId === undefined) return runId;

  Line 1098:       // Tool visibility can drop all output before the steer, leaving no split.

  Line 1099:       const steerKey = steerFoldRunId(runId, steerId);

  Line 1100:       return presented.some((row) => row.type === "run-fold" && row.runId === steerKey)

  Line 1101:         ? steerKey

  Line 1108: function steerFoldRunId(runId: RunId, steerEntryId: string): RunId {

  Line 1109:   return RunId.make(`${runId}:steer:${steerEntryId}`);

  Line 1154:       entry.message.inputIntent === "steer" ||

  Line 1155:       entry.message.inputIntent === "promoted_queued_to_steer"

  Line 1167:       /** Each steer after the run has output starts a segment at this index into `entries`. */

  Line 1168:       steerSegments: Array<{ startIndex: number; steer: ThreadFeedEntry }>;

  Line 1176:       const steerGroup =

  Line 1180:       if (steerGroup && steerGroup.entries.length > 0) {

  Line 1181:         // Back-to-back steers split once, after the last of them.

  Line 1182:         if (steerGroup.steerSegments.at(-1)?.startIndex === steerGroup.entries.length) {

  Line 1183:           steerGroup.steerSegments.pop();

  Line 1185:         steerGroup.steerSegments.push({ startIndex: steerGroup.entries.length, steer: entry });

  Line 1201:       group = { entries: [], startBoundary: pendingUserBoundary, steerSegments: [] };

  Line 1303:     // The top row keeps the whole turn's time. Work after a steer folds under

  Line 1304:     // its own row below that steer, keyed apart so each segment opens alone.

  Line 1305:     const segments = [

  Line 1308:         entries: group.entries.slice(0, group.steerSegments[0]?.startIndex),

  Line 1311:       ...group.steerSegments.map(({ startIndex, steer }, index) => {

  Line 1312:         const entries = group.entries.slice(startIndex, group.steerSegments[index + 1]?.startIndex);

  Line 1313:         const segmentMs = computeElapsedMs(

  Line 1314:           steer.createdAt,

  Line 1317:             .reduce<string | null>(maxIsoTimestamp, null) ?? steer.createdAt,

  Line 1320:           runId: steerFoldRunId(runId, steer.id),

  Line 1322:           label: segmentMs !== null ? `Continued for ${formatDuration(segmentMs)}` : "Continued",

  Line 1326:     for (const segment of segments) {

  Line 1327:       const firstHiddenEntry = segment.entries.find((entry) => hiddenEntryIds.has(entry.id));

  Line 1328:       if (!firstHiddenEntry || !hidesNonCompactionWork(segment.entries)) continue;

  Line 1329:       const deferredWorkItemIds = segment.entries.flatMap((entry) =>

  Line 1340:         runId: segment.runId,

  Line 1343:           segment.entries.flatMap((entry) => (hiddenEntryIds.has(entry.id) ? [entry.id] : [])),

  Line 1345:         label: segment.label,

  Line 1521:     (message.inputIntent === "steer" || message.inputIntent === "promoted_queued_to_steer")

```

## Turn 9

**read** (completed)

```json
{
  "path": "apps/mobile/src/lib/threadActivity.ts",
  "offset": 1140,
  "limit": 220
}
```

Output:

```
Read file apps/mobile/src/lib/threadActivity.ts, lines 1140-1359
1140:   feed: ReadonlyArray<ThreadFeedEntry>,
1141:   latestRun: ThreadFeedLatestRun | null,
1142:   runlessWorkActive: boolean,
1143:   feedFailedRunIds: ReadonlySet<RunId>,
1144: ): ReadonlyMap<string, ThreadFeedRunFold> {
1145:   const terminalAssistantMessageIdByRun = new Map<RunId, string>();
1146:   const retainedAnswerIds = finalAnswerIds(feed);
1147:   const interruptedRunIds = new Set<RunId>();
1148:   const failedRunIds = new Set(feedFailedRunIds);
1149:   const promptIndexByRunId = new Map<RunId, number>();
1150:   for (const [index, entry] of feed.entries()) {
1151:     if (
1152:       entry.type !== "message" ||
1153:       entry.message.role !== "user" ||
1154:       entry.message.inputIntent === "steer" ||
1155:       entry.message.inputIntent === "promoted_queued_to_steer"
1156:     ) {
1157:       continue;
1158:     }
1159:     const runId = entry.message.runId;
1160:     if (runId != null && !promptIndexByRunId.has(runId)) promptIndexByRunId.set(runId, index);
1161:   }
1162:   const groupsByRunId = new Map<
1163:     RunId,
1164:     {
1165:       entries: ThreadFeedEntry[];
1166:       startBoundary: string | null;
1167:       /** Each steer after the run has output starts a segment at this index into `entries`. */
1168:       steerSegments: Array<{ startIndex: number; steer: ThreadFeedEntry }>;
1169:     }
1170:   >();
1171:   let runlessKey: RunId | null = null;
1172:   let responseKey: RunId | null = null;
1173:   let pendingUserBoundary: string | null = null;
1174:   for (const [index, entry] of feed.entries()) {
1175:     if (entry.type === "message" && entry.message.role === "user") {
1176:       const steerGroup =
1177:         isSteerMessage(entry.message) && entry.message.runId != null
1178:           ? groupsByRunId.get(entry.message.runId)
1179:           : undefined;
1180:       if (steerGroup && steerGroup.entries.length > 0) {
1181:         // Back-to-back steers split once, after the last of them.
1182:         if (steerGroup.steerSegments.at(-1)?.startIndex === steerGroup.entries.length) {
1183:           steerGroup.steerSegments.pop();
1184:         }
1185:         steerGroup.steerSegments.push({ startIndex: steerGroup.entries.length, steer: entry });
1186:       }
1187:       pendingUserBoundary = entry.message.createdAt;
1188:       runlessKey = entry.message.runId == null ? RunId.make(`runless:${entry.id}`) : null;
1189:       responseKey = entry.message.runId ?? runlessKey;
1190:       continue;
1191:     }
1192:     const ownRunId = feedEntryFoldRunId(entry, runlessKey);
1193:     if (!ownRunId) continue;
1194:     // Resumed subagents keep their original turn position and fold, leaving later run folds under their own prompts.
1195:     const runId =
1196:       responseKey !== null && (promptIndexByRunId.get(ownRunId) ?? -1) > index
1197:         ? responseKey
1198:         : ownRunId;
1199:     let group = groupsByRunId.get(runId);
1200:     if (!group) {
1201:       group = { entries: [], startBoundary: pendingUserBoundary, steerSegments: [] };
1202:       pendingUserBoundary = null;
1203:       groupsByRunId.set(runId, group);
1204:     }
1205:     group.entries.push(entry);
1206:     if (entry.type === "message") {
1207:       terminalAssistantMessageIdByRun.set(runId, entry.id);
1208:     }
1209:     if (entry.type !== "activity-group") continue;
1210:     for (const activity of entry.activities) {
1211:       const item = activity.projectedItem.item;
1212:       if (item.type === "run_interrupt_result") interruptedRunIds.add(runId);
1213:       if (
1214:         runId === runlessKey &&
1215:         item.type === "error" &&
1216:         item.status === "failed" &&
1217:         item.parentItemId === null
1218:       ) {
1219:         failedRunIds.add(runId);
1220:       }
1221:     }
1222:   }
1223: 
1224:   const activeRunId = unsettledRunId(latestRun);
1225:   const foldsByAnchorId = new Map<string, ThreadFee
… (6652 more characters in traces.json.gz)
```

## Turn 10

Thinking:

```
Since there's no steer group yet, the steer segment doesn't apply here. Both the settled and live folds land after that point and share the same key, `run-fold:R`. The idea of keying the fold as a steer segment instead doesn't hold, because steer segments only get created under a condition I haven't confirmed yet.

The steer message only gets a segment when steerGroup has entries, so the "steer segment" alternative falls apart. Both folds sit after the steer and share the key `run-fold:R`, so that alternative is ruled out. Since the steer always comes before the first output, the claim doesn't hold up.


```

Candidates 5–8 all describe the same defect, and it's real. Candidate 9 doesn't hold up.

**Candidates 5–8: confirmed (one defect).** A working provider-native subagent thread no longer shows how long it has been working.
- **The state:** in `use-thread-composer-state.ts`, `activeWorkStartedAt` falls back to `runlessWorkStartedAt` (`?? runlessWorkStartedAt`). For a runless turn, `latestRun` is null, so `activeRunId = unsettledRunId(latestRun)` is null too. The existing test "keeps a provider-native subagent's runless tool call live while it works" builds exactly this state: `latestRun` null, `activeWorkStartedAt` set, `runlessWorkActive` true.
- **Before the PR:** `ThreadDetailScreen` showed a floating "Working Xs" timer whenever `activeWorkStartedAt !== null` and the content was ready. That covered runless work, because `ThreadRouteScreen` passes `composer.activeWorkStartedAt` through.
- **After the PR:** that timer is removed. The new in-feed timer row is gated on `activeRunId !== null &&` (`threadActivity.ts:1736`), so it is never created here. The only live row left is the Thinking row or the live activity row, and neither renders a duration. `ThreadThinkingRow` gets only `label` and `providerStartingLabel`.
- **Not deliberate:** the code's comments explain dropping the timer for Zen mode ("Zen never folds…"), but nothing explains runless work. The PR causes this.

**Candidate 9: refuted.** I traced a steer sent before the agent's first output:
- **Live row:** while the loop only sees the prompt and the steer, the live row isn't placed, so it is appended at the end, after the steer. When output arrives, it is placed before the first non-user entry of that run, which is still after the steer.
- **Settled row:** the steer becomes a steer segment only if the run already has entries: `if (steerGroup && steerGroup.entries.length > 0)` (line 1180). Here the run's group doesn't exist yet when the steer is seen, so no segment is made. The finished row is keyed `run-fold:${runId}` and anchored at the first hidden entry, also after the steer.
- **Result:** the live row and the finished row share the same id and position, so the row does update in place.

```json
{"verdicts": [{"candidate": 5, "verdict": "confirmed", "file": "apps/mobile/src/lib/threadActivity.ts", "line": 1736, "title": "Runless active work (provider-native subagent threads) no longer shows any elapsed working time", "body": "Trigger: a provider-native subagent thread with active runless work. use-thread-composer-state sets activeWorkStartedAt from `resolveThreadWorkingStartedAt(...) ?? runlessWorkStartedAt` while latestRun is null, so `activeRunId = unsettledRunId(latestRun)` is null. The existing test 'keeps a provider-native subagent's runless tool call live while it works' builds this state (latestRun null, startedAt set, runlessWorkActive true). The new live timer row is gated by `activeRunId !== null &&` (line 1736), so it is never created. The PR also removes the floating `working` status from ThreadDetailScreen; before, it showed 'Working Xs' whenever `props.activeWorkStartedAt !== null`, which included runless work. The only remaining live rows are the Thinking row (ThreadThinkingRow gets only label and providerStartingLabel) or the live activity row, and neither shows a duration. Result: the elapsed working timer disappears entirely for these threads.", "reason": "Removing the floating timer and gating its replacement on activeRunId drops the timer for runless work, a path that had one before."}, {"candidate": 6, "verdict": "confirmed", "same_as": 5, "reason": "Same defect: the activeRunId !== null guard plus the removed floating timer leave runless work without a timer."}, {"candidate": 7, "verdict": "confirmed", "same_as": 5, "reason": "Same defect as candidate 5."}, {"candidate": 8, "verdict": "confirmed", "same_as": 5, "reason": "Same defect as candidate 5."}, {"candidate": 9, "verdict": "refuted", "same_as": null, "reason": "A steer before any output does not create a steer segment: `if (steerGroup && steerGroup.entries.length > 0)` (line 1180) fails because the run's group does not exist yet. The settled fold is keyed `run-fold:${runId}` and anchored at the first hidden entry after the steer. The live fold is pushed before the first non-user entry of the run, also after the steer. Same id and same position, so the row transitions in place."}]}
```
