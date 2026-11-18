# Session 11: merge

Model: anthropic/claude-opus-5-5 (high). Time: 0.8 min. Tokens: 12 input, 29911 cached, 5258 output.

## Prompt

````markdown
You prepare the final review of pull request #36918 in pingdotgg/t3code ("fix(cursor): resume stopped turns with Cursor's native resume action"). Several verifiers each checked a few candidates and confirmed the findings below. Because they worked separately, one defect can appear more than once, and one finding can describe more than one defect.

# Repository

The working directory is pingdotgg/t3code at commit 0ece6fc5d242adf8d676381f8b36da4b1ca75432, the head of this pull request. The branch `main` is at 9db3cb10916c81830efa0d0d7be6601d2fe51158. The changes under review are `git diff main...HEAD`, shown under "Diff" below. You can read any file and use `rg`. Do not edit files.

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

# Confirmed findings

[0] packages/provider-acp/src/server/adapter.ts:8398 Grok resume marker is cleared before turn setup can fail, so a failed Resume makes a retry unsupported
startTurnUnlocked does `const resumeSessionId = nativeResumeSessionId; nativeResumeSessionId = null;` before restartRuntimeAfterTeardownIfRequired, activateSession/configureSession (run when the Resume input's modelSelection or interaction mode differs from the active one) and validateModelSelection (which can fail with AcpModelSelectionError: "The requested model is not available in this session."). If any of these fails, no empty continuation prompt is sent and the live Grok process still holds the stopped turn. A retry then hits `turnInput.resume === true && (resumeSessionId !== requestedSessionId || ...)` and returns ProviderResumeUnsupportedError. A failed ordinary startTurn loses the marker the same way. Fix: clear the marker only once the prompt is dispatched, or restore it when setup fails.

[1] packages/provider-acp/src/server/adapter.ts:9500 Stopping a resumed Grok turn before a new tool call records no resume marker
The marker is set only when `context.tools.size > 0`, and every turn context, including a resumed one, starts with `tools: new Map()`. Stopping a resumed turn before Grok emits a new tool_call therefore leaves nativeResumeSessionId null, and a second Resume returns ProviderResumeUnsupportedError. This is only a defect if Grok would continue that twice-stopped native turn on an empty prompt. The flavor comment says Grok continues 'once the stopped turn reached a tool call', and the code cannot show whether Grok counts the tool call from the original attempt. A live Grok run (stop, resume, stop again before a tool call, then send an empty prompt) would confirm it.

[2] packages/provider-cursor/src/server/adapter.ts:2554 Resume replay decision can read the run before an in-flight checkpoint is persisted
In the bundled SDK, the cancelled completion path is `if(U.cancelled)return O="cancelled",void await A("CANCELLED")`. Unlike the finished and error paths, it does not `await this.checkpointPersistChain`, so saveCheckpoint/patchCheckpoint can still be running when the run reports cancelled. An immediate Resume runs `!(yield* runCheckpointed(interrupted.runId))`, sees no latestCheckpointRef, and chooses `resume = "replay"`. It then sends `dropped!.message`, while the SDK's send calls `checkpointStore.loadLatest` and may load a checkpoint that already contains the request, so the request is duplicated. This depends on timing (Stop during checkpoint persistence, Resume before patchCheckpoint finishes) and on whether the executor fires onCheckpoint around an abort.

[3] packages/provider-cursor/src/server/adapter.ts:2564 Stop racing completion marks a finished Cursor run interrupted, and Resume then sends a native ResumeAction
terminalStatus returns 'interrupted' whenever `if (context.interrupted) { return "interrupted"; }`, before checking result.status === 'finished'. finalizeTurn then stores interruptedPrompt, and on Resume the run is checkpointed, so `interrupted?.agent === agent.nativeThreadId || (yield* runCheckpointed()) ? ("native" as const)` calls agent.resume() on a conversation whose turn actually finished. Confirming this needs the Stop and completion race to happen and Cursor's ResumeAction to re-run or continue work on a finished checkpoint, which the code alone does not show.

[4] packages/provider-cursor/src/server/adapter.ts:2627 A stopped /compact resumes natively because of a stale interruptedPrompt from an earlier native resume
Trigger: stop request A after Cursor checkpointed it, then Resume. That is a native resume, and `if (!compacted && resume !== "native") { yield* Ref.set(interruptedPrompt, null); }` leaves A in the ref. Then run /compact and stop it before it checkpoints. Compaction has no prompt, so finalizeTurn neither replaces nor clears the ref. The orchestrator allows resuming any interrupted latest run, so Resume on the compaction runs `interrupted?.agent === agent.nativeThreadId || (yield* runCheckpointed()) ? ("native" as const)` and the stale A wins. Result: agent.resume() sends Cursor's ResumeAction, which continues the old request's conversation, instead of reporting that the stopped compaction cannot be resumed.

[5] packages/provider-pi/src/server/adapter.ts:2462 A refused Pi /t3-resume command finalizes the T3 turn as completed instead of failing
Trigger: Resume on a Pi thread where the t3-resume handler throws, for example 'Pi has no stopped turn to resume.' or 'Pi is still working.'. Real Pi (agent-session.js _tryExecuteExtensionCommand) catches the throw, emits `extension_error` with extensionPath `command:t3-resume`, returns true, and the RPC layer answers the prompt with `success(..., { disposition: "handled" })`. In the adapter, `emitExtensionError` only emits a failed system item and never sets `turn.failure`. The handled ack then hits `recordString(event["data"], "disposition") === "handled"` -> `responseTurn.promptMayBeCommandOnly = true` and schedules a settle probe. The probe sees Pi idle and calls `finalizeTurn`, which emits `status: interrupted ? "interrupted" : failure !== null ? "failed" : "completed"`, so the result is completed. The resume run reports success with nothing resumed and no ProviderResumeUnsupportedError, unlike the ACP and Cursor adapters. The new adapter test fakes agent_start/agent_end, so it never exercises this path.

[6] packages/provider-pi/src/server/adapter.ts:3120 Resumed Pi turn has no user entry, so rolling back to the stopped turn fails
Trigger: stop turn N, resume it (turn N+1 sends only `/${PI_T3_RESUME_COMMAND}`, which appends a custom_message entry), then roll back or restore to turn N. At finalize, captureTurnTreeRefs walks the new entries: `turnStartEntryId = turnWalk.userEntryIds.at(-1)` is undefined and entryCount > 0, so `nativeTurnRef` is undefined. The turn keeps `nativeTurnRef: providerRef(syntheticNativeTurnId, "weak")`, because piSessionEntries counts only `type === "message"` with role user. On rollback, piForkBoundary picks N+1 as the first later turn with a non-null ref and returns `uncaptured`. piUncapturedForkEntry walks from the leaf to N's strong user entry and finds no user entry in the window, so the rollback fails with `Pi turn ${boundary.turn.ordinal} has no captured session-tree entry and none was found in the session tree`. Users cannot discard a resumed Pi turn.

[7] packages/provider-pi/src/server/mcpExtensionSource.ts:319 Pi resume check ignores the trailing user message and refuses stops that left no aborted reply
The handler looks only at the latest assistant entry: `[...ctx.sessionManager.getBranch()].reverse().find((entry) => entry.type === "message" && entry.message.role === "assistant")` and throws unless its stopReason is aborted or error. It never checks whether a user message follows that entry. If the stopped turn left no aborted or error reply after its user message, resume is refused with 'Pi has no stopped turn to resume.' In that case the latest reply is the previous turn's `stop` or a `toolUse` reply. The opposite case, where an older aborted reply is accepted, ends up continuing the transcript correctly. Normally Pi's abort() awaits idle and persists an aborted assistant message. But T3's Stop uses `request({ type: "abort" }, 2_000).pipe(Effect.ignore)` and then `connection.terminate`, so a stop where abort does not settle within 2s (for example a tool that ignores the signal) leaves no aborted reply. Confirm by stopping a real Pi turn during a tool that ignores abort for more than 2s, then pressing Resume.

[8] packages/provider-pi/src/server/mcpExtensionSource.ts:319 Pi resume of a stopped prompt-less run (e.g. /compact) continues an older, abandoned aborted turn
Trigger: the user stops turn A (Pi records A's assistant reply with stopReason "aborted"), does not resume it, then sends /compact and stops it. Stopping a manual compaction terminates Pi (adapter.ts interruptTurn: `turn.manualCompactInFlight || nativeCompacting` -> `stopRequested = true; ... connection.terminate`), so no compaction entry or assistant message is written. The compact run is interrupted and is the latest executed run, so the orchestrator allows Resume (Orchestrator.ts only checks `source.status !== "interrupted"` / `latestExecutedRun(projection.runs)?.id !== source.id`). The provider turn was accepted, so ProviderTurnStartService calls `resumeTurn`, and the adapter sends `/t3-resume`. The handler takes `[...ctx.sessionManager.getBranch()].reverse().find((entry) => entry.type === "message" && entry.message.role === "assistant")`, which is A's aborted reply, accepts it because `stopReason` is "aborted", and calls `pi.sendMessage(..., { triggerTurn: true })`. Pi drops the aborted reply from the request, so the model answers A's old request. The resumed compaction never runs. Nothing ties the found assistant entry to the run being resumed.

[9] packages/provider-pi/src/server/mcpExtensionSource.ts:328 A refused Pi resume finishes as a completed run with only an error item
Trigger: a turn completes normally, then the user sends /compact and stops it (Pi is terminated and nothing is recorded), then presses Resume. The adapter sends `/t3-resume`. The handler sees stopReason "stop" and runs `throw new Error("Pi has no stopped turn to resume.")`. Pi's AgentSession._tryExecuteExtensionCommand catches the error, calls `this._extensionRunner.emitError({ extensionPath: `command:${commandName}`, event: "command", ... })` and `return true`, so the prompt is acknowledged with preflight "handled". In adapter.ts the turn has `promptMayBeCommandOnly` set (the payload starts with "/") and no agent activity, so the settle probe calls finalizeTurn. emitExtensionError only emits a failed error item and never sets `turn.failure`, so finalizeTurn emits `status: interrupted ? "interrupted" : failure !== null ? "failed" : "completed"` and the result is "completed". The adapter never surfaces ProviderResumeUnsupportedError or any failure. The user's Resume shows as a successful run, and because the stopped run is no longer the latest executed run, any later Resume is refused.

# Task

Produce the review with exactly one finding per distinct defect. A defect is one root cause: one code change fixes it. The author reads every finding, so the same root cause must not appear twice.

- Findings with the same root cause become one finding, even when they describe different triggers, symptoms, files or lines. Read the code to decide: when one change fixes both, merge them. Keep the location where the fix belongs, and list each symptom and the other locations in the body.
- A finding that describes several defects with different fixes becomes one finding per defect.
- Keep every defect. Do not drop a finding because it looks minor or because you doubt it; the verifiers already decided that. Do not add defects that are not in the list.

# Rules

1. The evaluation is frozen at 2026-11-14T14:25:03-06:00. Do not read the review comments, discussion or later commits of pull request #36918. Do not use content created after 2026-11-14T14:25:03-06:00.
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
I need to settle which findings to merge, so I'll check the relevant code before deciding. The first candidate pair, [5] and [9], looks like one root cause: a refused /t3-resume gets marked completed because emitExtensionError never sets a failure state. The fix seems to belong in the adapter's error-emitting path rather than in mcpExtensionSource.ts.

Now I'm weighing the remaining pairs: [7] and [8] share a handler, but their fixes differ, since one needs to account for a trailing user message and the other needs to tie the found turn to the run being resumed, so I'll keep them apart. I'm also noting that [9]'s refusal reporting overlaps with [8]'s compact-then-resume trigger.

I'm settling the remaining pairs: the Grok findings [0] and [1] need different fixes, so they stay apart. The three Cursor findings [2], [3], and [4] each have their own cause, so they stay separate too, and [6] stands alone. I'll do a quick check on the [5] location to be sure.


```

**grep** (completed)

```json
{
  "pattern": "emitExtensionError|promptMayBeCommandOnly = true|throw new Error\\(\"Pi has no stopped",
  "path": "packages/provider-pi/src/server"
}
```

Output:

```
Found 5 matches
/work/packages/provider-pi/src/server/mcpExtensionSource.ts:
  Line 328:         throw new Error("Pi has no stopped turn to resume.");


/work/packages/provider-pi/src/server/adapter.ts:
  Line 1805:       const emitExtensionError = Effect.fnUntraced(function* (event: PiRpcRecord) {

  Line 2359:             yield* emitExtensionError(event);

  Line 2464:               responseTurn.promptMayBeCommandOnly = true;

  Line 2540:               yield* emitExtensionError(extensionError);

```

## Turn 2

Thinking:

```
I'm folding findings 5 and 9 into one, since both describe a refused resume that still completes. For 7 and 8, the handler's assistant lookup is the issue: it skips a trailing user message, and it accepts an older aborted turn. The fix is to tie the check to the latest entries, so it only matches an aborted assistant message with no user message after it. I'm still sorting out the case where a stopped turn left no aborted reply at all.

I'm keeping 7 and 8 apart, since a check on the last message would accept 7 but still accept 8's aborted reply, so 8 needs to be tied to the run being resumed. For 9, the trigger refusal is right, but the outcome should be a failure, the same as 5, so I'll merge those two and look at adapter.ts around the emit path and line 2462 first.


```

**read** (completed)

```json
{
  "path": "packages/provider-pi/src/server/adapter.ts",
  "offset": 1800,
  "limit": 30
}
```

Output:

```
Read file packages/provider-pi/src/server/adapter.ts, lines 1800-1829
1800:             Effect.forkIn(scope),
1801:           );
1802:         }
1803:       });
1804: 
1805:       const emitExtensionError = Effect.fnUntraced(function* (event: PiRpcRecord) {
1806:         const state = threadState;
1807:         const turn = state?.activeTurn ?? null;
1808:         if (turn === null) {
1809:           outOfTurnExtensionErrors.push(event);
1810:           return;
1811:         }
1812:         const emittedAt = yield* DateTime.now;
1813:         const nativeItemId = `extension-error:${turn.providerTurn.id}:${turn.nextItemOrdinal}`;
1814:         const extensionName = piExtensionDisplayName(recordString(event, "extensionPath"));
1815:         const extensionEvent = recordString(event, "event");
1816:         const detail = recordString(event, "error")?.trim();
1817:         const message = [
1818:           `${extensionName} failed${extensionEvent === undefined ? "" : ` during ${extensionEvent}`}.`,
1819:           detail === undefined || detail.length === 0 ? undefined : detail.slice(0, 2_000),
1820:         ]
1821:           .filter((part): part is string => part !== undefined)
1822:           .join("\n\n");
1823:         const failure = makeProviderFailure({
1824:           message,
1825:           class: "provider_error",
1826:           retryable: false,
1827:         });
1828:         yield* emitItemNode(turn, nativeItemId, "system", "failed", emittedAt, emittedAt);
1829:         yield* emit({
[Output truncated. Continue reading with offset: 1830]
```

**read** (completed)

```json
{
  "path": "packages/provider-pi/src/server/mcpExtensionSource.ts",
  "offset": 305,
  "limit": 35
}
```

Output:

```
Read file packages/provider-pi/src/server/mcpExtensionSource.ts, lines 305-339
305:   pi.registerCommand(SERVICE_TIER_COMMAND, {
306:     description: "Set the service tier T3 Code sends with provider requests",
307:     handler: async (args) => {
308:       serviceTier = args.trim() || undefined;
309:     },
310:   });
311: 
312:   // Pi's own retry continues from the transcript without a new message, but RPC cannot reach it.
313:   // This starts the same context-only run: Pi already drops the stopped reply from the request,
314:   // and the empty marker that starts the run is removed before the model sees it.
315:   pi.registerCommand(RESUME_COMMAND, {
316:     description: "Continue the stopped turn from the current transcript",
317:     handler: async (_args, ctx) => {
318:       if (!ctx.isIdle()) throw new Error("Pi is still working.");
319:       const last = [...ctx.sessionManager.getBranch()]
320:         .reverse()
321:         .find((entry) => entry.type === "message" && entry.message.role === "assistant");
322:       const stopReason =
323:         last?.type === "message" && last.message.role === "assistant"
324:           ? last.message.stopReason
325:           : undefined;
326:       // Pi before 1.x records a stop during a tool as an error.
327:       if (stopReason !== "aborted" && stopReason !== "error") {
328:         throw new Error("Pi has no stopped turn to resume.");
329:       }
330:       pi.sendMessage({ customType: RESUME_COMMAND, content: [], display: false }, { triggerTurn: true });
331:     },
332:   });
333:   pi.on("context", (event) => ({
334:     messages: event.messages.filter(
335:       (message) => !(message.role === "custom" && message.customType === RESUME_COMMAND),
336:     ),
337:   }));
338: 
339:   pi.on("before_provider_request", (event, ctx) => {
[Output truncated. Continue reading with offset: 340]
```

## Turn 3

Thinking:

```
I've got nine findings to work with, numbered 0 through 9, with findings 5 and 9 combined into one item. I'm going to put together the output from that list now.


```

I merged two findings, which leaves nine defects from the ten confirmed findings.

- **Merged:** [5] and [9] share one cause. When the Pi `/t3-resume` command is refused, Pi turns the error into an `extension_error` event and still acknowledges the prompt as "handled". The adapter's `emitExtensionError` only emits a failed system item and never sets `turn.failure`, so the run ends as "completed". Making that handler mark the turn failed fixes both triggers, so they become one finding.
- **Kept separate:** [7] and [8] are both in the same Pi resume handler, but they need different fixes. [7] needs the handler to accept a stopped turn whose user message has no reply after it. [8] needs the handler to tie the assistant entry it finds to the run being resumed. Fixing one does not fix the other.
- **Kept separate:** [2], [3] and [4] all touch Cursor's choice between a native resume and a replay, but each has its own cause and fix.
- **Kept separate:** [0] and [1] both concern the Grok resume marker, but one clears it too early and the other never sets it, so each needs its own change.

```json
{"findings": [
{"file": "packages/provider-acp/src/server/adapter.ts", "line": 8398, "title": "Grok resume marker is cleared before turn setup can fail, so a failed Resume makes a retry unsupported", "body": "startTurnUnlocked runs `const resumeSessionId = nativeResumeSessionId; nativeResumeSessionId = null;` before restartRuntimeAfterTeardownIfRequired, activateSession/configureSession (run when the Resume input's model or interaction mode differs from the active one) and validateModelSelection (which can fail with AcpModelSelectionError \"The requested model is not available in this session.\"). If any of these fails, no empty continuation prompt is sent, and the live Grok process still holds the stopped turn. A retry then hits `turnInput.resume === true && (resumeSessionId !== requestedSessionId || ...)` and returns ProviderResumeUnsupportedError. A failed ordinary startTurn loses the marker the same way. Fix: clear the marker only after the prompt is dispatched, or restore it when setup fails.", "sources": [0]},
{"file": "packages/provider-acp/src/server/adapter.ts", "line": 9500, "title": "Stopping a resumed Grok turn before a new tool call records no resume marker", "body": "The resume marker is set only when `context.tools.size > 0`, and every turn context, including a resumed one, starts with `tools: new Map()`. Stopping a resumed turn before Grok emits a new tool_call leaves nativeResumeSessionId null, so a second Resume returns ProviderResumeUnsupportedError. The flavor comment says Grok continues 'once the stopped turn reached a tool call', and the code cannot show whether Grok counts the tool call from the original attempt. This is a defect only if Grok would continue the twice-stopped native turn on an empty prompt. A live run would confirm it: stop, resume, stop again before a tool call, then send an empty prompt.", "sources": [1]},
{"file": "packages/provider-cursor/src/server/adapter.ts", "line": 2554, "title": "Resume replay decision can read the run before an in-flight checkpoint is persisted", "body": "In the bundled SDK, the cancelled completion path is `if(U.cancelled)return O=\"cancelled\",void await A(\"CANCELLED\")`. Unlike the finished and error paths, it does not `await this.checkpointPersistChain`, so saveCheckpoint/patchCheckpoint can still be running when the run reports cancelled. An immediate Resume runs `!(yield* runCheckpointed(interrupted.runId))`, sees no latestCheckpointRef, and picks `resume = \"replay\"`. It then sends `dropped!.message`, while the SDK's send calls `checkpointStore.loadLatest` and may load a checkpoint that already contains the request, so the request is sent twice. This depends on timing: Stop lands during checkpoint persistence and Resume runs before patchCheckpoint finishes.", "sources": [2]},
{"file": "packages/provider-cursor/src/server/adapter.ts", "line": 2564, "title": "Stop racing completion marks a finished Cursor run interrupted, and Resume then sends a native ResumeAction", "body": "terminalStatus checks `if (context.interrupted) { return \"interrupted\"; }` before it checks result.status === 'finished'. When Stop races a run that actually finished, finalizeTurn stores interruptedPrompt. On Resume the run is checkpointed, so `interrupted?.agent === agent.nativeThreadId || (yield* runCheckpointed()) ? (\"native\" as const)` calls agent.resume() on a conversation whose turn already finished. Whether Cursor's ResumeAction then re-runs or continues work on the finished checkpoint depends on Cursor's runtime behavior.", "sources": [3]},
{"file": "packages/provider-cursor/src/server/adapter.ts", "line": 2627, "title": "A stopped /compact resumes natively because of a stale interruptedPrompt from an earlier native resume", "body": "Trigger: stop request A after Cursor checkpointed it, then Resume. That is a native resume, and `if (!compacted && resume !== \"native\") { yield* Ref.set(interruptedPrompt, null); }` leaves A in the ref. Next, run /compact and stop it before it checkpoints. Compaction has no prompt, so finalizeTurn neither replaces nor clears the ref. The orchestrator allows resuming any interrupted latest run, so Resume on the compaction evaluates `interrupted?.agent === agent.nativeThreadId || (yield* runCheckpointed()) ? (\"native\" as const)` and the stale A wins. agent.resume() then sends Cursor's ResumeAction and continues the old request's conversation, instead of reporting that the stopped compaction cannot be resumed.", "sources": [4]},
{"file": "packages/provider-pi/src/server/adapter.ts", "line": 1805, "title": "A refused Pi /t3-resume command finalizes the T3 turn as completed instead of failing", "body": "Trigger: press Resume on a Pi thread where the t3-resume handler throws. Examples are 'Pi has no stopped turn to resume.' (mcpExtensionSource.ts:328), for instance after a completed turn and then a stopped /compact, or 'Pi is still working.'. Pi's AgentSession._tryExecuteExtensionCommand catches the throw, emits `extension_error` with extensionPath `command:t3-resume`, returns true, and the prompt is acknowledged with `disposition: \"handled\"`. emitExtensionError only emits a failed system item and never sets `turn.failure`. The handled ack sets `responseTurn.promptMayBeCommandOnly = true` (adapter.ts:2464) and schedules a settle probe. The probe sees Pi idle and calls finalizeTurn, which emits `status: interrupted ? \"interrupted\" : failure !== null ? \"failed\" : \"completed\"`, so the result is completed. The Resume run shows as a success with nothing resumed and no ProviderResumeUnsupportedError, unlike the ACP and Cursor adapters. Because the stopped run is no longer the latest executed run, any later Resume is refused. The new adapter test fakes agent_start/agent_end, so it never exercises this path.", "sources": [5, 9]},
{"file": "packages/provider-pi/src/server/adapter.ts", "line": 3120, "title": "Resumed Pi turn has no user entry, so rolling back to the stopped turn fails", "body": "Trigger: stop turn N, resume it, then roll back or restore to turn N. Turn N+1 sends only `/${PI_T3_RESUME_COMMAND}`, which appends a custom_message entry. At finalize, captureTurnTreeRefs sets `turnStartEntryId = turnWalk.userEntryIds.at(-1)`, which is undefined while entryCount > 0, so nativeTurnRef is undefined. The turn keeps `nativeTurnRef: providerRef(syntheticNativeTurnId, \"weak\")`, because piSessionEntries counts only `type === \"message\"` entries with role user. On rollback, piForkBoundary picks N+1 as the first later turn with a non-null ref and returns `uncaptured`. piUncapturedForkEntry then walks from the leaf to N's strong user entry, finds no user entry in that window, and fails with `Pi turn ${boundary.turn.ordinal} has no captured session-tree entry and none was found in the session tree`. Users cannot discard a resumed Pi turn.", "sources": [6]},
{"file": "packages/provider-pi/src/server/mcpExtensionSource.ts", "line": 319, "title": "Pi resume check ignores the trailing user message and refuses stops that left no aborted reply", "body": "The handler looks only at the latest assistant entry: `[...ctx.sessionManager.getBranch()].reverse().find((entry) => entry.type === \"message\" && entry.message.role === \"assistant\")`. It throws unless that entry's stopReason is aborted or error, and it never checks whether a user message follows it. T3's Stop uses `request({ type: \"abort\" }, 2_000).pipe(Effect.ignore)` and then `connection.terminate`. A stop where abort does not settle within 2s, for example during a tool that ignores the signal, leaves no aborted reply after the user message. The latest reply is then the previous turn's `stop` or a `toolUse` reply, and resume is refused with 'Pi has no stopped turn to resume.' even though there is a stopped turn to continue. To confirm, stop a real Pi turn during a tool that ignores abort for more than 2s, then press Resume.", "sources": [7]},
{"file": "packages/provider-pi/src/server/mcpExtensionSource.ts", "line": 321, "title": "Pi resume of a stopped prompt-less run (e.g. /compact) continues an older, abandoned aborted turn", "body": "Trigger: stop turn A, so Pi records A's reply with stopReason \"aborted\", and do not resume it. Then send /compact and stop it. interruptTurn terminates Pi for a manual compaction, so no compaction entry or assistant message is written. The orchestrator allows Resume because the compact run is interrupted and is the latest executed run, so the adapter sends `/t3-resume`. The handler's `.find((entry) => entry.type === \"message\" && entry.message.role === \"assistant\")` returns A's aborted reply and accepts it, then calls `pi.sendMessage(..., { triggerTurn: true })`. The model answers A's old request, and the resumed compaction never runs. Nothing ties the assistant entry the handler finds to the run being resumed.", "sources": [8]}
]}
```
