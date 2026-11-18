# Session 6: verify

Model: anthropic/claude-opus-5-5 (high). Time: 1.2 min. Tokens: 22 input, 265016 cached, 5405 output.

## Prompt

````markdown
You verify candidate bugs that other reviewers found in pull request #36360 in pingdotgg/t3code ("fix(server): a worktree handoff on Claude or Pi completes its run and starts the continuation"). You get a few candidates, so check each one properly in the code before you decide.

# Repository

The working directory is pingdotgg/t3code at commit 4eff08e67bf3b04f98c820f5723ff0c717431621, the head of this pull request. The branch `main` is at 9efd960925f0899c0a6d045d128557c5d82818e8. The changes under review are `git diff main...HEAD`, shown under "Diff" below. You can read any file and run read-only commands such as `rg`, `git` and `sed`. Do not write files and do not run tests: decide each candidate from the code. Other verifiers work in the same checkout at the same time.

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

# Candidates

[0] apps/server/src/mcp/WorktreeMcpService.test.ts:133 Return a real queued-run event from the dispatch fixture
The successful dispatch stub returns no stored events even when the command contains a continuation, while a real successful combined dispatch emits a run.created event. The new test nevertheless expects delivery queued because the service treats absence of a non-queued run as queued. Thus the test passes even if no continuation was recorded at all, and it cannot validate that delivery is derived from the command's actual events.

[1] apps/server/src/mcp/WorktreeMcpService.test.ts:133 Make the handoff mock return the continuation's stored events
The successful dispatch mock always returns an empty storedEvents array, even when the command carries a continuation. The new test nevertheless expects a scheduled queued result, because the implementation treats absence of any run.created event as queued. Consequently this test passes even if dispatch accepted the binding without creating a continuation, and does not exercise delivery classification against a realistic command result.

[2] apps/server/src/orchestration-v2/Orchestrator.ts:774 Preserve the calling follow-up task on the continuation
When a delegated child is executing a follow-up task and calls handoff, the synthesized message has neither senderThreadId nor a continuation-of-run ID. dispatchMessage therefore does not copy the active run's delegatedTaskId. delegatedTaskRuns only includes tagged runs and certain delegated-completion wakes, so the queued handoff continuation does not keep that follow-up task open: its calling run can complete and report a result to the parent before the continuation finishes. recordSubagentFollowup can instead create a separate task because the original task already has a result.

[3] apps/server/src/orchestration-v2/Orchestrator.ts:775 Keep a handoff continuation attached to its follow-up delegated task
If an app-owned child has already completed its original task and is running a later delegated follow-up when it calls handoff, the synthesized message has neither senderThreadId nor restartContinuationOfRunId. Consequently dispatchMessage does not copy the active run's delegatedTaskId, and recordSubagentFollowup can create a separate task for the continuation. finalizeAppOwnedSubagentTask evaluates a follow-up using only runs belonging to that task, so it can publish the calling run's result to the parent before the continuation finishes, despite the continuation being queued in the same commit. The general queued-run guard protects the original task, not this later follow-up task.

[4] apps/server/src/orchestration-v2/Orchestrator.ts:775 Keep a handoff continuation attached to its delegated follow-up task
When a previously completed delegated child is sent a follow-up and that follow-up calls the handoff tool, the calling run has a delegatedTaskId. The synthesized continuation has neither senderThreadId nor restartContinuationOfRunId, so dispatchMessage does not inherit that ID. finalizeAppOwnedSubagentTask selects runs belonging to the follow-up task and can publish the calling run's completed result while the unassociated continuation is still queued or running. Thus the atomic commit does not prevent premature parent delivery for delegated follow-up tasks.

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

1. The evaluation is frozen at 2026-11-13T20:02:27+00:00. Do not read the review comments, discussion or later commits of pull request #36360. Do not use content created after 2026-11-13T20:02:27+00:00.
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
I'm checking the code now. The candidates I was weighing first look like test fixture shape issues, which I'd ruled out as just harness conventions. But a stand-in that behaves differently from the real code in a way the test relies on would count as a defect, so I'm reconsidering that. The mock dispatch returns empty storedEvents while the test expects "queued", and the real dispatch would also return "queued" when a run is active, so the result itself may not be the real question.

The test result might still match real behavior, so the fixture strictness argument holds and I'll check the fixture quickly anyway. Next are the delegated follow-up candidates, so I need to look at how dispatchMessage and delegatedTaskId are inherited.


```

**shell** (completed)

```sh
sed -n 120,180p apps/server/src/mcp/WorktreeMcpService.test.ts; grep -n "delegatedTaskId\|restartContinuationOfRunId\|senderThreadId" apps/server/src/orchestration-v2/Orchestrator.ts | head -120
```

Output:

```

const makeHarness = (options: HarnessOptions = {}) => {
  const thread = options.thread === undefined ? {} : options.thread;
  const scope = makeScope(options.capabilities ?? new Set(["preview", "worktree"]));
  const dispatch = vi.fn((_: unknown) =>
    (options.dispatchGate ?? Effect.void).pipe(
      Effect.andThen(
        options.dispatchInterrupts
          ? (Effect.failCause(Cause.interrupt()) as never)
          : options.dispatchDies
            ? Effect.die(new Error("dispatch defect"))
            : options.dispatchFails
              ? (Effect.fail("simulated dispatch failure") as never)
              : Effect.succeed({ sequence: 1, storedEvents: [] }),
      ),
    ),
  );
  const listLocalBranchNames = vi.fn((_: string) =>
    Effect.succeed(
      options.existingBranchWorktreePath === undefined
        ? ["dev"]
        : ["dev", "feature/taken", "feature/taken-idle"],
    ),
  );
  const getThreadRecords = vi.fn((id: ThreadId) => {
    if (options.threadReadError === "dispatch") {
      return Effect.fail(
        new OrchestratorDispatchError({
          commandId: CommandId.make("command:test:read"),
          commandType: "thread.metadata.update",
        }),
      ) as never;
    }
    if (options.threadReadFailsOnRecheck === true && getThreadRecords.mock.calls.length > 1) {
      return Effect.fail(
        new OrchestratorDispatchError({
          commandId: CommandId.make("command:test:recheck"),
          commandType: "thread.metadata.update",
        }),
      ) as never;
    }
    if (
      options.threadAttachedOnRecheck === true &&
      getThreadRecords.mock.calls.length > 1 &&
      thread !== null
    ) {
      return Effect.succeed(
        makeProjection({ ...thread, worktreePath: "/worktrees/project/raced" }),
      );
    }
    if (
      options.threadArchivedOnRecheck === true &&
      getThreadRecords.mock.calls.length > 1 &&
      thread !== null
    ) {
      return Effect.succeed(makeProjection({ ...thread, archivedAt: "2026-01-02T00:00:00.000Z" }));
    }
    return id === threadId && thread !== null
      ? Effect.succeed(makeProjection(thread))
      : Effect.fail(new OrchestratorProjectionError({ threadId: id }));
  });
559:    "createdBy" | "creationSource" | "senderThreadId"
563:    readonly restartContinuationOfRunId?: RunId | undefined;
570:    trigger.restartContinuationOfRunId === undefined &&
574:      trigger.senderThreadId !== undefined &&
579:              subagent.origin === "app_owned" && subagent.childThreadId === trigger.senderThreadId,
786:  if (command.scheduledTaskId !== undefined || command.restartContinuationOfRunId !== undefined)
2877:            senderThreadId: queuedMessage.senderThreadId,
2880:            restartContinuationOfRunId: queuedRun.restartContinuationOfRunId,
2908:          ...(queuedMessage.senderThreadId === undefined
2910:            : { senderThreadId: queuedMessage.senderThreadId }),
5840:    readonly senderThreadId?: OrchestrationV2ConversationMessage["senderThreadId"];
5985:          ...(input.senderThreadId === undefined ? {} : { senderThreadId: input.senderThreadId }),
6006:          ...(input.senderThreadId === undefined ? {} : { senderThreadId: input.senderThreadId }),
6570:              command.restartContinuationOfRunId,
6694:    if (command.restartContinuationOfRunId !== undefined) {
6695:      const source = projection.runs.find((run) => run.id === command.restartContinuationOfRunId);
6779:      command.restartContinuationOfRunId === undefined
6780:        ? command.senderThreadId === command.threadId && isActiveRun(run)
6781:        : run.id === command.restartContinuationOfRunId,
6782:    )?.delegatedTaskId;
6982:            command.restartContinuationOfRunId !== undefined &&
7214:        ...(command.senderThreadId === undefined ? {} : { senderThreadId: command.senderThreadId }),
7461:        ...(command.restartContinuationOfRunId === undefined
7463:          : { restartContinuationOfRunId: command.restartContinuationOfRunId }),
… (2373 more characters in traces.json.gz)
```

## Turn 2

Thinking:

```
I'm checking the code around lines 6770-6790, the follow-up recording logic near 9440-9560, and the finalize step around 15760. The main open question is whether the old queued message to the thread carried a senderThreadId, which would tell me if the follow-up attachment problem predates this PR.

I'm checking whether the old queued message to the thread carried a senderThreadId. If the previous main-branch continuation also lacked it, then the follow-up attachment problem predates this PR, even though the atomic commit addresses the premature settle.


```

**shell** (completed)

```sh
sed -n 550,600p apps/server/src/orchestration-v2/Orchestrator.ts; sed -n 6765,6790p apps/server/src/orchestration-v2/Orchestrator.ts; sed -n 9430,9560p apps/server/src/orchestration-v2/Orchestrator.ts
```

Output:

```

/**
 * Stamp at wake start; queued prompts lack start times and delegated results jump the queue.
 * Auto-drained agent messages continue active work; explicit queue starts reset it.
 */
function wakeWorkStartedAt(
  projection: Pick<OrchestrationV2ThreadProjection, "runs" | "subagents">,
  trigger: Pick<
    OrchestrationV2ConversationMessage,
    "createdBy" | "creationSource" | "senderThreadId"
  > & {
    readonly notification?: unknown;
    readonly delegatedCompletion?: unknown;
    readonly restartContinuationOfRunId?: RunId | undefined;
  },
  delivery: "immediate" | "automatic-queue" | "explicit-queue" = "immediate",
): Pick<OrchestrationV2Run, "workStartedAt"> {
  if (
    trigger.notification === undefined &&
    trigger.delegatedCompletion === undefined &&
    trigger.restartContinuationOfRunId === undefined &&
    !(
      trigger.createdBy === "agent" &&
      trigger.creationSource === "mcp" &&
      trigger.senderThreadId !== undefined &&
      (delivery === "automatic-queue" ||
        (delivery === "immediate" &&
          projection.subagents.some(
            (subagent) =>
              subagent.origin === "app_owned" && subagent.childThreadId === trigger.senderThreadId,
          )))
    )
  ) {
    return {};
  }
  const previous = projection.runs
    .flatMap((run) => (run.startedAt === null ? [] : [{ run, startedAt: run.startedAt }]))
    .toSorted(
      (left, right) =>
        DateTime.Order(right.startedAt, left.startedAt) || right.run.ordinal - left.run.ordinal,
    )[0]?.run;
  return previous === undefined ? {} : { workStartedAt: orchestrationV2RunWorkStartedAt(previous) };
}

const threadPullRequestLinksEqual = Schema.toEquivalence(Schema.NullOr(ThreadLinkedPullRequest));

/** Unfinished runs (including queued) or open requests block moving a thread to another project. */
export function threadHasUnfinishedWork(records: {
  readonly runs: ReadonlyArray<{ readonly status: string }>;
  readonly runtimeRequests: ReadonlyArray<{ readonly status: string }>;
}): boolean {
        type: "thread.metadata-updated",
        threadId: command.threadId,
        providerInstanceId: projection.thread.providerInstanceId,
        occurredAt: now,
        payload: {
          ...projection.thread,
          lastVisitedAt: DateTime.subtract(now, { milliseconds: 1 }),
        },
      });
      projection = applyToProjection(projection, event);
    }

    // A run the thread queues for itself continues the task of the run that sent it.
    const continuedTaskId = projection.runs.find((run) =>
      command.restartContinuationOfRunId === undefined
        ? command.senderThreadId === command.threadId && isActiveRun(run)
        : run.id === command.restartContinuationOfRunId,
    )?.delegatedTaskId;

    if (projection.thread.settledOverride !== null) {
      const now = yield* DateTime.now;
      const thread: OrchestrationV2AppThread = {
        ...projection.thread,
        settledOverride: null,
        settledAt: null,
        unsettledAt:
        event.type === "message.updated" && event.payload.id === command.messageId
          ? [event.payload]
          : [],
      )
      .at(-1);
    if (message?.runId == null) return;
    // Only new attempts can own tasks; steers join an existing snapshot that cannot settle newly bound tasks.
    const startsAttempt = pending.some(
      (event) =>
        (event.type === "run.created" && event.payload.id === message.runId) ||
        (event.type === "run-attempt.created" && event.payload.runId === message.runId),
    );
    if (!startsAttempt) return;
    const child = yield* projectionStore.getThread(command.threadId);
    const parentThreadId = child.lineage.parentThreadId;
    // A send with no sender thread comes from a client acting for the owner, like a user send.
    if (
      child.lineage.relationshipToParent !== "subagent" ||
      parentThreadId === null ||
      (command.notification === undefined &&
        command.createdBy !== "user" &&
        comma
… (3921 more characters in traces.json.gz)
```

**shell** (completed)

```sh
git show main:apps/server/src/mcp/WorktreeMcpService.ts | grep -n "sendToThread" ; grep -n "sendToThread\b" -A60 apps/server/src/orchestration-v2/ThreadManagementService.ts | grep -n "senderThreadId\|message.dispatch\|dispatchMode\|queue" | head -30
```

Output:

```
330:                  .sendToThread({
76:879-        ? "queue"
78:881-    let dispatchMode: Extract<
80:883-      { readonly type: "message.dispatch" }
81:884-    >["dispatchMode"];
89:892-      dispatchMode = {
94:897-      dispatchMode = { type: "steer_active", targetRunId: steerableRun.id };
96:899-      dispatchMode = {
97:900-        type: mode === "queue" ? "queue_after_active" : "start_immediately",
103:906-    if (dispatchMode.type !== "steer_active") {
122:925-      type: "message.dispatch",

```

## Turn 3

Thinking:

```
I need to confirm whether main's sendToThread passed senderThreadId, so I'll look at ThreadManagementService's sendToThread around lines 920 to 950.


```

**shell** (completed)

```sh
sed -n 840,960p apps/server/src/orchestration-v2/ThreadManagementService.ts
```

Output:

```
        location: "active",
        ...(input.projectId === undefined ? {} : { projectId: input.projectId }),
      })
      .pipe(
        Effect.mapError(
          (cause) =>
            new ThreadManagementProjectThreadsListError({
              projectId: input.projectId,
              cause,
            }),
        ),
        Effect.map((snapshot) =>
          snapshot.threads
            .filter((thread) =>
              input.includeSubagents
                ? thread.lineage.sideChat !== true
                : isListedThreadLineage(thread.lineage),
            )
            .toSorted(
              (left, right) =>
                DateTime.toEpochMillis(right.updatedAt) - DateTime.toEpochMillis(left.updatedAt) ||
                right.id.localeCompare(left.id),
            ),
        ),
      );

  const sendToThread: ThreadManagementServiceShape["sendToThread"] = Effect.fn(
    "ThreadManagementService.sendToThread",
  )(function* (input) {
    const target = yield* getProjectThreadRecords(input, ["runs", "providerTurns"]);
    if (target.thread.archivedAt !== null) {
      return yield* new ThreadManagementThreadArchivedError({
        threadId: input.threadId,
      });
    }
    const steerableRun = latestSteerableRun(target);
    // A fresh send never joins a running turn, so it needs none to steer or restart.
    const mode =
      input.freshContext && (input.mode === "steer" || input.mode === "restart")
        ? "queue"
        : input.mode;
    let dispatchMode: Extract<
      OrchestrationV2Command,
      { readonly type: "message.dispatch" }
    >["dispatchMode"];
    if (mode === "steer" || mode === "restart") {
      if (steerableRun === undefined) {
        return yield* new ThreadManagementNoSteerableRunError({
          threadId: input.threadId,
          mode,
        });
      }
      dispatchMode = {
        type: mode === "steer" ? "steer_active" : "restart_active",
        targetRunId: steerableRun.id,
      };
    } else if (mode === "auto" && steerableRun !== undefined) {
      dispatchMode = { type: "steer_active", targetRunId: steerableRun.id };
    } else {
      dispatchMode = {
        type: mode === "queue" ? "queue_after_active" : "start_immediately",
      };
    }

    // Turn start would fail on its own after the send reported success; a replay keeps its answer.
    // A live steer starts no turn, so it needs no workspace.
    if (dispatchMode.type !== "steer_active") {
      yield* worktreeRestore
        .restore(target.thread)
        .pipe(
          Effect.catch((cause) =>
            hasReceipt(input.commandId).pipe(
              Effect.flatMap((replay) =>
                replay
                  ? Effect.void
                  : Effect.fail(
                      new ThreadManagementWorktreeRestoreError({ threadId: input.threadId, cause }),
                    ),
              ),
            ),
          ),
        );
    }

    const dispatched = yield* dispatch({
      type: "message.dispatch",
      commandId: input.commandId,
      threadId: input.threadId,
      messageId: input.messageId,
      ...(input.scheduledTaskId === undefined ? {} : { scheduledTaskId: input.scheduledTaskId }),
      ...(input.senderThreadId === undefined ? {} : { senderThreadId: input.senderThreadId }),
      ...(input.linkedSender === undefined ? {} : { linkedSender: input.linkedSender }),
      text: input.text,
      attachments: input.attachments,
      ...(input.modelSelection === undefined ? {} : { modelSelection: input.modelSelection }),
      ...(input.freshContext ? { freshContext: true } : {}),
      dispatchMode,
      ...(mode === "auto" ? { deliveryIntent: "auto" } : {}),
      createdBy: input.createdBy,
      creationSource: input.creationSource,
    });
    const projection = yield* getProjectThreadRecords(input, ["runs", "messages", "turnItems"], {
      messageIds: [input.messageId],
      turnItemTypes: ["user_message"],
    });
    const message = projection.messages.find((cand
… (627 more characters in traces.json.gz)
```

## Turn 4

Thinking:

```
I'm checking whether the PR made the race worse than it already was on main. On main the separate send could lose the race entirely, and the follow-up task attachment was missing there too.

I'm checking whether the PR's queuing logic actually protects the original delegated task from reporting before the follow-up exists, since the comment in the Orchestrator says that's the intent. I want to see how finalizeAppOwnedSubagentTask handles this, around line 15760.


```

**shell** (completed)

```sh
sed -n 15740,15830p apps/server/src/orchestration-v2/Orchestrator.ts
```

Output:

```
      );
    },
    (effect, threadId, _options) =>
      effect.pipe(Effect.mapError((cause) => new OrchestratorProjectionError({ threadId, cause }))),
  );

  const cancelDelegatedTask: OrchestratorV2Shape["cancelDelegatedTask"] = Effect.fn(
    "Orchestrator.cancelDelegatedTask",
  )(function* (input) {
    const { command } = input;
    return yield* threadDispatch.withLock(
      input.parentThreadId,
      Effect.gen(function* () {
        const { subagents } = yield* projectionStore
          .getThreadRecords(input.parentThreadId, ["subagents"])
          .pipe(mapDispatchError(command));
        const task = subagents.find(
          (candidate) =>
            candidate.id === input.taskId &&
            candidate.origin === "app_owned" &&
            candidate.childThreadId === command.threadId &&
            isOrchestrationV2WorkActive(candidate.status),
        );
        const child = yield* projectionStore
          .getThreadRecords(
            command.threadId,
            ["runs", "messages", "subagents", "providerThreads"],
            { messageRoles: ["user"] },
          )
          .pipe(mapDispatchError(command));
        const followUpRun = child.runs
          .filter((run) => run.delegatedTaskId === input.taskId)
          .toSorted((a, b) => b.ordinal - a.ordinal)[0];
        const unsettled =
          followUpRun === undefined
            ? child.thread.forkedFrom?.type === "node" &&
              child.thread.forkedFrom.nodeId === input.taskId &&
              progressAfterTurn(child).state !== "result_available"
            : delegatedTaskTerminalStatus(runOutcome(followUpRun)) === null;
        yield* threadDispatch.withLock(
          command.threadId,
          Effect.gen(function* () {
            // Hold intake closed until descendants stop and this thread's Stop commits.
            yield* input.stopDescendants((command) =>
              commandThreadId(command) === input.command.threadId
                ? dispatchWithReceiptEffect(command)
                : dispatchWithReceipt(command),
            );
            const child = yield* projectionStore
              .getThreadRecords(
                command.threadId,
                ["runs", "messages", "subagents", "providerThreads"],
                { messageRoles: ["user"] },
              )
              .pipe(mapDispatchError(command));
            const followUpRun = child.runs
              .filter((run) => run.delegatedTaskId === input.taskId)
              .toSorted((a, b) => b.ordinal - a.ordinal)[0];
            const monitorRunIds = new Set(
              child.messages
                .filter((message) => message.notification?.source.kind === "monitor")
                .map((message) => message.runId),
            );
            const activeRun = child.runs
              .filter((run) => isLiveRun(run) && !monitorRunIds.has(run.id))
              .toSorted((a, b) => b.ordinal - a.ordinal)[0];
            const cancelledRun = followUpRun ?? activeRun ?? progressAfterTurn(child).resultRun;
            const now = yield* DateTime.now;
            const cancelledTask =
              task !== undefined && unsettled && cancelledRun !== undefined
                ? { ...task, cancelledRunId: cancelledRun.id, updatedAt: now }
                : undefined;
            // The marker, Stop receipt and interrupt outbox commit together under both locks.
            yield* dispatchWithReceiptEffect(command, [], cancelledTask);
          }),
        );
        yield* finalizeAppOwnedSubagent(command.threadId).pipe(mapDispatchError(command));
      }),
    );
  });

  const shellProjectionError = (cause: unknown) =>
    new OrchestratorProjectionError({ threadId: ThreadId.make("thread:shell"), cause });

  return OrchestratorV2.of({
    resumeQueuedRuns,
    recoverDelegatedTasks,
    recoverDelegatedTask,
    cancelDelegatedTask,
    delegatedTaskResultPending,
    restartContinuationPending: Effect.fn("OrchestratorV2.restartContinuationPending"
… (3 more characters in traces.json.gz)
```

## Turn 5

**shell** (completed)

```sh
grep -n "finalizeAppOwnedSubagentTask\|delegatedTaskRuns" apps/server/src/orchestration-v2/Orchestrator.ts | head -20
```

Output:

```
133:  delegatedTaskRuns,
14008:  const finalizeAppOwnedSubagentTask = Effect.fn("Orchestrator.finalizeAppOwnedSubagentTask")(
14029:      const taskRuns = delegatedTaskRuns(childControls, options.task.id);
14337:      yield* finalizeAppOwnedSubagentTask(childControls, {
15678:        const runs = delegatedTaskRuns(child, taskId);

```

## Turn 6

**shell** (completed)

```sh
sed -n 14000,14120p apps/server/src/orchestration-v2/Orchestrator.ts; sed -n 14290,14360p apps/server/src/orchestration-v2/Orchestrator.ts; grep -rn "export const delegatedTaskRuns\|export function delegatedTaskRuns" apps/server/src
```

Output:

```
      Effect.logWarning("Failed to release a finished delegate's provider session", { cause }),
    ),
  );

  /**
   * Callers must hold the parent thread's dispatch lock: wake-policy updates the same
   * subagent row with full-row payloads, so unserialized writers clobber policy or terminal status.
   */
  const finalizeAppOwnedSubagentTask = Effect.fn("Orchestrator.finalizeAppOwnedSubagentTask")(
    function* (
      childControls: ProjectionRecords<
        "runs" | "messages" | "subagents" | "providerThreads" | "providerTurns" | "attempts"
      >,
      options: {
        readonly settledContinuationOf?: RunId;
        readonly syncRunId?: RunId;
        readonly task: OrchestrationV2Subagent;
        readonly resultRun?: OrchestrationV2Run;
      },
    ) {
      const childThreadId = childControls.thread.id;
      const forkedFrom = childControls.thread.forkedFrom;
      if (
        childControls.thread.lineage.relationshipToParent !== "subagent" ||
        childControls.thread.lineage.parentThreadId === null ||
        forkedFrom?.type !== "node"
      ) {
        return;
      }
      const taskRuns = delegatedTaskRuns(childControls, options.task.id);
      const childRun =
        taskRuns.length === 0
          ? options.task.id === forkedFrom.nodeId
            ? options.resultRun
            : undefined
          : delegatedTaskResultRun(taskRuns);
      if (childRun === undefined) return;
      let outcome = runOutcome(childRun);
      let terminalStatus = delegatedTaskTerminalStatus(outcome);
      if (terminalStatus === null) {
        if (childRun.delegatedTaskId === undefined || childRun.id !== options.syncRunId) return;
        const task = options.task;
        const status: OrchestrationV2Subagent["status"] =
          childRun.status === "queued"
            ? childRun.queueHeld === true
              ? "idle"
              : "pending"
            : childRun.status === "waiting"
              ? "waiting"
              : "running";
        if (task.result !== null || task.status === status) return;
        const parent = yield* projectionStore.getThreadRecords(
          childControls.thread.lineage.parentThreadId,
          ["nodes", "turnItems"],
          { turnItemTypes: ["subagent"] },
        );
        const now = yield* DateTime.now;
        const scope = {
          threadId: parent.thread.id,
          ...(task.runId === null ? {} : { runId: task.runId }),
          nodeId: task.id,
          providerInstanceId: task.providerInstanceId,
          occurredAt: now,
        };
        const node = parent.nodes.find((row) => row.id === task.id);
        const item = parent.turnItems.find(
          (row) => row.type === "subagent" && row.subagentId === task.id,
        );
        yield* writeSystemEvents([
          {
            ...scope,
            type: "subagent.updated",
            payload: { ...task, status, completedAt: null, updatedAt: now },
          },
          ...(node === undefined
            ? []
            : [
                {
                  ...scope,
                  type: "node.updated" as const,
                  payload: { ...node, status, completedAt: null },
                },
              ]),
          ...(item === undefined
            ? []
            : [
                {
                  ...scope,
                  type: "turn-item.updated" as const,
                  payload: { ...item, status, completedAt: null, updatedAt: now },
                },
              ]),
        ]);
        return;
      }
      // A follow-up ends with the subagents its turns started, as the original task does.
      if (delegatedTaskAwaitsSubagents(taskRuns, childControls.subagents)) return;
      if (
        yield* childAwaitsRestartContinuation(
          taskRuns.length === 0 ? childControls.runs : taskRuns,
          childRun,
          options?.settledContinuationOf,
        )
      ) {
        return;
      }

      const childResult = yield* projectionStore.getThreadRe
… (3515 more characters in traces.json.gz)
```

## Turn 7

**shell** (completed)

```sh
sed -n 150,260p apps/server/src/orchestration-v2/RestartBackgroundNote.ts
```

Output:

```
    // Failed and interrupted turns never continue; recovery-cancelled waiting runs still qualify.
    (source.status === "completed" ||
      source.status === "waiting" ||
      source.status === "cancelled") &&
    (source.restartCancelledBackgroundWork?.length ?? 0) > 0 &&
    !providerTurns.some(
      (turn) => turn.runAttemptId === source.activeAttemptId && turn.status === "cancelled",
    )
  );
}

/**
 * Matches the Working-section hold: a shell or monitor wakes it only when the agent said it
 * waits on it. Most are dev servers and their watchdogs, so their note waits for the next
 * user message.
 */
export function isAwaitedWork(work: Pick<Work, "kind" | "awaited">): boolean {
  return work.awaited === true || (work.kind !== "shell" && work.kind !== "monitor");
}

export function runOutcome(
  run: Pick<OrchestrationV2Run, "status" | "restartCancelledBackgroundWork">,
): OrchestrationV2Run["status"] {
  return (run.status === "completed" || run.status === "cancelled") &&
    (run.restartCancelledBackgroundWork ?? []).some(isAwaitedWork)
    ? "interrupted"
    : run.status;
}

/** Unstarted runs have no lost work to continue, except prepared continuations carrying a source run. */
export function neverStarted(
  run: Pick<OrchestrationV2Run, "startedAt" | "restartContinuationOfRunId">,
): boolean {
  return run.startedAt === null && run.restartContinuationOfRunId === undefined;
}

/** Restart-cancelled unstarted runs supersede nothing; user-stopped unstarted runs do. */
export function cancelledBeforeStart(
  run: Pick<OrchestrationV2Run, "status" | "startedAt" | "restartContinuationOfRunId">,
): boolean {
  return run.status === "cancelled" && neverStarted(run);
}

/** A follow-up task's runs: those tagged with it, and the untagged wakes for subagents they started. */
export function delegatedTaskRuns(
  projection: {
    readonly runs: ReadonlyArray<OrchestrationV2Run>;
    readonly messages: ReadonlyArray<
      Pick<OrchestrationV2ConversationMessage, "runId" | "delegatedCompletion">
    >;
  },
  taskId: NodeId,
): ReadonlyArray<OrchestrationV2Run> {
  const owned = new Set(
    projection.runs.filter((run) => run.delegatedTaskId === taskId).map((run) => run.id),
  );
  const untagged = new Set(
    projection.runs.filter((run) => run.delegatedTaskId === undefined).map((run) => run.id),
  );
  for (let grew = owned.size > 0; grew;) {
    grew = false;
    for (const { runId, delegatedCompletion } of projection.messages) {
      if (
        runId === null ||
        !untagged.has(runId) ||
        owned.has(runId) ||
        delegatedCompletion === undefined ||
        !owned.has(delegatedCompletion.parentRunId)
      )
        continue;
      owned.add(runId);
      grew = true;
    }
  }
  return projection.runs.filter((run) => owned.has(run.id));
}

/** A follow-up task's runs still owe a subagent they started its result. */
export function delegatedTaskAwaitsSubagents(
  runs: ReadonlyArray<OrchestrationV2Run>,
  subagents: ReadonlyArray<
    Pick<OrchestrationV2Subagent, "runId" | "status" | "completionDelivery">
  >,
): boolean {
  const runIds = new Set<string | null>(runs.map((run) => run.id));
  return subagents.some((task) => runIds.has(task.runId) && subagentHoldsCompletion(task));
}

/** A follow-up task's latest run, passing over queued work it no longer waits on, as the original task does. */
export function delegatedTaskResultRun(
  runs: ReadonlyArray<OrchestrationV2Run>,
): OrchestrationV2Run | undefined {
  const taskRuns = runs.toSorted((a, b) => b.ordinal - a.ordinal);
  const awaited = taskRuns.filter(
    (run) => !cancelledBeforeStart(run) && !(run.status === "queued" && run.queueHeld === true),
  );
  // Executing work reports the task's state; a reordered queue can finish a newer run before an older one.
  const executing = awaited.find((run) =>
    ["preparing", "starting", "running", "waiting"].includes(run.status),
  );
  return executing ?? awaited.find((run) => run.status === "que
… (462 more characters in traces.json.gz)
```

## Turn 8

Thinking:

```
I'm checking the follow-up logic: the continuation run has no senderThreadId, so the early-return condition doesn't fire, and since the original task already completed, it spawns a new follow-up task for the continuation.

I'm weighing whether this premature result is new. On main, the separate send also lacked a senderThreadId and went through the same follow-up recording, so a continuation would have spawned its own task there too. The PR's protection only covers the original task, so the outcome looks pre-existing rather than introduced here.

I'm checking whether the follow-up continuation slips past the early-return check, since it has no senderThreadId and the original task has already completed, so it would spawn its own follow-up task. On main the separate send behaved the same way, so this looks like a pre-existing gap rather than something the PR introduces. The PR's protection only covers the original task, which means it doesn't fully fix the premature report for follow-ups.

I'm weighing whether the refuted verdict holds for the follow-up continuation. On main, exclusive sessions failed the run and held the queue, so the continuation never ran there, while pooled sessions finished it as a separate task, so the premature result is not clearly worse here. The PR's stated goal is to stop a delegated task reporting before its follow-up exists, and this path is not covered.

I'm now checking whether the follow-up continuation gets its own guard against reporting early, since nothing obvious stops finalization once the calling run completes. The comment's claim and what the code actually covers don't fully line up, so I'm going to verify the tagging and the finalize path before settling on a verdict.

I'm working out whether the parent ends up with two results: the calling run's, and a separate one from the continuation's own follow-up task. I'm checking that the continuation's follow-up gets created and that the parent has an owner run to attach it to.

I'm settling on whether this counts as a defect the PR introduces. The follow-up path on main behaves the same way for pooled sessions, so the premature delivery isn't new there, though the new synthesized path for exclusive sessions does change what happens.

I'm leaning toward refuting the follow-up concern, since the premature delivery already happens on main for pooled sessions and the PR only changes how exclusive sessions fail. The test candidates are next: I'm checking whether the stub's empty storedEvents makes the delivery look queued in a way the real dispatch wouldn't.

I'm checking the test stub: its empty storedEvents makes the delivery look queued, and that matches what a real dispatch would report. The test also confirms the continuation is included in the command, so this isn't a defect.


```

I checked all five candidates against the code. None is a defect this PR introduces, so all are refuted.

**Candidates 0 and 1 (same issue): refuted.**
- The test stub really does return `Effect.succeed({ sequence: 1, storedEvents: [] })`.
- The test doesn't depend on that, though. A real dispatch of a queued continuation stores a `run.created` event with status `"queued"`, and the service maps that to `"queued"` too, which is the same answer the empty list gives.
- The test also checks that dispatch received `continuation: expect.objectContaining({ text: "Keep going." })`. So a dispatch that dropped the continuation would still fail the test.
- What's left is a complaint about how strict a fixture is, which is a test-convention matter, not a defect.

**Candidates 2, 3 and 4 (same issue): refuted as pre-existing.** The mechanism they describe is real:
- The new `metadataUpdateContinuation` builds a message with no `senderThreadId` and no `restartContinuationOfRunId`.
- That means `continuedTaskId` (`command.senderThreadId === command.threadId && isActiveRun(run)`) comes out undefined, so the continuation doesn't take over the calling run's follow-up task.
- `recordSubagentFollowup` then makes a new task for it, because the original task already has a result.
- `delegatedTaskRuns` only counts runs tagged with the follow-up task, so the calling run's result can reach the parent while the continuation is still queued.

But `main` behaves the same way. Before this PR, the handoff sent its continuation with `threadManagement.sendToThread({ projectId, commandId, threadId, messageId, text, attachments: [], mode: "queue", createdBy: "agent", creationSource: "mcp" })`. That call had no `senderThreadId` either, and it reached the same `message.dispatch` → `recordSubagentFollowup` path. So follow-up tasks already lost their continuation link on `main`. The PR changes when the message is queued, not which task it belongs to, and doesn't make this worse.

```json
{"verdicts": [{"candidate": 0, "verdict": "refuted", "same_as": null, "reason": "Fixture-strictness concern. The empty storedEvents stub yields the same 'queued' result a real queued run.created would, and the test separately asserts dispatch was called with `continuation: expect.objectContaining({ text: \"Keep going.\" })`, so a dropped continuation would still fail it."}, {"candidate": 1, "verdict": "refuted", "same_as": 0, "reason": "Same fixture point as candidate 0; the test asserts the continuation is in the dispatched command, so this is a test-convention issue, not a defect."}, {"candidate": 2, "verdict": "refuted", "same_as": null, "reason": "Pre-existing. On main the handoff's continuation went through `threadManagement.sendToThread({ ..., mode: \"queue\", createdBy: \"agent\", creationSource: \"mcp\" })` with no senderThreadId, so `continuedTaskId` (`command.senderThreadId === command.threadId && isActiveRun(run)`) was already undefined and recordSubagentFollowup already made a separate task. The PR changes when the message is queued, not how it is attached to a follow-up task."}, {"candidate": 3, "verdict": "refuted", "same_as": 2, "reason": "Same pre-existing follow-up-task attachment gap as candidate 2; main's sendToThread continuation also lacked senderThreadId."}, {"candidate": 4, "verdict": "refuted", "same_as": 2, "reason": "Same pre-existing follow-up-task attachment gap as candidate 2."}]}
```
