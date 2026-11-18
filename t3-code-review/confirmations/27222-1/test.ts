// apps/server/src/orchestration-v2/runtimeLayer.test.ts
  it.effect("starts a user's message sent during a continuation retry's backoff", () =>
    Effect.gen(function* () {
      const orchestrator = yield* Orchestrator.OrchestratorV2;
      const eventSink = yield* EventSink.EventSinkV2;
      const worker = yield* EffectWorker.OrchestrationEffectWorkerV2;
      const outbox = yield* EffectOutbox.EffectOutboxV2;
      const threadId = ThreadId.make("runtime-layer-continuation-retry-backoff-blocks");
      const messageId = (key: string) => MessageId.make(`${threadId}:${key}`);
      yield* orchestrator.dispatch({
        type: "thread.create",
        createdBy: "user",
        creationSource: "web",
        commandId: CommandId.make(`${threadId}:create`),
        threadId,
        projectId: ProjectId.make(`${threadId}:project`),
        title: "Continuation retry backoff",
        modelSelection,
        runtimeMode: "full-access",
        interactionMode: "default",
        branch: null,
        worktreePath: process.cwd(),
      });
      const runFor = (key: string) =>
        Effect.map(orchestrator.getThreadProjection(threadId), ({ runs }) =>
          runs.find((candidate) => candidate.userMessageId === messageId(key)),
        );
      yield* orchestrator.dispatch({
        type: "message.dispatch",
        createdBy: "user",
        creationSource: "web",
        commandId: CommandId.make(`${threadId}:message:cut`),
        threadId,
        messageId: messageId("cut"),
        text: "Work that the restart cut",
        attachments: [],
        modelSelection,
        dispatchMode: { type: "start_immediately" },
      });
      const cut = (yield* runFor("cut"))!;
      const start = yield* DateTime.now;
      yield* eventSink.write({
        events: [
          {
            id: EventId.make(`${threadId}:cut:cancelled`),
            type: "run.updated",
            threadId,
            runId: cut.id,
            providerInstanceId: cut.providerInstanceId,
            occurredAt: start,
            payload: { ...cut, status: "cancelled", startedAt: start, completedAt: start },
          },
        ],
      });
      yield* orchestrator.dispatch({
        type: "message.dispatch",
        createdBy: "agent",
        creationSource: "server",
        commandId: CommandId.make(`${threadId}:message:continuation`),
        threadId,
        messageId: messageId("continuation"),
        text: "Continue where you left off.",
        attachments: [],
        modelSelection,
        dispatchMode: { type: "start_immediately" },
        restartContinuationOfRunId: cut.id,
      });
      yield* orchestrator.dispatch({
        type: "message.dispatch",
        createdBy: "user",
        creationSource: "web",
        commandId: CommandId.make(`${threadId}:message:queued`),
        threadId,
        messageId: messageId("queued"),
        text: "Queued behind the continuation",
        attachments: [],
        modelSelection,
        dispatchMode: { type: "queue_after_active" },
      });
      const continuation = (yield* runFor("continuation"))!;
      assert.isNotNull(continuation.rootNodeId);
      const queued = (yield* runFor("queued"))!;
      // The failure holds the queue after the reactor scheduled the retry.
      const retryScheduled = yield* eventSink
        .stream({ threadId, afterSequence: yield* orchestrator.getThreadEventSequence(threadId) })
        .pipe(
          Stream.filter(
            (stored) =>
              stored.event.type === "run.updated" &&
              stored.event.payload.id === queued.id &&
              stored.event.payload.queueHeld === true,
          ),
          Stream.runHead,
          Effect.forkScoped,
        );
      yield* Effect.yieldNow;
      const now = yield* DateTime.now;
      yield* eventSink.write({
        events: [
          {
            id: EventId.make(`${threadId}:continuation:error`),
            type: "turn-item.updated",
            threadId,
            runId: continuation.id,
            nodeId: continuation.rootNodeId,
            providerInstanceId: continuation.providerInstanceId,
            occurredAt: now,
            payload: {
              id: TurnItemId.make(`${threadId}:continuation:error`),
              type: "error",
              threadId,
              runId: continuation.id,
              nodeId: continuation.rootNodeId,
              providerThreadId: continuation.providerThreadId,
              providerTurnId: null,
              nativeItemRef: null,
              parentItemId: null,
              ordinal: 2,
              status: "failed",
              title: "Provider failure",
              startedAt: now,
              completedAt: now,
              updatedAt: now,
              failure: {
                class: "provider_error",
                message: "Claude timed out while registering its MCP tools.",
                code: null,
                retryable: null,
              },
            },
          },
          {
            id: EventId.make(`${threadId}:continuation:failed`),
            type: "run.updated",
            threadId,
            runId: continuation.id,
            providerInstanceId: continuation.providerInstanceId,
            occurredAt: now,
            payload: { ...continuation, status: "failed", startedAt: now, completedAt: now },
          },
        ],
      });
      yield* Fiber.join(retryScheduled);
      yield* worker.drain();
      const retry = yield* outbox.get(`effect:restart-continuation:${continuation.id}`);
      assert.isTrue(Option.isSome(retry) && retry.value.status === "pending");

      // The user speaks up during the retry's 60 s backoff.
      const userCommandId = CommandId.make(`${threadId}:message:user`);
      yield* orchestrator.dispatch({
        type: "message.dispatch",
        createdBy: "user",
        creationSource: "web",
        commandId: userCommandId,
        threadId,
        messageId: messageId("user"),
        text: "Do this now",
        attachments: [],
        modelSelection,
        dispatchMode: { type: "start_immediately" },
      });
      assert.equal((yield* runFor("user"))!.status, "starting");
      yield* worker.drain();
      const turnStart = (yield* outbox.listByCommandId(userCommandId)).find(
        (effect) => effect.request.type === "provider-turn.start",
      );
      assert.isDefined(turnStart);
      assert.isAbove(
        turnStart.attemptCount,
        0,
        "the user's turn starts without waiting out the continuation retry's backoff",
      );
    }),
  );
