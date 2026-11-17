# Session 6: verify

Model: anthropic/claude-opus-5-5 (high). Time: 0.6 min. Tokens: 18 input, 134819 cached, 3288 output.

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

[0] packages/shared/src/t3McpToolPresentation.ts:384 Tool-name cache also lives in the long-running server process, shared across all threads and providers
The PR presents the cache as a client timeline optimization, but resolveT3McpToolName also runs in the server and desktop host process: resolveT3McpToolId is called from provider-acp/src/server/adapter.ts:3995, provider-opencode/src/server/toolItems.ts:16, shared/src/orchestrationV2PendingBackgroundWork.ts:73 and shared/src/toolOutput.ts:189, and resolveT3McpToolDefinition from provider-core/src/server/mcpToolPresentation.ts:41. The module-level Map therefore lasts as long as the server, across every environment, thread and provider session, keeping every distinct tool name a provider reports (including names that are not T3 tools) until it reaches 10,000 and is cleared all at once. Trigger: a long-running `npx t3` or desktop host serving many sessions with many distinct MCP server.tool names. Result: memory that lives for the whole server process and an occasional full clear, a cost the PR's client-only benchmarks do not cover. Server inputs are usually short names, so the impact is likely small.

[1] packages/shared/src/t3McpToolPresentation.ts:391 Whole-cache eviction thrashes on very long threads
A timeline with more than 10,000 distinct tool titles or labels can exceed the cache capacity in a single derivation. SummarizeToolGroup resolves names again on subsequent streamed updates, in timeline order; clearing the entire map when it fills means the next traversal misses the names evicted on the previous traversal and repeatedly reparses them. For sufficiently large threads this defeats the tool-name optimization precisely on streaming updates, while adding Map operations and repeated whole-cache clears. The reported 2,000-item benchmark does not exercise this boundary.

[2] packages/shared/src/t3McpToolPresentation.ts:391 Whole-cache eviction thrashes on a working set over the limit
When a long timeline has more than 10,000 distinct names or provider-supplied titles, deriving it in the same order on each streamed update repeatedly fills and clears the entire cache. The next traversal starts with entries that were just evicted, so they miss and evict the remainder in turn. This removes the intended parsing savings for the long-thread case while adding map operations and repeated full clears. The shared cache can reach the same state through activity in other threads as well.

[3] packages/shared/src/t3McpToolPresentation.ts:392 Bound the size of cached input strings, not just their count
The cache retains each raw input string until 10,000 distinct inputs have been inserted, including strings that are not tool names. Work-entry presentation passes provider titles and labels such as todo text to this resolver, and those strings are not length-bounded here. Opening threads with many large, distinct titles can therefore retain hundreds of megabytes after the threads are closed, potentially exhausting memory on mobile; the entry-count limit does not bound the retained bytes. Avoid caching oversized inputs or bound the cache by retained size.

[4] packages/shared/src/t3McpToolPresentation.ts:392 Bound cached tool names by size, not only by count
The cache retains every input string, including unrecognized names, until 10,000 distinct strings have been seen. These inputs are not necessarily short tool names: web work entries pass provider titles and labels, and ACP terminal titles can be the full command. A thread containing large, distinct commands or tool titles can therefore leave substantial memory retained after the thread is closed or deleted, particularly on mobile. The entry-count limit does not bound the size of the retained strings; skip caching oversized inputs or impose a byte budget.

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
  "pattern": "resolveT3McpToolName|function resolveT3McpTool|resolveT3McpToolId\\(|resolveT3McpToolDefinition\\(",
  "path": "packages"
}
```

Output:

```
Found 24 matches
/work/packages/client-runtime/src/work-log/presentation.ts:
  Line 144:   return resolveT3McpToolDefinition(entry.toolTitle) ? entry.toolTitle : entry.label;

  Line 167: function resolveT3McpToolPresentation(

  Line 233:   const definition = resolveT3McpToolDefinition(

  Line 274:     resolveT3McpToolDefinition(workEntryToolName(entry)) &&

  Line 612:       resolveT3McpToolDefinition(workEntryToolName(entry)) === null,


/work/packages/provider-core/src/server/mcpToolPresentation.ts:
  Line 41:   if (server && tool && resolveT3McpToolDefinition(`${server}.${tool}`)) return {};


/work/packages/provider-opencode/src/server/toolItems.ts:
  Line 16:   if (resolveT3McpToolId(toolName) !== null) return "dynamic_tool";


/work/packages/provider-acp/src/server/adapter.ts:
  Line 3995:             const isHtmlRender = resolveT3McpToolId(toolName) === HTML_RENDER_TOOL_NAME;


/work/packages/shared/src/toolOutput.ts:
  Line 189:   if (resolveT3McpToolId(item.toolName) !== HTML_RENDER_TOOL_NAME) return undefined;


/work/packages/shared/src/t3McpToolPresentation.ts:
  Line 387: function resolveT3McpToolName(value: string): string | null {

  Line 429: export function resolveT3McpToolId(toolName: string | null | undefined): string | null {

  Line 430:   const name = toolName == null ? null : resolveT3McpToolName(toolName);

  Line 451: export function resolveT3McpToolDefinition(

  Line 455:   const name = toolName == null ? null : resolveT3McpToolName(toolName);

  Line 478:   const definition = resolveT3McpToolDefinition(toolName, input);

  Line 480:   const summarize = ACTION_SUMMARIES[resolveT3McpToolName(toolName!) ?? ""];

  Line 485: export function resolveT3McpToolPresentation(

  Line 489:   const definition = resolveT3McpToolDefinition(toolName, input);


/work/packages/shared/src/orchestrationV2PendingBackgroundWork.ts:
  Line 73:     const tool = resolveT3McpToolId(item.toolName);


/work/packages/shared/src/t3McpToolPresentation.test.ts:
  Line 47:       resolveT3McpToolDefinition("mcp__t3-code__preview_act", { action: "type" })?.labels,

  Line 48:     ).toEqual(resolveT3McpToolDefinition("preview_type")?.labels);

  Line 49:     expect(resolveT3McpToolDefinition("t3_thread_transfer", { action: "fork" })?.displayName).toBe(

  Line 50:       resolveT3McpToolDefinition("t3_thread_fork")?.displayName,

  Line 52:     expect(resolveT3McpToolDefinition("preview_act", { action: "unknown" })?.labels[2]).toBe(

```

**read** (completed)

```json
{
  "path": "packages/shared/src/t3McpToolPresentation.ts",
  "offset": 370,
  "limit": 90
}
```

Output:

```
Read file packages/shared/src/t3McpToolPresentation.ts, lines 370-459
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
… (420 more characters in traces.json.gz)
```

## Turn 2

**read** (completed)

```json
{
  "path": "packages/client-runtime/src/work-log/presentation.ts",
  "offset": 135,
  "limit": 150
}
```

Output:

```
Read file packages/client-runtime/src/work-log/presentation.ts, lines 135-284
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
200:   const number = urlTarget?.link.number ?? input?.number;
201:   const { shortLabel } = (urlTarget?.definition ?? sourceControlClients.get(undefined))
202:     .changeRequest;
203:   const target =
204:     actionKind !== undefined &&
205:     actionKind !== "list-prs" &&
206:     typeof number === "number" &&
207:     Number.isSafeInteger(number) &&
208:     number > 0
209:       ? `${shortLabel} #${number}`
210:       : detail;
211:   return {
212:     displayName: `${verb} ${target}`,
213:     icon: definition.icon,
214:     ...(actionKind === undefined ? {} : { action: actionKind }),
215:   };
216: }
217: 
218: export function liveActivityToolStatus(status: string | undefined, presentTense: boolean) {
219:   if (status === "failed" || status === "declined" || status === "stopped" || status === "idle") {
220:     return status;
221:   }
222:   if (presentTense || status === "inProgress") return "inProgress";
223:   return "completed";
224: }
225: 
226: export function resolveWorkEntryToolPresentation(
227:   entry: Pick<
228:     WorkLogPresentationEntry,
229:     "label" | "toolTitle" | "toolData" | "toolLifecycleStatus" | "structuredPayload"
230:   >,
231:   fallbackStatus?: "inPr
… (2376 more characters in traces.json.gz)
```

## Turn 3

**grep** (completed)

```json
{
  "pattern": "label:",
  "path": "packages/client-runtime/src/work-log"
}
```

Output:

```
Found 11 matches
/work/packages/client-runtime/src/work-log/presentation.test.ts:
  Line 42:     label: "Read",

  Line 84:       label: "Thinking",

  Line 97:       label: "Ran command",

  Line 117:       label: "T3-code.t3_project_clone",

  Line 128:       label: "T3-code.task_status",

  Line 152:         label: "Tool call complete",

  Line 160:     const entry = { label: "T3-code.preview_click" };

  Line 183:         label: "T3-code.link_pull_request",

  Line 201:         label: "preview_click",


/work/packages/client-runtime/src/work-log/presentation.ts:
  Line 86:   readonly label: string;

  Line 583:           label: toolGroupActionLabel(

```

## Turn 4

**grep** (completed)

```json
{
  "pattern": "toolTitle[:=]|toolTitle \\?\\?|label: (item|activity|payload)",
  "path": ".",
  "include": "*.ts",
  "limit": 40
}
```

Output:

```
Found 29 matches
/work/packages/provider-muse/src/server/adapter.ts:
  Line 712:               label: item.objective ?? item.entryId ?? item.fallbackText,


/work/apps/desktop/src/electron/ElectronMenu.ts:
  Line 167:         label: item.label,


/work/apps/mobile/src/lib/threadActivity.ts:
  Line 730:         toolTitle: title ?? "Command",

  Line 737:         toolTitle: title ?? "File change",

  Line 744:         toolTitle: title ?? "File search",

  Line 751:         toolTitle: title ?? "Web search",

  Line 766:         toolTitle: title ?? item.toolName ?? "Tool",


/work/packages/effect-codex-app-server/src/_generated/schema.gen.ts:
  Line 46124:       toolTitle: Schema.optionalKey(Schema.Union([Schema.String, Schema.Null])),

  Line 46286:         toolTitle: Schema.optionalKey(Schema.Union([Schema.String, Schema.Null])),

  Line 46409:         toolTitle: Schema.optionalKey(Schema.Union([Schema.String, Schema.Null])),


/work/apps/web/src/session-logic.ts:
  Line 440:         toolTitle: title ?? "Command",

  Line 452:         toolTitle: title ?? "File change",

  Line 461:         toolTitle: title ?? "File search",

  Line 469:         toolTitle: title ?? "Web search",

  Line 482:         label: item.message,

  Line 513:         toolTitle: title ?? item.toolName ?? "Tool",

  Line 625:           label: item.summary,


/work/apps/mobile/src/features/threads/sidebar-native-header-items.ts:
  Line 21:           label: item.title,

  Line 28:           label: item.title,


/work/packages/client-runtime/src/work-log/presentation.test.ts:
  Line 153:         toolTitle: "Inspect the current page",


/work/packages/client-runtime/src/work-log/presentation.ts:
  Line 325:       /\bgrep\b/i.test(normalizeCompactToolLabel(entry.toolTitle ?? entry.label)))

  Line 359:     title: entry.toolTitle ?? entry.label,


/work/.repos/alchemy-effect/packages/alchemy/test/AWS/GeoPlaces/handler.ts:
  Line 97:             label: items[0]?.Address?.Label,


/work/apps/web/src/components/chat/MessagesTimeline.logic.ts:
  Line 105:   if (entry.itemType === "web_search") return entry.toolTitle ?? "Web search";


/work/apps/server/src/orchestration-v2/Adapters/CodexAdapterV2.ts:
  Line 5051:                             label: payload.item.command,


/work/apps/server/src/secrets/SecretRequests.ts:
  Line 136:           label: item.label,


/work/.repos/alchemy-effect/packages/alchemy/test/AWS/Geo/handler.ts:
  Line 81:             label: items[0]?.Address?.Label,


/work/.repos/alchemy-effect/packages/alchemy/src/AWS/OAM/Link.ts:
  Line 195:                   label: item.Label ?? "",

  Line 225:                 label: item.Label ?? "",

```

## Turn 5

**read** (completed)

```json
{
  "path": "apps/web/src/session-logic.ts",
  "offset": 400,
  "limit": 240
}
```

Output:

```
Read file apps/web/src/session-logic.ts, lines 400-639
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
460:         ...(item.pattern ? { detail: item.pattern } : {}),
461:         toolTitle: title ?? "File search",
462:         toolData: item,
463:       };
464:     case "web_search":
465:       return {
466:         ...common,
467:         label: title ?? "Searched the web",
468:         ...(item.patterns?.length ? { detail: item.patterns.join(", ") } : {}),
469:         toolTitle: title ?? "Web search",
470:         toolData: item,
471:       };
472:     case "checkpoint":
473:       return {
474:         ...common,
475:         label: title ?? "Checkpoint captured",
476:         changedFiles: item.files.map((file) => file.path),
477:         toolData: item,
478:       };
479:     case "system_notice":
480:       return {
481:         ...common,
482:         label: item.message,
483:         sourceActivityKind: "runtime.warning",
484:       };
485:     case "error": {
486:       const presentation = providerErrorPresentation(item);
487:       return {
488:         ...common,
489:         ...presentation,
490:         ...(item.failure.class === "usage_limit" && item.status !== "completed"
491:           ? { sourceActivityKind: "runtime.warning" }
492:           : item.retry === undefined
493:             ? { sourceActivityKind: "runtime.error" }
494:             : {}),
495:         toolData: item,
496:       };
497:     }
498:     case "dynamic_tool": {
499:       const classified = classifyToolActivity({
500:         itemType: "dynamic_tool_call",
501:         data: { toolName: item.toolName ?? undefined, input: item.input },
502:       });
503:       const [readPath] = collectToolFilePaths({ input: item.input });
504:       return {
505:         ...common,
506:         label:
507:           title ??
508:           (classified === "read"
509:             ? formatReadToolLabel(readPath ?? "")
510:             : classified === "search"
… (5587 more characters in traces.json.gz)
```

## Turn 6

I checked all five candidates against the code and refuted each one. They all point at the new module-level cache in `packages/shared/src/t3McpToolPresentation.ts`. Two things hold for every case:

- **Bounded size:** lines 391–392 cap it by count: `if (toolNameCache.size >= TOOL_NAME_CACHE_LIMIT) toolNameCache.clear(); toolNameCache.set(value, name);`
- **No wrong output:** `parseT3McpToolName` returns the same result for the same string every time, so a cached value is never stale. It is also never wrong for a later thread, environment or session.

Since the memory is capped and the output is unchanged, the only cost is performance with a ceiling. The task's rules don't count that as a defect.

- **[0] Cache lives in the server process:** True. `resolveT3McpToolId` and `resolveT3McpToolDefinition` are also called from server-side provider code, so the cache lasts as long as the server. But it holds at most 10,000 pure input-to-output entries, and server inputs are mostly short tool names.
- **[1] Whole-cache clear thrashes on very long threads:** Thrashing needs more than 10,000 distinct titles or labels in one timeline pass. Even then, each miss just parses the name the way the code did before this PR, plus a cheap map lookup. The PR also memoizes `toolGroupAction` and the failure checks per entry in a `WeakMap`, so entries that haven't changed don't re-resolve their names on each streamed update.
- **[2]:** Same issue as [1].
- **[3] Cached strings not bounded by size:** Labels and titles can be longer than tool names (todo text, system notices, provider titles). Retained memory is still capped by the 10,000-entry limit. Those strings already live in thread state while the thread is open. The "hundreds of megabytes" scenario needs thousands of very large, distinct titles. Limiting by bytes as well would be extra hardening, not a fix for a bug.
- **[4]:** Same issue as [3].

```json
{"verdicts": [{"candidate": 0, "verdict": "refuted", "same_as": null, "reason": "Pure, deterministic memo (input string -> parsed tool name) with a hard count cap: `if (toolNameCache.size >= TOOL_NAME_CACHE_LIMIT) toolNameCache.clear();`. Living in the server process yields no wrong result and bounded memory; this is a bounded performance/hardening concern, not a defect."}, {"candidate": 1, "verdict": "refuted", "same_as": null, "reason": "Only a bounded performance concern: past 10,000 distinct names, misses fall back to the pre-PR parse (`const name = parseT3McpToolName(value);`) plus cheap Map operations. Output is unchanged and nothing is unbounded. The per-entry WeakMap memo (`checksFor(entry).action ??= computeToolGroupAction(entry)`) also stops unchanged entries from re-resolving names on each update."}, {"candidate": 2, "verdict": "refuted", "same_as": 1, "reason": "Same whole-cache-clear thrash concern as candidate 1; bounded performance only, with correct results."}, {"candidate": 3, "verdict": "refuted", "same_as": null, "reason": "Retention is capped at 10,000 entries (`if (toolNameCache.size >= TOOL_NAME_CACHE_LIMIT) toolNameCache.clear();`). Results are deterministic and the strings are ordinary titles and labels already held in thread state. A byte budget would be optional hardening, not a fix for an unbounded or incorrect behavior."}, {"candidate": 4, "verdict": "refuted", "same_as": 3, "reason": "Same retained-string-size concern as candidate 3; count-bounded memo, hardening only."}]}
```
