# Session 4: find

Model: openai/gpt-6.1-terra (high). Time: 2.3 min. Tokens: 89306 input, 572544 cached, 2218 output.

## Prompt

````markdown
You are one of several reviewers of pull request #36526 in pingdotgg/t3code. Each reviewer has one job. Yours is below under "Your pass". Another reviewer verifies every candidate afterwards, so a wrong candidate costs nothing and a missed bug is the expensive mistake. Return every candidate with a nameable failure scenario, even when you are unsure.

# Pull request

feat(server): resume stopped provider threads natively

## Problem

Resuming a stopped thread sent a new user message saying "Continue where you left off." This added text to the conversation instead of asking the provider to continue its saved thread.

## Change

Add native resume support for Claude, Codex, and OpenCode. Claude resumes from the last valid history entry after removing interruption markers. Codex and OpenCode receive empty native prompts. Providers without native resume support return an error when no original unsent message is available. Web and mobile now send an empty resume message, and the composer retains the original message when resuming an unsent request.

## Scope

This fixes the existing resume behavior; it adds no independent feature. No issue link was provided.

## Verification

Added focused tests for native resume behavior in the Claude, Codex, and OpenCode adapters, plus orchestration handling for unsupported providers and unsent messages. Live recordings showed resume completing with Codex Luna, Claude Haiku, and OpenCode Inkling 2 Small Free. No test command results were included in the supplied change summary.

# Repository

The working directory is pingdotgg/t3code at commit 481b333c28fa8c3ccc29344b111609d3045ad1bb, the head of this pull request. The branch `main` is at 5e18314b88369981fb6cde7ebc51c0c76ff31d2d, where the pull request starts. The changes to review are `git diff main...HEAD`, shown under "Diff" below. You can read any file, run commands and tests, read the git history and use the web. GitHub and its mirrors are blocked. `rg` (ripgrep) is installed. Dependencies are installed: when a suspicion can be tested, write a few lines under `/tmp/hunt` or a small test beside the code and run it with the repository's test runner, then delete what you added.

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

The folder `.review-history/` has notes on the past of the changed files, from main before 2026-11-09: earlier fixes, the tests that they added, and earlier bot review comments with their outcome. Each note is at the path of its source file plus `.md`. `.review-history/INDEX.md` lists them. Before you finish with a changed file, read its note. Check if this change breaks an earlier fix again or makes the same mistake in new code. Use the test names as edge cases to check. A note is a lead, not a finding: report only what the current code shows.

# Your pass

For every condition the change adds or changes, enumerate the states its inputs can be in and check each: absent, empty, default, repeated, stale, unauthorized, disabled, concurrent, reordered, partially failed. Three principles need a direct question each time they apply. Attribution: when several operations run together and one result is handled afterwards, the handler must know which operation it came from; ask what each possible source does to the handling, and whether a less important failure can hide a more important result. Aggregation: when a value is computed from several items, every decision about those items must use it; a decision that reads one item while a combined value exists is a candidate. Lifetime: state that belongs to one lifetime must start fresh when the next begins; anything kept in a longer-lived scope than the thing it describes is a candidate. Shared or saved state gets one more question: what else reads or writes it, and when?

Go through every changed file before you answer. Do not stop after the first candidate. Test code, mocks and evaluation harnesses are in scope: a mock that behaves differently from the real implementation, or an assertion that cannot fail, is a bug.

# Rules

1. The evaluation is frozen at 2026-11-14T00:54:37-06:00, when this commit was pushed for review.
2. Do not read the review comments, discussion or later commits of pull request #36526, on GitHub or anywhere else.
3. Do not use content created after 2026-11-14T00:54:37-06:00.
4. Your full trace is published and checked against these rules.

# Output

End your answer with one JSON code block, and nothing after it:

```json
{"candidates": [{"file": "path/from/repository/root", "line": 123, "title": "one line", "body": "the trigger, the wrong result, and the evidence you have", "sure": 3}]}
```

`sure` is 1 to 5. An empty list is a valid answer only after you went through every changed file.

````

## Turn 1

**shell** (completed)

```sh
git diff --name-only main...HEAD
```

Output:

```
apps/mobile/src/features/threads/resume-thread.ts
apps/server/src/orchestration-v2/Adapters/ClaudeAdapterV2.test.ts
apps/server/src/orchestration-v2/Adapters/ClaudeAdapterV2.ts
apps/server/src/orchestration-v2/Adapters/CodexAdapterV2.test.ts
apps/server/src/orchestration-v2/Adapters/CodexAdapterV2.ts
apps/server/src/orchestration-v2/Adapters/OpenCode2AdapterV2.test.ts
apps/server/src/orchestration-v2/Orchestrator.ts
apps/server/src/orchestration-v2/ProviderTurnStartService.test.ts
apps/server/src/orchestration-v2/ProviderTurnStartService.ts
apps/server/src/orchestration-v2/RunExecutionService.ts
apps/server/src/orchestration-v2/runtimeLayer.test.ts
apps/web/src/components/chat/useComposerResume.ts
docs/user/composer.md
docs/user/thread-sidebar.md
packages/contracts/src/orchestrationV2.ts
packages/provider-core/src/server/ProviderAdapter.ts
packages/provider-opencode/src/server/adapter.test.ts
packages/provider-opencode/src/server/adapter.ts
packages/provider-opencode/src/server/v2/adapter.ts

```

## Turn 2

I’ll trace the resume state through the orchestration and provider paths, including the historical regression notes for the changed files.

**shell** (completed)

```sh
for f in $(git diff --name-only main...HEAD); do if [ -f ".review-history/$f.md" ]; then printf '\n### %s\n' "$f"; cat ".review-history/$f.md"; fi; done
```

Output:

```

### apps/mobile/src/features/threads/resume-thread.ts
# apps/mobile/src/features/threads/resume-thread.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-11-01. Resume continues a usage-limited thread before its queue. Tests: "continues the limited run before resuming its held queue", "does not resume the queue when the continuation fails", "only continues the run when nothing is queued", "saves changed modes to the thread before continuing".

### apps/server/src/orchestration-v2/Adapters/ClaudeAdapterV2.ts
# apps/server/src/orchestration-v2/Adapters/ClaudeAdapterV2.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-11-06. Report Claude settings compaction threshold. Tests: "reports the settings directory of a reused Claude query".
- 2026-11-05. Turns use the downloaded model catalog.
- 2026-11-03. Show images from MCP and OpenCode outputs. Tests: "preserves inline raster file content and leaves other files unserved".
- 2026-11-03. Claude context meter shows the window for models outside the catalog. Tests: "measures a model outside the catalog against the window Claude reports".
- 2026-11-03. Native forks after an undo no longer copy later turns.
- 2026-11-02. Imported Claude sessions resume on their first turn. Tests: "resumes an imported native session on its first T3 turn".

Past bot comments:
- Lines not changed. Major. Keep the reported window aligned with the reused Claude query. Reply: A reused query now keeps its original settings directory and launch-settings snapshot when resolving the threshold.
- Lines changed later. Minor. Data Integrity & Integration. Reply: capture and every app request refuse a server whose Claude tool-name prefix overlaps another connected server, so an ambiguous match falls back to a plain tool row.
- Lines not changed. `mcpAppError` only constructs an error, which the service conventions explicitly disallow for new helpers. Reply: the helper is gone; each operation constructs `ProviderAdapterProtocolError` in its own `mapError` with the failure as `cause`.

### apps/server/src/orchestration-v2/Adapters/CodexAdapterV2.ts
# apps/server/src/orchestration-v2/Adapters/CodexAdapterV2.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-11-05. Sharing usage limits offer the existing recovery options. Tests: "treats only ChatGPT sharing allowance limits as usage limits", "does not infer sharing codes from incidental mentions in turn errors", "reads sharing codes from structured errors and exact turn details".
- 2026-11-03. Show images from MCP and OpenCode outputs. Tests: "preserves inline raster file content and leaves other files unserved".
- 2026-11-03. Forking a Codex thread archived outside T3 Code no longer fails. Tests: "unarchives an archived Codex source thread before forking it".
- 2026-11-03. Dev servers a Codex agent starts show under its thread. Tests: "counts the app-server as a running agent until its session closes".
- 2026-11-03. Codex threads open in another client are no longer silently replaced. Tests: "reports a thread another Codex client is writing to as in use", "explains a native thread another client is writing to".
- 2026-11-02. Reject oversized goal objectives before dispatch. Tests: "rejects an oversized /goal objective before any goal request", "sends a /goal objective at the 4000 character limit unchanged", "records a provider".

### apps/server/src/orchestration-v2/Orchestrator.ts
# apps/server/src/orchestration-v2/Orchestrator.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not tha
… (15187 more characters in traces.json.gz)
```

## Turn 3

Thinking:

```
**Checking wrapper start**
```

**read** (completed)

```json
{
  "path": "apps/server/src/orchestration-v2/ProviderTurnStartService.ts",
  "offset": 220,
  "limit": 75
}
```

Output:

```
Read file apps/server/src/orchestration-v2/ProviderTurnStartService.ts, lines 220-294
220:           projectionStore.getRuntimeRecoveryProjection(input.threadId).pipe(
221:             Effect.map((current) => current.thread.worktreePath !== input.worktreePath),
222:             Effect.catchCause(() => Effect.succeed(false)),
223:           ),
224:         loadRunInterruptReason: () =>
225:           projectionStore
226:             .getThreadRecords(input.threadId, ["turnItems"], {
227:               turnItemTypes: ["run_interrupt_request"],
228:               turnItemRunIds: [input.runId],
229:             })
230:             .pipe(
231:               Effect.map(({ turnItems }) => {
232:                 const request = turnItems.find((item) => item.type === "run_interrupt_request");
233:                 return request?.type === "run_interrupt_request" ? request.message : undefined;
234:               }),
235:               Effect.catchCause(() => Effect.undefined),
236:             ),
237:       };
238:     };
239: 
240:     const makeDeliverySession = (
241:       session: ProviderAdapter.ProviderAdapterV2SessionRuntime,
242:       startWithHandoffs: (
243:         input: Parameters<ProviderAdapter.ProviderAdapterV2SessionRuntime["startTurn"]>[0],
244:         compact?: boolean,
245:       ) => ReturnType<ProviderAdapter.ProviderAdapterV2SessionRuntime["startTurn"]>,
246:     ) => {
247:       let deliver: typeof startWithHandoffs | undefined = startWithHandoffs;
248:       const start = (
249:         input: Parameters<ProviderAdapter.ProviderAdapterV2SessionRuntime["startTurn"]>[0],
250:         compact = false,
251:       ) =>
252:         Effect.suspend(() => {
253:           if (deliver !== undefined) return deliver(input, compact);
254:           return compact && session.compactThread !== undefined
255:             ? session.compactThread(input)
256:             : session.startTurn(input);
257:         }).pipe(
258:           Effect.ensuring(
259:             Effect.sync(() => {
260:               deliver = undefined;
261:             }),
262:           ),
263:         );
264:       return {
265:         ...session,
266:         startTurn: (input: Parameters<typeof session.startTurn>[0]) => start(input),
267:         ...(session.resumeTurn === undefined
268:           ? {}
269:           : {
270:               resumeTurn: (input: ProviderAdapter.ProviderAdapterV2ResumeTurnInput) =>
271:                 start(ProviderAdapter.resumeTurnInput(input)),
272:             }),
273:         ...(session.compactThread === undefined
274:           ? {}
275:           : {
276:               compactThread: (input: Parameters<typeof session.startTurn>[0]) => start(input, true),
277:             }),
278:       };
279:     };
280: 
281:     const start = Effect.fn("orchestrationV2.providerTurnStart.start")(function* (input: {
282:       readonly threadId: ThreadId;
283:       readonly runId: RunId;
284:       readonly willRetry?: boolean;
285:     }) {
286:       const { runId } = input;
287:       const projection = yield* projectionStore.getTurnStartContext(input.threadId, runId);
288:       const run = projection.runs.find((candidate) => candidate.id === runId);
289:       if (run === undefined) {
290:         return yield* new ProviderTurnStartError({ runId, cause: `Run ${runId} was not found.` });
291:       }
292:       if (run.status !== "starting") {
293:         return;
294:       }
[Output truncated. Continue reading with offset: 295]
```

## Turn 4

Thinking:

```
**Checking accepted attempts**
```

**grep** (completed)

```json
{
  "pattern": "acceptedAttempts",
  "path": "apps/server/src/orchestration-v2/ProviderTurnStartService.ts"
}
```

Output:

```
Found 7 matches
/work/apps/server/src/orchestration-v2/ProviderTurnStartService.ts:
  Line 845:         const acceptedAttempts = projection.attempts.filter(

  Line 850:           acceptedAttempts

  Line 859:           acceptedAttempts

  Line 927:           acceptedAttempts,

  Line 1444:         acceptedAttempts,

  Line 1455:         !acceptedAttempts.some((attempt) => attempt.runId === resumeSource.id)

  Line 1781:             !acceptedAttempts.some((source) => source.nativeThreadId !== undefined)),

```

**read** (completed)

```json
{
  "path": "apps/server/src/orchestration-v2/ProviderTurnStartService.ts",
  "offset": 1540,
  "limit": 260
}
```

Output:

```
Read file apps/server/src/orchestration-v2/ProviderTurnStartService.ts, lines 1540-1799
1540:         },
1541:         ...(nativeForkTransfer === undefined ||
1542:         portableForkFallback !== undefined ||
1543:         runningProviderThread.nativeThreadRef === null
1544:           ? []
1545:           : [
1546:               {
1547:                 id: yield* idAllocator.allocate.event({ threadId: projection.thread.id }),
1548:                 type: "context-transfer.updated" as const,
1549:                 threadId: projection.thread.id,
1550:                 runId: run.id,
1551:                 driver: session.driver,
1552:                 providerInstanceId: run.providerInstanceId,
1553:                 occurredAt: now,
1554:                 payload: {
1555:                   ...nativeForkTransfer,
1556:                   targetProviderInstanceId: run.providerInstanceId,
1557:                   targetRunId: run.id,
1558:                   status: "consumed" as const,
1559:                   resolution: {
1560:                     strategy: "native_fork" as const,
1561:                     providerThreadRef: runningProviderThread.nativeThreadRef,
1562:                   },
1563:                   error: null,
1564:                   updatedAt: now,
1565:                   consumedAt: now,
1566:                 },
1567:               },
1568:             ]),
1569:         // Shown only once the replacement session commits with the running transition.
1570:         ...(recoveryTurnItem === undefined
1571:           ? []
1572:           : [
1573:               {
1574:                 id: yield* idAllocator.allocate.event({ threadId: projection.thread.id }),
1575:                 type: "turn-item.updated" as const,
1576:                 threadId: projection.thread.id,
1577:                 runId: run.id,
1578:                 providerInstanceId: run.providerInstanceId,
1579:                 occurredAt: now,
1580:                 payload: recoveryTurnItem,
1581:               },
1582:             ]),
1583:         {
1584:           id: yield* idAllocator.allocate.event({ threadId: projection.thread.id }),
1585:           type: "run.updated",
1586:           threadId: projection.thread.id,
1587:           runId: run.id,
1588:           nodeId: rootNode.id,
1589:           providerInstanceId: run.providerInstanceId,
1590:           occurredAt: now,
1591:           payload: runningRun,
1592:         },
1593:         {
1594:           id: yield* idAllocator.allocate.event({ threadId: projection.thread.id }),
1595:           type: "run-attempt.updated",
1596:           threadId: projection.thread.id,
1597:           runId: run.id,
1598:           nodeId: rootNode.id,
1599:           providerInstanceId: run.providerInstanceId,
1600:           occurredAt: now,
1601:           payload: runningAttempt,
1602:         },
1603:         {
1604:           id: yield* idAllocator.allocate.event({ threadId: projection.thread.id }),
1605:           type: "node.updated",
1606:           threadId: projection.thread.id,
1607:           runId: run.id,
1608:           nodeId: rootNode.id,
1609:           providerInstanceId: run.providerInstanceId,
1610:           occurredAt: now,
1611:           payload: runningRootNode,
1612:         },
1613:       ];
1614:       const runningWrite = yield* eventSink.writeIfRunCurrent({
1615:         threadId: projection.thread.id,
1616:         runId: run.id,
1617:         activeAttemptId: attempt.id,
1618:         expectedStatus: "starting",
1619:         events,
1620:       });
1621:       if (!runningWrite.committed) {
1622:         return;
1623:       }
1624:       const routableSubagents = projection.subagents.filter((subagent) =>
1625:         RunExecutionService.canRouteRelatedSubagent(subagent.status),
1626:       );
1627:       const persistHandoff = Effect.fn("ProviderTurnStartService.persist")(function* (
1628:         handoff: OrchestrationV2ContextHandoff,
1629:       ) {
1630:         const update
… (8419 more characters in traces.json.gz)
```

**read** (completed)

```json
{
  "path": "apps/server/src/orchestration-v2/Adapters/ClaudeAdapterV2.ts",
  "offset": 12080,
  "limit": 200
}
```

Output:

```
Read file apps/server/src/orchestration-v2/Adapters/ClaudeAdapterV2.ts, lines 12080-12279
12080:             Effect.andThen(
12081:               live.query.applyFlagSettings(claudeLiveSelectionFlagSettings(selection)),
12082:             ),
12083:             Effect.tapError(() =>
12084:               Effect.sync(() => {
12085:                 live.selection = { ...live.selection, queryIdentity: "" };
12086:               }),
12087:             ),
12088:           );
12089:           live.selection = selection;
12090:         });
12091: 
12092:         const openQuery = Effect.fnUntraced(function* (
12093:           turnInput: ProviderAdapter.ProviderAdapterV2TurnInput,
12094:           nativeThreadId: string,
12095:         ) {
12096:           const queryPolicy = yield* queryPolicyForTurn(turnInput);
12097:           const mcpSession = yield* mcpSessions.read(turnInput.threadId);
12098:           const mcpOverrides = claudeMcpQueryOverrides({
12099:             mcpSession,
12100:             readOnlySandbox:
12101:               sandboxPolicyKindForClaudeRuntimePolicy(turnInput.runtimePolicy) === "readOnly",
12102:             ...(queryPolicy.allowedTools === undefined
12103:               ? {}
12104:               : { allowedTools: queryPolicy.allowedTools }),
12105:           });
12106:           const queryPolicyKey = claudeEffectiveQueryPolicyKey(queryPolicy, mcpOverrides);
12107:           const compiledSelection = compileClaudeModelSelection(
12108:             turnInput.modelSelection,
12109:             modelCatalog,
12110:           );
12111:           const resumeSessionAt = yield* getNativeConversationHeadId(turnInput.providerThread);
12112:           const existing = yield* Ref.get(queryContext);
12113:           // Continuations drain existing output without prompting; retain the live process regardless of selection.
12114:           if (
12115:             existing !== null &&
12116:             existing.nativeThreadId === nativeThreadId &&
12117:             !existing.stopping &&
12118:             isClaudeProviderContinuationTurn(turnInput)
12119:           ) {
12120:             return existing;
12121:           }
12122:           if (
12123:             !turnInput.resume &&
12124:             existing !== null &&
12125:             existing.nativeThreadId === nativeThreadId &&
12126:             existing.queryPolicyKey === queryPolicyKey &&
12127:             !existing.stopping &&
12128:             existing.selection.queryIdentity !== compiledSelection.queryIdentity &&
12129:             canApplyClaudeSelectionLive(existing.selection, compiledSelection) &&
12130:             (existing.selection.apiModelId === compiledSelection.apiModelId ||
12131:               existing.openedPermissionMode === queryPolicy.permissionMode)
12132:           ) {
12133:             yield* applySelectionLive(existing, compiledSelection);
12134:           }
12135:           if (
12136:             !turnInput.resume &&
12137:             existing !== null &&
12138:             existing.nativeThreadId === nativeThreadId &&
12139:             existing.queryPolicyKey === queryPolicyKey &&
12140:             !existing.stopping &&
12141:             existing.selection.queryIdentity === compiledSelection.queryIdentity
12142:           ) {
12143:             // A denied ExitPlanMode leaves Claude in plan mode. Restore only from plan:
12144:             // Auto/default may reflect a policy restriction that forbids restoring bypass.
12145:             if (existing.permissionMode === "plan" && existing.openedPermissionMode !== "plan") {
12146:               existing.permissionMode = yield* existing.query
12147:                 .setPermissionMode(existing.openedPermissionMode)
12148:                 .pipe(
12149:                   Effect.as(existing.openedPermissionMode),
12150:                   Effect.catchTags({
12151:                     ClaudeAgentSdkQueryRunnerError: (error) =>
12152:                       existing.openedPermissionMo
… (6904 more characters in traces.json.gz)
```

**read** (completed)

```json
{
  "path": "apps/mobile/src/features/threads/resume-thread.ts"
}
```

Output:

```
Read file apps/mobile/src/features/threads/resume-thread.ts, lines 1-83
1: import type {
2:   ResumeThreadQueueInput,
3:   SetThreadInteractionModeInput,
4:   SetThreadRuntimeModeInput,
5:   StartThreadTurnInput,
6: } from "@t3tools/client-runtime/operations";
7: import type { AtomCommandResult } from "@t3tools/client-runtime/state/runtime";
8: import type {
9:   EnvironmentId,
10:   MessageId,
11:   ModelSelection,
12:   ProviderInteractionMode,
13:   RunId,
14:   RuntimeMode,
15:   ThreadId,
16: } from "@t3tools/contracts";
17: 
18: type Command<Input, E> = (request: {
19:   readonly environmentId: EnvironmentId;
20:   readonly input: Input;
21: }) => Promise<AtomCommandResult<unknown, E>>;
22: 
23: /** Resolves to the first failed command's result, or the last successful one. */
24: export async function resumeThread<E>(input: {
25:   readonly thread: {
26:     readonly environmentId: EnvironmentId;
27:     readonly id: ThreadId;
28:     readonly runtimeMode: RuntimeMode;
29:     readonly interactionMode: ProviderInteractionMode;
30:   };
31:   readonly resumableRunId: RunId | null;
32:   readonly queueHeld: boolean;
33:   readonly runtimeMode: RuntimeMode;
34:   readonly interactionMode: ProviderInteractionMode;
35:   readonly modelSelection: ModelSelection | null;
36:   readonly messageId: MessageId;
37:   readonly createdAt: string;
38:   readonly setRuntimeMode: Command<SetThreadRuntimeModeInput, E>;
39:   readonly setInteractionMode: Command<SetThreadInteractionModeInput, E>;
40:   readonly startTurn: Command<StartThreadTurnInput, E>;
41:   readonly resumeQueue: Command<ResumeThreadQueueInput, E>;
42: }): Promise<AtomCommandResult<unknown, E>> {
43:   const { thread, runtimeMode, interactionMode, createdAt } = input;
44:   const environmentId = thread.environmentId;
45:   // The server holds the queue behind a stopped or usage-limited run until that run is continued.
46:   if (input.resumableRunId !== null) {
47:     // A turn on an existing thread runs with the thread's saved modes, not the turn's.
48:     if (runtimeMode !== thread.runtimeMode) {
49:       const saved = await input.setRuntimeMode({
50:         environmentId,
51:         input: { threadId: thread.id, runtimeMode, createdAt },
52:       });
53:       if (saved._tag === "Failure") return saved;
54:     }
55:     if (interactionMode !== thread.interactionMode) {
56:       const saved = await input.setInteractionMode({
57:         environmentId,
58:         input: { threadId: thread.id, interactionMode, createdAt },
59:       });
60:       if (saved._tag === "Failure") return saved;
61:     }
62:     const continued = await input.startTurn({
63:       environmentId,
64:       input: {
65:         creationSource: "mobile",
66:         threadId: thread.id,
67:         manualContinuationOfRunId: input.resumableRunId,
68:         ...(input.modelSelection ? { modelSelection: input.modelSelection } : {}),
69:         message: {
70:           messageId: input.messageId,
71:           role: "user",
72:           text: "",
73:           attachments: [],
74:         },
75:         runtimeMode,
76:         interactionMode,
77:         dispatchMode: "start",
78:       },
79:     });
80:     if (continued._tag === "Failure" || !input.queueHeld) return continued;
81:   }
82:   return input.resumeQueue({ environmentId, input: { threadId: thread.id } });
83: }
```

## Turn 5

Thinking:

```
**Checking acceptedAttempts per thread**
```

**read** (completed)

```json
{
  "path": "apps/server/src/orchestration-v2/ProviderTurnStartService.ts",
  "offset": 800,
  "limit": 155
}
```

Output:

```
Read file apps/server/src/orchestration-v2/ProviderTurnStartService.ts, lines 800-954
800:               source.ordinal < run.ordinal &&
801:               source.startedAt !== null &&
802:               source.providerThreadId === providerThread.id,
803:           )?.modelSelection;
804:         const sameSelection =
805:           previousSelection === undefined ||
806:           modelSelectionsEqual(previousSelection, run.modelSelection);
807:         const sameNativeThread =
808:           loadedProviderThread.nativeThreadRef?.nativeId ===
809:           providerThread.nativeThreadRef?.nativeId;
810:         const threadUsage = loadedProviderThread.contextUsage ?? providerThread.contextUsage;
811:         const previousUsage = measuredContext
812:           ? { ...threadUsage, ...measuredContext.usage }
813:           : threadUsage;
814:         const reuseTelemetry =
815:           sameSelection ||
816:           (previousSelection !== undefined &&
817:             session.canReuseContextUsage?.(previousSelection, run.modelSelection) === true);
818:         const knownModelWindow = session.getModelContextWindow?.(
819:           run.modelSelection,
820:           resolvedRuntimePolicy.cwd,
821:         );
822:         const handoffUsage = contextUsageForHandoff({
823:           sameNativeThread,
824:           sameSelection,
825:           reuseTelemetry,
826:           previousUsage,
827:           knownModelWindow,
828:         });
829:         const settledHandoffs = projection.contextHandoffs.filter(
830:           (handoff) =>
831:             handoff.toProviderThreadId === providerThread.id &&
832:             handoff.delivery?.nativeThreadId === loadedProviderThread.nativeThreadRef?.nativeId &&
833:             handoff.delivery?.status !== "pending",
834:         );
835:         const deliveredItemIds = new Set(
836:           settledHandoffs.flatMap((handoff) => handoff.delivery?.itemIds ?? []),
837:         );
838:         const coveredItemIds = new Set([
839:           ...deliveredItemIds,
840:           ...settledHandoffs.flatMap((handoff) => handoff.delivery?.omittedItemIds ?? []),
841:         ]);
842:         const deliveredAttemptIds = new Set(
843:           projection.providerTurns.map((turn) => turn.runAttemptId),
844:         );
845:         const acceptedAttempts = projection.attempts.filter(
846:           (source) =>
847:             source.providerThreadId === providerThread.id && deliveredAttemptIds.has(source.id),
848:         );
849:         const nativeInputRunIds = new Set(
850:           acceptedAttempts
851:             .filter(
852:               (source) =>
853:                 source.nativeThreadId !== undefined &&
854:                 source.nativeThreadId === loadedProviderThread.nativeThreadRef?.nativeId,
855:             )
856:             .map((source) => source.runId),
857:         );
858:         const legacyInputRunIds = new Set(
859:           acceptedAttempts
860:             .filter((source) => source.nativeThreadId === undefined)
861:             .map((source) => source.runId),
862:         );
863:         const legacyRecoveredRunIds = new Set(
864:           projection.runs
865:             .filter(
866:               (source) =>
867:                 source.providerThreadId === providerThread.id &&
868:                 settledHandoffs.some(
869:                   (handoff) =>
870:                     handoff.strategy === "full_thread_summary" &&
871:                     handoff.fromProviderThreadIds.includes(providerThread.id) &&
872:                     source.ordinal >= handoff.coveredRunOrdinals.from &&
873:                     source.ordinal <= handoff.coveredRunOrdinals.to,
874:                 ),
875:             )
876:             .map((source) => source.id),
877:         );
878:         // Row identity survives recovery; only accepted native input and delivered history occupy the new session.
879:         const nativeContextEstimate = Effect.gen(function* () {
880:    
… (3700 more characters in traces.json.gz)
```

## Turn 6

Thinking:

```
**Checking budget closure**
```

**grep** (completed)

```json
{
  "pattern": "handoffContextForThread|yield\\* budget|resumeFellBack|goalCommand =",
  "path": "apps/server/src/orchestration-v2/ProviderTurnStartService.ts"
}
```

Output:

```
Found 10 matches
/work/apps/server/src/orchestration-v2/ProviderTurnStartService.ts:
  Line 754:       let resumeFellBack = false;

  Line 764:       const goalCommand = goalDriver && parseGoalCommand(message) !== null;

  Line 794:       const handoffContextForThread = (loadedProviderThread: OrchestrationV2ProviderThread) => {

  Line 915:             !resumeFellBack &&

  Line 948:         function* (context: ReturnType<typeof handoffContextForThread>) {

  Line 1030:       let resumedHandoffContext: ReturnType<typeof handoffContextForThread> | undefined;

  Line 1258:           const context = handoffContextForThread(resumed.success);

  Line 1275:           const freshContext = handoffContextForThread(freshThread);

  Line 1347:         resumeFellBack = true;

  Line 1439:       const handoffContext = resumedHandoffContext ?? handoffContextForThread(loadedProviderThread);

```

## Turn 7

Thinking:

```
**Inspecting orchestrator choices**
```

**read** (completed)

```json
{
  "path": "apps/server/src/orchestration-v2/ProviderTurnStartService.ts",
  "offset": 1240,
  "limit": 218
}
```

Output:

```
Read file apps/server/src/orchestration-v2/ProviderTurnStartService.ts, lines 1240-1457
1240:           uncertainDelivery
1241:             ? Effect.fail(
1242:                 new ProviderAdapter.ProviderAdapterTurnStartError({
1243:                   driver: session.driver,
1244:                   threadId: projection.thread.id,
1245:                   providerThreadId: providerThread.id,
1246:                   runId,
1247:                   cause: "Uncertain native history injection",
1248:                 }),
1249:               )
1250:             : session.resumeThread({
1251:                 providerThread,
1252:                 threadId: projection.thread.id,
1253:                 modelSelection: run.modelSelection,
1254:                 runtimePolicy: resolvedRuntimePolicy,
1255:               }),
1256:         );
1257:         if (resumed._tag === "Success") {
1258:           const context = handoffContextForThread(resumed.success);
1259:           context.budget = yield* Effect.cached(context.budget);
1260:           resumedHandoffContext = context;
1261:           resumedRetryHandoff = yield* prepareRetryHandoff(context);
1262:           const fits = yield* deliverContextHandoffs({
1263:             handoffs: [...handoffs, ...resumedRetryHandoff],
1264:             providerThread: { ...resumed.success, id: providerThread.id },
1265:             budget: context.budget,
1266:             deferInline: isCompactionCommandMessage(message) || goalCommand,
1267:             alreadyDeliveredItemIds: context.deliveredItemIds,
1268:             persist: () => Effect.void,
1269:           }).pipe(
1270:             Effect.as(true),
1271:             Effect.catchTags({ ContextHandoffBudgetError: () => Effect.succeed(false) }),
1272:           );
1273:           if (fits) return resumed.success;
1274:           const freshThread = { ...resumed.success, nativeThreadRef: null };
1275:           const freshContext = handoffContextForThread(freshThread);
1276:           const { handoff } = yield* recoveryHandoff;
1277:           const fitsFresh = yield* deliverContextHandoffs({
1278:             handoffs: withRecoveryHandoff(handoff),
1279:             providerThread: freshThread,
1280:             budget: freshContext.budget,
1281:             alreadyDeliveredItemIds: freshContext.deliveredItemIds,
1282:             persist: () => Effect.void,
1283:           }).pipe(
1284:             Effect.as(true),
1285:             Effect.catchTags({ ContextHandoffBudgetError: () => Effect.succeed(false) }),
1286:           );
1287:           if (!fitsFresh) return resumed.success;
1288:           const hasPendingWork = yield* (
1289:             session.hasPendingBackgroundWorkForThread?.(resumed.success, {
1290:               includeSubagents: true,
1291:             }) ??
1292:               session.hasPendingBackgroundWork ??
1293:               Effect.succeed(false)
1294:           );
1295:           if (hasPendingWork) {
1296:             return yield* loadFromProvider(
1297:               Effect.fail(
1298:                 new ProviderAdapter.ProviderAdapterTurnStartError({
1299:                   driver: session.driver,
1300:                   threadId: projection.thread.id,
1301:                   providerThreadId: providerThread.id,
1302:                   runId,
1303:                   cause: new ContextHandoffBackgroundWorkError(),
1304:                 }),
1305:               ),
1306:             );
1307:           }
1308:         }
1309:         resumedHandoffContext = undefined;
1310:         resumedRetryHandoff = [];
1311:         if (!(yield* isCurrentAttemptInStatus("starting"))) return undefined;
1312:         // Another client is still writing to the native thread. A fresh
1313:         // session here would silently split the conversation from it.
1314:         if (
1315:           resumed._tag === "Failure" &&
1316:           resumed.failure._tag === "ProviderAdapterThreadInUseError"
1317:         ) {
1318:           re
… (6669 more characters in traces.json.gz)
```

## Turn 8

Thinking:

```
**Inspecting retry handoff**
```

**read** (completed)

```json
{
  "path": "apps/server/src/orchestration-v2/ProviderTurnStartService.ts",
  "offset": 947,
  "limit": 85
}
```

Output:

```
Read file apps/server/src/orchestration-v2/ProviderTurnStartService.ts, lines 947-1031
947:       const prepareRetryHandoff = Effect.fn("ProviderTurnStartService.prepareRetryHandoff")(
948:         function* (context: ReturnType<typeof handoffContextForThread>) {
949:           const { missedRunIds, coveredItemIds, missedRuns } = context;
950:           const missedItems =
951:             missedRunIds.size === 0
952:               ? []
953:               : (yield* projectionStore.getTurnStartHistory(input.threadId, [
954:                   ...missedRunIds,
955:                 ])).filter(
956:                   (item) =>
957:                     item.runId !== null &&
958:                     missedRunIds.has(item.runId) &&
959:                     !coveredItemIds.has(item.id) &&
960:                     historicalMessage(item) !== null,
961:                 );
962:           const retryHandoff =
963:             missedItems.length === 0
964:               ? []
965:               : [
966:                   yield* contextHandoffService.prepareProviderHandoff({
967:                     threadId: projection.thread.id,
968:                     targetRunId: run.id,
969:                     transferId: null,
970:                     fromProviderThreadIds: [providerThread.id],
971:                     toProviderThreadId: providerThread.id,
972:                     fromProviderInstanceId: run.providerInstanceId,
973:                     toProviderInstanceId: run.providerInstanceId,
974:                     coveredRunOrdinals: {
975:                       from: missedRuns[0]!.ordinal,
976:                       to: missedRuns.at(-1)!.ordinal,
977:                     },
978:                     strategy: "delta_since_target_last_seen",
979:                     items: missedItems,
980:                     runs: projection.runs,
981:                     createdAt: yield* DateTime.now,
982:                   }),
983:                 ];
984:           return retryHandoff;
985:         },
986:       );
987:       const prepareRecoveryHandoff = Effect.fn("ProviderTurnStartService.prepareRecoveryHandoff")(
988:         function* () {
989:           const transferId = yield* idAllocator.allocate.contextTransfer({
990:             sourceThreadId: projection.thread.id,
991:             targetThreadId: projection.thread.id,
992:             type: "provider_resume_fallback",
993:           });
994:           const createdAt = yield* DateTime.now;
995:           const handoff = yield* contextHandoffService.prepareProviderHandoff({
996:             threadId: projection.thread.id,
997:             targetRunId: run.id,
998:             transferId,
999:             fromProviderThreadIds: [providerThread.id],
1000:             toProviderThreadId: providerThread.id,
1001:             fromProviderInstanceId: providerThread.providerInstanceId,
1002:             toProviderInstanceId: run.providerInstanceId,
1003:             coveredRunOrdinals: { from: 1, to: Math.max(1, run.ordinal - 1) },
1004:             strategy: "full_thread_summary",
1005:             runs: projection.runs,
1006:             items: (yield* projectionStore.getTurnStartHistory(input.threadId)).filter(
1007:               (item) =>
1008:                 item.runId === null ||
1009:                 projection.runs.some(
1010:                   (source) => source.id === item.runId && source.ordinal < run.ordinal,
1011:                 ),
1012:             ),
1013:             createdAt,
1014:           });
1015:           return { handoff, transferId, createdAt };
1016:         },
1017:       );
1018:       const recoveryHandoff = yield* Effect.cached(prepareRecoveryHandoff());
1019:       const withRecoveryHandoff = (handoff: OrchestrationV2ContextHandoff) => {
1020:         // Delivery ranks later handoffs as newer history. Pending handoffs from
1021:         // earlier runs predate this summary; handoffs for this run (provider-switch
1022:         // delta, merge-back) are newer and m
… (608 more characters in traces.json.gz)
```

## Turn 9

Thinking:

```
**Checking worker message schema**
```

**grep** (completed)

```json
{
  "pattern": "getSessionMessages",
  "path": "apps/server/src"
}
```

Output:

```
Found 13 matches
/work/apps/server/src/claudeHistoryWorker.ts:
  Line 1: import { forkSession, getSessionMessages } from "@anthropic-ai/claude-agent-sdk";

  Line 23:     method === "getSessionMessages"

  Line 24:       ? await getSessionMessages(sessionId, options)

  Line 27:             const headMessageId = await getSessionMessages(forked.sessionId, options)


/work/apps/server/src/orchestration-v2/Adapters/ClaudeAdapterV2.ts:
  Line 47:   getSessionMessages,

  Line 1255:   readonly method: "forkSession" | "getSessionMessages";

  Line 1386:               method: "getSessionMessages",

  Line 1392:               Effect.mapError((cause) => queryRunnerError(cause, "getSessionMessages")),

  Line 1860:                 getSessionMessages(

  Line 1864:               catch: (cause) => queryRunnerError(cause, "getSessionMessages"),


/work/apps/server/src/cli/deferredImports.test.ts:
  Line 150:       const history = yield* runCli(["__claude-history", "getSessionMessages", "session"]).pipe(

  Line 159:       yield* runCli(["__claude-history", "getSessionMessages", "session"]);

  Line 162:         ["getSessionMessages", "session", undefined],

```

**read** (completed)

```json
{
  "path": "apps/server/src/orchestration-v2/Orchestrator.ts",
  "offset": 6900,
  "limit": 170
}
```

Output:

```
Read file apps/server/src/orchestration-v2/Orchestrator.ts, lines 6900-7069
6900:       const turns = projection.providerSessions.find((session) => session.id === providerSessionId)
6901:         ?.capabilities.turns;
6902:       const targetMessage = projection.messages.find(
6903:         (message) => message.id === target?.userMessageId,
6904:       );
6905:       if (
6906:         target?.status === "running" &&
6907:         turns !== undefined &&
6908:         turns.supportsInterrupt &&
6909:         turns.supportsQueuedMessages &&
6910:         !turns.supportsSteeringByInterruptRestart &&
6911:         (targetMessage === undefined || !isNativeMaintenanceCommand(targetMessage)) &&
6912:         !(yield* stopReachedRun(command, command.threadId, target.id))
6913:       ) {
6914:         // The restart replaces the stopped turn, so an older held queue does not hold it.
6915:         queuedRunStop = {
6916:           runId: target.id,
6917:           reason: "Stopped to send a new message",
6918:           skipsHeldQueue: true,
6919:         };
6920:         dispatchMode = { type: "queue_after_active" };
6921:       }
6922:     }
6923:     // Steer mailbox deliveries, delegated task questions, and command notices
6924:     // into an active goal under the thread lock: queued behind a long turn or a
6925:     // goal run, they are never seen. Never interrupt/restart a turn for one.
6926:     const noticeKind = command.notification?.source.kind;
6927:     const commandNotice = noticeKind === "command" && command.creationSource === "server";
6928:     if (
6929:       !freshContext &&
6930:       (delegatedCompletion !== undefined
6931:         ? delegatedCompletion.taskIds.every(
6932:             (id) =>
6933:               projection.subagents.find((task) => task.id === id)?.completionWake === "always",
6934:           )
6935:         : noticeKind === "delegated_task" || commandNotice)
6936:     ) {
6937:       const active = projection.runs.find((run) => run.status === "running");
6938:       const providerThread = projection.providerThreads.find(
6939:         (row) => row.id === active?.providerThreadId,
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
6980:           : dele
… (4319 more characters in traces.json.gz)
```

**read** (completed)

```json
{
  "path": "apps/server/src/orchestration-v2/Adapters/ClaudeAdapterV2.ts",
  "offset": 1250,
  "limit": 90
}
```

Output:

```
Read file apps/server/src/orchestration-v2/Adapters/ClaudeAdapterV2.ts, lines 1250-1339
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
1279:       [...workerArguments, input.method, input.sessionId, encodeClaudeJson(input.options ?? {})],
1280:       {
1281:         env: {
1282:           ...input.environment,
1283:           ELECTRON_RUN_AS_NODE: "1",
1284:         },
1285:       },
1286:     ),
1287:   ).pipe(Effect.timeout("30 seconds"));
1288:   if (result.code !== 0) {
1289:     return yield* new ClaudeAgentSdkQueryRunnerError({
1290:       method: input.method,
1291:       cause: result.stderr.trim() || `Claude history worker exited with code ${result.code}.`,
1292:     });
1293:   }
1294:   return result.stdout;
1295: });
1296: 
1297: const forkClaudeSessionInWorker = Effect.fn("forkClaudeSessionInWorker")(function* (
1298:   input: ClaudeAgentSdkSessionForkInput,
1299: ) {
1300:   return yield* runClaudeWorker({ ...input, method: "forkSession" }).pipe(
1301:     Effect.flatMap(decodeClaudeHistoryFork),
1302:   );
1303: });
1304: 
1305: export const layerQueryRunner: Layer.Layer<
1306:   ClaudeAgentSdkQueryRunner,
1307:   never,
1308:   | ChildProcessSpawner.ChildProcessSpawner
1309:   | SecureRandom.SecureRandom
1310:   | Path.Path
1311:   | PortScanner.PortDiscovery
1312:   | ProviderEventLoggers.ProviderEventLoggers
1313: > = Layer.effect(
1314:   ClaudeAgentSdkQueryRunner,
1315:   Effect.gen(function* () {
1316:     const random = yield* SecureRandom.SecureRandom;
1317:     const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
1318:     const path = yield* Path.Path;
1319:     const { native: nativeEventLogger } = yield* ProviderEventLoggers.ProviderEventLoggers;
1320:     const agentScope = yield* AgentScope;
1321:     const platform = yield* HostProcess.Platform;
1322:     const runFork = Effect.runForkWith(yield* Effect.context<never>());
1323:     const hostEnvironment = yield* HostProcess.Environment;
1324:     const portDiscovery = yield* PortScanner.PortDiscovery;
1325:     const processRunner = yield* ProcessRunner.make();
1326:     const readProcessTable = processRunner
1327:       .run({ command: "ps", args: ["-A", "-o", "pid=,ppid=,pgid=,lstart="], timeout: "5 seconds" })
1328:       .pipe(
1329:         Effect.map((result) => (result.code === 0 ? parseClaudeProcessTable(result.stdout) : [])),
1330:         Effect.orElseSucceed(() => []),
1331:       );
1332:     // Without an agent scope, a job that left the CLI's group escapes the group kill and is
1333:     // re-parented once the CLI exits. So the CLI's tree is recorded while it runs, and what is
1334:     // still the same process (pid and start time) is stopped a
… (480 more characters in traces.json.gz)
```

**read** (completed)

```json
{
  "path": "packages/provider-opencode/src/server/v2/adapter.ts",
  "offset": 4460,
  "limit": 90
}
```

Output:

```
Read file packages/provider-opencode/src/server/v2/adapter.ts, lines 4460-4549
4460:       const finishControl = lock.withPermit(
4461:         Effect.suspend(() =>
4462:           state.active === turn ? finishTurn(state, { status: "completed" }) : Effect.void,
4463:         ),
4464:       );
4465:       const text = turnInput.message.text.trim();
4466:       const bare = turnInput.message.attachments.length === 0;
4467:       const id = turnPromptId(sessionId, turnInput.attemptId);
4468:       const goalCommand = supportsNativeGoals() ? parseGoalCommand(turnInput.message) : null;
4469:       if (goalCommand?.type === "show") {
4470:         if (!sending()) return;
4471:         yield* readGoal(state);
4472:         return yield* finishControl;
4473:       }
4474:       if (bare && text === "/compact") {
4475:         if (!sending()) return;
4476:         return yield* client.session.compact({ sessionID, id }).pipe(Effect.asVoid);
4477:       }
4478:       const location = { directory: turnInput.runtimePolicy.cwd ?? host.paths.cwd };
4479:       const command = bare ? commandOf(text) : undefined;
4480:       if (command !== undefined) {
4481:         const commands = yield* client.command.list({ location }).pipe(
4482:           Effect.timeout(INVENTORY_TIMEOUT),
4483:           Effect.map((list) => list.data),
4484:           Effect.orElseSucceed(() => []),
4485:         );
4486:         if (commands.some((entry) => entry.name === command.name)) {
4487:           // session.command neither accepts nor returns our ID; record the preceding history boundary.
4488:           const newest = yield* client.message.list({ sessionID, order: "desc", limit: 1 });
4489:           yield* markBefore(sessionId, newest.data[0]?.id ?? null);
4490:           if (!sending()) return;
4491:           yield* client.session.command({ sessionID, ...command });
4492:           if (goalCommand?.type === "pause" || goalCommand?.type === "clear") {
4493:             yield* finishControl;
4494:           }
4495:           return;
4496:         }
4497:       }
4498:       const mentions = skillMentions(text);
4499:       const skills = mentions.length === 0 ? [] : yield* skillsMentioned(location, mentions);
4500:       const files = yield* promptFiles(turnInput.message.attachments);
4501:       const messageText = turnInput.resume ? "" : yield* promptText(turnInput);
4502:       if (!sending()) return;
4503:       return yield* client.session
4504:         .prompt({
4505:           sessionID,
4506:           id,
4507:           text: messageText,
4508:           ...(files.length === 0 ? {} : { files }),
4509:           ...(skills.length === 0
4510:             ? {}
4511:             : { skills: skills.map((id) => ({ id: Skill.ID.make(id) })) }),
4512:         })
4513:         .pipe(Effect.asVoid);
4514:     });
4515: 
4516:     const runtime: ProviderAdapter.ProviderAdapterV2SessionRuntime = {
4517:       instanceId,
4518:       driver,
4519:       providerSessionId: input.providerSessionId,
4520:       get providerSession() {
4521:         return session;
4522:       },
4523:       events: Stream.fromQueue(events),
4524:       // Idle release must wait for background children and held wakes after parent settlement.
4525:       hasPendingBackgroundWork: Effect.sync(() => [...threads.values()].some(owesWork)),
4526:       hasPendingBackgroundWorkForThread: (providerThread) =>
4527:         Effect.sync(() => {
4528:           const nativeId = providerThread.nativeThreadRef?.nativeId;
4529:           const state = nativeId == null ? undefined : threads.get(nativeId);
4530:           return state !== undefined && hasBackground(state);
4531:         }),
4532:       getModelContextWindow: (selection, cwd) =>
4533:         selection.instanceId === instanceId
4534:           ? windowOf(cwd === undefined ? session.cwd : cwd, selection.model)
4535:           : undefined,
4536:       ensureThread: Effect.fn("OpenCode2Adapter.ensureThread")(
4537:         function* 
… (799 more characters in traces.json.gz)
```

## Turn 10

**shell** (completed)

```sh
rg -n 'function getSessionMessages|type GetSessionMessagesOptions|interface GetSessionMessagesOptions' node_modules apps/server/node_modules --glob '*.d.ts' -m 4
```

Output:

```
(no output)Exit code: 1
```

## Turn 11

Thinking:

```
**Checking resume validation**
```

**grep** (completed)

```json
{
  "pattern": "manualContinuationOfRunId",
  "path": "apps/server/src/orchestration-v2/Orchestrator.ts"
}
```

Output:

```
Found 11 matches
/work/apps/server/src/orchestration-v2/Orchestrator.ts:
  Line 6430:               command.manualContinuationOfRunId,

  Line 6491:     if (command.manualContinuationOfRunId !== undefined) {

  Line 6492:       const source = projection.runs.find((run) => run.id === command.manualContinuationOfRunId);

  Line 6968:       command.manualContinuationOfRunId === undefined

  Line 6976:       command.manualContinuationOfRunId !== undefined

  Line 7334:         ...(command.manualContinuationOfRunId === undefined

  Line 7336:           : { manualContinuationOfRunId: command.manualContinuationOfRunId }),

  Line 7745:         ...(command.manualContinuationOfRunId === undefined

  Line 7747:           : { manualContinuationOfRunId: command.manualContinuationOfRunId }),

  Line 8540:       ...(command.manualContinuationOfRunId === undefined

  Line 8542:         : { manualContinuationOfRunId: command.manualContinuationOfRunId }),

```

## Turn 12

**read** (completed)

```json
{
  "path": "apps/server/src/orchestration-v2/Orchestrator.ts",
  "offset": 6470,
  "limit": 95
}
```

Output:

```
Read file apps/server/src/orchestration-v2/Orchestrator.ts, lines 6470-6564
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
6501:         projection.thread.deletedAt !== null ||
6502:         projection.runtimeRequests.some((request) => request.status === "pending")
6503:       ) {
6504:         return yield* new OrchestratorDispatchError({
6505:           commandId: command.commandId,
6506:           commandType: command.type,
6507:           cause: "This thread can no longer be resumed from that run.",
6508:         });
6509:       }
6510:     }
6511:     if (command.usageLimitContinuationOfRunId !== undefined) {
6512:       const run = usageLimitBlockedRun(projection.runs, projection.turnItems, null);
6513:       const failure = latestRootProviderFailure(run, projection.turnItems);
6514:       const recovery = projection.thread.limitRecovery;
6515:       const now = yield* DateTime.now;
6516:       if (
6517:         run?.id !== command.usageLimitContinuationOfRunId ||
6518:         failure?.class !== "usage_limit" ||
6519:         threadShellFromProjection(projection).lastErrorClass !== "usage_limit" ||
6520:         !recovery?.autoResume ||
6521:         recovery.requestId !== command.usageLimitRecoveryRequestId ||
6522:         recovery.runId !== run.id ||
6523:         recovery.resetAt !== failure.resetAt ||
6524:         Date.parse(recovery.resetAt) > DateTime.toEpochMillis(now) ||
6525:         projection.thread.archivedAt !== null ||
6526:         projection.thread.deletedAt !== null ||
6527:         projection.thread.settledOverride === "settled" ||
6528:         projection.thread.providerInstanceId !== run.providerInstanceId ||
6529:         projection.runtimeRequests.some((request) => request.status === "pending") ||
6530:         (projection.thread.snoozedUntil != null &&
6531:           DateTime.toEpochMillis(projection.thread.snoozedUntil) > DateTime.toEpochMillis(now))
6532:       ) {
6533:         yield* emit(
6534:           events,
6535:           command,
6536:         )({
6537:           type: "thread.metadata-updated",
6538:           threadId: command.threadId,
6539:           occurredAt: now,
6540:           payload: {
6541:             ...projection.thread,
6542:             ...(recovery?.autoResume &&
6543:             recovery.requestId === command.usageLimitRecoveryRequestId &&
6544:             recovery.runId === command.usageLimitContinuationOfRunId &&
6545:             projectio
… (916 more characters in traces.json.gz)
```

## Turn 13

Thinking:

```
**Checking selection setup**
```

**grep** (completed)

```json
{
  "pattern": "provider-turn.updated|providerTurnId:|turn.started",
  "path": "apps/server/src/orchestration-v2/RunExecutionService.ts",
  "limit": 20
}
```

Output:

```
Found 9 matches
/work/apps/server/src/orchestration-v2/RunExecutionService.ts:
  Line 341:   readonly providerTurnId: ProviderTurnId | null;

  Line 378:     providerTurnId: ProviderTurnId,

  Line 785:                     type: "provider-turn.updated" as const,

  Line 841:                       providerTurnId: input.terminal.providerTurnId,

  Line 946:           providerTurnId:

  Line 1090:             providerTurnId: input.attempt.providerTurnId,

  Line 1623:                     providerTurnId: startedRootTurn.id,

  Line 1740:                             providerTurnId: routing.rootProviderTurnId,

  Line 2018:     providerTurnId: input.rootNode.providerTurnId,

```

## Turn 14

Thinking:

```
**Checking attachment budgets**
```

Thinking:

```
**Reading resumeQueue behavior**
```

**grep** (completed)

```json
{
  "pattern": "resumeQueue|resumeThreadQueue|queue.resume",
  "path": "apps/server/src/orchestration-v2/Orchestrator.ts",
  "limit": 30
}
```

Output:

```
Found 7 matches
/work/apps/server/src/orchestration-v2/Orchestrator.ts:
  Line 385:   readonly resumeQueuedRuns: Effect.Effect<number, OrchestratorV2Error>;

  Line 652:     case "queue.resume":

  Line 3125:   const resumeQueuedRuns = Effect.gen(function* () {

  Line 14685:       case "queue.resume": {

  Line 14872:     if (command.type === "queue.resume" || command.type === "queued-run.start") {

  Line 15104:       command.type === "queue.resume" ||

  Line 15632:     resumeQueuedRuns,

```

## Turn 15

**read** (completed)

```json
{
  "path": "apps/server/src/orchestration-v2/Orchestrator.ts",
  "offset": 14675,
  "limit": 90
}
```

Output:

```
Read file apps/server/src/orchestration-v2/Orchestrator.ts, lines 14675-14764
14675:         cancelUnsettledEffects = yield* dispatchThreadStop(command, events, effects);
14676:         break;
14677:       case "queued-message.promote-to-steer":
14678:         cancelUnsettledEffects = yield* dispatchQueuedMessagePromoteToSteer(
14679:           command,
14680:           events,
14681:           effects,
14682:         );
14683:         break;
14684:       case "queued-run.start":
14685:       case "queue.resume": {
14686:         const projection = yield* loadProjectionForCommand(
14687:           command,
14688:           ["runs", "turnItems", "providerSessions", "messages"],
14689:           { turnItemTypes: ["error"], messageRoles: ["user"] },
14690:         );
14691:         if (projection.thread.archivedAt !== null || projection.thread.deletedAt !== null) {
14692:           return yield* new OrchestratorDispatchError({
14693:             commandId: command.commandId,
14694:             commandType: command.type,
14695:             cause: `Thread ${command.threadId} is not active.`,
14696:           });
14697:         }
14698:         const selectedRunId = command.type === "queued-run.start" ? command.runId : undefined;
14699:         const selectedRun =
14700:           selectedRunId === undefined
14701:             ? undefined
14702:             : projection.runs.find((run) => run.id === selectedRunId && run.status === "queued");
14703:         if (selectedRunId !== undefined) {
14704:           const selectedMessage = projection.messages.find(
14705:             (message) => message.id === selectedRun?.userMessageId,
14706:           );
14707:           if (
14708:             selectedRun === undefined ||
14709:             selectedMessage === undefined ||
14710:             selectedMessage.delegatedCompletion !== undefined ||
14711:             selectedMessage.notification !== undefined ||
14712:             projection.runs.some(isActiveRun)
14713:           ) {
14714:             return yield* new OrchestratorDispatchError({
14715:               commandId: command.commandId,
14716:               commandType: command.type,
14717:               cause: "A queued user message can only be sent now while the thread is stopped.",
14718:             });
14719:           }
14720:         }
14721:         const nextRun = selectedRun ?? queuedRunsInDeliveryOrder(projection)[0];
14722:         if (
14723:           usageLimitHoldsQueue(
14724:             projection,
14725:             nextRun === undefined
14726:               ? projection.thread.providerInstanceId
14727:               : queuedRunModelSelection(projection, nextRun).instanceId,
14728:           )
14729:         ) {
14730:           return yield* new OrchestratorDispatchError({
14731:             commandId: command.commandId,
14732:             commandType: command.type,
14733:             cause: "Continue the limited thread before resuming its queue.",
14734:           });
14735:         }
14736:         const now = yield* DateTime.now;
14737:         const queued = projection.runs.filter((run) => run.status === "queued");
14738:         for (const run of queued) {
14739:           yield* emit(
14740:             events,
14741:             command,
14742:           )({
14743:             type: "run.updated",
14744:             threadId: command.threadId,
14745:             runId: run.id,
14746:             providerInstanceId: run.providerInstanceId,
14747:             occurredAt: now,
14748:             payload: { ...run, queueHeld: false },
14749:           });
14750:         }
14751:         if (queued.length === 0) {
14752:           yield* emit(
14753:             events,
14754:             command,
14755:           )({
14756:             type: "thread.metadata-updated",
14757:             threadId: command.threadId,
14758:             occurredAt: now,
14759:             payload: projection.thread,
14760:           });
14761:         }
14762:         break;
1
… (109 more characters in traces.json.gz)
```

## Turn 16

```json
{"candidates":[{"file":"apps/server/src/orchestration-v2/ProviderTurnStartService.ts","line":1455,"title":"Check acceptance on the source provider when switching providers","body":"If a stopped run reached provider A and the user selects provider B before resuming, acceptedAttempts contains only attempts for B's provider thread. The source therefore appears unsent and its original request is sent again as a new prompt, even though A accepted and may already have acted on it. This can repeat side effects instead of continuing the stopped work.","sure":5},{"file":"apps/server/src/orchestration-v2/ProviderTurnStartService.ts","line":1454,"title":"Follow continuation ancestry to recover an unsent request","body":"If the original run is interrupted before acceptance and its first manual continuation is also interrupted before acceptance, the next resume points at that continuation. The manualContinuationOfRunId check excludes it, so the original unsent message is not recovered. The adapter instead gets an empty native resume, or an unsupported-provider error, despite the original request never having reached the provider.","sure":5},{"file":"apps/server/src/orchestration-v2/ProviderTurnStartService.ts","line":1460,"title":"Exclude the resent request from the missed-run handoff","body":"When resuming a request that was interrupted before provider acceptance, the source run also qualifies as a missed run. prepareRetryHandoff includes its user message in the history handoff, while the new unsentResumeMessage path sends that same message as the active prompt. The provider can therefore receive the original request twice, once as history or inline context and once as the new request.","sure":4},{"file":"apps/server/src/orchestration-v2/ProviderTurnStartService.ts","line":1459,"title":"Recalculate handoff fit using the recovered original message","body":"The resumed-session fit probe at lines 1258–1272 can cache and evaluate the handoff budget before this branch restores the original unsent text, and the budget uses the empty resume message's attachments. A large original request or attachment can therefore be omitted from the fit calculation, allowing a handoff plus the resent request to exceed the model's context budget rather than selecting a fitting recovery.","sure":4},{"file":"apps/server/src/orchestration-v2/ProviderTurnStartService.ts","line":1463,"title":"Keep the held queue held when native resume is unsupported","body":"For an unsupported provider, the resume command succeeds when the continuation run is created, but this failure is settled later by the effect worker. Both clients issue queue.resume immediately after the successful start command, so a held queue can be released and its messages run after this asynchronous failure instead of remaining held behind the stopped run.","sure":4},{"file":"apps/server/src/orchestration-v2/Adapters/ClaudeAdapterV2.ts","line":1227,"title":"Handle interruption rows containing mixed tool results","body":"If Claude stops a batch of parallel tool calls and a single user history entry contains both a completed tool result and an interrupted error result, the blocks.every test does not remove that entry. The stop marker is removed but the refusal result remains in the resumed history, so Claude sees the tool as explicitly rejected instead of resuming the interrupted work. The added test only covers an interruption entry containing exclusively interrupted results.","sure":3}]}
```
