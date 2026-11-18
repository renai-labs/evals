# Session 1: find

Model: openai/gpt-6.1-terra (high). Time: 2.5 min. Tokens: 112172 input, 1084672 cached, 2634 output.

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

Read every hunk of the diff. Then read the whole enclosing function of each hunk, not only the changed lines. For every line ask: what input, state, timing or platform makes this line wrong? Look for inverted or incomplete conditions, off-by-one, a missing await, a falsy value treated as absent, the wrong variable after a copy-paste, an error swallowed where it should propagate, a value read before it is set. Two principles apply everywhere: anything shown to a user or stored as a result must be computed from what happened, not from what was requested; and a stand-in for real code (a mock, stub or fixture) must behave like the thing it replaces in every way a test depends on.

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

Thinking:

```
**Inspecting notes and code**
```

I’ll trace the changed paths through their surrounding logic and check the history notes for regressions, then report concrete failure scenarios.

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

**shell** (completed)

```sh
for f in $(git diff --name-only main...HEAD); do if [ -f ".review-history/$f.md" ]; then printf '\n--- %s ---\n' "$f"; cat ".review-history/$f.md"; fi; done
```

Output:

```

--- apps/mobile/src/features/threads/resume-thread.ts ---
# apps/mobile/src/features/threads/resume-thread.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-11-01. Resume continues a usage-limited thread before its queue. Tests: "continues the limited run before resuming its held queue", "does not resume the queue when the continuation fails", "only continues the run when nothing is queued", "saves changed modes to the thread before continuing".

--- apps/server/src/orchestration-v2/Adapters/ClaudeAdapterV2.ts ---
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

--- apps/server/src/orchestration-v2/Adapters/CodexAdapterV2.ts ---
# apps/server/src/orchestration-v2/Adapters/CodexAdapterV2.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-11-05. Sharing usage limits offer the existing recovery options. Tests: "treats only ChatGPT sharing allowance limits as usage limits", "does not infer sharing codes from incidental mentions in turn errors", "reads sharing codes from structured errors and exact turn details".
- 2026-11-03. Show images from MCP and OpenCode outputs. Tests: "preserves inline raster file content and leaves other files unserved".
- 2026-11-03. Forking a Codex thread archived outside T3 Code no longer fails. Tests: "unarchives an archived Codex source thread before forking it".
- 2026-11-03. Dev servers a Codex agent starts show under its thread. Tests: "counts the app-server as a running agent until its session closes".
- 2026-11-03. Codex threads open in another client are no longer silently replaced. Tests: "reports a thread another Codex client is writing to as in use", "explains a native thread another client is writing to".
- 2026-11-02. Reject oversized goal objectives before dispatch. Tests: "rejects an oversized /goal objective before any goal request", "sends a /goal objective at the 4000 character limit unchanged", "records a provider".

--- apps/server/src/orchestration-v2/Orchestrator.ts ---
# apps/server/src/orchestration-v2/Orchestrator.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the 
… (15239 more characters in traces.json.gz)
```

## Turn 3

Thinking:

```
**Inspecting service wrapper**
```

**read** (completed)

```json
{
  "path": "apps/server/src/orchestration-v2/ProviderTurnStartService.ts",
  "offset": 200,
  "limit": 95
}
```

Output:

```
Read file apps/server/src/orchestration-v2/ProviderTurnStartService.ts, lines 200-294
200:             ),
201:             Effect.catchCause(() => Effect.succeed(input.inheritedBackgroundTurnItems)),
202:           ),
203:         shouldStartProviderTurn: () => isCurrentAttemptInStatus("running"),
204:         shouldFinalizeRun: () => isCurrentAttemptIn(["starting", "running"]),
205:         hasUnpairedRunInterruptRequest: () =>
206:           projectionStore
207:             .hasUnpairedRunInterruptRequest(
208:               input.threadId,
209:               idAllocator.derive.runSignalTurnItem({
210:                 runId: input.runId,
211:                 signal: "interrupt-request",
212:               }),
213:               idAllocator.derive.runSignalTurnItem({
214:                 runId: input.runId,
215:                 signal: "interrupt-result",
216:               }),
217:             )
218:             .pipe(Effect.catchCause(() => Effect.succeed(false))),
219:         hasWorkspaceMoved: () =>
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
287:       const projection = 
… (435 more characters in traces.json.gz)
```

**read** (completed)

```json
{
  "path": "apps/server/src/orchestration-v2/ProviderTurnStartService.ts",
  "offset": 1380,
  "limit": 440
}
```

Output:

```
Read file apps/server/src/orchestration-v2/ProviderTurnStartService.ts, lines 1380-1819
1380:           updatedAt: createdAt,
1381:           type: "handoff",
1382:           contextHandoffId: handoff.id,
1383:           fromProviderThreadIds: handoff.fromProviderThreadIds,
1384:           toProviderThreadId: handoff.toProviderThreadId,
1385:           fromProviderInstanceIds: [providerThread.providerInstanceId],
1386:           toProviderInstanceId: run.providerInstanceId,
1387:           fromModelSelections: previousRun === undefined ? [] : [previousRun.modelSelection],
1388:           toModel: run.modelSelection.model,
1389:           strategy: handoff.strategy,
1390:           summary: handoff.summaryText,
1391:         };
1392:         yield* eventSink.write({
1393:           events: [
1394:             {
1395:               id: yield* idAllocator.allocate.event({ threadId: projection.thread.id }),
1396:               type: "context-handoff.updated",
1397:               threadId: projection.thread.id,
1398:               runId: run.id,
1399:               providerInstanceId: run.providerInstanceId,
1400:               occurredAt: createdAt,
1401:               payload: handoff,
1402:             },
1403:             {
1404:               id: yield* idAllocator.allocate.event({ threadId: projection.thread.id }),
1405:               type: "context-transfer.updated",
1406:               threadId: projection.thread.id,
1407:               runId: run.id,
1408:               providerInstanceId: run.providerInstanceId,
1409:               occurredAt: createdAt,
1410:               payload: {
1411:                 id: transferId,
1412:                 type: "provider_handoff",
1413:                 sourceThreadId: projection.thread.id,
1414:                 targetThreadId: projection.thread.id,
1415:                 sourcePoint: { threadId: projection.thread.id },
1416:                 basePoint: null,
1417:                 sourceProviderInstanceId: providerThread.providerInstanceId,
1418:                 targetProviderInstanceId: run.providerInstanceId,
1419:                 targetRunId: run.id,
1420:                 status: "resolved_portable",
1421:                 resolution: { strategy: "portable_context", contextHandoffId: handoff.id },
1422:                 createdBy: "system",
1423:                 error: null,
1424:                 createdAt,
1425:                 updatedAt: createdAt,
1426:                 consumedAt: null,
1427:               },
1428:             },
1429:           ],
1430:         });
1431:         recoveryTurnItem = handoffTurnItem;
1432:         return replacement;
1433:       });
1434:       if (loadedProviderThread === undefined) return;
1435:       if (!(yield* isCurrentAttemptInStatus("starting"))) {
1436:         return;
1437:       }
1438:       const now = yield* DateTime.now;
1439:       const handoffContext = resumedHandoffContext ?? handoffContextForThread(loadedProviderThread);
1440:       const {
1441:         sameNativeThread,
1442:         handoffUsage,
1443:         deliveredItemIds,
1444:         acceptedAttempts,
1445:         nativeInputRunIds,
1446:         legacyInputRunIds,
1447:         budget,
1448:       } = handoffContext;
1449:       const resumeSource = projection.runs.find(
1450:         (source) => source.id === run.manualContinuationOfRunId,
1451:       );
1452:       const unsentResumeMessage =
1453:         resumeSource !== undefined &&
1454:         resumeSource.manualContinuationOfRunId === undefined &&
1455:         !acceptedAttempts.some((attempt) => attempt.runId === resumeSource.id)
1456:           ? projection.messages.find((source) => source.id === resumeSource.userMessageId)
1457:           : undefined;
1458:       if (
1459:         run.manualContinuationOfRunId !== undefined &&
1460:         unsentResumeMessage === undefined &&
1461:         session.resumeTurn === undefined
1462:       ) {
1463:         yield* settleStartFailure({
1464:           signal: "r
… (16644 more characters in traces.json.gz)
```

**read** (completed)

```json
{
  "path": "apps/server/src/orchestration-v2/Orchestrator.ts",
  "offset": 6830,
  "limit": 270
}
```

Output:

```
Read file apps/server/src/orchestration-v2/Orchestrator.ts, lines 6830-7099
6830:           !(yield* stopReachedRun(command, command.threadId, target.id))
6831:         ) {
6832:           queuedRunStop = { runId: target.id, reason: "Stopped to apply /goal" };
6833:         }
6834:         dispatchMode = { type: "queue_after_active" };
6835:       }
6836:     }
6837:     if (
6838:       command.notification !== undefined &&
6839:       (command.createdBy !== "agent" ||
6840:         (command.creationSource !== "server" && command.creationSource !== "provider") ||
6841:         (dispatchMode.type !== "queue_after_active" &&
6842:           !(
6843:             command.restartContinuationOfRunId !== undefined &&
6844:             dispatchMode.type === "start_immediately"
6845:           )))
6846:     ) {
6847:       return yield* new OrchestratorDispatchError({
6848:         commandId: command.commandId,
6849:         commandType: command.type,
6850:         cause: "Notifications must be server- or provider-created queued messages.",
6851:       });
6852:     }
6853:     let delegatedCompletion: OrchestrationV2ConversationMessage["delegatedCompletion"] | undefined;
6854:     if (command.delegatedCompletion !== undefined) {
6855:       const requestedCompletion = command.delegatedCompletion;
6856:       if (
6857:         command.createdBy !== "agent" ||
6858:         command.creationSource !== "server" ||
6859:         dispatchMode.type !== "queue_after_active"
6860:       ) {
6861:         return yield* new OrchestratorDispatchError({
6862:           commandId: command.commandId,
6863:           commandType: command.type,
6864:           cause: "Delegated completion delivery must be a server-created queued message.",
6865:         });
6866:       }
6867:       const parentRun = projection.runs.find(
6868:         (candidate) => candidate.id === requestedCompletion.parentRunId,
6869:       );
6870:       const delivery = parentRun?.delegatedCompletion?.delivery;
6871:       if (
6872:         parentRun?.delegatedCompletion?.disposition !== "open" ||
6873:         delivery === null ||
6874:         delivery === undefined ||
6875:         delivery.generation !== requestedCompletion.generation ||
6876:         delivery.messageId !== command.messageId ||
6877:         (projection.messages.some((candidate) => candidate.id === command.messageId) &&
6878:           !isUndeliveredMailboxSteer(projection, command.messageId))
6879:       ) {
6880:         return yield* new OrchestratorDispatchError({
6881:           commandId: command.commandId,
6882:           commandType: command.type,
6883:           cause: "Delegated completion delivery is no longer dispatchable.",
6884:         });
6885:       }
6886:       delegatedCompletion = {
6887:         parentRunId: requestedCompletion.parentRunId,
6888:         generation: delivery.generation,
6889:         taskIds: delivery.taskIds,
6890:       };
6891:     }
6892:     // A provider that can stop a turn but not restart it with new input runs a
6893:     // restart as the next turn: first in the queue, with the running turn stopped.
6894:     if (dispatchMode.type === "restart_active" && !isNativeMaintenanceCommand(command)) {
6895:       const targetRunId = dispatchMode.targetRunId;
6896:       const target = projection.runs.find((run) => run.id === targetRunId);
6897:       const providerSessionId = projection.providerThreads.find(
6898:         (candidate) => candidate.id === target?.providerThreadId,
6899:       )?.providerSessionId;
6900:       const turns = projection.providerSessions.find((session) => session.id === providerSessionId)
6901:         ?.capabilities.turns;
6902:       const targetMessage = projection.messages.find(
6903:         (message) => message.id === target?.userMessageId,
6904:       );
6905:       if (
6906:         target?.status === "running" &&
6907:         turns !== undefined &&
6908:         turns.supportsInterrupt &&
6909:         turns.supportsQueuedMess
… (9469 more characters in traces.json.gz)
```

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

## Turn 4

Thinking:

```
**Checking acceptedAttempts scope**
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

## Turn 5

**read** (completed)

```json
{
  "path": "apps/server/src/orchestration-v2/ProviderTurnStartService.ts",
  "offset": 700,
  "limit": 250
}
```

Output:

```
Read file apps/server/src/orchestration-v2/ProviderTurnStartService.ts, lines 700-949
700:           ),
701:         });
702:         if (!repaired.committed) return;
703:       }
704:       const sessionResult = yield* Effect.result(
705:         providerSessions.open({
706:           threadId: projection.thread.id,
707:           providerSessionId,
708:           modelSelection: run.modelSelection,
709:           runtimePolicy: resolvedRuntimePolicy,
710:           ...(existingSessionProjection === undefined
711:             ? {}
712:             : { resumeFromSession: existingSessionProjection }),
713:           ...(providerThread.nativeThreadRef?.nativeId == null
714:             ? {}
715:             : { initialNativeThreadId: providerThread.nativeThreadRef.nativeId }),
716:           ...(providerThread.nativeMetadata?.itemIdentityVersion === undefined
717:             ? {}
718:             : {
719:                 initialProviderItemIdentityVersion:
720:                   providerThread.nativeMetadata.itemIdentityVersion,
721:               }),
722:         }),
723:       );
724:       if (sessionResult._tag === "Failure") {
725:         const failure = sessionResult.failure;
726:         const requiresSignIn =
727:           "cause" in failure &&
728:           isProviderAdapterOpenSessionError(failure.cause) &&
729:           failure.cause.requiresSignIn === true;
730:         if (input.willRetry === true && !requiresSignIn) return yield* failure;
731:         yield* settleStartFailure({
732:           signal: "provider-session-open-failure",
733:           title: "Provider session failed to open",
734:           error: sessionResult.failure,
735:         });
736:         return;
737:       }
738:       const session = sessionResult.success;
739:       if (!(yield* isCurrentAttemptInStatus("starting"))) return;
740:       const loadFromProvider = Effect.fn("ProviderTurnStartService.loadFromProvider")(function* (
741:         load: Effect.Effect<OrchestrationV2ProviderThread, ProviderAdapter.ProviderAdapterV2Error>,
742:       ) {
743:         const loaded = yield* Effect.result(load);
744:         if (loaded._tag === "Success") return loaded.success;
745:         if (input.willRetry === true) return yield* loaded.failure;
746:         yield* settleStartFailure({
747:           signal: "provider-thread-load-failure",
748:           title: "Provider turn failed to start",
749:           error: loaded.failure,
750:         });
751:         return undefined;
752:       });
753:       let effectiveHandoffs = handoffs;
754:       let resumeFellBack = false;
755:       let userText = projectComposerContextForProvider({
756:         text: message.text,
757:         records: message.context?.records ?? [],
758:       });
759:       // Native goal commands go verbatim; handoff history waits a turn.
760:       const goalDriver =
761:         session.driver === "codex" ||
762:         session.driver === "claudeAgent" ||
763:         session.providerSession.capabilities.turns.supportsNativeGoals === true;
764:       const goalCommand = goalDriver && parseGoalCommand(message) !== null;
765:       // The provider turn marks cancellation work delivered; restart continuations use their own text or resume natively.
766:       const noteContinuation = isRestartNoteContinuation(
767:         run,
768:         projection.runs,
769:         projection.providerTurns,
770:         projection.attempts,
771:       );
772:       const restartCancelledWork = pendingRestartCancelledBackgroundWork({
773:         runs: projection.runs,
774:         providerTurns: projection.providerTurns,
775:         compactionMessageIds: new Set(
776:           projection.messages
777:             .filter(
778:               (candidate) =>
779:                 isCompactionCommandMessage(candidate) ||
780:                 (goalDriver && parseGoalCommand(candidate) !== null),
781:             )
782:             .map((candidate) => candidate.id),
783:         ),
784:
… (8134 more characters in traces.json.gz)
```

## Turn 6

Thinking:

```
**Inspecting Claude worker**
```

**read** (completed)

```json
{
  "path": "apps/server/src/claude-history-worker.ts"
}
```

Output:

```
Read file apps/server/src/claude-history-worker.ts, lines 1-4
1: import { runClaudeHistoryWorker } from "./claudeHistoryWorker.ts";
2: 
3: const [method, sessionId, rawOptions] = process.argv.slice(2);
4: await runClaudeHistoryWorker(method, sessionId, rawOptions);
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

**read** (completed)

```json
{
  "path": "packages/provider-opencode/src/server/v2/adapter.ts",
  "offset": 4430,
  "limit": 130
}
```

Output:

```
Read file packages/provider-opencode/src/server/v2/adapter.ts, lines 4430-4559
4430:         Effect.map((list) => new Set<string>(list.data.map((skill) => skill.id))),
4431:         Effect.orElseSucceed(() => new Set<string>()),
4432:       );
4433: 
4434:     // A directory OpenCode is still scanning lists none or some of its skills.
4435:     // OpenCode 2.2.5 answers its model list only once the scan has ended (observed, not documented).
4436:     const skillsMentioned = Effect.fnUntraced(function* (
4437:       location: { readonly directory: string },
4438:       mentions: ReadonlyArray<string>,
4439:     ) {
4440:       const known = yield* listSkills(location);
4441:       if (mentions.some((name) => !known.has(name))) {
4442:         yield* readModels(location.directory);
4443:         for (const name of yield* listSkills(location)) known.add(name);
4444:       }
4445:       return mentions.filter((name) => known.has(name));
4446:     });
4447: 
4448:     const submit = Effect.fnUntraced(function* (
4449:       sessionId: string,
4450:       turnInput: ProviderAdapter.ProviderAdapterV2TurnInput,
4451:       state: ThreadState,
4452:       turn: ActiveTurn,
4453:     ) {
4454:       const sessionID = Session.ID.make(sessionId);
4455:       const sending = () => {
4456:         if (state.active !== turn || turn.interrupted) return false;
4457:         turn.unsent = false;
4458:         return true;
4459:       };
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
4509:        
… (2649 more characters in traces.json.gz)
```

**read** (completed)

```json
{
  "path": "apps/server/src/orchestration-v2/Adapters/ClaudeAdapterV2.ts",
  "offset": 12070,
  "limit": 230
}
```

Output:

```
Read file apps/server/src/orchestration-v2/Adapters/ClaudeAdapterV2.ts, lines 12070-12299
12070:           live: ClaudeLiveQueryContext,
12071:           selection: CompiledClaudeModelSelection,
12072:         ) {
12073:           // Preserve launcher-selected models unless the model changed or a failed update left it unknown.
12074:           yield* (
12075:             live.selection.queryIdentity === "" ||
12076:             live.selection.apiModelId !== selection.apiModelId
12077:               ? live.query.setModel(selection.apiModelId)
12078:               : Effect.void
12079:           ).pipe(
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
12144:             // Auto/default may reflect a policy restriction that forbids restoring bypa
… (8382 more characters in traces.json.gz)
```

**read** (completed)

```json
{
  "path": "apps/server/src/orchestration-v2/RunExecutionService.ts",
  "offset": 1840,
  "limit": 130
}
```

Output:

```
Read file apps/server/src/orchestration-v2/RunExecutionService.ts, lines 1840-1969
1840:         // A provider turn is a sign that the session is still alive. Keep
1841:         // its already-issued MCP credential valid even when the agent goes
1842:         // a long time between browser-tool calls.
1843:         const touchMcpCredential = McpSessionRegistry.touchActiveMcpThread(input.run.threadId).pipe(
1844:           Effect.ignoreCause({
1845:             log: true,
1846:             message: "Failed to refresh MCP credential liveness.",
1847:           }),
1848:         );
1849:         yield* touchMcpCredential;
1850:         const appContext = (yield* mcpAppModelContext
1851:           .forThread(input.run.threadId)
1852:           .pipe(
1853:             Effect.catch((cause) =>
1854:               Effect.logWarning("Failed to read MCP app model context.", { cause }).pipe(
1855:                 Effect.as([]),
1856:               ),
1857:             ),
1858:           )).map((entry) => ({
1859:           // The item id alone is unique and needs no escaping; server and
1860:           // tool names are free text that would break the tag Codex wraps
1861:           // the context in.
1862:           key: `mcp_app_${entry.itemId.replace(/[^\w.-]/g, "_")}`,
1863:           text: entry.text,
1864:         }));
1865:         const turnInput = {
1866:           appThread: input.appThread,
1867:           threadId: input.run.threadId,
1868:           runId: input.run.id,
1869:           runOrdinal: input.run.ordinal,
1870:           providerTurnOrdinal: input.providerTurnOrdinal,
1871:           ...(input.nativeThreadHasTurns === undefined
1872:             ? {}
1873:             : { nativeThreadHasTurns: input.nativeThreadHasTurns }),
1874:           ...(input.run.restartContinuationOfRunId === undefined
1875:             ? {}
1876:             : {
1877:                 restartContinuationOfRunId: input.run.restartContinuationOfRunId,
1878:               }),
1879:           attemptId: input.attemptId,
1880:           rootNodeId: input.rootNode.id,
1881:           providerThread: input.providerThread,
1882:           message: input.message,
1883:           modelSelection: input.modelSelection,
1884:           runtimePolicy: input.runtimePolicy,
1885:           ...(appContext.length === 0 ? {} : { appContext }),
1886:         };
1887:         // Check after the context read: ingestion can settle the run while
1888:         // it awaits. A failed ownership read fails the start below.
1889:         const shouldStart =
1890:           input.shouldStartProviderTurn === undefined
1891:             ? Exit.succeed(true)
1892:             : yield* Effect.exit(input.shouldStartProviderTurn());
1893:         if (Exit.isSuccess(shouldStart) && !shouldStart.value) {
1894:           yield* Fiber.interrupt(providerEventFiber);
1895:           return;
1896:         }
1897: 
1898:         const compact =
1899:           input.message.attachments.length === 0 &&
1900:           input.message.text.trim().toLowerCase() === "/compact";
1901:         const { message: _message, ...resumeInput } = turnInput;
1902:         const startTurn =
1903:           input.resume === true
1904:             ? (input.session.resumeTurn?.({ ...resumeInput, messageId: input.message.messageId }) ??
1905:               Effect.fail(
1906:                 new ProviderAdapter.ProviderAdapterTurnStartError({
1907:                   driver: input.session.driver,
1908:                   threadId: input.run.threadId,
1909:                   providerThreadId: input.providerThread.id,
1910:                   runId: input.run.id,
1911:                   cause: new ProviderAdapter.ProviderResumeUnsupportedError({
1912:                     driver: input.session.driver,
1913:                     providerThreadId: input.providerThread.id,
1914:                   }),
1915:                 }),
1916:               ))
1917:             : compact
1918:               ? (input.session.co
… (2934 more characters in traces.json.gz)
```

## Turn 7

Thinking:

```
**Checking worker support**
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

## Turn 8

**read** (completed)

```json
{
  "path": "apps/server/src/orchestration-v2/Orchestrator.ts",
  "offset": 6380,
  "limit": 220
}
```

Output:

```
Read file apps/server/src/orchestration-v2/Orchestrator.ts, lines 6380-6599
6380:       nodeId: nextRootNodeId,
6381:       providerTurnId: null,
6382:       providerThreadId: restartProviderThread.id,
6383:       providerInstanceId: input.modelSelection.instanceId,
6384:       // Measured on the pre-restart projection, so the rewritten run is not its own baseline.
6385:       ...(restartHandoff === null ? modelSwitchSince(input.projection, input.modelSelection) : {}),
6386:     });
6387:     const interruptedAttemptId = targetRun.activeAttemptId;
6388:     if (interruptedAttemptId === null) {
6389:       return yield* new OrchestratorDispatchError({
6390:         commandId: input.command.commandId,
6391:         commandType: input.command.type,
6392:         cause: `Active run ${targetRun.id} has no attempt to interrupt.`,
6393:       });
6394:     }
6395:     yield* Ref.update(input.effects, (existing) => [
6396:       ...existing,
6397:       {
6398:         id: `effect:${input.command.commandId}:provider-turn.restart:${providerTurn.id}`,
6399:         commandId: input.command.commandId,
6400:         threadId: input.command.threadId,
6401:         request: {
6402:           type: "provider-turn.restart",
6403:           providerSessionId,
6404:           providerThreadId: providerThread.id,
6405:           providerTurnId: providerTurn.id,
6406:           interruptedAttemptId,
6407:           runId: targetRun.id,
6408:           ...(restartSessionTransition === null
6409:             ? {}
6410:             : { sessionTransition: restartSessionTransition }),
6411:         },
6412:       } satisfies PendingOrchestrationEffectV2,
6413:     ]);
6414:   });
6415: 
6416:   const dispatchMessage = Effect.fn("Orchestrator.dispatchMessage")(function* (
6417:     command: Extract<OrchestrationV2Command, { readonly type: "message.dispatch" }>,
6418:     events: Ref.Ref<Array<OrchestrationV2DomainEvent>>,
6419:     effects: Ref.Ref<Array<PendingOrchestrationEffectV2>>,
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
6461:     
… (6616 more characters in traces.json.gz)
```

## Turn 9

Thinking:

```
**Inspecting duplicate retry handoff**
```

**read** (completed)

```json
{
  "path": "apps/server/src/orchestration-v2/ProviderTurnStartService.ts",
  "offset": 947,
  "limit": 150
}
```

Output:

```
Read file apps/server/src/orchestration-v2/ProviderTurnStartService.ts, lines 947-1096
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
… (4442 more characters in traces.json.gz)
```

## Turn 10

Thinking:

```
**Reporting duplicate**
```

**grep** (completed)

```json
{
  "pattern": "getTurnStartContext",
  "path": "apps/server/src/orchestration-v2"
}
```

Output:

```
Found 18 matches
/work/apps/server/src/orchestration-v2/TurnStartReads.test.ts:
  Line 278:       const context = yield* store.getTurnStartContext(threadId, runId);

  Line 335:         assert.isFalse((yield* store.getTurnStartContext(threadId, runId)).hasConversation);

  Line 352:         (yield* store.getTurnStartContext(threadId, runId)).messages.map((m) => m.id),

  Line 357:       assert.deepEqual((yield* store.getTurnStartContext(other, runId)).messages, []);

  Line 359:       assert.isFalse((yield* store.getTurnStartContext(other, runId)).hasConversation);

  Line 361:         yield* store.getTurnStartContext(ThreadId.make("missing"), runId).pipe(Effect.flip),

  Line 574:       assert.isTrue((yield* store.getTurnStartContext(forkId, forkRunId)).hasConversation);


/work/apps/server/src/orchestration-v2/ProviderTurnStartService.test.ts:
  Line 171:           getTurnStartContext: () => {

  Line 953:   const getTurnStartContext = vi.fn(() =>

  Line 1031:           getTurnStartContext,

  Line 1077:     getTurnStartContext,

  Line 1652:     expect(harness.getTurnStartContext).not.toHaveBeenCalled();


/work/apps/server/src/orchestration-v2/ProjectionStore.test.ts:
  Line 6777:           .getTurnStartContext(readThreadId, readRunId)


/work/apps/server/src/orchestration-v2/ProviderTurnControlService.test.ts:
  Line 231:           getTurnStartContext: () => Effect.die("unused"),


/work/apps/server/src/orchestration-v2/ProjectionStore.ts:
  Line 632:   readonly getTurnStartContext: (

  Line 5028:     const getTurnStartContext: ProjectionStoreV2Shape["getTurnStartContext"] = (threadId, runId) =>

  Line 8978:       getTurnStartContext: readOnReader(getTurnStartContext),


/work/apps/server/src/orchestration-v2/ProviderTurnStartService.ts:
  Line 287:       const projection = yield* projectionStore.getTurnStartContext(input.threadId, runId);

```

## Turn 11

**read** (completed)

```json
{
  "path": "apps/server/src/orchestration-v2/ProjectionStore.ts",
  "offset": 5028,
  "limit": 190
}
```

Output:

```
Read file apps/server/src/orchestration-v2/ProjectionStore.ts, lines 5028-5217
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
… (8485 more characters in traces.json.gz)
```

## Turn 12

Thinking:

```
**Checking history and tests**
```

Thinking:

```
**Inspecting changed files**
```

**grep** (completed)

```json
{
  "pattern": "function withInlineContext|const withInlineContext",
  "path": "apps/server/src"
}
```

Output:

```
Found 1 matches
/work/apps/server/src/orchestration-v2/ContextHandoffDelivery.ts:
  Line 16: export const withInlineContext = (context: string, userText: string): string =>

```

## Turn 13

**read** (completed)

```json
{
  "path": "apps/server/src/orchestration-v2/ContextHandoffDelivery.ts",
  "offset": 1,
  "limit": 90
}
```

Output:

```
Read file apps/server/src/orchestration-v2/ContextHandoffDelivery.ts, lines 1-90
1: import type {
2:   OrchestrationV2ContextHandoff,
3:   OrchestrationV2ProviderThread,
4: } from "@t3tools/contracts";
5: import type * as ProviderAdapter from "@t3tools/provider-core/server/ProviderAdapter";
6: import { ContextHandoffBudgetError } from "@t3tools/provider-core/server/failure";
7: import * as Effect from "effect/Effect";
8: import * as Schema from "effect/Schema";
9: import {
10:   historyCost,
11:   renderHistory,
12:   selectHistory,
13: } from "@t3tools/provider-core/server/handoffBudget";
14: 
15: /** The provider prompt for a turn that carries inline context ahead of the user's text. */
16: export const withInlineContext = (context: string, userText: string): string =>
17:   context === "" ? userText : `${context}\n\nUser message:\n${userText}`;
18: 
19: /** Persist around injection; ambiguous delivery requires a fresh native thread. Call unsent if refused before prompt consumption. */
20: export const deliverContextHandoffs = Effect.fn("orchestrationV2.deliverContextHandoffs")(
21:   function* <InjectError = never, PersistError = never, BudgetError = never>(input: {
22:     readonly handoffs: ReadonlyArray<OrchestrationV2ContextHandoff>;
23:     readonly providerThread: OrchestrationV2ProviderThread;
24:     readonly budget: number | Effect.Effect<number, BudgetError>;
25:     readonly deferInline?: boolean;
26:     readonly alreadyDeliveredItemIds: ReadonlySet<string>;
27:     readonly inject?: (
28:       history: ProviderAdapter.ProviderAdapterV2HistoricalContext,
29:     ) => Effect.Effect<boolean, InjectError>;
30:     readonly persist: (handoff: OrchestrationV2ContextHandoff) => Effect.Effect<void, PersistError>;
31:   }) {
32:     const nativeThreadId = input.providerThread.nativeThreadRef?.nativeId ?? undefined;
33:     const pending = input.handoffs.filter(
34:       (handoff) =>
35:         nativeThreadId === undefined ||
36:         handoff.delivery?.nativeThreadId !== nativeThreadId ||
37:         handoff.delivery.status === "pending",
38:     );
39:     if (pending.length === 0 || (input.deferInline && input.inject === undefined))
40:       return { context: "", delivered: Effect.void, unsent: Effect.void };
41:     const budget = typeof input.budget === "number" ? input.budget : yield* input.budget;
42:     let coverage = pending
43:       .map(
44:         (handoff) =>
45:           `Context handoff (${handoff.strategy === "fork_delta_summary" ? "merge_back / fork_delta_summary" : handoff.strategy}):\n${
46:             handoff.history?.coverage ??
47:             `From thread ${handoff.threadId}, runs ${handoff.coveredRunOrdinals.from}-${handoff.coveredRunOrdinals.to}. Recover history with t3_thread_read, view=activity, afterPosition=-1; paginate with afterPosition=nextPosition, and use itemId/textOffset for long items.`
48:           }`,
49:       )
50:       .join("\n");
51:     if (historyCost([], coverage) > Math.min(4_000, budget / 2)) {
52:       const strategies = Array.from(new Set(pending.map((handoff) => handoff.strategy)));
53:       coverage = `Context handoff (${strategies.join(", ")}). ${pending.length} handoff records; detailed coverage references omitted. Recover an omitted item only when the request needs it, with t3_thread_read({threadId:"${input.providerThread.appThreadId ?? pending[0]!.threadId}",view:"activity",itemId:"<omitted item ID>",maxCharsPerItem:4000}); continue long text with textOffset=nextTextOffset until null. Follow fork/handoff source references in activity. Items included below need no read.`;
54:     }
55:     const seen = new Set(input.alreadyDeliveredItemIds);
56:     const messages = pending
57:       .flatMap((handoff) => handoff.history?.messages ?? [])
58:       .filter((message) => {
59:         if (seen.has(message.itemId)) return false;
60:         seen.add(message.itemId);
61:         return true;
62:       });
63:     const oldContext = pending
64:       .filte
… (1259 more characters in traces.json.gz)
```

## Turn 14

Thinking:

```
**Checking getSessionMessages default limit**
```

**shell** (completed)

```sh
rg -n 'getSessionMessages|interface GetSessionMessages|type GetSessionMessages' node_modules/@anthropic-ai apps/server/node_modules/@anthropic-ai -g '*.d.ts'
```

Output:

```
rg: node_modules/@anthropic-ai: No such file or directory (os error 2)
Exit code: 2
```

## Turn 15

**grep** (completed)

```json
{
  "pattern": "getSessionMessages",
  "path": "apps/server/node_modules/@anthropic-ai/claude-agent-sdk",
  "limit": 15
}
```

Output:

```
Found 4 matches
/work/apps/server/node_modules/@anthropic-ai/claude-agent-sdk/sdk.mjs:
  Line 167: `)+1);try{let r=je(n);if(typeof r==="object"&&r!==null&&"timestamp"in r&&typeof r.timestamp==="string"){let o=Date.parse(r.timestamp);if(!Number.isNaN(o))return o}}catch{}return Date.now()}async function G5(e,t,n){let r=Dn(n),o=await e.load({projectKey:r,sessionId:t});if(!o||o.length===0)return null;return z5(o)}async function b7e(e,t,n){if(!qe(t))return[];let r=Dn(n.dir),o=await e.load({projectKey:r,sessionId:t});if(!o||o.length===0)return[];return XF(o,{limit:n.limit,offset:n.offset,includeSystemMessages:n.includeSystemMessages})}async function C7e(e,t,n){if(!qe(t))return;let r=await G5(e,t,n.dir);if(!r)return;let o=K5(r,E7e(r));return wl(t,o)??void 0}async function A7e(e,t,n){if(!qe(t))throw new ve(`Invalid sessionId: ${t}`,"forkSession: invalid sessionId (must be a UUID)");let r=Dn(n.dir),o=await e.load({projectKey:r,sessionId:t});if(!o||o.length===0)throw Error(`Session ${t} not found`);let{entries:s,forkedSessionId:i}=await YH(o,t,n);return await e.append({projectKey:r,sessionId:i},s),{sessionId:i}}async function R7e(e,t,n){if(!qe(t))return[];if(!e.listSubkeys)throw Error("sessionStore.listSubkeys is not implemented -- cannot list subagents. Provide a store with a listSubkeys() method.");let r=Dn(n),o=await e.listSubkeys({projectKey:r,sessionId:t}),s=new Set;for(let i of o){if(!i.startsWith("subagents/"))continue;let a=i.split("/").at(-1);if(a.startsWith("agent-"))s.add(a.slice(6))}return[...s]}async function O7e(e,t,n,r){if(!qe(t))return[];if(!n)return[];let o=Dn(r.dir),s=`subagents/agent-${n}`;if(e.listSubkeys){let p=await e.listSubkeys({projectKey:o,sessionId:t}),f=`agent-${n}`,m=p.find((g)=>g.startsWith("subagents/")&&g.split("/").at(-1)===f);if(!m)return[];s=m}let i=await e.load({projectKey:o,sessionId:t,subpath:s});if(!i||i.length===0)return[];let a=i.findLast(kf),l=typeof a?.toolUseId==="string"?a.toolUseId:void 0,c=typeof a?.parentAgentId==="string"?a.parentAgentId:void 0,d=i.filter((p)=>!kf(p));if(d.length===0)return[];return HO(Buffer.from(z5(d)),{li...

/work/apps/server/node_modules/@anthropic-ai/claude-agent-sdk/sdk.d.ts:
  Line 886:      * {@link SessionMessage.uuid} via `getSessionMessages()`, or from the

  Line 941: export declare function getSessionMessages(_sessionId: string, _options?: GetSessionMessagesOptions): Promise<SessionMessage[]>;

  Line 6933:  * Returned by `getSessionMessages` for reading historical session data.

```

## Turn 16

**read** (completed)

```json
{
  "path": "apps/server/node_modules/@anthropic-ai/claude-agent-sdk/sdk.d.ts",
  "offset": 6930,
  "limit": 80
}
```

Output:

```
Read file apps/server/node_modules/@anthropic-ai/claude-agent-sdk/sdk.d.ts, lines 6930-7009
6930: 
6931: /**
6932:  * A message from a session transcript.
6933:  * Returned by `getSessionMessages` for reading historical session data.
6934:  */
6935: export declare type SessionMessage = {
6936:     type: 'user' | 'assistant' | 'system';
6937:     uuid: string;
6938:     session_id: string;
6939:     message: unknown;
6940:     parent_tool_use_id: string | null;
6941:     /**
6942:      * agentId of the subagent that spawned this subagent, or null when this
6943:      * message belongs to a depth-1 subagent (spawned by the main loop) or to
6944:      * the main session itself. Sessions whose metadata lacks the field report
6945:      * null.
6946:      */
6947:     parent_agent_id: string | null;
6948: };
6949: 
6950: /**
6951:  * Options shared by session mutation functions (renameSession, tagSession,
6952:  * deleteSession, forkSession).
6953:  */
6954: export declare type SessionMutationOptions = {
6955:     /**
6956:      * Project directory path (same semantics as `listSessions({ dir })`).
6957:      * When omitted, all project directories are searched for the session file.
6958:      */
6959:     dir?: string;
6960:     /**
6961:      * When provided, read/write session data via this store instead of the
6962:      * local filesystem.
6963:      * @alpha
6964:      */
6965:     sessionStore?: SessionStore;
6966: };
6967: 
6968: export declare type SessionStartHookInput = BaseHookInput & {
6969:     hook_event_name: 'SessionStart';
6970:     source: 'startup' | 'resume' | 'clear' | 'compact' | 'fork';
6971:     agent_type?: string;
6972:     model?: string;
6973:     session_title?: string;
6974:     /**
6975:      * resume/fork: seconds since the resumed transcript's last assistant response
6976:      */
6977:     seconds_since_last_response?: number;
6978:     /**
6979:      * resume/fork: the resumed transcript's last response input + cache_read + cache_creation + output tokens (for a server-side tool loop, its last iteration's window, not the summed totals)
6980:      */
6981:     context_tokens?: number;
6982:     /**
6983:      * resume/fork: seconds_since_last_response exceeds the prompt-cache TTL, so the first request re-caches context_tokens
6984:      */
6985:     prompt_cache_likely_expired?: boolean;
6986:     /**
6987:      * resume/fork: estimated cost of re-caching context_tokens on the session model — the managed modelPricing when set, otherwise list price; excludes the response
6988:      */
6989:     estimated_cache_write_usd?: number;
6990: };
6991: 
6992: export declare type SessionStartHookSpecificOutput = {
6993:     hookEventName: 'SessionStart';
6994:     additionalContext?: string;
6995:     initialUserMessage?: string;
6996:     sessionTitle?: string;
6997:     watchPaths?: string[];
6998:     /**
6999:      * Re-scan skill and command directories after SessionStart hooks complete, so skills installed by the hook are available in the same session
7000:      */
7001:     reloadSkills?: boolean;
7002: };
7003: 
7004: /**
7005:  * Adapter for mirroring session transcripts to external storage.
7006:  * The subprocess still writes to local disk (set CLAUDE_CONFIG_DIR=/tmp
7007:  * for ephemeral local copy); the adapter receives a secondary copy.
7008:  *
7009:  * The SDK never deletes from your store unless you call deleteSession()
[Output truncated. Continue reading with offset: 7010]
```

## Turn 17

Thinking:

```
**Inspecting resume queue race**
```

**grep** (completed)

```json
{
  "pattern": "resumeThreadQueue|thread.queue.resume|queue.resume",
  "path": "apps/server/src/orchestration-v2/Orchestrator.ts",
  "limit": 30
}
```

Output:

```
Found 4 matches
/work/apps/server/src/orchestration-v2/Orchestrator.ts:
  Line 652:     case "queue.resume":

  Line 14685:       case "queue.resume": {

  Line 14872:     if (command.type === "queue.resume" || command.type === "queued-run.start") {

  Line 15104:       command.type === "queue.resume" ||

```

## Turn 18

**read** (completed)

```json
{
  "path": "apps/server/src/orchestration-v2/Orchestrator.ts",
  "offset": 14675,
  "limit": 100
}
```

Output:

```
Read file apps/server/src/orchestration-v2/Orchestrator.ts, lines 14675-14774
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
… (559 more characters in traces.json.gz)
```

## Turn 19

Thinking:

```
**Checking queued failure release**
```

**grep** (completed)

```json
{
  "pattern": "queueHeld|hold.*queue",
  "path": "apps/server/src/orchestration-v2/RunExecutionService.ts",
  "limit": 30
}
```

Output:

```
No matches found
```

## Turn 20

Thinking:

```
**Checking thread fallback**
```

**read** (completed)

```json
{
  "path": "apps/server/src/orchestration-v2/ProviderTurnStartService.ts",
  "offset": 1170,
  "limit": 190
}
```

Output:

```
Read file apps/server/src/orchestration-v2/ProviderTurnStartService.ts, lines 1170-1359
1170:                   targetProviderInstanceId: run.providerInstanceId,
1171:                   status: "resolved_portable",
1172:                   resolution: { strategy: "portable_context", contextHandoffId: handoff.id },
1173:                   error: null,
1174:                   updatedAt: createdAt,
1175:                 },
1176:               },
1177:               ...(nativeForkFailure === undefined
1178:                 ? []
1179:                 : [
1180:                     {
1181:                       id: yield* idAllocator.allocate.event({ threadId: projection.thread.id }),
1182:                       type: "turn-item.updated" as const,
1183:                       threadId: projection.thread.id,
1184:                       runId: run.id,
1185:                       providerInstanceId: run.providerInstanceId,
1186:                       occurredAt: createdAt,
1187:                       payload: {
1188:                         id: idAllocator.derive.runSignalTurnItem({
1189:                           runId,
1190:                           signal: "native-fork-fallback",
1191:                         }),
1192:                         threadId: projection.thread.id,
1193:                         runId,
1194:                         nodeId: rootNode.id,
1195:                         providerThreadId: providerThread.id,
1196:                         providerTurnId: null,
1197:                         nativeItemRef: null,
1198:                         parentItemId: null,
1199:                         ordinal:
1200:                           Math.max(
1201:                             0,
1202:                             ...projection.turnItems
1203:                               .filter((item) => item.runId === runId)
1204:                               .map((item) => item.ordinal),
1205:                           ) + 1,
1206:                         status: "completed" as const,
1207:                         title: "Native fork failed",
1208:                         startedAt: createdAt,
1209:                         completedAt: createdAt,
1210:                         updatedAt: createdAt,
1211:                         type: "system_notice" as const,
1212:                         message: `Could not fork the source conversation natively (${nativeForkFailure}). Started a fresh session with its history.`,
1213:                       },
1214:                     },
1215:                   ]),
1216:             ],
1217:           });
1218:           return loaded;
1219:         }
1220:         if (providerThread.nativeThreadRef === null) {
1221:           // Pass the stored provider row for adoption; adapter-minted duplicates make activeProviderThreadId flap.
1222:           return yield* loadFromProvider(
1223:             session.ensureThread({
1224:               threadId: projection.thread.id,
1225:               title: projection.thread.title,
1226:               modelSelection: run.modelSelection,
1227:               runtimePolicy: resolvedRuntimePolicy,
1228:               providerSessionId,
1229:               existingProviderThread: providerThread,
1230:             }),
1231:           );
1232:         }
1233:         const uncertainDelivery = projection.contextHandoffs.some(
1234:           (handoff) =>
1235:             handoff.toProviderThreadId === providerThread.id &&
1236:             handoff.delivery?.nativeThreadId === providerThread.nativeThreadRef?.nativeId &&
1237:             handoff.delivery?.status === "pending",
1238:         );
1239:         const resumed = yield* Effect.result(
1240:           uncertainDelivery
1241:             ? Effect.fail(
1242:                 new ProviderAdapter.ProviderAdapterTurnStartError({
1243:                   driver: session.driver,
1244:                   threadId: projection.thread.id,
1245:                   providerThreadId: providerThread.id,
1246:                   run
… (5746 more characters in traces.json.gz)
```

## Turn 21

Thinking:

```
**Checking session history**
```

Thinking:

```
**Checking file changes**
```

```json
{"candidates":[{"file":"apps/server/src/orchestration-v2/ProviderTurnStartService.ts","line":1456,"title":"Load the stopped run's message before deciding whether it was sent","body":"If a normal request is interrupted before provider acceptance, getTurnStartContext loads the new resume run's message but not the stopped run's message; its SQL only additionally includes earlier /compact and /goal messages. Consequently this lookup returns undefined, so Resume invokes an empty native continuation or reports that the provider cannot resume instead of resending the original request and attachments. The new test fixture supplies both messages, unlike the real projection read, so it misses this failure.","sure":5},{"file":"apps/server/src/orchestration-v2/ProviderTurnStartService.ts","line":1681,"title":"Do not replace continuation with a context-only prompt","body":"When a manual resume has an inline handoff or restart note, this branch removes the resume intent and sends an ordinary prompt containing the context followed by an empty 'User message:'. This occurs, for example, after switching providers or recovering a missing native session. The new provider receives history but no instruction to continue, and no native continuation is attempted; it can answer the context rather than resume the stopped work.","sure":5},{"file":"apps/server/src/orchestration-v2/ProviderTurnStartService.ts","line":1454,"title":"Preserve an unsent request across repeated interrupted resumes","body":"If a manual continuation is itself stopped before its original request reaches the provider, the next Resume names that continuation as its source. This condition categorically excludes any source with manualContinuationOfRunId, so the original unsent request is no longer recovered and an empty native continuation is attempted instead. The source chain must be considered when no continuation in it was accepted.","sure":4},{"file":"apps/web/src/components/chat/useComposerResume.ts","line":141,"title":"Do not release held messages merely because resume was accepted","body":"The start-turn command acknowledges the orchestrator dispatch before the provider-turn start effect runs. For an unsupported provider, that effect now settles the continuation as failed, but this code can already release the held queue because the dispatch result was successful. The same sequence exists in mobile resume-thread.ts. Queued messages can therefore run despite the continuation failing, contrary to the intended ordering and the existing client tests' simulated synchronous failure.","sure":4},{"file":"apps/server/src/orchestration-v2/Orchestrator.ts","line":6973,"title":"Do not record a successful resume before the provider starts","body":"The message is persisted as a system notification with outcome 'updated' and summary 'Resumed thread' when the continuation is dispatched, before the provider start effect runs. An unsupported provider or a later startup failure therefore leaves a successful-sounding resume notification in the conversation even though the thread did not resume.","sure":5}]}
```
