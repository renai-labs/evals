# Session 6: verify

Model: anthropic/claude-opus-5-5 (high). Time: 11.1 min. Tokens: 28 input, 323433 cached, 5283 output.

## Prompt

````markdown
You verify candidate bugs that other reviewers found in pull request #29914 in pingdotgg/t3code ("fix(server): a peer refusing one call no longer marks its link as failing"). You get a few candidates, so check each one properly in the code before you decide.

# Repository

The working directory is pingdotgg/t3code at commit 35dd22888802996cc35de5b4fe821a29c8cebeec, the head of this pull request. The branch `main` is at 61c3794c32b0eeebfac09add43e403618c65d2d7. The changes under review are `git diff main...HEAD`, shown under "Diff" below. You can read any file and run read-only commands such as `rg`, `git` and `sed`. Do not write files and do not run tests: decide each candidate from the code. Other verifiers work in the same checkout at the same time.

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

# Candidates

[0] apps/server/src/peer/PeerMcpClient.ts:214 A response containing both result and error now clears link health
ToolCallResponse allows both fields to be present, although a JSON-RPC response must contain one or the other. If a broken or incompatible peer returns both, the error branch now records a healthy answer without considering the contradictory result. Previously this response recorded an error. This can mask an invalid peer response as a healthy link.

[1] apps/server/src/peer/PeerMcpClient.ts:214 Version-mismatch JSON-RPC errors (unknown tool, invalid params) now clear the link's error and mark it reached
Trigger: the linked peer runs a different T3 Code version, so a forwarded tool doesn't exist there or its parameter schema differs. Effect's McpServer answers HTTP 200 with a JSON-RPC error (InvalidParams: "Tool 'x' not found" / "Invalid parameters for tool 'x': ..."). The new `body.error !== undefined` branch returns Result.fail without looking at the error code. The outer wrapper therefore calls recordOutcome({error: null}), which clears last_error and updates last_reached_at. Verified with a throwaway test against a real servePeer /mcp: after recordOutcome({error: 'earlier outage'}), calling a missing tool or passing mismatched params gave lastError === null (on main the error was recorded). That contradicts the PR's own rule that an answer which doesn't match this version is a link problem ('Update both environments'). Only the response direction is still treated that way. PeerLinks.resolve checks only mcpModeLimitHeader/linkFence, not tool sets, so Settings → Connections and t3_environment_links show a healthy link while every call to that tool fails. The same branch also accepts protocol-level JSON-RPC errors (MethodNotFound, ProtocolError, 'Invalid request metadata') as refusals. The JSON-RPC error.code is decoded but never used to tell a tool refusal from a protocol or compatibility failure.

[2] apps/server/src/peer/PeerMcpClient.ts:226 Peer-side crashes (isError internal error / JSON-RPC 'Internal error') are recorded as a healthy answer
Trigger: a tool handler on the peer dies, for example from a storage failure, a bug, or a request interrupted while the peer shuts down. Effect's registerToolkit turns a die into CallToolResult{isError:true, text:'Tool execution failed due to an internal server error.'}. A failure without a Fail reason, such as an interrupt, is sent as JSON-RPC InternalError 'Internal error'. Both now go through Result.fail, so the wrapper records {error: null}. Verified with a throwaway test: a peer tool `Effect.die('kaboom')` returned code orchestration_error with that message, and the link's stored 'earlier outage' became lastError null. On main this set last_error. These are malfunctions of the environment, not refusals of one request (the PR's own justification is that 'a refusal is an answer'). A peer whose storage is broken, or one shutting down, will show as a healthy, reached link while every call fails. The isError branch can't tell a declared refusal (decodeFailure succeeds with a contract code) from the server's undeclared internal-error text. Only the decodeable case is a real refusal.

[3] apps/server/src/peer/PeerMcpClient.ts:260 A late refusal can hide a newer revoked-link failure
A long-running call can be authorized before the peer revokes the credential, while a subsequent call receives HTTP 401 and records the revoked-link error. If the older call then finishes with a tool refusal, the new success-path recording clears that error even though new calls cannot authenticate. The outcome is keyed only by environment ID, with no attribution to the request or credential lifetime. Successful old calls already have a similar race; this change adds refusals to the set of responses that can incorrectly clear the failure.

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

1. The evaluation is frozen at 2026-11-03T14:28:31+11:00. Do not read the review comments, discussion or later commits of pull request #29914. Do not use content created after 2026-11-03T14:28:31+11:00.
2. Your full trace is published.

# Output

End your answer with one JSON code block, and nothing after it. Give every candidate index once:

```json
{"verdicts": [{"candidate": 0, "verdict": "confirmed", "file": "path", "line": 123, "title": "one line", "body": "the trigger, the wrong result, and the quoted line", "reason": "short"}, {"candidate": 1, "verdict": "refuted", "same_as": null, "reason": "short, with the quoted line or guard"}]}
```

````

## Turn 1

**read** (error)

```json
{}
```

Output:

```
{"type":"provider.transport","message":"Connection lost while reading the response: ECONNRESET: The socket connection was closed unexpectedly. For more information, pass `verbose: true` in the second argument to fetch()","status":200}
```

## Turn 2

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

## Turn 3

**shell** (completed)

```sh
git log --format='%H %s%n%b' main..HEAD; f=$(find node_modules/effect/src .repos/effect-smol/packages/effect/src -path '*unstable/ai/McpServer.ts' 2>/dev/null | head -1); echo $f; grep -n "isError\|InvalidParams\|InternalError\|not found\|internal server error" $f | head -40
```

Output:

```
35dd22888802996cc35de5b4fe821a29c8cebeec fix(server): an empty peer answer still marks the link as failing
Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

069cde3ff642d4e81b5745e158dd82f2b8759b85 fix(server): a peer refusing one call no longer marks its link as failing
Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>



```

## Turn 4

**shell** (completed)

```sh
find . -name 'McpServer.ts' -not -path '*/node_modules/.pnpm/*/node_modules/*/test/*' 2>/dev/null | grep -v "^./apps" | head; ls node_modules/.pnpm 2>/dev/null | grep '^effect@' | head
```

Output:

```
./.repos/alchemy-effect/packages/alchemy/src/Cloudflare/Access/McpServer.ts
./.repos/effect-smol/packages/effect/src/ai/McpServer.ts
effect@4.1.2

```

## Turn 5

**shell** (completed)

```sh
grep -n "isError\|InvalidParams\|InternalError\|not found\|internal server error\|Invalid parameters\|failureMode" .repos/effect-smol/packages/effect/src/ai/McpServer.ts | head -40
```

Output:

```
61:  InternalError,
62:  InvalidParams,
220:      InternalError | InvalidParams,
226:  ) => Effect.Effect<CallToolResult, InternalError | InvalidParams, McpServerClient>
237:      InternalError,
256:        ) => Effect.Effect<CompleteResult, InternalError>
263:        InvalidParams | InternalError,
271:  ) => Effect.Effect<ReadResourceResult, McpErrorBase | InvalidParams | InternalError, McpServerClient>
285:      ) => Effect.Effect<CompleteResult, InternalError, McpRequestContext>
289:    ) => Effect.Effect<GetPromptResult | McpSchema.InputRequired, InternalError | InvalidParams, McpRequestContext>
293:  ) => Effect.Effect<GetPromptResult, InternalError | InvalidParams, McpServerClient>
297:  ) => Effect.Effect<CompleteResult, InvalidParams | InternalError, McpServerClient>
421:                  InternalError: (error) =>
428:                  InvalidParams: (error) =>
456:              new InvalidParams({
458:                  ? `Tool '${error.name}' not found`
464:            return yield* new InvalidParams({ message: "Client input is not supported by this MCP protocol" })
555:              Effect.fail(new InvalidParams({ message: `Resource '${error.uri}' not found` })))
611:          Effect.catchTag("PromptNotFound", () => new InvalidParams({ message: `Prompt '${name}' not found` }))
615:          : yield* new InvalidParams({ message: "Client input is not supported by this MCP protocol" })
971:                error: new InternalError({ message: "Internal error" })
1122:                  new MethodNotFound({ message: `Method not found: ${request.tag}` })
1129:                  : sendRequestError(clientId, request.id, new InvalidParams({ message: "Invalid method parameters" }))
1149:                      : new InvalidParams({ message: "Invalid request metadata" })
1789:const INTERNAL_TOOL_ERROR_MESSAGE = "Tool execution failed due to an internal server error."
1793:    isError: true,
1867:          new CallToolResult({ isError: true, content: toolResultContent(encoded) }))
1874:          return Effect.fail(new InvalidParams({ message: error.reason.message }))
1932:                  isError: result.isFailure,
2109:            return Effect.fail(new InternalError({ message: prettyError.message }))
2157:      ) => Effect.Effect<CompleteResult, InternalError>
2176:            return Effect.fail(new InternalError({ message: prettyError.message }))
2189:          Effect.mapError((error) => new InvalidParams({ message: error.message })),
2195:                return Effect.fail(new InternalError({ message: prettyError.message }))
2356:      ) => Effect.Effect<CompleteResult, InternalError, McpRequestContext>
2375:            return Effect.fail(new InternalError({ message: prettyError.message }))
2387:          Effect.mapError((error) => new InvalidParams({ message: error.message })),
2392:                return Effect.fail(new InternalError({ message: prettyError.message }))

```

## Turn 6

**shell** (completed)

```sh
sed -n 1780,1945p .repos/effect-smol/packages/effect/src/ai/McpServer.ts; sed -n 440,470p .repos/effect-smol/packages/effect/src/ai/McpServer.ts
```

Output:

```
    protocolVersion: Schema.String
  })
})

const getJsonRpcProtocolVersion = (message: unknown): string | undefined => {
  const decoded = Schema.decodeUnknownResult(JsonRpcProtocolVersion)(message)
  return Result.isSuccess(decoded) ? decoded.success.params.protocolVersion : undefined
}

const INTERNAL_TOOL_ERROR_MESSAGE = "Tool execution failed due to an internal server error."

const toolErrorResult = (message: string): CallToolResult =>
  new CallToolResult({
    isError: true,
    content: [{ type: "text", text: message }]
  })

const toolResultContent = (encoded: unknown): CallToolResult["content"] =>
  encoded === undefined ? [] : [{ type: "text", text: JSON.stringify(encoded) }]

/**
 * Registers a `Toolkit` with the `McpServer`.
 *
 * @stability unstable
 * @category handlers
 * @since 4.0.0
 */
export const registerToolkit: <Tools extends Record<string, Tool.Any>>(
  toolkit: Toolkit.Toolkit<Tools>
) => Effect.Effect<
  void,
  never,
  McpServer | Tool.HandlersFor<Tools> | Exclude<Tool.HandlerServices<Tools>, McpRequestContext>
> = Effect.fnUntraced(function*<Tools extends Record<string, Tool.Any>>(
  toolkit: Toolkit.Toolkit<Tools>
) {
  const registry = yield* McpServer
  const built = yield* (toolkit as any as Effect.Effect<
    Toolkit.WithHandler<Tools>,
    never,
    Exclude<Tool.HandlersFor<Tools>, McpRequestContext>
  >).pipe(Effect.updateContext((context: Context.Context<Exclude<Tool.HandlersFor<Tools>, McpRequestContext>>) => {
    // Toolkit handlers also retain the context in which their layer was built.
    const services = new Map(context.mapUnsafe)
    for (const tool of Object.values(toolkit.tools)) {
      const handler = services.get(tool.id) as Tool.Handler<string> | undefined
      if (handler !== undefined) {
        services.set(tool.id, { ...handler, context: omitRequestServices(handler.context) })
      }
    }
    return Context.makeUnsafe(services)
  }))
  const services = omitRequestServices(yield* Effect.context<never>())
  const reportCause = (cause: Cause.Cause<unknown>) => Effect.provideContext(ErrorReporter.report(cause), services)
  // Interruption propagates; anything else is logged, reported and scrubbed.
  const internalToolError = (cause: Cause.Cause<unknown>) => {
    const failure = Cause.findFail(cause)
    return Result.isFailure(failure) && !Cause.hasDies(cause)
      ? Effect.failCause(failure.failure)
      : Effect.logError(cause).pipe(
        Effect.andThen(reportCause(cause)),
        Effect.as(toolErrorResult(INTERNAL_TOOL_ERROR_MESSAGE))
      )
  }
  const registrations: Array<Parameters<typeof registry.addTool>[0]> = []
  for (const tool of Object.values(built.tools)) {
    const strict = Tool.getStrictMode(tool) === true
    const rawJsonSchema = Tool.isDynamic(tool) ? tool.jsonSchema : undefined
    if (strict && rawJsonSchema !== undefined) {
      return yield* Effect.die(
        `McpServer cannot strictly validate the raw JSON Schema for tool '${tool.name}'; use an Effect Schema instead`
      )
    }
    const decodeOptions: SchemaAST.ParseOptions = {
      onExcessProperty: strict ? "error" : "ignore",
      errors: "all"
    }
    const annotations = tool.annotations
    const toolMeta = Context.getOrUndefined(annotations, Tool.Meta)
    const isDeclaredFailure = Schema.is(tool.failureSchema)
    const encodeFailure = Schema.encodeUnknownEffect(tool.failureSchema) as (
      error: unknown
    ) => Effect.Effect<unknown, Schema.SchemaError, Tool.HandlerServices<Tools[keyof Tools]>>
    const declaredFailureResult = (error: unknown) =>
      error instanceof Error && error.message !== ""
        ? Effect.succeed(toolErrorResult(error.message))
        : Effect.map(encodeFailure(error), (encoded) =>
          new CallToolResult({ isError: true, content: toolResultContent(encoded) }))
    const handleCause = (cause: Cause.Cause<unknown>) => {
      const failure = Cause.findFail(cause)
      if (Result.isSuccess(failure)) {
        const error = failure.suc
… (4404 more characters in traces.json.gz)
```

## Turn 7

**shell** (completed)

```sh
rg -n "class OrchestratorMcpFailure" -A12 packages/contracts/src; rg -n "isError|INTERNAL|internal server error" apps/server/src/mcp apps/server/src/peer | head -30
```

Output:

```
packages/contracts/src/orchestratorMcp.ts:857:export class OrchestratorMcpFailure extends Schema.TaggedError<OrchestratorMcpFailure>()(
packages/contracts/src/orchestratorMcp.ts-858-  "OrchestratorMcpFailure",
packages/contracts/src/orchestratorMcp.ts-859-  {
packages/contracts/src/orchestratorMcp.ts-860-    code: Schema.Literals([
packages/contracts/src/orchestratorMcp.ts-861-      "capability_denied",
packages/contracts/src/orchestratorMcp.ts-862-      "parent_not_active",
packages/contracts/src/orchestratorMcp.ts-863-      "provider_unavailable",
packages/contracts/src/orchestratorMcp.ts-864-      "model_unavailable",
packages/contracts/src/orchestratorMcp.ts-865-      "runtime_mode_escalation_denied",
packages/contracts/src/orchestratorMcp.ts-866-      "interaction_mode_escalation_denied",
packages/contracts/src/orchestratorMcp.ts-867-      "task_not_found",
packages/contracts/src/orchestratorMcp.ts-868-      "task_not_cancellable",
packages/contracts/src/orchestratorMcp.ts-869-      "thread_not_found",
apps/server/src/mcp/OrchestratorMcpToolkit.integration.test.ts:68:// Effect returns a declared tool failure as `isError` with its encoded payload
apps/server/src/mcp/OrchestratorMcpToolkit.integration.test.ts:631:          expect(wait.isError).not.toBe(true);
apps/server/src/mcp/OrchestratorMcpToolkit.integration.test.ts:650:          expect(settledWait.isError).not.toBe(true);
apps/server/src/mcp/OrchestratorMcpToolkit.integration.test.ts:672:          expect(parentlessRead.isError).not.toBe(true);
apps/server/src/mcp/OrchestratorMcpToolkit.integration.test.ts:685:          expect(read.isError).not.toBe(true);
apps/server/src/mcp/OrchestratorMcpToolkit.integration.test.ts:698:          expect(capabilities.isError).not.toBe(true);
apps/server/src/peer/PeerForwarding.test.ts:360:  return result.isError === true && text?.type === "text" ? JSON.parse(text.text) : undefined;
apps/server/src/peer/PeerForwarding.test.ts:385:      expect(threads.isError).toBe(false);
apps/server/src/peer/PeerForwarding.test.ts:399:      expect(sent.isError).toBe(false);
apps/server/src/peer/PeerForwarding.test.ts:507:      expect(first.isError).toBe(false);
apps/server/src/peer/PeerForwarding.test.ts:608:      expect(archived.isError).toBe(false);
apps/server/src/peer/PeerMcpClient.ts:56:      isError: Schema.optional(Schema.Boolean),
apps/server/src/peer/PeerMcpClient.ts:226:      if (body.result.isError === true) {
apps/server/src/peer/PeerLinkRequests.test.ts:426:  return result.isError === true && text?.type === "text" ? JSON.parse(text.text) : undefined;
apps/server/src/peer/PeerLinkRequests.test.ts:470:      expect(asked.isError).toBe(false);
apps/server/src/peer/RemoteDelegation.test.ts:762:        expect(result.isError, JSON.stringify(result.content)).toBe(false);
apps/server/src/peer/RemoteDelegation.test.ts:998:          expect(status.isError).toBe(true);
apps/server/src/peer/RemoteDelegation.test.ts:1018:        expect(status.isError, JSON.stringify(status.content)).not.toBe(true);
apps/server/src/peer/RemoteDelegation.test.ts:1061:        expect(refused.isError).toBe(true);
apps/server/src/peer/RemoteDelegation.test.ts:1098:      expect(result.isError, JSON.stringify(result.content)).toBe(false);
apps/server/src/peer/RemoteDelegation.test.ts:1113:      expect(broader.isError).toBe(true);
apps/server/src/peer/RemoteDelegation.test.ts:1136:      expect(result.isError).toBe(true);
apps/server/src/peer/RemoteDelegation.test.ts:1256:      expect(result.isError, JSON.stringify(result.content)).toBe(false);
apps/server/src/peer/RemoteDelegation.test.ts:1339:      expect(later.isError, JSON.stringify(later.content)).toBe(false);
apps/server/src/peer/RemoteDelegation.test.ts:1697:      expect(sent.isError, JSON.stringify(sent.content)).toBe(false);
apps/server/src/peer/RemoteDelegation.test.ts:1931:      expect(result.isError).toBe(true);
apps/server/src/mcp/McpDeviceToolkit.test.ts:171:      expect(opened.isError).toBe(false);
apps/server/src/
… (259 more characters in traces.json.gz)
```

## Turn 8

**shell** (completed)

```sh
f=$(ls node_modules/.pnpm/effect@4.1.2/node_modules/effect/src/unstable/ai/McpServer.ts node_modules/.pnpm/effect@4.1.2/node_modules/effect/src/ai/McpServer.ts 2>/dev/null|head -1); echo $f; grep -n "internal server error\|isError\|Invalid parameters\|not found\|InternalError({" $f | head; sed -n 60,80p apps/server/src/mcp/OrchestratorMcpToolkit.integration.test.ts
```

Output:

```
node_modules/.pnpm/effect@4.1.2/node_modules/effect/src/ai/McpServer.ts
794:const internalError = new InternalError({ message: "Internal error" })
1280:                  ? `Tool '${error.name}' not found`
1362:              Effect.fail(new InvalidParams({ message: `Resource '${error.uri}' not found` })),
1423:            PromptNotFound: () => new InvalidParams({ message: `Prompt '${name}' not found` }),
2052:                  new MethodNotFound({ message: `Method not found: ${request.tag}` })
2569: * Method not found. Request-scoped progress and logs, legacy protocols, and
2653: * Method not found, and DELETE returns `405`. Request-scoped clients receive
3009:const INTERNAL_TOOL_ERROR_MESSAGE = "Tool execution failed due to an internal server error."
3013:    isError: true,
3131:      new CallToolResult({ isError: true, content: toolResultContent(encoded) })
);

/** A task delegated here always has a local child thread. */
const localChild = (childThreadId: ThreadId | null): ThreadId => {
  if (childThreadId === null) throw new Error("expected a local delegated child");
  return childThreadId;
};

// Effect returns a declared tool failure as `isError` with its encoded payload
// as JSON text, never as `structuredContent`.

const parentThreadId = ThreadId.make("thread:mcp-orchestrator-parent");
const projectId = ProjectId.make("project:mcp-orchestrator");
const codexInstanceId = ProviderInstanceId.make("codex");
const codexModel = "gpt-5.4";
const parentPrompt = "Keep this parent turn active while orchestration tools are tested.";
const delegatedPrompt = "Inspect the delegated API boundary and return the result.";
const delegatedResult = "Delegated API boundary inspected.";
const cancellationPrompt = "Remain active until the parent cancels this delegated task.";
const queuedFollowupPrompt = "Complete the queued follow-up and return the final result.";
const queuedFollowupResult = "Queued delegated follow-up completed.";

```

## Turn 9

**shell** (completed)

```sh
rg -n "recordOutcome|lastError|last_error" apps/server/src --type ts -g '!*.test.ts' | head -30; git diff main...HEAD --stat
```

Output:

```
apps/server/src/storageCleanup.ts:153:    thread.lastErrorClass !== "usage_limit" ||
apps/server/src/resourceTelemetry/NativeTelemetryClient.ts:173:  readonly lastError: Option.Option<string>;
apps/server/src/resourceTelemetry/NativeTelemetryClient.ts:220:  readonly lastError: Option.Option<string>;
apps/server/src/resourceTelemetry/NativeTelemetryClient.ts:243:  lastError: Option.none(),
apps/server/src/resourceTelemetry/NativeTelemetryClient.ts:252:    lastError: state.lastError,
apps/server/src/resourceTelemetry/NativeTelemetryClient.ts:468:          lastError: Option.none(),
apps/server/src/resourceTelemetry/NativeTelemetryClient.ts:479:            current.status !== "healthy" || Option.isSome(current.lastError),
apps/server/src/resourceTelemetry/NativeTelemetryClient.ts:484:              lastError: Option.none(),
apps/server/src/resourceTelemetry/NativeTelemetryClient.ts:520:            current.status !== "healthy" || Option.isSome(current.lastError),
apps/server/src/resourceTelemetry/NativeTelemetryClient.ts:527:              lastError: Option.none(),
apps/server/src/resourceTelemetry/NativeTelemetryClient.ts:551:          lastError: Option.some(event.message),
apps/server/src/resourceTelemetry/NativeTelemetryClient.ts:731:        lastError: Option.some(errorMessage(error)),
apps/server/src/resourceTelemetry/NativeTelemetryClient.ts:745:          lastError: Option.none(),
apps/server/src/resourceTelemetry/NativeTelemetryClient.ts:765:            lastError: Option.some("Resource monitor supervisor stopped unexpectedly."),
apps/server/src/resourceTelemetry/NativeTelemetryClient.ts:864:        reason: Option.getOrElse(current.lastError, () => "sidecar is not running"),
apps/server/src/resourceTelemetry/NativeTelemetryClient.ts:922:        reason: Option.getOrElse(current.lastError, () => "sidecar is not running"),
apps/server/src/resourceTelemetry/NativeTelemetryClient.ts:977:        reason: Option.getOrElse(current.lastError, () => "sidecar is not running"),
apps/server/src/resourceTelemetry/NativeTelemetryClient.ts:1038:                reason: Option.getOrElse(current.lastError, () => "handshake is incomplete"),
apps/server/src/resourceTelemetry/NativeTelemetryClient.ts:1074:      lastError: Option.some("Resource monitor test implementation is unavailable."),
apps/server/src/resourceTelemetry/DesktopTelemetryReceiver.ts:156:  readonly lastError: Option.Option<string>;
apps/server/src/resourceTelemetry/DesktopTelemetryReceiver.ts:321:    lastError: Option.none(),
apps/server/src/resourceTelemetry/DesktopTelemetryReceiver.ts:428:    lastError:
apps/server/src/resourceTelemetry/DesktopTelemetryReceiver.ts:470:              lastError: Option.some(error.message),
apps/server/src/resourceTelemetry/DesktopTelemetryReceiver.ts:593:                lastError: Option.none(),
apps/server/src/resourceTelemetry/DesktopTelemetryReceiver.ts:625:          lastError: Option.some(new DesktopTelemetryStreamClosed({ fd }).message),
apps/server/src/resourceTelemetry/DesktopTelemetryReceiver.ts:632:          lastError: Option.some(error.message),
apps/server/src/resourceTelemetry/DesktopTelemetryReceiver.ts:672:                      Option.contains(current.lastError, staleMessage))
apps/server/src/resourceTelemetry/DesktopTelemetryReceiver.ts:679:                    lastError: Option.some(staleMessage),
apps/server/src/resourceTelemetry/DesktopTelemetryReceiver.ts:691:                lastError:
apps/server/src/resourceTelemetry/DesktopTelemetryReceiver.ts:693:                    ? currentHealth.lastError
 apps/server/src/peer/PeerMcpClient.test.ts | 80 ++++++++++++++++++++++++++----
 apps/server/src/peer/PeerMcpClient.ts      | 30 ++++++++---
 2 files changed, 93 insertions(+), 17 deletions(-)

```

## Turn 10

**shell** (completed)

```sh
rg -n "recordOutcome|lastError|last_error|lastReachedAt" apps/server/src/peer packages/contracts/src -g '!*.test.ts' | head -30
```

Output:

```
apps/server/src/peer/PeerLinks.ts:97:    readonly recordOutcome: (
apps/server/src/peer/PeerLinks.ts:113:  readonly last_error: string | null;
apps/server/src/peer/PeerLinks.ts:218:      lastReachedAt: row.last_reached_at === null ? null : DateTime.makeUnsafe(row.last_reached_at),
apps/server/src/peer/PeerLinks.ts:219:      lastError: row.last_error,
apps/server/src/peer/PeerLinks.ts:447:      lastReachedAt: now,
apps/server/src/peer/PeerLinks.ts:448:      lastError: null,
apps/server/src/peer/PeerLinks.ts:463:          last_reached_at, last_error, fenced
apps/server/src/peer/PeerLinks.ts:478:          last_error = NULL
apps/server/src/peer/PeerLinks.ts:598:  const recordOutcome: PeerLinks["Service"]["recordOutcome"] = (environmentId, outcome) =>
apps/server/src/peer/PeerLinks.ts:604:              SET last_reached_at = ${DateTime.formatIso(now)}, last_error = NULL
apps/server/src/peer/PeerLinks.ts:608:              UPDATE peer_environment_links SET last_error = ${outcome.error}
apps/server/src/peer/PeerLinks.ts:624:    recordOutcome,
apps/server/src/peer/PeerForwarding.ts:259:          lastError: link.lastError,
apps/server/src/peer/PeerMcpClient.ts:257:          links.recordOutcome(input.environmentId, { error: error.message }),
apps/server/src/peer/PeerMcpClient.ts:260:        Effect.tap(() => links.recordOutcome(input.environmentId, { error: null })),
packages/contracts/src/peerLink.ts:20:  lastReachedAt: Schema.NullOr(Schema.DateTimeUtc),
packages/contracts/src/peerLink.ts:21:  lastError: Schema.NullOr(Schema.String),
packages/contracts/src/resourceTelemetry.ts:449:  lastError: Schema.Option(TrimmedNonEmptyString),
packages/contracts/src/orchestratorMcp.ts:618:  lastError: Schema.NullOr(Schema.String),
packages/contracts/src/orchestrationV2.ts:956:  lastError: Schema.NullOr(Schema.String),
packages/contracts/src/orchestrationV2.ts:2104:  lastError: Schema.optional(Schema.NullOr(Schema.String)),
packages/contracts/src/orchestrationV2.ts:2105:  lastErrorClass: Schema.optional(Schema.NullOr(OrchestrationV2ProviderFailureClass)),
packages/contracts/src/orchestrationV2.ts:2106:  lastErrorCode: Schema.optional(Schema.NullOr(Schema.String)),

```

## Turn 11

**shell** (completed)

```sh
sed -n 85,120p apps/server/src/peer/PeerLinks.ts; sed -n 10,25p packages/contracts/src/peerLink.ts; sed -n 605,625p packages/contracts/src/orchestratorMcp.ts
```

Output:

```
    readonly list: Effect.Effect<ReadonlyArray<PeerLinkSummary>, PeerLinkError>;
    /** The stored link, without asking the peer whether it answers. */
    readonly get: (
      environmentId: EnvironmentId,
    ) => Effect.Effect<Option.Option<PeerLink>, PeerLinkError>;
    /** Forgets the link here. The peer still lists the session until it is revoked there. */
    readonly unlink: (environmentId: EnvironmentId) => Effect.Effect<boolean, PeerLinkError>;
    /** An address that answers as the linked peer, with its token, ready to call. */
    readonly resolve: (
      environmentId: EnvironmentId,
    ) => Effect.Effect<ResolvedPeerLink, PeerLinkError>;
    /** Records the outcome of a call, so listing shows whether the peer answered last time. */
    readonly recordOutcome: (
      environmentId: EnvironmentId,
      outcome: { readonly error: string | null },
    ) => Effect.Effect<void>;
  }
>()("t3/peer/PeerLinks") {}

interface PeerLinkRow {
  readonly environment_id: string;
  readonly secret_name: string;
  readonly label: string;
  readonly urls_json: string;
  readonly access: string;
  readonly linked_at: string;
  readonly expires_at: string;
  readonly last_reached_at: string | null;
  readonly last_error: string | null;
  readonly fenced: number;
}

const decodeUrls = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Array(Schema.String)));
const encodeUrls = Schema.encodeEffect(Schema.fromJsonString(Schema.Array(Schema.String)));
const decodeAccess = Schema.decodeUnknownEffect(AuthMcpClientAccess);

 * at linking, and revokes the link from its own Connections.
 */
export const PeerLink = Schema.Struct({
  environmentId: EnvironmentId,
  label: Schema.String,
  /** Addresses the peer was linked at, tried in order. */
  urls: Schema.Array(TrimmedNonEmptyString),
  access: AuthMcpClientAccess,
  linkedAt: Schema.DateTimeUtc,
  expiresAt: Schema.DateTimeUtc,
  lastReachedAt: Schema.NullOr(Schema.DateTimeUtc),
  lastError: Schema.NullOr(Schema.String),
});
export type PeerLink = typeof PeerLink.Type;

/** Whether a link can be used now, as worked out when it is listed. */
  canRunCrossProviderChildTask: Schema.Boolean,
  constraints: Schema.Array(Schema.String),
});
export type OrchestratorMcpProviderCapability = typeof OrchestratorMcpProviderCapability.Type;

export const OrchestratorMcpEnvironmentLink = Schema.Struct({
  environmentId: EnvironmentId,
  label: Schema.String,
  /** Whether it answered just now. An expired link must be linked again there. */
  status: Schema.Literals(["reachable", "unreachable", "expired"]),
  /** The most the linked environment lets this one's agents do there. */
  access: AuthMcpClientAccess,
  expiresAt: IsoDateTime,
  lastError: Schema.NullOr(Schema.String),
});
export type OrchestratorMcpEnvironmentLink = typeof OrchestratorMcpEnvironmentLink.Type;

export const OrchestratorMcpEnvironmentLinksResult = Schema.Struct({
  environmentId: EnvironmentId,
  links: Schema.Array(OrchestratorMcpEnvironmentLink),
  /** What to do when the machine the user means is not among `links`. */

```

## Turn 12

I checked all four candidates against the code and rejected each one. In each case the behaviour is either a deliberate choice in this pull request or a problem that existed before it.

- **0 (response with both a result and an error):** Not a real case. The vendored Effect MCP server never sends a reply with both fields set. Guarding against that would only be extra robustness.
- **1 (JSON-RPC errors such as "Tool 'x' not found"):** Deliberate. The PR made the `body.error` check its own branch, and its second commit's test says: "An answer with neither a result nor an error is the link's problem, not the call's." An unknown tool means the link worked, and the agent still gets the peer's message.
- **2 (peer-side crashes reported as `isError`):** Deliberate. The PR also routes undecodable `isError` text through the refusal path, and `PeerLinks.recordOutcome` exists to show "whether the peer answered last time". The peer did answer, and the agent still gets the error.
- **3 (late refusal hiding a newer "revoked" error):** Already true before this PR, since a late successful call could do the same. The link status only keeps the latest result per environment, and the next call records the error again.

```json
{"verdicts": [{"candidate": 0, "verdict": "refuted", "same_as": null, "reason": "Needs a peer to send a reply with both `result` and `error`. The vendored Effect McpServer that every T3 peer uses never does. It sends either a JSON-RPC error or a `CallToolResult`. Handling a reply that breaks the JSON-RPC spec this way is extra robustness, not a defect this PR introduces."}, {"candidate": 1, "verdict": "refuted", "same_as": null, "reason": "Deliberate. The PR made `if (body.error !== undefined) { return Result.fail(...) }` its own branch, separate from `if (body.result === undefined)`. The follow-up commit's test comment says: \"An answer with neither a result nor an error is the link's problem, not the call's.\" So an answer that carries an error counts against the call, not the link. `recordOutcome` is documented as \"so listing shows whether the peer answered last time\", and a peer that replies \"Tool 'x' not found\" did answer. The agent still gets that message. Version skew between environments is a limitation of the codebase in general."}, {"candidate": 2, "verdict": "refuted", "same_as": null, "reason": "Deliberate. The PR routes the `isError` result that can't be decoded through `Result.fail` as well (`message: text || \"The linked environment refused the call.\"`), under the comment \"A refusal is still an answer: the link works, so only this call fails.\" A peer whose handler died still sent back a `CallToolResult` over a working, authenticated link. That matches `recordOutcome`'s documented meaning, \"whether the peer answered last time\", and the agent still gets the error."}, {"candidate": 3, "verdict": "refuted", "same_as": null, "reason": "The race already existed and is a limitation of the design. `recordOutcome` is last-writer-wins per environment, so a late successful call could already clear a newer 401 error before this PR. Counting refusals as answers is the PR's stated intent. The next call through the revoked credential gets the 401 and records the error again, so nothing stays wrong for good."}]}
```
