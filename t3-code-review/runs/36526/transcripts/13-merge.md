# Session 13: merge

Model: anthropic/claude-opus-5-5 (high). Time: 1.0 min. Tokens: 14 input, 100718 cached, 6046 output.

## Prompt

````markdown
You prepare the final review of pull request #36526 in pingdotgg/t3code ("feat(server): resume stopped provider threads natively"). Several verifiers each checked a few candidates and confirmed the findings below. Because they worked separately, one defect can appear more than once, and one finding can describe more than one defect.

# Repository

The working directory is pingdotgg/t3code at commit 481b333c28fa8c3ccc29344b111609d3045ad1bb, the head of this pull request. The branch `main` is at 5e18314b88369981fb6cde7ebc51c0c76ff31d2d. The changes under review are `git diff main...HEAD`, shown under "Diff" below. You can read any file and use `rg`. Do not edit files.

# Diff

```diff
diff --git a/apps/mobile/src/features/threads/resume-thread.ts b/apps/mobile/src/features/threads/resume-thread.ts
index e11242386..94bed891d 100644
--- a/apps/mobile/src/features/threads/resume-thread.ts
+++ b/apps/mobile/src/features/threads/resume-thread.ts
@@ -69,7 +69,7 @@ export async function resumeThread<E>(input: {
         message: {
           messageId: input.messageId,
           role: "user",
-          text: "Continue where you left off.",
+          text: "",
           attachments: [],
         },
         runtimeMode,
diff --git a/apps/server/src/orchestration-v2/Adapters/ClaudeAdapterV2.test.ts b/apps/server/src/orchestration-v2/Adapters/ClaudeAdapterV2.test.ts
index 894c8af44..5bf7728ff 100644
--- a/apps/server/src/orchestration-v2/Adapters/ClaudeAdapterV2.test.ts
+++ b/apps/server/src/orchestration-v2/Adapters/ClaudeAdapterV2.test.ts
@@ -267,6 +267,69 @@ function makeClaudeTestTurnInput(input: {
   };
 }
 
+describe("ClaudeAdapterV2 native resume history", () => {
+  const entry = (uuid: string, type: string, content: unknown) => ({
+    uuid,
+    type,
+    message: { content },
+  });
+  const prompt = entry("prompt", "user", "Run the task");
+  const completed = entry("completed-tool", "user", [
+    { type: "tool_result", tool_use_id: "done", content: "Saved", is_error: false },
+  ]);
+  const call = entry("call", "assistant", [
+    { type: "tool_use", id: "pending", name: "Bash", input: {} },
+  ]);
+  const interrupted = entry("stopped-tool", "user", [
+    {
+      type: "tool_result",
+      tool_use_id: "pending",
+      content: "The user doesn't want to proceed with this tool use. STOP",
+      is_error: true,
+    },
+  ]);
+  it.each([
+    {
+      name: "an interrupted reply",
+      messages: [
+        prompt,
+        entry("reply", "assistant", "Partial response"),
+        entry("stop", "user", [{ type: "text", text: "[Request interrupted by user]" }]),
+      ],
+      head: "reply",
+    },
+    {
+      name: "an interrupted tool after completed work",
+      messages: [
+        prompt,
+        completed,
+        call,
+        interrupted,
+        entry("stop", "user", "[Request interrupted by user for tool use]"),
+      ],
+      head: "call",
+    },
+    {
+      name: "an interrupted request before any reply",
+      messages: [prompt, entry("stop", "user", "[Request interrupted by user]")],
+      head: "prompt",
+    },
+    {
+      name: "completed tool results",
+      messages: [prompt, completed, entry("stop", "user", "[Request interrupted by user]")],
+      head: "completed-tool",
+    },
+    { name: "an explicit refusal", messages: [prompt, call, interrupted], head: undefined },
+    {
+      name: "ordinary conversation text",
+      messages: [prompt, entry("reply", "assistant", "Continue where you left off.")],
+      head: undefined,
+    },
+  ])("selects the native history head for $name", ({ messages, head }) => {
+    assert.equal(ClaudeAdapterV2.claudeResumeSessionAt(messages), head);
+  });
+});
+
 describe("ClaudeAdapterV2 runtime query policy", () => {
   it.each([
     "-- --thinking-display omitted",
@@ -3678,6 +3741,51 @@ describe("ClaudeAdapterV2 background wake turns", () => {
     });
   const makeWakeHarness = makeWakeHarnessWithOptions();
 
+  it.effect("resumes a stopped query with empty SDK content and a fresh native process", () =>
+    Effect.gen(function* () {
+      const harness = yield* makeWakeHarnessWithOptions({
+        freshQueueOnReopen: true,
+        close: (queue) => Queue.shutdown(queue),
+      });
+      const input = makeClaudeTestTurnInput({
+        threadId: harness.threadId,
+        providerThread: harness.providerThread,
+        now: DateTime.makeUnsafe(0),
+        attemptId: RunAttemptId.make("native-resume"),
+        text: "Initial task",
+        attachments: [],
+        providerTurnOrdinal: 1,
+      });
+      yield* harness.runtime.startTurn(input);
+      yield* harness.offerAndWait(turnOneResult);
+      yield* Queue.take(harness.terminalReceipts);
+      const { message, ...turn } = input;
+      yield* harness.runtime.resumeTurn!({
+        ...turn,
+        providerTurnOrdinal: 2,
+        messageId: message.messageId,
+      });
+      assert.equal(harness.processQueues.length, 2);
+      assert.equal(
+        harness.getOpenedOptions()?.resume,
+        harness.providerThread.nativeThreadRef?.nativeId,
+      );
+      assert.deepEqual(harness.offeredMessages.at(-1)?.message.content, []);
+      yield* harness.offerAndWait(turnOneResult);
+      yield* Queue.take(harness.terminalReceipts);
+    }).pipe(
+      Effect.scoped,
+      Effect.provide(
+        Layer.mergeAll(
+          IdAllocator.layer,
+          McpProviderSessions.layer,
+          NodeServices.layer,
+          NodeCrypto.layer,
+        ),
+      ),
+    ),
+  );
+
   it.effect("resumes the session a /clear selected after the Claude process is replaced", () =>
     Effect.gen(function* () {
       const harness = yield* makeWakeHarnessWithOptions({
diff --git a/apps/server/src/orchestration-v2/Adapters/ClaudeAdapterV2.ts b/apps/server/src/orchestration-v2/Adapters/ClaudeAdapterV2.ts
index 16a697a7e..7d294efca 100644
--- a/apps/server/src/orchestration-v2/Adapters/ClaudeAdapterV2.ts
+++ b/apps/server/src/orchestration-v2/Adapters/ClaudeAdapterV2.ts
@@ -608,6 +608,7 @@ export type ClaudeAgentSdkQueryOptions = Omit<
 } & ClaudeAgentSdkThreadIdentity;
 
 export interface ClaudeAgentSdkQueryOpenInput {
+  readonly resume?: true;
   readonly options: ClaudeAgentSdkQueryOptions;
   readonly threadId: ThreadId;
   readonly providerSessionId: OrchestrationV2ProviderSession["id"];
@@ -1181,6 +1182,67 @@ const decodeClaudeHistoryFork = Schema.decodeUnknownEffect(
   ),
 );
 
+const decodeClaudeHistoryMessages = Schema.decodeUnknownEffect(
+  Schema.fromJsonString(
+    Schema.Array(
+      Schema.Struct({
+        type: Schema.String,
+        uuid: Schema.String,
+        message: Schema.Struct({ content: Schema.Unknown }),
+      }),
+    ),
+  ),
+);
+
+// Claude's interactive reply-on-resume removes native abort rows before querying the saved history.
+export function claudeResumeSessionAt(
+  messages: ReadonlyArray<{
+    readonly type: string;
+    readonly uuid: string;
+    readonly message: { readonly content: unknown };
+  }>,
+): string | undefined {
+  let end = messages.length;
+  let toolInterrupted = false;
+  while (end > 0) {
+    const message = messages[end - 1]!;
+    const content = message.message.content;
+    const blocks = typeof content === "string" ? [{ type: "text", text: content }] : content;
+    if (message.type !== "user" || !Array.isArray(blocks) || blocks.length === 0) break;
+    const stop = blocks.every(
+      (block: unknown) =>
+        Predicate.isObject(block) &&
+        block.type === "text" &&
+        (block.text === "[Request interrupted by user]" ||
+          block.text === "[Request interrupted by user for tool use]"),
+    );
+    if (stop) {
+      toolInterrupted ||= blocks.some(
+        (block: unknown) =>
+          Predicate.isObject(block) && block.text === "[Request interrupted by user for tool use]",
+      );
+      end--;
+      continue;
+    }
+    if (
+      toolInterrupted &&
+      blocks.every(
+        (block: unknown) =>
+          Predicate.isObject(block) &&
+          block.type === "tool_result" &&
+          block.is_error === true &&
+          typeof block.content === "string" &&
+          block.content.startsWith("The user doesn't want to proceed with this tool use."),
+      )
+    ) {
+      end--;
+      continue;
+    }
+    break;
+  }
+  return end === messages.length ? undefined : messages[end - 1]?.uuid;
+}
+
 const claudeConfigDirOf = (
   path: Path.Path,
   environment: NodeJS.ProcessEnv,
@@ -1190,7 +1252,7 @@ const claudeConfigDirOf = (
 // The SDK reads CLAUDE_CONFIG_DIR from process.env. Isolate custom homes in a
 // worker so concurrent providers keep the server's environment.
 const runClaudeWorker = Effect.fn("runClaudeWorker")(function* (input: {
-  readonly method: "forkSession";
+  readonly method: "forkSession" | "getSessionMessages";
   readonly sessionId: string;
   readonly options?: ForkSessionOptions;
   readonly environment: NodeJS.ProcessEnv;
@@ -1318,10 +1380,36 @@ export const layerQueryRunner: Layer.Layer<
           // Send MCP credentials over stdin to keep them out of SDK argv and inherited command environments.
           const { mcpServers, ...sdkOptions } = input.options;
           // Jobs the agent starts inherit the thread, so port discovery can attribute their servers.
+          let resumeSessionAt = sdkOptions.resumeSessionAt;
+          if (input.resume && sdkOptions.resume !== undefined) {
+            const messages = yield* runClaudeWorker({
+              method: "getSessionMessages",
+              sessionId: sdkOptions.resume,
+              options: sdkOptions.cwd === undefined ? {} : { dir: sdkOptions.cwd },
+              environment: sdkOptions.env ?? hostEnvironment,
+            }).pipe(
+              Effect.flatMap(decodeClaudeHistoryMessages),
+              Effect.mapError((cause) => queryRunnerError(cause, "getSessionMessages")),
+              Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
+              Effect.provideService(Path.Path, path),
+            );
+            const boundary =
+              resumeSessionAt === undefined
+                ? messages.length
+                : messages.findIndex((message) => message.uuid === resumeSessionAt) + 1;
+            resumeSessionAt = claudeResumeSessionAt(messages.slice(0, boundary)) ?? resumeSessionAt;
+          }
           const queryOptions = {
             ...sdkOptions,
+            ...(resumeSessionAt === undefined ? {} : { resumeSessionAt }),
             env: {
               ...(sdkOptions.env ?? hostEnvironment),
+              ...(input.resume
+                ? {
+                    CLAUDE_CODE_RESUME_INTERRUPTED_TURN: "1",
+                    CLAUDE_CODE_RESUME_REASON: "user_resume",
+                  }
+                : {}),
               [PortScanner.AGENT_THREAD_ENV]: input.threadId,
             },
           };
@@ -12032,6 +12120,7 @@ export const makeClaudeAdapterV2 = Effect.fn("makeClaudeAdapterV2")(function* (
             return existing;
           }
           if (
+            !turnInput.resume &&
             existing !== null &&
             existing.nativeThreadId === nativeThreadId &&
             existing.queryPolicyKey === queryPolicyKey &&
@@ -12044,6 +12133,7 @@ export const makeClaudeAdapterV2 = Effect.fn("makeClaudeAdapterV2")(function* (
             yield* applySelectionLive(existing, compiledSelection);
           }
           if (
+            !turnInput.resume &&
             existing !== null &&
             existing.nativeThreadId === nativeThreadId &&
             existing.queryPolicyKey === queryPolicyKey &&
@@ -12168,6 +12258,7 @@ export const makeClaudeAdapterV2 = Effect.fn("makeClaudeAdapterV2")(function* (
             threadId: turnInput.threadId,
             providerSessionId: input.providerSessionId,
             options: queryOptions,
+            ...(turnInput.resume ? { resume: true } : {}),
           });
           // The SDK spawns the CLI per turn, so only the open waits for a provider update.
           const querySession = yield* (
@@ -12401,22 +12492,29 @@ export const makeClaudeAdapterV2 = Effect.fn("makeClaudeAdapterV2")(function* (
             const userMessage =
               promptUuid === null
                 ? null
-                : yield* makeClaudeUserMessageWithAttachments({
-                    text: applyClaudePromptEffortPrefix(
-                      turnInput.message.text,
-                      compileClaudeModelSelection(turnInput.modelSelection, modelCatalog)
-                        .promptEffort,
-                    ),
-                    attachments: turnInput.message.attachments,
-                    attachmentsDir,
-                    fileSystem,
-                    pdfReservation,
-                    skills: yield* userInvocableSkills(turnInput.runtimePolicy.cwd),
-                    uuid: promptUuid,
-                  }).pipe(
-                    Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
-                    Effect.provideService(Path.Path, path),
-                  );
+                : turnInput.resume
+                  ? {
+                      type: "user" as const,
+                      message: { role: "user" as const, content: [] },
+                      parent_tool_use_id: null,
+                      uuid: promptUuid,
+                    }
+                  : yield* makeClaudeUserMessageWithAttachments({
+                      text: applyClaudePromptEffortPrefix(
+                        turnInput.message.text,
+                        compileClaudeModelSelection(turnInput.modelSelection, modelCatalog)
+                          .promptEffort,
+                      ),
+                      attachments: turnInput.message.attachments,
+                      attachmentsDir,
+                      fileSystem,
+                      pdfReservation,
+                      skills: yield* userInvocableSkills(turnInput.runtimePolicy.cwd),
+                      uuid: promptUuid,
+                    }).pipe(
+                      Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
+                      Effect.provideService(Path.Path, path),
+                    );
             const querySession = yield* openQuery(turnInput, nativeThreadId);
             const autoCompactWindow = yield* resolveAutoCompactWindow(
               querySession.settingsCwd,
@@ -12472,7 +12570,10 @@ export const makeClaudeAdapterV2 = Effect.fn("makeClaudeAdapterV2")(function* (
               subagentsByTaskId: new Map(),
               subagentsByToolUseId: new Map(),
               promptUuid,
-              promptEcho: isClaudeProviderContinuationTurn(turnInput) ? "confirmed" : "pending",
+              promptEcho:
+                isClaudeProviderContinuationTurn(turnInput) || turnInput.resume
+                  ? "confirmed"
+                  : "pending",
               promptStarted: false,
               nativeWakeStarted: false,
               gatedFramesBeforeEcho: 0,
@@ -13218,6 +13319,7 @@ export const makeClaudeAdapterV2 = Effect.fn("makeClaudeAdapterV2")(function* (
                 ),
               ),
           ),
+          resumeTurn: (input) => startTurn(ProviderAdapter.resumeTurnInput(input)),
           startTurn,
           compactThread: (turnInput) =>
             startTurn({
diff --git a/apps/server/src/orchestration-v2/Adapters/CodexAdapterV2.test.ts b/apps/server/src/orchestration-v2/Adapters/CodexAdapterV2.test.ts
index bba467dee..0505e4faf 100644
--- a/apps/server/src/orchestration-v2/Adapters/CodexAdapterV2.test.ts
+++ b/apps/server/src/orchestration-v2/Adapters/CodexAdapterV2.test.ts
@@ -1473,6 +1473,81 @@ describe("CodexAdapterV2 post-settle continuation", () => {
       };
     });
 
+  it.effect.each(["native", "ordinary"] as const)(
+    "resumes Codex without a prompt only for an existing conversation (%s)",
+    (mode) =>
+      Effect.gen(function* () {
+        const nativeThreadId = `resume-${mode}`;
+        const nativeTurnId = `resume-turn-${mode}`;
+        const preamble = codexReplayPreamble({
+          nativeThreadId,
+          nativeTurnId,
+          prompt: "Hello",
+        });
+        const harness = yield* makeCodexReplayHarness(
+          makeCodexReplayTranscript({
+            scenario: `manual-resume-${mode}`,
+            entries: [
+              ...preamble.map((entry) =>
+                mode === "native" &&
+                entry.type === "expect_outbound" &&
+                Predicate.isObject(entry.frame) &&
+                Predicate.isObject(entry.frame.params) &&
+                entry.frame.method === "turn/start"
+                  ? {
+                      ...entry,
+                      frame: {
+                        ...entry.frame,
+                        params: {
+                          ...entry.frame.params,
+                          input: [],
+                        },
+                      },
+                    }
+                  : entry,
+              ),
+              {
+                type: "emit_inbound",
+                frame: {
+                  method: "turn/completed",
+                  params: {
+                    threadId: nativeThreadId,
+                    turn: makeCodexReplayTurn({ id: nativeTurnId, status: "completed" }),
+                  },
+                },
+              },
+            ],
+          }),
+        );
+        const input = {
+          ...makeCodexTestTurnInput({
+            threadId: harness.threadId,
+            providerThread: harness.providerThread,
+            now: yield* DateTime.now,
+            attemptId: RunAttemptId.make(`resume-${mode}`),
+            text: "Hello",
+          }),
+          nativeThreadHasTurns: true,
+        };
+        const { message, ...resumeInput } = input;
+        if (mode === "native")
+          yield* harness.runtime.resumeTurn!({ ...resumeInput, messageId: message.messageId });
+        else yield* harness.runtime.startTurn(input);
+        yield* harness.firstTerminal;
+        assert.equal(harness.terminalEvents()[0]?.status, "completed");
+      }).pipe(
+        Effect.scoped,
+        Effect.provide(
+          Layer.mergeAll(
+            IdAllocator.layer,
+            McpProviderSessions.layer,
+            NodeServices.layer,
+            NodeCrypto.layer,
+          ),
+        ),
+      ),
+  );
+
   it.effect("keeps native image views available to the clients", () =>
     Effect.gen(function* () {
       const nativeThreadId = "image-view-thread";
diff --git a/apps/server/src/orchestration-v2/Adapters/CodexAdapterV2.ts b/apps/server/src/orchestration-v2/Adapters/CodexAdapterV2.ts
index e9b41ac8a..69081455a 100644
--- a/apps/server/src/orchestration-v2/Adapters/CodexAdapterV2.ts
+++ b/apps/server/src/orchestration-v2/Adapters/CodexAdapterV2.ts
@@ -7733,16 +7733,16 @@ export const makeCodexAdapterV2 = Effect.fn("makeCodexAdapterV2")(function* (
                 }),
             ),
           ),
+          resumeTurn: (input) => runtime.startTurn(ProviderAdapter.resumeTurnInput(input)),
           startTurn: (turnInput) => {
-            const goalCommand =
-              turnInput.restartContinuationOfRunId === undefined
-                ? parseGoalCommand(turnInput.message)
-                : null;
+            const continuation =
+              turnInput.restartContinuationOfRunId !== undefined || turnInput.resume === true;
+            const goalCommand = !continuation ? parseGoalCommand(turnInput.message) : null;
             if (goalCommand !== null) return runGoalCommand(turnInput, goalCommand);
             const nativeThreadId = turnInput.providerThread.nativeThreadRef?.nativeId;
             return Effect.gen(function* () {
               if (
-                turnInput.restartContinuationOfRunId === undefined &&
+                !continuation &&
                 nativeThreadId != null &&
                 goalsPausedForWake.has(nativeThreadId) &&
                 goalsByNativeThread.get(nativeThreadId)?.status === "paused"
@@ -7751,9 +7751,7 @@ export const makeCodexAdapterV2 = Effect.fn("makeCodexAdapterV2")(function* (
               }
               yield* startNativeTurn(
                 turnInput,
-                turnInput.restartContinuationOfRunId === undefined
-                  ? yield* toCodexInput(turnInput)
-                  : [],
+                !continuation ? yield* toCodexInput(turnInput) : [],
               );
             }).pipe(
               Effect.mapError(
diff --git a/apps/server/src/orchestration-v2/Adapters/OpenCode2AdapterV2.test.ts b/apps/server/src/orchestration-v2/Adapters/OpenCode2AdapterV2.test.ts
index ca382b39b..8a562fe45 100644
--- a/apps/server/src/orchestration-v2/Adapters/OpenCode2AdapterV2.test.ts
+++ b/apps/server/src/orchestration-v2/Adapters/OpenCode2AdapterV2.test.ts
@@ -519,6 +519,20 @@ it.layer(McpProviderSessions.layer)("OpenCode2 adapter", (it) => {
     }).pipe(Effect.scoped),
   );
 
+  it.effect("resumes through OpenCode with an empty native prompt", () =>
+    Effect.gen(function* () {
+      const { runtime, thread } = yield* resumed([
+        out("session.prompt", { sessionID: SESSION, text: "" }),
+        promptAccepted,
+        event("session.execution.succeeded", { sessionID: SESSION }),
+      ]);
+      const terminal = yield* terminalOf(runtime).pipe(Effect.forkScoped);
+      const { message, ...input } = turnInput(thread);
+      yield* runtime.resumeTurn!({ ...input, messageId: message.messageId });
+      assert.equal((yield* Fiber.join(terminal))?.status, "completed");
+    }).pipe(Effect.scoped),
+  );
+
   it.effect("renames the session before the first turn after the thread was renamed", () =>
     Effect.gen(function* () {
       const { runtime, thread } = yield* resumed([
diff --git a/apps/server/src/orchestration-v2/Orchestrator.ts b/apps/server/src/orchestration-v2/Orchestrator.ts
index bd0678581..34e0ffd6a 100644
--- a/apps/server/src/orchestration-v2/Orchestrator.ts
+++ b/apps/server/src/orchestration-v2/Orchestrator.ts
@@ -6964,10 +6964,20 @@ const makeOrchestrator = Effect.fn("orchestrationV2.Orchestrator.layer")(functio
         }
       }
     }
+    const notification =
+      command.manualContinuationOfRunId === undefined
+        ? command.notification
+        : {
+            source: { kind: "system" as const },
+            outcome: "updated" as const,
+            summary: "Resumed thread",
+          };
     const dispatchText =
-      delegatedCompletion === undefined
-        ? command.text
-        : delegatedCompletionWakeDetail(delegatedCompletion.taskIds, projection.subagents);
+      command.manualContinuationOfRunId !== undefined
+        ? ""
+        : delegatedCompletion === undefined
+          ? command.text
+          : delegatedCompletionWakeDetail(delegatedCompletion.taskIds, projection.subagents);
     const sourcePlanProjection =
       command.sourcePlanRef === undefined
         ? null
@@ -7056,12 +7066,12 @@ const makeOrchestrator = Effect.fn("orchestrationV2.Orchestrator.layer")(functio
         effects,
         projection,
         modelSelection:
-          delegatedCompletion === undefined && command.notification === undefined
+          delegatedCompletion === undefined && notification === undefined
             ? modelSelection
             : (projection.runs.find((run) => run.id === dispatchMode.targetRunId)?.modelSelection ??
               modelSelection),
         delegatedCompletion,
-        ...(command.notification === undefined ? {} : { notification: command.notification }),
+        ...(notification === undefined ? {} : { notification }),
         targetRunId: dispatchMode.targetRunId,
         messageId: command.messageId,
         text: dispatchText,
@@ -7321,6 +7331,9 @@ const makeOrchestrator = Effect.fn("orchestrationV2.Orchestrator.layer")(functio
         ...(command.restartContinuationOfRunId === undefined
           ? {}
           : { restartContinuationOfRunId: command.restartContinuationOfRunId }),
+        ...(command.manualContinuationOfRunId === undefined
+          ? {}
+          : { manualContinuationOfRunId: command.manualContinuationOfRunId }),
         ...(command.usageLimitContinuationOfRunId === undefined
           ? {}
           : { usageLimitContinuationOfRunId: command.usageLimitContinuationOfRunId }),
@@ -7378,7 +7391,7 @@ const makeOrchestrator = Effect.fn("orchestrationV2.Orchestrator.layer")(functio
         createdAt: now,
         updatedAt: now,
         ...(delegatedCompletion === undefined ? {} : { delegatedCompletion }),
-        ...(command.notification === undefined ? {} : { notification: command.notification }),
+        ...(notification === undefined ? {} : { notification }),
       };
       const emitEvent = emit(events, command);
       if (targetProviderThread === undefined) {
@@ -7729,6 +7742,9 @@ const makeOrchestrator = Effect.fn("orchestrationV2.Orchestrator.layer")(functio
         ...(command.restartContinuationOfRunId === undefined
           ? {}
           : { restartContinuationOfRunId: command.restartContinuationOfRunId }),
+        ...(command.manualContinuationOfRunId === undefined
+          ? {}
+          : { manualContinuationOfRunId: command.manualContinuationOfRunId }),
         ...(command.usageLimitContinuationOfRunId === undefined
           ? {}
           : { usageLimitContinuationOfRunId: command.usageLimitContinuationOfRunId }),
@@ -7790,7 +7806,7 @@ const makeOrchestrator = Effect.fn("orchestrationV2.Orchestrator.layer")(functio
         createdAt: now,
         updatedAt: now,
         ...(delegatedCompletion === undefined ? {} : { delegatedCompletion }),
-        ...(command.notification === undefined ? {} : { notification: command.notification }),
+        ...(notification === undefined ? {} : { notification }),
       };
       const turnItem: OrchestrationV2TurnItem = {
         createdBy: command.createdBy,
@@ -8521,6 +8537,9 @@ const makeOrchestrator = Effect.fn("orchestrationV2.Orchestrator.layer")(functio
       ...(command.restartContinuationOfRunId === undefined
         ? {}
         : { restartContinuationOfRunId: command.restartContinuationOfRunId }),
+      ...(command.manualContinuationOfRunId === undefined
+        ? {}
+        : { manualContinuationOfRunId: command.manualContinuationOfRunId }),
       ...(command.usageLimitContinuationOfRunId === undefined
         ? {}
         : { usageLimitContinuationOfRunId: command.usageLimitContinuationOfRunId }),
@@ -8578,7 +8597,7 @@ const makeOrchestrator = Effect.fn("orchestrationV2.Orchestrator.layer")(functio
       createdAt: now,
       updatedAt: now,
       ...(delegatedCompletion === undefined ? {} : { delegatedCompletion }),
-      ...(command.notification === undefined ? {} : { notification: command.notification }),
+      ...(notification === undefined ? {} : { notification }),
     };
     const turnItem: OrchestrationV2TurnItem = {
       createdBy: command.createdBy,
diff --git a/apps/server/src/orchestration-v2/ProviderTurnStartService.test.ts b/apps/server/src/orchestration-v2/ProviderTurnStartService.test.ts
index f7e165f44..ad6e45690 100644
--- a/apps/server/src/orchestration-v2/ProviderTurnStartService.test.ts
+++ b/apps/server/src/orchestration-v2/ProviderTurnStartService.test.ts
@@ -271,6 +271,8 @@ it.each([
 
 function makeLocalCommandHarness(input: {
   readonly text: string;
+  readonly manualContinuation?: boolean;
+  readonly nativeResumeUnsupported?: boolean;
   readonly nativeGoals?: boolean;
   readonly goalDriver?: "opencode" | "antigravity";
   readonly worktreePath?: string;
@@ -305,6 +307,7 @@ function makeLocalCommandHarness(input: {
    */
   readonly sideChat?: {
     readonly contextRun: "current" | "failed" | "cancelled" | "delivered";
+    readonly unsentResume?: boolean;
     readonly nativeForkFrom?: "idle" | "busy";
     readonly switchedProvider?: boolean;
     readonly threadRuntimeMode?: OrchestrationV2ThreadProjection["thread"]["runtimeMode"];
@@ -324,6 +327,7 @@ function makeLocalCommandHarness(input: {
   const checkpointScopeId = CheckpointScopeId.make("scope-native-account-command");
   const messageId = MessageId.make("message-native-account-command");
   const run: OrchestrationV2ThreadProjection["runs"][number] = {
+    ...(input.manualContinuation ? { manualContinuationOfRunId: RunId.make("stopped-run") } : {}),
     id: runId,
     threadId,
     ordinal: 2,
@@ -657,6 +661,27 @@ function makeLocalCommandHarness(input: {
       ],
     };
   }
+  if (input.sideChat?.unsentResume) {
+    const originalMessageId = MessageId.make("original-unsent-message");
+    projection = {
+      ...projection,
+      runs: [
+        {
+          ...run,
+          id: RunId.make("stopped-run"),
+          manualContinuationOfRunId: undefined,
+          userMessageId: originalMessageId,
+          status: "interrupted",
+          ordinal: 1,
+        },
+        ...projection.runs,
+      ],
+      messages: [
+        { ...message, id: originalMessageId, text: "Original request" },
+        ...projection.messages,
+      ],
+    };
+  }
   if ("historyReadFailureAfterFallback" in input || "resumeFailure" in input) {
     const nativeThreadRef = {
       driver: providerThread.driver,
@@ -815,6 +840,10 @@ function makeLocalCommandHarness(input: {
     resumeThread: () => Effect.succeed(sideChatThread),
     forkThread,
     startTurn,
+    resumeTurn: input.nativeResumeUnsupported
+      ? undefined
+      : (input: ProviderAdapter.ProviderAdapterV2ResumeTurnInput) =>
+          startTurn(ProviderAdapter.resumeTurnInput(input)),
   };
   const open = vi.fn(() =>
     input.sideChat !== undefined
@@ -852,7 +881,13 @@ function makeLocalCommandHarness(input: {
     (input: RunExecutionService.RunExecutionServiceV2StartRootRunInput) => Effect.Effect<void>
   >((runInput) =>
     input.sideChat !== undefined
-      ? runInput.session.startTurn(runInput as never).pipe(Effect.orDie)
+      ? (runInput.resume
+          ? runInput.session.resumeTurn!({
+              ...runInput,
+              messageId: runInput.message.messageId,
+            } as never)
+          : runInput.session.startTurn(runInput as never)
+        ).pipe(Effect.orDie)
       : input.failReadsAfterRunning === true || input.previousTurn !== undefined
         ? Effect.suspend(() =>
             providerBusy ? Effect.die("The previous provider turn is still running.") : Effect.void,
@@ -1301,6 +1336,32 @@ effectIt.effect("recovers an abandoned failed turn before continuing its native
   }),
 );
 
+effectIt.effect("refuses unsupported resume instead of manufacturing a user prompt", () =>
+  Effect.gen(function* () {
+    const harness = makeLocalCommandHarness({
+      text: "",
+      manualContinuation: true,
+      nativeResumeUnsupported: true,
+      sideChat: { contextRun: "delivered" },
+    });
+    yield* harness.start;
+    expect(harness.startTurn).not.toHaveBeenCalled();
+    expect(harness.startRootRun).not.toHaveBeenCalled();
+    expect(harness.settledRuns).toEqual(["failed"]);
+    expect(harness.projection().turnItems).toEqual(
+      expect.arrayContaining([
+        expect.objectContaining({
+          type: "error",
+          failure: expect.objectContaining({
+            message:
+              "This provider cannot resume without a new message. Send a message to continue.",
+          }),
+        }),
+      ]),
+    );
+  }),
+);
+
 effectIt.effect.each([
   { contextRun: "current", runtimeMode: "full-access", context: "SIDE_CHAT_CONTEXT" },
   { contextRun: "failed", runtimeMode: "full-access", context: "SIDE_CHAT_CONTEXT" },
@@ -1312,6 +1373,7 @@ effectIt.effect.each([
     context: "SIDE_CHAT_CONTEXT",
   },
   { contextRun: "delivered", runtimeMode: "full-access", context: "" },
+  { contextRun: "delivered", runtimeMode: "full-access", context: "", unsentResume: true },
   {
     contextRun: "current",
     threadRuntimeMode: "approval-required",
@@ -1323,7 +1385,8 @@ effectIt.effect.each([
   ({ runtimeMode, context, ...sideChat }) =>
     Effect.gen(function* () {
       const harness = makeLocalCommandHarness({
-        text: "What is the main thread doing?",
+        text: "",
+        manualContinuation: true,
         sideChat,
       });
 
@@ -1333,8 +1396,11 @@ effectIt.effect.each([
         expect.objectContaining({ runtimePolicy: expect.objectContaining({ runtimeMode }) }),
       );
       expect(harness.startTurn.mock.calls.map(([turn]) => turn.message.text)).toEqual([
-        withInlineContext(context, "What is the main thread doing?"),
+        withInlineContext(context, "unsentResume" in sideChat ? "Original request" : ""),
       ]);
+      expect(harness.startTurn.mock.calls[0]?.[0].resume === true).toBe(
+        context === "" && !("unsentResume" in sideChat),
+      );
       expect(harness.projection().contextHandoffs).toMatchObject([
         {
           id: "side-chat-context",
diff --git a/apps/server/src/orchestration-v2/ProviderTurnStartService.ts b/apps/server/src/orchestration-v2/ProviderTurnStartService.ts
index f8d78f708..adefcb6b2 100644
--- a/apps/server/src/orchestration-v2/ProviderTurnStartService.ts
+++ b/apps/server/src/orchestration-v2/ProviderTurnStartService.ts
@@ -264,6 +264,12 @@ export const layer: Layer.Layer<
       return {
         ...session,
         startTurn: (input: Parameters<typeof session.startTurn>[0]) => start(input),
+        ...(session.resumeTurn === undefined
+          ? {}
+          : {
+              resumeTurn: (input: ProviderAdapter.ProviderAdapterV2ResumeTurnInput) =>
+                start(ProviderAdapter.resumeTurnInput(input)),
+            }),
         ...(session.compactThread === undefined
           ? {}
           : {
@@ -746,7 +752,7 @@ export const layer: Layer.Layer<
       });
       let effectiveHandoffs = handoffs;
       let resumeFellBack = false;
-      const userText = projectComposerContextForProvider({
+      let userText = projectComposerContextForProvider({
         text: message.text,
         records: message.context?.records ?? [],
       });
@@ -1440,6 +1446,37 @@ export const layer: Layer.Layer<
         legacyInputRunIds,
         budget,
       } = handoffContext;
+      const resumeSource = projection.runs.find(
+        (source) => source.id === run.manualContinuationOfRunId,
+      );
+      const unsentResumeMessage =
+        resumeSource !== undefined &&
+        resumeSource.manualContinuationOfRunId === undefined &&
+        !acceptedAttempts.some((attempt) => attempt.runId === resumeSource.id)
+          ? projection.messages.find((source) => source.id === resumeSource.userMessageId)
+          : undefined;
+      if (
+        run.manualContinuationOfRunId !== undefined &&
+        unsentResumeMessage === undefined &&
+        session.resumeTurn === undefined
+      ) {
+        yield* settleStartFailure({
+          signal: "resume-unsupported",
+          title: "Native resume is unavailable",
+          error: new ProviderAdapter.ProviderResumeUnsupportedError({
+            driver: session.driver,
+            providerThreadId: providerThread.id,
+          }),
+        });
+        return;
+      }
+      const providerMessage = unsentResumeMessage ?? message;
+      if (unsentResumeMessage !== undefined) {
+        userText = projectComposerContextForProvider({
+          text: unsentResumeMessage.text,
+          records: unsentResumeMessage.context?.records ?? [],
+        });
+      }
       const retryHandoff = resumedRetryHandoff ?? (yield* prepareRetryHandoff(handoffContext));
       const runningProviderThread: OrchestrationV2ProviderThread = {
         ...loadedProviderThread,
@@ -1637,13 +1674,20 @@ export const layer: Layer.Layer<
             .filter((part) => part !== "")
             .join("\n\n");
           const { restartContinuationOfRunId: _resumedRunId, ...promptedInput } = turnInput;
-          yield* start({
-            ...(noteContinuation ? promptedInput : turnInput),
-            message: {
-              ...turnInput.message,
-              text: goalCommand ? userText : withInlineContext(context, userText),
-            },
-          }).pipe(
+          const startInput = noteContinuation ? promptedInput : turnInput;
+          const { resume: _resume, ...contextInput } = startInput;
+          const { message: resumeMessage, resume: _resumeIntent, ...resumeInput } = startInput;
+          const operation =
+            turnInput.resume && context === "" && session.resumeTurn !== undefined
+              ? session.resumeTurn({ ...resumeInput, messageId: resumeMessage.messageId })
+              : start({
+                  ...(context === "" ? startInput : contextInput),
+                  message: {
+                    ...turnInput.message,
+                    text: goalCommand ? userText : withInlineContext(context, userText),
+                  },
+                });
+          yield* operation.pipe(
             // Clear pending handoff markers for refused prompts so the next turn retains the native session.
             Effect.tapError((error) =>
               refusedBeforePrompt(error)
@@ -1729,6 +1773,7 @@ export const layer: Layer.Layer<
               .filter((turn) => turn.providerThreadId === providerThread.id)
               .map((turn) => turn.ordinal),
           ) + 1,
+        resume: run.manualContinuationOfRunId !== undefined && unsentResumeMessage === undefined,
         nativeThreadHasTurns:
           nativeInputRunIds.size > 0 ||
           (legacyInputRunIds.size > 0 &&
@@ -1742,7 +1787,7 @@ export const layer: Layer.Layer<
         message: {
           messageId: message.id,
           text: userText,
-          attachments: message.attachments,
+          attachments: providerMessage.attachments,
           createdBy: message.createdBy,
           creationSource: message.creationSource,
           ...(message.scheduledTaskId === undefined
diff --git a/apps/server/src/orchestration-v2/RunExecutionService.ts b/apps/server/src/orchestration-v2/RunExecutionService.ts
index 612a130e0..7db70b141 100644
--- a/apps/server/src/orchestration-v2/RunExecutionService.ts
+++ b/apps/server/src/orchestration-v2/RunExecutionService.ts
@@ -577,6 +577,7 @@ export interface RunExecutionServiceV2StartRootRunInput {
   readonly attemptId: RunAttemptId;
   readonly providerTurnOrdinal: number;
   readonly nativeThreadHasTurns?: boolean;
+  readonly resume?: boolean;
   readonly loadInheritedBackgroundTurnItems?: () => Effect.Effect<
     ReadonlyArray<InheritedBackgroundTurnItemRoute>,
     unknown
@@ -1897,21 +1898,37 @@ export const layer: Layer.Layer<
         const compact =
           input.message.attachments.length === 0 &&
           input.message.text.trim().toLowerCase() === "/compact";
-        const startTurn = compact
-          ? (input.session.compactThread?.(turnInput) ??
-            Effect.fail(
-              new ProviderAdapter.ProviderAdapterTurnStartError({
-                driver: input.session.driver,
-                threadId: input.run.threadId,
-                providerThreadId: input.providerThread.id,
-                runId: input.run.id,
-                cause: new ProviderAdapter.ProviderCompactionUnsupportedError({
+        const { message: _message, ...resumeInput } = turnInput;
+        const startTurn =
+          input.resume === true
+            ? (input.session.resumeTurn?.({ ...resumeInput, messageId: input.message.messageId }) ??
+              Effect.fail(
+                new ProviderAdapter.ProviderAdapterTurnStartError({
                   driver: input.session.driver,
+                  threadId: input.run.threadId,
                   providerThreadId: input.providerThread.id,
+                  runId: input.run.id,
+                  cause: new ProviderAdapter.ProviderResumeUnsupportedError({
+                    driver: input.session.driver,
+                    providerThreadId: input.providerThread.id,
+                  }),
                 }),
-              }),
-            ))
-          : input.session.startTurn(turnInput);
+              ))
+            : compact
+              ? (input.session.compactThread?.(turnInput) ??
+                Effect.fail(
+                  new ProviderAdapter.ProviderAdapterTurnStartError({
+                    driver: input.session.driver,
+                    threadId: input.run.threadId,
+                    providerThreadId: input.providerThread.id,
+                    runId: input.run.id,
+                    cause: new ProviderAdapter.ProviderCompactionUnsupportedError({
+                      driver: input.session.driver,
+                      providerThreadId: input.providerThread.id,
+                    }),
+                  }),
+                ))
+              : input.session.startTurn(turnInput);
         yield* Effect.andThen(shouldStart, startTurn).pipe(
           // Wait for acceptance so abandoned startup cannot leave a refresher
           // on the already-detached ingestion fiber.
diff --git a/apps/server/src/orchestration-v2/runtimeLayer.test.ts b/apps/server/src/orchestration-v2/runtimeLayer.test.ts
index 73f466c17..62198255e 100644
--- a/apps/server/src/orchestration-v2/runtimeLayer.test.ts
+++ b/apps/server/src/orchestration-v2/runtimeLayer.test.ts
@@ -10469,6 +10469,17 @@ it.layer(layerTest)("usage-limit recovery", (it) => {
         assert.lengthOf(after.runs, 3);
         assert.equal(after.runs[1]?.status, "queued");
         assert.equal(after.runs[2]?.status, "starting");
+        assert.equal(after.runs[2]?.manualContinuationOfRunId, source.id);
+        const resumeMessage = after.messages.find(
+          (message) => message.id === resume("first").messageId,
+        );
+        assert.equal(resumeMessage?.text, "");
+        assert.equal(resumeMessage?.notification?.summary, "Resumed thread");
+        assert.isFalse(
+          after.turnItems.some(
+            (item) => item.runId === after.runs[2]?.id && item.type === "user_message",
+          ),
+        );
         assert.equal(
           (yield* orchestrator.dispatch(resume("second")).pipe(Effect.exit))._tag,
           "Failure",
diff --git a/apps/web/src/components/chat/useComposerResume.ts b/apps/web/src/components/chat/useComposerResume.ts
index d525811e2..7dac1a5d8 100644
--- a/apps/web/src/components/chat/useComposerResume.ts
+++ b/apps/web/src/components/chat/useComposerResume.ts
@@ -49,7 +49,7 @@ interface ComposerResumeInput {
 }
 
 /**
- * Resumes an interrupted run ("Continue where you left off.") and/or releases the turns held
+ * Resumes an interrupted run and/or releases the turns held
  * in its queue. Shares the per-route send lock with the composer's send paths.
  */
 export function useComposerResume(input: ComposerResumeInput) {
@@ -130,7 +130,7 @@ export function useComposerResume(input: ComposerResumeInput) {
           message: {
             messageId: newMessageId(),
             role: "user",
-            text: "Continue where you left off.",
+            text: "",
             attachments: [],
           },
           runtimeMode,
diff --git a/docs/user/composer.md b/docs/user/composer.md
index df880e49c..89a96f120 100644
--- a/docs/user/composer.md
+++ b/docs/user/composer.md
@@ -258,8 +258,12 @@ images. **Send now** sends a message right away, into the running turn if there
 also edit or remove it.
 
 If you stop the agent or the server restarts, queued messages keep their order and are held.
-Press **Resume** in an empty composer to continue. **Resume** also continues a stopped
-run or one that hit a usage limit, even with nothing queued. Sending a new message also resumes the queue, unless it steers a turn that is already
+Press **Resume** in an empty composer to continue. For stopped runs and usage limits,
+this uses the provider's native continuation without sending a new prompt. If the provider
+does not support it, send a message to continue instead. If the original request never reached
+the provider, Resume sends that request again.
+
+Sending a new message also resumes the queue, unless it steers a turn that is already
 running. You can edit or remove held messages without starting them.
 
 The pencil on a queued message opens it in the composer for editing. The original message
diff --git a/docs/user/thread-sidebar.md b/docs/user/thread-sidebar.md
index 5dd5a4bf5..76282cdb1 100644
--- a/docs/user/thread-sidebar.md
+++ b/docs/user/thread-sidebar.md
@@ -249,8 +249,8 @@ thread** from its long-press menu on mobile.
 keeps the provider's explanation. Retry after the limit resets, or switch to
 another provider instance.
 Press **Resume** in an empty composer to continue a limited or interrupted turn
-manually. Do this when the provider reports no reset time, because nothing
-continues the turn on its own.
+manually when the provider supports native continuation, or send a message to continue.
+Do this when the provider reports no reset time, because nothing continues the turn on its own.
 Queued messages stay saved while the limit blocks the thread. They run after
 the continuation finishes. If the queue was held by a restart, resume it then.
 
diff --git a/packages/contracts/src/orchestrationV2.ts b/packages/contracts/src/orchestrationV2.ts
index 24e3a48ba..0299007cd 100644
--- a/packages/contracts/src/orchestrationV2.ts
+++ b/packages/contracts/src/orchestrationV2.ts
@@ -723,6 +723,7 @@ export const OrchestrationV2Run = Schema.Struct({
   checkpointId: Schema.NullOr(CheckpointId),
   contextHandoffId: Schema.NullOr(ContextHandoffId),
   restartContinuationOfRunId: Schema.optional(RunId),
+  manualContinuationOfRunId: Schema.optional(RunId),
   usageLimitContinuationOfRunId: Schema.optional(RunId),
   delegatedTaskId: Schema.optional(NodeId),
   workStartedAt: Schema.optional(Schema.DateTimeUtc),
diff --git a/packages/provider-core/src/server/ProviderAdapter.ts b/packages/provider-core/src/server/ProviderAdapter.ts
index fc83ac128..95ea5f050 100644
--- a/packages/provider-core/src/server/ProviderAdapter.ts
+++ b/packages/provider-core/src/server/ProviderAdapter.ts
@@ -277,6 +277,15 @@ export class ProviderAdapterThreadInUseError extends Schema.TaggedError<Provider
 /**
  * The user sent `/compact` to a driver whose session has no native compaction.
  */
+export class ProviderResumeUnsupportedError extends Schema.TaggedError<ProviderResumeUnsupportedError>()(
+  "ProviderResumeUnsupportedError",
+  { driver: ProviderDriverKind, providerThreadId: ProviderThreadId },
+) {
+  override get message(): string {
+    return "This provider cannot resume without a new message. Send a message to continue.";
+  }
+}
+
 export class ProviderCompactionUnsupportedError extends Schema.TaggedError<ProviderCompactionUnsupportedError>()(
   "ProviderCompactionUnsupportedError",
   {
@@ -489,6 +498,7 @@ export const ProviderAdapterV2Error = Schema.Union([
   ProviderAdapterRollbackThreadError,
   ProviderAdapterForkThreadError,
   ProviderAdapterTurnStartError,
+  ProviderResumeUnsupportedError,
   ProviderAdapterSteerRunUnsupportedError,
   ProviderAdapterSteerRunError,
   ProviderAdapterSteerDeclinedError,
@@ -531,6 +541,7 @@ export interface ProviderAdapterV2TurnInput {
   readonly nativeThreadHasTurns?: boolean;
   readonly providerTurnOrdinal: number;
   readonly restartContinuationOfRunId?: RunId;
+  readonly resume?: true;
   readonly attemptId: RunAttemptId;
   readonly rootNodeId: NodeId;
   readonly providerThread: OrchestrationV2ProviderThread;
@@ -540,6 +551,24 @@ export interface ProviderAdapterV2TurnInput {
   readonly appContext?: ReadonlyArray<{ readonly key: string; readonly text: string }>;
 }
 
+export type ProviderAdapterV2ResumeTurnInput = Omit<
+  ProviderAdapterV2TurnInput,
+  "message" | "resume"
+> & {
+  readonly messageId: MessageId;
+};
+
+export function resumeTurnInput(
+  input: ProviderAdapterV2ResumeTurnInput,
+): ProviderAdapterV2TurnInput {
+  const { messageId, ...turn } = input;
+  return {
+    ...turn,
+    resume: true,
+    message: { messageId, text: "", attachments: [], createdBy: "user", creationSource: "server" },
+  };
+}
+
 export interface ProviderAdapterV2SteerInput {
   readonly threadId: ThreadId;
   readonly runId: RunId;
@@ -703,6 +732,9 @@ export interface ProviderAdapterV2SessionRuntime {
   readonly startTurn: (
     input: ProviderAdapterV2TurnInput,
   ) => Effect.Effect<void, ProviderAdapterV2Error>;
+  readonly resumeTurn?: (
+    input: ProviderAdapterV2ResumeTurnInput,
+  ) => Effect.Effect<void, ProviderAdapterV2Error>;
   readonly compactThread?: (
     input: ProviderAdapterV2TurnInput,
   ) => Effect.Effect<void, ProviderAdapterV2Error>;
diff --git a/packages/provider-opencode/src/server/adapter.test.ts b/packages/provider-opencode/src/server/adapter.test.ts
index 91400661e..53c1d4843 100644
--- a/packages/provider-opencode/src/server/adapter.test.ts
+++ b/packages/provider-opencode/src/server/adapter.test.ts
@@ -202,6 +202,7 @@ const makeOpenCodeRuntimeHarness = Effect.fn("makeOpenCodeRuntimeHarness")(funct
     text = "hello",
     startProviderThread: OrchestrationV2ProviderThread = providerThread,
     turnPolicy: ProviderAdapter.ProviderAdapterV2RuntimePolicy = policy,
+    resume = false,
   ) =>
     runtime.startTurn({
       appThread: {
@@ -234,6 +235,7 @@ const makeOpenCodeRuntimeHarness = Effect.fn("makeOpenCodeRuntimeHarness")(funct
       attemptId: RunAttemptId.make(`attempt-opencode-${suffix}`),
       rootNodeId: NodeId.make(`node-opencode-${suffix}`),
       providerThread: startProviderThread,
+      ...(resume ? { resume: true as const } : {}),
       message: {
         createdBy: "user",
         creationSource: "web",
@@ -264,6 +266,7 @@ describe("OpenCodeAdapterV2", () => {
     ["unknown", "prompt"],
     ["failure", "prompt"],
     ["unset", "prompt"],
+    ["unset", "resume"],
   ] as const)("normalizes reasoning variants for %s inventory at %s dispatch", ([kind, request]) =>
     Effect.gen(function* () {
       const suffix = `variant-${kind}-${request}`;
@@ -329,10 +332,16 @@ describe("OpenCodeAdapterV2", () => {
           ],
         },
       );
-      yield* harness.startTurn(request === "command" ? "/review staged changes" : "hello");
+      yield* harness.startTurn(
+        request === "command" ? "/review staged changes" : request === "resume" ? "" : "hello",
+        harness.providerThread,
+        harness.policy,
+        request === "resume",
+      );
       assert.equal(inputs.length, 1);
       const payload = inputs[0]!;
       assert.equal(payload.agent, "plan");
+      if (request === "resume") assert.deepEqual(payload.parts, []);
       if (kind === "supported" || kind === "unknown" || kind === "failure") {
         assert.equal(payload.variant, "medium");
       } else {
diff --git a/packages/provider-opencode/src/server/adapter.ts b/packages/provider-opencode/src/server/adapter.ts
index 4459a219a..408813c4e 100644
--- a/packages/provider-opencode/src/server/adapter.ts
+++ b/packages/provider-opencode/src/server/adapter.ts
@@ -2890,6 +2890,7 @@ export const makeOpenCodeAdapterV2 = Effect.fn("makeOpenCodeAdapterV2")(function
         const resolvePromptParts = Effect.fnUntraced(function* (
           turnInput: ProviderAdapter.ProviderAdapterV2TurnInput,
         ) {
+          if (turnInput.resume) return [];
           const text = (yield* providerMessageTextWithAttachmentPaths({
             text: turnInput.message.text,
             attachments: turnInput.message.attachments,
@@ -3194,6 +3195,7 @@ export const makeOpenCodeAdapterV2 = Effect.fn("makeOpenCodeAdapterV2")(function
               ...turnInput,
               message: { ...turnInput.message, text: "/compact" },
             }),
+          resumeTurn: (input) => runtimeSession.startTurn(ProviderAdapter.resumeTurnInput(input)),
           startTurn: Effect.fn("OpencodeAdapter.startTurn")(
             function* (turnInput) {
               if (nativeStreamFailure !== null) {
diff --git a/packages/provider-opencode/src/server/v2/adapter.ts b/packages/provider-opencode/src/server/v2/adapter.ts
index 612dfd54d..48112f061 100644
--- a/packages/provider-opencode/src/server/v2/adapter.ts
+++ b/packages/provider-opencode/src/server/v2/adapter.ts
@@ -4498,7 +4498,7 @@ export const make = Effect.fn("OpenCode2Adapter.make")(function* (instanceId: Pr
       const mentions = skillMentions(text);
       const skills = mentions.length === 0 ? [] : yield* skillsMentioned(location, mentions);
       const files = yield* promptFiles(turnInput.message.attachments);
-      const messageText = yield* promptText(turnInput);
+      const messageText = turnInput.resume ? "" : yield* promptText(turnInput);
       if (!sending()) return;
       return yield* client.session
         .prompt({
@@ -4662,6 +4662,7 @@ export const make = Effect.fn("OpenCode2Adapter.make")(function* (instanceId: Pr
       ),
       compactThread: (turnInput) =>
         runtime.startTurn({ ...turnInput, message: { ...turnInput.message, text: "/compact" } }),
+      resumeTurn: (input) => runtime.startTurn(ProviderAdapter.resumeTurnInput(input)),
       startTurn: Effect.fn("OpenCode2Adapter.startTurn")(
         function* (turnInput) {
           // Waited out before the session's gate, so a rollback or fork is not
```

# Confirmed findings

[0] apps/server/src/orchestration-v2/Adapters/ClaudeAdapterV2.ts:12164 Claude Resume always replaces the live process and fails while background tasks or subagents are still running
Trigger: a Claude run is stopped or hits a usage limit, and its live query process still has background shells or subagents running. Stop uses interrupt, not close, so `existing.stopping` stays false. The user then presses Resume. Both reuse branches now begin with `!turnInput.resume &&`, so openQuery reaches the replacement guard: `if (existing !== null && (existing.nativeThreadId === nativeThreadId || ...) && !existing.stopping && (yield* liveProcessRunsBackgroundWork(existing))) { return yield* new ClaudeBackgroundWorkBlocksQueryReplacementError(); }`. The continuation run fails with a message about a 'model or setting change', which is wrong here. Before this PR, the 'Continue where you left off.' prompt went through startTurn and reused the matching live process. A failed continuation can't be resumed again, because the Orchestrator only accepts an `interrupted` source or a `failed` source whose failure class is usage_limit.

[1] apps/server/src/orchestration-v2/Adapters/ClaudeAdapterV2.ts:12495 Claude Resume after a usage limit sends an empty-content user message with no interrupted-turn marker
For a usage-limited source run the transcript has no '[Request interrupted…]' rows, so `claudeResumeSessionAt` returns undefined and resumeSessionAt falls back to the stored head. The adapter still offers `message: { role: "user", content: [] }` with CLAUDE_CODE_RESUME_INTERRUPTED_TURN=1. Whether the CLI continues, ends with an empty turn, or rejects the empty content depends on the Claude CLI's interrupted-turn detection, which the repo doesn't show. A live run of Resume after a Claude usage limit would settle it.

[2] apps/server/src/orchestration-v2/ProviderSessionManager.ts:2188 resumeTurn bypasses the session manager's busy/hold/metrics wrapper
decorateRuntime returns `{ ...runtime, ..., startTurn: (input) => observeActivity(... ensureThreadAttached ...).pipe(Effect.andThen(holdThreadLoaded(...)), Effect.andThen(Effect.acquireUseRelease(markBusy(providerSessionId, busyTurnKey(...), runtime), () => runtime.startTurn(input).pipe(turnMetrics(...)), ... markIdle ...))) }`. It does not wrap resumeTurn, so the adapter's raw `resumeTurn: (input) => runtime.startTurn(ProviderAdapter.resumeTurnInput(input))` passes through the spread and calls the undecorated adapter startTurn. ProviderTurnStartService (`session.resumeTurn({ ...resumeInput, messageId })`) and RunExecutionService (`input.session.resumeTurn?.(...)`) both call it. markBusy is the only place that adds to busyTurns (`busyTurns: new Set(entry.busyTurns).add(turnKey)`), so a natively resumed turn is never marked busy. The idle fiber is not cancelled, and `releaseIfStillIdle` checks only `entry.busyTurns.size > 0`, so after idleTimeoutMs of provider silence during the resumed turn the session can be released. Thread unload and the markIdle-on-failure path are also skipped, and turn metrics are not counted. Ordinary sends go through the wrapped startTurn and don't have this gap.

[3] apps/server/src/orchestration-v2/ProviderTurnStartService.ts:1454 Unsent original request is lost when its manual continuation is also interrupted before acceptance
Trigger: run A is interrupted before the provider accepts its request. Resume creates continuation B, which resends A's request. B is also interrupted before acceptance. The Orchestrator only accepts a resume from the latest executed run (`latestExecutedRun(projection.runs)?.id !== source.id`), so the next Resume must target B. B has `manualContinuationOfRunId = A`, and the guard `resumeSource.manualContinuationOfRunId === undefined &&` excludes it without following the chain back to A. So `unsentResumeMessage` is undefined and `resume: run.manualContinuationOfRunId !== undefined && unsentResumeMessage === undefined` is true. Wrong result: a native-capable provider gets an empty resume for a request it never received, and an unsupported provider fails with ProviderResumeUnsupportedError instead of resending the request. B's own message is the empty resume message, so the fix has to walk the continuation chain back to the original run.

[4] apps/server/src/orchestration-v2/ProviderTurnStartService.ts:1455 Resuming on a different provider resends a request the old provider already accepted
Trigger: the old provider accepts the request in run A, the user stops it, picks another provider in the composer, and presses Resume. useComposerResume sends the composer's selection (`...(modelSelection ? { modelSelection } : {})`), so the new run targets the new provider's thread. `acceptedAttempts` is filtered to that thread (`source.providerThreadId === providerThread.id && deliveredAttemptIds.has(source.id)`), so `!acceptedAttempts.some((attempt) => attempt.runId === resumeSource.id)` holds even though A was delivered. A's message becomes `unsentResumeMessage` and is sent again as `withInlineContext(context, userText)`, after a handoff summary that already contains A's request and the old provider's partial work. Wrong result: the new provider is told to redo the request, which can repeat side effects, and the unsupported-resume check is skipped. The intended switch path is the context followed by empty text.

[5] apps/server/src/orchestration-v2/ProviderTurnStartService.ts:1455 Provider switch makes a sent stopped request look unsent, so it is resent
The web Resume sends the composer's selectedModelSelection, so the resume run can target provider B while the stopped source run was accepted by provider A. acceptedAttempts is built in handoffContextForThread from `source.providerThreadId === providerThread.id && deliveredAttemptIds.has(source.id)`, so it only covers B's provider thread. `!acceptedAttempts.some((attempt) => attempt.runId === resumeSource.id)` is therefore true and unsentResumeMessage is set. B gets the original request again as a new prompt (`userText = projectComposerContextForProvider({ text: unsentResumeMessage.text, ... })`), on top of the provider handoff that already carries A's history, so A's work and side effects can be repeated instead of continued. Today defect 17 hides this for ordinary messages, but it triggers for messages getTurnStartContext does load (e.g. `/goal ...`).

[6] apps/server/src/orchestration-v2/ProviderTurnStartService.ts:1455 Provider turn emitted before prompt admission makes an unsent request look delivered
deliveredAttemptIds comes from `projection.providerTurns.map((turn) => turn.runAttemptId)`. OpenCode calls `emitProviderTurn(state, turn, "running", null)` before `submitPrompt`, which first resolves the model variant and may load commands over the network. Claude's attachTurn emits `provider_turn.updated` running before `querySession.query.offer(userMessage, ...)`. A stop in that window leaves a provider turn for a prompt the provider never got, so Resume takes the native-resume or unsupported path instead of resending. Confirming it needs a stop during that window and a check that the native session lacks the prompt.

[7] apps/server/src/orchestration-v2/ProviderTurnStartService.ts:1456 Stopped run's original message is not loaded, so unsent requests are never resent
ProjectionStore.getTurnStartContext loads only `message_id IN (SELECT json_extract(payload_json, '$.userMessageId') FROM orchestration_v2_projection_runs WHERE thread_id = ${threadId} AND run_id = ${runId})` plus `/compact` and `/goal*` user messages. For an ordinary request stopped before provider acceptance, `projection.messages.find((source) => source.id === resumeSource.userMessageId)` returns undefined. Resume then fails with ProviderResumeUnsupportedError for providers without resumeTurn, or runs with `resume: true` and an empty prompt, instead of resending the original text and attachments. The test harness puts the original message in its mock projection, so it does not catch this.

[8] apps/server/src/orchestration-v2/ProviderTurnStartService.ts:1459 Handoff budget ignores the recovered original request and attachments
The budget effect calls handoffBudget with `userText` and `attachments: message.attachments`, where message is the empty resume message. In the resumed-session path `context.budget = yield* Effect.cached(context.budget)` is evaluated by the fit probe before `userText` is reassigned to the unsent original. The attachments are always the resume message's (empty), never `providerMessage.attachments`. handoffBudget subtracts `Buffer.byteLength(JSON.stringify(input.userText)) + attachmentTokenAllowance(input.attachments)`, so a large resent request or attachment is not counted. Reaching this needs the unsent path (mostly blocked by 17 today) and a request big enough to use up the `Math.max(16_000, Math.ceil(window / 4))` reserve.

[9] apps/server/src/orchestration-v2/ProviderTurnStartService.ts:1480 Unsent resumed request is both in the retry handoff and resent as the prompt
Trigger: Resume (manualContinuationOfRunId) on a run that was stopped or usage-limited before any attempt was accepted. unsentResumeMessage is set because `!acceptedAttempts.some((attempt) => attempt.runId === resumeSource.id)`, and userText/attachments are replaced with the original message. The same source run also passes missedRuns (`source.ordinal < run.ordinal && source.providerThreadId === providerThread.id && (source.status === "failed" || source.status === "interrupted") && !deliveredAttemptIds.has(source.activeAttemptId)`). Its user_message turn item, created when the message was dispatched, is not covered, so `const retryHandoff = resumedRetryHandoff ?? (yield* prepareRetryHandoff(handoffContext));` puts the original request into the history handoff. startWithHandoffs then sends `withInlineContext(context, userText)`, or injects that history first. Either way the provider receives the original request twice: as history and as the new user message. The unit test misses this because its getTurnStartHistory mock returns [].

[10] apps/server/src/orchestration-v2/Orchestrator.ts:6967 Manual Resume becomes a notification, so its model-switch divider is dropped and later dividers are computed from the wrong run
Trigger: the user stops a run on model A, picks model B or a different effort on the same provider instance, and presses Resume. The client sends `modelSelection` with `manualContinuationOfRunId`, and the manual-continuation guard accepts a model change. The PR now always sets a notification for manual continuations: `const notification = command.manualContinuationOfRunId === undefined ? command.notification : { source: { kind: "system" }, outcome: "updated", summary: "Resumed thread" };`. The stored message carries it, so `notificationTurnItem(turnItem, message, ...)` turns the user_message (which had `...modelSwitchSince(projection, modelSelection)`) into a notification and strips `modelSwitch: _modelSwitch`. No divider is shown for the switch. On the next real message, `modelSwitchSince` skips the resume run (`if (!shown.has(run.userMessageId) && run.contextHandoffId === null) continue;`) and compares against the stopped run. The A→B divider then appears on the next message even though the switch happened at Resume, or disappears if the user switched back. Before the PR, the Continue user_message carried the divider.

[11] packages/provider-opencode/src/server/adapter.ts:2893 OpenCode native resume sends an empty prompt that some model providers may reject
On a manual Resume of a stopped OpenCode thread whose original request was already accepted, `resolvePromptParts` returns before the empty-prompt guard (`if (turnInput.resume) return [];` skips `throw protocolError("OpenCode turns require text or at least one valid attachment")`). The v2 adapter likewise sends `turnInput.resume ? "" : yield* promptText(turnInput)`. OpenCode then gets a prompt with no parts. If OpenCode forwards an empty user message, or drops it so the conversation ends on the interrupted assistant turn, providers that reject empty content or assistant-final conversations (some Anthropic models) would fail the resumed turn. Whether that happens depends on OpenCode's message conversion and the upstream API, which this repo doesn't contain.

# Task

Produce the review with exactly one finding per distinct defect. A defect is one root cause: one code change fixes it. The author reads every finding, so the same root cause must not appear twice.

- Findings with the same root cause become one finding, even when they describe different triggers, symptoms, files or lines. Read the code to decide: when one change fixes both, merge them. Keep the location where the fix belongs, and list each symptom and the other locations in the body.
- A finding that describes several defects with different fixes becomes one finding per defect.
- Keep every defect. Do not drop a finding because it looks minor or because you doubt it; the verifiers already decided that. Do not add defects that are not in the list.

# Rules

1. The evaluation is frozen at 2026-11-14T00:54:37-06:00. Do not read the review comments, discussion or later commits of pull request #36526. Do not use content created after 2026-11-14T00:54:37-06:00.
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
I'm going through the findings and grouping the ones that share a cause. The provider-switch issue and the related one that makes an accepted request look unsent look like the same defect, so I'll merge them. The missing original message is a separate root cause in loading, and the continuation chain not being followed is its own fix too.

Several findings stay separate from each other: the continuation chain, the budget that ignores the recovered request, and the double delivery through the retry handoff. The delivered-detection item is a different fix from the providerThread filtering, so those two remain apart too. I'm also checking whether the ProjectionStore location belongs to the fix for the missing message, while the reported spot is still ProviderTurnStartService line 1456.


```

**grep** (completed)

```json
{
  "pattern": "getTurnStartContext",
  "path": "apps/server/src/orchestration-v2",
  "limit": 10
}
```

Output:

```
Found 10 matches
/work/apps/server/src/orchestration-v2/ProviderTurnStartService.ts:
  Line 287:       const projection = yield* projectionStore.getTurnStartContext(input.threadId, runId);


/work/apps/server/src/orchestration-v2/ProjectionStore.ts:
  Line 632:   readonly getTurnStartContext: (

  Line 5028:     const getTurnStartContext: ProjectionStoreV2Shape["getTurnStartContext"] = (threadId, runId) =>

  Line 8978:       getTurnStartContext: readOnReader(getTurnStartContext),


/work/apps/server/src/orchestration-v2/ProviderTurnControlService.test.ts:
  Line 231:           getTurnStartContext: () => Effect.die("unused"),


/work/apps/server/src/orchestration-v2/ProjectionStore.test.ts:
  Line 6777:           .getTurnStartContext(readThreadId, readRunId)


/work/apps/server/src/orchestration-v2/ProviderTurnStartService.test.ts:
  Line 171:           getTurnStartContext: () => {

  Line 953:   const getTurnStartContext = vi.fn(() =>

  Line 1031:           getTurnStartContext,

  Line 1077:     getTurnStartContext,


(Results are truncated: showing first 10 results. Consider using a more specific path or pattern.)
```

**grep** (completed)

```json
{
  "pattern": "acceptedAttempts|deliveredAttemptIds",
  "path": "apps/server/src/orchestration-v2/ProviderTurnStartService.ts"
}
```

Output:

```
Found 10 matches
/work/apps/server/src/orchestration-v2/ProviderTurnStartService.ts:
  Line 842:         const deliveredAttemptIds = new Set(

  Line 845:         const acceptedAttempts = projection.attempts.filter(

  Line 847:             source.providerThreadId === providerThread.id && deliveredAttemptIds.has(source.id),

  Line 850:           acceptedAttempts

  Line 859:           acceptedAttempts

  Line 919:             !deliveredAttemptIds.has(source.activeAttemptId),

  Line 927:           acceptedAttempts,

  Line 1444:         acceptedAttempts,

  Line 1455:         !acceptedAttempts.some((attempt) => attempt.runId === resumeSource.id)

  Line 1781:             !acceptedAttempts.some((source) => source.nativeThreadId !== undefined)),

```

## Turn 2

Thinking:

```
I'm going through the findings now. Four and five are the same provider-switch issue, but 6 is about delivery detection timing and would need a different fix, since it relies on a separate acceptance signal rather than checking across provider threads. I'll keep 6 separate from 4 and 5, and I'm moving on to finding 8.

I'm checking the remaining findings. Finding 8 is about the budget ignoring a recovered request, and 9 is a duplicate request in the retry handoff. I'm also looking at chain walking, the notification dropping modelSwitch, the Claude reuse block, the empty-content usage-limit case, and the session manager wrapper. I still need to confirm the ProviderSessionManager line for finding 2.


```

**grep** (completed)

```json
{
  "pattern": "startTurn: \\(input|resumeTurn|compactThread",
  "path": "apps/server/src/orchestration-v2/ProviderSessionManager.ts"
}
```

Output:

```
Found 1 matches
/work/apps/server/src/orchestration-v2/ProviderSessionManager.ts:
  Line 2317:           startTurn: (input) =>

```

## Turn 3

Thinking:

```
I'm settling on line 2317 instead of 2188, so I'll go with 2317. Next I'm checking the ProjectionStore reference for the 7, around line 5028.


```

**read** (completed)

```json
{
  "path": "apps/server/src/orchestration-v2/ProjectionStore.ts",
  "offset": 5028,
  "limit": 80
}
```

Output:

```
Read file apps/server/src/orchestration-v2/ProjectionStore.ts, lines 5028-5107
5028:     const getTurnStartContext: ProjectionStoreV2Shape["getTurnStartContext"] = (threadId, runId) =>
5029:       sql
5030:         .withTransaction(
5031:           Effect.gen(function* () {
5032:             const thread = yield* getThread(threadId);
5033:             const runs = yield* sql<PayloadRow>`
5034:               SELECT payload_json FROM orchestration_v2_projection_runs
5035:               WHERE thread_id = ${threadId} ORDER BY ordinal ASC
5036:             `.pipe(Effect.flatMap(decodeRows(decodeRunPayload, threadId)));
5037:             const attempts = yield* sql<PayloadRow>`
5038:               SELECT payload_json FROM orchestration_v2_projection_run_attempts
5039:               WHERE thread_id = ${threadId} ORDER BY run_id ASC, attempt_ordinal ASC
5040:             `.pipe(Effect.flatMap(decodeRows(decodeRunAttemptPayload, threadId)));
5041:             const nodes = yield* sql<PayloadRow>`
5042:               SELECT payload_json FROM orchestration_v2_projection_nodes
5043:               -- Look up the root node by key, not every node in the thread.
5044:               INDEXED BY sqlite_autoindex_orchestration_v2_projection_nodes_1
5045:               WHERE thread_id = ${threadId} AND node_id IN (SELECT json_extract(payload_json, '$.rootNodeId') FROM orchestration_v2_projection_runs WHERE thread_id = ${threadId} AND run_id = ${runId}) ORDER BY node_id ASC
5046:             `.pipe(Effect.flatMap(decodeRows(decodeNodePayload, threadId)));
5047:             const subagents = yield* sql<PayloadRow>`
5048:               SELECT payload_json FROM orchestration_v2_projection_subagents
5049:               WHERE thread_id = ${threadId} AND status NOT IN ('interrupted','failed','cancelled') ORDER BY subagent_id ASC
5050:             `.pipe(Effect.flatMap(decodeRows(decodeSubagentPayload, threadId)));
5051:             const providerThreads = yield* sql<PayloadRow>`
5052:               SELECT payload_json FROM orchestration_v2_projection_provider_threads
5053:               WHERE thread_id = ${threadId} ORDER BY COALESCE(first_run_ordinal, 0), provider_thread_id ASC
5054:             `.pipe(Effect.flatMap(decodeRows(decodeProviderThreadPayload, threadId)));
5055:             const providerTurns = yield* sql<PayloadRow>`
5056:               SELECT payload_json FROM orchestration_v2_projection_provider_turns
5057:               WHERE thread_id = ${threadId} ORDER BY provider_thread_id ASC, ordinal ASC
5058:             `.pipe(Effect.flatMap(decodeRows(decodeProviderTurnPayload, threadId)));
5059:             const checkpointScopes = yield* sql<PayloadRow>`
5060:               SELECT payload_json FROM orchestration_v2_projection_checkpoint_scopes
5061:               WHERE thread_id = ${threadId} AND scope_id IN ${sql.in(nodes.flatMap((node) => (node.checkpointScopeId === null ? [] : [node.checkpointScopeId])))} ORDER BY ordinal_within_parent ASC, scope_id ASC
5062:             `.pipe(Effect.flatMap(decodeRows(decodeCheckpointScopePayload, threadId)));
5063:             const contextHandoffs = yield* sql<PayloadRow>`
5064:               SELECT payload_json FROM orchestration_v2_projection_context_handoffs
5065:               WHERE thread_id = ${threadId} ORDER BY rowid ASC
5066:             `.pipe(Effect.flatMap(decodeRows(decodeContextHandoffPayload, threadId)));
5067:             const contextTransfers = yield* sql<PayloadRow>`
5068:               SELECT payload_json FROM orchestration_v2_projection_context_transfers
5069:               WHERE source_thread_id = ${threadId} OR target_thread_id = ${threadId} ORDER BY rowid ASC
5070:             `.pipe(Effect.flatMap(decodeRows(decodeContextTransferPayload, threadId)));
5071:             const turnItems = yield* sql<PayloadRow>`
5072:               SELECT payload_json FROM orchestration_v2_projection_turn_items
5073:               -- Look up one run's items by key, not by walking the thread's who
… (2676 more characters in traces.json.gz)
```

## Turn 4

Thinking:

```
I'm settling where the fix for finding 7 belongs: the source run's message needs to be loaded in getTurnStartContext, so the location I'll cite is ProjectionStore.ts:5087 rather than ProviderTurnStartService.ts:1456. That leaves 11 findings, since 4 and 5 are merging.


```

I reviewed the 12 confirmed findings and merged them into 11 distinct defects; nothing was dropped and nothing new was added. Findings [4] and [5] are the only duplicates. Both say the "was this request already accepted?" check only looks at the new provider thread, so switching providers before Resume resends a request the old provider already accepted. One change fixes both.

The rest stay separate because each needs its own fix:

- **[6] vs [4]/[5]:** both make the same accepted-or-unsent decision come out wrong, but for different reasons. [6] counts a provider turn as delivered too early, before the provider actually gets the prompt. [4]/[5] look at the wrong provider thread.
- **[1] vs [11]:** both are empty-prompt risks, but in different adapters (Claude and OpenCode), with separate fixes.
- **Location changes:** I moved two findings to where the fix belongs.
  - [7] now points at the message query in `ProjectionStore.getTurnStartContext`, because that query is what fails to load the stopped run's message.
  - [2] now points at `ProviderSessionManager.ts` line 2317. That is where the `startTurn` wrapper is at this commit; the finding's line 2188 is not.

```json
{"findings": [
{"file": "apps/server/src/orchestration-v2/Adapters/ClaudeAdapterV2.ts", "line": 12123, "title": "Claude Resume always replaces the live process and fails while background tasks or subagents are still running", "body": "Trigger: a Claude run is stopped (interrupt, not close, so `existing.stopping` stays false) or hits a usage limit while its live query process still has background shells or subagents running, and the user presses Resume. Both reuse branches in openQuery now start with `!turnInput.resume &&`, so the matching live process is never reused. openQuery then reaches the replacement guard `if (existing !== null && (existing.nativeThreadId === nativeThreadId || ...) && !existing.stopping && (yield* liveProcessRunsBackgroundWork(existing))) { return yield* new ClaudeBackgroundWorkBlocksQueryReplacementError(); }`. The continuation run fails with a misleading 'model or setting change' message. Before this PR, the 'Continue where you left off.' prompt went through startTurn and reused the live process. The failed continuation can't be resumed again either, because the Orchestrator only accepts an `interrupted` source or a `failed` source whose failure class is usage_limit.", "sources": [0]},
{"file": "apps/server/src/orchestration-v2/Adapters/ClaudeAdapterV2.ts", "line": 12495, "title": "Claude Resume after a usage limit sends an empty-content user message with no interrupted-turn marker", "body": "A usage-limited source run's transcript has no '[Request interrupted…]' rows, so `claudeResumeSessionAt` returns undefined and resumeSessionAt falls back to the stored head. The adapter still offers `message: { role: \"user\" as const, content: [] }` with `CLAUDE_CODE_RESUME_INTERRUPTED_TURN: \"1\"`. Whether the CLI continues, ends with an empty turn, or rejects the empty content depends on the Claude CLI's interrupted-turn detection, which the repo doesn't show. A live run of Resume after a Claude usage limit would settle it.", "sources": [1]},
{"file": "apps/server/src/orchestration-v2/ProviderSessionManager.ts", "line": 2317, "title": "resumeTurn bypasses the session manager's busy/hold/metrics wrapper", "body": "decorateRuntime returns `{ ...runtime, ..., startTurn: (input) => observeActivity(... ensureThreadAttached ...).pipe(Effect.andThen(holdThreadLoaded(...)), Effect.andThen(Effect.acquireUseRelease(markBusy(...), () => runtime.startTurn(input).pipe(turnMetrics(...)), ... markIdle ...))) }` but does not wrap `resumeTurn`. The adapter's raw `resumeTurn: (input) => runtime.startTurn(ProviderAdapter.resumeTurnInput(input))` passes through the spread and calls the undecorated adapter startTurn. ProviderTurnStartService (`session.resumeTurn({ ...resumeInput, messageId })`) and RunExecutionService (`input.session.resumeTurn?.(...)`) both call it. A natively resumed turn is never added to busyTurns. The idle fiber is not cancelled, and `releaseIfStillIdle` checks only `entry.busyTurns.size > 0`, so the session can be released during the resumed turn after idleTimeoutMs of provider silence. Thread hold/unload and the markIdle-on-failure path are also skipped, and turn metrics are not counted.", "sources": [2]},
{"file": "apps/server/src/orchestration-v2/ProviderTurnStartService.ts", "line": 1454, "title": "Unsent original request is lost when its manual continuation is also interrupted before acceptance", "body": "Trigger: run A is interrupted before the provider accepts it. Resume creates continuation B, which resends A's request, and B is also interrupted before acceptance. The Orchestrator only accepts a resume from the latest executed run, so the next Resume targets B. B has `manualContinuationOfRunId = A`, and the guard `resumeSource.manualContinuationOfRunId === undefined &&` excludes it without following the chain back to A. So `unsentResumeMessage` is undefined and `resume: run.manualContinuationOfRunId !== undefined && unsentResumeMessage === undefined` is true. A native-capable provider gets an empty resume for a request it never received, and an unsupported provider fails with ProviderResumeUnsupportedError instead of resending. B's own message is the empty resume message, so the fix has to walk the continuation chain back to the original run.", "sources": [3]},
{"file": "apps/server/src/orchestration-v2/ProviderTurnStartService.ts", "line": 1455, "title": "Resuming on a different provider resends a request the old provider already accepted", "body": "Trigger: provider A accepts the request in run A, the user stops it, picks another provider in the composer, and presses Resume. useComposerResume sends the composer's modelSelection, so the resume run targets provider B's thread. `acceptedAttempts` is filtered to that thread (`source.providerThreadId === providerThread.id && deliveredAttemptIds.has(source.id)`), so `!acceptedAttempts.some((attempt) => attempt.runId === resumeSource.id)` holds even though A was delivered. A's message becomes `unsentResumeMessage` and is resent as `withInlineContext(context, userText)`, on top of a handoff summary that already carries A's request and the old provider's partial work. The new provider is told to redo the request, which can repeat side effects, and the unsupported-resume check is skipped. The intended switch path is the context followed by empty text. Today the missing message load (see the getTurnStartContext finding) hides this for ordinary messages, but it triggers for messages that query does load, such as `/goal ...`. Fix: check acceptance against the source run's own provider thread, or across all threads.", "sources": [4, 5]},
{"file": "apps/server/src/orchestration-v2/ProviderTurnStartService.ts", "line": 1455, "title": "Provider turn emitted before prompt admission makes an unsent request look delivered", "body": "deliveredAttemptIds comes from `projection.providerTurns.map((turn) => turn.runAttemptId)`. OpenCode calls `emitProviderTurn(state, turn, \"running\", null)` before `submitPrompt`, which first resolves the model variant and may load commands over the network. Claude's attachTurn emits `provider_turn.updated` running before `querySession.query.offer(userMessage, ...)`. A stop in that window leaves a provider turn for a prompt the provider never got, so `!acceptedAttempts.some(...)` is false and Resume takes the native-resume or unsupported path instead of resending the original request. Confirming it needs a stop during that window and a check that the native session lacks the prompt.", "sources": [6]},
{"file": "apps/server/src/orchestration-v2/ProjectionStore.ts", "line": 5087, "title": "Stopped run's original message is not loaded, so unsent requests are never resent", "body": "getTurnStartContext loads only `message_id IN (SELECT json_extract(payload_json, '$.userMessageId') FROM orchestration_v2_projection_runs WHERE thread_id = ${threadId} AND run_id = ${runId})` plus `/compact` and `/goal*` user messages. The resume source run's message is not among them. For an ordinary request stopped before provider acceptance, `projection.messages.find((source) => source.id === resumeSource.userMessageId)` in ProviderTurnStartService.ts:1456 returns undefined. Resume then fails with ProviderResumeUnsupportedError for providers without resumeTurn, or runs with `resume: true` and an empty prompt, instead of resending the original text and attachments. The test harness puts the original message in its mock projection, so the tests miss this.", "sources": [7]},
{"file": "apps/server/src/orchestration-v2/ProviderTurnStartService.ts", "line": 1459, "title": "Handoff budget ignores the recovered original request and attachments", "body": "The budget effect calls handoffBudget with `userText` and `attachments: message.attachments`, where `message` is the empty resume message. In the resumed-session path `context.budget = yield* Effect.cached(context.budget)` is evaluated by the fit probe before `userText` is reassigned to the unsent original. The attachments are always the resume message's (empty), never `providerMessage.attachments`. handoffBudget subtracts `Buffer.byteLength(JSON.stringify(input.userText)) + attachmentTokenAllowance(input.attachments)`, so a large resent request or attachment is not counted. Reaching this needs the unsent path and a request big enough to use up the `Math.max(16_000, Math.ceil(window / 4))` reserve.", "sources": [8]},
{"file": "apps/server/src/orchestration-v2/ProviderTurnStartService.ts", "line": 1480, "title": "Unsent resumed request is both in the retry handoff and resent as the prompt", "body": "Trigger: Resume on a run that was stopped or usage-limited before any attempt was accepted. unsentResumeMessage is set and userText/attachments are replaced with the original message. The same source run also matches missedRuns (`source.ordinal < run.ordinal && source.providerThreadId === providerThread.id && (source.status === \"failed\" || source.status === \"interrupted\") && !deliveredAttemptIds.has(source.activeAttemptId)`). Its user_message turn item is not excluded, so `const retryHandoff = resumedRetryHandoff ?? (yield* prepareRetryHandoff(handoffContext));` puts the original request into the history handoff. startWithHandoffs then sends `withInlineContext(context, userText)`, or injects that history first. Either way the provider receives the original request twice: as history and as the new user message. The unit test misses this because its getTurnStartHistory mock returns [].", "sources": [9]},
{"file": "apps/server/src/orchestration-v2/Orchestrator.ts", "line": 6967, "title": "Manual Resume becomes a notification, so its model-switch divider is dropped and later dividers are computed from the wrong run", "body": "Trigger: the user stops a run on model A, picks model B or a different effort on the same provider instance, and presses Resume. The manual-continuation guard accepts the model change, and the PR always sets a notification: `const notification = command.manualContinuationOfRunId === undefined ? command.notification : { source: { kind: \"system\" }, outcome: \"updated\", summary: \"Resumed thread\" };`. The stored message carries it, so `notificationTurnItem(turnItem, message, ...)` turns the user_message (which had `...modelSwitchSince(projection, modelSelection)`) into a notification and strips `modelSwitch`. No divider is shown for the switch. On the next real message, `modelSwitchSince` skips the resume run (`if (!shown.has(run.userMessageId) && run.contextHandoffId === null) continue;`) and compares against the stopped run. The A→B divider then appears on the wrong message, or disappears if the user switched back.", "sources": [10]},
{"file": "packages/provider-opencode/src/server/adapter.ts", "line": 2893, "title": "OpenCode native resume sends an empty prompt that some model providers may reject", "body": "On a manual Resume of a stopped OpenCode thread whose original request was already accepted, `if (turnInput.resume) return [];` in resolvePromptParts skips the `throw protocolError(\"OpenCode turns require text or at least one valid attachment\")` guard. The v2 adapter likewise sends `turnInput.resume ? \"\" : yield* promptText(turnInput)` (packages/provider-opencode/src/server/v2/adapter.ts:4501). OpenCode then gets a prompt with no parts. If OpenCode forwards an empty user message, or drops it so the conversation ends on the interrupted assistant turn, model providers that reject empty content or assistant-final conversations (some Anthropic models) would fail the resumed turn. This depends on OpenCode's message conversion and the upstream API, which this repo doesn't contain.", "sources": [11]}
]}
```
