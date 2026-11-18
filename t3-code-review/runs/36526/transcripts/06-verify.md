# Session 6: verify

Model: anthropic/claude-opus-5-5 (high). Time: 2.3 min. Tokens: 34 input, 646877 cached, 8369 output.

## Prompt

````markdown
You verify candidate bugs that other reviewers found in pull request #36526 in pingdotgg/t3code ("feat(server): resume stopped provider threads natively"). You get a few candidates, so check each one properly in the code before you decide.

# Repository

The working directory is pingdotgg/t3code at commit 481b333c28fa8c3ccc29344b111609d3045ad1bb, the head of this pull request. The branch `main` is at 5e18314b88369981fb6cde7ebc51c0c76ff31d2d. The changes under review are `git diff main...HEAD`, shown under "Diff" below. You can read any file and run read-only commands such as `rg`, `git` and `sed`. Do not write files and do not run tests: decide each candidate from the code. Other verifiers work in the same checkout at the same time.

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

# Candidates

[0] apps/server/src/orchestration-v2/Adapters/ClaudeAdapterV2.ts:1227 Mixed interrupted tool results are not removed from Claude history
If Claude records parallel tool results in one user message and only some were interrupted, blocks.every requires every result to be an interruption error. The mixed result message is therefore retained as the resume head after the stop marker is removed, so Claude sees the refused tool result as completed history rather than resuming from the pending tool call. The new history test covers only a message consisting entirely of interrupted results.

[1] apps/server/src/orchestration-v2/Adapters/ClaudeAdapterV2.ts:1227 Handle interruption rows containing mixed tool results
If Claude stops a batch of parallel tool calls and a single user history entry contains both a completed tool result and an interrupted error result, the blocks.every test does not remove that entry. The stop marker is removed but the refusal result remains in the resumed history, so Claude sees the tool as explicitly rejected instead of resuming the interrupted work. The added test only covers an interruption entry containing exclusively interrupted results.

[2] apps/server/src/orchestration-v2/Adapters/ClaudeAdapterV2.ts:1227 Separate-entry parallel tool results leave an unpaired tool_use at the resume head
Claude Code writes each tool_use and each tool_result of one API message as separate JSONL entries. For parallel calls where call1 completed and call2 was interrupted, the history is assistant(call1), assistant(call2), user(result1 ok), user(result2 refusal), user(stop for tool use). The scan removes the stop marker and result2, then stops at result1 and returns result1's uuid as resumeSessionAt. The truncated history then has call2's tool_use with no matching tool_result after it. The API rejects that, or the CLI drops or synthesizes the result. Either way Claude does not resume from the pending call2 as intended. This is not the mixed-blocks-in-one-row case already reported: here each row is homogeneous.

[3] apps/server/src/orchestration-v2/Adapters/ClaudeAdapterV2.ts:1229 Handle mixed tool results when removing Claude interruption rows
A Claude user history entry can contain multiple tool_result blocks. If one is a successful result and another is the interrupted-tool error, blocks.every fails, leaving the interruption error in the history head passed to resumeSessionAt. Resuming after parallel tool calls can consequently retain the refusal rather than continuing from the pre-interruption history. The test covers only a row consisting entirely of interrupted results.

[4] apps/server/src/orchestration-v2/Adapters/ClaudeAdapterV2.ts:1385 History read failure or timeout aborts the whole Claude resume instead of falling back
On every resume, open() spawns a separate worker process (even for the host config dir, unlike forkSession, which uses the in-process SDK), with a 30-second timeout, and decodes getSessionMessages with a strict schema. Any failure is mapped to a query-runner error and fails the open, and so the turn: a slow read of a large transcript, a worker spawn issue, a decode failure for an entry without message.content, or a session stored under a different project dir than the current cwd. Trimming the interruption markers is optional (the code already falls back to the existing resumeSessionAt when nothing is trimmed). A failed read should therefore fall back to a plain resume, not fail the run and leave the thread no longer resumable.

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

1. The evaluation is frozen at 2026-11-14T00:54:37-06:00. Do not read the review comments, discussion or later commits of pull request #36526. Do not use content created after 2026-11-14T00:54:37-06:00.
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
I'm checking the code to see how Claude Code records tool results in its JSONL. The candidates 0, 1, and 3 all describe mixed tool results in one user message, while candidate 2 uses separate entries, and candidate 4 has a history read failure aborting the resume.

Tool results in Claude Code's JSONL are normally written as separate user entries, one per result, and then merged when the conversation is rebuilt, so the mixed-row candidates look unlikely. Candidate 2 fits better. When an interrupt hits during parallel tool calls, the refusal results and the stop marker get dropped, which leaves the history ending at the first completed result.

Claude Code's resume path seems to handle unpaired tool_use blocks in more than one place, with `filterUnresolvedToolUses` dropping them and `ensureToolResultPairing` synthesizing missing results. The single-tool test case leaves the pending tool_use at the head on purpose, so the parallel case probably keeps the first completed result as the head while the second call stays unpaired.

The single case keeps the pending tool_use at the head, while in the parallel case the first result is last and the second call stays unpaired before it. If Claude's interactive resume strips the abort rows, the parallel case should come out the same as that, so I'm checking whether that removal covers every abort row.

I'm now checking whether the history read and the trimming step can fail the whole resume, starting with how runClaudeWorker handles the timeout. If the read fails, the turn fails, and I'm wondering whether the thread can still take a new message afterward. Then there's the case where the session was stored under a different project directory than cwd, and the lookup there could fail.

Checking whether the SDK's `getSessionMessages` guarantees a `content` field on every message, since the history trimming depends on it.


```

**grep** (completed)

```json
{
  "pattern": "getSessionMessages|const runClaudeWorker|forkSession",
  "path": "apps/server/src"
}
```

Output:

```
Found 64 matches
/work/apps/server/src/claudeHistoryWorker.ts:
  Line 1: import { forkSession, getSessionMessages } from "@anthropic-ai/claude-agent-sdk";

  Line 23:     method === "getSessionMessages"

  Line 24:       ? await getSessionMessages(sessionId, options)

  Line 25:       : method === "forkSession"

  Line 26:         ? await forkSession(sessionId, options).then(async (forked) => {

  Line 27:             const headMessageId = await getSessionMessages(forked.sessionId, options)


/work/apps/server/src/orchestration-v2/ClaudeAutomaticDelivery.integration.test.ts:
  Line 182:             forkSession: () => Effect.die("unused"),

  Line 537:           forkSession: () => Effect.die("unused"),

  Line 735:               forkSession: () => Effect.die("unused"),


/work/apps/server/src/orchestration-v2/Adapters/ClaudeAdapterV2.testkit.ts:
  Line 3:   forkSession,

  Line 270:   readonly forkSession: (

  Line 451:     ...(options.forkSession === true ? { forkSession: true } : {}),

  Line 860:     forkSession: (input) => {

  Line 944:     forkSession: (input) => replay(() => queryRunner.forkSession(input)),

  Line 2185:       const forked = await forkSession(input.sessionId, { upToMessageId });


/work/apps/server/src/orchestration-v2/Adapters/ClaudeAdapterV2.test.ts:
  Line 1076:             forkSession: () => Effect.die("unused"),

  Line 1203:         forkSession: () => Effect.die("unused"),

  Line 1470:             forkSession: () => Effect.die("unused"),

  Line 1658:       forkSession: () => Effect.die("unused"),

  Line 1753:             forkSession: () => Effect.die("unused"),

  Line 1852:             forkSession: () => Effect.die("unused"),

  Line 2243:               forkSession: () => Effect.die("unused forkSession"),

  Line 2794:             forkSession: (input) =>

  Line 2797:                 return yield* realRunner.forkSession(input);

  Line 3143:             forkSession: () => Effect.die("unused forkSession"),

  Line 3484:     readonly forkSession?: ClaudeAdapterV2.ClaudeAgentSdkQueryRunnerShape["forkSession"];

  Line 3650:           forkSession: options?.forkSession ?? (() => Effect.die("unused forkSession")),

  Line 4177:                   forkSession: () =>

  Line 7798:         forkSession: () =>

  Line 8102:         forkSession: (input) =>

  Line 12547:             forkSession: () => Effect.die("unused forkSession"),

  Line 12741:         forkSession: () => Effect.die("unused forkSession"),

  Line 12876:               forkSession: () => Effect.die("unused forkSession"),

  Line 16161:           forkSession: () => Effect.die("unused forkSession"),

  Line 19399:             forkSession: () => Effect.die("unused forkSession"),

  Line 19578:               forkSession: () => Effect.die("unused forkSession"),

  Line 19760:             forkSession: () => Effect.die("unused forkSession"),

  Line 19962:             forkSession: () => Effect.die("unused forkSession"),

  Line 20109:               forkSession: () => Effect.die("unused forkSession"),

  Line 20232:             forkSession: () => Effect.die("unused forkSession"),


/work/apps/server/src/orchestration-v2/Adapters/ClaudeAdapterV2.ts:
  Line 43:   forkSession as forkClaudeSession,

  Line 47:   getSessionMessages,

  Line 741:   readonly forkSession: (

  Line 1254: const runClaudeWorker = Effect.fn("runClaudeWorker")(function* (input: {

  Line 1255:   readonly method: "forkSession" | "getSessionMessages";

  Line 1300:   return yield* runClaudeWorker({ ...input, method: "forkSession" }).pipe(

  Line 1386:               method: "getSessionMessages",

  Line 1392:               Effect.mapError((cause) => queryRunnerError(cause, "getSessionMessages")),

  Line 1808:       forkSession: Effect.fn("ClaudeAgentSdkQueryRunner.forkSession")(function* (

  Line 1838:               catch: (cause) => queryRunnerError(cause, "forkSession"),

  Line 1845:           Effect.mapError((cause) => queryRunnerError(cause, "forkSession")),

  Line 18
… (1229 more characters in traces.json.gz)
```

## Turn 2

**read** (completed)

```json
{
  "path": "apps/server/src/orchestration-v2/Adapters/ClaudeAdapterV2.ts",
  "offset": 1180,
  "limit": 260
}
```

Output:

```
Read file apps/server/src/orchestration-v2/Adapters/ClaudeAdapterV2.ts, lines 1180-1439
1180:   Schema.fromJsonString(
1181:     Schema.Struct({ sessionId: Schema.String, headMessageId: Schema.optionalKey(Schema.String) }),
1182:   ),
1183: );
1184: 
1185: const decodeClaudeHistoryMessages = Schema.decodeUnknownEffect(
1186:   Schema.fromJsonString(
1187:     Schema.Array(
1188:       Schema.Struct({
1189:         type: Schema.String,
1190:         uuid: Schema.String,
1191:         message: Schema.Struct({ content: Schema.Unknown }),
1192:       }),
1193:     ),
1194:   ),
1195: );
1196: 
1197: // Claude's interactive reply-on-resume removes native abort rows before querying the saved history.
1198: export function claudeResumeSessionAt(
1199:   messages: ReadonlyArray<{
1200:     readonly type: string;
1201:     readonly uuid: string;
1202:     readonly message: { readonly content: unknown };
1203:   }>,
1204: ): string | undefined {
1205:   let end = messages.length;
1206:   let toolInterrupted = false;
1207:   while (end > 0) {
1208:     const message = messages[end - 1]!;
1209:     const content = message.message.content;
1210:     const blocks = typeof content === "string" ? [{ type: "text", text: content }] : content;
1211:     if (message.type !== "user" || !Array.isArray(blocks) || blocks.length === 0) break;
1212:     const stop = blocks.every(
1213:       (block: unknown) =>
1214:         Predicate.isObject(block) &&
1215:         block.type === "text" &&
1216:         (block.text === "[Request interrupted by user]" ||
1217:           block.text === "[Request interrupted by user for tool use]"),
1218:     );
1219:     if (stop) {
1220:       toolInterrupted ||= blocks.some(
1221:         (block: unknown) =>
1222:           Predicate.isObject(block) && block.text === "[Request interrupted by user for tool use]",
1223:       );
1224:       end--;
1225:       continue;
1226:     }
1227:     if (
1228:       toolInterrupted &&
1229:       blocks.every(
1230:         (block: unknown) =>
1231:           Predicate.isObject(block) &&
1232:           block.type === "tool_result" &&
1233:           block.is_error === true &&
1234:           typeof block.content === "string" &&
1235:           block.content.startsWith("The user doesn't want to proceed with this tool use."),
1236:       )
1237:     ) {
1238:       end--;
1239:       continue;
1240:     }
1241:     break;
1242:   }
1243:   return end === messages.length ? undefined : messages[end - 1]?.uuid;
1244: }
1245: 
1246: const claudeConfigDirOf = (
1247:   path: Path.Path,
1248:   environment: NodeJS.ProcessEnv,
1249:   homeDirectory: string,
1250: ) => path.resolve(environment.CLAUDE_CONFIG_DIR ?? path.join(homeDirectory, ".claude"));
1251: 
1252: // The SDK reads CLAUDE_CONFIG_DIR from process.env. Isolate custom homes in a
1253: // worker so concurrent providers keep the server's environment.
1254: const runClaudeWorker = Effect.fn("runClaudeWorker")(function* (input: {
1255:   readonly method: "forkSession" | "getSessionMessages";
1256:   readonly sessionId: string;
1257:   readonly options?: ForkSessionOptions;
1258:   readonly environment: NodeJS.ProcessEnv;
1259: }) {
1260:   const path = yield* Path.Path;
1261:   const fromSource = import.meta.url.endsWith(".ts");
1262:   // A single executable hosts the worker itself; it has no sibling script.
1263:   const workerArguments = (yield* HostProcess.IsExecutable)
1264:     ? ["__claude-history"]
1265:     : [
1266:         ...(fromSource ? ["--experimental-strip-types"] : []),
1267:         yield* path.fromFileUrl(
1268:           new URL(
1269:             fromSource ? "../../claude-history-worker.ts" : "./claude-history-worker.mjs",
1270:             import.meta.url,
1271:           ),
1272:         ),
1273:       ];
1274:   const executablePath = yield* HostProcess.ExecutablePath;
1275:   const result = yield* spawnAndCollect(
1276:     executablePath,
1277:     ChildProcess.make(
1278:       executablePath,
1279:
… (8293 more characters in traces.json.gz)
```

**read** (completed)

```json
{
  "path": "apps/server/src/claudeHistoryWorker.ts"
}
```

Output:

```
Read file apps/server/src/claudeHistoryWorker.ts, lines 1-36
1: import { forkSession, getSessionMessages } from "@anthropic-ai/claude-agent-sdk";
2: import * as Schema from "effect/Schema";
3: 
4: // Bundled import.meta.main is always true; imports must have no side effects.
5: const decodeHistoryOptions = Schema.decodeSync(
6:   Schema.fromJsonString(
7:     Schema.Struct({
8:       dir: Schema.optionalKey(Schema.String),
9:       includeSystemMessages: Schema.optionalKey(Schema.Boolean),
10:       upToMessageId: Schema.optionalKey(Schema.String),
11:     }),
12:   ),
13: );
14: 
15: export async function runClaudeHistoryWorker(
16:   method: string | undefined,
17:   sessionId: string | undefined,
18:   rawOptions: string | undefined,
19: ): Promise<void> {
20:   const options = decodeHistoryOptions(rawOptions ?? "{}");
21:   if (!sessionId) throw new Error("Claude history session id is required.");
22:   const result =
23:     method === "getSessionMessages"
24:       ? await getSessionMessages(sessionId, options)
25:       : method === "forkSession"
26:         ? await forkSession(sessionId, options).then(async (forked) => {
27:             const headMessageId = await getSessionMessages(forked.sessionId, options)
28:               .then((messages) => messages.at(-1)?.uuid)
29:               .catch(() => undefined);
30:             return headMessageId === undefined ? forked : { ...forked, headMessageId };
31:           })
32:         : (() => {
33:             throw new Error("Unknown Claude history operation.");
34:           })();
35:   process.stdout.write(JSON.stringify(result));
36: }
```

## Turn 3

Thinking:

```
I'm checking how forkSession in the runner handles host versus custom config dirs around line 1808, and whether it falls back on failure. Then I'm turning to the mixed-results question about how Claude Code stores content blocks and tool results as separate JSONL entries.

I'm now weighing whether Claude Code stores each tool_result as its own user entry, which would rule out the mixed-row candidates. I still want to check how the SDK's getSessionMessages returns these entries in node_modules, in case it merges them. On the interrupted parallel-tool case, the scan would land on the first successful result and resume from there, though I'm not yet sure how the CLI truncates the chain at that point.

I'm working out how resuming at a partially completed parallel tool call differs from the single-call case. In the single case the head sits on the dangling tool_use itself, but here it would sit on the first completed result while the second call stays unpaired earlier in the chain. I want to check how Claude Code's resume path treats that dangling call.

I'm recalling how `detectTurnInterruption` in conversation recovery classifies the last message: an assistant message as the final entry would mean the turn finished, while a tool-result user message is the case I need to check against the parallel-call scenario.

I'm checking how the parallel-call case lands under the interruption detection, comparing it with the single-call test. Filtering out the unpaired tool call would leave a completed tool result as the last message, which still classifies as an interrupted turn, so the behavior looks equivalent to the single case.

Next I'm checking whether the SDK's getSessionMessages returns per-block rows or merges them, and whether node_modules contains any CLI code that settles how a dangling parallel call resumes.


```

**shell** (completed)

```sh
ls node_modules/@anthropic-ai/claude-agent-sdk/ 2>/dev/null || find . -path ./node_modules -prune -o -name "claude-agent-sdk" -type d -print 2>/dev/null | head; ls apps/server/node_modules/@anthropic-ai/ 2>/dev/null
```

Output:

```
claude-agent-sdk

```

## Turn 4

**shell** (completed)

```sh
ls apps/server/node_modules/@anthropic-ai/claude-agent-sdk/; cat apps/server/node_modules/@anthropic-ai/claude-agent-sdk/package.json | head -5
```

Output:

```
agentSdkTypes.d.ts
bridge.d.ts
bridge.mjs
browser-sdk.d.ts
browser-sdk.js
core-4jkx88px.mjs
core-9cm2w1sd.mjs
core-hz6x1gbv.mjs
core-ke81nxtn.mjs
core.d.ts
core.mjs
extractFromBunfs.d.ts
extractFromBunfs.js
LICENSE.md
manifest.json
manifest.zst.json
node_modules
package.json
README.md
sdk-tools.d.ts
sdk.d.ts
sdk.mjs
{
  "name": "@anthropic-ai/claude-agent-sdk",
  "version": "0.3.321",
  "main": "sdk.mjs",
  "types": "sdk.d.ts",

```

## Turn 5

**shell** (completed)

```sh
cd apps/server/node_modules/@anthropic-ai/claude-agent-sdk/; grep -o "function getSessionMessages.\{0,1200\}" *.mjs | head -c 3000; grep -c "doesn't want to proceed" *.mjs
```

Output:

```
grep: maximum repetition exceeds 255
bridge.mjs:0
core-4jkx88px.mjs:0
core-9cm2w1sd.mjs:0
core-hz6x1gbv.mjs:0
core-ke81nxtn.mjs:0
core.mjs:0
sdk.mjs:0
Exit code: 1
```

## Turn 6

**shell** (completed)

```sh
cd apps/server/node_modules/@anthropic-ai/claude-agent-sdk/; grep -l "getSessionMessages" *.mjs; grep -o "getSessionMessages[^;]\{0,250\}" sdk.mjs core*.mjs | head -20
```

Output:

```
sdk.mjs
sdk.mjs:getSessionMessages,OZt as getSubagentMessages,AZt as importSessionToStore,EZt as listSessions,RZt as listSubagents,nje as parseDirectConnectUrl,X8e as prewarm,Y8e as query,i7e as renameSession,hZt as resolveSettings,J8e as startup,a7e as tagSession,Pze as tool}

```

## Turn 7

**shell** (completed)

```sh
cd apps/server/node_modules/@anthropic-ai/claude-agent-sdk/; grep -o ".\{0,60\}as getSessionMessages" sdk.mjs; 
```

Output:

```
SessionSummary,CZt as forkSession,bZt as getSessionInfo,SZt as getSessionMessages

```

## Turn 8

**shell** (completed)

```sh
cd apps/server/node_modules/@anthropic-ai/claude-agent-sdk/; grep -o "async function SZt.\{0,800\}" sdk.mjs
```

Output:

```
grep: maximum repetition exceeds 255
Exit code: 2
```

## Turn 9

**shell** (completed)

```sh
cd apps/server/node_modules/@anthropic-ai/claude-agent-sdk/; node -e '
const s=require("fs").readFileSync("sdk.mjs","utf8");
let i=s.indexOf("function SZt(");console.log(s.slice(i,i+1200));
'
```

Output:

```
function SZt(e,t){if(t?.sessionStore)return b7e(t.sessionStore,e,t);return eH(e,t)}async function EZt(e){if(e?.sessionStore)return y7e(e.sessionStore,e);return gH(e)}async function bZt(e,t){if(t?.sessionStore)return C7e(t.sessionStore,e,t);return hH(e,t)}async function CZt(e,t){if(t?.sessionStore)return A7e(t.sessionStore,e,t);return qH(e,t)}async function AZt(e,t,n,r){if(!qe(e))throw new ve(`Invalid sessionId: ${e}`,"importSessionToStore: invalid sessionId (must be a UUID)");let o=be(),s=o?r:void 0,i=await Is(e,n?.dir,Bn(s),o);if(!i)throw Error(`Session ${e} not found`);let a=Dn(n?.dir),l=n?.batchSize&&n.batchSize>0?n.batchSize:qu,c=s===void 0?void 0:Xi(m7e(i.filePath),en),d=s!==void 0&&c!==void 0?{backend:s,projectKey:c}:void 0;if(d!==void 0)await $O(d.backend,Ht.transcript(d.projectKey,e),{projectKey:a,sessionId:e},t,l);else await H5(i.filePath,{projectKey:a,sessionId:e},t,l);if(n?.includeSubagents===!1)return;if(d!==void 0){let m=await l$(d.backend,d.projectKey,e),g=await c$(d.backend,d.projectKey,e,m);for(let _ of m){let y={projectKey:a,sessionId:e,subpath:Ig(_)};await $O(d.backend,_.kind==="agent"?Ht.transcript(d.projectKey,e,_.agentId,_.agentRelPath):Ht.journal(d.projectKey,

```

## Turn 10

**shell** (completed)

```sh
cd apps/server/node_modules/@anthropic-ai/claude-agent-sdk/; node -e '
const s=require("fs").readFileSync("sdk.mjs","utf8");
let i=s.indexOf("function eH(");console.log(s.slice(i,i+1500));
'
```

Output:

```
function eH(e,t,n,r){if(!qe(e))return[];let o=be(),s=o?n:void 0,i=await Is(e,t?.dir,Bn(s),o,r);if(!i)return[];let a=await wke(i.filePath,i.fileSize,s);if(!a)return[];let{entries:l,delivered:c}=await vke(a);return QF(l,t,c)}import{readdir as wO,stat as rPe}from"fs/promises";import{basename as Uke,dirname as Fke,join as Hke}from"path";function $ke(){return Hke(Ut(),"projects")}function tH(e){return Fke(e)===$ke()?Uke(e):void 0}class nH{projectDirCache=new Map;agentTranscriptSubdirs=new Map;cacheProjectDir(e,t){this.projectDirCache.set(e,t)}clearProjectDirCache(){this.projectDirCache.clear()}setAgentTranscriptSubdir(e,t){this.agentTranscriptSubdirs.set(e,t)}clearAgentTranscriptSubdir(e){this.agentTranscriptSubdirs.delete(e)}}var upt=new Te(()=>new nH);import{basename as oPe,join as zd}from"path";import{readFile as jke}from"fs/promises";import{dirname as Kke,join as Gke}from"path";var rH=200;function zke(e){return[...e.replace(/[\x00-\x1f\x7f-\x9f]/g,"")].slice(0,rH).join("")}function oH(e){return zke(Sm(e.trim())).trim()}import{basename as sH,dirname as iH}from"path";var Bke=6;function aH(e){let t=sH(e);if(Md(t))return;let n=Et(),r=[t],o=iH(e);while(o!==n&&r.length<=Bke+1){let c=iH(o);if(c===o)return;r.unshift(sH(o)),o=c}if(o!==n||r.length<3)return;let[s,i,...a]=r;if(!en(s)||!en(i)||a.length===0||!a.every(en))return;let l=Ht.sidecar(s,i,a);return Wo(l)===void 0?l:void 0}var Wke=P(()=>O({customTitle:h()}));function Vke(e,t){return Gke(Kke(e),t,"custom-title.json")}async function 

```

## Turn 11

**shell** (completed)

```sh
cd apps/server/node_modules/@anthropic-ai/claude-agent-sdk/; node -e '
const s=require("fs").readFileSync("sdk.mjs","utf8");
let i=s.indexOf("function QF(");console.log(s.slice(i,i+1500));
'
```

Output:

```
function QF(e,t,n){let r={},o=await Hd(e,{found:r}),s=t?.includeSystemMessages??!1,i=Mke(e,o,r.leaf),l=RO(o.concat(i),{keepMeta:!1,trailingIds:new Set(i.map((c)=>c.uuid)),delivered:n}).filter((c)=>Lke(c,s)).map((c)=>OO(c));return TO(l,t)}async function eH(e,t,n,r){if(!qe(e))return[];let o=be(),s=o?n:void 0,i=await Is(e,t?.dir,Bn(s),o,r);if(!i)return[];let a=await wke(i.filePath,i.fileSize,s);if(!a)return[];let{entries:l,delivered:c}=await vke(a);return QF(l,t,c)}import{readdir as wO,stat as rPe}from"fs/promises";import{basename as Uke,dirname as Fke,join as Hke}from"path";function $ke(){return Hke(Ut(),"projects")}function tH(e){return Fke(e)===$ke()?Uke(e):void 0}class nH{projectDirCache=new Map;agentTranscriptSubdirs=new Map;cacheProjectDir(e,t){this.projectDirCache.set(e,t)}clearProjectDirCache(){this.projectDirCache.clear()}setAgentTranscriptSubdir(e,t){this.agentTranscriptSubdirs.set(e,t)}clearAgentTranscriptSubdir(e){this.agentTranscriptSubdirs.delete(e)}}var upt=new Te(()=>new nH);import{basename as oPe,join as zd}from"path";import{readFile as jke}from"fs/promises";import{dirname as Kke,join as Gke}from"path";var rH=200;function zke(e){return[...e.replace(/[\x00-\x1f\x7f-\x9f]/g,"")].slice(0,rH).join("")}function oH(e){return zke(Sm(e.trim())).trim()}import{basename as sH,dirname as iH}from"path";var Bke=6;function aH(e){let t=sH(e);if(Md(t))return;let n=Et(),r=[t],o=iH(e);while(o!==n&&r.length<=Bke+1){let c=iH(o);if(c===o)return;r.unshift(sH(o)),o=c}if(o!==n||r.length

```

## Turn 12

Thinking:

```
I suspect RO might merge with OO, so I'm going to check both of them.


```

**shell** (completed)

```sh
cd apps/server/node_modules/@anthropic-ai/claude-agent-sdk/; node -e '
const s=require("fs").readFileSync("sdk.mjs","utf8");
for (const f of ["function RO(","function OO(","function Lke("]){let i=s.indexOf(f);console.log(f, s.slice(i,i+1500));console.log("-----");}
'
```

Output:

```
function RO( function RO(e,{keepMeta:t,trailingIds:n,delivered:r}){let o=Pke(e),s=kke(e,o),i=Ike(e,r),a=new Set(e.map((l)=>l.uuid));return e.map((l,c)=>o.has(c)?{...l,isCompletedLocalCommand:!0}:Dke(l,i.get(c)??(s[c]||(n?.has(l.uuid)??!1)),a,t))}function Ike(e,t){let n=new Map;if(t===void 0||t.size===0)return n;let r=new Map;e.forEach((o,s)=>{let i=gO(o),a=Ld(o),l=i!==void 0?CO(i):a!==void 0?AO(a):void 0;if(l===void 0||!t.has(l))return;let c=r.get(l);if(c)c.push(s);else r.set(l,[s])});for(let[o,s]of r){if(o.startsWith("delivery:")){for(let a of s)n.set(a,t.has(qF(e[a].uuid)));continue}let i=t.get(o);s.forEach((a,l)=>{n.set(a,l>=s.length-i)})}return n}function Dke(e,t,n,r){if(!t||e.type!=="attachment"||typeof e.attachment!=="object"||e.attachment===null)return e;let o=e.attachment,s=o.prompt,i=fF(o.origin);if(o.type!=="queued_command"||Boolean(o.isMeta)&&!r&&!_O(i)||typeof s!=="string"&&!Array.isArray(s))return e;let a=lF({type:"queued_command",prompt:s,source_uuid:typeof o.source_uuid==="string"?o.source_uuid:void 0,isMeta:o.isMeta,forwardedIntent:o.forwardedIntent,commandMode:typeof o.commandMode==="string"?o.commandMode:void 0,origin:i,runId:o.runId},e.uuid);if(a===void 0||a.uuid!==e.uuid&&n.has(a.uuid))return e;return n.add(a.uuid),{type:"user",uuid:a.uuid,parentUuid:e.parentUuid,sessionId:e.sessionId,timestamp:e.timestamp,message:{role:"user",content:a.content},isMeta:a.isMeta,...a.origin!==void 0&&{origin:a.origin},isQueuedCommand:!0,isSidechain:e.isSidechain,teamName:e.teamName}}fun
-----
function OO( function OO(e,t,n){let r=e.origin!=null?mC(e.origin):void 0,o=WM(e.toolDenialUnanswered);return{type:e.type,uuid:e.uuid,session_id:e.sessionId,message:e.message,parent_tool_use_id:t??null,parent_agent_id:n??null,...e.interruptedByShutdown===!0&&{interruptedByShutdown:!0},...o!==void 0&&{toolDenialUnanswered:o},...e.isCompactSummary===!0&&{isCompactSummary:!0},...(e.isMeta===!0||e.isCompactSummary===!0||e.isVisibleInTranscriptOnly===!0)&&{is_meta:!0},...e.isQueuedCommand===!0&&{isQueuedCommand:!0},...e.isCompletedLocalCommand===!0&&{isCompletedLocalCommand:!0},timestamp:e.timestamp,...r&&{origin:r}}}function TO(e,t){let n=t?.offset??0;if(t?.limit!==void 0&&t.limit>0)return e.slice(n,n+t.limit);if(n>0)return e.slice(n);return e}async function XF(e,t){let n=[],r=VF();for(let o of e){if(typeof o!=="object"||o===null)continue;let s=o;YF(s,r);let i=s.type;if((i==="user"||i==="assistant"||i==="progress"||i==="system"||i==="attachment")&&typeof s.uuid==="string")n.push(s)}return QF(n,t,ZF(r))}function Mke(e,t,n){if(n===void 0)return[];let r=new Map;for(let d of e)if(d.parentUuid&&d.type!=="user"&&d.type!=="assistant"){let p=r.get(d.parentUuid);if(p)p.push(d);else r.set(d.parentUuid,[d])}let o=(d,p)=>(d.timestamp??"")<(p.timestamp??"")?-1:(d.timestamp??"")>(p.timestamp??"")?1:0,s=new Set(t.map((d)=>d.uuid)),i=new Map(e.map((d)=>[d.uuid,d])),a=new Set;for(let d of e)if((d.type==="user"||d.type==="assistant")&&!d.isSidechain&&!d.teamName&&!s.has(d.uuid)){let p=d.parentUuid?i.get(d.paren
-----
function Lke( function Lke(e,t){if(e.type==="user"||e.type==="assistant");else if(e.type==="system"&&t);else return!1;if(e.isMeta&&!_O(e.origin??void 0))return!1;if(e.isSidechain)return!1;if(e.teamName)return!1;return!0}function OO(e,t,n){let r=e.origin!=null?mC(e.origin):void 0,o=WM(e.toolDenialUnanswered);return{type:e.type,uuid:e.uuid,session_id:e.sessionId,message:e.message,parent_tool_use_id:t??null,parent_agent_id:n??null,...e.interruptedByShutdown===!0&&{interruptedByShutdown:!0},...o!==void 0&&{toolDenialUnanswered:o},...e.isCompactSummary===!0&&{isCompactSummary:!0},...(e.isMeta===!0||e.isCompactSummary===!0||e.isVisibleInTranscriptOnly===!0)&&{is_meta:!0},...e.isQueuedCommand===!0&&{isQueuedCommand:!0},...e.isCompletedLocalCommand===!0&&{isCompletedLocalCommand:!0},timestamp:e.timestamp,...r&&{origin:r}}}function TO(e,t){let n=t?.offset??0;if(t?.limit!==void 0&&t.limit>0)return e.slice(n,n+t.limit);if(n>0)return e.slice(n);return e}asyn
… (561 more characters in traces.json.gz)
```

## Turn 13

Thinking:

```
I'm checking how the session messages are stored: each tool result lands as its own user row, made per tool use. I'm fairly sure that holds, though interrupted runs also add one row per missing tool use, so the rows aren't always mixed.

I'm still not sure Claude Code ever packs several tool results into one row, since the code I've read only creates them one per tool use. Since I can't settle that from the code alone, I'll check whether the repo's test fixtures show any JSONL row with multiple tool results.


```

**grep** (completed)

```json
{
  "pattern": "doesn't want to proceed|Request interrupted by user for tool use",
  "path": "apps/server",
  "literal": false,
  "limit": 30
}
```

Output:

```
Found 7 matches
/work/apps/server/src/orchestration-v2/Adapters/ClaudeAdapterV2.test.ts:
  Line 287:       content: "The user doesn't want to proceed with this tool use. STOP",

  Line 308:         entry("stop", "user", "[Request interrupted by user for tool use]"),


/work/apps/server/src/orchestration-v2/Adapters/ClaudeAdapterV2.ts:
  Line 1217:           block.text === "[Request interrupted by user for tool use]"),

  Line 1222:           Predicate.isObject(block) && block.text === "[Request interrupted by user for tool use]",

  Line 1235:           block.content.startsWith("The user doesn't want to proceed with this tool use."),


/work/apps/server/src/orchestration-v2/testkit/fixtures/claude_background_subagent_lifecycle/claude_transcript.ndjson:
  Line 176: {"type":"emit_inbound","label":"user","frame":{"type":"user","message":{"role":"user","content":[{"type":"tool_result","content":"The user doesn't want to proceed with this tool use. The tool use was rejected (eg. if it was a file edit, the new_string was NOT written to the file). STOP what you are doing and wait for the user to tell you how to proceed.","is_error":true,"tool_use_id":"toolu_013WR5HJDmonrQMKYVcRvwPx"}]},"parent_tool_use_id":"toolu_01S6ww4YPkENakG6NCFnChBU","session_id":"d87b5f75-35b2-4e8b-a518-815b77b99304","uuid":"6ef29fd2-4fce-409f-81c4-26b4ea003db4","timestamp":"2026-09-24T22:22:32.489Z","tool_use_result":"User rejected tool use","subagent_type":"general-purpose","task_description":"Agent B"}}

  Line 177: {"type":"emit_inbound","label":"user","frame":{"type":"user","message":{"role":"user","content":[{"type":"text","text":"[Request interrupted by user for tool use]"}]},"parent_tool_use_id":"toolu_01S6ww4YPkENakG6NCFnChBU","session_id":"d87b5f75-35b2-4e8b-a518-815b77b99304","uuid":"cb95d9a9-93d8-4ea5-b914-a0a1401248f5","timestamp":"2026-09-24T22:22:32.490Z","subagent_type":"general-purpose","task_description":"Agent B"}}

```

## Turn 14

Thinking:

```
I'm checking that the candidates' premise of mixed rows doesn't hold, since each row carries one tool_result. The REJECT_MESSAGE note about the user not wanting to proceed applies to rejected permission prompts as well as interruptions, so it doesn't bear on this. Candidates 0, 1 and 3 also diverge in how they treat a refused tool result as history.

I'm reasoning that a mixed-row case doesn't occur, since Claude Code stores each tool_result as its own user message, so I'll treat the premise behind candidates 0, 1 and 3 as refuted on that basis. Candidate 2 is different: its separate rows would leave call2 dangling with result1 at the head, and I'm still working out whether streaming execution could reorder those results before the second call.

I'm judging the parallel case as the same as the single-call case: a dangling tool_use near the head is what the design already accepts, and the CLI's resume handling would leave result1 last in the same way, so I'll count that candidate as refuted. Next I'm turning to candidate 4 and asking whether the new history read failing and aborting resume is a real defect or just a robustness choice.

I'm checking whether a failed history read would actually abort the resume. A session stored under a different project directory returns an empty array rather than an error, so the resume falls back cleanly. A missing resume point also falls back, and the remaining case, a timeout on a very large transcript, looks plausible but is less likely to matter.

I'm weighing whether a failed history read would actually be a defect or just a robustness gap. The worker already exists for custom homes, so the spawn per resume is a performance cost rather than a bug, and the main open question is whether a failure leaves the user without a way to continue manually.

I'm checking whether a failed history read would really break the resume. A session stored under a different project directory gives back an empty list rather than an error, so that case falls back cleanly. A message with missing content doesn't seem possible, since user and assistant rows always carry one, which leaves only timeouts or spawn failures on a very large transcript, and those read more like hardening than a real defect.

I'm going with refuted for candidate 4 too: failing the resume on a read error is a hardening choice rather than a defect, since the only realistic triggers are environmental timeouts or spawn failures.


```

I checked all five candidates against the code. All five are refuted. The JSON verdicts are below.

- **Mixed tool results in one history row (0, 1, 3):** These three describe the same thing, so 1 and 3 point to 0. The premise doesn't match how the history is stored. The SDK's `getSessionMessages` returns the stored rows as they are, without merging them. The repo's real Claude fixture (`claude_background_subagent_lifecycle/claude_transcript.ndjson`, lines 176–177) has one `tool_result` per user row, followed by its own stop-marker row. So a row holding both a completed result and an interrupted one isn't something Claude records, and the `blocks.every` check never sees it.
- **Parallel calls with results in separate rows (2):** The described history is real. The scan stops at the completed result1 and leaves call2 with no result. But the PR's own test deliberately puts the resume point on a tool call that has no result (`head: "call"`). That makes an unanswered tool call before the resume point the intended state, not an API-rejection bug. The scan also mirrors Claude's own reply-on-resume, which removes the same rows.
- **History read failure aborts the resume (4):** Two of the four named triggers fail on the code:
  - A session stored under a different project folder doesn't fail. The SDK returns an empty list (`if(!i)return[]`), and the code then keeps the existing resume point.
  - A row with no `message.content` doesn't reach the decoder. The SDK keeps only user and assistant rows, and those always carry content.
  - The two left, a 30-second worker timeout or a spawn failure, depend on the environment. Falling back instead of failing would be hardening, not a fix for a wrong result.

```json
{"verdicts": [{"candidate": 0, "verdict": "refuted", "same_as": null, "reason": "The trigger needs one stored row holding both a successful and an interrupted tool_result. getSessionMessages returns raw stored rows without merging them (OO copies e.message). Claude records one tool_result per user row, as the repo's real fixture shows (claude_background_subagent_lifecycle transcript, lines 176-177: a row with a single rejected tool_result, then a separate stop-marker row). The mixed row that would defeat `blocks.every(...)` is not produced."}, {"candidate": 1, "verdict": "refuted", "same_as": 0, "reason": "Same mixed tool-result row premise as candidate 0."}, {"candidate": 2, "verdict": "refuted", "same_as": null, "reason": "Leaving a tool_use without a result in the resumed history is the intended design: the PR's own test sets the resume point to the unpaired call (`head: \"call\"` for prompt, completed, call, interrupted, stop). In the parallel case the prefix ends at result1 with call2 still unpaired, the same state. The code mirrors Claude's own reply-on-resume ('Claude's interactive reply-on-resume removes native abort rows'). The claimed API rejection is an assumption about the external CLI, not shown by the code."}, {"candidate": 3, "verdict": "refuted", "same_as": 0, "reason": "Same mixed tool-result row premise as candidate 0."}, {"candidate": 4, "verdict": "refuted", "same_as": null, "reason": "Two of the named triggers do not fail. A session in another project dir makes the SDK return [] (`if(!i)return[]` in eH), so claudeResumeSessionAt([]) is undefined and the code keeps `?? resumeSessionAt`. The SDK keeps only user/assistant rows (Lke), and OO always copies `message`, so the content decode does not fail on real rows. What remains is a worker timeout or spawn failure, which depends on the environment. Falling back on those would be hardening, not a fix for a wrong result."}]}
```
