# Session 7: verify

Model: anthropic/claude-opus-5-5 (high). Time: 0.9 min. Tokens: 22 input, 189841 cached, 4512 output.

## Prompt

````markdown
You verify candidate bugs that other reviewers found in pull request #29971 in pingdotgg/t3code ("perf(web): long threads stream with 70% less work-row derivation"). You get a few candidates, so check each one properly in the code before you decide.

# Repository

The working directory is pingdotgg/t3code at commit a32a754fa9a5690fc362d52905e5c5e44c06c034, the head of this pull request. The branch `main` is at 61c3794c32b0eeebfac09add43e403618c65d2d7. The changes under review are `git diff main...HEAD`, shown under "Diff" below. You can read any file and run read-only commands such as `rg`, `git` and `sed`. Do not write files and do not run tests: decide each candidate from the code. Other verifiers work in the same checkout at the same time.

# Diff

```diff
diff --git a/packages/client-runtime/src/work-log/presentation.ts b/packages/client-runtime/src/work-log/presentation.ts
index 29c5f938b..9fa515e79 100644
--- a/packages/client-runtime/src/work-log/presentation.ts
+++ b/packages/client-runtime/src/work-log/presentation.ts
@@ -291,12 +291,31 @@ function workEntryIndicatesToolFailureFromOutput(
   return output.length > 0 && toolOutputIndicatesFailure(output);
 }
 
+// Rows are re-derived on every timeline update but entries are reused while
+// their item is unchanged, so these per-entry checks are computed once.
+const entryChecks = new WeakMap<
+  WorkLogPresentationEntry,
+  { failure?: boolean; displayFailure?: boolean; action?: ToolGroupAction }
+>();
+
+function checksFor(entry: WorkLogPresentationEntry) {
+  let checks = entryChecks.get(entry);
+  if (!checks) {
+    checks = {};
+    entryChecks.set(entry, checks);
+  }
+  return checks;
+}
+
 export function workEntryIndicatesToolFailure(entry: WorkLogPresentationEntry): boolean {
-  return workEntryIndicatesToolFailureFromOutput(entry, true);
+  return (checksFor(entry).failure ??= workEntryIndicatesToolFailureFromOutput(entry, true));
 }
 
 export function workEntryDisplayIndicatesToolFailure(entry: WorkLogPresentationEntry): boolean {
-  return workEntryIndicatesToolFailureFromOutput(entry, false);
+  return (checksFor(entry).displayFailure ??= workEntryIndicatesToolFailureFromOutput(
+    entry,
+    false,
+  ));
 }
 
 function workLogEntryIsLocalCodeSearch(entry: WorkLogPresentationEntry): boolean {
@@ -308,6 +327,10 @@ function workLogEntryIsLocalCodeSearch(entry: WorkLogPresentationEntry): boolean
 }
 
 export function toolGroupAction(entry: WorkLogPresentationEntry): ToolGroupAction {
+  return (checksFor(entry).action ??= computeToolGroupAction(entry));
+}
+
+function computeToolGroupAction(entry: WorkLogPresentationEntry): ToolGroupAction {
   if (entry.itemType === "thread_created") return "thread-create";
   const presentation = resolveWorkEntryToolPresentation(entry);
   if (presentation?.action !== undefined) return presentation.action;
diff --git a/packages/shared/src/t3McpToolPresentation.ts b/packages/shared/src/t3McpToolPresentation.ts
index 864bcd895..c2d6902df 100644
--- a/packages/shared/src/t3McpToolPresentation.ts
+++ b/packages/shared/src/t3McpToolPresentation.ts
@@ -380,8 +380,21 @@ function normalizeT3McpToolLabel(value: string): string {
   return value.replace(/\s+(?:complete|completed)\s*$/i, "").trim();
 }
 
-// ACP tool prefixes vary; match loosely but require a known display-name entry.
+// Timelines resolve every work row's tool name on each update; names repeat across updates.
+const toolNameCache = new Map<string, string | null>();
+const TOOL_NAME_CACHE_LIMIT = 10_000;
+
 function resolveT3McpToolName(value: string): string | null {
+  const cached = toolNameCache.get(value);
+  if (cached !== undefined) return cached;
+  const name = parseT3McpToolName(value);
+  if (toolNameCache.size >= TOOL_NAME_CACHE_LIMIT) toolNameCache.clear();
+  toolNameCache.set(value, name);
+  return name;
+}
+
+// ACP tool prefixes vary; match loosely but require a known display-name entry.
+function parseT3McpToolName(value: string): string | null {
   const label = normalizeT3McpToolLabel(value);
   const mcpMatch = /^mcp__(?<server>.+?)__(?<tool>.+)$/i.exec(label);
   if (mcpMatch?.groups) {
```

# Candidates

[5] packages/shared/src/t3McpToolPresentation.ts:392 Bound cached input by bytes, not just entry count
The cache retains each entire input string, including failed lookups, until 10,000 distinct values have been inserted. These inputs are not limited to tool identifiers: workEntryToolName also passes provider-supplied titles and labels, and the ACP terminal adapter can set the title to the full command. A thread containing large, distinct commands can therefore leave hundreds of megabytes retained after the thread is closed; the contract does not impose a length limit on these titles. The count limit does not bound memory for arbitrary-length strings.

[6] packages/shared/src/t3McpToolPresentation.ts:392 Bound cached string bytes, not just the number of names
The cache stores every input, including unrecognized strings, until 10,000 distinct values have accumulated. These inputs are not necessarily short tool names: workEntryToolName falls back to provider-supplied titles and labels, and command-execution titles can contain the command. The turn-item schema does not impose a length limit on titles or tool names. Opening or streaming threads with many distinct large titles can therefore retain hundreds of megabytes or more even after those threads are closed, potentially exhausting memory on mobile. The entry-count limit does not bound this retention.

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

1. The evaluation is frozen at 2026-11-03T17:16:41+11:00. Do not read the review comments, discussion or later commits of pull request #29971. Do not use content created after 2026-11-03T17:16:41+11:00.
2. Your full trace is published.

# Output

End your answer with one JSON code block, and nothing after it. Give every candidate index once:

```json
{"verdicts": [{"candidate": 0, "verdict": "confirmed", "file": "path", "line": 123, "title": "one line", "body": "the trigger, the wrong result, and the quoted line", "reason": "short"}, {"candidate": 1, "verdict": "refuted", "same_as": null, "reason": "short, with the quoted line or guard"}]}
```

````

## Turn 1

**grep** (completed)

```json
{
  "pattern": "resolveT3McpToolName|resolveT3McpToolPresentation|export function",
  "path": "packages/shared/src/t3McpToolPresentation.ts"
}
```

Output:

```
Found 8 matches
/work/packages/shared/src/t3McpToolPresentation.ts:
  Line 387: function resolveT3McpToolName(value: string): string | null {

  Line 429: export function resolveT3McpToolId(toolName: string | null | undefined): string | null {

  Line 430:   const name = toolName == null ? null : resolveT3McpToolName(toolName);

  Line 451: export function resolveT3McpToolDefinition(

  Line 455:   const name = toolName == null ? null : resolveT3McpToolName(toolName);

  Line 474: export function resolveT3McpSummaryAction(

  Line 480:   const summarize = ACTION_SUMMARIES[resolveT3McpToolName(toolName!) ?? ""];

  Line 485: export function resolveT3McpToolPresentation(

```

**grep** (completed)

```json
{
  "pattern": "function workEntryToolName",
  "path": "packages/client-runtime/src"
}
```

Output:

```
Found 1 matches
/work/packages/client-runtime/src/work-log/presentation.ts:
  Line 134: function workEntryToolName(

```

## Turn 2

**read** (completed)

```json
{
  "path": "packages/client-runtime/src/work-log/presentation.ts",
  "offset": 120,
  "limit": 80
}
```

Output:

```
Read file packages/client-runtime/src/work-log/presentation.ts, lines 120-199
120: 
121: export type ToolGroupSummaryKind =
122:   | "pull-request"
123:   | ToolGroupAction
124:   | "dynamic-tool"
125:   | "reasoning"
126:   | "agent-tool"
127:   | "tone-tool"
128:   | "mixed";
129: 
130: export function normalizeCompactToolLabel(value: string): string {
131:   return value.replace(/\s+(?:complete|completed)\s*$/i, "").trim();
132: }
133: 
134: function workEntryToolName(
135:   entry: Pick<WorkLogPresentationEntry, "label" | "toolTitle" | "toolData" | "structuredPayload">,
136: ): string | undefined {
137:   const item = entry.structuredPayload;
138:   if (item?.type === "dynamic_tool" && item.toolName) return item.toolName;
139:   const data = asRecord(entry.toolData);
140:   if (typeof data?.server === "string" && typeof data.tool === "string") {
141:     return `${data.server}.${data.tool}`;
142:   }
143:   if (typeof data?.toolName === "string") return data.toolName;
144:   return resolveT3McpToolDefinition(entry.toolTitle) ? entry.toolTitle : entry.label;
145: }
146: 
147: function workEntryToolInput(
148:   entry: Pick<WorkLogPresentationEntry, "toolData" | "structuredPayload">,
149: ): unknown {
150:   const item = entry.structuredPayload;
151:   const data = asRecord(entry.toolData);
152:   return item?.type === "dynamic_tool"
153:     ? item.input
154:     : (data?.arguments ?? data?.input ?? data?.rawInput);
155: }
156: 
157: function workEntryToolOutput(
158:   entry: Pick<WorkLogPresentationEntry, "toolData" | "structuredPayload">,
159: ): unknown {
160:   const item = entry.structuredPayload;
161:   const data = asRecord(entry.toolData);
162:   return item?.type === "dynamic_tool"
163:     ? item.output
164:     : (data?.output ?? data?.result ?? data?.rawOutput ?? data?.content);
165: }
166: 
167: function resolveT3McpToolPresentation(
168:   definition: T3McpToolDefinition | null,
169:   status: string | undefined,
170:   data?: unknown,
171: ) {
172:   if (!definition) return null;
173:   const [action, running, completed, detail] = definition.labels;
174:   const verb =
175:     status === "inProgress"
176:       ? running
177:       : status === "completed"
178:         ? completed
179:         : status === "failed"
180:           ? `Failed to ${action.toLowerCase()}`
181:           : status === "declined"
182:             ? `Declined to ${action.toLowerCase()}`
183:             : status === "stopped"
184:               ? `Stopped ${running.toLowerCase()}`
185:               : running;
186: 
187:   const actionKind =
188:     definition.summaryAction === "link-pr" ||
189:     definition.summaryAction === "unlink-pr" ||
190:     definition.summaryAction === "list-prs" ||
191:     definition.summaryAction === "watch-pr" ||
192:     definition.summaryAction === "unwatch-pr"
193:       ? definition.summaryAction
194:       : undefined;
195:   const payload = asRecord(data);
196:   const input =
197:     asRecord(payload?.arguments) ?? asRecord(payload?.input) ?? asRecord(payload?.rawInput);
198:   const urlTarget =
199:     typeof input?.url === "string" ? sourceControlClients.parseChangeRequestUrl(input.url) : null;
[Output truncated. Continue reading with offset: 200]
```

**read** (completed)

```json
{
  "path": "packages/shared/src/t3McpToolPresentation.ts",
  "offset": 370,
  "limit": 150
}
```

Output:

```
Read file packages/shared/src/t3McpToolPresentation.ts, lines 370-491
370:     "attachment-discard",
371:   ),
372:   t3_thread_send_attachments: tool(["Send", "Sending", "Sent", "attachments"], "attachment-send"),
373:   html_preview: tool(["Preview", "Previewing", "Previewed", "an HTML page"], "html-preview"),
374:   html_render: tool(["Render", "Rendering", "Rendered", "an HTML page"], "html-render"),
375: };
376: 
377: export const T3_MCP_TOOL_NAMES: ReadonlySet<string> = new Set(Object.keys(T3_MCP_TOOLS));
378: 
379: function normalizeT3McpToolLabel(value: string): string {
380:   return value.replace(/\s+(?:complete|completed)\s*$/i, "").trim();
381: }
382: 
383: // Timelines resolve every work row's tool name on each update; names repeat across updates.
384: const toolNameCache = new Map<string, string | null>();
385: const TOOL_NAME_CACHE_LIMIT = 10_000;
386: 
387: function resolveT3McpToolName(value: string): string | null {
388:   const cached = toolNameCache.get(value);
389:   if (cached !== undefined) return cached;
390:   const name = parseT3McpToolName(value);
391:   if (toolNameCache.size >= TOOL_NAME_CACHE_LIMIT) toolNameCache.clear();
392:   toolNameCache.set(value, name);
393:   return name;
394: }
395: 
396: // ACP tool prefixes vary; match loosely but require a known display-name entry.
397: function parseT3McpToolName(value: string): string | null {
398:   const label = normalizeT3McpToolLabel(value);
399:   const mcpMatch = /^mcp__(?<server>.+?)__(?<tool>.+)$/i.exec(label);
400:   if (mcpMatch?.groups) {
401:     const { server, tool } = mcpMatch.groups;
402:     return server !== undefined &&
403:       tool !== undefined &&
404:       T3_MCP_SERVER_ALIASES.has(server.toLowerCase())
405:       ? tool
406:       : null;
407:   }
408: 
409:   const namespaceMatch =
410:     /^(?<server>t3[-_]code[-_]direct|t3-code|t3_code|t3code)(?:[.:/]|\s*·\s*)(?<tool>.+)$/i.exec(
411:       label,
412:     );
413:   if (namespaceMatch?.groups) {
414:     return namespaceMatch.groups.tool ?? null;
415:   }
416: 
417:   const prefixed = /^(?:mcp[-_]{1,2})?t3[-_ ]?code(?:__|[-_.:/ ])(?<tool>.+)$/i.exec(label);
418:   const candidate = prefixed?.groups?.tool ?? label;
419:   if (Object.hasOwn(T3_MCP_TOOLS, candidate)) return candidate;
420:   // OpenCode 2 thread prefixes can contain underscores; choose the longest known tool-name suffix.
421:   if (!/^t3-code-/i.test(label)) return null;
422:   let longest: string | null = null;
423:   for (const tool of Object.keys(T3_MCP_TOOLS)) {
424:     if (label.endsWith(`_${tool}`) && tool.length > (longest?.length ?? 0)) longest = tool;
425:   }
426:   return longest;
427: }
428: 
429: export function resolveT3McpToolId(toolName: string | null | undefined): string | null {
430:   const name = toolName == null ? null : resolveT3McpToolName(toolName);
431:   return name !== null && Object.hasOwn(T3_MCP_TOOLS, name) ? name : null;
432: }
433: 
434: type SummaryInput = Readonly<Record<string, unknown>>;
435: 
436: const asSummaryInput = (input: unknown): SummaryInput | undefined =>
437:   typeof input === "object" && input !== null ? (input as SummaryInput) : undefined;
438: 
439: /** Action tools present each call as the single-purpose tool its action replaced. */
440: const ACTION_TOOLS: Readonly<Record<string, (action: string) => string | undefined>> = {
441:   preview_act: (action) => `preview_${action}`,
442:   t3_queue: (action) => `t3_queue_${action}`,
443:   t3_pending_request: (action) => `t3_pending_request_${action}`,
444:   t3_thread_transfer: (action) =>
445:     ({ fork: "t3_thread_fork", merge_back: "t3_thread_merge_back", status: "t3_thread_transfers" })[
446:       action
447:     ],
448: };
449: 
450: /** Pass the call's input so an action tool resolves to the labels and summary of its action. */
451: export function resolveT3McpToolDefinition(
452:   toolName: string | null | undefined,
453:   input?: unknown,
454: ): T3McpToolDefinition | null {
455:   const name = 
… (1751 more characters in traces.json.gz)
```

## Turn 3

**grep** (completed)

```json
{
  "pattern": "toolTitle",
  "path": "packages/client-runtime/src",
  "limit": 40
}
```

Output:

```
Found 8 matches
/work/packages/client-runtime/src/work-log/presentation.test.ts:
  Line 153:         toolTitle: "Inspect the current page",


/work/packages/client-runtime/src/work-log/presentation.ts:
  Line 93:   readonly toolTitle?: string;

  Line 135:   entry: Pick<WorkLogPresentationEntry, "label" | "toolTitle" | "toolData" | "structuredPayload">,

  Line 144:   return resolveT3McpToolDefinition(entry.toolTitle) ? entry.toolTitle : entry.label;

  Line 229:     "label" | "toolTitle" | "toolData" | "toolLifecycleStatus" | "structuredPayload"

  Line 325:       /\bgrep\b/i.test(normalizeCompactToolLabel(entry.toolTitle ?? entry.label)))

  Line 349:         : entry.toolTitle;

  Line 359:     title: entry.toolTitle ?? entry.label,

```

**grep** (completed)

```json
{
  "pattern": "resolveT3McpTool(Id|Definition|Presentation)|resolveT3McpSummaryAction",
  "path": ".",
  "include": "*.{ts,tsx}",
  "limit": 60
}
```

Output:

```
Found 55 matches
/work/packages/provider-core/src/server/mcpToolPresentation.ts:
  Line 2: import { resolveT3McpToolDefinition } from "@t3tools/shared/t3McpToolPresentation";

  Line 41:   if (server && tool && resolveT3McpToolDefinition(`${server}.${tool}`)) return {};


/work/packages/provider-opencode/src/server/toolItems.ts:
  Line 2: import { resolveT3McpToolId } from "@t3tools/shared/t3McpToolPresentation";

  Line 16:   if (resolveT3McpToolId(toolName) !== null) return "dynamic_tool";


/work/packages/provider-acp/src/server/adapter.ts:
  Line 41: import { resolveT3McpToolId } from "@t3tools/shared/t3McpToolPresentation";

  Line 3995:             const isHtmlRender = resolveT3McpToolId(toolName) === HTML_RENDER_TOOL_NAME;


/work/packages/shared/src/orchestrationV2PendingBackgroundWork.ts:
  Line 12: import { resolveT3McpToolId } from "./t3McpToolPresentation.ts";

  Line 73:     const tool = resolveT3McpToolId(item.toolName);


/work/packages/shared/src/t3McpToolPresentation.test.ts:
  Line 5:   resolveT3McpSummaryAction,

  Line 6:   resolveT3McpToolDefinition,

  Line 7:   resolveT3McpToolPresentation,

  Line 10: describe("resolveT3McpToolPresentation", () => {

  Line 13:       const presentation = resolveT3McpToolPresentation(tool);

  Line 28:         expect(resolveT3McpToolPresentation(`${prefix}${tool} completed`), tool).toEqual(

  Line 32:       expect(resolveT3McpToolPresentation(`mcp__another-server__${tool}`), tool).toBeNull();

  Line 38:       resolveT3McpToolPresentation("t3-code-thread_opencode2-adapter_delegate_task")?.displayName,

  Line 40:     expect(resolveT3McpToolPresentation("t3-code-thread_opencode2-adapter_not_a_tool")).toBeNull();

  Line 44: describe("resolveT3McpToolDefinition", () => {

  Line 47:       resolveT3McpToolDefinition("mcp__t3-code__preview_act", { action: "type" })?.labels,

  Line 48:     ).toEqual(resolveT3McpToolDefinition("preview_type")?.labels);

  Line 49:     expect(resolveT3McpToolDefinition("t3_thread_transfer", { action: "fork" })?.displayName).toBe(

  Line 50:       resolveT3McpToolDefinition("t3_thread_fork")?.displayName,

  Line 52:     expect(resolveT3McpToolDefinition("preview_act", { action: "unknown" })?.labels[2]).toBe(

  Line 58: describe("resolveT3McpSummaryAction", () => {

  Line 60:     expect(resolveT3McpSummaryAction("mcp__t3-code__t3_queue", { action: "list" })).toBe(

  Line 63:     expect(resolveT3McpSummaryAction("t3_queue", { action: "edit" })).toBe("queue-edit");

  Line 64:     expect(resolveT3McpSummaryAction("t3_thread_transfer", { action: "status" })).toBe(

  Line 67:     expect(resolveT3McpSummaryAction("t3_thread_configure", {})).toBe("thread-configuration");

  Line 68:     expect(resolveT3McpSummaryAction("schedule_task", { scheduledTaskId: "task-1" })).toBe(

  Line 71:     expect(resolveT3McpSummaryAction("delegate_task", { task: "x" })).toBe("delegate");


/work/packages/shared/src/t3McpToolPresentation.ts:
  Line 429: export function resolveT3McpToolId(toolName: string | null | undefined): string | null {

  Line 451: export function resolveT3McpToolDefinition(

  Line 474: export function resolveT3McpSummaryAction(

  Line 478:   const definition = resolveT3McpToolDefinition(toolName, input);

  Line 485: export function resolveT3McpToolPresentation(

  Line 489:   const definition = resolveT3McpToolDefinition(toolName, input);


/work/packages/shared/src/toolOutput.ts:
  Line 13: import { resolveT3McpToolId } from "./t3McpToolPresentation.ts";

  Line 189:   if (resolveT3McpToolId(item.toolName) !== HTML_RENDER_TOOL_NAME) return undefined;


/work/packages/client-runtime/src/work-log/presentation.ts:
  Line 13:   resolveT3McpSummaryAction,

  Line 14:   resolveT3McpToolDefinition,

  Line 144:   return resolveT3McpToolDefinition(entry.toolTitle) ? entry.toolTitle : entry.label;

  Line 167: function resolveT3McpToolPresentation(

  Line 233:   const definition = resolveT3McpToolDefinition(

  Line 238:   return resolveT3McpT
… (966 more characters in traces.json.gz)
```

## Turn 4

**grep** (completed)

```json
{
  "pattern": "toolTitle:",
  "path": ".",
  "include": "*.{ts,tsx}",
  "limit": 30
}
```

Output:

```
Found 14 matches
/work/packages/client-runtime/src/work-log/presentation.test.ts:
  Line 153:         toolTitle: "Inspect the current page",


/work/packages/effect-codex-app-server/src/_generated/schema.gen.ts:
  Line 46124:       toolTitle: Schema.optionalKey(Schema.Union([Schema.String, Schema.Null])),

  Line 46286:         toolTitle: Schema.optionalKey(Schema.Union([Schema.String, Schema.Null])),

  Line 46409:         toolTitle: Schema.optionalKey(Schema.Union([Schema.String, Schema.Null])),


/work/apps/mobile/src/lib/threadActivity.ts:
  Line 730:         toolTitle: title ?? "Command",

  Line 737:         toolTitle: title ?? "File change",

  Line 744:         toolTitle: title ?? "File search",

  Line 751:         toolTitle: title ?? "Web search",

  Line 766:         toolTitle: title ?? item.toolName ?? "Tool",


/work/apps/web/src/session-logic.ts:
  Line 440:         toolTitle: title ?? "Command",

  Line 452:         toolTitle: title ?? "File change",

  Line 461:         toolTitle: title ?? "File search",

  Line 469:         toolTitle: title ?? "Web search",

  Line 513:         toolTitle: title ?? item.toolName ?? "Tool",

```

## Turn 5

**read** (completed)

```json
{
  "path": "apps/web/src/session-logic.ts",
  "offset": 400,
  "limit": 60
}
```

Output:

```
Read file apps/web/src/session-logic.ts, lines 400-459
400: function projectedWorkEntry(row: OrchestrationV2ProjectedTurnItem): WorkLogEntry {
401:   const { item } = row;
402:   const title = item.title?.trim() || null;
403:   const common = {
404:     id: item.id,
405:     createdAt: projectedItemCreatedAt(row),
406:     runId: item.runId,
407:     tone: projectedWorkEntryTone(item),
408:     itemType: item.type,
409:     toolLifecycleStatus: projectedWorkEntryStatus(item),
410:     structuredPayload: item,
411:     projectedItem: row,
412:     ...extractToolActivityPresentation(item),
413:   } as const;
414: 
415:   switch (item.type) {
416:     case "thread_created":
417:       return {
418:         ...common,
419:         label: "Created thread",
420:       };
421:     case "compaction":
422:       return {
423:         ...common,
424:         label: contextCompactionLabel(item),
425:         sourceActivityKind: "context-compaction",
426:         ...(item.summary ? { detail: item.summary } : {}),
427:       };
428:     case "reasoning":
429:       return {
430:         ...common,
431:         label: title ?? "Thinking",
432:         ...(item.text ? { detail: item.text } : {}),
433:       };
434:     case "command_execution":
435:       return {
436:         ...common,
437:         label: title ?? "Ran command",
438:         command: item.input,
439:         rawCommand: item.input,
440:         toolTitle: title ?? "Command",
441:         toolData: item,
442:       };
443:     case "file_change": {
444:       return {
445:         ...common,
446:         label:
447:           title ??
448:           (item.changes !== undefined && item.changes.length > 1
449:             ? `Changed ${item.changes.length} files`
450:             : `Changed ${item.fileName}`),
451:         changedFiles: item.changes?.map((change) => change.path) ?? [item.fileName],
452:         toolTitle: title ?? "File change",
453:         toolData: item,
454:       };
455:     }
456:     case "file_search":
457:       return {
458:         ...common,
459:         label: title ?? formatSearchToolLabel(item) ?? "Searched files",
[Output truncated. Continue reading with offset: 460]
```

## Turn 6

**grep** (completed)

```json
{
  "pattern": "command_execution",
  "path": "packages/provider-acp/src/server",
  "limit": 20
}
```

Output:

```
Found 3 matches
/work/packages/provider-acp/src/server/adapter.ts:
  Line 4125:                   type: "command_execution",

  Line 4174:                     type: "command_execution",


/work/packages/provider-acp/src/server/runtimeModel.ts:
  Line 801:       return "command_execution";

```

**grep** (completed)

```json
{
  "pattern": "title: (command|commandText|.*\\.command)",
  "path": "packages",
  "include": "*.ts",
  "limit": 30
}
```

Output:

```
Found 1 matches
/work/packages/provider-acp/src/server/adapter.ts:
  Line 4737:                 title: next.command ?? "Terminal",

```

## Turn 7

**read** (completed)

```json
{
  "path": "packages/provider-acp/src/server/adapter.ts",
  "offset": 4715,
  "limit": 40
}
```

Output:

```
Read file packages/provider-acp/src/server/adapter.ts, lines 4715-4754
4715:           const next = applyAcpAgentTerminalUpdate(agentTerminalsById.get(terminalKey), update);
4716:           agentTerminalsById.set(terminalKey, next);
4717:           if (context === null || notification.sessionId !== context.nativeThreadId) return true;
4718:           const status =
4719:             next.exitStatus === undefined
4720:               ? ("inProgress" as const)
4721:               : next.exitStatus.exitCode === 0
4722:                 ? ("completed" as const)
4723:                 : ("failed" as const);
4724:           const embeddedToolCallIds = toolCallIdsByAgentTerminalId.get(terminalKey);
4725:           const projectedToolCallIds =
4726:             embeddedToolCallIds === undefined || embeddedToolCallIds.size === 0
4727:               ? [`acp-agent-terminal:${update.terminalId}`]
4728:               : [...embeddedToolCallIds];
4729:           const output = next.output.slice(-MAX_AGENT_TERMINAL_OUTPUT_CHARS);
4730:           for (const toolCallId of projectedToolCallIds) {
4731:             const existing = context.tools.get(toolCallId);
4732:             const seeded: AcpToolCallState =
4733:               existing ??
4734:               ({
4735:                 toolCallId,
4736:                 kind: "execute",
4737:                 title: next.command ?? "Terminal",
4738:                 status,
4739:                 ...(next.command === undefined ? {} : { command: next.command }),
4740:                 data: { toolCallId },
4741:               } satisfies AcpToolCallState);
4742:             yield* emitTool(
4743:               context,
4744:               setToolOutputText(
4745:                 {
4746:                   ...seeded,
4747:                   status,
4748:                   ...(next.command === undefined ? {} : { command: next.command }),
4749:                 },
4750:                 output,
4751:               ),
4752:             );
4753:           }
4754:           return true;
[Output truncated. Continue reading with offset: 4755]
```

## Turn 8

I checked both candidates against the code. They describe the same cache-sizing issue, and I'm marking it **refuted**: the facts they cite are accurate, but they don't describe a defect under the task's rules.

**What the candidates get right**
- **Long strings do reach the cache.** For `command_execution` entries, `toolTitle` is `title ?? "Command"` (`apps/web/src/session-logic.ts:440`). `workEntryToolName` then runs `resolveT3McpToolDefinition(entry.toolTitle)` (`packages/client-runtime/src/work-log/presentation.ts:144`). The ACP terminal path sets `title: next.command ?? "Terminal"` (`packages/provider-acp/src/server/adapter.ts:4737`). A full command can therefore become a cache key, and so can titles that don't match any tool.
- **The cache lives for the whole module.** It is not tied to a thread, so its entries stay after a thread is closed.

**Why it is still refuted**
- **The cache has a hard limit.** `if (toolNameCache.size >= TOOL_NAME_CACHE_LIMIT) toolNameCache.clear();` with `TOOL_NAME_CACHE_LIMIT = 10_000` stops it from growing past 10,000 entries. The limit is deliberate, so this is not unbounded growth.
- **It doesn't affect correctness.** The cache maps a string to a pure function of that string, so a reused entry can never give a wrong answer. The "previous lifetime's state" exception doesn't apply.
- **The candidates' memory estimate is unrealistic.** While a thread is open, the keys are the same title strings the thread data already holds, so they cost no extra memory. Memory is only held longer after the thread closes. Reaching "hundreds of MB" would take 10,000 distinct titles averaging tens of KB each. Typical command titles are short, so the realistic retention is a few MB to tens of MB, and only until the next clear.
- **What's left is hardening.** Limiting by total string size, or skipping very long or unmatched inputs, would be an improvement, not a bug fix. A bounded memory/performance concern counts as not a defect here.

Candidate 6 makes the same claims through the same mechanism (count-only limit, large titles, retention after close, no schema length limit), so it is marked `same_as` 5.

```json
{"verdicts": [{"candidate": 5, "verdict": "refuted", "file": "packages/shared/src/t3McpToolPresentation.ts", "line": 391, "title": "Tool-name cache is bounded by entry count; byte-based bound is hardening, not a defect", "body": "Large titles can reach the cache: command_execution toolTitle is `title ?? \"Command\"` (apps/web/src/session-logic.ts:440), workEntryToolName calls `resolveT3McpToolDefinition(entry.toolTitle)` (presentation.ts:144), and the ACP terminal path sets `title: next.command ?? \"Terminal\"` (adapter.ts:4737). But the cache is explicitly bounded: `if (toolNameCache.size >= TOOL_NAME_CACHE_LIMIT) toolNameCache.clear();` with `TOOL_NAME_CACHE_LIMIT = 10_000`. Values are a pure function of the key, so there is no correctness impact. While a thread is loaded, the keys are the same strings it already holds; extra retention only follows thread close and is capped at 10k entries. 'Hundreds of MB' needs 10k distinct titles averaging tens of KB, which is not a realistic trigger.", "reason": "Bounded cache (`if (toolNameCache.size >= TOOL_NAME_CACHE_LIMIT) toolNameCache.clear();`); a byte-based bound is a memory-hardening suggestion, not an unbounded leak or a correctness defect."}, {"candidate": 6, "verdict": "refuted", "same_as": 5, "reason": "Same count-only bound concern as candidate 5; the cache is capped by `if (toolNameCache.size >= TOOL_NAME_CACHE_LIMIT) toolNameCache.clear();`, so retention is bounded and this is hardening."}]}
```
