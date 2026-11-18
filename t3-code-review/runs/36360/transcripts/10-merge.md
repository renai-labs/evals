# Session 10: merge

Model: anthropic/claude-opus-5-5 (high). Time: 0.1 min. Tokens: 8 input, 5857 cached, 523 output.

## Prompt

````markdown
You prepare the final review of pull request #36360 in pingdotgg/t3code ("fix(server): a worktree handoff on Claude or Pi completes its run and starts the continuation"). Several verifiers each checked a few candidates and confirmed the findings below. Because they worked separately, one defect can appear more than once, and one finding can describe more than one defect.

# Repository

The working directory is pingdotgg/t3code at commit 4eff08e67bf3b04f98c820f5723ff0c717431621, the head of this pull request. The branch `main` is at 9efd960925f0899c0a6d045d128557c5d82818e8. The changes under review are `git diff main...HEAD`, shown under "Diff" below. You can read any file and use `rg`. Do not edit files.

# Diff

```diff
diff --git a/apps/server/src/mcp/WorktreeMcpService.test.ts b/apps/server/src/mcp/WorktreeMcpService.test.ts
index 90cf3c7f8..3dc7cc2bc 100644
--- a/apps/server/src/mcp/WorktreeMcpService.test.ts
+++ b/apps/server/src/mcp/WorktreeMcpService.test.ts
@@ -106,7 +106,6 @@ interface HarnessOptions {
   readonly threadAttachedOnRecheck?: boolean;
   readonly threadArchivedOnRecheck?: boolean;
   readonly threadReadFailsOnRecheck?: boolean;
-  readonly continuation?: "queued" | "fails" | "dies";
   readonly projectMissing?: boolean;
   readonly projectReadFails?: boolean;
   readonly existingBranchWorktreePath?: string | null;
@@ -179,22 +178,6 @@ const makeHarness = (options: HarnessOptions = {}) => {
       ? Effect.succeed(makeProjection(thread))
       : Effect.fail(new OrchestratorProjectionError({ threadId: id }));
   });
-  const sendToThread = vi.fn((_: unknown) => {
-    switch (options.continuation ?? "queued") {
-      case "fails":
-        return Effect.fail(
-          new ThreadManagementService.ThreadManagementThreadArchivedError({
-            threadId,
-          }),
-        );
-      case "dies":
-        return Effect.die(new Error("send defect"));
-      default:
-        return Effect.succeed({
-          delivery: "queued",
-        } as ThreadManagementService.ThreadManagementSendResult);
-    }
-  });
   const getById = vi.fn((id: ProjectId) =>
     options.projectReadFails
       ? (Effect.fail("simulated project read failure") as never)
@@ -298,7 +281,6 @@ const makeHarness = (options: HarnessOptions = {}) => {
         Layer.mock(ThreadManagementService.ThreadManagementService)({
           dispatch,
           getThreadRecords,
-          sendToThread,
         } satisfies Partial<ThreadManagementService.ThreadManagementService["Service"]>),
         Layer.mock(ProjectService.ProjectService)({
           getById,
@@ -355,7 +337,6 @@ const makeHarness = (options: HarnessOptions = {}) => {
     scope,
     listRefs,
     dispatch,
-    sendToThread,
     fetchWorktreeBaseCommit,
     createWorktree,
     removeWorktree,
@@ -398,30 +379,23 @@ const runStatus = (harness: ReturnType<typeof makeHarness>) =>
 const decodeHandoffInput = Schema.decodeUnknownEffect(WorktreeMcpHandoffInput);
 
 describe("t3_worktree_handoff", () => {
-  it.effect("reports a continuation failure without failing the handoff", () => {
-    const harness = makeHarness({ continuation: "fails" });
+  // regression: #22971 a separate send let the detach settle the run before its follow-up existed
+  it.effect("commits the continuation with the thread binding", () => {
+    const harness = makeHarness();
     return Effect.gen(function* () {
       const result = yield* runHandoff(harness, {
-        branch: "feature/continue-fails",
+        branch: "feature/continue",
         continuationPrompt: "Keep going.",
       });
-      expect(result.continuation).toMatchObject({ status: "failed" });
-      expect(result.worktreePath).toBe("/worktrees/project/feature/continue-fails");
-      expect(harness.dispatch).toHaveBeenCalled();
-    });
-  });
-
-  it.effect("does not queue a continuation when the thread update fails", () => {
-    const harness = makeHarness({ dispatchFails: true });
-    return Effect.gen(function* () {
-      const exit = yield* Effect.exit(
-        runHandoff(harness, {
-          branch: "feature/dispatch-fails-continue",
-          continuationPrompt: "Keep going.",
+      expect(result.continuation).toEqual({ status: "scheduled", delivery: "queued" });
+      expect(harness.dispatch).toHaveBeenCalledTimes(1);
+      expect(harness.dispatch).toHaveBeenCalledWith(
+        expect.objectContaining({
+          type: "thread.metadata.update",
+          worktreePath: "/worktrees/project/feature/continue",
+          continuation: expect.objectContaining({ text: "Keep going." }),
         }),
       );
-      expectTypedFailure(exit, { _tag: "WorktreeMcpFailure", code: "operation_failed" });
-      expect(harness.sendToThread).not.toHaveBeenCalled();
     });
   });
 
@@ -618,7 +592,7 @@ describe("t3_worktree_handoff", () => {
     });
   });
 
-  it.effect("queues the continuation even when interrupted during the binding dispatch", () =>
+  it.effect("runs the setup script even when interrupted during the binding dispatch", () =>
     Effect.gen(function* () {
       const gate = yield* Deferred.make<void>();
       const harness = makeHarness({ dispatchGate: Deferred.await(gate) });
@@ -637,7 +611,6 @@ describe("t3_worktree_handoff", () => {
       yield* Fiber.join(interruption);
 
       expect(harness.dispatch).toHaveBeenCalledTimes(1);
-      expect(harness.sendToThread).toHaveBeenCalledTimes(1);
       expect(harness.runForThread).toHaveBeenCalledTimes(1);
     }),
   );
diff --git a/apps/server/src/mcp/WorktreeMcpService.ts b/apps/server/src/mcp/WorktreeMcpService.ts
index 0ee45bb7f..5d73b864d 100644
--- a/apps/server/src/mcp/WorktreeMcpService.ts
+++ b/apps/server/src/mcp/WorktreeMcpService.ts
@@ -147,7 +147,6 @@ const make = Effect.gen(function* () {
           );
         return {
           commandId: CommandId.make(part("command", "worktree-handoff")),
-          continuationCommandId: CommandId.make(part("command", "worktree-continuation")),
           continuationMessageId: MessageId.make(part("message", "worktree-continuation")),
         };
       }),
@@ -293,7 +292,7 @@ const make = Effect.gen(function* () {
               `Thread '${scope.thread.threadId}' was archived while the worktree was being created; the handoff was rolled back.`,
             );
           }
-          yield* threadManagement
+          return yield* threadManagement
             .dispatch({
               type: "thread.metadata.update",
               commandId: ids.commandId,
@@ -301,6 +300,15 @@ const make = Effect.gen(function* () {
               branch: worktree.worktree.refName,
               worktreePath,
               expectedWorktreePath: null,
+              // Binding detaches the session and ends the caller; a later send could lose the race.
+              ...(input.continuationPrompt === undefined
+                ? {}
+                : {
+                    continuation: {
+                      messageId: ids.continuationMessageId,
+                      text: input.continuationPrompt,
+                    },
+                  }),
             })
             .pipe(
               Effect.catchCause((cause) =>
@@ -321,33 +329,18 @@ const make = Effect.gen(function* () {
           ),
         );
 
-        // Queue continuation immediately after binding; detachment terminates the caller, so relaunch needs a durable message.
-        const queueContinuation: Effect.Effect<WorktreeMcpContinuationStatus, WorktreeMcpFailure> =
-          Effect.suspend(() =>
-            input.continuationPrompt === undefined
-              ? Effect.succeed<WorktreeMcpContinuationStatus>({ status: "skipped" })
-              : threadManagement
-                  .sendToThread({
-                    projectId: projection.thread.projectId,
-                    commandId: ids.continuationCommandId,
-                    threadId: scope.thread.threadId,
-                    messageId: ids.continuationMessageId,
-                    text: input.continuationPrompt,
-                    attachments: [],
-                    mode: "queue",
-                    createdBy: "agent",
-                    creationSource: "mcp",
-                  })
-                  .pipe(
-                    Effect.map((sendResult): WorktreeMcpContinuationStatus => ({
-                      status: "scheduled",
-                      delivery: sendResult.delivery,
-                    })),
-                    reportFailed("worktree handoff continuation failed to queue"),
-                  ),
-          );
-
-        const continuation = yield* recheckAndBind.pipe(Effect.andThen(queueContinuation));
+        const bound = yield* recheckAndBind;
+        const continuation: WorktreeMcpContinuationStatus =
+          input.continuationPrompt === undefined
+            ? { status: "skipped" }
+            : {
+                status: "scheduled",
+                delivery: bound.storedEvents.some(
+                  ({ event }) => event.type === "run.created" && event.payload.status !== "queued",
+                )
+                  ? "started"
+                  : "queued",
+              };
 
         yield* vcsStatusBroadcaster
           .refreshStatus(worktreePath)
diff --git a/apps/server/src/orchestration-v2/Orchestrator.ts b/apps/server/src/orchestration-v2/Orchestrator.ts
index 00f9dfae8..443da8195 100644
--- a/apps/server/src/orchestration-v2/Orchestrator.ts
+++ b/apps/server/src/orchestration-v2/Orchestrator.ts
@@ -758,6 +758,26 @@ function cancelledAppOwnedTask(
   };
 }
 
+// A workspace change detaches the session, which can settle the calling run at once. Queuing its
+// follow-up in a later command would let a delegated task report its result before that exists.
+function metadataUpdateContinuation(
+  command: Extract<OrchestrationV2Command, { readonly type: "thread.metadata.update" }>,
+): Extract<OrchestrationV2Command, { readonly type: "message.dispatch" }> | undefined {
+  return command.continuation === undefined
+    ? undefined
+    : {
+        type: "message.dispatch",
+        commandId: command.commandId,
+        threadId: command.threadId,
+        messageId: command.continuation.messageId,
+        text: command.continuation.text,
+        attachments: [],
+        dispatchMode: { type: "queue_after_active" },
+        createdBy: "agent",
+        creationSource: "mcp",
+      };
+}
+
 // Provider wakes can start follow-up work; monitor updates only report progress.
 // Dispatch takes the parent's lock for follow-ups because intake writes the parent.
 function mayStartSubagentFollowup(
@@ -14710,7 +14730,6 @@ const makeOrchestrator = Effect.fn("orchestrationV2.Orchestrator.layer")(functio
       case "thread.active.reorder":
       case "thread.tag.set":
       case "thread.mark-unread":
-      case "thread.metadata.update":
       case "thread.pull-request.link":
       case "thread.pull-request.unlink":
       case "thread.pull-request-link.sync":
@@ -14723,6 +14742,15 @@ const makeOrchestrator = Effect.fn("orchestrationV2.Orchestrator.layer")(functio
       case "provider.switch":
         yield* dispatchThreadMutation(command, events, effects);
         break;
+      case "thread.metadata.update": {
+        yield* dispatchThreadMutation(command, events, effects);
+        const continuation = metadataUpdateContinuation(command);
+        if (continuation !== undefined) {
+          cancelUnsettledEffects = yield* dispatchMessage(continuation, events, effects);
+          yield* recordSubagentFollowup(continuation, events).pipe(mapDispatchError(command));
+        }
+        break;
+      }
       case "thread.pull-request-watch.checks-reopen":
         yield* dispatchThreadMutation(command, events, effects);
         break;
@@ -15339,11 +15367,13 @@ const makeOrchestrator = Effect.fn("orchestrationV2.Orchestrator.layer")(functio
       );
     // Taken before the lineage read, so a message whose read yields keeps its
     // place ahead of later messages to the same thread.
-    if (command.type === "message.dispatch")
+    const message =
+      command.type === "thread.metadata.update" ? metadataUpdateContinuation(command) : command;
+    if (message?.type === "message.dispatch")
       return yield* messageIntake.withLock(
-        command.threadId,
-        mayStartSubagentFollowup(command)
-          ? withSubagentParentLock(command.threadId, dispatch)
+        message.threadId,
+        mayStartSubagentFollowup(message)
+          ? withSubagentParentLock(message.threadId, dispatch)
           : dispatch,
       );
     // Answering a message-mode question can also start a follow-up.
diff --git a/apps/server/src/orchestration-v2/ProviderSessionManager.test.ts b/apps/server/src/orchestration-v2/ProviderSessionManager.test.ts
index 3dff75955..5740faf8f 100644
--- a/apps/server/src/orchestration-v2/ProviderSessionManager.test.ts
+++ b/apps/server/src/orchestration-v2/ProviderSessionManager.test.ts
@@ -3410,10 +3410,19 @@ it.effect.each(["detach", "stream failure", "provider stop", "early close"] as c
           );
         yield* interrupts(1);
         yield* Deferred.succeed(resume, undefined);
+        const consumed = yield* Fiber.join(consumer);
         assert.equal(
-          Exit.isFailure(yield* Fiber.join(consumer)),
+          Exit.isFailure(consumed),
           release !== "provider stop" && release !== "early close",
         );
+        // regression: #22971 only a detach names its thread, so a handoff run can settle on it.
+        assert.equal(
+          Exit.isFailure(consumed)
+            ? (Cause.squash(consumed.cause) as ProviderAdapter.ProviderAdapterEventStreamError)
+                .detachedThreadId
+            : undefined,
+          release === "detach" ? threadId : undefined,
+        );
         yield* interrupts(2);
 
         assert.isTrue(Option.isNone(yield* manager.get(providerSessionId)));
diff --git a/apps/server/src/orchestration-v2/ProviderSessionManager.ts b/apps/server/src/orchestration-v2/ProviderSessionManager.ts
index c2f7eb767..eb56df9d0 100644
--- a/apps/server/src/orchestration-v2/ProviderSessionManager.ts
+++ b/apps/server/src/orchestration-v2/ProviderSessionManager.ts
@@ -655,10 +655,12 @@ export const layerWithOptions = (
         detail: string,
         afterDrain: Effect.Effect<void>,
         cause?: Cause.Cause<ProviderAdapter.ProviderAdapterV2Error>,
+        detachedThreadId?: ThreadId,
       ) {
         const error = new ProviderAdapter.ProviderAdapterEventStreamError({
           driver: entry.runtime.driver,
           providerSessionId: entry.runtime.providerSessionId,
+          ...(detachedThreadId === undefined ? {} : { detachedThreadId }),
           cause: detail,
         });
         const subscribers = yield* Ref.getAndSet(entry.eventSubscribers, new Map());
@@ -1280,6 +1282,7 @@ export const layerWithOptions = (
                       input.detail ?? `Provider session released: ${input.reason}.`,
                       afterDrain,
                       input.eventStreamCause,
+                      input.detachedThreadId,
                     );
                   }
                   const closeExit = yield* closeScopeWithin(entry.scope, {
diff --git a/apps/server/src/orchestration-v2/RunExecutionService.ts b/apps/server/src/orchestration-v2/RunExecutionService.ts
index 612a130e0..8e7947d31 100644
--- a/apps/server/src/orchestration-v2/RunExecutionService.ts
+++ b/apps/server/src/orchestration-v2/RunExecutionService.ts
@@ -546,6 +546,8 @@ export class RunExecutionStartError extends Schema.TaggedError<RunExecutionStart
   }
 }
 
+const isProviderEventStreamError = Schema.is(ProviderAdapter.ProviderAdapterEventStreamError);
+
 export class RunExecutionIngestError extends Schema.TaggedError<RunExecutionIngestError>()(
   "RunExecutionIngestError",
   {
@@ -557,6 +559,7 @@ export class RunExecutionIngestError extends Schema.TaggedError<RunExecutionInge
     return `Failed while ingesting orchestration V2 run execution ${this.runId}.`;
   }
 }
+const isRunExecutionIngestError = Schema.is(RunExecutionIngestError);
 
 export const RunExecutionServiceV2Error = Schema.Union([
   RunExecutionStartError,
@@ -935,6 +938,12 @@ export const layer: Layer.Layer<
             ),
           ),
         );
+        const failedProviderTurnId =
+          input.attempt.providerTurnId ??
+          idAllocator.derive.providerTurn({
+            driver: input.providerThread.driver,
+            nativeTurnId: `failed:${input.attempt.id}`,
+          });
         const makeFailedTerminalEvent = (
           failure: OrchestrationV2ProviderFailure,
           failureItemOrdinal: number,
@@ -942,12 +951,7 @@ export const layer: Layer.Layer<
           type: "turn.terminal",
           driver: input.providerThread.driver,
           providerThreadId: input.providerThread.id,
-          providerTurnId:
-            input.attempt.providerTurnId ??
-            idAllocator.derive.providerTurn({
-              driver: input.providerThread.driver,
-              nativeTurnId: `failed:${input.attempt.id}`,
-            }),
+          providerTurnId: failedProviderTurnId,
           runOrdinal: input.run.ordinal,
           failureItemOrdinal,
           status: "failed",
@@ -1112,8 +1116,14 @@ export const layer: Layer.Layer<
         // Set when ingestion ends or finalization settles the run's open items, which a later
         // streaming snapshot must not reopen.
         let idleFlushClosed = false;
+        const workspaceHandedOff = Effect.suspend(() =>
+          input.shouldFinalizeRun === undefined || input.hasWorkspaceMoved === undefined
+            ? Effect.succeed(false)
+            : input.hasWorkspaceMoved(),
+        );
         const finalizeRootRun = Effect.fn("RunExecutionService.finalizeRootRun")(function* (
           terminal: ProviderTerminalEvent,
+          abandonedProviderTurn?: OrchestrationV2ProviderTurn,
         ) {
           if (yield* Ref.get(rootRunFinalized)) {
             return;
@@ -1149,6 +1159,7 @@ export const layer: Layer.Layer<
                 : { loadRunInterruptReason: input.loadRunInterruptReason }),
               openRunOwnedSubagents: openSubagents,
               openRunOwnedSubagentsTerminal: terminal,
+              ...(abandonedProviderTurn === undefined ? {} : { abandonedProviderTurn }),
               terminal: settledTerminal,
               failureItemPersisted: settledTerminal.status === "failed",
               refreshAfterTurn,
@@ -1161,11 +1172,7 @@ export const layer: Layer.Layer<
           // for it: the run completes, while its native subagents still settle
           // as interrupted. The completed write refuses in the same transaction
           // as a stored Stop request, so a racing Stop stays authoritative.
-          const handedOff =
-            terminal.status === "interrupted" &&
-            input.shouldFinalizeRun !== undefined &&
-            input.hasWorkspaceMoved !== undefined &&
-            (yield* input.hasWorkspaceMoved());
+          const handedOff = terminal.status === "interrupted" && (yield* workspaceHandedOff);
           if (!handedOff || !(yield* writeTerminal({ ...terminal, status: "completed" }))) {
             yield* writeTerminal(terminal);
           }
@@ -1722,14 +1729,51 @@ export const layer: Layer.Layer<
               (cause) =>
                 Effect.gen(function* () {
                   const completedAt = yield* DateTime.now;
+                  const routing = yield* Ref.get(eventRouting);
+                  const rootProviderTurn = yield* Ref.get(latestRootProviderTurn);
+                  const squashed = Cause.squash(cause);
+                  // An exclusive session closes when its thread detaches, and no terminal
+                  // follows. The process is gone, so a handoff settles here with no interrupt.
+                  if (
+                    isRunExecutionIngestError(squashed) &&
+                    isProviderEventStreamError(squashed.cause) &&
+                    squashed.cause.detachedThreadId === input.run.threadId &&
+                    (yield* workspaceHandedOff)
+                  ) {
+                    const handedOff = yield* finalizeRootRun(
+                      {
+                        type: "turn.terminal",
+                        driver: input.providerThread.driver,
+                        providerThreadId: input.providerThread.id,
+                        providerTurnId: routing.rootProviderTurnId ?? failedProviderTurnId,
+                        runOrdinal: input.run.ordinal,
+                        status: "interrupted",
+                        failure: null,
+                        threadDisposition: "reusable",
+                      },
+                      rootProviderTurn === null ||
+                        isTerminalProviderTurnStatus(rootProviderTurn.status)
+                        ? undefined
+                        : { ...rootProviderTurn, status: "interrupted", completedAt },
+                    ).pipe(
+                      Effect.as(true),
+                      Effect.catchCauseIf(
+                        (settleCause) => !Cause.hasInterruptsOnly(settleCause),
+                        (settleCause) =>
+                          Effect.logWarning(
+                            "orchestration V2 failed to settle a run after its workspace handoff",
+                            { runId: input.run.id, cause: settleCause },
+                          ).pipe(Effect.as(false)),
+                      ),
+                    );
+                    if (handedOff) return;
+                  }
                   yield* Effect.logWarning("orchestration V2 provider event ingestion failed", {
                     runId: input.run.id,
                     cause,
                   });
                   if (yield* Ref.get(rootRunFinalized)) return;
                   const providerThread = yield* Ref.get(latestProviderThread);
-                  const routing = yield* Ref.get(eventRouting);
-                  const rootProviderTurn = yield* Ref.get(latestRootProviderTurn);
                   // Stop background work too; the failed consumer cannot persist terminal events.
                   const abandonedProviderTurn =
                     routing.rootProviderTurnId !== null && !routing.rootTurnEnded
@@ -1767,7 +1811,6 @@ export const layer: Layer.Layer<
                       : null;
                   const latestItemOrdinal = yield* Ref.get(latestTurnItemOrdinal);
                   const openSubagents = yield* Ref.get(openRunOwnedSubagents);
-                  const squashed = Cause.squash(cause);
                   let nextRetryWarningAt = completedAt;
                   yield* writeFinalRunEvents({
                     run: input.run,
diff --git a/apps/server/src/orchestration-v2/SelectionRestart.integration.test.ts b/apps/server/src/orchestration-v2/SelectionRestart.integration.test.ts
index 2dcbbd2ba..7b12f72f4 100644
--- a/apps/server/src/orchestration-v2/SelectionRestart.integration.test.ts
+++ b/apps/server/src/orchestration-v2/SelectionRestart.integration.test.ts
@@ -443,114 +443,153 @@ it.live("retries a failed selection restart session open before completing", ()
   }),
 );
 
-it.live("a workspace handoff during a run does not leave the run interrupted", () =>
-  Effect.gen(function* () {
-    const cwd = yield* checkpointWorkspace("workspace-handoff-lifecycle");
-    const handoffCwd = yield* checkpointWorkspace("workspace-handoff-lifecycle-target");
-    const threadId = ThreadId.make("thread:workspace-handoff-lifecycle");
-    const state = yield* Ref.make<RestartAdapterState>({
-      activeTurn: null,
-      opened: [],
-      started: [],
-      closedSessionCount: 0,
-      failedReplacementOpen: false,
-    });
-    const layerRegistry = ProviderAdapterRegistry.layerSingle(makeRestartAdapter(state));
+// regression: #22971 an exclusive session closes on detach; that failed the run and held the queue
+it.live.each(["pooled", "exclusive"] as const)(
+  "a workspace handoff on a %s session completes its run and starts the queued continuation",
+  (mode) =>
+    Effect.gen(function* () {
+      const cwd = yield* checkpointWorkspace(`workspace-handoff-${mode}`);
+      const handoffCwd = yield* checkpointWorkspace(`workspace-handoff-${mode}-target`);
+      const threadId = ThreadId.make(`thread:workspace-handoff:${mode}`);
+      const state = yield* Ref.make<RestartAdapterState>({
+        activeTurn: null,
+        opened: [],
+        started: [],
+        closedSessionCount: 0,
+        failedReplacementOpen: false,
+      });
+      const base = makeRestartAdapter(
+        state,
+        mode === "pooled" ? pooledCapabilities : exclusiveCapabilities,
+      );
+      // A session that closes on detach is never asked to interrupt: Claude's cannot answer.
+      const adapter: ProviderAdapter.ProviderAdapterV2["Service"] =
+        mode === "pooled"
+          ? base
+          : {
+              ...base,
+              openSession: (input) =>
+                base.openSession(input).pipe(
+                  Effect.map((session) => ({
+                    ...session,
+                    interruptTurn: () => Effect.die("an exclusive handoff must not interrupt"),
+                  })),
+                ),
+            };
+      const layerRegistry = ProviderAdapterRegistry.layerSingle(adapter);
 
-    const projection = yield* Effect.gen(function* () {
-      const orchestrator = yield* Orchestrator.OrchestratorV2;
-      const worker = yield* EffectWorker.OrchestrationEffectWorkerV2;
-      const eventSink = yield* EventSink.EventSinkV2;
+      const projection = yield* Effect.gen(function* () {
+        const orchestrator = yield* Orchestrator.OrchestratorV2;
+        const worker = yield* EffectWorker.OrchestrationEffectWorkerV2;
+        const eventSink = yield* EventSink.EventSinkV2;
 
-      yield* orchestrator.dispatch({
-        type: "thread.create",
-        createdBy: "user",
-        creationSource: "web",
-        commandId: CommandId.make("command:workspace-handoff:create"),
-        threadId,
-        projectId: ProjectId.make("project:workspace-handoff"),
-        title: "Workspace handoff",
-        modelSelection: initialSelection,
-        runtimeMode: "full-access",
-        interactionMode: "default",
-        branch: null,
-        worktreePath: cwd,
-      });
-      const running = yield* eventSink
-        .stream({
+        yield* orchestrator.dispatch({
+          type: "thread.create",
+          createdBy: "user",
+          creationSource: "web",
+          commandId: CommandId.make("command:workspace-handoff:create"),
           threadId,
-          afterSequence: yield* eventSink.latestSequence({ threadId }),
-        })
-        .pipe(
-          Stream.map((stored) => stored.event),
-          Stream.filter(
-            (event) => event.type === "provider-turn.updated" && event.payload.status === "running",
-          ),
-          Stream.take(1),
-          Stream.runDrain,
-          Effect.forkScoped,
-        );
-      yield* orchestrator.dispatch({
-        type: "message.dispatch",
-        createdBy: "user",
-        creationSource: "web",
-        commandId: CommandId.make("command:workspace-handoff:first"),
-        threadId,
-        messageId: MessageId.make("message:workspace-handoff:first"),
-        text: "move to a worktree",
-        attachments: [],
-        modelSelection: initialSelection,
-        dispatchMode: { type: "start_immediately" },
-      });
-      yield* Fiber.join(running);
-      yield* worker.drain();
+          projectId: ProjectId.make("project:workspace-handoff"),
+          title: "Workspace handoff",
+          modelSelection: initialSelection,
+          runtimeMode: "full-access",
+          interactionMode: "default",
+          branch: null,
+          worktreePath: cwd,
+        });
+        const running = yield* eventSink
+          .stream({
+            threadId,
+            afterSequence: yield* eventSink.latestSequence({ threadId }),
+          })
+          .pipe(
+            Stream.map((stored) => stored.event),
+            Stream.filter(
+              (event) =>
+                event.type === "provider-turn.updated" && event.payload.status === "running",
+            ),
+            Stream.take(1),
+            Stream.runDrain,
+            Effect.forkScoped,
+          );
+        yield* orchestrator.dispatch({
+          type: "message.dispatch",
+          createdBy: "user",
+          creationSource: "web",
+          commandId: CommandId.make("command:workspace-handoff:first"),
+          threadId,
+          messageId: MessageId.make("message:workspace-handoff:first"),
+          text: "move to a worktree",
+          attachments: [],
+          modelSelection: initialSelection,
+          dispatchMode: { type: "start_immediately" },
+        });
+        yield* Fiber.join(running);
+        yield* worker.drain();
 
-      const settled = yield* eventSink
-        .stream({
+        const settled = yield* eventSink
+          .stream({
+            threadId,
+            afterSequence: yield* eventSink.latestSequence({ threadId }),
+          })
+          .pipe(
+            Stream.map((stored) => stored.event),
+            Stream.filter(
+              (event) =>
+                event.type === "run.updated" &&
+                event.payload.status !== "running" &&
+                event.payload.status !== "queued" &&
+                event.payload.status !== "starting",
+            ),
+            Stream.take(1),
+            Stream.runDrain,
+            Effect.forkScoped,
+          );
+        // What t3_worktree_handoff dispatches while the calling turn is still running.
+        const bound = yield* orchestrator.dispatch({
+          type: "thread.metadata.update",
+          commandId: CommandId.make("command:workspace-handoff:rebind"),
           threadId,
-          afterSequence: yield* eventSink.latestSequence({ threadId }),
-        })
-        .pipe(
-          Stream.map((stored) => stored.event),
-          Stream.filter(
-            (event) =>
-              event.type === "run.updated" &&
-              event.payload.status !== "running" &&
-              event.payload.status !== "queued" &&
-              event.payload.status !== "starting",
+          branch: "repro-handoff",
+          worktreePath: handoffCwd,
+          continuation: {
+            messageId: MessageId.make("message:workspace-handoff:continuation"),
+            text: "continue in the worktree",
+          },
+        });
+        // The detach can settle the run at once, so its follow-up must exist in the same commit.
+        assert.deepEqual(
+          bound.storedEvents.flatMap(({ event }) =>
+            event.type === "run.created" ? [event.payload.status] : [],
           ),
-          Stream.take(1),
-          Stream.runDrain,
-          Effect.forkScoped,
+          ["queued"],
         );
-      // What t3_worktree_handoff dispatches while the calling turn is still running.
-      yield* orchestrator.dispatch({
-        type: "thread.metadata.update",
-        commandId: CommandId.make("command:workspace-handoff:rebind"),
-        threadId,
-        branch: "repro-handoff",
-        worktreePath: handoffCwd,
-      });
-      yield* Fiber.join(settled);
-      yield* worker.drain();
-      return yield* orchestrator.getThreadProjection(threadId);
-    }).pipe(
-      Effect.provide(
-        ProviderReplayHarness.layerWithRegistry(
-          { name: "workspace-handoff-lifecycle" },
-          layerRegistry,
+        yield* Fiber.join(settled);
+        yield* worker.drain();
+        return yield* orchestrator.getThreadProjection(threadId);
+      }).pipe(
+        Effect.provide(
+          ProviderReplayHarness.layerWithRegistry(
+            { name: `workspace-handoff-${mode}` },
+            layerRegistry,
+          ),
         ),
-      ),
-    );
+      );
 
-    assert.equal(projection.thread.worktreePath, handoffCwd);
-    assert.equal(projection.runs[0]?.status, "completed");
-    assert.isNotNull(projection.runs[0]?.checkpointId ?? null);
-    assert.isFalse(
-      projection.turnItems.some((item) => item.type === "run_interrupt_result"),
-      "an intentional workspace handoff must not project an interrupt result",
-    );
-  }),
+      assert.equal(projection.thread.worktreePath, handoffCwd);
+      assert.equal(projection.runs[0]?.status, "completed");
+      assert.isNotNull(projection.runs[0]?.checkpointId ?? null);
+      assert.isFalse(
+        projection.turnItems.some(
+          (item) => item.type === "run_interrupt_result" || item.type === "error",
+        ),
+        "an intentional workspace handoff must not project an interrupt result or a failure",
+      );
+      assert.deepEqual(
+        (yield* Ref.get(state)).started.map((turn) => turn.cwd),
+        [cwd, handoffCwd],
+      );
+    }),
 );
 
 it.live("Stop during a restart interrupts the turn the restart could not stop", () =>
diff --git a/apps/server/src/orchestration-v2/ThreadManagementService.ts b/apps/server/src/orchestration-v2/ThreadManagementService.ts
index 00e81061f..7788baca0 100644
--- a/apps/server/src/orchestration-v2/ThreadManagementService.ts
+++ b/apps/server/src/orchestration-v2/ThreadManagementService.ts
@@ -749,6 +749,18 @@ const make = Effect.gen(function* () {
 
   const assertDispatchTargetEnabled = (command: OrchestrationV2ServerCommand) => {
     switch (command.type) {
+      case "thread.metadata.update":
+        return command.continuation === undefined
+          ? Effect.void
+          : orchestrator.getThreadRecords(command.threadId, []).pipe(
+              Effect.flatMap((projection) =>
+                assertProviderInstanceEnabled({
+                  projectId: projection.thread.projectId,
+                  commandId: command.commandId,
+                  instanceId: projection.thread.modelSelection.instanceId,
+                }),
+              ),
+            );
       case "message.dispatch":
         return orchestrator.getThreadRecords(command.threadId, []).pipe(
           Effect.flatMap((projection) =>
diff --git a/packages/contracts/src/orchestrationV2.ts b/packages/contracts/src/orchestrationV2.ts
index bf6b53666..69338865e 100644
--- a/packages/contracts/src/orchestrationV2.ts
+++ b/packages/contracts/src/orchestrationV2.ts
@@ -3210,6 +3210,8 @@ export const OrchestrationV2Command = Schema.Union([
     worktreePath: Schema.optional(Schema.NullOr(TrimmedNonEmptyString)),
     expectedWorktreePath: Schema.optional(Schema.NullOr(TrimmedNonEmptyString)),
     expectedBranch: Schema.optional(Schema.NullOr(TrimmedNonEmptyString)),
+    /** A message queued in the same commit, so a workspace change cannot settle the thread first. */
+    continuation: Schema.optional(Schema.Struct({ messageId: MessageId, text: Schema.String })),
     /** Reject unless no message or run has landed on this thread. */
     expectedEmpty: Schema.optional(Schema.Boolean),
     limitRecovery: Schema.optional(Schema.NullOr(OrchestrationV2LimitRecoveryUpdate)),
diff --git a/packages/provider-core/src/server/ProviderAdapter.ts b/packages/provider-core/src/server/ProviderAdapter.ts
index 5b1b6301f..77e13b2ce 100644
--- a/packages/provider-core/src/server/ProviderAdapter.ts
+++ b/packages/provider-core/src/server/ProviderAdapter.ts
@@ -439,6 +439,8 @@ export class ProviderAdapterEventStreamError extends Schema.TaggedError<Provider
   {
     driver: ProviderDriverKind,
     providerSessionId: ProviderSessionId,
+    /** Set when T3 closed the session because this thread detached from it, not the provider. */
+    detachedThreadId: Schema.optional(ThreadId),
     cause: Schema.optional(Schema.Defect()),
   },
 ) {
```

# Confirmed findings

[0] apps/server/src/orchestration-v2/Orchestrator.ts:14749 Embedded metadata-update continuations skip the native-subagent read-only guard
The client dispatch RPC accepts any OrchestrationV2Command (`dispatchCommand: { input: OrchestrationV2Command, ... }`), and this PR adds the optional `continuation` field to thread.metadata.update. If a client sends thread.metadata.update with a continuation for a provider-native subagent thread, the new branch runs `dispatchThreadMutation(command, ...)`, which only blocks native subagents for pull-request watches, and then `cancelUnsettledEffects = yield* dispatchMessage(continuation, events, effects);`. dispatchMessage has no native-subagent check; the only one is in the `message.dispatch` case (`if (isProviderNativeSubagentThread(thread)) { return yield* new OrchestratorSubagentThreadReadOnlyError(...)`). So a message and a run are created on a provider-owned conversation that plain message.dispatch refuses. Fix: apply the same isProviderNativeSubagentThread rejection before dispatching the continuation, or reject continuation on client commands.

# Task

Produce the review with exactly one finding per distinct defect. A defect is one root cause: one code change fixes it. The author reads every finding, so the same root cause must not appear twice.

- Findings with the same root cause become one finding, even when they describe different triggers, symptoms, files or lines. Read the code to decide: when one change fixes both, merge them. Keep the location where the fix belongs, and list each symptom and the other locations in the body.
- A finding that describes several defects with different fixes becomes one finding per defect.
- Keep every defect. Do not drop a finding because it looks minor or because you doubt it; the verifiers already decided that. Do not add defects that are not in the list.

# Rules

1. The evaluation is frozen at 2026-11-13T20:02:27+00:00. Do not read the review comments, discussion or later commits of pull request #36360. Do not use content created after 2026-11-13T20:02:27+00:00.
2. Your full trace is published.

# Output

End your answer with one JSON code block, and nothing after it. List in `sources` the indexes of the confirmed findings each one comes from; every index appears at least once:

```json
{"findings": [{"file": "path", "line": 123, "title": "one line", "body": "the trigger, the wrong result, and the quoted line", "sources": [0, 3]}]}
```

````

## Turn 1

Only one finding was confirmed, so I have nothing to merge or split. I'll keep it at the location where it was reported.

```json
{"findings": [{"file": "apps/server/src/orchestration-v2/Orchestrator.ts", "line": 14749, "title": "Embedded metadata-update continuations skip the native-subagent read-only guard", "body": "The client dispatch RPC accepts any OrchestrationV2Command (`dispatchCommand: { input: OrchestrationV2Command, ... }`), and this PR adds the optional `continuation` field to `thread.metadata.update`. Suppose a client sends `thread.metadata.update` with a continuation to a provider-native subagent thread. The new branch first runs `dispatchThreadMutation(command, ...)`, which only blocks native subagents for pull-request watches. It then runs `cancelUnsettledEffects = yield* dispatchMessage(continuation, events, effects);`. `dispatchMessage` does not check for native subagents. That check exists only in the `message.dispatch` case (`if (isProviderNativeSubagentThread(thread)) { return yield* new OrchestratorSubagentThreadReadOnlyError(...)`). As a result, a message and a run are created on a provider-owned conversation, which a plain `message.dispatch` would refuse. Fix: reject with the same `isProviderNativeSubagentThread` check before dispatching the continuation, or refuse `continuation` on client-originated commands.", "sources": [0]}]}
```
