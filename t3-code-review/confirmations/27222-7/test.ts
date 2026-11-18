// apps/server/src/orchestration-v2/RestartContinuationRetryChain.test.ts
import { assert, it } from "@effect/vitest";
import {
  MessageId,
  ProjectId,
  ProviderDriverKind,
  ProviderInstanceId,
  ProviderSessionId,
  ProviderThreadId,
  ProviderTurnId,
  RunAttemptId,
  RunId,
  ThreadId,
  type OrchestrationV2Command,
  type OrchestrationV2Run,
  type OrchestrationV2ThreadProjection,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as ServerSettings from "../serverSettings.ts";
import { continueRestartedRun } from "./RestartContinuation.ts";
import { continuationStartRetryDelayMs } from "./RestartBackgroundNote.ts";
import * as ThreadManagementService from "./ThreadManagementService.ts";

const threadId = ThreadId.make("thread:restart");
const instanceId = ProviderInstanceId.make("codex");
const driver = ProviderDriverKind.make("codex");
const providerThreadId = ProviderThreadId.make("provider-thread:restart");
const sessionId = ProviderSessionId.make("session:restart");
const now = DateTime.makeUnsafe("2026-10-03T12:00:00.000Z");
const minutesAgo = (minutes: number) => DateTime.subtract(now, { minutes });

const run = (id: string, ordinal: number, extra: Record<string, unknown>) => ({
  id: RunId.make(id),
  ordinal,
  providerInstanceId: instanceId,
  modelSelection: { instanceId, model: "gpt-6" },
  providerThreadId,
  activeAttemptId: RunAttemptId.make(`attempt:${id}`),
  userMessageId: MessageId.make(`message:${id}`),
  ...extra,
});

it.effect("retries a continuation a second time when the cut run was itself a continuation", () =>
  Effect.gen(function* () {
    // X continued W after an earlier restart, then a second restart cut X mid-turn.
    const cutContinuation = run("run:x", 1, {
      status: "cancelled",
      requestedAt: minutesAgo(4),
      completedAt: minutesAgo(3.5),
      restartContinuationOfRunId: RunId.make("run:w"),
    });
    const firstStart = run("run:c1", 2, {
      status: "failed",
      requestedAt: minutesAgo(3),
      completedAt: minutesAgo(2),
      restartContinuationOfRunId: cutContinuation.id,
    });
    const retriedStart = run("run:c2", 3, {
      status: "failed",
      requestedAt: minutesAgo(1),
      completedAt: now,
      restartContinuationOfRunId: firstStart.id,
    });
    const projection = {
      thread: {
        id: threadId,
        projectId: ProjectId.make("restart-project"),
        providerInstanceId: instanceId,
        archivedAt: null,
        deletedAt: null,
        lineage: { parentThreadId: null, relationshipToParent: null },
        forkedFrom: null,
      },
      runs: [cutContinuation, firstStart, retriedStart],
      providerThreads: [
        {
          id: providerThreadId,
          appThreadId: threadId,
          ownerNodeId: null,
          driver,
          providerInstanceId: instanceId,
          providerSessionId: sessionId,
          nativeThreadRef: { driver, nativeId: "native-thread", strength: "strong" },
          status: "active",
        },
      ],
      providerSessions: [
        { id: sessionId, driver, providerInstanceId: instanceId, status: "running" },
      ],
      providerTurns: [
        {
          id: ProviderTurnId.make("turn:x"),
          providerThreadId,
          runAttemptId: cutContinuation.activeAttemptId,
          status: "cancelled",
        },
      ],
      runtimeRequests: [],
      attempts: [],
      nodes: [],
      subagents: [],
      messages: [],
      turnItems: [],
    } as unknown as OrchestrationV2ThreadProjection;

    // The orchestrator schedules the documented second retry (1 minute, then 3 minutes).
    assert.equal(
      continuationStartRetryDelayMs(retriedStart as unknown as OrchestrationV2Run, projection),
      180_000,
    );

    const dispatches: Array<Extract<OrchestrationV2Command, { type: "message.dispatch" }>> = [];
    yield* continueRestartedRun({ threadId, sourceRunId: retriedStart.id }).pipe(
      Effect.provide(
        Layer.merge(
          Layer.mock(ThreadManagementService.ThreadManagementService)({
            getThreadRecords: () => Effect.succeed(projection),
            recoverDelegatedTask: () => Effect.void,
            dispatch: (command) => {
              if (command.type === "message.dispatch") dispatches.push(command);
              return Effect.succeed({} as never);
            },
          }),
          ServerSettings.layerTest({ continueThreadsAfterServerUpdate: true }),
        ),
      ),
    );
    assert.deepEqual(
      dispatches.map((command) => command.restartContinuationOfRunId),
      [retriedStart.id],
    );
  }),
);

