// apps/server/src/orchestration-v2/RestartBackgroundNote.repro.test.ts
import { assert, it } from "@effect/vitest";
import { NodeId, RunAttemptId, RunId, type OrchestrationV2Run } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { continuationStartRetryDelayMs } from "./RestartBackgroundNote.ts";

it("does not restart a continuation whose Codex turn/start failed after Codex may have taken it", () => {
  const cut = { id: RunId.make("run:cut"), status: "cancelled" } as unknown as OrchestrationV2Run;
  // RunExecutionService interrupts ingestion when turn/start fails, so no provider turn is
  // recorded even though Codex already started the native turn.
  const continuation = {
    id: RunId.make("run:continuation"),
    status: "failed",
    rootNodeId: NodeId.make("node:continuation"),
    activeAttemptId: RunAttemptId.make("attempt:continuation"),
    restartContinuationOfRunId: cut.id,
  } as unknown as OrchestrationV2Run;
  const delay = continuationStartRetryDelayMs(continuation, {
    runs: [cut, continuation],
    providerTurns: [],
    turnItems: [
      {
        id: "error:continuation",
        type: "error",
        status: "failed",
        runId: continuation.id,
        nodeId: continuation.rootNodeId,
        ordinal: 1,
        updatedAt: DateTime.makeUnsafe("2026-11-17T21:22:00.000Z"),
        failure: {
          class: "provider_error",
          message: "Codex request turn/start timed out.",
          code: null,
          retryable: null,
        },
      },
    ] as never,
  });
  assert.isUndefined(delay);
});

