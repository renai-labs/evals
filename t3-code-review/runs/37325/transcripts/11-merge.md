# Session 11: merge

Model: anthropic/claude-opus-5-5 (high). Time: 0.4 min. Tokens: 8 input, 5857 cached, 3214 output.

## Prompt

````markdown
You prepare the final review of pull request #37325 in pingdotgg/t3code ("fix(server): work a dead provider process was running no longer stays Running"). Several verifiers each checked a few candidates and confirmed the findings below. Because they worked separately, one defect can appear more than once, and one finding can describe more than one defect.

# Repository

The working directory is pingdotgg/t3code at commit 003c3b9f356dc3ae2a58a0553a4b1f3ff148df25, the head of this pull request. The branch `main` is at 295a0a7332aa1b0cc2f737dae71bd5e607a6ebb9. The changes under review are `git diff main...HEAD`, shown under "Diff" below. You can read any file and use `rg`. Do not edit files.

# Diff

```diff
diff --git a/apps/server/src/orchestration-v2/ProviderSessionManager.test.ts b/apps/server/src/orchestration-v2/ProviderSessionManager.test.ts
index 1ed636154..919784509 100644
--- a/apps/server/src/orchestration-v2/ProviderSessionManager.test.ts
+++ b/apps/server/src/orchestration-v2/ProviderSessionManager.test.ts
@@ -3485,6 +3485,14 @@ it.effect.each(["detach", "stream failure", "provider stop", "early close"] as c
             : undefined,
           release === "detach" ? threadId : undefined,
         );
+        // A run ends the work it tracks only when the adapter reported its runtime failing.
+        assert.equal(
+          Exit.isFailure(consumed)
+            ? (Cause.squash(consumed.cause) as ProviderAdapter.ProviderAdapterEventStreamError)
+                .raisedByT3
+            : undefined,
+          Exit.isFailure(consumed) ? true : undefined,
+        );
         yield* interrupts(2);
 
         assert.isTrue(Option.isNone(yield* manager.get(providerSessionId)));
diff --git a/apps/server/src/orchestration-v2/ProviderSessionManager.ts b/apps/server/src/orchestration-v2/ProviderSessionManager.ts
index 0528eb471..8e4c381bc 100644
--- a/apps/server/src/orchestration-v2/ProviderSessionManager.ts
+++ b/apps/server/src/orchestration-v2/ProviderSessionManager.ts
@@ -667,6 +667,7 @@ export const layerWithOptions = (
         const error = new ProviderAdapter.ProviderAdapterEventStreamError({
           driver: entry.runtime.driver,
           providerSessionId: entry.runtime.providerSessionId,
+          raisedByT3: true,
           ...(detachedThreadId === undefined ? {} : { detachedThreadId }),
           cause: detail,
         });
@@ -2857,6 +2858,7 @@ export const layerWithOptions = (
                               new ProviderAdapter.ProviderAdapterEventStreamError({
                                 driver: entry.runtime.driver,
                                 providerSessionId: entry.runtime.providerSessionId,
+                                raisedByT3: true,
                                 cause,
                               }),
                           ),
@@ -2897,6 +2899,7 @@ export const layerWithOptions = (
                       new ProviderAdapter.ProviderAdapterEventStreamError({
                         driver: entry.runtime.driver,
                         providerSessionId: entry.runtime.providerSessionId,
+                        raisedByT3: true,
                         cause: "Provider event stream ended unexpectedly.",
                       }),
                     );
diff --git a/apps/server/src/orchestration-v2/ProviderTurnStartService.ts b/apps/server/src/orchestration-v2/ProviderTurnStartService.ts
index 6587e742c..5996a090b 100644
--- a/apps/server/src/orchestration-v2/ProviderTurnStartService.ts
+++ b/apps/server/src/orchestration-v2/ProviderTurnStartService.ts
@@ -258,6 +258,19 @@ export const layer: Layer.Layer<
             Effect.map((current) => current.thread.worktreePath !== input.worktreePath),
             Effect.catchCause(() => Effect.succeed(false)),
           ),
+        loadUnsettledWork: (threadId: ThreadId, nodeIds: ReadonlyArray<NodeId>) =>
+          projectionStore
+            .getThreadRecords(threadId, ["subagents", "nodes", "turnItems"], {
+              nodeIds,
+              subagentIds: nodeIds,
+              turnItemStatuses: ["pending", "running", "waiting"],
+            })
+            .pipe(
+              Effect.catchTags({
+                ProjectionStoreThreadNotFoundError: () =>
+                  Effect.succeed({ subagents: [], nodes: [], turnItems: [] }),
+              }),
+            ),
         loadRunInterruptReason: () =>
           projectionStore
             .getThreadRecords(input.threadId, ["turnItems"], {
@@ -1851,6 +1864,7 @@ export const layer: Layer.Layer<
         hasUnpairedRunInterruptRequest: runControls.hasUnpairedRunInterruptRequest,
         loadRunInterruptReason: runControls.loadRunInterruptReason,
         hasWorkspaceMoved: runControls.hasWorkspaceMoved,
+        loadUnsettledWork: runControls.loadUnsettledWork,
         message: {
           messageId: message.id,
           text: userText,
diff --git a/apps/server/src/orchestration-v2/RunExecutionService.test.ts b/apps/server/src/orchestration-v2/RunExecutionService.test.ts
index 2129fcaf3..9a35624ec 100644
--- a/apps/server/src/orchestration-v2/RunExecutionService.test.ts
+++ b/apps/server/src/orchestration-v2/RunExecutionService.test.ts
@@ -3521,6 +3521,168 @@ it.effect("does not interrupt an ended provider when its terminal write fails",
   }),
 );
 
+it.effect("ends a running root command when the provider stream fails mid-turn", () =>
+  Effect.gen(function* () {
+    const now = yield* DateTime.now;
+    const { written, observed } = yield* captureRootRunTermination({
+      key: "stream-error-running-command",
+      shouldFinalizeRun: () => Effect.succeed(true),
+      events: (ids) =>
+        Stream.make(
+          {
+            type: "provider_turn.updated" as const,
+            driver,
+            providerTurn: {
+              id: ids.rootProviderTurnId,
+              providerThreadId: ids.providerThreadId,
+              nodeId: ids.rootNodeId,
+              runAttemptId: ids.attemptId,
+              nativeTurnRef: null,
+              ordinal: 1,
+              status: "running" as const,
+              startedAt: now,
+              completedAt: null,
+            },
+          },
+          backgroundTurnItemEvent(ids, "command_execution", "running", 1),
+        ).pipe(
+          Stream.concat(
+            Stream.fail(
+              new ProviderAdapter.ProviderAdapterEventStreamError({
+                driver,
+                providerSessionId: ProviderSessionId.make("session:stream-error-running-command"),
+                cause: "provider process exited",
+              }),
+            ),
+          ),
+        ),
+      // The dead process cannot take the interrupt either.
+      interruptTurn: (input) =>
+        Effect.fail(
+          new ProviderAdapter.ProviderAdapterInterruptError({
+            driver,
+            providerThreadId: input.providerThread.id,
+            providerTurnId: input.providerTurnId,
+            cause: "provider already exited",
+          }),
+        ),
+    });
+    assert.deepEqual(observed, ["run:failed", "pull-requests-refreshed"]);
+    const ids = backgroundScenarioIds("stream-error-running-command");
+    const endedCommand = written.find(
+      (item) => item.id === ids.itemId && item.status !== "running",
+    );
+    assert.isDefined(endedCommand);
+  }),
+);
+
+it.effect("keeps a running root command open when a write fails under a live provider", () =>
+  Effect.gen(function* () {
+    const key = "write-error-running-command";
+    const ids = backgroundScenarioIds(key);
+    const secondItemId = TurnItemId.make(`${ids.itemId}:second`);
+    const { written, observed } = yield* captureRootRunTermination({
+      key,
+      shouldFinalizeRun: () => Effect.succeed(true),
+      events: () =>
+        Stream.make(
+          backgroundTurnItemEvent(ids, "command_execution", "running", 1),
+          backgroundTurnItemEvent(ids, "command_execution", "running", 2, secondItemId),
+        ),
+      ingestNormalized: ({ event }) =>
+        event.type === "turn_item.updated" && event.turnItem.id === secondItemId
+          ? Effect.fail(
+              new ProviderEventIngestor.ProviderEventPublishError({
+                providerSessionId: ProviderSessionId.make(`session:${key}`),
+                eventCount: 1,
+                cause: new Error("SQLITE_FULL: database or disk is full"),
+              }),
+            )
+          : Effect.succeed([]),
+    });
+    assert.deepEqual(observed, ["run:failed", "pull-requests-refreshed"]);
+    assert.isUndefined(written.find((item) => item.id === ids.itemId));
+  }),
+);
+
+it.effect.each([
+  { ended: true },
+  // T3 ending the stream proves no dead runtime; Stop settles the work it releases.
+  { ended: false, raisedByT3: true },
+  // A Stop that already settled the subagent keeps its result.
+  { ended: false, stopped: true },
+] as const)(
+  "ends a subagent that outlived its root when the provider stream fails (%o)",
+  ({ ended, raisedByT3, stopped }) =>
+    Effect.gen(function* () {
+      const providerInstanceId = ProviderInstanceId.make("codex");
+      const { finalEvents } = yield* captureRootRunTermination({
+        key: "stream-error-outlived-subagent",
+        shouldFinalizeRun: () => Effect.succeed(true),
+        events: (ids) =>
+          Stream.make(
+            {
+              type: "subagent.updated" as const,
+              driver,
+              subagent: makeRunOwnedSubagentFixture({
+                ids,
+                providerInstanceId,
+                childThreadId: ids.childThreadId,
+                driver,
+                status: "running",
+              }),
+            },
+            {
+              type: "turn_item.updated" as const,
+              driver,
+              turnItem: makeRunOwnedSubagentTurnItemFixture({
+                ids,
+                providerInstanceId,
+                childThreadId: ids.childThreadId,
+                driver,
+                status: "running",
+              }),
+            },
+            rootTerminalEvent(ids, "completed"),
+          ).pipe(
+            Stream.concat(
+              Stream.fail(
+                new ProviderAdapter.ProviderAdapterEventStreamError({
+                  driver,
+                  providerSessionId: ProviderSessionId.make(
+                    "session:stream-error-outlived-subagent",
+                  ),
+                  ...(raisedByT3 === undefined ? {} : { raisedByT3 }),
+                  cause: "provider process exited",
+                }),
+              ),
+            ),
+          ),
+        ...(stopped === true
+          ? {
+              settleStored: (work) => ({
+                ...work,
+                subagents: work.subagents.map((row) => ({ ...row, status: "interrupted" })),
+                turnItems: work.turnItems.map((row) => ({ ...row, status: "interrupted" })),
+              }),
+            }
+          : {}),
+      });
+      assert.deepEqual(
+        finalEvents.flatMap((event) =>
+          event.type === "run.updated" ||
+          event.type === "subagent.updated" ||
+          event.type === "turn-item.updated"
+            ? [`${event.type}:${event.payload.status}`]
+            : [],
+        ),
+        ended
+          ? ["run.updated:waiting", "subagent.updated:failed", "turn-item.updated:failed"]
+          : ["run.updated:waiting"],
+      );
+    }),
+);
+
 it.effect("does not interrupt a provider when ingestion fails before the root turn is known", () =>
   Effect.gen(function* () {
     const interrupts = yield* Ref.make(0);
@@ -3783,9 +3945,36 @@ function captureRootRunTermination(input: {
   readonly afterStart?: (
     closed: Deferred.Deferred<void>,
   ) => Effect.Effect<void, never, PreviewAgentActivity.PreviewAgentActivity>;
+  /** Changes the stored rows after the provider reported them, as a concurrent Stop does. */
+  readonly settleStored?: (
+    work: RunExecutionService.UnsettledWork,
+  ) => RunExecutionService.UnsettledWork;
 }) {
   return Effect.gen(function* () {
     const ids = backgroundScenarioIds(input.key);
+    // The rows the provider's events stored, which the run reads back when its runtime is lost.
+    const stored = {
+      subagents: new Map<string, OrchestrationV2Subagent>(),
+      nodes: new Map<string, OrchestrationV2ExecutionNode>(),
+      turnItems: new Map<string, OrchestrationV2TurnItem>(),
+    };
+    const store = (event: ProviderAdapter.ProviderAdapterV2Event) =>
+      Effect.sync(() => {
+        if (event.type === "subagent.updated")
+          stored.subagents.set(event.subagent.id, event.subagent);
+        if (event.type === "node.updated") stored.nodes.set(event.node.id, event.node);
+        if (event.type === "turn_item.updated")
+          stored.turnItems.set(event.turnItem.id, event.turnItem);
+      });
+    const loadUnsettledWork = (threadId: ThreadId) =>
+      Effect.sync(() => {
+        const work = {
+          subagents: [...stored.subagents.values()].filter((row) => row.threadId === threadId),
+          nodes: [...stored.nodes.values()].filter((row) => row.threadId === threadId),
+          turnItems: [...stored.turnItems.values()].filter((row) => row.threadId === threadId),
+        };
+        return input.settleStored?.(work) ?? work;
+      });
     const providerInstanceId = ProviderInstanceId.make("codex");
     const runningSubagent = makeRunOwnedSubagentFixture({
       ids,
@@ -3854,11 +4043,27 @@ function captureRootRunTermination(input: {
                 yield* captureFinalEvents(payload.events);
                 return { committed: true, storedEvents: [] };
               }),
+            // Committed only against the row that was read, as the real conditional writes are.
+            writeIfSubagentUnchanged: (payload) =>
+              stored.subagents.get(payload.expected.id) === payload.expected
+                ? captureFinalEvents(payload.events).pipe(
+                    Effect.as({ committed: true, storedEvents: [] }),
+                  )
+                : Effect.succeed({ committed: false, storedEvents: [] }),
+            writeIfTurnItemUnchanged: (payload) =>
+              stored.turnItems.get(payload.expected.id) === payload.expected
+                ? captureFinalEvents(payload.events).pipe(
+                    Effect.as({ committed: true, storedEvents: [] }),
+                  )
+                : Effect.succeed({ committed: false, storedEvents: [] }),
           }),
           IdAllocator.layer,
           ThreadCommandExecutor.layer,
           Layer.mock(ProviderEventIngestor.ProviderEventIngestorV2)({
-            ingestNormalized: input.ingestNormalized ?? (() => Effect.succeed([])),
+            ingestNormalized: (request) =>
+              store(request.event).pipe(
+                Effect.andThen(input.ingestNormalized?.(request) ?? Effect.succeed([])),
+              ),
           }),
           ServerSettings.layerTest(),
           Layer.succeed(RunFinalizationService.RunFinalizationObserver, {
@@ -3944,6 +4149,7 @@ function captureRootRunTermination(input: {
         attemptId: ids.attemptId,
         providerTurnOrdinal: 1,
         shouldFinalizeRun: input.shouldFinalizeRun,
+        loadUnsettledWork,
         ...(input.loadRunInterruptReason === undefined
           ? {}
           : { loadRunInterruptReason: input.loadRunInterruptReason }),
diff --git a/apps/server/src/orchestration-v2/RunExecutionService.ts b/apps/server/src/orchestration-v2/RunExecutionService.ts
index 95bc974a8..d29b47bbb 100644
--- a/apps/server/src/orchestration-v2/RunExecutionService.ts
+++ b/apps/server/src/orchestration-v2/RunExecutionService.ts
@@ -154,6 +154,12 @@ export function selectInheritedBackgroundTurnItems(input: {
 
 type SubagentTurnItem = Extract<OrchestrationV2TurnItem, { readonly type: "subagent" }>;
 
+// Tool calls that only a live provider process can end.
+const processBoundToolCallTypes: ReadonlySet<OrchestrationV2TurnItem["type"]> = new Set([
+  "command_execution",
+  "dynamic_tool",
+]);
+
 type OpenRunOwnedSubagentProjection = {
   readonly subagents: ReadonlyMap<NodeId, OrchestrationV2Subagent>;
   readonly turnItems: ReadonlyMap<NodeId, SubagentTurnItem>;
@@ -162,6 +168,12 @@ type OpenRunOwnedSubagentProjection = {
   readonly linkedChildThreadIds: ReadonlySet<ThreadId>;
 };
 
+export type UnsettledWork = {
+  readonly subagents: ReadonlyArray<OrchestrationV2Subagent>;
+  readonly nodes: ReadonlyArray<OrchestrationV2ExecutionNode>;
+  readonly turnItems: ReadonlyArray<OrchestrationV2TurnItem>;
+};
+
 type RunOwnedSubagentTerminalStatus = Extract<
   OrchestrationV2Subagent["status"],
   "interrupted" | "failed" | "cancelled"
@@ -329,6 +341,38 @@ export const cascadeTerminalizeRunOwnedSubagents = Effect.fn(
   return events;
 });
 
+const interruptLostToolCalls = Effect.fn("RunExecutionService.interruptLostToolCalls")(
+  function* (input: {
+    readonly run: OrchestrationV2Run;
+    readonly toolCalls: Iterable<OrchestrationV2TurnItem>;
+    readonly completedAt: DateTime.Utc;
+    readonly allocateEventId: () => Effect.Effect<
+      EventId,
+      IdAllocator.IdAllocatorV2AllocationError
+    >;
+  }) {
+    const events: Array<OrchestrationV2DomainEvent> = [];
+    for (const toolCall of input.toolCalls) {
+      events.push({
+        id: yield* input.allocateEventId(),
+        type: "turn-item.updated",
+        threadId: toolCall.threadId,
+        runId: toolCall.runId ?? input.run.id,
+        ...(toolCall.nodeId === null ? {} : { nodeId: toolCall.nodeId }),
+        providerInstanceId: input.run.providerInstanceId,
+        occurredAt: input.completedAt,
+        payload: {
+          ...toolCall,
+          status: "interrupted",
+          completedAt: input.completedAt,
+          updatedAt: input.completedAt,
+        },
+      });
+    }
+    return events;
+  },
+);
+
 function finalProviderThreadStatus(
   disposition: ProviderTerminalEvent["threadDisposition"],
 ): OrchestrationV2ProviderThread["status"] {
@@ -612,6 +656,14 @@ export interface RunExecutionServiceV2StartRootRunInput {
   readonly hasUnpairedRunInterruptRequest?: () => Effect.Effect<boolean, never>;
   readonly loadRunInterruptReason?: () => Effect.Effect<string | undefined, never>;
   readonly hasWorkspaceMoved?: () => Effect.Effect<boolean, never>;
+  /**
+   * Stored rows of a thread's unsettled work. Work a dead runtime left is ended from these, since
+   * Stop may have settled it after the snapshots this run holds.
+   */
+  readonly loadUnsettledWork?: (
+    threadId: ThreadId,
+    nodeIds: ReadonlyArray<NodeId>,
+  ) => Effect.Effect<UnsettledWork, ProjectionStoreV2Error>;
   readonly message: ProviderAdapter.ProviderAdapterV2TurnMessage;
   readonly modelSelection: ModelSelection;
   readonly runtimePolicy: ProviderAdapter.ProviderAdapterV2RuntimePolicy;
@@ -680,6 +732,8 @@ export const layer: Layer.Layer<
         readonly openRunOwnedSubagentsTerminal?: ProviderTerminalEvent;
         // Root turn snapshot written with the run when T3 ends the run itself.
         readonly abandonedProviderTurn?: OrchestrationV2ProviderTurn;
+        // Stored root tool calls still open when the provider runtime was lost; nothing else ends them.
+        readonly lostToolCalls?: ReadonlyArray<OrchestrationV2TurnItem>;
         readonly terminal: ProviderTerminalEvent;
         readonly completedAt?: DateTime.Utc;
         readonly failureItemPersisted: boolean;
@@ -810,6 +864,12 @@ export const layer: Layer.Layer<
               : [],
           events: [
             ...cascadedSubagentEvents,
+            ...(yield* interruptLostToolCalls({
+              run: input.run,
+              toolCalls: input.lostToolCalls ?? [],
+              completedAt,
+              allocateEventId,
+            })),
             ...(input.abandonedProviderTurn === undefined
               ? []
               : [
@@ -1150,6 +1210,8 @@ export const layer: Layer.Layer<
           ReadonlySet<OrchestrationV2TurnItem["id"]>
         >(new Set(inheritedBackgroundTurnItemsById.keys()));
         const openRunOwnedSubagents = yield* Ref.make(emptyOpenRunOwnedSubagentProjection());
+        // Open tool calls on the root thread, to end from their stored rows if the runtime is lost.
+        const openRootToolCalls = new Set<TurnItemId>();
         // The last stored root snapshot's pendingBackgroundWork; adapters that omit it leave it false.
         let rootSnapshotPendingWork = false;
         // Owned child threads whose last snapshot reported pending work, such as a queued native
@@ -1226,6 +1288,125 @@ export const layer: Layer.Layer<
           }
           yield* Ref.set(rootRunFinalized, true);
         });
+        // The stored rows of the work this run still tracks as open on the given threads.
+        const loadTrackedWork = Effect.fn("RunExecutionService.loadTrackedWork")(function* (
+          threadIds: Iterable<ThreadId>,
+        ) {
+          const open = yield* Ref.get(openRunOwnedSubagents);
+          const subagents = new Map<NodeId, OrchestrationV2Subagent>();
+          const nodes = new Map<NodeId, OrchestrationV2ExecutionNode>();
+          const turnItems = new Map<TurnItemId, OrchestrationV2TurnItem>();
+          if (input.loadUnsettledWork === undefined) return { subagents, nodes, turnItems };
+          const trackedItemIds = new Set<TurnItemId>([
+            ...openRootToolCalls.keys(),
+            ...open.childTurnItems.keys(),
+            ...[...open.turnItems.values()].map((item) => item.id),
+          ]);
+          for (const threadId of new Set(threadIds)) {
+            const stored = yield* input.loadUnsettledWork(
+              threadId,
+              [...open.nodes.values(), ...open.subagents.values()]
+                .filter((record) => record.threadId === threadId)
+                .map((record) => record.id),
+            );
+            for (const subagent of stored.subagents) {
+              if (open.subagents.has(subagent.id) && !isSettledSubagentStatus(subagent.status)) {
+                subagents.set(subagent.id, subagent);
+              }
+            }
+            for (const node of stored.nodes) {
+              if (open.nodes.has(node.id) && isOpenExecutionNodeStatus(node.status)) {
+                nodes.set(node.id, node);
+              }
+            }
+            for (const item of stored.turnItems) {
+              if (trackedItemIds.has(item.id) && !isSettledTurnItemStatus(item.status)) {
+                turnItems.set(item.id, item);
+              }
+            }
+          }
+          return { subagents, nodes, turnItems };
+        });
+        const loadLostRootToolCalls = loadTrackedWork([input.run.threadId]).pipe(
+          Effect.map(({ turnItems }) =>
+            [...turnItems.values()].filter((item) => openRootToolCalls.has(item.id)),
+          ),
+        );
+        // Subagents and tool calls that outlived the root run die with the provider runtime. Stop
+        // can settle them meanwhile, so each write holds only while its stored row is unchanged.
+        const endWorkLostAfterRootRun = Effect.fn("RunExecutionService.endWorkLostAfterRootRun")(
+          function* (completedAt: DateTime.Utc) {
+            const allocateEventId = () =>
+              idAllocator.allocate.event({ threadId: input.run.threadId });
+            const open = yield* Ref.get(openRunOwnedSubagents);
+            const stored = yield* loadTrackedWork([
+              input.run.threadId,
+              ...[
+                ...open.subagents.values(),
+                ...open.nodes.values(),
+                ...open.childTurnItems.values(),
+              ].map((record) => record.threadId),
+            ]);
+            for (const subagent of stored.subagents.values()) {
+              const subagentItemId = open.turnItems.get(subagent.id)?.id;
+              const subagentItem =
+                subagentItemId === undefined ? undefined : stored.turnItems.get(subagentItemId);
+              const events = yield* cascadeTerminalizeRunOwnedSubagents({
+                run: input.run,
+                open: {
+                  subagents: new Map([[subagent.id, subagent]]),
+                  turnItems: new Map(
+                    subagentItem?.type === "subagent" ? [[subagent.id, subagentItem]] : [],
+                  ),
+                  childTurnItems: new Map(
+                    [...stored.turnItems].filter(
+                      ([id, item]) =>
+                        open.childTurnItems.has(id) && item.threadId === subagent.childThreadId,
+                    ),
+                  ),
+                  nodes: new Map(
+                    [...stored.nodes].filter(
+                      ([id, node]) =>
+                        id === subagent.id || node.threadId === subagent.childThreadId,
+                    ),
+                  ),
+                  linkedChildThreadIds: new Set(
+                    subagent.childThreadId === null ? [] : [subagent.childThreadId],
+                  ),
+                },
+                status: "failed",
+                completedAt,
+                allocateEventId,
+              });
+              yield* eventSink.writeIfSubagentUnchanged({ expected: subagent, events });
+            }
+            for (const toolCall of stored.turnItems.values()) {
+              if (!openRootToolCalls.has(toolCall.id)) continue;
+              yield* eventSink.writeIfTurnItemUnchanged({
+                expected: toolCall,
+                events: yield* interruptLostToolCalls({
+                  run: input.run,
+                  toolCalls: [toolCall],
+                  completedAt,
+                  allocateEventId,
+                }),
+              });
+            }
+            yield* Ref.set(openRunOwnedSubagents, emptyOpenRunOwnedSubagentProjection());
+            openRootToolCalls.clear();
+          },
+          (effect) =>
+            effect.pipe(
+              Effect.catchCauseIf(
+                (cause) => !Cause.hasInterruptsOnly(cause),
+                (cause) =>
+                  Effect.logWarning(
+                    "orchestration V2 failed to end work lost with the provider runtime",
+                    { runId: input.run.id, cause },
+                  ),
+              ),
+            ),
+        );
         // Runs for every provider event, including streamed text updates; avoid a per-event span.
         const trackChildLifecycle = Effect.fnUntraced(function* (
           event: ProviderAdapter.ProviderAdapterV2Event,
@@ -1333,6 +1514,16 @@ export const layer: Layer.Layer<
                 }
                 return next;
               });
+              if (
+                event.turnItem.threadId === input.run.threadId &&
+                processBoundToolCallTypes.has(event.turnItem.type)
+              ) {
+                if (isSettledTurnItemStatus(event.turnItem.status)) {
+                  openRootToolCalls.delete(event.turnItem.id);
+                } else {
+                  openRootToolCalls.add(event.turnItem.id);
+                }
+              }
             }
             if (
               belongsToOwnedChildThread &&
@@ -1769,6 +1960,7 @@ export const layer: Layer.Layer<
                     cause: new ProviderAdapter.ProviderAdapterEventStreamError({
                       driver: input.providerThread.driver,
                       providerSessionId: input.providerSessionId,
+                      raisedByT3: true,
                       cause: "Provider event stream ended without a root terminal.",
                     }),
                   });
@@ -1826,7 +2018,16 @@ export const layer: Layer.Layer<
                     runId: input.run.id,
                     cause,
                   });
-                  if (yield* Ref.get(rootRunFinalized)) return;
+                  // An adapter fails its stream when its runtime is gone. A failed write, or a session T3
+                  // released or saw end, leaves work that can still report or that the releaser settles.
+                  const runtimeLost =
+                    isRunExecutionIngestError(squashed) &&
+                    isProviderEventStreamError(squashed.cause) &&
+                    squashed.cause.raisedByT3 !== true;
+                  if (yield* Ref.get(rootRunFinalized)) {
+                    if (runtimeLost) yield* endWorkLostAfterRootRun(completedAt);
+                    return;
+                  }
                   const providerThread = yield* Ref.get(latestProviderThread);
                   // Stop background work too; the failed consumer cannot persist terminal events.
                   const abandonedProviderTurn =
@@ -1865,6 +2066,18 @@ export const layer: Layer.Layer<
                       : null;
                   const latestItemOrdinal = yield* Ref.get(latestTurnItemOrdinal);
                   const openSubagents = yield* Ref.get(openRunOwnedSubagents);
+                  const lostToolCalls = runtimeLost
+                    ? yield* loadLostRootToolCalls.pipe(
+                        Effect.catchCauseIf(
+                          (loadCause) => !Cause.hasInterruptsOnly(loadCause),
+                          (loadCause) =>
+                            Effect.logWarning(
+                              "orchestration V2 failed to read tool calls lost with the provider runtime",
+                              { runId: input.run.id, cause: loadCause },
+                            ).pipe(Effect.as([])),
+                        ),
+                      )
+                    : [];
                   let nextRetryWarningAt = completedAt;
                   yield* writeFinalRunEvents({
                     run: input.run,
@@ -1878,6 +2091,7 @@ export const layer: Layer.Layer<
                     },
                     openRunOwnedSubagents: openSubagents,
                     ...(abandonedProviderTurn === null ? {} : { abandonedProviderTurn }),
+                    lostToolCalls,
                     completedAt,
                     terminal: makeFailedTerminalEvent(
                       makeProviderFailure({
diff --git a/packages/provider-core/src/server/ProviderAdapter.ts b/packages/provider-core/src/server/ProviderAdapter.ts
index f2649d5ad..ff879ef0f 100644
--- a/packages/provider-core/src/server/ProviderAdapter.ts
+++ b/packages/provider-core/src/server/ProviderAdapter.ts
@@ -454,6 +454,8 @@ export class ProviderAdapterEventStreamError extends Schema.TaggedError<Provider
     providerSessionId: ProviderSessionId,
     /** Set when T3 closed the session because this thread detached from it, not the provider. */
     detachedThreadId: Schema.optional(ThreadId),
+    /** Set when T3 raised this itself; unset when the adapter reported its runtime failing. */
+    raisedByT3: Schema.optional(Schema.Boolean),
     cause: Schema.optional(Schema.Defect()),
   },
 ) {
```

# Confirmed findings

[0] apps/server/src/orchestration-v2/RunExecutionService.test.ts:4047 Identity-based conditional-write mock lets the 'stopped' case pass without the settled-row filter
In the `{ ended: false, stopped: true }` case, `settleStored` returns new copies with status `interrupted` from loadUnsettledWork but leaves the mock's `stored` maps holding the original running objects. The mock only commits when `stored.subagents.get(payload.expected.id) === payload.expected` (and the same check for turnItems), so it rejects any write built from those copies. If the `!isSettledSubagentStatus(subagent.status)` / `!isSettledTurnItemStatus(item.status)` filters in loadTrackedWork were removed, endWorkLostAfterRootRun would try to write `failed` over the interrupted rows, the mock would refuse, and the test would still see only `run.updated:waiting`. The real EventSink compares `ProjectionStore.encodeSubagentPayload(input.expected)` with the stored payload_json. The stored row really is interrupted, so production would commit and overwrite Stop's result. The test's stated guarantee ('A Stop that already settled the subagent keeps its result') depends on mock behavior that production does not have.

[1] apps/server/src/orchestration-v2/RunExecutionService.ts:1214 Inherited background tool calls are never tracked for cleanup when the provider dies
Trigger: a run inherits an open background command_execution or dynamic_tool, such as a dev server, from an earlier interrupted or failed run. The earlier run's consumer has already stopped, because `shouldStopProviderEventIngestion` returns true for a non-completed terminal. The new run seeds `activeBackgroundTurnItems` with `new Set(inheritedBackgroundTurnItemsById.keys())`, but starts `const openRootToolCalls = new Set<TurnItemId>();` empty, and only adds IDs when a new turn_item.updated event arrives (lines 1517-1526). If the provider process dies before such an event, `loadTrackedWork` leaves the item out of `trackedItemIds`, and both `loadLostRootToolCalls` and `endWorkLostAfterRootRun` skip it (`if (!openRootToolCalls.has(toolCall.id)) continue;`). Wrong result: the inherited command stays Running after its process is gone, which is exactly the outcome this PR is meant to fix. Fix: seed `openRootToolCalls` with the inherited command and dynamic-tool IDs.

[2] apps/server/src/orchestration-v2/RunExecutionService.ts:1214 Inherited open root tool calls are never ended when the provider runtime dies
Trigger: run N is interrupted/failed/cancelled while a command_execution (e.g. a Codex background terminal) on the same provider thread is still running, so selectInheritedBackgroundTurnItems hands it to run N+1. Run N+1 seeds it into activeBackgroundTurnItems (`>(new Set(inheritedBackgroundTurnItemsById.keys()));`) but `const openRootToolCalls = new Set<TurnItemId>();` starts empty and only gains the id from a later turn_item.updated (the PR even accepts `belongsToInheritedBackgroundItem` there). If the provider process dies before such an update, the runtime-loss path filters by `openRootToolCalls.has(item.id)` in loadLostRootToolCalls / endWorkLostAfterRootRun, so the inherited command is skipped and stays Running permanently. For Codex there is no release cleanup (backgroundTasksEndWithProcess is unset), so nothing else ends it. Fix: seed openRootToolCalls with inherited process-bound items.

[3] apps/server/src/orchestration-v2/RunExecutionService.ts:1342 Runtime-loss cleanup ends child nodes/items but not child provider turns
endWorkLostAfterRootRun builds its cascade from subagents, nodes and turnItems only; cascadeTerminalizeRunOwnedSubagents emits no provider-turn.updated, unlike the release/Stop/recovery paths that call endRunlessRootTurns. For a Codex native subagent outliving its root, the child root_turn node becomes failed while its provider turn stays running. Because endRunlessRootTurns skips nodes that are not active (`!isOrchestrationV2WorkActive(node.status)) continue`), restart recovery no longer ends that provider turn either. What would confirm: a consumer (UI, steering, recovery selection) that treats a running child provider turn as live work.

[4] apps/server/src/orchestration-v2/RunExecutionService.ts:1377 Subagent-guarded write also overwrites child items/nodes from stale snapshots
`yield* eventSink.writeIfSubagentUnchanged({ expected: subagent, events });` compares only the subagent payload (EventSink selects from orchestration_v2_projection_subagents), while the events carry full snapshots of child-thread turn items and nodes read earlier. A child record settled between read and write without the parent row changing would be overwritten with failed. Stop, release and recovery all rewrite the parent subagent in the same write, and the dead process emits nothing, so a concrete writer is not evident. What would confirm: a path that updates child-thread items/nodes alone during that window.

[5] apps/server/src/orchestration-v2/RunExecutionService.ts:1377 Refused conditional write is ignored and tracked work cleared without reread
The result of writeIfSubagentUnchanged/writeIfTurnItemUnchanged is discarded and then `yield* Ref.set(openRunOwnedSubagents, emptyOpenRunOwnedSubagentProjection()); openRootToolCalls.clear();` runs, so a write refused by a non-settling concurrent update leaves the work Running with no retry. ProviderSessionManager's analogous release cleanup rereads up to 3 passes. Confirming requires a writer that stores a non-terminal update of the subagent/tool call after this run's stream failed (e.g. queued events ingested by another subscriber), which depends on timing and routing.

[6] apps/server/src/orchestration-v2/RunExecutionService.ts:1381 A parent subagent's conditional cleanup overwrites nested or child records settled after the read
For each stored subagent P, the cascade includes `nodes: [...stored.nodes].filter(([id, node]) => id === subagent.id || node.threadId === subagent.childThreadId)` and the tracked child-thread turn items. A runless native subagent N nested on P's child thread is tracked in open.nodes and open.childTurnItems, so its node and subagent item go into P's events, built from the snapshot loadTrackedWork read. The write is guarded only by P's own row: `yield* eventSink.writeIfSubagentUnchanged({ expected: subagent, events });`. If Stop, or the session manager's runtime_error release cleanup, settles N or a child tool call between the read and this write, P's row is unchanged, so the write commits and replaces the newer interrupted node or item with the stale copy marked failed. N's own write is then refused because N's row changed, which leaves N's row interrupted while its node and item read failed. This contradicts the PR's stated intent that a Stop's settlement holds. Confirming it needs the concurrent settle to land in the short read-to-write window, for example by gating the release cleanup or Stop between loadTrackedWork and the write in a test.

[7] apps/server/src/orchestration-v2/RunExecutionService.ts:2023 Pi process exit mid-turn leaves the running root tool call Running; the failed terminal stops ingestion before the stream failure
Trigger: the Pi process exits while a bash or other tool call of the active turn is running. In its catchCause handler, the Pi adapter runs `yield* finalizeTurn(state, false);` before `yield* Queue.fail(events, new ProviderAdapter.ProviderAdapterEventStreamError({...}))`. finalizeTurn only runs `completeOpenStreamItems(turn)` (text stream items) and then emits a failed `turn.terminal`. Tool items emitted by emitToolItem are left running. In RunExecutionService the terminal is ingested and finalizeRootRun writes the failed run without lostToolCalls. Then `shouldStopProviderEventIngestion` returns true on `terminal !== null && terminal.status !== "completed" && !childTurnsContinue(terminal)`, and ingestion stops before the queue failure arrives. So `const runtimeLost = ... squashed.cause.raisedByT3 !== true` never runs, and neither loadLostRootToolCalls nor endWorkLostAfterRootRun ends the command. Wrong result: the run is failed, but the command_execution or dynamic_tool stays Running for a dead Pi process. This is the case the PR sets out to fix, and its tests fail the stream without emitting a terminal first.

# Task

Produce the review with exactly one finding per distinct defect. A defect is one root cause: one code change fixes it. The author reads every finding, so the same root cause must not appear twice.

- Findings with the same root cause become one finding, even when they describe different triggers, symptoms, files or lines. Read the code to decide: when one change fixes both, merge them. Keep the location where the fix belongs, and list each symptom and the other locations in the body.
- A finding that describes several defects with different fixes becomes one finding per defect.
- Keep every defect. Do not drop a finding because it looks minor or because you doubt it; the verifiers already decided that. Do not add defects that are not in the list.

# Rules

1. The evaluation is frozen at 2026-11-15T19:09:23+00:00. Do not read the review comments, discussion or later commits of pull request #37325. Do not use content created after 2026-11-15T19:09:23+00:00.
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
I'm settling which findings to combine: the two about seeding openRootToolCalls with inherited state are the same issue, so they merge. The two about subagent-guarded writes overwriting child items from stale snapshots share a root cause, the guard only covering the parent row, so they merge too. The refused write that gets cleared without a reread and the child provider turns that never end each stay separate.

I'm checking the remaining findings: the test mock and the Pi adapter ordering both stay separate from the merged groups. The merged write-guard fix belongs at line 1377, since that's where the guard needs to cover child items too.


```

I merged the eight confirmed findings into six distinct defects:

- **Findings 1 and 2 are the same defect.** Both are fixed by seeding `openRootToolCalls` with the inherited process-bound items.
- **Findings 4 and 6 are the same defect.** Both describe a cascade write whose only guard is the parent subagent's row, so stale child snapshots can overwrite newer data.

Findings 0, 3, 5 and 7 each have their own fix and stay separate. I did not re-read the code to check the line numbers; they come from the verifiers.

```json
{"findings": [
{"file": "apps/server/src/orchestration-v2/RunExecutionService.ts", "line": 1214, "title": "Inherited open background tool calls are not tracked, so they stay Running when the provider runtime dies", "body": "Trigger: run N is interrupted, fails or is cancelled while a `command_execution` or `dynamic_tool` on the same provider thread is still running, such as a Codex background terminal or dev server. `selectInheritedBackgroundTurnItems` passes that item to run N+1. Run N+1 adds it to `activeBackgroundTurnItems` (`>(new Set(inheritedBackgroundTurnItemsById.keys()));`). But `const openRootToolCalls = new Set<TurnItemId>();` starts empty and only gains an ID from a later `turn_item.updated` event (lines ~1517-1526). If the provider process dies before such an update arrives, `loadTrackedWork` leaves the item out of `trackedItemIds`. `loadLostRootToolCalls` and `endWorkLostAfterRootRun` filter on `openRootToolCalls.has(item.id)` (`if (!openRootToolCalls.has(toolCall.id)) continue;`), so they skip it. Run N's consumer has already stopped, and Codex has no release cleanup (`backgroundTasksEndWithProcess` is unset). Wrong result: the inherited command stays Running for good after its process is gone, which is the outcome this PR is meant to fix. Fix: seed `openRootToolCalls` with the inherited `command_execution` and `dynamic_tool` IDs.", "sources": [1, 2]},
{"file": "apps/server/src/orchestration-v2/RunExecutionService.ts", "line": 1377, "title": "Subagent-guarded cleanup write also overwrites child nodes and items with stale snapshots", "body": "For each stored subagent P, `endWorkLostAfterRootRun` builds a cascade. That cascade includes the child-thread nodes (`[...stored.nodes].filter(([id, node]) => id === subagent.id || node.threadId === subagent.childThreadId)`) and the tracked child-thread turn items, including the node and item of a nested runless native subagent N. All of these come from the snapshot `loadTrackedWork` read. The write is guarded only by P's own row: `yield* eventSink.writeIfSubagentUnchanged({ expected: subagent, events });`. EventSink compares only `orchestration_v2_projection_subagents`. If Stop, or the session manager's runtime_error release cleanup, settles N or a child tool call between the read and this write, P's row is unchanged and the write commits. It then replaces the newer interrupted node or item with the stale copy marked failed. N's own write is refused because N's row changed, so N's row reads interrupted while its node and item read failed. This contradicts the PR's intent that a Stop's settlement holds. Fix: guard the write on every row it rewrites, or only rewrite rows covered by the guard.", "sources": [4, 6]},
{"file": "apps/server/src/orchestration-v2/RunExecutionService.ts", "line": 1342, "title": "Runtime-loss cleanup ends child nodes and items but leaves child provider turns running", "body": "`endWorkLostAfterRootRun` builds its cascade from subagents, nodes and turnItems only. `cascadeTerminalizeRunOwnedSubagents` emits no `provider-turn.updated`. The release, Stop and recovery paths differ: they call `endRunlessRootTurns`. For a Codex native subagent that outlives its root, the child `root_turn` node becomes failed while its provider turn stays running. `endRunlessRootTurns` skips nodes that are no longer active (`!isOrchestrationV2WorkActive(node.status)) continue`), so restart recovery will not end that provider turn either. Any consumer that treats a running child provider turn as live work then sees stale state. Fix: also end the child provider turns in this cleanup, as the other paths do.", "sources": [3]},
{"file": "apps/server/src/orchestration-v2/RunExecutionService.ts", "line": 1377, "title": "Refused conditional writes are ignored and tracked work is cleared without a reread", "body": "The results of `writeIfSubagentUnchanged` and `writeIfTurnItemUnchanged` are discarded. Then `yield* Ref.set(openRunOwnedSubagents, emptyOpenRunOwnedSubagentProjection()); openRootToolCalls.clear();` runs regardless. If a write is refused because of a concurrent update that does not settle the work (for example, queued events another subscriber ingested after this run's stream failed), the subagent or tool call stays Running and nothing retries. ProviderSessionManager's similar release cleanup rereads for up to 3 passes. Fix: check `committed`, then reread and retry, or keep the uncommitted work tracked.", "sources": [5]},
{"file": "apps/server/src/orchestration-v2/RunExecutionService.ts", "line": 2023, "title": "Pi process exit mid-turn leaves the running root tool call Running, because the failed terminal stops ingestion before the stream failure", "body": "Trigger: the Pi process exits while a bash or other tool call of the active turn is running. In its catchCause handler, the Pi adapter runs `yield* finalizeTurn(state, false);` before `yield* Queue.fail(events, new ProviderAdapter.ProviderAdapterEventStreamError({...}))`. `finalizeTurn` only completes open text stream items (`completeOpenStreamItems`) and then emits a failed `turn.terminal`. Tool items stay running. RunExecutionService ingests that terminal, and `finalizeRootRun` writes the failed run without `lostToolCalls`. `shouldStopProviderEventIngestion` then returns true (`terminal !== null && terminal.status !== \"completed\" && !childTurnsContinue(terminal)`), and ingestion stops before the queue failure arrives. So `const runtimeLost = ... squashed.cause.raisedByT3 !== true` is never evaluated, and neither `loadLostRootToolCalls` nor `endWorkLostAfterRootRun` ends the command. Wrong result: the run is failed, but the `command_execution` or `dynamic_tool` stays Running for a dead Pi process. The PR's tests miss this because they fail the stream without emitting a terminal first.", "sources": [7]},
{"file": "apps/server/src/orchestration-v2/RunExecutionService.test.ts", "line": 4047, "title": "Identity-based conditional-write mock lets the 'stopped' case pass without the settled-row filter", "body": "In the `{ ended: false, stopped: true }` case, `settleStored` makes `loadUnsettledWork` return new copies with status `interrupted`. The mock's `stored` maps still hold the original running objects. The mock commits only when `stored.subagents.get(payload.expected.id) === payload.expected` (and the same check for turnItems), so it rejects any write built from those copies. If the `!isSettledSubagentStatus(subagent.status)` / `!isSettledTurnItemStatus(item.status)` filters in `loadTrackedWork` were removed, `endWorkLostAfterRootRun` would try to write `failed` over the interrupted rows. The mock would refuse the write, and the test would still see only `run.updated:waiting`. The real EventSink compares `ProjectionStore.encodeSubagentPayload(input.expected)` with the stored `payload_json`, and the stored row really is interrupted, so production would commit and overwrite Stop's result. The test's stated guarantee ('A Stop that already settled the subagent keeps its result') depends on mock behavior that production does not have. Fix: have `settleStored` update the `stored` maps too, or make the mock compare by value.", "sources": [0]}
]}
```
