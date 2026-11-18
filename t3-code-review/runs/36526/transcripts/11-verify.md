# Session 11: verify

Model: anthropic/claude-opus-5-5 (high). Time: 2.6 min. Tokens: 48 input, 1158468 cached, 7729 output.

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

[25] apps/server/src/orchestration-v2/ProviderTurnStartService.ts:1776 Automatic usage-limit recovery still sends the fabricated prompt
Only manualContinuationOfRunId sets resume here. UsageLimitRecoveryWorker creates a separate usageLimitContinuationOfRunId run whose text is still "Continue where you left off.", so automatic recovery continues to call startTurn with that new user message even for Claude, Codex, and OpenCode. This reaches the same continuation state through a sibling path and retains the conversation pollution this change removes for manual Resume.

[26] apps/server/src/orchestration-v2/ProviderTurnStartService.ts:1776 Apply native continuation to automatic usage-limit recovery
Automatic usage-limit recovery uses usageLimitContinuationOfRunId, not manualContinuationOfRunId. UsageLimitRecoveryWorker still sends "Continue where you left off.", so this condition routes automatic recovery through startTurn with a synthetic user prompt even for providers that support native resume. The original conversation-pollution problem therefore remains whenever a limit automatically resets.

[27] apps/web/src/components/chat/useComposerResume.ts:141 Do not release held messages merely because resume was accepted
The start-turn command acknowledges the orchestrator dispatch before the provider-turn start effect runs. For an unsupported provider, that effect now settles the continuation as failed, but this code can already release the held queue because the dispatch result was successful. The same sequence exists in mobile resume-thread.ts. Queued messages can therefore run despite the continuation failing, contrary to the intended ordering and the existing client tests' simulated synchronous failure.

[28] packages/provider-core/src/server/notification.ts:225 Resume turned into a notification drops the model-switch divider
Orchestrator now attaches a system notification to every manual resume message, so notificationTurnItem converts the user_message turn item into a notification and strips the `modelSwitch` computed by modelSwitchSince. Clients pass the composer's selected model on Resume. If the user changed model or effort before pressing Resume, the divider never appears. modelSwitchSince also ignores runs whose message is not a shown user_message, so the next real message computes its switch from the stopped run: the divider shows at the wrong place, or not at all if the user switched back. Before this change the Continue user_message carried the switch.

[29] packages/provider-core/src/server/ProviderAdapter.ts:277 Compaction doc comment now documents the new resume error
The new ProviderResumeUnsupportedError class was inserted between the JSDoc '/** The user sent `/compact` to a driver whose session has no native compaction. */' and ProviderCompactionUnsupportedError. The comment now attaches to the resume error, and the compaction error has none.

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
I'm going through the code behind each candidate, beginning with candidates 25 and 26, which both point at UsageLimitRecoveryWorker.


```

**grep** (completed)

```json
{
  "pattern": "Continue where you left off|usageLimitContinuationOfRunId|manualContinuationOfRunId",
  "path": "apps/server/src",
  "include": "*.ts"
}
```

Output:

```
Found 50 matches
/work/apps/server/src/mcp/TaskCancelUsageLimit.integration.test.ts:
  Line 350:             resumed ? ["Review the change", "Continue where you left off."] : ["Review the change"],


/work/apps/server/src/orchestration-v2/RestartContinuation.ts:
  Line 34:   "Continue where you left off. Your last turn was cut short, so a command or other action it started may have finished or may still be running. Before you repeat one that changes state, confirm it did not take effect and is not still running; if you cannot tell, say so instead of repeating it.";


/work/apps/server/src/orchestration-v2/ProviderTurnStartService.test.ts:
  Line 330:     ...(input.manualContinuation ? { manualContinuationOfRunId: RunId.make("stopped-run") } : {}),

  Line 672:           manualContinuationOfRunId: undefined,


/work/apps/server/src/orchestration-v2/DelegatedCompletionDelivery.test.ts:
  Line 3221:               text: "Continue where you left off.",


/work/apps/server/src/orchestration-v2/ProviderTurnStartService.ts:
  Line 1450:         (source) => source.id === run.manualContinuationOfRunId,

  Line 1454:         resumeSource.manualContinuationOfRunId === undefined &&

  Line 1459:         run.manualContinuationOfRunId !== undefined &&

  Line 1776:         resume: run.manualContinuationOfRunId !== undefined && unsentResumeMessage === undefined,


/work/apps/server/src/orchestration-v2/UsageLimitRecoveryWorker.ts:
  Line 69:     usageLimitContinuationOfRunId: thread.latestRunId,

  Line 73:     text: "Continue where you left off.",


/work/apps/server/src/orchestration-v2/RestartContinuation.test.ts:
  Line 921:       "Continue where you left off. Your last turn was cut short, so a command or other action it started may have finished or may still be running. Before you repeat one that changes state, confirm it did not take effect and is not still running; if you cannot tell, say so instead of repeating it.",

  Line 953:       "Continue where you left off. Your last turn was cut short, so a command or other action it started may have finished or may still be running. Before you repeat one that changes state, confirm it did not take effect and is not still running; if you cannot tell, say so instead of repeating it.",


/work/apps/server/src/orchestration-v2/ProviderRuntimeRecoveryService.ts:
  Line 446:         run.startedAt === null && run.usageLimitContinuationOfRunId !== undefined ? [run.id] : [],


/work/apps/server/src/orchestration-v2/Orchestrator.ts:
  Line 763:     command.usageLimitContinuationOfRunId !== undefined

  Line 6430:               command.manualContinuationOfRunId,

  Line 6432:               command.usageLimitContinuationOfRunId,

  Line 6491:     if (command.manualContinuationOfRunId !== undefined) {

  Line 6492:       const source = projection.runs.find((run) => run.id === command.manualContinuationOfRunId);

  Line 6511:     if (command.usageLimitContinuationOfRunId !== undefined) {

  Line 6517:         run?.id !== command.usageLimitContinuationOfRunId ||

  Line 6544:             recovery.runId === command.usageLimitContinuationOfRunId &&

  Line 6968:       command.manualContinuationOfRunId === undefined

  Line 6976:       command.manualContinuationOfRunId !== undefined

  Line 7334:         ...(command.manualContinuationOfRunId === undefined

  Line 7336:           : { manualContinuationOfRunId: command.manualContinuationOfRunId }),

  Line 7337:         ...(command.usageLimitContinuationOfRunId === undefined

  Line 7339:           : { usageLimitContinuationOfRunId: command.usageLimitContinuationOfRunId }),

  Line 7745:         ...(command.manualContinuationOfRunId === undefined

  Line 7747:           : { manualContinuationOfRunId: command.manualContinuationOfRunId }),

  Line 7748:         ...(command.usageLimitContinuationOfRunId === undefined

  Line 7750:           : { usageLimitContinuationOfRunId: command.usageLimitContinuationOfRunId }),

  Line 8540:       ...(command.manualContinuati
… (1566 more characters in traces.json.gz)
```

## Turn 2

Thinking:

```
I'm reading the PR title as focused on manual Resume, with automatic usage-limit recovery left as pre-existing behavior. The docs in the diff refer to pressing Resume, so I'm treating the auto-recovery path as out of scope rather than a defect this change introduced. I'm going to refute findings 25 and 26 on that basis, and now I'm turning to the UsageLimit code.

I'm going to take a quick look at the UsageLimitRecoveryWorker.


```

**read** (completed)

```json
{
  "path": "apps/server/src/orchestration-v2/UsageLimitRecoveryWorker.ts",
  "offset": 50,
  "limit": 40
}
```

Output:

```
Read file apps/server/src/orchestration-v2/UsageLimitRecoveryWorker.ts, lines 50-89
50:         runId: thread.latestRunId,
51:         resetAt: thread.usageLimitResetAt,
52:         autoResume,
53:         snooze: snooze && resetMs > nowMs,
54:       },
55:     };
56:   }
57:   if (
58:     !recovery.autoResume ||
59:     resetMs > nowMs ||
60:     (thread.snoozedUntil != null && DateTime.toEpochMillis(thread.snoozedUntil) > nowMs)
61:   )
62:     return null;
63:   const deliveryIdentity = `${identity}:${recovery.requestId ?? "legacy"}`;
64:   return {
65:     type: "message.dispatch",
66:     commandId: CommandId.make(`limit-resume:${deliveryIdentity}`),
67:     messageId: MessageId.make(`limit-resume:${deliveryIdentity}`),
68:     threadId: thread.id,
69:     usageLimitContinuationOfRunId: thread.latestRunId,
70:     ...(recovery.requestId === undefined
71:       ? {}
72:       : { usageLimitRecoveryRequestId: recovery.requestId }),
73:     text: "Continue where you left off.",
74:     attachments: [],
75:     dispatchMode: { type: "start_immediately" },
76:     createdBy: "agent",
77:     creationSource: "server",
78:   };
79: }
80: 
81: // Events that can make a thread a candidate or change its command; streaming items cannot.
82: const affectsLimitRecovery = (event: OrchestrationV2DomainEvent) =>
83:   event.type.startsWith("thread.") ||
84:   event.type === "run.created" ||
85:   event.type === "run.updated" ||
86:   event.type === "runtime-request.updated" ||
87:   event.type.startsWith("provider-session.") ||
88:   (event.type === "turn-item.updated" && event.payload.type === "error");
89: 
[Output truncated. Continue reading with offset: 90]
```

**read** (completed)

```json
{
  "path": "apps/web/src/components/chat/useComposerResume.ts"
}
```

Output:

```
Read file apps/web/src/components/chat/useComposerResume.ts, lines 1-167
1: import {
2:   type EnvironmentId,
3:   type ProviderInteractionMode,
4:   type RunId,
5:   type RuntimeMode,
6: } from "@t3tools/contracts";
7: import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
8: import {
9:   isAtomCommandInterrupted,
10:   squashAtomCommandFailure,
11:   type AtomCommandResult,
12: } from "@t3tools/client-runtime/state/runtime";
13: import { useState } from "react";
14: import { newMessageId } from "~/lib/utils";
15: import type { ComposerHandleRef } from "../../composerHandleContext";
16: import { DEFAULT_INTERACTION_MODE } from "../../types";
17: import { threadEnvironment } from "../../state/threads";
18: import { useOrchestrationCommand } from "../../state/use-orchestration-command";
19: import type { makeThreadErrorSetter } from "../ChatView.logic";
20: import { draftSendState } from "./chatViewSend";
21: import type { useTimelineFollow } from "./useTimelineFollow";
22: import type { useUsageLimitsPanel } from "./useUsageLimitsPanel";
23: 
24: interface ComposerResumeInput {
25:   readonly environmentId: EnvironmentId;
26:   readonly routeThreadKey: string;
27:   readonly currentRouteThreadKeyRef: { readonly current: string | null };
28:   readonly activeThread: EnvironmentThreadShell | undefined;
29:   readonly resumableRunId: RunId | null;
30:   readonly hasHeldQueuedRuns: boolean;
31:   readonly canResume: boolean;
32:   readonly isSendBusy: boolean;
33:   readonly isRevertingCheckpoint: boolean;
34:   readonly threadDetailLoading: boolean;
35:   readonly activeEnvironmentUnavailable: boolean;
36:   readonly runtimeMode: RuntimeMode;
37:   readonly localCheckoutBranchMismatch: { readonly currentBranch: string } | null;
38:   readonly composerRef: ComposerHandleRef;
39:   readonly persistThreadSettingsForNextTurn: (input: {
40:     threadId: EnvironmentThreadShell["id"];
41:     createdAt: string;
42:     branch?: string;
43:     runtimeMode: RuntimeMode;
44:     interactionMode: ProviderInteractionMode;
45:   }) => Promise<AtomCommandResult<void, unknown>>;
46:   readonly clearUsageLimitsFor: ReturnType<typeof useUsageLimitsPanel>["clearFor"];
47:   readonly scrollToEnd: ReturnType<typeof useTimelineFollow>["scrollToEnd"];
48:   readonly setThreadError: ReturnType<typeof makeThreadErrorSetter>;
49: }
50: 
51: /**
52:  * Resumes an interrupted run and/or releases the turns held
53:  * in its queue. Shares the per-route send lock with the composer's send paths.
54:  */
55: export function useComposerResume(input: ComposerResumeInput) {
56:   const {
57:     environmentId,
58:     routeThreadKey,
59:     currentRouteThreadKeyRef,
60:     activeThread,
61:     resumableRunId,
62:     hasHeldQueuedRuns,
63:     canResume,
64:     isSendBusy,
65:     isRevertingCheckpoint,
66:     threadDetailLoading,
67:     activeEnvironmentUnavailable,
68:     runtimeMode,
69:     localCheckoutBranchMismatch,
70:     composerRef,
71:     persistThreadSettingsForNextTurn,
72:     clearUsageLimitsFor,
73:     scrollToEnd,
74:     setThreadError,
75:   } = input;
76:   const startThreadTurn = useOrchestrationCommand(threadEnvironment.startTurn, {
77:     reportFailure: false,
78:   });
79:   const resumeThreadQueue = useOrchestrationCommand(threadEnvironment.resumeThreadQueue, {
80:     reportFailure: false,
81:   });
82:   const [resumingThreadKeys, setResumingThreadKeys] = useState<ReadonlySet<string>>(
83:     () => new Set(),
84:   );
85:   const isResuming = resumingThreadKeys.has(routeThreadKey);
86:   const { sendInFlight: sendInFlightRef } = draftSendState(routeThreadKey);
87: 
88:   const onResume = async () => {
89:     if (
90:       !activeThread ||
91:       !canResume ||
92:       isSendBusy ||
93:       isResuming ||
94:       isRevertingCheckpoint ||
95:       threadDetailLoading ||
96:       activeEnvironmentUnavailable ||
97:       sendInFlightRef.current
98:     ) {
99:       return;
100:     }
1
… (2782 more characters in traces.json.gz)
```

## Turn 3

Thinking:

```
I'm checking whether the queue release after a successful dispatch was already there before this PR, since a manual resume could already fail asynchronously on provider errors. With an unsupported provider the run now fails every time, so I'm working out whether resumeThreadQueue still releases queued messages when the latest run failed, and the queue is being held while I trace that.

I'm weighing whether releasing the queue after a failed resume is actually a problem, since queued messages running then would roughly amount to a "continue" that the user already asked for. I'm also checking which providers lack resumeTurn and whether the server even dispatches the held queue when the last run failed.

I'm noting that the queue release after a successful dispatch was already in place before this PR, since a manual resume could fail asynchronously too. I'm also checking whether a failed resume should leave held queued messages to run, which may simply be what the user asked for when they pressed Resume. I'll look at the client test for the synchronous failure case next to see what it expects.


```

**grep** (completed)

```json
{
  "pattern": "resumeThreadQueue",
  "path": "apps/web/src",
  "include": "*.test.*"
}
```

Output:

```
No matches found
```

## Turn 4

**grep** (completed)

```json
{
  "pattern": "resumeThreadQueue|resume.queue|thread.queue.resume",
  "path": "apps",
  "include": "*.test.*",
  "limit": 20
}
```

Output:

```
Found 2 matches
/work/apps/server/src/orchestration-v2/runtimeLayer.test.ts:
  Line 10370:           commandId: CommandId.make(`manual-resume:queue:${reason}`),

  Line 10372:           messageId: MessageId.make(`manual-resume:queue:${reason}`),

```

## Turn 5

**read** (completed)

```json
{
  "path": "apps/server/src/orchestration-v2/runtimeLayer.test.ts",
  "offset": 10340,
  "limit": 140
}
```

Output:

```
Read file apps/server/src/orchestration-v2/runtimeLayer.test.ts, lines 10340-10479
10340:           defaultModelSelection: modelSelection,
10341:           createdAt,
10342:         });
10343:         yield* orchestrator.dispatch({
10344:           type: "thread.create",
10345:           commandId: CommandId.make(`manual-resume:create:${reason}`),
10346:           threadId,
10347:           projectId,
10348:           title: "Interrupted thread",
10349:           modelSelection,
10350:           runtimeMode: "full-access",
10351:           interactionMode: "default",
10352:           branch: null,
10353:           worktreePath: null,
10354:           createdBy: "user",
10355:           creationSource: "web",
10356:         });
10357:         yield* orchestrator.dispatch({
10358:           type: "message.dispatch",
10359:           commandId: CommandId.make(`manual-resume:start:${reason}`),
10360:           threadId,
10361:           messageId: MessageId.make(`manual-resume:start:${reason}`),
10362:           text: "Start work.",
10363:           attachments: [],
10364:           dispatchMode: { type: "defer_start" },
10365:           createdBy: "user",
10366:           creationSource: "web",
10367:         });
10368:         yield* orchestrator.dispatch({
10369:           type: "message.dispatch",
10370:           commandId: CommandId.make(`manual-resume:queue:${reason}`),
10371:           threadId,
10372:           messageId: MessageId.make(`manual-resume:queue:${reason}`),
10373:           text: "Follow up.",
10374:           attachments: [],
10375:           dispatchMode: { type: "queue_after_active" },
10376:           createdBy: "user",
10377:           creationSource: "web",
10378:         });
10379:         const [source, queued] = (yield* orchestrator.getThreadProjection(threadId)).runs as [
10380:           OrchestrationV2Run,
10381:           OrchestrationV2Run,
10382:         ];
10383:         // Hold the queue like user Stop so the terminal worker cannot start it before explicit resume.
10384:         yield* events.write({
10385:           events: [
10386:             {
10387:               id: EventId.make(`manual-resume:hold:${reason}`),
10388:               type: "run.updated",
10389:               threadId,
10390:               occurredAt: now,
10391:               payload: { ...queued, queueHeld: true },
10392:             },
10393:             {
10394:               id: EventId.make(`manual-resume:stop:${reason}`),
10395:               type: "run.updated",
10396:               threadId,
10397:               occurredAt: now,
10398:               payload: {
10399:                 ...source,
10400:                 status: reason === "interrupted" ? "interrupted" : "failed",
10401:                 completedAt: now,
10402:               },
10403:             },
10404:           ],
10405:         });
10406:         let scheduledResume: ReturnType<typeof limitRecoveryCommand> = null;
10407:         if (reason === "usage_limit") {
10408:           const resetAt = DateTime.formatIso(DateTime.add(now, { minutes: 1 }));
10409:           yield* events.write({
10410:             events: [
10411:               {
10412:                 id: EventId.make(`manual-resume:error:${reason}`),
10413:                 type: "turn-item.updated",
10414:                 threadId,
10415:                 occurredAt: now,
10416:                 payload: {
10417:                   id: TurnItemId.make(`manual-resume:error:${reason}`),
10418:                   type: "error",
10419:                   threadId,
10420:                   runId: source.id,
10421:                   nodeId: source.rootNodeId,
10422:                   providerThreadId: null,
10423:                   providerTurnId: null,
10424:                   nativeItemRef: null,
10425:                   parentItemId: null,
10426:                   ordinal: 2,
10427:                   status: "failed",
10428:                   title: "Usage limit reached",
10429:                  
… (2567 more characters in traces.json.gz)
```

## Turn 6

Thinking:

```
I'm checking whether queuing a message to run after the continuation is a problem, since the queue resumes no matter how the continuation turns out. For unsupported providers the failure is now consistent, and a queued message running afterward still seems reasonable.

Whether a queued message running after a failed continuation is a defect comes down to whether this flow predates the change, and it does: resuming the dispatch and the queue happened regardless of how the continuation turned out. A queued message running afterward is reasonable since it's still a message the user sent, so I'm leaning toward ruling this out. Next I'm going to check notificationTurnItem in notification.ts.


```

**read** (completed)

```json
{
  "path": "packages/provider-core/src/server/notification.ts",
  "offset": 170,
  "limit": 90
}
```

Output:

```
Read file packages/provider-core/src/server/notification.ts, lines 170-229
170: ): OrchestrationV2Notification {
171:   const taskIds = completion.taskIds;
172:   const reports = taskIds.map((taskId) =>
173:     delegatedTaskReport(tasks.find((task) => task.id === taskId)),
174:   );
175:   const delegatedByRun = tasks.filter(
176:     (task) => task.origin === "app_owned" && task.runId === completion.parentRunId,
177:   ).length;
178:   const outcome = combinedOutcome(reports.map((report) => report.outcome));
179:   const verb = outcome === "failed" ? "failed" : outcome === "cancelled" ? "stopped" : "finished";
180:   const [only] = reports;
181:   if (reports.length === 1 && only !== undefined) {
182:     const label = reportLabel(only.label);
183:     return {
184:       source: {
185:         kind: "delegated_task",
186:         taskIds,
187:         ...(only.childThreadId === undefined ? {} : { childThreadId: only.childThreadId }),
188:       },
189:       outcome,
190:       summary: `Delegated task${label === undefined ? "" : ` "${label}"`} ${verb}`,
191:     };
192:   }
193:   const labels = reports.flatMap((report) => reportLabel(report.label) ?? []);
194:   const count =
195:     delegatedByRun > taskIds.length
196:       ? `${taskIds.length} of ${delegatedByRun}`
197:       : `${taskIds.length}`;
198:   return {
199:     source: { kind: "delegated_task", taskIds },
200:     outcome,
201:     summary: `${count} delegated tasks ${verb}${labels.length === 0 ? "" : `: ${labels.join(", ")}`}`,
202:   };
203: }
204: 
205: export function notificationTurnItem(
206:   item: OrchestrationV2TurnItem,
207:   message: Pick<OrchestrationV2ConversationMessage, "notification" | "delegatedCompletion">,
208:   tasks: ReadonlyArray<OrchestrationV2Subagent>,
209: ): OrchestrationV2TurnItem {
210:   if (item.type !== "user_message") return item;
211:   const notification =
212:     message.delegatedCompletion === undefined
213:       ? message.notification
214:       : delegatedCompletionNotification(message.delegatedCompletion, tasks);
215:   if (notification === undefined) return item;
216:   const {
217:     type: _type,
218:     messageId: _messageId,
219:     inputIntent: _inputIntent,
220:     text: _text,
221:     attachments: _attachments,
222:     createdBy: _createdBy,
223:     creationSource: _creationSource,
224:     scheduledTaskId: _scheduledTaskId,
225:     modelSwitch: _modelSwitch,
226:     ...base
227:   } = item;
228:   return { ...base, type: "notification", ...notification };
229: }
```

**grep** (completed)

```json
{
  "pattern": "modelSwitchSince"
}
```

Output:

```
Found 14 matches
/work/apps/server/src/orchestration-v2/modelSwitch.ts:
  Line 16: export function modelSwitchSince(


/work/apps/server/src/orchestration-v2/Orchestrator.ts:
  Line 83: import { modelSwitchSince } from "./modelSwitch.ts";

  Line 2801:         ...(activeHandoff === null ? modelSwitchSince(projection, queuedRun.modelSelection) : {}),

  Line 6385:       ...(restartHandoff === null ? modelSwitchSince(input.projection, input.modelSelection) : {}),

  Line 7841:         ...(run.contextHandoffId === null ? modelSwitchSince(projection, modelSelection) : {}),

  Line 8632:         ? modelSwitchSince(


/work/apps/server/src/orchestration-v2/modelSwitch.test.ts:
  Line 9: import { modelSwitchSince } from "./modelSwitch.ts";

  Line 37: describe("modelSwitchSince", () => {

  Line 41:       modelSwitchSince(

  Line 64:       modelSwitchSince(

  Line 90:       modelSwitchSince(

  Line 98:     expect(modelSwitchSince({ runs: [], turnItems: [] }, selection("a"))).toEqual({});

  Line 100:     expect(modelSwitchSince({ runs: [], turnItems: [] }, selection("a"), selection("b"))).toEqual({

  Line 104:       modelSwitchSince({ runs: [run("first", 1, "a")], turnItems: shown("first") }, selection("a")),

```

## Turn 7

**read** (completed)

```json
{
  "path": "apps/server/src/orchestration-v2/modelSwitch.ts"
}
```

Output:

```
Read file apps/server/src/orchestration-v2/modelSwitch.ts, lines 1-42
1: import {
2:   isCompactionCommandMessage,
3:   type ModelSelection,
4:   type OrchestrationV2ThreadProjection,
5:   type OrchestrationV2TurnItem,
6: } from "@t3tools/contracts";
7: import { modelSelectionsEqual } from "@t3tools/shared/model";
8: import { runRanAfter } from "@t3tools/shared/orchestrationV2ThreadError";
9: 
10: /**
11:  * The model or effort change a new run brings, measured from the latest run the timeline shows
12:  * through its message or its handoff row, so consecutive dividers always chain. `baseline` stands
13:  * in when there is none, such as a fork's source run. Callers skip starts with a context handoff;
14:  * the handoff item already shows those.
15:  */
16: export function modelSwitchSince(
17:   projection: Pick<OrchestrationV2ThreadProjection, "runs" | "turnItems">,
18:   to: ModelSelection,
19:   baseline?: ModelSelection,
20: ): Pick<Extract<OrchestrationV2TurnItem, { type: "user_message" }>, "modelSwitch"> {
21:   // Clients hide pending queued messages, fold async answers into their question, and replace
22:   // `/compact` with a compaction row.
23:   const shown = new Set(
24:     projection.turnItems.flatMap((item) =>
25:       item.type === "user_message" &&
26:       !(item.inputIntent === "queued_turn" && item.status === "pending") &&
27:       !item.messageId.startsWith("async-answer:") &&
28:       !isCompactionCommandMessage({ role: "user", ...item })
29:         ? [item.messageId]
30:         : [],
31:     ),
32:   );
33:   let previous: OrchestrationV2ThreadProjection["runs"][number] | undefined;
34:   for (const run of projection.runs) {
35:     if (run.status === "rolled_back" || run.status === "queued") continue;
36:     // A wake shows as a notification, but its context handoff row still shows the swap.
37:     if (!shown.has(run.userMessageId) && run.contextHandoffId === null) continue;
38:     if (previous === undefined || runRanAfter(run, previous)) previous = run;
39:   }
40:   const from = previous?.modelSelection ?? baseline;
41:   return from === undefined || modelSelectionsEqual(from, to) ? {} : { modelSwitch: { from, to } };
42: }
```

## Turn 8

Thinking:

```
I'm checking where notificationTurnItem gets applied, whether in the orchestrator when turn items are created or later at projection. If it's stored as a user_message turn item, then modelSwitchSince would count it as shown. I also need to look at the runtimeLayer test that asserts no user_message turn item appears on the resume run.

I'm checking the orchestrator around lines 7841 and 8632 to see whether the notification is stored as a user_message turn item. The runtime test's assertion that no user_message appears on the resume run means the stored item has to be the notification instead.


```

**grep** (completed)

```json
{
  "pattern": "notificationTurnItem\\("
}
```

Output:

```
Found 6 matches
/work/packages/provider-core/src/server/notification.test.ts:
  Line 130:     const item = notificationTurnItem(userMessage, delivery(["a"]), tasks);


/work/packages/provider-core/src/server/notification.ts:
  Line 205: export function notificationTurnItem(


/work/apps/server/src/orchestration-v2/Orchestrator.ts:
  Line 3007:             payload: notificationTurnItem(

  Line 5913:           payload: notificationTurnItem(

  Line 7941:         payload: notificationTurnItem(

  Line 8957:       payload: notificationTurnItem(

```

## Turn 9

**read** (completed)

```json
{
  "path": "apps/server/src/orchestration-v2/Orchestrator.ts",
  "offset": 7810,
  "limit": 145
}
```

Output:

```
Read file apps/server/src/orchestration-v2/Orchestrator.ts, lines 7810-7954
7810:       };
7811:       const turnItem: OrchestrationV2TurnItem = {
7812:         createdBy: command.createdBy,
7813:         creationSource: command.creationSource,
7814:         ...(command.scheduledTaskId === undefined
7815:           ? {}
7816:           : { scheduledTaskId: command.scheduledTaskId }),
7817:         ...(command.senderThreadId === undefined ? {} : { senderThreadId: command.senderThreadId }),
7818:         ...(command.linkedSender === undefined ? {} : { linkedSender: command.linkedSender }),
7819:         ...(command.idleCompaction === undefined ? {} : { idleCompaction: command.idleCompaction }),
7820:         id: idAllocator.derive.userTurnItem({ messageId: command.messageId }),
7821:         threadId: command.threadId,
7822:         runId,
7823:         nodeId: rootNodeId,
7824:         providerThreadId,
7825:         providerTurnId: null,
7826:         nativeItemRef: null,
7827:         parentItemId: null,
7828:         ordinal: yield* nextTurnItemOrdinal(projection),
7829:         status: "completed",
7830:         title: null,
7831:         startedAt: now,
7832:         completedAt: now,
7833:         updatedAt: now,
7834:         type: "user_message",
7835:         messageId: command.messageId,
7836:         inputIntent: "turn_start",
7837:         text: dispatchText,
7838:         ...(command.context ? { context: command.context } : {}),
7839:         attachments: command.attachments,
7840:         ...(freshContext ? { freshContext: true } : {}),
7841:         ...(run.contextHandoffId === null ? modelSwitchSince(projection, modelSelection) : {}),
7842:       };
7843:       const preparationTurnItem: OrchestrationV2TurnItem | null =
7844:         dispatchMode.type === "defer_start"
7845:           ? {
7846:               id: idAllocator.derive.turnItemFromProviderItem({
7847:                 driver: adapter.driver,
7848:                 nativeItemId: `workspace-preparation:${runId}`,
7849:               }),
7850:               threadId: command.threadId,
7851:               runId,
7852:               nodeId: rootNodeId,
7853:               providerThreadId,
7854:               providerTurnId: null,
7855:               nativeItemRef: null,
7856:               parentItemId: null,
7857:               ordinal: turnItem.ordinal + 1,
7858:               status: "running",
7859:               title: WORKSPACE_PREPARATION_INPUT,
7860:               startedAt: now,
7861:               completedAt: null,
7862:               updatedAt: now,
7863:               type: "command_execution",
7864:               input: WORKSPACE_PREPARATION_INPUT,
7865:             }
7866:           : null;
7867:       const emitEvent = emit(events, command);
7868:       yield* emitEvent({
7869:         type: "provider-thread.updated",
7870:         threadId: command.threadId,
7871:         driver: adapter.driver,
7872:         providerInstanceId: modelSelection.instanceId,
7873:         occurredAt: now,
7874:         payload: providerThread,
7875:       });
7876:       if (legacyImportHandoff !== null) {
7877:         yield* emitEvent({
7878:           type: "context-handoff.updated",
7879:           threadId: command.threadId,
7880:           runId,
7881:           providerInstanceId: modelSelection.instanceId,
7882:           occurredAt: now,
7883:           payload: legacyImportHandoff,
7884:         });
7885:       }
7886:       yield* emitEvent({
7887:         type: "run.created",
7888:         threadId: command.threadId,
7889:         runId,
7890:         nodeId: rootNodeId,
7891:         providerInstanceId: modelSelection.instanceId,
7892:         occurredAt: now,
7893:         payload: run,
7894:       });
7895:       yield* completeSourcePlan(now);
7896:       yield* emitEvent({
7897:         type: "run-attempt.created",
7898:         threadId: command.threadId,
7899:         runId,
7900:         nodeId: rootNodeId,
7901:         providerInstanceId
… (1978 more characters in traces.json.gz)
```

## Turn 10

Thinking:

```
I've confirmed the mechanism: the stored turn item is a notification, and the modelSwitch gets stripped. For the manual resume run, modelSelection now depends on whether notification is defined, so I'm checking the conditional at line 7066 to see which model the start_immediately dispatch actually uses.

I'm checking whether targetRunId is set for the start dispatch, since that decides whether the composer's modelSelection is the fallback. I'll look at the code around line 7040-7080 to see if this modelSelection argument is only used on the queued-append or steering path.


```

**read** (completed)

```json
{
  "path": "apps/server/src/orchestration-v2/Orchestrator.ts",
  "offset": 6940,
  "limit": 150
}
```

Output:

```
Read file apps/server/src/orchestration-v2/Orchestrator.ts, lines 6940-7089
6940:       );
6941:       const activeTurn = projection.providerTurns.find(
6942:         (turn) => turn.runAttemptId === active?.activeAttemptId && turn.status === "running",
6943:       );
6944:       const activeMessage = projection.messages.find(
6945:         (message) => message.id === active?.userMessageId,
6946:       );
6947:       if (
6948:         active !== undefined &&
6949:         activeTurn !== undefined &&
6950:         providerThread?.providerSessionId != null &&
6951:         (!commandNotice || providerThread.goal?.status === "active") &&
6952:         (activeMessage === undefined || !isNativeMaintenanceCommand(activeMessage))
6953:       ) {
6954:         const session = yield* providerSessions
6955:           .get(providerThread.providerSessionId)
6956:           .pipe(Effect.orElseSucceed(() => Option.none()));
6957:         if (
6958:           Option.isSome(session) &&
6959:           session.value.providerSession.capabilities.turns.supportsActiveSteering &&
6960:           session.value.providerSession.capabilities.turns.activeSteeringInterruptsTools !== true &&
6961:           !(yield* stopReachedRun(command, command.threadId, active.id))
6962:         ) {
6963:           dispatchMode = { type: "steer_active", targetRunId: active.id };
6964:         }
6965:       }
6966:     }
6967:     const notification =
6968:       command.manualContinuationOfRunId === undefined
6969:         ? command.notification
6970:         : {
6971:             source: { kind: "system" as const },
6972:             outcome: "updated" as const,
6973:             summary: "Resumed thread",
6974:           };
6975:     const dispatchText =
6976:       command.manualContinuationOfRunId !== undefined
6977:         ? ""
6978:         : delegatedCompletion === undefined
6979:           ? command.text
6980:           : delegatedCompletionWakeDetail(delegatedCompletion.taskIds, projection.subagents);
6981:     const sourcePlanProjection =
6982:       command.sourcePlanRef === undefined
6983:         ? null
6984:         : yield* getProjectionWithPendingEvents(command.sourcePlanRef.threadId, events);
6985:     const sourcePlanArtifact =
6986:       command.sourcePlanRef === undefined
6987:         ? undefined
6988:         : yield* projectionStore
6989:             .getPlan(command.sourcePlanRef.threadId, command.sourcePlanRef.planId)
6990:             .pipe(mapDispatchError(command));
6991:     const sourcePlan = sourcePlanArtifact?.kind === "proposed_plan" ? sourcePlanArtifact : null;
6992:     if (command.sourcePlanRef !== undefined && sourcePlan === null) {
6993:       return yield* new OrchestratorDispatchError({
6994:         commandId: command.commandId,
6995:         commandType: command.type,
6996:         cause: `Proposed plan ${command.sourcePlanRef.planId} does not exist on thread ${command.sourcePlanRef.threadId}.`,
6997:       });
6998:     }
6999:     if (
7000:       sourcePlanProjection !== null &&
7001:       sourcePlanProjection.thread.projectId !== projection.thread.projectId
7002:     ) {
7003:       return yield* new OrchestratorDispatchError({
7004:         commandId: command.commandId,
7005:         commandType: command.type,
7006:         cause: `Proposed plan ${command.sourcePlanRef?.planId} belongs to a different project.`,
7007:       });
7008:     }
7009:     if (sourcePlan !== null && sourcePlan.status !== "active") {
7010:       return yield* new OrchestratorDispatchError({
7011:         commandId: command.commandId,
7012:         commandType: command.type,
7013:         cause: `Proposed plan ${sourcePlan.id} is not active.`,
7014:       });
7015:     }
7016:     const completeSourcePlan = (occurredAt: DateTime.Utc) =>
7017:       sourcePlan === null
7018:         ? Effect.void
7019:         : emit(
7020:             events,
7021:             command,
7022:           )({
7023:             type: "plan.updated",
7024:            
… (3421 more characters in traces.json.gz)
```

## Turn 11

Thinking:

```
I'm tracing the start path: the run's model selection comes from the composer, and the turn item becomes a notification with the model switch removed. When the next real message comes in, the previous run is the stopped one, so if the user switched models on resume, the divider would show up at the following message instead.

I'm checking whether a model switch on a manual resume gets a handoff row. If the provider instance changes, it does; for a same-instance model or effort change, it doesn't. I also want to confirm a resume with a different model actually runs, and whether anything in the Orchestrator validation around line 6491 stops a manual resume from changing models.


```

**read** (completed)

```json
{
  "path": "apps/server/src/orchestration-v2/Orchestrator.ts",
  "offset": 6420,
  "limit": 95
}
```

Output:

```
Read file apps/server/src/orchestration-v2/Orchestrator.ts, lines 6420-6514
6420:   ) {
6421:     // A compacted thread reads every run and turn item, but attempts, nodes, messages and provider
6422:     // turns only for its recent runs and the runs this command names. An idle compaction reads
6423:     // in full: its busy check below looks for a delegated result's message under any old run.
6424:     let projection = yield* getProjectionWithPendingEvents(
6425:       command.threadId,
6426:       events,
6427:       command.idleCompaction === undefined
6428:         ? {
6429:             keepRunIds: [
6430:               command.manualContinuationOfRunId,
6431:               command.restartContinuationOfRunId,
6432:               command.usageLimitContinuationOfRunId,
6433:               command.steerFollowUpOfRunId,
6434:               ...(command.dispatchMode.type === "steer_active" ||
6435:               command.dispatchMode.type === "restart_active"
6436:                 ? [command.dispatchMode.targetRunId]
6437:                 : []),
6438:             ].flatMap((runId) => (runId === undefined ? [] : [runId])),
6439:             keepMessageId: command.messageId,
6440:           }
6441:         : undefined,
6442:     );
6443:     if (command.steerFollowUpOfRunId !== undefined) {
6444:       const source = projection.runs.find((run) => run.id === command.steerFollowUpOfRunId);
6445:       if (
6446:         source === undefined ||
6447:         command.dispatchMode.type !== "queue_after_active" ||
6448:         !projection.messages.some(
6449:           (message) => message.id === command.messageId && message.runId === source.id,
6450:         ) ||
6451:         projection.thread.archivedAt !== null ||
6452:         projection.thread.deletedAt !== null ||
6453:         (yield* stopReachedRun(command, command.threadId, source.id))
6454:       ) {
6455:         yield* emit(
6456:           events,
6457:           command,
6458:         )({
6459:           type: "thread.metadata-updated",
6460:           threadId: command.threadId,
6461:           occurredAt: yield* DateTime.now,
6462:           payload: projection.thread,
6463:         });
6464:         return;
6465:       }
6466:     }
6467:     if (yield* isStaleQuestionWake(projection, command.messageId, command.notification)) {
6468:       yield* emit(
6469:         events,
6470:         command,
6471:       )({
6472:         type: "thread.metadata-updated",
6473:         threadId: command.threadId,
6474:         occurredAt: yield* DateTime.now,
6475:         payload: projection.thread,
6476:       });
6477:       return;
6478:     }
6479:     const activeProviderInstanceId = projection.providerThreads.find(
6480:       (candidate) => candidate.id === projection.thread.activeProviderThreadId,
6481:     )?.providerInstanceId;
6482:     // Another provider is handed what ran since it last saw the thread, which can be older than
6483:     // the compaction, so a provider switch reads the whole history.
6484:     if (
6485:       activeProviderInstanceId !== undefined &&
6486:       activeProviderInstanceId !==
6487:         (command.modelSelection ?? projection.thread.modelSelection).instanceId
6488:     ) {
6489:       projection = yield* getProjectionWithPendingEvents(command.threadId, events);
6490:     }
6491:     if (command.manualContinuationOfRunId !== undefined) {
6492:       const source = projection.runs.find((run) => run.id === command.manualContinuationOfRunId);
6493:       const limited = latestRootProviderFailure(source ?? null, projection.turnItems);
6494:       if (
6495:         command.dispatchMode.type !== "start_immediately" ||
6496:         source === undefined ||
6497:         (source.status !== "interrupted" &&
6498:           !(source.status === "failed" && limited?.class === "usage_limit")) ||
6499:         latestExecutedRun(projection.runs)?.id !== source.id ||
6500:         projection.thread.archivedAt !== null ||
6501:         projection.thread
… (757 more characters in traces.json.gz)
```

## Turn 12

Thinking:

```
I've confirmed item 28 is a real model-switch issue. Item 29 is a valid observation about a misplaced doc comment, but it's a comment/style matter rather than a defect, so I'm setting it aside. For 25 and 26, the PR targets the manual Resume action, and the updated docs describe native continuation in that context, so the automatic recovery path is unchanged and I'm ruling them out as pre-existing scope.

Items 25 and 26 are the same as 25, and I'm ruling them out as pre-existing. For 27, the queued messages run after continuation settles anyway, so I'm refuting it as existing client flow. I'll quickly check the mobile tests to see whether a useComposerResume test covers the simulated synchronous failure.


```

**grep** (completed)

```json
{
  "pattern": "resumeThreadQueue|manualContinuationOfRunId",
  "path": "apps/mobile/src/features/threads"
}
```

Output:

```
Found 6 matches
/work/apps/mobile/src/features/threads/resume-thread.test.ts:
  Line 47:       manualContinuationOfRunId: runId,


/work/apps/mobile/src/features/threads/ThreadQueueControl.tsx:
  Line 139:   const resume = useAtomCommand(threadEnvironment.resumeThreadQueue, "resume queue");

  Line 140:   const resumeHeldQueue = useAtomCommand(threadEnvironment.resumeThreadQueue, {


/work/apps/mobile/src/features/threads/resume-thread.ts:
  Line 67:         manualContinuationOfRunId: input.resumableRunId,


/work/apps/mobile/src/features/threads/ThreadRouteScreen.tsx:
  Line 401:   const resumeThreadQueue = useAtomCommand(threadEnvironment.resumeThreadQueue, {

  Line 693:       resumeQueue: resumeThreadQueue,

```

## Turn 13

**read** (completed)

```json
{
  "path": "apps/mobile/src/features/threads/resume-thread.test.ts"
}
```

Output:

```
Read file apps/mobile/src/features/threads/resume-thread.test.ts, lines 1-90
1: import { EnvironmentId, MessageId, RunId, ThreadId } from "@t3tools/contracts";
2: import * as Cause from "effect/Cause";
3: import { AsyncResult } from "effect/reactivity";
4: import { describe, expect, it } from "vite-plus/test";
5: 
6: import { resumeThread } from "./resume-thread";
7: 
8: const runId = RunId.make("run-limited");
9: const failure = AsyncResult.failure(Cause.fail(new Error("not connected")));
10: 
11: function setup(options: { readonly startTurnFails?: boolean } = {}) {
12:   const calls: Array<{ readonly command: string; readonly input: unknown }> = [];
13:   const record =
14:     (command: string, fails = false) =>
15:     async (request: { readonly input: unknown }) => {
16:       calls.push({ command, input: request.input });
17:       return fails ? failure : AsyncResult.success(undefined);
18:     };
19:   const base = {
20:     thread: {
21:       environmentId: EnvironmentId.make("env"),
22:       id: ThreadId.make("thread"),
23:       runtimeMode: "full-access",
24:       interactionMode: "default",
25:     },
26:     runtimeMode: "full-access",
27:     interactionMode: "default",
28:     modelSelection: null,
29:     messageId: MessageId.make("message"),
30:     createdAt: "2026-10-30T00:00:00.000Z",
31:     setRuntimeMode: record("setRuntimeMode"),
32:     setInteractionMode: record("setInteractionMode"),
33:     startTurn: record("startTurn", options.startTurnFails),
34:     resumeQueue: record("resumeQueue"),
35:   } as const;
36:   return { calls, base };
37: }
38: 
39: describe("resumeThread", () => {
40:   it("continues the limited run before resuming its held queue", async () => {
41:     const { calls, base } = setup();
42:     const result = await resumeThread({ ...base, resumableRunId: runId, queueHeld: true });
43: 
44:     expect(result._tag).toBe("Success");
45:     expect(calls.map((call) => call.command)).toEqual(["startTurn", "resumeQueue"]);
46:     expect(calls[0]?.input).toMatchObject({
47:       manualContinuationOfRunId: runId,
48:       dispatchMode: "start",
49:     });
50:   });
51: 
52:   it("does not resume the queue when the continuation fails", async () => {
53:     const { calls, base } = setup({ startTurnFails: true });
54:     const result = await resumeThread({ ...base, resumableRunId: runId, queueHeld: true });
55: 
56:     expect(result).toBe(failure);
57:     expect(calls.map((call) => call.command)).toEqual(["startTurn"]);
58:   });
59: 
60:   it("only continues the run when nothing is queued", async () => {
61:     const { calls, base } = setup();
62:     await resumeThread({ ...base, resumableRunId: runId, queueHeld: false });
63: 
64:     expect(calls.map((call) => call.command)).toEqual(["startTurn"]);
65:   });
66: 
67:   it("saves changed modes to the thread before continuing", async () => {
68:     const { calls, base } = setup();
69:     await resumeThread({
70:       ...base,
71:       runtimeMode: "approval-required",
72:       interactionMode: "plan",
73:       resumableRunId: runId,
74:       queueHeld: false,
75:     });
76: 
77:     expect(calls.map((call) => call.command)).toEqual([
78:       "setRuntimeMode",
79:       "setInteractionMode",
80:       "startTurn",
81:     ]);
82:   });
83: 
84:   it("resumes a held queue directly when no run needs continuing", async () => {
85:     const { calls, base } = setup();
86:     await resumeThread({ ...base, resumableRunId: null, queueHeld: true });
87: 
88:     expect(calls.map((call) => call.command)).toEqual(["resumeQueue"]);
89:   });
90: });
```

## Turn 14

Thinking:

```
I'm checking whether the test named "does not resume the queue when the continuation fails" still matches what the PR now does. It was written for dispatch failure, but with an unsupported provider the run now fails deterministically through settleStartFailure, and that releases the queue so the queued message starts. I'm wondering whether that is a regression against the test's intent, since the PR newly makes async failure for providers like Cursor, Grok, Kiro, and Antigravity, and I'm about to compare that with how they behaved before.

I'm weighing whether queued messages running after a failed resume is a real defect or just the intended behavior for unsupported providers, since the error itself tells the user to send a message. The queue release is existing client sequencing, so I lean toward it not being a meaningful bug. I still want to check whether settleStartFailure re-holds the queue before I settle on that.


```

**grep** (completed)

```json
{
  "pattern": "queueHeld",
  "path": "apps/server/src/orchestration-v2",
  "include": "!*.test.ts",
  "limit": 40
}
```

Output:

```
Found 24 matches
/work/apps/server/src/orchestration-v2/Orchestrator.ts:
  Line 902:   return queuedRunsInDeliveryOrder(projection).find((run) => run.queueHeld !== true);

  Line 2323:               payload: { ...run, queueHeld: true },

  Line 2510:               payload: { ...run, queueHeld: true },

  Line 2728:         queuedRun.queueHeld === true ||

  Line 3120:         payload: { ...run, queueHeld: false },

  Line 7141:         ? projection.runs.filter((run) => run.status === "queued" && run.queueHeld === true)

  Line 7154:         payload: { ...held, queueHeld: false },

  Line 7256:         (candidate) => candidate.status === "queued" && candidate.queueHeld === true,

  Line 7313:           ? { queueHeld: true }

  Line 9374:       status: run.status === "queued" ? (run.queueHeld === true ? "idle" : "pending") : "running",

  Line 11700:       if (!failureOwnsQueue || run.status !== "queued" || run.queueHeld !== true) continue;

  Line 11707:         payload: { ...run, queueHeld: false },

  Line 12273:       if (run.queueHeld === true) continue;

  Line 12280:         payload: { ...run, queueHeld: true },

  Line 13872:             ? childRun.queueHeld === true

  Line 14748:             payload: { ...run, queueHeld: false },


/work/apps/server/src/orchestration-v2/ProjectionStore.ts:
  Line 4734:                        AND NOT (status = 'queued' AND json_extract(payload_json, '$.queueHeld') IS 1)

  Line 4783:                     THEN json_extract(payload_json, '$.queueHeld') IS NOT 1

  Line 6077:                 AND json_extract(payload_json, '$.queueHeld') IS NOT 1)

  Line 6090:           AND json_extract(payload_json, '$.queueHeld') IS 1

  Line 7555:           AND json_extract(candidate.payload_json, '$.queueHeld') IS 1


/work/apps/server/src/orchestration-v2/RestartBackgroundNote.ts:
  Line 199:     (run) => !cancelledBeforeStart(run) && !(run.status === "queued" && run.queueHeld === true),


/work/apps/server/src/orchestration-v2/ProviderRuntimeRecoveryService.ts:
  Line 429:         if (run.queueHeld === true && retryableRuns.length === 0) continue;

  Line 440:             queueHeld: true,

```

## Turn 15

**read** (completed)

```json
{
  "path": "apps/server/src/orchestration-v2/Orchestrator.ts",
  "offset": 12250,
  "limit": 40
}
```

Output:

```
Read file apps/server/src/orchestration-v2/Orchestrator.ts, lines 12250-12289
12250:     for (const run of runs) {
12251:       // A resumed queue can have a lower ordinal than a pending continuation source.
12252:       // Stop must reach those sources even when interrupting the resumed run succeeds.
12253:       if (
12254:         (run.status === "cancelled" ||
12255:           (run.status === "failed" && run.restartContinuationOfRunId !== undefined)) &&
12256:         (yield* awaitsRestartContinuation(run).pipe(mapDispatchError(input.command)))
12257:       ) {
12258:         yield* markStoppedRun({ ...input, thread, run });
12259:       }
12260:       if (run.status !== "queued") continue;
12261:       if (bufferedMessageIds.has(run.userMessageId)) {
12262:         yield* dispatchQueuedRunCancel(
12263:           {
12264:             type: "queued-run.cancel",
12265:             commandId: input.command.commandId,
12266:             threadId: thread.id,
12267:             runId: run.id,
12268:           },
12269:           input.events,
12270:         );
12271:         continue;
12272:       }
12273:       if (run.queueHeld === true) continue;
12274:       yield* emitEvent({
12275:         type: "run.updated",
12276:         threadId: thread.id,
12277:         runId: run.id,
12278:         providerInstanceId: run.providerInstanceId,
12279:         occurredAt: input.now,
12280:         payload: { ...run, queueHeld: true },
12281:       });
12282:     }
12283:     const pullRequests = thread.pullRequests ?? [];
12284:     if (pullRequests.some((link) => link.watch !== undefined)) {
12285:       yield* emitEvent({
12286:         type: "thread.pull-request-synced",
12287:         threadId: thread.id,
12288:         providerInstanceId: thread.providerInstanceId,
12289:         occurredAt: input.now,
[Output truncated. Continue reading with offset: 12290]
```

## Turn 16

Thinking:

```
I'm checking the line around 11700 where "failureOwnsQueue" appears, since it's unclear whether the release is being held on failure. I'll look at lines 11680 to 11710 to see how that flag is used.


```

**read** (completed)

```json
{
  "path": "apps/server/src/orchestration-v2/Orchestrator.ts",
  "offset": 11670,
  "limit": 45
}
```

Output:

```
Read file apps/server/src/orchestration-v2/Orchestrator.ts, lines 11670-11714
11670:     yield* emitEvent({
11671:       ...scope,
11672:       type: "turn-item.updated",
11673:       payload: {
11674:         ...withoutPreparationResult(state.preparationItem),
11675:         status: "running",
11676:         title: WORKSPACE_PREPARATION_INPUT,
11677:         completedAt: null,
11678:         updatedAt: now,
11679:       },
11680:     });
11681:     yield* emitEvent({
11682:       ...scope,
11683:       type: "run-attempt.updated",
11684:       payload: { ...state.attempt, status: "pending", completedAt: null },
11685:     });
11686:     yield* emitEvent({
11687:       ...scope,
11688:       type: "node.updated",
11689:       payload: { ...state.rootNode, status: "pending", completedAt: null },
11690:     });
11691:     yield* emitEvent({
11692:       ...scope,
11693:       type: "run.updated",
11694:       payload: { ...state.run, status: "preparing", completedAt: null },
11695:     });
11696:     // Messages held when this preparation failed follow the run again. A hold
11697:     // from a later run (a stop, say) is not this failure's to release.
11698:     const failureOwnsQueue = latestExecutedRun(projection.runs)?.id === state.run.id;
11699:     for (const run of projection.runs) {
11700:       if (!failureOwnsQueue || run.status !== "queued" || run.queueHeld !== true) continue;
11701:       yield* emitEvent({
11702:         type: "run.updated",
11703:         threadId: command.threadId,
11704:         runId: run.id,
11705:         providerInstanceId: run.providerInstanceId,
11706:         occurredAt: now,
11707:         payload: { ...run, queueHeld: false },
11708:       });
11709:     }
11710:   });
11711: 
11712:   const settleBackgroundWork = Effect.fn("Orchestrator.settleBackgroundWork")(function* (input: {
11713:     readonly command: Extract<
11714:       OrchestrationV2ServerCommand,
[Output truncated. Continue reading with offset: 11715]
```

## Turn 17

Thinking:

```
I'm noticing that failed run starts can hold the queue, so a start failure might also hold queued messages. The worry is a race: if the client releases the queue right after dispatch, before the server's failure lands, the held messages could get sent anyway. I need to check whether settleStartFailure actually holds the queue.

I'm wondering whether settleStartFailure keeps the queue held. If it does, the failure could re-hold messages the client had just released, so I'll check that in ProviderTurnStartService.


```

**grep** (completed)

```json
{
  "pattern": "holdQueue|hold.*queue|queue.*held",
  "path": "apps/server/src/orchestration-v2/ProviderTurnStartService.ts",
  "caseSensitive": false
}
```

Output:

```
No matches found
```

**grep** (completed)

```json
{
  "pattern": "const settleStartFailure",
  "path": "apps/server/src/orchestration-v2/ProviderTurnStartService.ts"
}
```

Output:

```
Found 1 matches
/work/apps/server/src/orchestration-v2/ProviderTurnStartService.ts:
  Line 461:       const settleStartFailure = Effect.fn("ProviderTurnStartService.settleStartFailure")(

```

## Turn 18

**read** (completed)

```json
{
  "path": "apps/server/src/orchestration-v2/ProviderTurnStartService.ts",
  "offset": 461,
  "limit": 60
}
```

Output:

```
Read file apps/server/src/orchestration-v2/ProviderTurnStartService.ts, lines 461-520
461:       const settleStartFailure = Effect.fn("ProviderTurnStartService.settleStartFailure")(
462:         function* (failed: {
463:           readonly signal: string;
464:           readonly title: string;
465:           readonly error: Error;
466:           readonly message?: string;
467:         }) {
468:           yield* settleRunBeforeStart({
469:             signal: failed.signal,
470:             status: "failed",
471:             now: yield* DateTime.now,
472:             providerInstanceId: run.providerInstanceId,
473:             itemProviderThreadId: providerThread.id,
474:             item: {
475:               type: "error",
476:               title: failed.title,
477:               failure: makeProviderFailure({
478:                 cause: failed.error,
479:                 message: failed.message ?? startFailureMessage(failed.error),
480:                 class: "provider_error",
481:               }),
482:             },
483:           });
484:         },
485:       );
486:       if (message.attachments.length === 0 && message.text.trimStart().startsWith("/")) {
487:         const isEmptyCompaction =
488:           message.text.trim().toLowerCase() === "/compact" && !projection.hasConversation;
489:         // Preparation may select a new provider; account commands still target the last native session.
490:         const nativeThreads = new Map(
491:           projection.providerThreads
492:             .filter(
493:               (candidate) => candidate.ownerNodeId === null && candidate.nativeThreadRef !== null,
494:             )
495:             .map((candidate) => [candidate.id, candidate]),
496:         );
497:         const previousNativeRun = projection.runs.reduce<OrchestrationV2Run | undefined>(
498:           (previous, candidate) =>
499:             candidate.ordinal < run.ordinal &&
500:             candidate.providerThreadId !== null &&
501:             nativeThreads.has(candidate.providerThreadId) &&
502:             (previous === undefined || candidate.ordinal > previous.ordinal)
503:               ? candidate
504:               : previous,
505:           undefined,
506:         );
507:         const nativeThread = nativeThreads.get(
508:           previousNativeRun?.providerThreadId ??
509:             projection.thread.activeProviderThreadId ??
510:             providerThread.id,
511:         );
512:         const authInstanceId = nativeThread?.providerInstanceId ?? run.providerInstanceId;
513:         const authResult = isEmptyCompaction
514:           ? null
515:           : yield* Effect.result(
516:               providerAuth.tryHandlePromptCommand({
517:                 instanceId: authInstanceId,
518:                 text: projectComposerContextForProvider({
519:                   text: message.text,
520:                   records: message.context?.records ?? [],
[Output truncated. Continue reading with offset: 521]
```

## Turn 19

Thinking:

```
I'm checking whether settleRunBeforeStart is holding the queue when a run has failed.


```

**grep** (completed)

```json
{
  "pattern": "settleRunBeforeStart|run.settle-before-start|settle_before_start",
  "path": "apps/server/src/orchestration-v2",
  "include": "!*.test.ts",
  "limit": 15
}
```

Output:

```
Found 3 matches
/work/apps/server/src/orchestration-v2/ProviderTurnStartService.ts:
  Line 367:       const settleRunBeforeStart = Effect.fn("orchestrationV2.providerTurnStart.settleBeforeStart")(

  Line 468:           yield* settleRunBeforeStart({

  Line 539:           yield* settleRunBeforeStart({

```

## Turn 20

**read** (completed)

```json
{
  "path": "apps/server/src/orchestration-v2/ProviderTurnStartService.ts",
  "offset": 367,
  "limit": 94
}
```

Output:

```
Read file apps/server/src/orchestration-v2/ProviderTurnStartService.ts, lines 367-460
367:       const settleRunBeforeStart = Effect.fn("orchestrationV2.providerTurnStart.settleBeforeStart")(
368:         function* (input: {
369:           readonly signal: string;
370:           readonly status: "completed" | "failed";
371:           readonly now: DateTime.Utc;
372:           readonly startedAt?: DateTime.Utc;
373:           readonly providerInstanceId: OrchestrationV2Run["providerInstanceId"];
374:           readonly itemProviderThreadId: OrchestrationV2ProviderThread["id"];
375:           readonly item:
376:             | Pick<
377:                 Extract<OrchestrationV2TurnItem, { type: "error" }>,
378:                 "type" | "title" | "failure"
379:               >
380:             | Pick<
381:                 Extract<OrchestrationV2TurnItem, { type: "command_execution" }>,
382:                 "type" | "title" | "input" | "output" | "exitCode"
383:               >;
384:           readonly providerThreadUpdate?: OrchestrationV2ProviderThread;
385:         }) {
386:           const { now, status } = input;
387:           const started = input.startedAt === undefined ? {} : { startedAt: input.startedAt };
388:           const item: OrchestrationV2TurnItem = {
389:             id: idAllocator.derive.runSignalTurnItem({ runId, signal: input.signal }),
390:             threadId: projection.thread.id,
391:             runId,
392:             nodeId: rootNode.id,
393:             providerThreadId: input.itemProviderThreadId,
394:             providerTurnId: null,
395:             nativeItemRef: null,
396:             parentItemId: null,
397:             ordinal:
398:               Math.max(
399:                 0,
400:                 ...projection.turnItems
401:                   .filter((item) => item.runId === runId)
402:                   .map((item) => item.ordinal),
403:               ) + 1,
404:             status,
405:             startedAt: now,
406:             completedAt: now,
407:             updatedAt: now,
408:             ...input.item,
409:           };
410:           const eventPayloads = [
411:             { type: "turn-item.updated", payload: item },
412:             { type: "run.updated", payload: { ...run, status, ...started, completedAt: now } },
413:             {
414:               type: "run-attempt.updated",
415:               payload: { ...attempt, status, ...started, completedAt: now },
416:             },
417:             {
418:               type: "node.updated",
419:               payload: { ...rootNode, status, ...started, completedAt: now },
420:             },
421:             ...(input.providerThreadUpdate === undefined
422:               ? []
423:               : [
424:                   {
425:                     type: "provider-thread.updated" as const,
426:                     payload: input.providerThreadUpdate,
427:                   },
428:                 ]),
429:           ] as const;
430:           const events = yield* Effect.forEach(eventPayloads, (event) =>
431:             Effect.gen(function* () {
432:               return {
433:                 ...event,
434:                 id: yield* idAllocator.allocate.event({ threadId: projection.thread.id }),
435:                 threadId: projection.thread.id,
436:                 runId,
437:                 nodeId: rootNode.id,
438:                 providerInstanceId: input.providerInstanceId,
439:                 occurredAt: now,
440:               } satisfies OrchestrationV2DomainEvent;
441:             }),
442:           );
443:           const written = yield* eventSink.writeIfRunCurrent({
444:             threadId: projection.thread.id,
445:             runId,
446:             activeAttemptId: attempt.id,
447:             expectedStatus: "starting",
448:             events,
449:           });
450:           // A steering restart that cannot start still ends a run whose earlier turns counted.
451:           if (written.committed) 
… (307 more characters in traces.json.gz)
```

## Turn 21

Thinking:

```
I'm checking whether the queue is held anywhere, and it isn't, so the queued run will start once the failure releases it. That sequencing is existing client behavior. The mobile test name, "does not resume the queue when the continuation fails," suggests the intent was different, so I'm weighing whether this is a plausible bug or just expected sequencing.

I'm settling on refuting it: there's a real trigger (Cursor thread, stopped with queued messages, then Resume) and a failing continuation, but the queued messages running afterward matches how start failures have always released the queue, so I'm calling it pre-existing behavior rather than a harmful wrong result.


```

I checked all five candidates in the code. One is a real defect (28). The other four are refuted: three describe behaviour that existed before this PR, and one is only about a misplaced comment.

**Confirmed**
- **28 – Resume hides the model-switch divider.** A manual Resume can carry a different model than the stopped run. The new code always attaches a "Resumed thread" notification to it, so `notificationTurnItem` turns the row into a notification and drops `modelSwitch`. The divider then shows up on the next real message instead, or not at all if the user switched back.

**Refuted**
- **25 and 26 (same defect) – automatic usage-limit recovery still sends the text prompt.** This is unchanged, pre-existing behaviour. `UsageLimitRecoveryWorker` still sends "Continue where you left off." exactly as on `main`, and the PR only covers manual Resume. It doesn't make the automatic path worse.
- **27 – the queue is released after the dispatch is accepted.** Releasing held messages as soon as the dispatch succeeds was already how the web and mobile clients worked, so an asynchronous start failure could already lead to this. On an unsupported provider, the result is that the user's queued message runs after the resume fails. That is what the new error message asks for anyway ("Send a message to continue").
- **29 – doc comment sits above the wrong class.** True: the compaction JSDoc now sits above `ProviderResumeUnsupportedError`. But it only affects a comment, which doesn't count as a defect.

```json
{"verdicts": [{"candidate": 25, "verdict": "refuted", "same_as": null, "reason": "Pre-existing and not touched by this PR. UsageLimitRecoveryWorker.ts still sends `text: \"Continue where you left off.\"` with `usageLimitContinuationOfRunId`, exactly as on main. The PR only covers manual Resume (`manualContinuationOfRunId`) and doesn't make the automatic recovery path worse."}, {"candidate": 26, "verdict": "refuted", "same_as": 25, "reason": "Same issue as 25: automatic usage-limit recovery keeps its pre-existing synthetic prompt."}, {"candidate": 27, "verdict": "refuted", "same_as": null, "reason": "Pre-existing client flow. Both clients already released the queue as soon as the dispatch succeeded (`if (turnResult._tag === \"Failure\" || !hasHeldQueuedRuns) return turnResult;`), so an async start failure could already do this. settleStartFailure only marks the continuation failed and doesn't re-hold the queue, so queued messages run afterwards. For an unsupported provider that is what the new error asks the user to do ('Send a message to continue')."}, {"candidate": 28, "verdict": "confirmed", "file": "apps/server/src/orchestration-v2/Orchestrator.ts", "line": 6967, "title": "Manual Resume becomes a notification, so its model-switch divider is dropped and later dividers are computed from the wrong run", "body": "Trigger: the user stops a run on model A, picks model B or a different effort on the same provider instance, and presses Resume. The client sends `modelSelection` with `manualContinuationOfRunId`, and the manual-continuation guard accepts a model change. The PR now always sets a notification for manual continuations: `const notification = command.manualContinuationOfRunId === undefined ? command.notification : { source: { kind: \"system\" }, outcome: \"updated\", summary: \"Resumed thread\" };`. The stored message carries it, so `notificationTurnItem(turnItem, message, ...)` turns the user_message (which had `...modelSwitchSince(projection, modelSelection)`) into a notification and strips `modelSwitch: _modelSwitch`. No divider is shown for the switch. On the next real message, `modelSwitchSince` skips the resume run (`if (!shown.has(run.userMessageId) && run.contextHandoffId === null) continue;`) and compares against the stopped run. The A→B divider then appears on the next message even though the switch happened at Resume, or disappears if the user switched back. Before the PR, the Continue user_message carried the divider.", "reason": "The new unconditional notification on manual resume strips modelSwitch and hides the run from modelSwitchSince."}, {"candidate": 29, "verdict": "refuted", "same_as": null, "reason": "Only a misplaced doc comment: the compaction JSDoc now sits above ProviderResumeUnsupportedError. Comment and style issues don't count as defects, and runtime behaviour is unaffected."}]}
```
