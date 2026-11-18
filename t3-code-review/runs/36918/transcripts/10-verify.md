# Session 10: verify

Model: anthropic/claude-opus-5-5 (high). Time: 2.8 min. Tokens: 56 input, 1003288 cached, 9571 output.

## Prompt

````markdown
You verify candidate bugs that other reviewers found in pull request #36918 in pingdotgg/t3code ("fix(cursor): resume stopped turns with Cursor's native resume action"). You get a few candidates, so check each one properly in the code before you decide.

# Repository

The working directory is pingdotgg/t3code at commit 0ece6fc5d242adf8d676381f8b36da4b1ca75432, the head of this pull request. The branch `main` is at 9db3cb10916c81830efa0d0d7be6601d2fe51158. The changes under review are `git diff main...HEAD`, shown under "Diff" below. You can read any file and run read-only commands such as `rg`, `git` and `sed`. Do not write files and do not run tests: decide each candidate from the code. Other verifiers work in the same checkout at the same time.

# Diff

The diff has 18407621 characters, too many to show. Its files:

```
 .../orchestration-v2/Adapters/AcpAdapterV2.test.ts | 118 +++++++++++++++++++++
 packages/provider-acp/src/server/adapter.ts        |  41 ++++++-
 .../src/server/CursorAgentSdk.test.ts              |  21 +++-
 .../provider-cursor/src/server/CursorAgentSdk.ts   | 116 ++++++++++++++------
 .../provider-cursor/src/server/adapter.test.ts     |  70 +++++++++++-
 packages/provider-cursor/src/server/adapter.ts     |  71 ++++++++++---
 packages/provider-grok/src/server/adapter.ts       |   6 +-
 packages/provider-pi/src/server/adapter.test.ts    |  38 ++++++-
 packages/provider-pi/src/server/adapter.ts         |  12 ++-
 .../src/server/mcpExtensionSource.test.ts          |  69 +++++++++++-
 .../provider-pi/src/server/mcpExtensionSource.ts   |  29 +++++
 patches/@cursor__sdk@1.2.0.patch                   |  77 ++++++++++++--
 pnpm-lock.yaml                                     |   8 +-
 13 files changed, 605 insertions(+), 71 deletions(-)
```

Read it with `git diff main...HEAD -- <file>`.

# Candidates

[20] packages/provider-pi/src/server/mcpExtensionSource.ts:319 Resuming a stopped Pi /compact (or other prompt-less turn) continues an older aborted turn
The command accepts the latest assistant entry in the branch if it is aborted/error, without checking that it belongs to the run being resumed. Example: the user stops turn A (aborted reply recorded), does not resume, then runs /compact and stops it. Stop terminates Pi, so no compaction entry or assistant message is added. Resume of the stopped compact run (allowed: it is the latest interrupted run) finds A's aborted reply and starts a context-only run that continues A's old request, not the compaction the user stopped. This differs from the listed boundary case because the stopped turn has no user message at all.

[21] packages/provider-pi/src/server/mcpExtensionSource.ts:328 Refused Pi resume completes the turn as successful instead of reporting resume unsupported
The t3-resume command refuses by throwing ("Pi has no stopped turn to resume." / "Pi is still working."). In Pi 1.3.0, AgentSession._tryExecuteExtensionCommand catches any handler error, emits extension_error (extensionPath "command:t3-resume") and returns true, so the prompt RPC acks with disposition "handled". In the T3 Pi adapter the resume turn has promptMayBeCommandOnly=true and no agent activity, so the settle probe finalizes it as "completed". emitExtensionError only adds a failed error item; it does not set turn.failure. The adapter never raises ProviderResumeUnsupportedError (resumeTurn always sends the command), so the user's Resume becomes a completed run with only an error item. Because the stopped run is no longer the latest executed run, the orchestrator also refuses any later Resume of it. The same happens if sendMessage/_startRun fails, since the extension runtime reports that as an extension_error too.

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

1. The evaluation is frozen at 2026-11-14T14:25:03-06:00. Do not read the review comments, discussion or later commits of pull request #36918. Do not use content created after 2026-11-14T14:25:03-06:00.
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
Let me take a look at the code first.


```

**shell** (completed)

```sh
git diff main...HEAD -- packages/provider-pi/src/server/mcpExtensionSource.ts packages/provider-pi/src/server/adapter.ts
```

Output:

```
diff --git a/packages/provider-pi/src/server/adapter.ts b/packages/provider-pi/src/server/adapter.ts
index b41e31c77..2a8aa33cb 100644
--- a/packages/provider-pi/src/server/adapter.ts
+++ b/packages/provider-pi/src/server/adapter.ts
@@ -74,7 +74,11 @@ import {
   materializePiT3McpExtension,
   resolvePiLaunchArgs,
 } from "./mcpInjection.ts";
-import { PI_FILE_CHANGE_TOOLS, PI_T3_SERVICE_TIER_COMMAND } from "./mcpExtensionSource.ts";
+import {
+  PI_FILE_CHANGE_TOOLS,
+  PI_T3_RESUME_COMMAND,
+  PI_T3_SERVICE_TIER_COMMAND,
+} from "./mcpExtensionSource.ts";
 import { PI_STANDARD_SERVICE_TIER } from "./modelCapabilities.ts";
 
 export const PI_PROVIDER = ProviderDriverKind.make("pi");
@@ -3059,6 +3063,7 @@ export const makePiAdapterV2 = Effect.fn("makePiAdapterV2")(function* (
                 }),
             ),
           ),
+        resumeTurn: (input) => runtime.startTurn(ProviderAdapter.resumeTurnInput(input)),
         compactThread: (turnInput) =>
           runtime.startTurn({
             ...turnInput,
@@ -3112,8 +3117,9 @@ export const makePiAdapterV2 = Effect.fn("makePiAdapterV2")(function* (
             const compactCommand = continuation
               ? null
               : parsePiCompactCommand(turnInput.message.text);
-            const payload =
-              !continuation && compactCommand === null
+            const payload = turnInput.resume
+              ? { message: `/${PI_T3_RESUME_COMMAND}`, images: [] }
+              : !continuation && compactCommand === null
                 ? yield* resolvePromptPayload(turnInput.message.text, turnInput.message.attachments)
                 : null;
             const startedAt = yield* DateTime.now;
diff --git a/packages/provider-pi/src/server/mcpExtensionSource.ts b/packages/provider-pi/src/server/mcpExtensionSource.ts
index 48aeff243..f870f4fac 100644
--- a/packages/provider-pi/src/server/mcpExtensionSource.ts
+++ b/packages/provider-pi/src/server/mcpExtensionSource.ts
@@ -8,6 +8,7 @@ export const T3_MCP_BEARER_ENV = "T3_MCP_BEARER_TOKEN";
 export const T3_PI_RUNTIME_MODE_ENV = "T3_PI_RUNTIME_MODE";
 export const T3_PI_MCP_EXTENSION_PATH_ENV = "T3_PI_MCP_EXTENSION_PATH";
 export const PI_T3_SERVICE_TIER_COMMAND = "t3-service-tier";
+export const PI_T3_RESUME_COMMAND = "t3-resume";
 
 // These tools trigger file-change approvals, bypassed by Auto-accept edits.
 export const PI_FILE_CHANGE_TOOLS = ["edit", "write"] as const;
@@ -25,6 +26,7 @@ const RUNTIME_MODE_ENV = ${JSON.stringify(T3_PI_RUNTIME_MODE_ENV)};
 const EXTENSION_PATH_ENV = ${JSON.stringify(T3_PI_MCP_EXTENSION_PATH_ENV)};
 const ORCHESTRATION_INSTRUCTIONS = ${JSON.stringify(T3_CODE_ORCHESTRATION_INSTRUCTIONS.trim())};
 const SERVICE_TIER_COMMAND = ${JSON.stringify(PI_T3_SERVICE_TIER_COMMAND)};
+const RESUME_COMMAND = ${JSON.stringify(PI_T3_RESUME_COMMAND)};
 const PROTOCOL = "2025-06-18";
 const READ_ONLY_TOOLS = new Set(["read", "grep", "find", "ls"]);
 const FILE_CHANGE_TOOLS = new Set(${JSON.stringify(PI_FILE_CHANGE_TOOLS)});
@@ -307,6 +309,33 @@ export default async function t3McpExtension(pi: ExtensionAPI) {
     },
   });
 
+  // Pi's own retry continues from the transcript without a new message, but RPC cannot reach it.
+  // This starts the same context-only run: Pi already drops the stopped reply from the request,
+  // and the empty marker that starts the run is removed before the model sees it.
+  pi.registerCommand(RESUME_COMMAND, {
+    description: "Continue the stopped turn from the current transcript",
+    handler: async (_args, ctx) => {
+      if (!ctx.isIdle()) throw new Error("Pi is still working.");
+      const last = [...ctx.sessionManager.getBranch()]
+        .reverse()
+        .find((entry) => entry.type === "message" && entry.message.role === "assistant");
+      const stopReason =
+        last?.type === "message" && last.message.role === "assistant"
+          ? last.message.stopReason
+          : undefined;
+      // Pi before 1.x records a stop during a tool as an e
… (628 more characters in traces.json.gz)
```

## Turn 2

Thinking:

```
Candidate 20 refers to a "listed boundary case," but there's no PR description available to check against. I'll look at the tests in mcpExtensionSource.test.ts to see what's covered.


```

**shell** (completed)

```sh
git diff main...HEAD -- packages/provider-pi/src/server/mcpExtensionSource.test.ts packages/provider-pi/src/server/adapter.test.ts; git log --format=%B -n 3 HEAD
```

Output:

```
diff --git a/packages/provider-pi/src/server/adapter.test.ts b/packages/provider-pi/src/server/adapter.test.ts
index ed9ce8c48..709dc4d8e 100644
--- a/packages/provider-pi/src/server/adapter.test.ts
+++ b/packages/provider-pi/src/server/adapter.test.ts
@@ -54,7 +54,7 @@ import {
 } from "./adapter.ts";
 import { makePiRpcConnection, type PiRpcRecord } from "./rpc.ts";
 import { loadMcpBridge } from "./mcpBridge.testkit.ts";
-import { PI_T3_SERVICE_TIER_COMMAND } from "./mcpExtensionSource.ts";
+import { PI_T3_RESUME_COMMAND, PI_T3_SERVICE_TIER_COMMAND } from "./mcpExtensionSource.ts";
 import { turnItemOutputText } from "../../../client-runtime/src/work-log/itemDetail.ts";
 
 const layerTest = Layer.mergeAll(
@@ -2495,6 +2495,42 @@ describe("PiAdapterV2", () => {
     }).pipe(Effect.scoped, Effect.provide(layerTest)),
   );
 
+  it.effect("resumes a stopped turn through T3's extension command, not a model prompt", () =>
+    Effect.gen(function* () {
+      const fake = yield* makeFakePi;
+      const { runtime, takeEvent } = yield* openRuntime(fake);
+      const providerThread = yield* runtime.ensureThread({
+        threadId: THREAD_ID,
+        modelSelection: modelSelection("default"),
+        runtimePolicy,
+      });
+      const appThread = yield* makeAppThread("default", THREAD_ID);
+      const runId = RunId.make(`run:${THREAD_ID}:1`);
+      yield* runtime.resumeTurn!({
+        appThread,
+        threadId: THREAD_ID,
+        runId,
+        runOrdinal: 1,
+        providerTurnOrdinal: 1,
+        attemptId: RunAttemptId.make(`run-attempt:${runId}:1`),
+        rootNodeId: NodeId.make(`node:${runId}:root`),
+        providerThread,
+        messageId: `message:${THREAD_ID}:1` as never,
+        modelSelection: modelSelection("default"),
+        runtimePolicy,
+      });
+      const prompt = yield* fake.takeRequest("prompt");
+      assert.equal(prompt["message"], `/${PI_T3_RESUME_COMMAND}`);
+      assert.isUndefined(prompt["images"]);
+      yield* fake.emit({ type: "agent_start" });
+      yield* fake.emit({ type: "agent_end", messages: [], willRetry: false });
+      yield* fake.emit({ type: "agent_settled" });
+      const terminal = yield* takeEvent((event) => event.type === "turn.terminal");
+      assert(terminal.type === "turn.terminal");
+      assert.equal(terminal.status, "completed");
+    }).pipe(Effect.scoped, Effect.provide(layerTest)),
+  );
+
   it.effect.each([false, true, "previous"] as const)(
     "resets applied thinking when returning to Pi default (failed first restore: %s)",
     (failFirstRestore) =>
diff --git a/packages/provider-pi/src/server/mcpExtensionSource.test.ts b/packages/provider-pi/src/server/mcpExtensionSource.test.ts
index c4119157a..2a35aab81 100644
--- a/packages/provider-pi/src/server/mcpExtensionSource.test.ts
+++ b/packages/provider-pi/src/server/mcpExtensionSource.test.ts
@@ -6,7 +6,11 @@ import * as NodeModule from "node:module";
 import * as NodeVM from "node:vm";
 import { assert, describe, it } from "@effect/vitest";
 
-import { PI_T3_MCP_EXTENSION_SOURCE, PI_T3_SERVICE_TIER_COMMAND } from "./mcpExtensionSource.ts";
+import {
+  PI_T3_MCP_EXTENSION_SOURCE,
+  PI_T3_RESUME_COMMAND,
+  PI_T3_SERVICE_TIER_COMMAND,
+} from "./mcpExtensionSource.ts";
 import { loadMcpBridge } from "./mcpBridge.testkit.ts";
 
 type RequestHook = (
@@ -610,3 +614,66 @@ describe("Pi skill references", () => {
     }
   });
 });
+
+describe("Pi resume", () => {
+  async function loadResume(branch: ReadonlyArray<unknown>) {
+    const handlers = new Map<string, (event: unknown) => unknown>();
+    const commands = new Map<string, (args: string, ctx: unknown) => Promise<void>>();
+    const sent: Array<{ readonly message: unknown; readonly options: unknown }> = [];
+    const source = NodeModule.stripTypeScriptTypes(
+      PI_T3_MCP_EXTENSION_SOURCE.replace(/^import .*;$/gm, "").replace(
+        "export default async function",
+        "async function",
+      ),
+    );
+    await Node
… (2591 more characters in traces.json.gz)
```

**shell** (completed)

```sh
cd packages/provider-pi/src/server; grep -n "promptMayBeCommandOnly\|extension_error\|emitExtensionError\|disposition\|handled" adapter.ts | head -60
```

Output:

```
374:  promptMayBeCommandOnly: boolean;
1805:      const emitExtensionError = Effect.fnUntraced(function* (event: PiRpcRecord) {
2358:          case "extension_error": {
2359:            yield* emitExtensionError(event);
2395:                    (compactTurn.promptMayBeCommandOnly && !compactTurn.sawAgentActivity))
2410:                  (compactTurn.promptMayBeCommandOnly && !compactTurn.sawAgentActivity)
2462:              recordString(event["data"], "disposition") === "handled"
2464:              responseTurn.promptMayBeCommandOnly = true;
2469:                (responseTurn.promptMayBeCommandOnly && !responseTurn.sawAgentActivity)) &&
2477:                recordString(recordField(event, "data"), "disposition") === "queued"
2488:                    (responseTurn.settleWhenIdle || responseTurn.promptMayBeCommandOnly)))
2538:          case "t3.flush_extension_errors": {
2540:              yield* emitExtensionError(extensionError);
2979:          // Pi before 0.99 acknowledges a handled extension command without a disposition.
2980:          const disposition = recordString(result, "disposition");
2981:          if (disposition !== undefined && disposition !== "handled") {
3156:              promptMayBeCommandOnly:
3236:                  yield* Queue.offer(connection.events, { type: "t3.flush_extension_errors" });

```

## Turn 3

**shell** (completed)

```sh
cd packages/provider-pi/src/server; sed -n 1790,1860p adapter.ts; sed -n 2440,2560p adapter.ts; sed -n 2960,3000p adapter.ts; sed -n 3110,3260p adapter.ts
```

Output:

```
            Duration.millis(Math.max(0, expiresAt - DateTime.toEpochMillis(now))),
          ).pipe(
            Effect.andThen(
              Queue.offer(connection.events, {
                type: "t3.ui_request_expired",
                requestId: String(requestId),
                pending,
              }),
            ),
            Effect.asVoid,
            Effect.forkIn(scope),
          );
        }
      });

      const emitExtensionError = Effect.fnUntraced(function* (event: PiRpcRecord) {
        const state = threadState;
        const turn = state?.activeTurn ?? null;
        if (turn === null) {
          outOfTurnExtensionErrors.push(event);
          return;
        }
        const emittedAt = yield* DateTime.now;
        const nativeItemId = `extension-error:${turn.providerTurn.id}:${turn.nextItemOrdinal}`;
        const extensionName = piExtensionDisplayName(recordString(event, "extensionPath"));
        const extensionEvent = recordString(event, "event");
        const detail = recordString(event, "error")?.trim();
        const message = [
          `${extensionName} failed${extensionEvent === undefined ? "" : ` during ${extensionEvent}`}.`,
          detail === undefined || detail.length === 0 ? undefined : detail.slice(0, 2_000),
        ]
          .filter((part): part is string => part !== undefined)
          .join("\n\n");
        const failure = makeProviderFailure({
          message,
          class: "provider_error",
          retryable: false,
        });
        yield* emitItemNode(turn, nativeItemId, "system", "failed", emittedAt, emittedAt);
        yield* emit({
          type: "turn_item.updated",
          driver: PI_PROVIDER,
          turnItem: {
            ...baseItemFields(turn, nativeItemId, emittedAt, emittedAt),
            status: "failed",
            title: extensionName,
            completedAt: emittedAt,
            type: "error",
            failure,
          },
        });
      });

      const listSessionEntries = (since: string | null, timeoutMs: number) =>
        request({ type: "get_entries", ...(since === null ? {} : { since }) }, timeoutMs).pipe(
          Effect.map(piSessionListing),
          Effect.orElseSucceed(() => null),
        );

      // get_entries includes abandoned branches in append order; follow leaf parentId ancestry instead.
      const captureTurnTreeRefs = Effect.fnUntraced(function* (
        timeoutMs = PI_REQUEST_TIMEOUT_MS,
      ): Effect.fn.Return<PiTurnTreeRefs | null> {
        const cursorWasStale = leafCursorStale;
        const previousLeaf = lastKnownLeaf;
        const fullListing = cursorWasStale || previousLeaf === null;
        const listing = yield* listSessionEntries(fullListing ? null : previousLeaf, timeoutMs);
        const turnWalk =
          listing === null ? null : walkPiBranch(listing.entries, listing.leafId, previousLeaf);
        const rewound = turnWalk !== null && previousLeaf !== null && !turnWalk.reachedStop;
        // since ends at the previous leaf; rewound ancestry requires the whole tree.
              pendingPromptResponses.length === 0 &&
              pendingPromptResponsesDrained !== null
            ) {
              yield* Deferred.succeed(pendingPromptResponsesDrained, undefined);
              pendingPromptResponsesDrained = null;
            }
            const responseTurn =
              pendingPrompt?.providerTurnId === turn?.providerTurn.id ? turn : null;
            if (
              event["success"] === false &&
              nativeCompacting &&
              recordString(event, "error")?.startsWith(PI_COMPACTING_PROMPT_REJECTION) === true &&
              pendingPrompt !== undefined &&
              responseTurn !== null
            ) {
              heldPrompts.splice(rejectedHeldCount++, 0, pendingPrompt);
              return;
            }
            if (
              event["success"] === true &&
              pendingPrompt?.kind === "turn_start" &&
              responseTurn !== null
… (13507 more characters in traces.json.gz)
```

## Turn 4

Thinking:

```
I'm going through candidate 21: checking whether the settle probe and finalize logic treat an extension error as a failure, since emitExtensionError doesn't set turn.failure. I want to see whether Pi's _tryExecuteExtensionCommand catches those errors, so I'm looking in node_modules for Pi.


```

**shell** (completed)

```sh
ls node_modules/.pnpm | grep -i "pi-coding\|mariozechner" | head; grep -rn "_tryExecuteExtensionCommand" node_modules/.pnpm/*/node_modules/@*/pi-coding-agent/dist/core/agent-session.js 2>/dev/null | head
```

Output:

```
(no output)
```

## Turn 5

**shell** (completed)

```sh
grep -rln "_tryExecuteExtensionCommand" --include=*.js node_modules/.pnpm 2>/dev/null | head; grep -n "\"@.*pi\|pi-coding" packages/provider-pi/package.json
```

Output:

```
2:  "name": "@t3tools/provider-pi",

```

## Turn 6

Thinking:

```
I'm checking whether Pi is installed, and if it isn't, I'll look in the .repos directory.


```

**shell** (completed)

```sh
ls .repos 2>/dev/null; git show origin/main:.repos 2>/dev/null | head -30; grep -rn "tryExecuteExtensionCommand\|extension_error" --include=*.ts -l . 2>/dev/null | grep -v node_modules | head
```

Output:

```
alchemy-effect
effect
./packages/provider-pi/src/server/adapter.test.ts
./packages/provider-pi/src/server/adapter.ts

```

## Turn 7

Thinking:

```
I can't confirm Pi's internals from the code alone, so I'll check how the settle probe finalizes and where command extension errors get handled. I also want to see how the existing adapter treats an extension_error for a command with a handled disposition, starting with the tests that use the "command:" extensionPath.


```

**shell** (completed)

```sh
cd packages/provider-pi/src/server; grep -n "command:\|extension_error" adapter.test.ts | head -30; sed -n 2560,2640p adapter.ts
```

Output:

```
268:      command: String(record["type"]),
344:          ? { ...base, success: false, error: "Unknown command: clear_queue" }
450:          command: "get_state",
962:          command: "switch_session",
1266:          command: "fork",
1280:        yield* fake.emit({ type: "response", command: "prompt", success: true });
1345:        yield* fake.emit({ type: "response", command: "prompt", success: true });
1516:        command: "set_model",
1659:        yield* fake.emit({ type: "response", command: "prompt", success: true });
1742:        yield* fake.emit({ type: "response", command: "prompt", success: true });
1788:        yield* fake.emit({ type: "response", command: "prompt", success: true });
2048:        yield* fake.emit({ type: "extension_error", extensionPath, error: "boom" });
3509:        yield* fake.emit({ type: "response", command: "prompt", success: true });
3600:      yield* fake.emit({ type: "response", command: "prompt", success: true });
3649:        yield* fake.emit({ type: "response", command: "prompt", success: true });
3698:        yield* fake.emit({ type: "response", command: "prompt", success: true });
3732:        yield* fake.emit({ type: "response", command: "prompt", success: true });
4019:          command: "prompt",
4040:          command: "prompt",
4106:      yield* fake.emit({ type: "response", command: "prompt", success: true, data });
4141:        command: "compact",
4236:      yield* fake.emit({ type: "response", command: "compact", success: true });
4266:          args: { command: "echo hello" },
4825:            command: "set_model",
4852:            command: "prompt",
4859:            yield* fake.emit({ type: "response", id, command: "prompt", success: true });
4877:          yield* fake.emit({ type: "response", command: "prompt", success: true });
4884:          command: "prompt",
4888:        yield* fake.emit({ type: "response", command: "prompt", success: true });
4956:            command: "set_model",
            ) {
              return;
            }
            if (
              turn.manualCompactInFlight ||
              pendingCompactResponses.some(
                (pending) => pending.providerTurnId === turn.providerTurn.id,
              ) ||
              pendingPromptResponses.some(
                (pending) => pending.providerTurnId === turn.providerTurn.id,
              )
            ) {
              turn.settleWhenIdle = true;
              return;
            }
            if (probeFailed) {
              if (!settleAfterAgentActivity) {
                if (state !== null) yield* finalizeTurn(state);
                return;
              }
              if (attempt < SETTLE_PROBE_MAX_ATTEMPTS) {
                yield* Effect.sleep(SETTLE_PROBE_RETRY_DELAY).pipe(
                  Effect.andThen(scheduleSettleProbe(turn, true, attempt + 1)),
                  Effect.forkIn(scope),
                );
                return;
              }
              stopRequested = true;
              yield* connection.terminate;
              return;
            }
            if (
              recordField(data, "isStreaming") !== true &&
              recordField(data, "isCompacting") !== true &&
              (recordNumber(data, "pendingMessageCount") ?? 0) === 0
            ) {
              turn.settleWhenIdle = false;
              if (state !== null) yield* finalizeTurn(state);
            }
            return;
          }
          default:
            return;
        }
      });

      yield* Effect.gen(function* () {
        while (true) {
          const event = yield* Queue.take(connection.events);
          yield* sessionEventPermit.withPermits(1)(
            Effect.gen(function* () {
              // Tracked here rather than in handleSessionEvent, which also
              // replays buffered wake events after they were observed.
              if (event["type"] === "compaction_start") nativeCompacting = true;
              if (event["type"] === "compaction_end") {
          
… (1035 more characters in traces.json.gz)
```

## Turn 8

Thinking:

```
I'm checking test 2048 to see how an extension error during a command is handled, and whether any existing test expects a failing extension command to end as "completed," which would mean it's intentional. I'm also going to look at how finalizeTurn decides the status.


```

**shell** (completed)

```sh
cd packages/provider-pi/src/server; sed -n 2020,2080p adapter.test.ts; grep -n "const finalizeTurn" adapter.ts
```

Output:

```
      for (const [threadId, extensionPath] of [
        [THREAD_ID, "/ext/a.ts"],
        [ThreadId.make("thread-pi-test-2"), "/ext/a/index.ts"],
      ] as const) {
        const fake = yield* makeFakePi;
        const { runtime, takeEvent } = yield* openRuntime(fake, "default", threadId);
        const providerThread = yield* runtime.ensureThread({
          threadId,
          modelSelection: modelSelection("default"),
          runtimePolicy,
        });
        yield* startTurn(
          runtime,
          providerThread,
          "default",
          [],
          "Hello pi",
          undefined,
          1,
          threadId,
        );
        yield* fake.takeRequest("prompt");
        yield* fake.emit({
          type: "extension_ui_request",
          id: "ui-notify",
          method: "notify",
          message: "note",
        });
        yield* fake.emit({ type: "extension_error", extensionPath, error: "boom" });
        for (const prefix of ["notify:", "extension-error:"]) {
          const item = yield* takeEvent(
            (event) =>
              event.type === "turn_item.updated" &&
              event.turnItem.nativeItemRef?.nativeId?.startsWith(prefix) === true,
          );
          if (item.type === "turn_item.updated") itemIds.add(item.turnItem.id);
          if (item.type === "turn_item.updated" && prefix === "extension-error:") {
            assert.equal(item.turnItem.title, "a");
          }
        }
      }
      assert.equal(itemIds.size, 4);
    }).pipe(Effect.scoped, Effect.provide(layerTest)),
  );

  it.effect("injects the T3 MCP extension and bearer when a session exists", () =>
    Effect.gen(function* () {
      yield* (yield* McpProviderSessions.McpProviderSessions).set({
        environmentId: EnvironmentId.make("environment-pi-mcp"),
        threadId: THREAD_ID,
        providerSessionId: "mcp-session-pi",
        providerInstanceId: PI_INSTANCE_ID,
        endpoint: "http://127.0.0.1:43123/mcp",
        authorizationHeader: "Bearer secret-pi-token",
        browserToolsAvailable: true,
      });
      const fake = yield* makeFakePi;
      yield* openRuntime(fake);
      const spawn = fake.lastSpawn();
      assert.isTrue(spawn.args.includes("--extension"));
      const extensions = spawn.args.flatMap((arg, index) =>
1889:      const finalizeTurn = Effect.fnUntraced(function* (state: PiThreadState, readUsage = true) {

```

## Turn 9

**shell** (completed)

```sh
cd packages/provider-pi/src/server; sed -n 1889,1990p adapter.ts
```

Output:

```
      const finalizeTurn = Effect.fnUntraced(function* (state: PiThreadState, readUsage = true) {
        const turn = state.activeTurn;
        if (turn === null) return;
        state.activeTurn = null;
        const interrupted = turn.interrupted || turn.nativeAborted;
        const completedAt = yield* DateTime.now;
        yield* completeOpenStreamItems(turn);
        if (turn.activeCompaction !== null) {
          const status = interrupted ? "cancelled" : turn.failure === null ? "completed" : "failed";
          yield* emitCompaction(turn, turn.activeCompaction, status);
          turn.activeCompaction = null;
        }
        if (turn.activeProviderRetry !== null) {
          if (interrupted) {
            yield* emitProviderRetry(turn, turn.activeProviderRetry, "interrupted", completedAt);
            turn.activeProviderRetry = null;
          } else if (turn.failure === null) {
            yield* emitProviderRetry(turn, turn.activeProviderRetry, "completed", completedAt);
            turn.activeProviderRetry = null;
          }
        }
        yield* cancelPendingPrompts(completedAt);
        // Stop clears Pi's queue, so an unread steer was dropped; otherwise Pi read it before settling.
        for (const messageId of turn.unreadSteers.splice(0)) {
          yield* emitSteerStatus(turn, messageId, interrupted ? "cancelled" : "completed");
        }
        const treeRefs =
          turn.stopTreeRefs !== undefined ? turn.stopTreeRefs : yield* captureTurnTreeRefs();
        const tokenUsage = readUsage
          ? yield* readTokenUsage(turn.latestCompactionAfterTokens, completedAt)
          : undefined;
        const failure = interrupted ? null : (turn.rejectedPromptFailure ?? turn.failure);
        yield* emit({
          type: "provider_turn.updated",
          driver: PI_PROVIDER,
          threadId: turn.turnInput.threadId,
          providerTurn: {
            ...turn.providerTurn,
            ...(treeRefs === null || treeRefs.nativeTurnRef === undefined
              ? {}
              : { nativeTurnRef: treeRefs.nativeTurnRef }),
            status: interrupted ? "interrupted" : failure !== null ? "failed" : "completed",
            completedAt,
            ...(tokenUsage === undefined ? {} : { tokenUsage }),
            ...(turn.reportedModel === undefined ? {} : { model: turn.reportedModel }),
          },
        });
        yield* updateProviderThread(
          state,
          {
            status: "idle",
            ...(treeRefs === null
              ? {}
              : {
                  nativeConversationHeadRef:
                    treeRefs.leafId === null ? null : providerRef(treeRefs.leafId),
                }),
          },
          treeRefs?.retainedNativeTurnIds,
        );
        yield* updateProviderSession(
          failure !== null ? "error" : "ready",
          failure?.message ?? null,
        );
        if (failure !== null) {
          const failureItemId = `terminal-failure:${turn.providerTurn.id}`;
          if (turn.activeProviderRetry !== null) {
            yield* emitProviderRetry(
              turn,
              { ...turn.activeProviderRetry, failure },
              "failed",
              completedAt,
            );
          } else {
            yield* emit({
              type: "turn_item.updated",
              driver: PI_PROVIDER,
              turnItem: {
                ...baseItemFields(turn, failureItemId, completedAt, completedAt),
                status: "failed",
                title: null,
                completedAt,
                type: "error",
                failure,
              },
            });
          }
          yield* emit({
            type: "turn.terminal",
            driver: PI_PROVIDER,
            providerThreadId: state.providerThread.id,
            providerTurnId: turn.providerTurn.id,
            runOrdinal: turn.turnInput.runOrdinal,
            failureItemOrdinal: itemOrdinal(turn, failureItemId),
            status: "failed
… (258 more characters in traces.json.gz)
```

## Turn 10

Thinking:

```
Pi catches the command error and emits an extension_error, so the resume turn ends with only an error item. I'm checking whether that counts as a defect, specifically whether a refused resume gets reported as a successful completion. I also want to know whether a completed resume run would leave the stopped run no longer resumable, so I'm looking at the orchestrator's resume rules and how ProviderResumeUnsupportedError is used in other adapters.


```

**shell** (completed)

```sh
grep -rn "ProviderResumeUnsupportedError\|resumeTurnInput" --include=*.ts apps/server/src packages | grep -v test | head -30
```

Output:

```
apps/server/src/orchestration-v2/ProviderTurnStartService.ts:274:                start(ProviderAdapter.resumeTurnInput(input)),
apps/server/src/orchestration-v2/ProviderTurnStartService.ts:1475:          error: new ProviderAdapter.ProviderResumeUnsupportedError({
apps/server/src/orchestration-v2/RunExecutionService.ts:1976:                  cause: new ProviderAdapter.ProviderResumeUnsupportedError({
apps/server/src/orchestration-v2/Adapters/ClaudeAdapterV2.ts:13795:          resumeTurn: (input) => startTurn(ProviderAdapter.resumeTurnInput(input)),
apps/server/src/orchestration-v2/Adapters/CodexAdapterV2.ts:7878:          resumeTurn: (input) => runtime.startTurn(ProviderAdapter.resumeTurnInput(input)),
packages/provider-opencode/src/server/v2/adapter.ts:4711:      resumeTurn: (input) => runtime.startTurn(ProviderAdapter.resumeTurnInput(input)),
packages/provider-opencode/src/server/adapter.ts:3398:          resumeTurn: (input) => runtimeSession.startTurn(ProviderAdapter.resumeTurnInput(input)),
packages/provider-core/src/server/ProviderAdapter.ts:280:export class ProviderResumeUnsupportedError extends Schema.TaggedError<ProviderResumeUnsupportedError>()(
packages/provider-core/src/server/ProviderAdapter.ts:281:  "ProviderResumeUnsupportedError",
packages/provider-core/src/server/ProviderAdapter.ts:503:  ProviderResumeUnsupportedError,
packages/provider-core/src/server/ProviderAdapter.ts:565:export function resumeTurnInput(
packages/provider-acp/src/server/adapter.ts:8403:              return yield* new ProviderAdapter.ProviderResumeUnsupportedError({
packages/provider-acp/src/server/adapter.ts:9156:                  startTurn(ProviderAdapter.resumeTurnInput(input)),
packages/provider-cursor/src/server/adapter.ts:2568:              return yield* new ProviderAdapter.ProviderResumeUnsupportedError({
packages/provider-cursor/src/server/adapter.ts:2888:          resumeTurn: (input) => startTurn(ProviderAdapter.resumeTurnInput(input)),
packages/provider-pi/src/server/adapter.ts:3066:        resumeTurn: (input) => runtime.startTurn(ProviderAdapter.resumeTurnInput(input)),

```

## Turn 11

**shell** (completed)

```sh
sed -n 250,300p apps/server/src/orchestration-v2/ProviderTurnStartService.ts; sed -n 1450,1500p apps/server/src/orchestration-v2/ProviderTurnStartService.ts; sed -n 1950,1995p apps/server/src/orchestration-v2/RunExecutionService.ts; sed -n 270,300p packages/provider-core/src/server/ProviderAdapter.ts; sed -n 555,590p packages/provider-core/src/server/ProviderAdapter.ts
```

Output:

```
      let deliver: typeof startWithHandoffs | undefined = startWithHandoffs;
      const start = (
        input: Parameters<ProviderAdapter.ProviderAdapterV2SessionRuntime["startTurn"]>[0],
        compact = false,
      ) =>
        Effect.suspend(() => {
          if (deliver !== undefined) return deliver(input, compact);
          return compact && session.compactThread !== undefined
            ? session.compactThread(input)
            : session.startTurn(input);
        }).pipe(
          Effect.ensuring(
            Effect.sync(() => {
              deliver = undefined;
            }),
          ),
        );
      return {
        ...session,
        startTurn: (input: Parameters<typeof session.startTurn>[0]) => start(input),
        ...(session.resumeTurn === undefined
          ? {}
          : {
              resumeTurn: (input: ProviderAdapter.ProviderAdapterV2ResumeTurnInput) =>
                start(ProviderAdapter.resumeTurnInput(input)),
            }),
        ...(session.compactThread === undefined
          ? {}
          : {
              compactThread: (input: Parameters<typeof session.startTurn>[0]) => start(input, true),
            }),
      };
    };

    const start = Effect.fn("orchestrationV2.providerTurnStart.start")(function* (input: {
      readonly threadId: ThreadId;
      readonly runId: RunId;
      readonly willRetry?: boolean;
    }) {
      const { runId } = input;
      const projection = yield* projectionStore.getTurnStartContext(input.threadId, runId);
      const run = projection.runs.find((candidate) => candidate.id === runId);
      if (run === undefined) {
        return yield* new ProviderTurnStartError({ runId, cause: `Run ${runId} was not found.` });
      }
      if (run.status !== "starting") {
        return;
      }
      const rootNode = projection.nodes.find((candidate) => candidate.id === run.rootNodeId);
      const attempt = projection.attempts.find((candidate) => candidate.id === run.activeAttemptId);
      const providerThread = projection.providerThreads.find(
            },
          ],
        });
        recoveryTurnItem = handoffTurnItem;
        return replacement;
      });
      if (loadedProviderThread === undefined) return;
      if (!(yield* isCurrentAttemptInStatus("starting"))) {
        return;
      }
      const now = yield* DateTime.now;
      const handoffContext = resumedHandoffContext ?? handoffContextForThread(loadedProviderThread);
      const {
        sameNativeThread,
        handoffUsage,
        deliveredItemIds,
        acceptedAttempts,
        nativeInputRunIds,
        legacyInputRunIds,
        budget,
      } = handoffContext;
      if (manualResume && unsentResumeMessage === undefined && session.resumeTurn === undefined) {
        yield* settleStartFailure({
          signal: "resume-unsupported",
          title: "Native resume is unavailable",
          error: new ProviderAdapter.ProviderResumeUnsupportedError({
            driver: session.driver,
            providerThreadId: providerThread.id,
          }),
        });
        return;
      }
      const retryHandoff = resumedRetryHandoff ?? (yield* prepareRetryHandoff(handoffContext));
      const runningProviderThread: OrchestrationV2ProviderThread = {
        ...loadedProviderThread,
        contextUsage: handoffUsage,
        id: providerThread.id,
        driver: session.driver,
        providerInstanceId: run.providerInstanceId,
        providerSessionId,
        appThreadId: projection.thread.id,
        ownerNodeId: providerThread.ownerNodeId,
        firstRunOrdinal: providerThread.firstRunOrdinal ?? run.ordinal,
        lastRunOrdinal: run.ordinal,
        handoffIds:
          portableForkFallback === undefined
            ? providerThread.handoffIds
            : [...providerThread.handoffIds, portableForkFallback.id],
        forkedFrom: portableForkFallback === undefined ? providerThread.forkedFrom : null,
        status: "active",
        createdAt: providerThread.c
… (4143 more characters in traces.json.gz)
```

## Turn 12

Thinking:

```
I'm checking when the refusal path can actually happen, since Resume is only offered for an interrupted latest run. The question is whether stopping a Pi turn terminates Pi, as candidate 20 claims, and how interrupt handling records an aborted assistant message. If a stop always leaves an aborted message, resume would find it, so I'm looking for a case where it would be missing, like a stop that lands before that message is emitted.

I'm checking whether a stop during a tool run in Pi 1.x leaves the last assistant message marked as something other than "aborted," which would make resume miss it. Next I want to see whether stopping terminates the Pi process, and how the adapter handles interrupts.


```

**shell** (completed)

```sh
cd packages/provider-pi/src/server; grep -n "interruptTurn\|type: \"abort\"\|connection.terminate\|stopTreeRefs" adapter.ts | head -30
```

Output:

```
388:  stopTreeRefs?: PiTurnTreeRefs | null;
874:                ? connection.terminate
877:            Effect.onInterrupt(() => connection.terminate),
1916:          turn.stopTreeRefs !== undefined ? turn.stopTreeRefs : yield* captureTurnTreeRefs();
2046:        yield* connection.terminate;
2125:              yield* connection.terminate;
2588:              yield* connection.terminate;
3327:        interruptTurn: Effect.fn("PiAdapter.interruptTurn")(
3350:                yield* request({ type: "abort" }, 2_000).pipe(Effect.ignore);
3355:                  if (threadState?.activeTurn === turn && turn.stopTreeRefs === undefined) {
3356:                    turn.stopTreeRefs = yield* captureTurnTreeRefs(2_000);
3358:                  yield* connection.terminate;
3364:            yield* request({ type: "abort" }).pipe(
3640:                }).pipe(Effect.onInterrupt(() => connection.terminate)),

```

## Turn 13

**shell** (completed)

```sh
cd packages/provider-pi/src/server; sed -n 3320,3400p adapter.ts
```

Output:

```
                    providerThreadId: steerInput.providerThread.id,
                    providerTurnId: steerInput.providerTurnId,
                    cause,
                  }),
              ),
            ),
        ),
        interruptTurn: Effect.fn("PiAdapter.interruptTurn")(
          function* (interruptInput) {
            const turn = threadState?.activeTurn ?? null;
            if (turn === null && interruptInput.requestRuntimeRestart === true) {
              if (pendingWake !== null)
                yield* sessionEventPermit.withPermits(1)(stopPendingWake(pendingWake));
              return;
            }
            if (turn === null || turn.providerTurn.id !== interruptInput.providerTurnId) {
              return yield* protocolError(`Pi turn ${interruptInput.providerTurnId} is not active`);
            }
            turn.interrupted = true;
            if (
              interruptInput.requestRuntimeRestart === true ||
              turn.settleWhenIdle ||
              turn.activeCompaction !== null ||
              turn.manualCompactInFlight ||
              nativeCompacting
            ) {
              // Generic abort misses manual compaction; terminate so Stop covers /compact and recovery.
              stopRequested = true;
              if (interruptInput.requestRuntimeRestart === true && !turn.settleWhenIdle) {
                yield* clearNativeQueue(turn);
                yield* request({ type: "abort" }, 2_000).pipe(Effect.ignore);
              }
              // Read rollback tree refs before termination breaks requests; the permit lets in-flight capture finish.
              yield* sessionEventPermit.withPermits(1)(
                Effect.gen(function* () {
                  if (threadState?.activeTurn === turn && turn.stopTreeRefs === undefined) {
                    turn.stopTreeRefs = yield* captureTurnTreeRefs(2_000);
                  }
                  yield* connection.terminate;
                }),
              );
              return;
            }
            yield* clearNativeQueue(turn);
            yield* request({ type: "abort" }).pipe(
              Effect.tapError(() => Effect.sync(() => (turn.interrupted = false))),
            );
          },
          (effect, interruptInput) =>
            effect.pipe(
              Effect.mapError(
                (cause) =>
                  new ProviderAdapter.ProviderAdapterInterruptError({
                    driver: PI_PROVIDER,
                    providerThreadId: interruptInput.providerThread.id,
                    providerTurnId: interruptInput.providerTurnId,
                    cause,
                  }),
              ),
            ),
        ),
        respondToRuntimeRequest: Effect.fn("PiAdapter.respondToRuntimeRequest")(
          function* (requestInput) {
            const pending = pendingPrompts.get(String(requestInput.requestId));
            if (pending === undefined) {
              return yield* protocolError(
                `No pending Pi extension request ${requestInput.requestId}`,
              );
            }
            const answeredAt = yield* DateTime.now;
            if (
              pending.expiresAt !== null &&
              DateTime.toEpochMillis(answeredAt) >= pending.expiresAt
            ) {
              pendingPrompts.delete(String(requestInput.requestId));
              yield* cancelPrompt(pending, answeredAt);
              return yield* protocolError(
                `Pi extension request ${requestInput.requestId} has expired`,
              );
            }
            const response = piUiResponse(pending, requestInput.decision, requestInput.answers);

```

## Turn 14

Thinking:

```
I'm checking whether stopping a /compact run kills Pi, and whether the orchestrator lets a stopped compact run be resumed. If it does, resuming should pick up the earlier aborted reply from turn A, since the compaction stop added no assistant message. I still need to confirm the resume eligibility in RunExecutionService and whether Pi's agent lo

I'm working through the case where the user stops a /compact run and then sends another message. Any aborted reply from turn A stays as the latest assistant entry, so a later turn B that gets interrupted before replying still leaves the transcript in a sensible state. I still need to check whether the orchestrator allows resuming a stopped compact run at all, and whether resuming would just rerun A instead of redoing the compaction.


```

**shell** (completed)

```sh
cd apps/server/src/orchestration-v2; grep -rn "resume" --include=*.ts -il . | grep -v test | head -20; grep -rn "compact" Orchestrator.ts | grep -in resum | head
```

Output:

```
./CommandPolicy.ts
./UsageLimitRecoveryWorker.ts
./ProviderTurnStartService.ts
./ProviderCommitBatch.ts
./assistantStreaming.ts
./CommandOutputHub.ts
./RestartBackgroundNote.ts
./LiveStreamBudget.ts
./http.ts
./Orchestrator.ts
./RunExecutionService.ts
./ProviderRuntimeRecoveryService.ts
./ProviderSwitchService.ts
./RuntimePolicy.ts
./IdleCompaction.ts
./ThreadStream.ts
./Adapters/ClaudeAdapterV2.ts
./Adapters/AntigravityAdapterV2.ts
./Adapters/CodexAdapterV2.ts
./CheckpointRollbackService.ts

```

## Turn 15

**shell** (completed)

```sh
cd apps/server/src/orchestration-v2; grep -n -i "resum" Orchestrator.ts CommandPolicy.ts | head -50
```

Output:

```
Orchestrator.ts:390:  readonly resumeQueuedRuns: Effect.Effect<number, OrchestratorV2Error>;
Orchestrator.ts:667:    case "queue.resume":
Orchestrator.ts:1628:      if (goalCommand.type !== "pause" && goalCommand.type !== "resume") return;
Orchestrator.ts:1633:        cause: "Claude goals cannot be paused or resumed. Send /goal clear to remove the goal.",
Orchestrator.ts:2675:      // busy one stays up; a restart resumes the busy session's native thread, so wait instead.
Orchestrator.ts:2676:      // A fresh run resumes nothing, so it never waits.
Orchestrator.ts:2680:        switchPlan?.transition.type === "restart_and_resume"
Orchestrator.ts:2703:      const canResumeAcrossInstances =
Orchestrator.ts:2706:        switchPlan.transition.type === "restart_and_resume" &&
Orchestrator.ts:2709:      const deliveryProviderThread = canResumeAcrossInstances
Orchestrator.ts:2735:        canResumeAcrossInstances ||
Orchestrator.ts:2878:        (!canResumeAcrossInstances &&
Orchestrator.ts:2912:      // Resume can clear the hold before the stopped run ends; its Stop marker still makes the drain explicit.
Orchestrator.ts:3238:  // Under load a resumed provider can time out before taking the prompt; the restart still owes the turn.
Orchestrator.ts:3313:  const resumeQueuedRuns = Effect.gen(function* () {
Orchestrator.ts:3315:    let resumed = 0;
Orchestrator.ts:3317:      const resumedThread = yield* Effect.gen(function* () {
Orchestrator.ts:3323:          Effect.logWarning("Failed to resume queued V2 run after recovery", {
Orchestrator.ts:3329:      if (resumedThread) {
Orchestrator.ts:3330:        resumed += 1;
Orchestrator.ts:3333:    return resumed;
Orchestrator.ts:3338:          commandId: CommandId.make("command:system:resume-queued-runs"),
Orchestrator.ts:4516:          cause: "The thread is settled. Un-settle it to resume at the reset.",
Orchestrator.ts:4656:            // Settled threads refuse recovery, so an armed resume would stay hidden until un-settled.
Orchestrator.ts:4658:              ? { ...thread.limitRecovery, autoResume: false, snooze: false }
Orchestrator.ts:4795:                    autoResume:
Orchestrator.ts:4796:                      command.limitRecovery.autoResume ?? previousRecovery?.autoResume ?? false,
Orchestrator.ts:6270:    const canResumeAcrossInstances =
Orchestrator.ts:6281:        .pipe(mapDispatchError(input.command))).transition.type === "restart_and_resume";
Orchestrator.ts:6283:      (providerInstanceChanged && !canResumeAcrossInstances) ||
Orchestrator.ts:6286:      canResumeAcrossInstances || selectionTransition?.type === "restart_session";
Orchestrator.ts:6773:          cause: "This thread can no longer be resumed from that run.",
Orchestrator.ts:6786:        !recovery?.autoResume ||
Orchestrator.ts:6808:            ...(recovery?.autoResume &&
Orchestrator.ts:7246:            summary: "Resumed thread",
Orchestrator.ts:7405:    // Client messages resume held queues; server continuations and scheduled tasks do not.
Orchestrator.ts:7867:    const canResumeAcrossInstances =
Orchestrator.ts:7871:      providerSwitchPlan?.transition.type === "restart_and_resume";
Orchestrator.ts:8347:      isProviderSwitch && !canResumeAcrossInstances
Orchestrator.ts:8351:      (canResumeAcrossInstances ? undefined : targetProviderThread?.providerSessionId) ??
Orchestrator.ts:8548:      !isProviderSwitch || canResumeAcrossInstances || latestHandoffRun === undefined
Orchestrator.ts:8639:      !canResumeAcrossInstances &&
Orchestrator.ts:9266:    const detachDetail = canResumeAcrossInstances
Orchestrator.ts:10749:      if (runtimeRequest.responseCapability.type === "not_resumable") {
Orchestrator.ts:12450:          responseCapability: { type: "not_resumable", reason: "The run was interrupted." },
Orchestrator.ts:12599:          autoResume: false,
Orchestrator.ts:12604:    if (recovery && (recovery !== thread.limitRecovery || recovery.autoResume)) {
Orchestrator.ts:12609:          autoResume: false,
Orchestrator.ts:12638
… (197 more characters in traces.json.gz)
```

## Turn 16

**shell** (completed)

```sh
cd apps/server/src/orchestration-v2; sed -n 6730,6800p Orchestrator.ts
```

Output:

```
        return;
      }
    }
    if (yield* isStaleQuestionWake(projection, command.messageId, command.notification)) {
      yield* emit(
        events,
        command,
      )({
        type: "thread.metadata-updated",
        threadId: command.threadId,
        occurredAt: yield* DateTime.now,
        payload: projection.thread,
      });
      return;
    }
    const activeProviderInstanceId = projection.providerThreads.find(
      (candidate) => candidate.id === projection.thread.activeProviderThreadId,
    )?.providerInstanceId;
    // Another provider is handed what ran since it last saw the thread, which can be older than
    // the compaction, so a provider switch reads the whole history.
    if (
      activeProviderInstanceId !== undefined &&
      activeProviderInstanceId !==
        (command.modelSelection ?? projection.thread.modelSelection).instanceId
    ) {
      projection = yield* getProjectionWithPendingEvents(command.threadId, events);
    }
    if (command.manualContinuationOfRunId !== undefined) {
      const source = projection.runs.find((run) => run.id === command.manualContinuationOfRunId);
      const limited = latestRootProviderFailure(source ?? null, projection.turnItems);
      if (
        command.dispatchMode.type !== "start_immediately" ||
        source === undefined ||
        (source.status !== "interrupted" &&
          !(source.status === "failed" && limited?.class === "usage_limit")) ||
        latestExecutedRun(projection.runs)?.id !== source.id ||
        projection.thread.archivedAt !== null ||
        projection.thread.deletedAt !== null ||
        projection.runtimeRequests.some((request) => request.status === "pending")
      ) {
        return yield* new OrchestratorDispatchError({
          commandId: command.commandId,
          commandType: command.type,
          cause: "This thread can no longer be resumed from that run.",
        });
      }
    }
    if (command.usageLimitContinuationOfRunId !== undefined) {
      const run = usageLimitBlockedRun(projection.runs, projection.turnItems, null);
      const failure = latestRootProviderFailure(run, projection.turnItems);
      const recovery = projection.thread.limitRecovery;
      const now = yield* DateTime.now;
      if (
        run?.id !== command.usageLimitContinuationOfRunId ||
        failure?.class !== "usage_limit" ||
        threadShellFromProjection(projection).lastErrorClass !== "usage_limit" ||
        !recovery?.autoResume ||
        recovery.requestId !== command.usageLimitRecoveryRequestId ||
        recovery.runId !== run.id ||
        recovery.resetAt !== failure.resetAt ||
        Date.parse(recovery.resetAt) > DateTime.toEpochMillis(now) ||
        projection.thread.archivedAt !== null ||
        projection.thread.deletedAt !== null ||
        projection.thread.settledOverride === "settled" ||
        projection.thread.providerInstanceId !== run.providerInstanceId ||
        projection.runtimeRequests.some((request) => request.status === "pending") ||
        (projection.thread.snoozedUntil != null &&
          DateTime.toEpochMillis(projection.thread.snoozedUntil) > DateTime.toEpochMillis(now))
      ) {
        yield* emit(
          events,

```

## Turn 17

Thinking:

```
I'm checking whether resume is also allowed after failed usage_limit runs, and it is, since a Pi usage-limit failure leaves the last assistant stopReason as "error". Next I'm asking whether compact runs are excluded from resume, and whether the manual resume path calls resumeTurn regardless, which depends on what unsentResumeMessage holds in ProviderTurnStartService.

I'm now checking how resume is decided for compact runs: the compact message was actually sent through the compact RPC, so I need to see whether unsentResumeMessage would ever replay it in ProviderTurnStartService.


```

**shell** (completed)

```sh
cd apps/server/src/orchestration-v2; grep -n "manualResume\|unsentResumeMessage" ProviderTurnStartService.ts RunExecutionService.ts | head -30
```

Output:

```
ProviderTurnStartService.ts:370:      const manualResume =
ProviderTurnStartService.ts:372:      const resumeSource = manualResume
ProviderTurnStartService.ts:375:      const unsentResumeMessage =
ProviderTurnStartService.ts:379:      const providerMessage = unsentResumeMessage ?? message;
ProviderTurnStartService.ts:1471:      if (manualResume && unsentResumeMessage === undefined && session.resumeTurn === undefined) {
ProviderTurnStartService.ts:1786:        resume: manualResume && unsentResumeMessage === undefined,

```

## Turn 18

**shell** (completed)

```sh
cd apps/server/src/orchestration-v2; sed -n 355,400p ProviderTurnStartService.ts; grep -n "unsentRunMessage\|function unsent" *.ts | head
```

Output:

```
          transfer.resolution === null,
      );
      if (
        rootNode === undefined ||
        attempt === undefined ||
        providerThread === undefined ||
        providerThread.providerSessionId === null ||
        message === undefined ||
        checkpointScope === undefined
      ) {
        return yield* new ProviderTurnStartError({
          runId,
          cause: `Run ${runId} is missing its execution projection state.`,
        });
      }
      const manualResume =
        run.manualContinuationOfRunId !== undefined && attempt.reason !== "steering_restart";
      const resumeSource = manualResume
        ? unsentManualContinuationSource(run, projection)
        : undefined;
      const unsentResumeMessage =
        resumeSource !== undefined
          ? projection.messages.find((source) => source.id === resumeSource.userMessageId)
          : undefined;
      const providerMessage = unsentResumeMessage ?? message;
      const settleRunBeforeStart = Effect.fn("orchestrationV2.providerTurnStart.settleBeforeStart")(
        function* (input: {
          readonly signal: string;
          readonly status: "completed" | "failed";
          readonly now: DateTime.Utc;
          readonly startedAt?: DateTime.Utc;
          readonly providerInstanceId: OrchestrationV2Run["providerInstanceId"];
          readonly itemProviderThreadId: OrchestrationV2ProviderThread["id"];
          readonly item:
            | Pick<
                Extract<OrchestrationV2TurnItem, { type: "error" }>,
                "type" | "title" | "failure"
              >
            | Pick<
                Extract<OrchestrationV2TurnItem, { type: "command_execution" }>,
                "type" | "title" | "input" | "output" | "exitCode"
              >;
          readonly providerThreadUpdate?: OrchestrationV2ProviderThread;
        }) {
          const { now, status } = input;
          const started = input.startedAt === undefined ? {} : { startedAt: input.startedAt };
manualContinuation.ts:3:export function unsentManualContinuationSource(

```

## Turn 19

**shell** (completed)

```sh
cd apps/server/src/orchestration-v2; cat manualContinuation.ts; git diff main...HEAD --stat -- . 
```

Output:

```
import type { OrchestrationV2Run, OrchestrationV2ThreadProjection } from "@t3tools/contracts";

export function unsentManualContinuationSource(
  run: OrchestrationV2Run | undefined,
  projection: Pick<OrchestrationV2ThreadProjection, "runs" | "attempts" | "providerTurns">,
) {
  let sourceId = run?.manualContinuationOfRunId;
  if (sourceId === undefined) return undefined;
  const runs = new Map(projection.runs.map((source) => [source.id, source]));
  const acceptedAttempts = new Set(projection.providerTurns.map((turn) => turn.runAttemptId));
  const latestAttempt = (
    runId: OrchestrationV2Run["id"],
    matches: (attempt: (typeof projection.attempts)[number]) => boolean,
  ) =>
    Math.max(
      0,
      ...projection.attempts
        .filter((attempt) => attempt.runId === runId && matches(attempt))
        .map((attempt) => attempt.attemptOrdinal),
    );
  const visited = new Set<OrchestrationV2Run["id"]>();
  while (sourceId !== undefined && !visited.has(sourceId)) {
    visited.add(sourceId);
    const source = runs.get(sourceId);
    if (source === undefined) return undefined;
    const accepted = latestAttempt(sourceId, (attempt) => acceptedAttempts.has(attempt.id));
    // An accepted attempt delivered everything before it; only a later steering restart's message is unsent.
    const restarted = latestAttempt(sourceId, (attempt) => attempt.reason === "steering_restart");
    if (restarted > accepted) return source;
    if (accepted > 0) return undefined;
    if (source.manualContinuationOfRunId === undefined) return source;
    sourceId = source.manualContinuationOfRunId;
  }
  return undefined;
}
 .../orchestration-v2/Adapters/AcpAdapterV2.test.ts | 118 +++++++++++++++++++++
 1 file changed, 118 insertions(+)

```

## Turn 20

Thinking:

```
A stopped compact run goes through the provider turn, and resume uses resumeTurn and sends /t3-resume through the Pi adapter. I'm checking whether resume's turnInput.resume also applies to compactThread, and it doesn't, since resume calls session.resumeTurn rather than compact. For scenario 20, turn A is stopped and recorded as aborted, and if the user skips resuming and sends /compact instead, that's allowed, so stopping it terminates Pi.

Now I'm questioning whether resuming a stopped compact actually makes sense here. Since /compact adds no user message, resume would find A's aborted assistant entry and re-trigger A's request, which seems wrong once the user has moved on by sending /compact instead.

Checking the case where /compact is stopped after a prior turn completed normally: resume would get refused because the last assistant entry has stopReason "stop", and that error would bubble up into the candidate 21 path.

I'm checking whether Pi reports command handler errors as extension_error, so I'm searching the adapter for how extension command errors are handled.


```

**shell** (completed)

```sh
cd packages/provider-pi/src/server; grep -n "piExtensionDisplayName" -A15 adapter.ts | head -30; grep -rn "\"version\"\|1\.3\|0\.99" ../../package.json provider*.ts 2>/dev/null | head
```

Output:

```
1814:        const extensionName = piExtensionDisplayName(recordString(event, "extensionPath"));
1815-        const extensionEvent = recordString(event, "event");
1816-        const detail = recordString(event, "error")?.trim();
1817-        const message = [
1818-          `${extensionName} failed${extensionEvent === undefined ? "" : ` during ${extensionEvent}`}.`,
1819-          detail === undefined || detail.length === 0 ? undefined : detail.slice(0, 2_000),
1820-        ]
1821-          .filter((part): part is string => part !== undefined)
1822-          .join("\n\n");
1823-        const failure = makeProviderFailure({
1824-          message,
1825-          class: "provider_error",
1826-          retryable: false,
1827-        });
1828-        yield* emitItemNode(turn, nativeItemId, "system", "failed", emittedAt, emittedAt);
1829-        yield* emit({
--
3938:function piExtensionDisplayName(extensionPath: string | undefined): string {
3939-  if (extensionPath === undefined) return "Pi extension";
3940-  const segments = extensionPath.replace(/\\/g, "/").split("/").filter(Boolean);
3941-  const fileName = segments.at(-1)?.replace(/\.[^.]+$/, "") ?? "";
3942-  // Pi loads a directory extension from its index file; the folder names it.
3943-  const name = fileName === "index" ? (segments.at(-2) ?? fileName) : fileName;
3944-  return name.length === 0 ? "Pi extension" : name;
3945-}
3946-
3947-function piThreadSnapshot(
3948-  providerThread: OrchestrationV2ProviderThread,
3949-): ProviderAdapter.ProviderAdapterV2ThreadSnapshot {
3950-  return { providerThread, providerTurns: [], messages: [], runtimeRequests: [] };

```

## Turn 21

Thinking:

```
I'm going to check the Pi source on GitHub to see whether `_tryExecuteExtensionCommand` catches errors. The source on main might be newer than the cutoff, so I'm considering pinning to a tagged release instead, since the candidate mentions Pi 1.3.0.

I'm going to check which npm package publishes the Pi coding agent and look at its package.json for the version that provider-pi depends on.


```

**shell** (completed)

```sh
grep -rn "pi-coding-agent\|earendil\|mariozechner" packages/provider-pi --include=*.ts --include=*.json | head
```

Output:

```
packages/provider-pi/src/server/status.ts:434:          ? "Pi CLI (`pi`) is not installed or not on PATH. Install with `npm install -g --ignore-scripts @earendil-works/pi-coding-agent`."
packages/provider-pi/src/server/driver.ts:47:  npmPackageName: "@earendil-works/pi-coding-agent",
packages/provider-pi/src/server/mcpExtensionSource.ts:17:import { stripFrontmatter, type ExtensionAPI, type ExtensionContext } from "@earendil-works/pi-coding-agent";

```

## Turn 22

**webfetch** (completed)

```json
{
  "url": "https://unpkg.com/@earendil-works/pi-coding-agent@1.3.0/dist/core/agent-session.js",
  "format": "text"
}
```

Output:

```
/**
 * AgentSession - Core abstraction for agent lifecycle and session management.
 *
 * This class is shared between all run modes (interactive, print, rpc).
 * It encapsulates:
 * - Agent state access
 * - Event subscription with automatic session persistence
 * - Model and thinking level management
 * - Compaction (manual and auto)
 * - Bash execution
 * - Session switching and branching
 *
 * Modes use this class and add their own I/O layer on top.
 */
import { readFileSync } from "node:fs";
import { basename, dirname } from "node:path";
import { runToolCall, } from "@earendil-works/pi-agent-core";
import { contentText, getCurrentSystemMessage, retryDelayMs } from "@earendil-works/pi-ai";
import { clampThinkingLevel, cleanupSessionResources, getSupportedThinkingLevels, isContextOverflow, isRecoverableLength, isRetryableAssistantError, modelsAreEqual, resetApiProviders, streamSimple, } from "@earendil-works/pi-ai/compat";
import { getThemeByName, theme } from "../modes/interactive/theme/theme.js";
import { stripFrontmatter } from "../utils/frontmatter.js";
import { processImage } from "../utils/image-process.js";
import { sleep } from "../utils/sleep.js";
import { normalizeToolResultImages } from "../utils/tool-result-images.js";
import { formatNoApiKeyFoundMessage, formatNoModelSelectedMessage } from "./auth-guidance.js";
import { executeBashWithOperations } from "./bash-executor.js";
import { generateBugReportSummary } from "./bug-report.js";
import { calculateContextTokens, collectEntriesForBranchSummary, compact, estimateContextTokens, estimateProjectedContextTokens, estimateTokens, generateBranchSummary, prepareCompaction, shouldCompact, } from "./compaction/index.js";
import { DEFAULT_THINKING_LEVEL, THINKING_LEVEL_OPTIONS } from "./defaults.js";
import { exportSessionToHtml } from "./export-html/index.js";
import { createToolHtmlRenderer } from "./export-html/tool-renderer.js";
import { ExtensionRunner, wrapRegisteredTools, } from "./extensions/index.js";
import { emitSessionShutdownEvent } from "./extensions/runner.js";
import { createToolNameMatcher, isMcpToolName } from "./mcp-servers.js";
import { convertToLlm } from "./messages.js";
import { ModelRegistry } from "./model-registry.js";
import { NestedToolCallRunner } from "./nested-tool-calls.js";
import { expandPromptTemplate } from "./prompt-templates.js";
import { exportSessionToJsonl } from "./session-export.js";
import { getLatestCompactionEntry, SessionManager, } from "./session-manager.js";
import { applyToolModifiers, DEFAULT_TOOL_NAMES, } from "./settings-manager.js";
import { BUILTIN_PATH_PREFIX, createSyntheticSourceInfo, isSyntheticPath } from "./source-info.js";
import { buildSystemPrompt, buildSystemPromptSections, diffSystemPromptSections, normalizeBuildSystemPromptOptions, } from "./system-prompt.js";
import { createLocalBashOperations } from "./tools/bash.js";
import { createAllToolDefinitions } from "./tools/index.js";
import { createToolDefinitionFromAgentTool } from "./tools/tool-definition-wrapper.js";
import { addUsageToTotals, combineUsage, createUsageTotals } from "./usage-totals.js";
import { findLatestResponse, getBranchSelection, getVirtualModelState, isVirtualModel, VIRTUAL_MODEL_STATE_ENTRY, } from "./virtual-models.js";
/**
 * Parse a skill block from message text.
 * Returns null if the text doesn't contain a skill block.
 */
export function parseSkillBlock(text) {
    const match = text.match(/^<skill name="([^"]+)" location="([^"]+)">\n([\s\S]*?)\n<\/skill>(?:\n\n([\s\S]+))?$/);
    if (!match)
        return null;
    return {
        name: match[1],
        location: match[2],
        content: match[3],
        userMessage: match[4]?.trim() || undefined,
    };
}
// ============================================================================
// Types
// ============================================================================
function withoutDeletedHeaders(headers) {
    return headers
        ? Object.fromEntries(Object.entr
… (47303 more characters in traces.json.gz)
```

## Turn 23

Thinking:

```
I'm wondering whether version 1.3.0 was published after the freeze, though I'm not sure. I'll grep the saved file for _tryExecuteExtensionCommand to check.


```

**grep** (completed)

```json
{
  "pattern": "_tryExecuteExtensionCommand",
  "path": "/session/home/.local/share/opencode/tool-output/tool_1eda7c7c3001oujbScRIzai8vq"
}
```

Output:

```
Found 2 matches
/session/home/.local/share/opencode/tool-output/tool_1eda7c7c3001oujbScRIzai8vq:
  Line 1612:             const handled = await this._tryExecuteExtensionCommand(text);

  Line 1669:     async _tryExecuteExtensionCommand(text) {

```

## Turn 24

**read** (completed)

```json
{
  "path": "/session/home/.local/share/opencode/tool-output/tool_1eda7c7c3001oujbScRIzai8vq",
  "offset": 1600,
  "limit": 110
}
```

Output:

```
Read file /session/home/.local/share/opencode/tool-output/tool_1eda7c7c3001oujbScRIzai8vq, lines 1600-1709
1600:      * @throws Error if no model selected or no API key available (when not streaming)
1601:      */
1602:     async prompt(text, options) {
1603:         if (this._isEmittingAgentSettled) {
1604:             this._deferredSettledActions.push(async () => await this.prompt(text, options));
1605:             return;
1606:         }
1607:         const expandPromptTemplates = options?.expandPromptTemplates ?? true;
1608:         const preflightResult = options?.preflightResult;
1609:         // Handle extension commands first (execute immediately, even during streaming)
1610:         // Extension commands manage their own LLM interaction via pi.sendMessage()
1611:         if (expandPromptTemplates && text.startsWith("/")) {
1612:             const handled = await this._tryExecuteExtensionCommand(text);
1613:             if (handled) {
1614:                 // Extension command executed, no prompt to send
1615:                 preflightResult?.("handled");
1616:                 return;
1617:             }
1618:         }
1619:         if (this._compactionAbortController !== undefined) {
1620:             throw new Error("Cannot submit a prompt while compaction is in progress. Wait for compaction to finish and retry.");
1621:         }
1622:         // Emit input event for extension interception (before skill/template expansion)
1623:         const processedInput = await this._runInputHandlers(text, options?.images, options?.source ?? "interactive", this.isStreaming ? options?.streamingBehavior : undefined);
1624:         if (!processedInput) {
1625:             preflightResult?.("handled");
1626:             return;
1627:         }
1628:         const { text: currentText, images: currentImages } = processedInput;
1629:         // Expand skill commands (/skill:name args) and prompt templates (/template args)
1630:         let expandedText = currentText;
1631:         if (expandPromptTemplates) {
1632:             expandedText = this._expandSkillCommand(expandedText);
1633:             expandedText = expandPromptTemplate(expandedText, [...this.promptTemplates]);
1634:         }
1635:         // If streaming, queue via steer() or followUp() based on option
1636:         if (this.isStreaming) {
1637:             if (!options?.streamingBehavior) {
1638:                 throw new Error("Agent is already processing. Specify streamingBehavior ('steer' or 'followUp') to queue the message.");
1639:             }
1640:             if (options.streamingBehavior === "followUp") {
1641:                 await this._queueFollowUp(expandedText, currentImages);
1642:             }
1643:             else {
1644:                 await this._queueSteer(expandedText, currentImages);
1645:             }
1646:             preflightResult?.("queued");
1647:             return;
1648:         }
1649:         // Validate model
1650:         if (!this.model) {
1651:             throw new Error(formatNoModelSelectedMessage());
1652:         }
1653:         const hasConfiguredAuth = this._modelRuntime.hasConfiguredAuth(this.model.provider) ||
1654:             (await this._modelRuntime.checkAuth(this.model.provider)) !== undefined;
1655:         if (!hasConfiguredAuth) {
1656:             const isOAuth = this._modelRuntime.isUsingOAuth(this.model.provider);
1657:             if (isOAuth) {
1658:                 throw new Error(`Authentication failed for "${this.model.provider}". ` +
1659:                     `Credentials may have expired or network is unavailable. ` +
1660:                     `Run '/login ${this.model.provider}' to re-authenticate.`);
1661:             }
1662:             throw new Error(formatNoApiKeyFoundMessage(this.model.provider));
1663:         }
1664:         await this._startRun({ messageType: "user", prompt: expandedText, images: currentImages }, () => preflightResult?.("started"));
1665:     }
1666:     /**
1667:      * Tr
… (2269 more characters in traces.json.gz)
```

## Turn 25

Thinking:

```
The Pi behavior is already confirmed from the external package and the published trace. The turn finishes as "completed," yet it holds an error item saying the resume command failed because Pi has no stopped turn to resume. The stopped run is no longer the latest executed run, so Resume is gone. I need to work out whether that refusal can actually be reached, given that the orchestrator only offers resume after a stop.

I'm checking whether a refusal can actually happen: a /compact stop after a completed prior turn would leave the last assistant message as "stop", so Pi refuses there. A stop during tool execution is less clear, since the abort may record as "toolUse" or "aborted" depending on the Pi version. A usage-limit failure, by contrast, is recorded with stopReason "error" and doesn't raise the question.

I'm weighing whether the completed run with its error item is really a defect: the refusal leaves nothing to resume, so losing Resume costs little, but the run reports success while doing nothing. The open question is whether a stop during tool execution would also trigger this, since that depends on whether Pi records it as "toolUse" or "aborted".

I'm checking whether a stopped /compact run, once Pi has already finished an earlier turn, leaves an aborted reply on the branch that resume could pick up. The aborted run would be reloaded from the session file after the process was terminated. I still need to confirm that path actually works before calling it a defect.

I'm weighing whether a stop during compaction, after an earlier turn was interrupted, would let Resume pick up the old aborted reply instead of the compaction itself. The PR's intent is that resume only continues the stopped turn, so answering the older request would be a mismatch, though the compacted run itself completes normally.

I'm checking whether resuming a stopped /compact run would pick up an older aborted reply from the branch. That would answer the earlier request rather than the compaction, so I'm treating it as a likely mismatch, with moderate severity. Whether it actually happens depends on how the orchestrator permits resume for compact runs, which I'm still confirming.

The stopped compaction is the open case here: if the orchestrator lets that run resume, Pi would pick up the earlier aborted reply from the branch and answer the old request. I'm still checking whether the orchestrator actually permits resume for compact runs.


```

I checked both candidates in the code and confirmed both.

**Candidate 20 (confirmed).** The new `/t3-resume` handler looks for the most recent assistant message on the branch. If its `stopReason` is `"aborted"` or `"error"`, it starts a run. It never checks that this message belongs to the run being resumed.
- **How it happens:** stopping a `/compact` run kills the Pi process (`stopRequested = true; … connection.terminate`), so nothing new gets recorded. The orchestrator still allows Resume on that compact run, because it only checks `source.status !== "interrupted"` and `latestExecutedRun(projection.runs)?.id !== source.id`.
- **Wrong result:** Resume then sends the model the older turn A's request, which the user had stopped and chosen not to resume, instead of the compaction they stopped.

**Candidate 21 (confirmed).**
- **Pi's behaviour:** I read Pi 1.3.0's `agent-session.js` on unpkg. The repo doesn't include Pi's source, so this is the one fact taken from outside it. `_tryExecuteExtensionCommand` catches any error a command throws, emits it as `extension_error` with path `command:t3-resume`, and `return true`, so the prompt is acknowledged as `"handled"`.
- **What the adapter does:** the resume prompt starts with `/`, so the turn is treated as command-only. `emitExtensionError` adds a failed error item but never sets `turn.failure`. `finalizeTurn` then reports the run as `"completed"`.
- **Easy trigger:** let a turn finish normally, run `/compact`, stop it, then press Resume. The handler finds a normal `"stop"` reply and throws "Pi has no stopped turn to resume." The user gets a successful run with only an error item, never `ProviderResumeUnsupportedError`. The stopped run is no longer the latest run, so Resume on it is refused from then on.

```json
{"verdicts": [{"candidate": 20, "verdict": "confirmed", "file": "packages/provider-pi/src/server/mcpExtensionSource.ts", "line": 319, "title": "Pi resume of a stopped prompt-less run (e.g. /compact) continues an older, abandoned aborted turn", "body": "Trigger: the user stops turn A (Pi records A's assistant reply with stopReason \"aborted\"), does not resume it, then sends /compact and stops it. Stopping a manual compaction terminates Pi (adapter.ts interruptTurn: `turn.manualCompactInFlight || nativeCompacting` -> `stopRequested = true; ... connection.terminate`), so no compaction entry or assistant message is written. The compact run is interrupted and is the latest executed run, so the orchestrator allows Resume (Orchestrator.ts only checks `source.status !== \"interrupted\"` / `latestExecutedRun(projection.runs)?.id !== source.id`). The provider turn was accepted, so ProviderTurnStartService calls `resumeTurn`, and the adapter sends `/t3-resume`. The handler takes `[...ctx.sessionManager.getBranch()].reverse().find((entry) => entry.type === \"message\" && entry.message.role === \"assistant\")`, which is A's aborted reply, accepts it because `stopReason` is \"aborted\", and calls `pi.sendMessage(..., { triggerTurn: true })`. Pi drops the aborted reply from the request, so the model answers A's old request. The resumed compaction never runs. Nothing ties the found assistant entry to the run being resumed.", "reason": "The stopped-turn check does not confirm the aborted reply belongs to the run being resumed, so resuming a stopped prompt-less run replays an older abandoned request."}, {"candidate": 21, "verdict": "confirmed", "file": "packages/provider-pi/src/server/mcpExtensionSource.ts", "line": 328, "title": "A refused Pi resume finishes as a completed run with only an error item", "body": "Trigger: a turn completes normally, then the user sends /compact and stops it (Pi is terminated and nothing is recorded), then presses Resume. The adapter sends `/t3-resume`. The handler sees stopReason \"stop\" and runs `throw new Error(\"Pi has no stopped turn to resume.\")`. Pi's AgentSession._tryExecuteExtensionCommand catches the error, calls `this._extensionRunner.emitError({ extensionPath: `command:${commandName}`, event: \"command\", ... })` and `return true`, so the prompt is acknowledged with preflight \"handled\". In adapter.ts the turn has `promptMayBeCommandOnly` set (the payload starts with \"/\") and no agent activity, so the settle probe calls finalizeTurn. emitExtensionError only emits a failed error item and never sets `turn.failure`, so finalizeTurn emits `status: interrupted ? \"interrupted\" : failure !== null ? \"failed\" : \"completed\"` and the result is \"completed\". The adapter never surfaces ProviderResumeUnsupportedError or any failure. The user's Resume shows as a successful run, and because the stopped run is no longer the latest executed run, any later Resume is refused.", "reason": "The refusal thrown by the extension command is swallowed by Pi's command error handling and only becomes an error item, so the T3 turn completes successfully."}]}
```
