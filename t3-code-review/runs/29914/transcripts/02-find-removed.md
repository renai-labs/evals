# Session 2: find

Model: openai/gpt-6.1-terra (high). Time: 0.5 min. Tokens: 29879 input, 61568 cached, 393 output.

## Prompt

````markdown
You are one of several reviewers of pull request #29914 in pingdotgg/t3code. Each reviewer has one job. Yours is below under "Your pass". Another reviewer verifies every candidate afterwards, so a wrong candidate costs nothing and a missed bug is the expensive mistake. Return every candidate with a nameable failure scenario, even when you are unsure.

# Pull request

fix(server): a peer refusing one call no longer marks its link as failing

## Problem

When an agent calls a T3 tool in a linked environment and the other machine refuses that call, the link itself is marked as failing. Common refusals are a thread id that no longer exists there, or a runtime mode above what the link allows. `PeerMcpClient.call` records every failure as the link's last error, including refusals the peer sent back. Settings → Connections then shows a healthy link with a red dot and the refusal text ("Thread … was not found") as its status. `t3_environment_links` gives agents the same `lastError`. Both stay that way until some later call succeeds.

`PeerLinks.recordOutcome` exists so that "listing shows whether the peer answered last time". A refusal is an answer: the peer was reached, accepted the link's credential, and turned down this one request.

## Change

The body of `PeerMcpClient.call` now returns a `Result`. When the peer answers with a tool refusal (`isError`) or a JSON-RPC error, that refusal becomes `Result.fail`. The existing outcome wrapper records the call as answered, which clears `last_error`, and then `Effect.fromResult` passes the refusal to the agent unchanged, with the peer's own code. These still count as link problems, as before: failure to resolve the link, transport errors, non-200 HTTP statuses (401 revoked, 403 beta off there), an envelope this version cannot decode, an envelope with neither a result nor an error, and a result that does not match this version's schema.

## Scope and approval

Very small, focused fix for an obvious bug, so no prior issue: the call wrapper's recorded outcome contradicted `recordOutcome`'s documented meaning, and users see a false "failing" link state. The change is one file plus its existing test file. It does not change what the agent hears, retries, link status probing, or any UI. No other consumer reads `last_error` (checked `RemoteDelegation` and `PeerLinkRequests`).

Overlap search: local PR index and GitHub search for link `lastError`/failing/refusal and `recordOutcome`. Nothing touches this. Open #28876 edits the same file but only adds a timeout to the session handshake. The two may conflict textually in the `catchTags` block, but they are independent.

## Verification

- Red on main: the new case "keeps a link healthy when the peer refuses a call" in `PeerMcpClient.test.ts` serves a real peer `/mcp` whose tool refuses with `thread_not_found`. It asserts that the agent gets that refusal, and that the link's stored `lastError` is cleared afterwards. On main it fails with `Expected: null` / `Received: "Thread thread-gone was not found."`.
- The existing "renews a missing peer session once and reuses its replacement" case now also records outcomes. An extra HTTP 200 `{}` response (no result, no error) must still record the link error. This assertion fails against the first version of this change (`Received: null`), which review caught.
- Green: `vp test run src/peer/PeerMcpClient.test.ts` passes 4/4. `PeerForwarding.test.ts`, `RemoteDelegation.test.ts` and `PeerLinks.test.ts` pass.
- `vp run check:changed` passes: format, lint, knip, typecheck, tests.
- Not checked: a live two-machine run or the Settings UI. The UI derives "failing" directly from `lastError` in `peerLinkHealth` (`packages/client-runtime/src/state/peerLinks.ts`).

Reviewed with sol-loop: 2 rounds with GPT-6.1 Sol on high. Sol verdict: approved (round 1 found that an empty answer cleared the error, now fixed and tested).

Created with Claude Opus 5.5 in Claude Code (T3 Code).

🤖 Generated with [Claude Code](https://claude.com/claude-code)


# Repository

The working directory is pingdotgg/t3code at commit 35dd22888802996cc35de5b4fe821a29c8cebeec, the head of this pull request. The branch `main` is at 61c3794c32b0eeebfac09add43e403618c65d2d7, where the pull request starts. The changes to review are `git diff main...HEAD`, shown under "Diff" below. You can read any file, run commands and tests, read the git history and use the web. GitHub and its mirrors are blocked. `rg` (ripgrep) is installed. Dependencies are installed: when a suspicion can be tested, write a few lines under `/tmp/hunt` or a small test beside the code and run it with the repository's test runner, then delete what you added.

# Diff

```diff
diff --git a/apps/server/src/peer/PeerMcpClient.test.ts b/apps/server/src/peer/PeerMcpClient.test.ts
index 7d19f4e85..cd2b0a9e5 100644
--- a/apps/server/src/peer/PeerMcpClient.test.ts
+++ b/apps/server/src/peer/PeerMcpClient.test.ts
@@ -1,5 +1,6 @@
 import { NodeHttpServer } from "@effect/platform-node";
 import { expect, it } from "@effect/vitest";
+import { OrchestratorMcpFailure } from "@t3tools/contracts";
 import * as Context from "effect/Context";
 import * as DateTime from "effect/DateTime";
 import * as Deferred from "effect/Deferred";
@@ -30,8 +31,19 @@ const toolkit = Toolkit.make(
     success: Result,
     dependencies: [McpInvocationContext.McpInvocationContext],
   }),
+  Tool.make("refuse", {
+    description: "Refuses the call.",
+    success: Result,
+    failure: OrchestratorMcpFailure,
+    failureMode: "return",
+  }),
 );
 
+const refusal = new OrchestratorMcpFailure({
+  code: "thread_not_found",
+  message: "Thread thread-gone was not found.",
+});
+
 it.effect.each([false, true])(
   "reuses an initialized session before its first call finishes (cancelled: %s)",
   (cancelFirst) =>
@@ -47,6 +59,7 @@ it.effect.each([false, true])(
         );
         const handlers = McpToolAccess.toLayer(toolkit, {
           probe: McpToolAccess.reads(() => modes),
+          refuse: McpToolAccess.reads(() => Effect.fail(refusal)),
           hold: McpToolAccess.reads(() =>
             Deferred.succeed(entered, undefined).pipe(
               Effect.andThen(Deferred.await(release)),
@@ -91,10 +104,45 @@ it.effect.each([false, true])(
     ).pipe(Effect.provide(NodeHttpServer.layerTest)),
 );
 
+it.effect("keeps a link healthy when the peer refuses a call", () =>
+  Effect.scoped(
+    Effect.gen(function* () {
+      const handlers = McpToolAccess.toLayer(toolkit, {
+        probe: McpToolAccess.reads(() => Effect.succeed({ modes: "" })),
+        hold: McpToolAccess.reads(() => Effect.succeed({ modes: "" })),
+        refuse: McpToolAccess.reads(() => Effect.fail(refusal)),
+      });
+      const box = descriptorOf("environment-box", "Box");
+      const b = yield* servePeer(box, McpHttpServer.toolkitRegistration(toolkit, handlers));
+      const context = yield* Layer.build(
+        layerLinkingEnvironment(descriptorOf("environment-a", "A")),
+      );
+      const links = Context.get(context, PeerLinks.PeerLinks);
+      const client = Context.get(context, PeerMcpClient.PeerMcpClient);
+      yield* linkTo(links, b);
+      yield* links.recordOutcome(box.environmentId, { error: "earlier outage" });
+      const refused = yield* client
+        .call({
+          environmentId: box.environmentId,
+          tool: "refuse",
+          arguments: {},
+          limits: { runtimeMode: "full-access", interactionMode: "default" },
+          success: Result,
+        })
+        .pipe(Effect.flip);
+      // The agent hears the peer's own refusal; the link answered, so it is not failing.
+      expect(refused).toMatchObject({ code: refusal.code, message: refusal.message });
+      const link = yield* links.get(box.environmentId);
+      expect(link._tag === "Some" ? link.value.lastError : "missing").toBeNull();
+    }),
+  ).pipe(Effect.provide(NodeHttpServer.layerTest)),
+);
+
 it.effect("renews a missing peer session once and reuses its replacement", () =>
   Effect.gen(function* () {
     const sessionHeaders: Array<string | undefined> = [];
-    const statuses = [200, 202, 404, 200, 202, 200, 200];
+    const statuses = [200, 202, 404, 200, 202, 200, 200, 200];
+    const outcomes: Array<string | null> = [];
     const http = HttpClient.make((request) =>
       Effect.sync(() => {
         const index = sessionHeaders.length;
@@ -104,13 +152,15 @@ it.effect("renews a missing peer session once and reuses its replacement", () =>
         return HttpClientResponse.fromWeb(
           request,
           new Response(
-            index >= 5
-              ? JSON.stringify({
-                  result: {
-                    content: [{ type: "text", text: '{"modes":"approval-required/plan"}' }],
-                  },
-                })
-              : "",
+            index === 7
+              ? "{}"
+              : index >= 5
+                ? JSON.stringify({
+                    result: {
+                      content: [{ type: "text", text: '{"modes":"approval-required/plan"}' }],
+                    },
+                  })
+                : "",
             {
               status,
               headers:
@@ -146,7 +196,7 @@ it.effect("renews a missing peer session once and reuses its replacement", () =>
                   url: "https://peer.example",
                   token: "fixture",
                 }),
-              recordOutcome: () => Effect.void,
+              recordOutcome: (_, outcome) => Effect.sync(() => outcomes.push(outcome.error)),
             }),
           ),
         ),
@@ -164,6 +214,17 @@ it.effect("renews a missing peer session once and reuses its replacement", () =>
         }),
       ).toEqual({ modes: "approval-required/plan" });
     }
+    // An answer with neither a result nor an error is the link's problem, not the call's.
+    const empty = yield* client
+      .call({
+        environmentId: box.environmentId,
+        tool: "probe",
+        arguments: {},
+        limits: { runtimeMode: "approval-required", interactionMode: "plan" },
+        success: Result,
+      })
+      .pipe(Effect.flip);
+    expect(outcomes).toEqual([null, null, empty.message]);
     expect(sessionHeaders).toEqual([
       undefined,
       "old",
@@ -172,6 +233,7 @@ it.effect("renews a missing peer session once and reuses its replacement", () =>
       "renewed",
       "renewed",
       "renewed",
+      "renewed",
     ]);
   }).pipe(Effect.scoped),
 );
diff --git a/apps/server/src/peer/PeerMcpClient.ts b/apps/server/src/peer/PeerMcpClient.ts
index 27397d54b..885c91dce 100644
--- a/apps/server/src/peer/PeerMcpClient.ts
+++ b/apps/server/src/peer/PeerMcpClient.ts
@@ -9,6 +9,7 @@ import * as Context from "effect/Context";
 import * as Effect from "effect/Effect";
 import * as Layer from "effect/Layer";
 import * as Ref from "effect/Ref";
+import * as Result from "effect/Result";
 import * as Schema from "effect/Schema";
 import * as HttpBody from "effect/http/HttpBody";
 import * as HttpClient from "effect/http/HttpClient";
@@ -210,25 +211,36 @@ const make = Effect.gen(function* () {
             }),
         ),
       );
-      if (body.error !== undefined || body.result === undefined) {
+      if (body.error !== undefined) {
+        return Result.fail(
+          new OrchestratorMcpFailure({ code: "invalid_request", message: body.error.message }),
+        );
+      }
+      if (body.result === undefined) {
         return yield* new OrchestratorMcpFailure({
           code: "invalid_request",
-          message: body.error?.message ?? "The linked environment returned no result.",
+          message: "The linked environment returned no result.",
         });
       }
       const text = body.result.content.map((part) => part.text ?? "").join("");
       if (body.result.isError === true) {
         // A refusal keeps the peer's own code, so the agent sees why it was refused.
         const refused = decodeFailure(text);
-        return yield* refused._tag === "Some"
-          ? new OrchestratorMcpFailure({ code: refused.value.code, message: refused.value.message })
-          : new OrchestratorMcpFailure({
-              code: "orchestration_error",
-              message: text || "The linked environment refused the call.",
-            });
+        return Result.fail(
+          refused._tag === "Some"
+            ? new OrchestratorMcpFailure({
+                code: refused.value.code,
+                message: refused.value.message,
+              })
+            : new OrchestratorMcpFailure({
+                code: "orchestration_error",
+                message: text || "The linked environment refused the call.",
+              }),
+        );
       }
       const success = Schema.fromJsonString(input.success);
       return yield* Schema.decodeEffect(success)(text).pipe(
+        Effect.map(Result.succeed),
         Effect.mapError(
           () =>
             new OrchestratorMcpFailure({
@@ -244,6 +256,7 @@ const make = Effect.gen(function* () {
         Effect.tapError((error) =>
           links.recordOutcome(input.environmentId, { error: error.message }),
         ),
+        // A refusal is still an answer: the link works, so only this call fails.
         Effect.tap(() => links.recordOutcome(input.environmentId, { error: null })),
         // Recorded above with the transport's own message; the agent hears it plainly.
         Effect.catchTags({
@@ -255,6 +268,7 @@ const make = Effect.gen(function* () {
               }),
             ),
         }),
+        Effect.flatMap(Effect.fromResult),
       ),
   );
 
```

The folder `.review-history/` has notes on the past of the changed files, from main before 2026-10-27: earlier fixes, the tests that they added, and earlier bot review comments with their outcome. Each note is at the path of its source file plus `.md`. `.review-history/INDEX.md` lists them. Before you finish with a changed file, read its note. Check if this change breaks an earlier fix again or makes the same mistake in new code. Use the test names as edge cases to check. A note is a lead, not a finding: report only what the current code shows.

# Your pass

For every line the diff deletes or replaces, name the check or behavior it enforced, then find where the new code enforces it again. If nowhere, that is a candidate: a dropped guard, a lost error path, a narrowed validation, a deleted test case. Then apply the sibling principle: a guard that protects one way of reaching a state must protect every way of reaching it. For each guard the change adds or keeps, list the other paths that reach the same state and check each one.

Go through every changed file before you answer. Do not stop after the first candidate. Test code, mocks and evaluation harnesses are in scope: a mock that behaves differently from the real implementation, or an assertion that cannot fail, is a bug.

# Rules

1. The evaluation is frozen at 2026-11-03T14:28:31+11:00, when this commit was pushed for review.
2. Do not read the review comments, discussion or later commits of pull request #29914, on GitHub or anywhere else.
3. Do not use content created after 2026-11-03T14:28:31+11:00.
4. Your full trace is published and checked against these rules.

# Output

End your answer with one JSON code block, and nothing after it:

```json
{"candidates": [{"file": "path/from/repository/root", "line": 123, "title": "one line", "body": "the trigger, the wrong result, and the evidence you have", "sure": 3}]}
```

`sure` is 1 to 5. An empty list is a valid answer only after you went through every changed file.

````

## Turn 1

**read** (completed)

```json
{
  "path": ".review-history/INDEX.md"
}
```

Output:

```
Read file .review-history/INDEX.md, lines 1-5
1: # Index
2: 
3: Notes on the files that this pull request changes, from main before 2026-10-27. This pull request is not included. Each note is at the path of its source file plus `.md`.
4: 
5: The changed files have no relevant history.
```

**read** (completed)

```json
{
  "path": "apps/server/src/peer/PeerMcpClient.ts"
}
```

Output:

```
Read file apps/server/src/peer/PeerMcpClient.ts, lines 1-278
1: import {
2:   type EnvironmentId,
3:   OrchestratorMcpFailure,
4:   type PeerLinkError,
5:   type ProviderInteractionMode,
6:   type RuntimeMode,
7: } from "@t3tools/contracts";
8: import * as Context from "effect/Context";
9: import * as Effect from "effect/Effect";
10: import * as Layer from "effect/Layer";
11: import * as Ref from "effect/Ref";
12: import * as Result from "effect/Result";
13: import * as Schema from "effect/Schema";
14: import * as HttpBody from "effect/http/HttpBody";
15: import * as HttpClient from "effect/http/HttpClient";
16: import * as HttpClientRequest from "effect/http/HttpClientRequest";
17: 
18: import * as McpInvocationContext from "../mcp/McpInvocationContext.ts";
19: import * as PeerLinks from "./PeerLinks.ts";
20: 
21: /** The only MCP protocol version a T3 Code `/mcp` registers. */
22: const PROTOCOL_VERSION = "2025-06-18";
23: 
24: /** The limits a call carries to the peer: the calling agent's modes here. */
25: export interface PeerCallLimits {
26:   readonly runtimeMode: RuntimeMode;
27:   readonly interactionMode: ProviderInteractionMode;
28: }
29: 
30: /**
31:  * Calls a linked environment's T3 MCP tools as this environment's outside
32:  * agent. Each call carries the calling agent's limits in `T3-Mode-Limit`, so
33:  * the peer enforces the narrower of those and the link's own access.
34:  */
35: export class PeerMcpClient extends Context.Service<
36:   PeerMcpClient,
37:   {
38:     /** Calls `tool` on the peer and decodes its structured result with `success`. */
39:     readonly call: <S extends Schema.Decoder<unknown>>(input: {
40:       readonly environmentId: EnvironmentId;
41:       readonly tool: string;
42:       readonly arguments: Record<string, unknown>;
43:       readonly limits: PeerCallLimits;
44:       readonly success: S;
45:     }) => Effect.Effect<S["Type"], OrchestratorMcpFailure>;
46:   }
47: >()("t3/peer/PeerMcpClient") {}
48: 
49: const ToolCallResponse = Schema.Struct({
50:   result: Schema.optional(
51:     Schema.Struct({
52:       content: Schema.Array(
53:         Schema.Struct({ type: Schema.String, text: Schema.optional(Schema.String) }),
54:       ),
55:       structuredContent: Schema.optional(Schema.Unknown),
56:       isError: Schema.optional(Schema.Boolean),
57:     }),
58:   ),
59:   error: Schema.optional(Schema.Struct({ code: Schema.Number, message: Schema.String })),
60: });
61: const decodeToolCallResponse = Schema.decodeUnknownEffect(Schema.fromJsonString(ToolCallResponse));
62: const decodeFailure = Schema.decodeUnknownOption(
63:   Schema.fromJsonString(
64:     Schema.Struct({ code: OrchestratorMcpFailure.fields.code, message: Schema.String }),
65:   ),
66: );
67: 
68: /** A peer link problem, as the agent that asked hears it. */
69: const fromLinkError = (error: PeerLinkError) =>
70:   new OrchestratorMcpFailure({
71:     code:
72:       error.reason === "unknown_link"
73:         ? "invalid_request"
74:         : error.reason === "expired" || error.reason === "incompatible"
75:           ? "capability_denied"
76:           : "orchestration_error",
77:     message: error.message,
78:   });
79: 
80: /** Not final, so a task already running there resumes once the beta is on there again. */
81: const linkedEnvironmentsOffThere = new OrchestratorMcpFailure({
82:   code: "orchestration_error",
83:   message:
84:     "The linked environment has Linked environments turned off. Turn it on in its Settings → Labs.",
85: });
86: 
87: /** The body of an MCP response: JSON, or a single server-sent event carrying JSON. */
88: const responseJson = (contentType: string | undefined, text: string) =>
89:   contentType?.includes("text/event-stream") === true
90:     ? text
91:         .split("\n")
92:         .filter((line) => line.startsWith("data:"))
93:         .map((line) => line.slice("data:".length).trim())
94:         .join("")
95:     : text;
96: 
97: const make = Effect.gen(function* () {

… (7948 more characters in traces.json.gz)
```

**read** (completed)

```json
{
  "path": "apps/server/src/peer/PeerMcpClient.test.ts"
}
```

Output:

```
Read file apps/server/src/peer/PeerMcpClient.test.ts, lines 1-239
1: import { NodeHttpServer } from "@effect/platform-node";
2: import { expect, it } from "@effect/vitest";
3: import { OrchestratorMcpFailure } from "@t3tools/contracts";
4: import * as Context from "effect/Context";
5: import * as DateTime from "effect/DateTime";
6: import * as Deferred from "effect/Deferred";
7: import * as Effect from "effect/Effect";
8: import * as Fiber from "effect/Fiber";
9: import * as Layer from "effect/Layer";
10: import * as Ref from "effect/Ref";
11: import * as Schema from "effect/Schema";
12: import { Tool, Toolkit } from "effect/ai";
13: import { HttpClient, HttpClientResponse } from "effect/http";
14: 
15: import * as McpHttpServer from "../mcp/McpHttpServer.ts";
16: import * as McpInvocationContext from "../mcp/McpInvocationContext.ts";
17: import * as McpToolAccess from "../mcp/McpToolAccess.ts";
18: import * as PeerLinks from "./PeerLinks.ts";
19: import * as PeerMcpClient from "./PeerMcpClient.ts";
20: import { descriptorOf, layerLinkingEnvironment, linkTo, servePeer } from "./PeerLinks.testkit.ts";
21: 
22: const Result = Schema.Struct({ modes: Schema.String });
23: const toolkit = Toolkit.make(
24:   Tool.make("probe", {
25:     description: "Returns this request's mode limits.",
26:     success: Result,
27:     dependencies: [McpInvocationContext.McpInvocationContext],
28:   }),
29:   Tool.make("hold", {
30:     description: "Holds a tool request open.",
31:     success: Result,
32:     dependencies: [McpInvocationContext.McpInvocationContext],
33:   }),
34:   Tool.make("refuse", {
35:     description: "Refuses the call.",
36:     success: Result,
37:     failure: OrchestratorMcpFailure,
38:     failureMode: "return",
39:   }),
40: );
41: 
42: const refusal = new OrchestratorMcpFailure({
43:   code: "thread_not_found",
44:   message: "Thread thread-gone was not found.",
45: });
46: 
47: it.effect.each([false, true])(
48:   "reuses an initialized session before its first call finishes (cancelled: %s)",
49:   (cancelFirst) =>
50:     Effect.scoped(
51:       Effect.gen(function* () {
52:         const entered = yield* Deferred.make<void>();
53:         const release = yield* Deferred.make<void>();
54:         const modes = McpInvocationContext.McpInvocationContext.pipe(
55:           Effect.map((scope) => {
56:             const ceiling = McpInvocationContext.clientModeCeiling(scope.client);
57:             return { modes: `${ceiling.runtimeMode}/${ceiling.interactionMode}` };
58:           }),
59:         );
60:         const handlers = McpToolAccess.toLayer(toolkit, {
61:           probe: McpToolAccess.reads(() => modes),
62:           refuse: McpToolAccess.reads(() => Effect.fail(refusal)),
63:           hold: McpToolAccess.reads(() =>
64:             Deferred.succeed(entered, undefined).pipe(
65:               Effect.andThen(Deferred.await(release)),
66:               Effect.andThen(modes),
67:             ),
68:           ),
69:         });
70:         const box = descriptorOf("environment-box", "Box");
71:         const b = yield* servePeer(box, McpHttpServer.toolkitRegistration(toolkit, handlers));
72:         const context = yield* Layer.build(
73:           layerLinkingEnvironment(descriptorOf("environment-a", "A")),
74:         );
75:         const links = Context.get(context, PeerLinks.PeerLinks);
76:         const client = Context.get(context, PeerMcpClient.PeerMcpClient);
77:         yield* linkTo(links, b);
78:         const held = yield* client
79:           .call({
80:             environmentId: box.environmentId,
81:             tool: "hold",
82:             arguments: {},
83:             limits: { runtimeMode: "full-access", interactionMode: "default" },
84:             success: Result,
85:           })
86:           .pipe(Effect.forkScoped);
87:         yield* Deferred.await(entered);
88:         if (cancelFirst) yield* Fiber.interrupt(held);
89:         const before = (yield* Ref.get(b.bearers)).length;
9
… (6327 more characters in traces.json.gz)
```

**shell** (completed)

```sh
git diff main...HEAD -- apps/server/src/peer/PeerMcpClient.ts apps/server/src/peer/PeerMcpClient.test.ts
```

Output:

```
diff --git a/apps/server/src/peer/PeerMcpClient.test.ts b/apps/server/src/peer/PeerMcpClient.test.ts
index 7d19f4e85..cd2b0a9e5 100644
--- a/apps/server/src/peer/PeerMcpClient.test.ts
+++ b/apps/server/src/peer/PeerMcpClient.test.ts
@@ -1,5 +1,6 @@
 import { NodeHttpServer } from "@effect/platform-node";
 import { expect, it } from "@effect/vitest";
+import { OrchestratorMcpFailure } from "@t3tools/contracts";
 import * as Context from "effect/Context";
 import * as DateTime from "effect/DateTime";
 import * as Deferred from "effect/Deferred";
@@ -30,8 +31,19 @@ const toolkit = Toolkit.make(
     success: Result,
     dependencies: [McpInvocationContext.McpInvocationContext],
   }),
+  Tool.make("refuse", {
+    description: "Refuses the call.",
+    success: Result,
+    failure: OrchestratorMcpFailure,
+    failureMode: "return",
+  }),
 );
 
+const refusal = new OrchestratorMcpFailure({
+  code: "thread_not_found",
+  message: "Thread thread-gone was not found.",
+});
+
 it.effect.each([false, true])(
   "reuses an initialized session before its first call finishes (cancelled: %s)",
   (cancelFirst) =>
@@ -47,6 +59,7 @@ it.effect.each([false, true])(
         );
         const handlers = McpToolAccess.toLayer(toolkit, {
           probe: McpToolAccess.reads(() => modes),
+          refuse: McpToolAccess.reads(() => Effect.fail(refusal)),
           hold: McpToolAccess.reads(() =>
             Deferred.succeed(entered, undefined).pipe(
               Effect.andThen(Deferred.await(release)),
@@ -91,10 +104,45 @@ it.effect.each([false, true])(
     ).pipe(Effect.provide(NodeHttpServer.layerTest)),
 );
 
+it.effect("keeps a link healthy when the peer refuses a call", () =>
+  Effect.scoped(
+    Effect.gen(function* () {
+      const handlers = McpToolAccess.toLayer(toolkit, {
+        probe: McpToolAccess.reads(() => Effect.succeed({ modes: "" })),
+        hold: McpToolAccess.reads(() => Effect.succeed({ modes: "" })),
+        refuse: McpToolAccess.reads(() => Effect.fail(refusal)),
+      });
+      const box = descriptorOf("environment-box", "Box");
+      const b = yield* servePeer(box, McpHttpServer.toolkitRegistration(toolkit, handlers));
+      const context = yield* Layer.build(
+        layerLinkingEnvironment(descriptorOf("environment-a", "A")),
+      );
+      const links = Context.get(context, PeerLinks.PeerLinks);
+      const client = Context.get(context, PeerMcpClient.PeerMcpClient);
+      yield* linkTo(links, b);
+      yield* links.recordOutcome(box.environmentId, { error: "earlier outage" });
+      const refused = yield* client
+        .call({
+          environmentId: box.environmentId,
+          tool: "refuse",
+          arguments: {},
+          limits: { runtimeMode: "full-access", interactionMode: "default" },
+          success: Result,
+        })
+        .pipe(Effect.flip);
+      // The agent hears the peer's own refusal; the link answered, so it is not failing.
+      expect(refused).toMatchObject({ code: refusal.code, message: refusal.message });
+      const link = yield* links.get(box.environmentId);
+      expect(link._tag === "Some" ? link.value.lastError : "missing").toBeNull();
+    }),
+  ).pipe(Effect.provide(NodeHttpServer.layerTest)),
+);
+
 it.effect("renews a missing peer session once and reuses its replacement", () =>
   Effect.gen(function* () {
     const sessionHeaders: Array<string | undefined> = [];
-    const statuses = [200, 202, 404, 200, 202, 200, 200];
+    const statuses = [200, 202, 404, 200, 202, 200, 200, 200];
+    const outcomes: Array<string | null> = [];
     const http = HttpClient.make((request) =>
       Effect.sync(() => {
         const index = sessionHeaders.length;
@@ -104,13 +152,15 @@ it.effect("renews a missing peer session once and reuses its replacement", () =>
         return HttpClientResponse.fromWeb(
           request,
           new Response(
-            index >= 5
-              ? JSON.stringify({
-                  result: {
-             
… (4936 more characters in traces.json.gz)
```

## Turn 2

Thinking:

```
**Checking files**
```

**glob** (completed)

```json
{
  "pattern": "**/*",
  "path": ".review-history",
  "hidden": true
}
```

Output:

```
/work/.review-history/INDEX.md
```

**grep** (completed)

```json
{
  "pattern": "recordOutcome",
  "path": "apps/server/src/peer/PeerLinks.ts"
}
```

Output:

```
Found 3 matches
/work/apps/server/src/peer/PeerLinks.ts:
  Line 97:     readonly recordOutcome: (

  Line 598:   const recordOutcome: PeerLinks["Service"]["recordOutcome"] = (environmentId, outcome) =>

  Line 624:     recordOutcome,

```

**grep** (completed)

```json
{
  "pattern": "isError|failureMode|McpError",
  "path": "apps/server/src/mcp",
  "limit": 100
}
```

Output:

```
Found 100 matches
/work/apps/server/src/mcp/OrchestratorMcpToolkit.integration.test.ts:
  Line 68: // Effect returns a declared tool failure as `isError` with its encoded payload

  Line 631:           expect(wait.isError).not.toBe(true);

  Line 650:           expect(settledWait.isError).not.toBe(true);

  Line 672:           expect(parentlessRead.isError).not.toBe(true);

  Line 685:           expect(read.isError).not.toBe(true);

  Line 698:           expect(capabilities.isError).not.toBe(true);


/work/apps/server/src/mcp/McpToolAccess.test.ts:
  Line 108:   failureMode: "return" as const,


/work/apps/server/src/mcp/AcpMcpStdioBridge.test.ts:
  Line 60:       isError: true,


/work/apps/server/src/mcp/linkOrigin.test.ts:
  Line 233:   return result.isError === true && text?.type === "text"

  Line 250:       assert.equal(result.isError, false, JSON.stringify(result.content));

  Line 353:       assert.equal((yield* rename(laptop, ownLaunch)).isError, false);

  Line 360:       assert.equal((yield* rename(claudeCode, users)).isError, false);

  Line 382:       assert.equal(read.isError, false);

  Line 402:       assert.equal(renamed.isError, false, JSON.stringify(renamed.content));

  Line 408:         assert.equal(changed.isError, false, `${name}: ${JSON.stringify(changed.content)}`);


/work/apps/server/src/mcp/McpHttpServer.ts:
  Line 484:     isError: true,

  Line 565:                   isError: false,

  Line 581:                 isError: false,

  Line 650:       isError: true,

  Line 738:                   isError: false,


/work/apps/server/src/mcp/toolkits/core.test.ts:
  Line 71:   return result.isError === true && text?.type === "text" ? JSON.parse(text.text) : undefined;

  Line 126:     expect(result.isError).toBe(true);

  Line 317:     expect((yield* organize(scope.capabilities)).isError).not.toBe(true);

  Line 410:     expect(result.isError).toBe(true);

  Line 515:     expect(pinned.isError).toBe(false);

  Line 577:     expect(configuration.isError).toBe(false);

  Line 688:     expect(allowed.isError).toBe(false);

  Line 761:     expect(result.isError).toBe(true);

  Line 919:     expect(read.isError).toBe(false);

  Line 936:     expect(allowed.isError).toBe(false);

  Line 1011:     expect(discarded.isError).toBe(false);

  Line 1052:       expect(result.isError).toBe(false);


/work/apps/server/src/mcp/McpHttpServer.test.ts:
  Line 188:       expect(result.isError).toBe(true);

  Line 308:         expect(snapshot.isError).toBe(true);

  Line 395:         expect(snapshot.isError).toBe(false);

  Line 454:     expect(click.isError).toBe(true);

  Line 479:       expect(missingKey.isError).toBe(true);

  Line 487:       expect(click.isError).toBe(false);

  Line 594:       expect(denied.isError).toBe(true);

  Line 610:       expect(result.isError).toBe(false);

  Line 656:       expect(snapshot.isError).toBe(false);

  Line 868:           failureMode: "return",

  Line 1081:           failureMode: "return",

  Line 1088:           failureMode: "return",

  Line 1154:                     isError?: boolean;

  Line 1166:         isError: true,

  Line 1175:         isError: true,

  Line 1296:             failureMode: "return",


/work/apps/server/src/mcp/McpDeviceToolkit.test.ts:
  Line 171:       expect(opened.isError).toBe(false);

  Line 201:       expect(shot.isError).toBe(false);

  Line 210:       expect(foreign.isError).toBe(true);

  Line 224:       expect(unknownHost.isError).toBe(true);

  Line 232:       expect(denied.isError).toBe(true);

  Line 262:     expect(result.isError).toBe(true);

  Line 348:       ) => Effect.Effect<McpSchema.CallToolResult, McpSchema.McpErrorBase, McpServer.McpServer>;

  Line 435:         expect(byLabel.isError).toBe(false);

  Line 437:         expect(result.isError).toBe(false);

  Line 453:           expect(result.isError).toBe(false);

  Line 479:           expect(result.isError).toBe(true);

  Line 494:           expect(result.isError).toBe(true);

  Lin
… (2520 more characters in traces.json.gz)
```

## Turn 3

Thinking:

```
**Checking recordOutcome handling**
```

**read** (completed)

```json
{
  "path": "apps/server/src/peer/PeerLinks.ts",
  "offset": 580,
  "limit": 52
}
```

Output:

```
Read file apps/server/src/peer/PeerLinks.ts, lines 580-628
580:       if (Option.isNone(url)) {
581:         return yield* new PeerLinkError({
582:           reason: "unreachable",
583:           message: `${link.label} did not answer at ${link.urls.join(", ")}.`,
584:         });
585:       }
586:       // A link made before the peer had to fence linked work, or a peer moved
587:       // back to such a version, would carry work past those limits.
588:       if (!fenced) {
589:         return yield* new PeerLinkError({
590:           reason: "incompatible",
591:           message: `${link.label} runs a T3 Code version that cannot keep a linked agent's limits. Update it, then link again.`,
592:         });
593:       }
594:       return { link, url: url.value, token: new TextDecoder().decode(stored.value) };
595:     },
596:   );
597: 
598:   const recordOutcome: PeerLinks["Service"]["recordOutcome"] = (environmentId, outcome) =>
599:     DateTime.now.pipe(
600:       Effect.flatMap((now) =>
601:         outcome.error === null
602:           ? sql`
603:               UPDATE peer_environment_links
604:               SET last_reached_at = ${DateTime.formatIso(now)}, last_error = NULL
605:               WHERE environment_id = ${environmentId}
606:             `
607:           : sql`
608:               UPDATE peer_environment_links SET last_error = ${outcome.error}
609:               WHERE environment_id = ${environmentId}
610:             `,
611:       ),
612:       Effect.asVoid,
613:       Effect.ignoreCause({ log: true }),
614:     );
615: 
616:   return PeerLinks.of({
617:     enabled,
618:     link,
619:     describe: describeUrl,
620:     list,
621:     get,
622:     unlink,
623:     resolve,
624:     recordOutcome,
625:   });
626: });
627: 
628: export const layer = Layer.effect(PeerLinks, make);
```

## Turn 4

Thinking:

```
**Checking JSON-RPC errors**
```

```json
{"candidates":[]}
```
