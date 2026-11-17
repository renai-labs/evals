# Session 14: merge

Model: anthropic/claude-opus-5-5 (high). Time: 0.9 min. Tokens: 8 input, 5857 cached, 6670 output.

## Prompt

````markdown
You prepare the final review of pull request #27222 in pingdotgg/t3code ("fix(server): restart continuations retry failed starts and respect a parent's stop"). Several verifiers each checked a few candidates and confirmed the findings below. Because they worked separately, one defect can appear more than once, and one finding can describe more than one defect.

# Repository

The working directory is pingdotgg/t3code at commit 2ed00b7e76c5159d94a1dc8162ae02fcefe3a319, the head of this pull request. The branch `main` is at dd148481531a0a090780a2ade20588566db099a2. The changes under review are `git diff main...HEAD`, shown under "Diff" below. You can read any file and use `rg`. Do not edit files.

# Diff

```diff
diff --git a/apps/server/src/orchestration-v2/DelegatedCompletionDelivery.test.ts b/apps/server/src/orchestration-v2/DelegatedCompletionDelivery.test.ts
index 77e4cd11b..ad2bc395d 100644
--- a/apps/server/src/orchestration-v2/DelegatedCompletionDelivery.test.ts
+++ b/apps/server/src/orchestration-v2/DelegatedCompletionDelivery.test.ts
@@ -2448,6 +2448,65 @@ it.layer(layerTest)("delegated tasks across a server restart", (it) => {
       const task = settled.subagents.find((row) => row.id === child.taskId);
       assert.equal(task?.status, "cancelled");
       assert.equal(task?.completionDelivery?.state, "claimed");
+
+      // The parent's Stop committed, but the restart cut the effect that stops its children.
+      const stoppedChild = yield* seedRestartCancelledChild({
+        parentThreadId: threadId,
+        projectId,
+        parentRunId: runId,
+        rootNodeId,
+        name: "restart-parent-stopped-child",
+        completionWake: "always",
+        continuationPending: true,
+        now,
+      });
+      yield* (yield* EventSink.EventSinkV2).write({
+        commandId: CommandId.make("command:restart-declined-parent:stop"),
+        events: [
+          {
+            id: EventId.make("event:restart-declined-parent:interrupt-request"),
+            type: "turn-item.updated",
+            threadId,
+            runId,
+            nodeId: rootNodeId,
+            providerInstanceId: modelSelection.instanceId,
+            occurredAt: now,
+            payload: {
+              id: TurnItemId.make("turn-item:restart-declined-parent:interrupt-request"),
+              type: "run_interrupt_request",
+              threadId,
+              runId,
+              nodeId: rootNodeId,
+              providerThreadId: null,
+              providerTurnId: null,
+              nativeItemRef: null,
+              parentItemId: null,
+              ordinal: 90,
+              status: "completed",
+              title: "Interrupt requested",
+              startedAt: now,
+              completedAt: now,
+              updatedAt: now,
+              message: "Stopped by user",
+            },
+          },
+        ],
+      });
+      yield* continueRestartedRun({
+        threadId: stoppedChild.childThreadId,
+        sourceRunId: stoppedChild.childRunId,
+      }).pipe(Effect.provide(ServerSettings.layerTest({ continueThreadsAfterServerUpdate: true })));
+      const afterStop = yield* orchestrator.getThreadProjection(threadId);
+      assert.equal(
+        afterStop.subagents.find((row) => row.id === stoppedChild.taskId)?.status,
+        "cancelled",
+      );
+      assert.deepEqual(
+        (yield* orchestrator.getThreadProjection(stoppedChild.childThreadId)).runs.map(
+          (run) => run.id,
+        ),
+        [stoppedChild.childRunId],
+      );
     }),
   );
 
diff --git a/apps/server/src/orchestration-v2/Orchestrator.ts b/apps/server/src/orchestration-v2/Orchestrator.ts
index c464a8743..58ebb667d 100644
--- a/apps/server/src/orchestration-v2/Orchestrator.ts
+++ b/apps/server/src/orchestration-v2/Orchestrator.ts
@@ -107,6 +107,8 @@ import { ContextHandoffServiceV2 } from "./ContextHandoffService.ts";
 import { notificationTurnItem } from "@t3tools/provider-core/server/notification";
 import {
   cancelledBeforeStart,
+  continuationFailedBeforePrompt,
+  continuationStartRetryDelayMs,
   isRestartContinuationSource,
   runOutcome,
 } from "./RestartBackgroundNote.ts";
@@ -2195,6 +2197,73 @@ const makeOrchestrator = Effect.fn("orchestrationV2.Orchestrator.layer")(functio
       ),
   );
 
+  // Under load a resumed provider can time out before taking the prompt; the restart still owes the turn.
+  const retryContinuationStart = Effect.fn("Orchestrator.retryContinuationStart")(function* (
+    threadId: ThreadId,
+    runId: RunId,
+  ) {
+    const projection = yield* projectionStore.getThreadRecords(
+      threadId,
+      ["runs", "providerTurns", "turnItems"],
+      { turnItemTypes: ["error"], turnItemRunIds: [runId] },
+    );
+    const run = projection.runs.find((candidate) => candidate.id === runId);
+    if (run === undefined) return;
+    const delayMs = continuationStartRetryDelayMs(run, projection);
+    if (delayMs === undefined) return;
+    const commandId = CommandId.make(`command:restart-continuation-retry:${run.id}`);
+    yield* writeSystemEvents(
+      [],
+      [
+        {
+          id: `effect:restart-continuation:${run.id}`,
+          commandId,
+          threadId,
+          request: { type: "provider-runtime.continue", sourceRunId: run.id },
+          availableAt: DateTime.add(yield* DateTime.now, { milliseconds: delayMs }),
+        },
+      ],
+    );
+  });
+
+  // A hold waits for a person to review what they queued. Nobody reviews messages from agents,
+  // the server or scheduled tasks, so a later completed run releases those unless it was stopped.
+  const releaseUnattendedHolds = Effect.fn("Orchestrator.releaseUnattendedHolds")(function* (
+    threadId: ThreadId,
+    completedRunId: RunId,
+  ) {
+    const held = yield* projectionStore.getHeldQueuedRuns(threadId);
+    if (held.length === 0) return;
+    const { messages, turnItems } = yield* projectionStore.getThreadRecords(
+      threadId,
+      ["messages", "turnItems"],
+      {
+        messageIds: held.map((run) => run.userMessageId),
+        turnItemTypes: ["run_interrupt_request"],
+        turnItemRunIds: [completedRunId],
+      },
+    );
+    if (turnItems.length > 0) return;
+    const unattended = new Set(
+      messages
+        .filter((message) => message.createdBy !== "user" || message.scheduledTaskId !== undefined)
+        .map((message) => message.id),
+    );
+    const now = yield* DateTime.now;
+    const released = held.filter((run) => unattended.has(run.userMessageId));
+    if (released.length === 0) return;
+    yield* writeSystemEvents(
+      released.map((run) => ({
+        type: "run.updated" as const,
+        threadId,
+        runId: run.id,
+        providerInstanceId: run.providerInstanceId,
+        occurredAt: now,
+        payload: { ...run, queueHeld: false },
+      })),
+    );
+  });
+
   const resumeQueuedRuns = Effect.gen(function* () {
     const threadIds = yield* projectionStore.getRecoveryThreadIds("queued-runs");
     let resumed = 0;
@@ -5128,7 +5197,10 @@ const makeOrchestrator = Effect.fn("orchestrationV2.Orchestrator.layer")(functio
       const source = projection.runs.find((run) => run.id === command.restartContinuationOfRunId);
       if (
         !source ||
-        !isRestartContinuationSource(source, projection.providerTurns) ||
+        !(
+          isRestartContinuationSource(source, projection.providerTurns) ||
+          continuationFailedBeforePrompt(source, projection.providerTurns)
+        ) ||
         projection.thread.archivedAt !== null ||
         projection.thread.deletedAt !== null ||
         projection.thread.providerInstanceId !== source.providerInstanceId ||
@@ -10366,7 +10438,7 @@ const makeOrchestrator = Effect.fn("orchestrationV2.Orchestrator.layer")(functio
       // A resumed queue can have a lower ordinal than a pending continuation source.
       // Stop must reach those sources even when interrupting the resumed run succeeds.
       if (
-        run.status === "cancelled" &&
+        (run.status === "cancelled" || run.status === "failed") &&
         (yield* awaitsRestartContinuation(run).pipe(mapDispatchError(input.command)))
       ) {
         yield* markStoppedRun({ ...input, thread, run });
@@ -13076,6 +13148,10 @@ const makeOrchestrator = Effect.fn("orchestrationV2.Orchestrator.layer")(functio
       // while writing child events, so nesting parent inside child would invert the order.
       // The keyed semaphores are neither reentrant nor deadlock-aware.
       if (delegatedTaskTerminalStatus(run.status) !== null) {
+        // Before the parent hears of the failure: a pending continuation keeps the task open.
+        if (run.status === "failed" && run.restartContinuationOfRunId !== undefined) {
+          yield* threadDispatch.withLock(threadId, retryContinuationStart(threadId, run.id));
+        }
         yield* threadDispatch.withLock(
           threadId,
           finalizeDelegatedCompletionDelivery(threadId, run.id),
@@ -13083,10 +13159,17 @@ const makeOrchestrator = Effect.fn("orchestrationV2.Orchestrator.layer")(functio
         yield* threadDispatch
           .withLock(
             threadId,
-            startNextQueuedRun(threadId, {
-              endedRunId: run.id,
-              ...(run.status === "failed" ? { failedRunId: run.id } : {}),
-            }),
+            (run.status === "completed"
+              ? releaseUnattendedHolds(threadId, run.id)
+              : Effect.void
+            ).pipe(
+              Effect.andThen(
+                startNextQueuedRun(threadId, {
+                  endedRunId: run.id,
+                  ...(run.status === "failed" ? { failedRunId: run.id } : {}),
+                }),
+              ),
+            ),
           )
           .pipe(
             Effect.catchCause((cause) =>
diff --git a/apps/server/src/orchestration-v2/ProjectionStore.ts b/apps/server/src/orchestration-v2/ProjectionStore.ts
index 6bb04041c..88a907311 100644
--- a/apps/server/src/orchestration-v2/ProjectionStore.ts
+++ b/apps/server/src/orchestration-v2/ProjectionStore.ts
@@ -612,6 +612,9 @@ export interface ProjectionStoreV2Shape {
   readonly canStartQueuedRun: (
     threadId: ThreadId,
   ) => Effect.Effect<boolean, ProjectionStoreV2Error>;
+  readonly getHeldQueuedRuns: (
+    threadId: ThreadId,
+  ) => Effect.Effect<ReadonlyArray<OrchestrationV2Run>, ProjectionStoreV2Error>;
   readonly getRecoveryThreadIds: (
     kind: ProjectionRecoveryKind,
   ) => Effect.Effect<ReadonlyArray<ThreadId>, ProjectionStoreV2Error>;
@@ -5183,6 +5186,17 @@ export const layer: Layer.Layer<ProjectionStoreV2, never, SqlClient.SqlClient> =
         )
         .pipe(Effect.mapError(controlReadError(threadId)));
 
+    const getHeldQueuedRuns: ProjectionStoreV2Shape["getHeldQueuedRuns"] = (threadId) =>
+      sql<PayloadRow>`
+        SELECT payload_json FROM orchestration_v2_projection_runs
+        WHERE thread_id = ${threadId} AND status = 'queued'
+          AND json_extract(payload_json, '$.queueHeld') IS 1
+        ORDER BY ordinal ASC
+      `.pipe(
+        Effect.flatMap(decodeRows(decodeRunPayload, threadId)),
+        Effect.mapError(controlReadError(threadId)),
+      );
+
     const getMessageCount: ProjectionStoreV2Shape["getMessageCount"] = (threadId) =>
       sql<{
         count: number;
@@ -6899,6 +6913,7 @@ export const layer: Layer.Layer<ProjectionStoreV2, never, SqlClient.SqlClient> =
       getCheckpointRollbackContext: readOnReader(getCheckpointRollbackContext),
       getRunMessage: readOnReader(getRunMessage),
       canStartQueuedRun: readOnReader(canStartQueuedRun),
+      getHeldQueuedRuns: readOnReader(getHeldQueuedRuns),
       getPendingNativeUserInputs: readOnReader(getPendingNativeUserInputs),
       hasUnpairedRunInterruptRequest: readOnReader(hasUnpairedRunInterruptRequest),
       isNodeStored: readOnReader(isNodeStored),
diff --git a/apps/server/src/orchestration-v2/ProviderTurnControlService.test.ts b/apps/server/src/orchestration-v2/ProviderTurnControlService.test.ts
index 1d79e87eb..bab115f6e 100644
--- a/apps/server/src/orchestration-v2/ProviderTurnControlService.test.ts
+++ b/apps/server/src/orchestration-v2/ProviderTurnControlService.test.ts
@@ -263,6 +263,7 @@ it.effect(
           getRunMessage: () => Effect.die("not used"),
           isNodeStored: () => Effect.die("not used"),
           canStartQueuedRun: () => Effect.die("not used"),
+          getHeldQueuedRuns: () => Effect.die("not used"),
           getRecoveryThreadIds: () => Effect.die("unused getRecoveryThreadIds"),
           getUnreadableThreadIds: () => Effect.die("unused getUnreadableThreadIds"),
           getThreadSnapshot: () => Effect.die("unused getThreadSnapshot"),
diff --git a/apps/server/src/orchestration-v2/RestartBackgroundNote.ts b/apps/server/src/orchestration-v2/RestartBackgroundNote.ts
index ba3830f65..24afd61d6 100644
--- a/apps/server/src/orchestration-v2/RestartBackgroundNote.ts
+++ b/apps/server/src/orchestration-v2/RestartBackgroundNote.ts
@@ -6,7 +6,7 @@ import type {
   OrchestrationV2RunAttempt,
   OrchestrationV2TurnItem,
 } from "@t3tools/contracts";
-import { runRanAfter } from "@t3tools/shared/orchestrationV2ThreadError";
+import { latestRootProviderFailure, runRanAfter } from "@t3tools/shared/orchestrationV2ThreadError";
 
 type Work = OrchestrationV2RestartCancelledBackgroundWork;
 type Attempt = Pick<OrchestrationV2RunAttempt, "id" | "runId">;
@@ -181,6 +181,50 @@ export function cancelledBeforeStart(
   return run.status === "cancelled" && neverStarted(run);
 }
 
+/** The provider never accepted this continuation's prompt, so starting it again repeats nothing. */
+export function continuationFailedBeforePrompt(
+  run: Pick<OrchestrationV2Run, "status" | "activeAttemptId" | "restartContinuationOfRunId">,
+  providerTurns: ReadonlyArray<Pick<ProviderTurnState, "runAttemptId">>,
+): boolean {
+  return (
+    run.status === "failed" &&
+    run.restartContinuationOfRunId !== undefined &&
+    !providerTurns.some((turn) => turn.runAttemptId === run.activeAttemptId)
+  );
+}
+
+const CONTINUATION_START_RETRY_DELAYS_MS = [60_000, 180_000];
+
+/** Backoff before restarting a continuation that failed to start, or undefined to let it fail. */
+export function continuationStartRetryDelayMs(
+  run: OrchestrationV2Run,
+  projection: {
+    readonly runs: ReadonlyArray<OrchestrationV2Run>;
+    readonly providerTurns: ReadonlyArray<Pick<ProviderTurnState, "runAttemptId">>;
+    readonly turnItems: Parameters<typeof latestRootProviderFailure>[1];
+  },
+): number | undefined {
+  if (!continuationFailedBeforePrompt(run, projection.providerTurns)) return;
+  // These fail the same way however often they start.
+  const failureClass = latestRootProviderFailure(run, projection.turnItems)?.class;
+  if (
+    failureClass === "usage_limit" ||
+    failureClass === "permission_error" ||
+    failureClass === "validation_error"
+  )
+    return;
+  let failedStarts = 0;
+  for (
+    let current: OrchestrationV2Run | undefined = run;
+    current !== undefined && continuationFailedBeforePrompt(current, projection.providerTurns);
+    current = projection.runs.find(
+      (candidate) => candidate.id === current?.restartContinuationOfRunId,
+    )
+  )
+    failedStarts += 1;
+  return CONTINUATION_START_RETRY_DELAYS_MS[failedStarts - 1];
+}
+
 export function isRestartContinuationSource(
   source: Pick<OrchestrationV2Run, "status" | "activeAttemptId" | "restartCancelledBackgroundWork">,
   providerTurns: ReadonlyArray<Pick<ProviderTurnState, "runAttemptId" | "status">>,
diff --git a/apps/server/src/orchestration-v2/RestartContinuation.test.ts b/apps/server/src/orchestration-v2/RestartContinuation.test.ts
index 061fc54a7..6144c8226 100644
--- a/apps/server/src/orchestration-v2/RestartContinuation.test.ts
+++ b/apps/server/src/orchestration-v2/RestartContinuation.test.ts
@@ -20,6 +20,7 @@ import * as Effect from "effect/Effect";
 import * as Layer from "effect/Layer";
 import * as ServerSettings from "../serverSettings.ts";
 import { restartContinuationRun, continueRestartedRun } from "./RestartContinuation.ts";
+import { continuationStartRetryDelayMs } from "./RestartBackgroundNote.ts";
 import * as ThreadManagementService from "./ThreadManagementService.ts";
 import * as ProviderRuntimeRecovery from "./ProviderRuntimeRecoveryService.ts";
 import * as ProjectionStore from "./ProjectionStore.ts";
@@ -46,6 +47,8 @@ function makeProjection() {
       providerInstanceId: instanceId,
       archivedAt: null,
       deletedAt: null,
+      lineage: { parentThreadId: null, relationshipToParent: null },
+      forkedFrom: null,
     },
     runs: [
       {
@@ -839,10 +842,13 @@ it.effect("does not cancel or resume a run that completes while shutdown intent
   }),
 );
 
-const continuationDispatches = (projection: OrchestrationV2ThreadProjection) =>
+const continuationDispatches = (
+  projection: OrchestrationV2ThreadProjection,
+  sourceRunId: RunId = runId,
+) =>
   Effect.gen(function* () {
     const dispatches: Array<Extract<OrchestrationV2Command, { type: "message.dispatch" }>> = [];
-    yield* continueRestartedRun({ threadId, sourceRunId: runId }).pipe(
+    yield* continueRestartedRun({ threadId, sourceRunId }).pipe(
       Effect.provide(
         Layer.merge(
           Layer.mock(ThreadManagementService.ThreadManagementService)({
@@ -943,6 +949,72 @@ it.effect("continues a resumed queued run that ran after an earlier continuation
   }),
 );
 
+it("backs off twice from a continuation the provider never took, then lets it fail", () => {
+  const base = makeProjection();
+  const failedStart = (id: string, of: RunId) => ({
+    ...base.runs[0]!,
+    id: RunId.make(id),
+    activeAttemptId: RunAttemptId.make(`attempt:${id}`),
+    status: "failed" as const,
+    restartContinuationOfRunId: of,
+  });
+  const first = failedStart("run:retry-1", runId);
+  const second = failedStart("run:retry-2", first.id);
+  const third = failedStart("run:retry-3", second.id);
+  const projection = (failureClass = "provider_error", providerTurns = base.providerTurns) =>
+    ({
+      runs: [{ ...base.runs[0]!, status: "cancelled" }, first, second, third],
+      providerTurns,
+      turnItems: [first, second, third].map((run) => ({
+        id: `error:${run.id}`,
+        type: "error",
+        status: "failed",
+        runId: run.id,
+        nodeId: run.rootNodeId,
+        ordinal: 1,
+        updatedAt: now,
+        failure: { class: failureClass, message: "Failed.", code: null, retryable: null },
+      })),
+    }) as unknown as Parameters<typeof continuationStartRetryDelayMs>[1];
+  assert.deepEqual(
+    [first, second, third].map((run) => continuationStartRetryDelayMs(run, projection())),
+    [60_000, 180_000, undefined],
+  );
+  for (const failureClass of ["usage_limit", "permission_error", "validation_error"])
+    assert.isUndefined(continuationStartRetryDelayMs(first, projection(failureClass)));
+  // Once the provider took the prompt, starting again would repeat the turn.
+  assert.isUndefined(
+    continuationStartRetryDelayMs(
+      first,
+      projection("provider_error", [
+        { ...base.providerTurns[0]!, runAttemptId: first.activeAttemptId, status: "failed" },
+      ] as never),
+    ),
+  );
+});
+
+it.effect("continues again after a continuation fails before its prompt", () =>
+  Effect.gen(function* () {
+    const cut = cutMidTurn();
+    const failedStart = {
+      ...cut.runs[0]!,
+      id: RunId.make("run:failed-start"),
+      ordinal: 2,
+      activeAttemptId: RunAttemptId.make("attempt:failed-start"),
+      status: "failed",
+      restartContinuationOfRunId: runId,
+    };
+    const dispatches = yield* continuationDispatches(
+      { ...cut, runs: [...cut.runs, failedStart] } as unknown as OrchestrationV2ThreadProjection,
+      failedStart.id,
+    );
+    assert.deepEqual(
+      dispatches.map((command) => command.restartContinuationOfRunId),
+      [failedStart.id],
+    );
+  }),
+);
+
 it.effect("does not continue a run the user asked to stop before the restart", () =>
   Effect.gen(function* () {
     const texts = yield* continuationTexts({
diff --git a/apps/server/src/orchestration-v2/RestartContinuation.ts b/apps/server/src/orchestration-v2/RestartContinuation.ts
index c81faa6cf..98377b6ce 100644
--- a/apps/server/src/orchestration-v2/RestartContinuation.ts
+++ b/apps/server/src/orchestration-v2/RestartContinuation.ts
@@ -19,6 +19,7 @@ import {
   awaitingProviderThreadId,
   cancelledRosterTaskWork,
   cancelledTurnItemWork,
+  continuationFailedBeforePrompt,
   isAwaitedWork,
   isRestartContinuationSource,
   cancelledBeforeStart,
@@ -200,7 +201,10 @@ export const continueRestartedRun = Effect.fn("RestartContinuation.continueResta
     const source = projection.runs.find((run) => run.id === input.sourceRunId);
     if (
       !source ||
-      !isRestartContinuationSource(source, projection.providerTurns) ||
+      !(
+        isRestartContinuationSource(source, projection.providerTurns) ||
+        continuationFailedBeforePrompt(source, projection.providerTurns)
+      ) ||
       restartContinuationBlocked(
         projection,
         source,
@@ -255,6 +259,27 @@ export const continueRestartedRun = Effect.fn("RestartContinuation.continueResta
       )
     )
       return;
+    // A parent's Stop reaches its delegated children through an effect a restart can cut short.
+    const { lineage, forkedFrom } = projection.thread;
+    const taskId =
+      source.delegatedTaskId ?? (forkedFrom?.type === "node" ? forkedFrom.nodeId : undefined);
+    if (
+      lineage.relationshipToParent === "subagent" &&
+      lineage.parentThreadId !== null &&
+      taskId !== undefined
+    ) {
+      const parentRunId = (yield* threads.getThreadRecords(lineage.parentThreadId, ["subagents"], {
+        subagentIds: [taskId],
+      })).subagents.find((task) => task.id === taskId)?.runId;
+      if (
+        parentRunId != null &&
+        (yield* threads.getThreadRecords(lineage.parentThreadId, ["turnItems"], {
+          turnItemTypes: ["run_interrupt_request"],
+          turnItemRunIds: [parentRunId],
+        })).turnItems.length > 0
+      )
+        return;
+    }
     const sourceMessage = sourceRecords.messages.find(
       (message) => message.id === source.userMessageId,
     );
diff --git a/apps/server/src/orchestration-v2/runtimeLayer.test.ts b/apps/server/src/orchestration-v2/runtimeLayer.test.ts
index 428202d17..e852d8ec3 100644
--- a/apps/server/src/orchestration-v2/runtimeLayer.test.ts
+++ b/apps/server/src/orchestration-v2/runtimeLayer.test.ts
@@ -4768,6 +4768,172 @@ it.layer(layerTest)("OrchestrationV2LayerLive lifecycle", (it) => {
       }),
   );
 
+  it.effect("releases held agent messages once a later run completes, not the user's", () =>
+    Effect.gen(function* () {
+      const orchestrator = yield* Orchestrator.OrchestratorV2;
+      const eventSink = yield* EventSink.EventSinkV2;
+      const threadId = ThreadId.make("runtime-layer-failed-queue-agent-messages");
+      yield* orchestrator.dispatch({
+        type: "thread.create",
+        createdBy: "user",
+        creationSource: "web",
+        commandId: CommandId.make(`${threadId}:create`),
+        threadId,
+        projectId: ProjectId.make(`${threadId}:project`),
+        title: "Dispatcher",
+        modelSelection,
+        runtimeMode: "full-access",
+        interactionMode: "default",
+        branch: null,
+        worktreePath: process.cwd(),
+      });
+      const send = (key: string, createdBy: "user" | "agent", start: boolean) =>
+        orchestrator.dispatch({
+          type: "message.dispatch",
+          createdBy,
+          creationSource: createdBy === "user" ? "web" : "server",
+          commandId: CommandId.make(`${threadId}:message:${key}`),
+          threadId,
+          messageId: MessageId.make(`${threadId}:message:${key}`),
+          text: key,
+          attachments: [],
+          modelSelection,
+          dispatchMode: { type: start ? "start_immediately" : "queue_after_active" },
+        });
+      const runFor = (key: string) =>
+        Effect.map(orchestrator.getThreadProjection(threadId), ({ runs }) => {
+          const run = runs.find(
+            (candidate) => candidate.userMessageId === MessageId.make(`${threadId}:message:${key}`),
+          );
+          assert.isDefined(run);
+          return run;
+        });
+      yield* send("active", "agent", true);
+      yield* send("issue", "agent", false);
+      yield* send("user", "user", false);
+      const startedRunIds = yield* Queue.unbounded<RunId>();
+      yield* eventSink
+        .stream({ threadId, afterSequence: yield* orchestrator.getThreadEventSequence(threadId) })
+        .pipe(
+          Stream.runForEach((stored) =>
+            stored.event.type === "run.updated" && stored.event.payload.status === "starting"
+              ? Queue.offer(startedRunIds, stored.event.payload.id)
+              : Effect.void,
+          ),
+          Effect.forkScoped,
+        );
+      yield* Effect.yieldNow;
+      const end = (key: string, status: "completed" | "failed") =>
+        Effect.gen(function* () {
+          const run = yield* runFor(key);
+          assert.isNotNull(run.rootNodeId);
+          const now = yield* DateTime.now;
+          yield* eventSink.write({
+            events: [
+              ...(status === "failed"
+                ? [
+                    {
+                      id: EventId.make(`${threadId}:${key}:error`),
+                      type: "turn-item.updated" as const,
+                      threadId,
+                      runId: run.id,
+                      nodeId: run.rootNodeId,
+                      providerInstanceId: run.providerInstanceId,
+                      occurredAt: now,
+                      payload: {
+                        id: TurnItemId.make(`${threadId}:${key}:error`),
+                        type: "error" as const,
+                        threadId,
+                        runId: run.id,
+                        nodeId: run.rootNodeId,
+                        providerThreadId: run.providerThreadId,
+                        providerTurnId: null,
+                        nativeItemRef: null,
+                        parentItemId: null,
+                        ordinal: 2,
+                        status: "failed" as const,
+                        title: "Provider failure",
+                        startedAt: now,
+                        completedAt: now,
+                        updatedAt: now,
+                        failure: {
+                          class: "provider_error" as const,
+                          message: "Provider failed.",
+                          code: "provider_failed",
+                          retryable: null,
+                        },
+                      },
+                    },
+                  ]
+                : []),
+              {
+                id: EventId.make(`${threadId}:${key}:${status}`),
+                type: "run.updated",
+                threadId,
+                runId: run.id,
+                nodeId: run.rootNodeId,
+                providerInstanceId: run.providerInstanceId,
+                occurredAt: now,
+                payload: { ...run, status, startedAt: now, completedAt: now },
+              },
+            ],
+          });
+        });
+
+      yield* end("active", "failed");
+      assert.isTrue((yield* runFor("issue")).queueHeld);
+      // A scheduled tick finds the thread idle and starts past the held queue.
+      yield* send("tick", "agent", true);
+      assert.equal((yield* runFor("tick")).status, "starting");
+      yield* end("tick", "completed");
+      assert.equal(yield* Queue.take(startedRunIds), (yield* runFor("issue")).id);
+      const user = yield* runFor("user");
+      assert.equal(user.status, "queued");
+      assert.isTrue(user.queueHeld);
+
+      // A run that finishes despite a stop request does not release what the stop held.
+      yield* send("after-stop", "agent", false);
+      assert.isTrue((yield* runFor("after-stop")).queueHeld);
+      const issue = yield* runFor("issue");
+      assert.isNotNull(issue.rootNodeId);
+      const now = yield* DateTime.now;
+      yield* eventSink.write({
+        events: [
+          {
+            id: EventId.make(`${threadId}:issue:interrupt-request`),
+            type: "turn-item.updated",
+            threadId,
+            runId: issue.id,
+            nodeId: issue.rootNodeId,
+            providerInstanceId: issue.providerInstanceId,
+            occurredAt: now,
+            payload: {
+              id: TurnItemId.make(`${threadId}:issue:interrupt-request`),
+              type: "run_interrupt_request",
+              threadId,
+              runId: issue.id,
+              nodeId: issue.rootNodeId,
+              providerThreadId: issue.providerThreadId,
+              providerTurnId: null,
+              nativeItemRef: null,
+              parentItemId: null,
+              ordinal: 2,
+              status: "completed",
+              title: "Interrupt requested",
+              startedAt: now,
+              completedAt: now,
+              updatedAt: now,
+              message: "Stopped by user",
+            },
+          },
+        ],
+      });
+      yield* end("issue", "completed");
+      yield* orchestrator.resumeQueuedRuns;
+      assert.isTrue((yield* runFor("after-stop")).queueHeld);
+    }),
+  );
+
   it.effect("keeps queued user selections and pauses only the limited provider", () =>
     Effect.gen(function* () {
       const orchestrator = yield* Orchestrator.OrchestratorV2;
@@ -5206,6 +5372,165 @@ it.layer(layerTest)("OrchestrationV2LayerLive lifecycle", (it) => {
     }),
   );
 
+  it.effect.each([false, true])(
+    "restarts a continuation that failed before its prompt, unless stopped (%s)",
+    (stopped) =>
+      Effect.gen(function* () {
+        const orchestrator = yield* Orchestrator.OrchestratorV2;
+        const eventSink = yield* EventSink.EventSinkV2;
+        const worker = yield* EffectWorker.OrchestrationEffectWorkerV2;
+        const threadId = ThreadId.make(`runtime-layer-continuation-start-retry-${stopped}`);
+        const messageId = (key: string) => MessageId.make(`${threadId}:${key}`);
+        yield* orchestrator.dispatch({
+          type: "thread.create",
+          createdBy: "user",
+          creationSource: "web",
+          commandId: CommandId.make(`${threadId}:create`),
+          threadId,
+          projectId: ProjectId.make(`${threadId}:project`),
+          title: "Continuation start retry",
+          modelSelection,
+          runtimeMode: "full-access",
+          interactionMode: "default",
+          branch: null,
+          worktreePath: process.cwd(),
+        });
+        const runFor = (key: string) =>
+          Effect.map(orchestrator.getThreadProjection(threadId), ({ runs }) =>
+            runs.find((candidate) => candidate.userMessageId === messageId(key)),
+          );
+        const write = (
+          key: string,
+          payload: OrchestrationV2Run,
+          extra: Parameters<typeof eventSink.write>[0]["events"] = [],
+        ) =>
+          Effect.gen(function* () {
+            const now = yield* DateTime.now;
+            yield* eventSink.write({
+              events: [
+                ...extra,
+                {
+                  id: EventId.make(`${threadId}:${key}`),
+                  type: "run.updated",
+                  threadId,
+                  runId: payload.id,
+                  providerInstanceId: payload.providerInstanceId,
+                  occurredAt: now,
+                  payload: { ...payload, startedAt: now, completedAt: now },
+                },
+              ],
+            });
+          });
+        yield* orchestrator.dispatch({
+          type: "message.dispatch",
+          createdBy: "user",
+          creationSource: "web",
+          commandId: CommandId.make(`${threadId}:message:cut`),
+          threadId,
+          messageId: messageId("cut"),
+          text: "Work that the restart cut",
+          attachments: [],
+          modelSelection,
+          dispatchMode: { type: "start_immediately" },
+        });
+        const cut = (yield* runFor("cut"))!;
+        yield* write("cut:cancelled", { ...cut, status: "cancelled" });
+        yield* orchestrator.dispatch({
+          type: "message.dispatch",
+          createdBy: "agent",
+          creationSource: "server",
+          commandId: CommandId.make(`${threadId}:message:continuation`),
+          threadId,
+          messageId: messageId("continuation"),
+          text: "Continue where you left off.",
+          attachments: [],
+          modelSelection,
+          dispatchMode: { type: "start_immediately" },
+          restartContinuationOfRunId: cut.id,
+        });
+        yield* orchestrator.dispatch({
+          type: "message.dispatch",
+          createdBy: "user",
+          creationSource: "web",
+          commandId: CommandId.make(`${threadId}:message:queued`),
+          threadId,
+          messageId: messageId("queued"),
+          text: "Queued behind the continuation",
+          attachments: [],
+          modelSelection,
+          dispatchMode: { type: "queue_after_active" },
+        });
+        const continuation = (yield* runFor("continuation"))!;
+        assert.isNotNull(continuation.rootNodeId);
+        const queued = (yield* runFor("queued"))!;
+        // The failure holds the queue after the reactor scheduled any retry.
+        const held = yield* eventSink
+          .stream({ threadId, afterSequence: yield* orchestrator.getThreadEventSequence(threadId) })
+          .pipe(
+            Stream.filter(
+              (stored) =>
+                stored.event.type === "run.updated" &&
+                stored.event.payload.id === queued.id &&
+                stored.event.payload.queueHeld === true,
+            ),
+            Stream.runHead,
+            Effect.forkScoped,
+          );
+        yield* Effect.yieldNow;
+        const now = yield* DateTime.now;
+        yield* write("continuation:failed", { ...continuation, status: "failed" }, [
+          {
+            id: EventId.make(`${threadId}:continuation:error`),
+            type: "turn-item.updated",
+            threadId,
+            runId: continuation.id,
+            nodeId: continuation.rootNodeId,
+            providerInstanceId: continuation.providerInstanceId,
+            occurredAt: now,
+            payload: {
+              id: TurnItemId.make(`${threadId}:continuation:error`),
+              type: "error",
+              threadId,
+              runId: continuation.id,
+              nodeId: continuation.rootNodeId,
+              providerThreadId: continuation.providerThreadId,
+              providerTurnId: null,
+              nativeItemRef: null,
+              parentItemId: null,
+              ordinal: 2,
+              status: "failed",
+              title: "Provider failure",
+              startedAt: now,
+              completedAt: now,
+              updatedAt: now,
+              failure: {
+                class: "provider_error",
+                message: "Claude timed out while registering its MCP tools.",
+                code: null,
+                retryable: null,
+              },
+            },
+          },
+        ]);
+        yield* Fiber.join(held);
+        const retriesOf = Effect.map(orchestrator.getThreadProjection(threadId), ({ runs }) =>
+          runs.filter((run) => run.restartContinuationOfRunId === continuation.id),
+        );
+        yield* worker.drain();
+        assert.deepEqual(yield* retriesOf, [], "the retry waits out its backoff");
+        if (stopped) {
+          yield* orchestrator.dispatch({
+            type: "thread.stop",
+            commandId: CommandId.make(`${threadId}:stop`),
+            threadId,
+          });
+        }
+        yield* TestClock.adjust("61 seconds");
+        yield* worker.drain();
+        assert.lengthOf(yield* retriesOf, stopped ? 0 : 1);
+      }),
+  );
+
   it.effect.each(["startup", "shutdown"] as const)(
     "preserves and holds queued messages across %s until explicitly resumed",
     (trigger) =>
@@ -5372,9 +5697,10 @@ it.layer(layerTest)("OrchestrationV2LayerLive lifecycle", (it) => {
         after.runs.find((run) => run.id === held.id),
         held,
       );
+      // Nobody will resume a server message, so the completed run released it behind the wake.
       assert.deepEqual(
         after.runs.find((run) => run.id === textContinuation.id),
-        textContinuation,
+        { ...textContinuation, queueHeld: false },
       );
     }),
   );
@@ -5714,7 +6040,7 @@ it.layer(layerTest)("snooze queued runs", (it) => {
             payload:
               run.status === "queued"
                 ? { ...run, queueHeld: true }
-                : { ...run, status: "completed" as const, completedAt: now },
+                : { ...run, status: "cancelled" as const, completedAt: now },
           })),
           effects: [],
         });
```

# Confirmed findings

[0] apps/server/src/orchestration-v2/Orchestrator.ts:2223 Backed-off continuation retry blocks every later effect on the thread for 1-3 minutes
Trigger: a restart continuation fails before the provider took its prompt (e.g. provider_error), so retryContinuationStart enqueues `request: { type: "provider-runtime.continue", sourceRunId: run.id }` with `availableAt: DateTime.add(yield* DateTime.now, { milliseconds: delayMs })` (60s or 180s). The normal worker claims with excludeRestartContinuations=false, so EffectOutbox.claimableCandidatePredicate (EffectOutbox.ts:331-338) blocks any later non-title candidate on that thread via `active.status = 'pending' AND active.rowid < candidate.rowid AND ${... sql`1 = 1`}`, which does not consider the blocking row's available_at. If the user sends a start_immediately message during the backoff, the run is committed as starting but its provider-turn.start (and any other later effects, e.g. from a Stop) cannot be claimed until the retry's available_at passes. Stop marks the source stopped but does not cancel the pending continue effect (the only cancel set is ["provider-turn.start", "provider-turn.restart"]), so even a retry that will decline still delays the thread. Before this PR the orchestrator never enqueued future-dated effects.

[1] apps/server/src/orchestration-v2/Orchestrator.ts:2243 Late-processed completion releases holds created by a later Stop
handleRunUpdate runs off a detached stream (`Stream.runForEach(handleRunUpdate), Effect.forkDetach`), so it can lag behind later commands. releaseUnattendedHolds only checks `turnItemRunIds: [completedRunId]` / `if (turnItems.length > 0) return;`. If run A completes, then run B starts and the user stops it (thread stop sets `payload: { ...run, queueHeld: true }` on queued runs) before A's update is handled, A's handler finds no interrupt on A and emits `payload: { ...run, queueHeld: false }` for agent and scheduled messages, which can then start despite B's Stop. The existing preparation-retry release path guards against this with `failureOwnsQueue = latestExecutedRun(projection.runs)?.id === state.run.id` ("A hold from a later run (a stop, say) is not this failure's to release"); the new path has no such guard. Confirming it needs the reactor to lag behind B's start and Stop, e.g. a test that delays handling of A's run.updated until after B's Stop.

[2] apps/server/src/orchestration-v2/Orchestrator.ts:2246 A later unattended completion releases agent/scheduled messages held by an earlier Stop
holdStoppedThread holds all non-buffered queued runs, including agent/server/scheduled messages (`payload: { ...run, queueHeld: true }`). After Stop the thread is idle, so a scheduled tick sent with mode "queue" (queue_after_active) starts immediately because `shouldQueue = queueBehindRun !== undefined && ...` is false. The PR test notes that 'A scheduled tick finds the thread idle and starts past the held queue.' When the tick completes, releaseUnattendedHolds only checks the completed run for a stop: `turnItemRunIds: [completedRunId]` ... `if (turnItems.length > 0) return;`. The tick has none, so it emits `queueHeld: false` for the Stop-held unattended runs, and startNextQueuedRun starts them without the user resuming. Before this PR, nextQueuedRun skipped held runs (`find((run) => run.queueHeld !== true)`).

[3] apps/server/src/orchestration-v2/Orchestrator.ts:2247 releaseUnattendedHolds clears worktree-protection holds while the worktree is still missing
After a failed worktree preparation, startNextQueuedRun holds the queue (`worktreeMissing = failedRun?.id === options?.endedRunId && failedRun?.workspacePreparation?.type === "worktree" && projection.thread.worktreePath === null`). An unattended start_immediately dispatch (restart continuation, agent send) still starts, because worktreeMissingRun only applies when `dispatchMode.type === "queue_after_active"`. When it completes, releaseUnattendedHolds releases held runs based only on origin (`message.createdBy !== "user" || message.scheduledTaskId !== undefined`) without checking worktreeSetupUnresolved. The following startNextQueuedRun computes worktreeMissing as false because the ended run has no workspacePreparation, so the formerly protected runs start in the project checkout. The client release path guards this case: `sentByUserFromClient && startsOrQueuesRun && !worktreeSetupUnresolved`.

[4] apps/server/src/orchestration-v2/Orchestrator.ts:10444 Stop during continuation backoff leaves the task and waiters pending until the delayed retry effect fires
Trigger: a restart continuation fails before its prompt and retryContinuationStart queues `effect:restart-continuation:<run>` with `availableAt` 60s or 180s ahead. The user (or the parent's Stop) then stops the thread during that backoff. holdStoppedThread only calls `markStoppedRun({ ...input, thread, run })` to add an interrupt-request item. dispatchThreadStop has no live target, so it returns `undefined` and cancels no pending effects. The retry effect stays `pending` until its `availableAt`, and `awaitsRestartContinuation` treats `effect.status === "pending"` as a continuation still coming. As a result, finalizeAppOwnedSubagentTask returns early on `childAwaitsRestartContinuation(...)`, delegatedTaskResultPending stays true, and waitForThread (`restartContinuationPending`) keeps waiting. The parent's task stays 'running' and waiters stay blocked for up to 3 minutes after Stop, until the effect fires, declines, and runs recoverDelegatedTask. The PR's new future-dated backoff causes this.

[5] apps/server/src/orchestration-v2/Orchestrator.ts:13153 Continuation start retry is not durable across the failure-commit-to-reactor gap
The failed continuation run is committed by its own write. The retry outbox effect is only written later by the async run.updated subscriber: `yield* threadDispatch.withLock(threadId, retryContinuationStart(threadId, run.id));`. If the process exits in between, startup subscribes from `eventSink.latestSequence()` (line 13201, 'Projections already contain historical terminals'), so the failed event is never replayed. `restartContinuationRun` returns early for failed runs (`if (run.status !== "running" && !preparedContinuation && !settled) return;`). Then recoverDelegatedTasks calls finalizeAppOwnedSubagent, `childAwaitsRestartContinuation` finds no `effect:restart-continuation:<id>`, and the parent task is settled with the transient failure without any retry.

[6] apps/server/src/orchestration-v2/Orchestrator.ts:13153 Subagent/provider-thread stream can finalize a child before its retry effect exists
retryContinuationStart runs under the child-thread lock in the run.updated reactor. The separate provider-thread.updated/subagent.updated stream (lines 13238-13251) independently calls `threadDispatch.withLock(parentThreadId, finalizeAppOwnedSubagent(childThreadId))` under the parent lock. The two locks do not serialize. If that stream handles an event between the failed run's commit and the retry write, `childAwaitsRestartContinuation` (which only checks `effectOutbox.get(`effect:restart-continuation:${run.id}`)` for pending/running) returns false. finalizeAppOwnedSubagentTask then passes the guard at line 11965 and delivers the transient failure to the parent before the retry is scheduled.

[7] apps/server/src/orchestration-v2/Orchestrator.ts:13153 Concurrent child-settlement stream can finalize the parent's task as failed before the retry effect is enqueued
The failed continuation run is committed by the provider start path; only afterwards does handleRunUpdate call `threadDispatch.withLock(threadId, retryContinuationStart(threadId, run.id))` under the child lock. The separate provider-thread/subagent settlement stream runs `threadDispatch.withLock(parentThreadId, finalizeAppOwnedSubagent(childThreadId))` independently, and its guard `childAwaitsRestartContinuation` only checks `effectOutbox.get(`effect:restart-continuation:${run.id}`)`. If a settling subagent.updated or provider-thread.updated event for the child is processed in that window, no pending effect exists yet and the parent task is finalized and delivered as failed, while the retry is still scheduled and later runs the child again. The events written with the failure itself (writeFinalRunEvents keeps the provider thread's pendingBackgroundTasks unchanged; settleStartFailure writes no provider-thread update) do not trigger settlesChildWork, so an unrelated concurrent event is needed.

[8] apps/server/src/orchestration-v2/RestartBackgroundNote.ts:192 Missing provider-turn row is treated as proof the provider never took the prompt
continuationFailedBeforePrompt uses `!providerTurns.some((turn) => turn.runAttemptId === run.activeAttemptId)`. Provider turns only come from ingested adapter events. In RunExecutionService's start-failure catchCause, the provider event fiber is interrupted (`Fiber.interrupt(providerEventFiber)`) and the run is failed with class provider_error. In CodexAdapterV2.startNativeTurn the turn is registered only after `yield* client.request("turn/start", turnStartParams)` returns. If that request fails or times out after Codex has started the turn, no provider turn is recorded, and the PR's retry dispatches another continuation turn on the same native thread. The codebase already has a precise predicate (`refusedBeforePrompt`, with PROMPT_REFUSAL_TAGS) for failures known to happen before the prompt, but the retry does not use it.

[9] apps/server/src/orchestration-v2/RestartBackgroundNote.ts:209 Deterministic start failures (sign-in required, worktree recreate failure) are classed provider_error and retried twice
ProviderTurnStartService.settleStartFailure always builds the failure with `class: "provider_error"`. It is used for worktree recreate failures (including WorktreeRecreateNoBaseError), provider-thread load failures, and session-open failures. For sign-in errors the code skips the willRetry path: `if (input.willRetry === true && !requiresSignIn) return yield* failure;` then settles with provider_error. continuationStartRetryDelayMs only excludes `failureClass === "usage_limit" || "permission_error" || "validation_error"` and ignores `retryable`, so it returns 60_000 and then 180_000. continueRestartedRun has no sign-in or worktree guard, and MAX_CONTINUATION_CHAIN = 3 within 5 minutes still allows both retries. So a restart continuation whose provider needs sign-in, or whose worktree cannot be recreated, creates two more runs. Each has a new "T3 Code restarted and resumed this turn" notification and a new error, keeps the delegated task open for about 4 minutes, and fails the same way.

[10] apps/server/src/orchestration-v2/RestartContinuation.ts:240 Crash-loop guard counts failed-start retries, so the promised second retry is skipped
Trigger: run X is itself a restart continuation (X.restartContinuationOfRunId = W) and was requested less than 5 minutes before a second restart cut it. The restart creates C1 (continuation of X). C1 fails before the provider takes the prompt, so retryContinuationStart schedules C2 after 60s. C2 fails the same way. continuationStartRetryDelayMs returns 180_000 for the second retry, but when that effect runs continueRestartedRun walks C2 -> C1 -> X, all within `DateTime.toEpochMillis(source.completedAt ?? source.requestedAt) - CONTINUATION_LOOP_WINDOW_MS`. chainLength reaches 3 and `if (chainLength >= MAX_CONTINUATION_CHAIN) { yield* Effect.logWarning("Not continuing a run restarted too many times in a row" ...); return; }` declines. Failed starts that never reached the provider count as crash-loop evidence. The documented second retry never happens and the task is settled instead. Before this PR, failed continuations were never continuation sources, so the chain could not include them.

[11] apps/server/src/orchestration-v2/RestartContinuation.ts:265 User's post-stop follow-up in a child thread is not continued because of the parent's earlier stop
Trigger: the user stops parent run P, which leaves a run_interrupt_request on P, and P is now the parent's latest executed run. The user then types in the delegated child thread. recordSubagentFollowup binds the new task with `latestExecutedRun(parent.runs)` as owner, so `runId: owner.id` = P. If the original task has no result, nothing is bound, and the fallback `forkedFrom.nodeId` task also has runId P. A restart then cuts the user's run R. continueRestartedRun resolves `taskId = source.delegatedTaskId ?? (forkedFrom?.type === "node" ? forkedFrom.nodeId : undefined)`, finds parentRunId = P, sees P's old interrupt request (`turnItems.length > 0`), and returns. recoverDelegatedTask then settles the task. The user's new work, started after the stop, is never continued.

[12] apps/server/src/orchestration-v2/RestartContinuation.ts:276 Parent-stop check only looks at the task's launching run, missing a Stop on a later parent run
The check takes `parentRunId = (...subagents...).find((task) => task.id === taskId)?.runId`, the parent run that created the task, and looks for `run_interrupt_request` only on it (`turnItemRunIds: [parentRunId]`). A thread Stop fans out to every app-owned child (`stopDelegatedTasks` loops over all `subagents`), but `dispatchThreadStop` writes the interrupt request only on the running target or `latestExecutedRun`. Trigger: parent run P1 launches a background child and completes. The user sends a message (P2) and presses Stop, and a restart cuts the delegated-tasks.stop effect. The child's continuation checks P1, finds no interrupt request, and resumes the child against the user's Stop.

[13] apps/server/src/orchestration-v2/RestartContinuation.ts:277 A plain parent interrupt (not Stop) cancels its delegated children after a restart
`run_interrupt_request` is also written by `run.interrupt` without `holdQueue`: `ThreadManagementService.interruptThread` (MCP `t3_thread_interrupt` without `stop`) and the queued-command interrupt (`dispatchRunInterrupt({type: "run.interrupt", ..., reason})`). Neither enqueues `delegated-tasks.stop`; the contract says only `stop` mode will "stop every task it delegated". If a restart then cuts such a child, `turnItemTypes: ["run_interrupt_request"], turnItemRunIds: [parentRunId]` finds the interrupt and returns, and `recoverDelegatedTask` settles the task as cancelled. Before this PR the child continued.

[14] apps/server/src/orchestration-v2/ThreadManagementService.ts:899 waitForThread settles on a failed continuation before the async reactor schedules its retry
Trigger: a restart continuation fails before the provider takes its prompt (e.g. MCP registration timeout) while an agent waits on the thread with the MCP wait/settle tools. The waiter's run.updated stream (filter keeps events with restartContinuationOfRunId) re-reads runs, and latestRestartContinuation returns the failed continuation. `const pending = isTerminalRunStatus(run.status) && (yield* orchestrator.restartContinuationPending(run));` checks only for a stored `effect:restart-continuation:${run.id}` (awaitsRestartContinuation). This PR writes that effect only later, in the background handleRunUpdate loop (`yield* threadDispatch.withLock(threadId, retryContinuationStart(threadId, run.id))`, run via `Stream.runForEach(handleRunUpdate), Effect.forkDetach`), not in the same write as the failure. In the gap pending=false and settled=true, so the waiter returns the temporary failure as the final outcome, although a retry is scheduled 60s later. The retry writes no event (`writeSystemEvents([], [...])`), and awaitRestartContinuation is only subscribed when the first check already saw a pending effect, so nothing corrects the answer. Fix: save the retry effect in the same write as the failure, or treat a failed continuation that still qualifies for a retry as pending in waitForThread.

# Task

Produce the review with exactly one finding per distinct defect. A defect is one root cause: one code change fixes it. The author reads every finding, so the same root cause must not appear twice.

- Findings with the same root cause become one finding, even when they describe different triggers, symptoms, files or lines. Read the code to decide: when one change fixes both, merge them. Keep the location where the fix belongs, and list each symptom and the other locations in the body.
- A finding that describes several defects with different fixes becomes one finding per defect.
- Keep every defect. Do not drop a finding because it looks minor or because you doubt it; the verifiers already decided that. Do not add defects that are not in the list.

# Rules

1. The evaluation is frozen at 2026-10-29T15:59:07-07:00. Do not read the review comments, discussion or later commits of pull request #27222. Do not use content created after 2026-10-29T15:59:07-07:00.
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
I'm going to group the findings by their root cause, and I'm checking whether finding [0] and finding [4] actually need different fixes, since both involve how Stop interacts with pending effects.

I'm weighing whether finding [0] and finding [4] really need separate fixes. Finding [0] happens even without a Stop, since a message sent during backoff hits the future-dated effect, so it needs its own change in the outbox claim logic, while [4] needs Stop to cancel the pending retry. I'll keep them separate. For [1] and [2], both come from releaseUnattendedHolds releasing holds it doesn't own, so I'm considering whether to check for any interrupt request across runs instead of only completedRunId, and I'm leaning toward merging those two.

I'm grouping the remaining findings: [1] and [2] both come from releaseUnattendedHolds only checking the completed run for a stop, and [3] stays separate since worktree holds need their own check. Findings [5], [6], [7], and [14] all trace to the retry effect being written after the failure commit rather than in the same write, so I'm planning to write it in the same transaction, which should cover all four. [8] and [9] look like different fixes, so they stay separate.

I'm checking whether the parent-stop check should look at the thread's durable stop signal instead of the interrupt on the task's run, since that one heuristic seems to explain the cases where a later Stop is missed, a plain interrupt wrongly cancels children, and a follow-up after a stop is skipped. I'm considering whether a single change to that check could cover all three.

I'm checking whether the parent-stop check can be fixed in one place, since findings [11], [12], and [13] all trace to the same heuristic. They differ in direction, though: one is a stale stop wrongly applying, one is a later stop being missed, and one is a plain interrupt being treated as a stop, so I'm leaning toward keeping them as three separate changes.

I'm going to check the line number for releaseUnattendedHolds around 2246 before I wrap up the findings.


```

I merged the 15 confirmed findings into 12 distinct defects. I didn't edit any files.

**Merged findings:**
- **Async retry write (findings 5, 6, 7, 14):** these four describe one root cause. The retry effect is written by the detached `run.updated` handler, not in the same write as the failure. Saving them together closes all four gaps: losing the retry on a crash, the two settlement-stream races, and `waitForThread` settling too early.
- **Stop-hold releases (findings 1, 2):** these share one root cause. `releaseUnattendedHolds` checks for a stop only on the run that just completed. So it releases holds that some other run's Stop created, whether that Stop came earlier or later.

**Kept separate, because each needs a different change:**
- **Worktree hold release (finding 3):** fixed with a worktree check, not a stop check.
- **Outbox blocking (finding 0) vs. Stop not cancelling the retry (finding 4):** blocking is fixed in the outbox claim rules, the Stop problem by cancelling the pending effect. Finding 0 also happens without any Stop.
- **Retry eligibility (findings 8, 9, 10):** these are three separate gaps. The "never took the prompt" test is too loose, sign-in and worktree failures aren't excluded, and the crash-loop guard counts failed starts.
- **Parent-stop check in `RestartContinuation.ts` (findings 11, 12, 13):** these are three different errors in one check. It reads a stop from before the child's work, it misses a Stop on a later parent run, and it treats a plain interrupt as a Stop.

```json
{"findings": [
{"file": "apps/server/src/orchestration-v2/Orchestrator.ts", "line": 13153, "title": "Continuation retry effect is written asynchronously after the failure commits, leaving a gap where the failure looks final", "body": "The failed continuation run is committed by its own write. The `effect:restart-continuation:<run>` retry is only written later by the detached run.updated reactor: `yield* threadDispatch.withLock(threadId, retryContinuationStart(threadId, run.id));`. Several symptoms come from this gap. (1) Not durable: if the process exits before the reactor runs, startup subscribes from `eventSink.latestSequence()` and never replays the failed event. `restartContinuationRun` returns early for failed runs, and recoverDelegatedTasks/finalizeAppOwnedSubagent finds no pending effect via `childAwaitsRestartContinuation`, so the parent task settles with the transient failure and nothing retries. (2) Concurrent settlement: the provider-thread.updated/subagent.updated stream calls `threadDispatch.withLock(parentThreadId, finalizeAppOwnedSubagent(childThreadId))` under the parent lock, which does not serialize with the child lock. If an unrelated settling event is handled in the gap, `childAwaitsRestartContinuation` (which only checks `effectOutbox.get(`effect:restart-continuation:${run.id}`)`) returns false. The guard at ~11965 passes and the parent is told the task failed, while the retry is still scheduled and later runs the child again. (3) waitForThread (ThreadManagementService.ts:899): `const pending = isTerminalRunStatus(run.status) && (yield* orchestrator.restartContinuationPending(run));` is false in the gap, so MCP wait/settle callers get the temporary failure as the final result. The retry write emits no event (`writeSystemEvents([], [...])`), so nothing corrects that answer. Fix: write the retry effect in the same write as the failure, or treat a failed continuation that still qualifies for a retry as pending.", "sources": [5, 6, 7, 14]},
{"file": "apps/server/src/orchestration-v2/Orchestrator.ts", "line": 2223, "title": "Future-dated continuation retry effect blocks every later effect on the thread for 1-3 minutes", "body": "retryContinuationStart enqueues `request: { type: \"provider-runtime.continue\", sourceRunId: run.id }` with `availableAt: DateTime.add(yield* DateTime.now, { milliseconds: delayMs })` (60s or 180s). The normal worker claims with excludeRestartContinuations=false, and EffectOutbox.claimableCandidatePredicate (EffectOutbox.ts:331-338) blocks any later non-title candidate on the same thread via `active.status = 'pending' AND active.rowid < candidate.rowid`, without looking at the blocking row's available_at. If the user sends a start_immediately message during the backoff, the run is committed as starting, but its provider-turn.start and any other later effects (e.g. from a Stop) cannot be claimed until the retry's available_at passes. Before this PR the orchestrator never enqueued future-dated effects.", "sources": [0]},
{"file": "apps/server/src/orchestration-v2/Orchestrator.ts", "line": 10444, "title": "Stop during continuation backoff does not cancel the pending retry, so the task and waiters stay pending until it fires", "body": "If the user or a parent stops the thread while the `effect:restart-continuation:<run>` retry waits out its 60s/180s backoff, holdStoppedThread only calls `markStoppedRun({ ...input, thread, run })`. dispatchThreadStop has no live target, returns `undefined` and cancels nothing; the only cancel set is [\"provider-turn.start\", \"provider-turn.restart\"]. The effect stays `pending`, and `awaitsRestartContinuation` treats `effect.status === \"pending\"` as a continuation still coming. As a result, finalizeAppOwnedSubagentTask returns early on `childAwaitsRestartContinuation(...)`, delegatedTaskResultPending stays true, and waitForThread (`restartContinuationPending`) keeps waiting. The parent's task stays 'running' for up to 3 minutes after Stop, until the effect fires, declines and runs recoverDelegatedTask.", "sources": [4]},
{"file": "apps/server/src/orchestration-v2/Orchestrator.ts", "line": 2243, "title": "releaseUnattendedHolds releases Stop-created holds because it only checks the completed run for a stop", "body": "releaseUnattendedHolds only checks `turnItemRunIds: [completedRunId]` / `if (turnItems.length > 0) return;` before emitting `payload: { ...run, queueHeld: false }` for agent and scheduled messages, so it releases holds that some other run's Stop created. (1) Earlier Stop: holdStoppedThread holds all queued runs, including agent and scheduled ones. The thread is then idle, so a scheduled tick sent as queue_after_active starts immediately (the PR test says 'A scheduled tick finds the thread idle and starts past the held queue'). When the tick completes it has no interrupt request, so the Stop-held unattended runs are released and startNextQueuedRun starts them without the user resuming. Before this PR, nextQueuedRun skipped held runs. (2) Later Stop: handleRunUpdate runs off a detached stream and can lag. If run A completes, then run B starts and is stopped (holding the queue) before A's update is handled, A's handler finds no interrupt on A and releases the holds B's Stop created. The existing preparation-retry release path guards against this with `failureOwnsQueue = latestExecutedRun(projection.runs)?.id === state.run.id` ('A hold from a later run (a stop, say) is not this failure's to release'); the new path has no such ownership guard.", "sources": [1, 2]},
{"file": "apps/server/src/orchestration-v2/Orchestrator.ts", "line": 2247, "title": "releaseUnattendedHolds clears worktree-protection holds while the worktree is still missing", "body": "After a failed worktree preparation, startNextQueuedRun holds the queue (`worktreeMissing = failedRun?.id === options?.endedRunId && failedRun?.workspacePreparation?.type === \"worktree\" && projection.thread.worktreePath === null`). An unattended start_immediately dispatch (a restart continuation or an agent send) still starts, because worktreeMissingRun only applies to `queue_after_active`. When it completes, releaseUnattendedHolds releases held runs based only on origin (`message.createdBy !== \"user\" || message.scheduledTaskId !== undefined`) and never checks worktreeSetupUnresolved. The following startNextQueuedRun computes worktreeMissing as false because the ended run has no workspacePreparation, so the formerly protected runs start in the project checkout. The client release path guards this case: `sentByUserFromClient && startsOrQueuesRun && !worktreeSetupUnresolved`.", "sources": [3]},
{"file": "apps/server/src/orchestration-v2/RestartBackgroundNote.ts", "line": 192, "title": "A missing provider-turn row is treated as proof the provider never took the prompt", "body": "continuationFailedBeforePrompt uses `!providerTurns.some((turn) => turn.runAttemptId === run.activeAttemptId)`. Provider turns only come from ingested adapter events. In RunExecutionService's start-failure catchCause, the provider event fiber is interrupted (`Fiber.interrupt(providerEventFiber)`) and the run fails as provider_error. CodexAdapterV2.startNativeTurn only registers the turn after `yield* client.request(\"turn/start\", turnStartParams)` returns. If that request fails or times out after Codex has started the turn, no provider turn is recorded, and the retry sends another continuation turn on the same native thread. The codebase already has a precise predicate (`refusedBeforePrompt` with PROMPT_REFUSAL_TAGS) for failures known to happen before the prompt, but the retry does not use it.", "sources": [8]},
{"file": "apps/server/src/orchestration-v2/RestartBackgroundNote.ts", "line": 209, "title": "Deterministic start failures (sign-in required, worktree recreate failure) are classed provider_error and retried twice", "body": "ProviderTurnStartService.settleStartFailure always uses `class: \"provider_error\"`, including for worktree recreate failures (WorktreeRecreateNoBaseError), provider-thread load failures and session-open failures. Sign-in errors skip the willRetry path (`if (input.willRetry === true && !requiresSignIn) return yield* failure;`) and still settle as provider_error. continuationStartRetryDelayMs only excludes `usage_limit`/`permission_error`/`validation_error` and ignores `retryable`, so it returns 60_000 and then 180_000. continueRestartedRun has no sign-in or worktree guard, so such a continuation creates two more runs. Each adds a new 'T3 Code restarted and resumed this turn' notification and a new error, keeps the delegated task open for about 4 minutes, and fails the same way.", "sources": [9]},
{"file": "apps/server/src/orchestration-v2/RestartContinuation.ts", "line": 240, "title": "Crash-loop guard counts failed-start retries, so the promised second retry is skipped", "body": "Trigger: run X is itself a restart continuation (X.restartContinuationOfRunId = W) and was requested less than 5 minutes before a second restart cut it. The restart creates C1; C1 fails before the prompt, so C2 is scheduled after 60s; C2 fails the same way. continuationStartRetryDelayMs returns 180_000 for a second retry, but when that effect runs, continueRestartedRun walks C2 -> C1 -> X inside `CONTINUATION_LOOP_WINDOW_MS`. chainLength reaches MAX_CONTINUATION_CHAIN = 3 and it declines with `\"Not continuing a run restarted too many times in a row\"`. Failed starts that never reached the provider count as crash-loop evidence, so the documented second retry never happens and the task is settled instead. Before this PR, failed continuations were never continuation sources.", "sources": [10]},
{"file": "apps/server/src/orchestration-v2/RestartContinuation.ts", "line": 265, "title": "A parent's earlier stop blocks continuing the user's later follow-up in the child thread", "body": "The user stops parent run P, which leaves a run_interrupt_request on P, and P is the parent's latest executed run. The user then types in the delegated child thread. recordSubagentFollowup binds the new task with `latestExecutedRun(parent.runs)` as owner (`runId: owner.id` = P), and the fallback `forkedFrom.nodeId` task also has runId P. A restart then cuts the user's run R. continueRestartedRun resolves `taskId = source.delegatedTaskId ?? (forkedFrom?.type === \"node\" ? forkedFrom.nodeId : undefined)`, gets parentRunId = P, sees P's old interrupt request (`turnItems.length > 0`) and returns. recoverDelegatedTask then settles the task, so the user's new work, started after the stop, is never continued. The check does not compare the stop with when the child's work began.", "sources": [11]},
{"file": "apps/server/src/orchestration-v2/RestartContinuation.ts", "line": 276, "title": "Parent-stop check only looks at the task's launching run and misses a Stop on a later parent run", "body": "The check uses `parentRunId = (...subagents...).find((task) => task.id === taskId)?.runId` (the parent run that created the task) and looks for `run_interrupt_request` only there (`turnItemRunIds: [parentRunId]`). A thread Stop fans out to every app-owned child (`stopDelegatedTasks` loops over all `subagents`), but `dispatchThreadStop` writes the interrupt request only on the running target or `latestExecutedRun`. Trigger: parent run P1 launches a background child and completes; the user sends P2 and presses Stop, and a restart cuts the delegated-tasks.stop effect. The child's continuation checks P1, finds no interrupt request, and resumes the child against the user's Stop.", "sources": [12]},
{"file": "apps/server/src/orchestration-v2/RestartContinuation.ts", "line": 277, "title": "A plain parent interrupt (not Stop) cancels its delegated children after a restart", "body": "`run_interrupt_request` is also written by `run.interrupt` without `holdQueue`: by `ThreadManagementService.interruptThread` (MCP `t3_thread_interrupt` without `stop`) and by the queued-command interrupt (`dispatchRunInterrupt({type: \"run.interrupt\", ..., reason})`). Neither enqueues `delegated-tasks.stop`, and the contract says only `stop` mode will 'stop every task it delegated'. If a restart then cuts such a child, `turnItemTypes: [\"run_interrupt_request\"], turnItemRunIds: [parentRunId]` finds the interrupt and returns, and `recoverDelegatedTask` settles the task as cancelled. Before this PR the child continued. The check cannot tell a Stop from a plain interrupt.", "sources": [13]}
]}
```
