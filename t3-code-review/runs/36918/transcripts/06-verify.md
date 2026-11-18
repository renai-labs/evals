# Session 6: verify

Model: anthropic/claude-opus-5-5 (high). Time: 0.6 min. Tokens: 16 input, 94548 cached, 2997 output.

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

[0] packages/provider-acp/src/server/adapter.ts:8398 A failed Grok resume attempt consumes the only native resume token
The stopped-session marker is cleared before session configuration and model validation. If either fails—for example, the user selects an invalid or unavailable model before pressing Resume—no prompt has been sent and the live Grok process still holds the stopped turn, but a subsequent retry with a valid model fails as unsupported because the marker is already null.

[1] packages/provider-acp/src/server/adapter.ts:8398 Do not consume Grok's resume state before the prompt starts
The stopped-session marker is cleared before session configuration and the rest of turn setup can fail. For example, if changing the model for Resume is rejected or a setup operation fails, no continuation prompt was sent, but retrying Resume now reports unsupported because the marker was already consumed. A failed ordinary start can likewise discard the marker without replacing the stopped turn.

[2] packages/provider-acp/src/server/adapter.ts:8398 Preserve Grok's resume eligibility until the continuation actually starts
After stopping a Grok turn that reached a tool call, a resume attempt clears nativeResumeSessionId before configuring and validating the selected model. If configuration or validation fails, no continuation prompt has been sent and the live Grok process still holds the stopped turn, but a subsequent resume attempt fails with ProviderResumeUnsupportedError because the marker was already consumed. A failed ordinary turn start can erase the same marker as well.

[3] packages/provider-acp/src/server/adapter.ts:8398 A failed resume attempt consumes Grok's only resume eligibility
The saved session ID is cleared before the subsequent session activation, configuration, and prompt setup succeed. If any of those operations fails transiently, retrying Resume sees a null resumeSessionId and reports ProviderResumeUnsupportedError even though the same live Grok process still has the stopped turn. Preserve the marker until the continuation is actually accepted, or restore it on failure.

[4] packages/provider-acp/src/server/adapter.ts:9500 Stopping a resumed Grok turn before it reaches a new tool call makes it non-resumable
Eligibility uses context.tools.size > 0 on the current T3 turn context. After Resume, the resumed turn gets a fresh tools map. If the user stops it again before Grok emits a new tool_call, no marker is recorded, although the live Grok process still holds the original stopped turn that did reach a tool call (now with its own interruption framing). A second Resume returns ProviderResumeUnsupportedError. The marker should carry forward the native turn's eligibility, not only tool calls seen in the latest T3 attempt.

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
I'm opening the diff for the adapter file in the provider-acp server package to see what changed.


```

**shell** (completed)

```sh
git diff main...HEAD -- packages/provider-acp/src/server/adapter.ts packages/provider-grok/src/server/adapter.ts
```

Output:

```
diff --git a/packages/provider-acp/src/server/adapter.ts b/packages/provider-acp/src/server/adapter.ts
index 0875b039d..712684c4c 100644
--- a/packages/provider-acp/src/server/adapter.ts
+++ b/packages/provider-acp/src/server/adapter.ts
@@ -604,6 +604,11 @@ export interface AcpAdapterV2Flavor {
   readonly restartRuntimeOnEveryInterrupt?: boolean;
   readonly terminateRuntimeProcessGroupOnInterrupt?: boolean;
   readonly preserveRuntimeOnSettledInterrupt?: boolean;
+  /**
+   * After a cancel, the live agent answers an empty prompt by continuing the stopped turn with
+   * its own interruption framing. Grok does this once the stopped turn reached a tool call.
+   */
+  readonly resumesStoppedTurnOnEmptyPrompt?: boolean;
   readonly enablePostSettleContinuation?: boolean;
   /** Settle on native idle after the accepted user echo, only on negotiated ACP v2. */
   readonly followAgentWorkState?: boolean;
@@ -2102,6 +2107,8 @@ export const makeAcpAdapterV2 = Effect.fn("makeAcpAdapterV2")(function* (
           flavor.compactSession !== undefined ||
           flavor.compactViaAdvertisedCommand === true;
         const runtimeRestartRequired = yield* Ref.make(false);
+        // The session whose stopped turn this live process can continue natively.
+        let nativeResumeSessionId: string | null = null;
         const runtimeTeardownState = yield* Ref.make<AcpRuntimeTeardownState>({ _tag: "Idle" });
         const runtimeCallbackGeneration = yield* Ref.make(0);
         const runtimeCallbackGenerationCounter = yield* Ref.make(0);
@@ -7189,6 +7196,7 @@ export const makeAcpAdapterV2 = Effect.fn("makeAcpAdapterV2")(function* (
         });
 
         const restartAcpRuntime = Effect.fnUntraced(function* (threadId: ThreadId | null) {
+          nativeResumeSessionId = null;
           yield* spawnAcpRuntime(threadId);
           yield* wireAcpRuntimeHandlers(runtime, yield* Ref.get(runtimeCallbackGeneration));
         });
@@ -8386,6 +8394,17 @@ export const makeAcpAdapterV2 = Effect.fn("makeAcpAdapterV2")(function* (
             // load/resume can invoke client methods; install the incoming policy before activation.
             latestRuntimePolicy = turnInput.runtimePolicy;
             const requestedSessionId = yield* nativeThreadId(driver, turnInput.providerThread);
+            const resumeSessionId = nativeResumeSessionId;
+            nativeResumeSessionId = null;
+            if (
+              turnInput.resume === true &&
+              (resumeSessionId !== requestedSessionId || (yield* Ref.get(runtimeRestartRequired)))
+            ) {
+              return yield* new ProviderAdapter.ProviderResumeUnsupportedError({
+                driver,
+                providerThreadId: turnInput.providerThread.id,
+              });
+            }
             const restartAfterInterrupt = yield* restartRuntimeAfterTeardownIfRequired(
               turnInput.threadId,
             );
@@ -8473,7 +8492,14 @@ export const makeAcpAdapterV2 = Effect.fn("makeAcpAdapterV2")(function* (
             );
             const promptParts = isContinuationTurn
               ? null
-              : yield* resolvePromptParts(turnInput, requestedSessionId);
+              : turnInput.resume === true
+                ? {
+                    prompt: [],
+                    instructionState: undefined,
+                    runtimeInstructions: undefined,
+                    compactionMarker: undefined,
+                  }
+                : yield* resolvePromptParts(turnInput, requestedSessionId);
             const startedAt = yield* DateTime.now;
             const nativeTurnId = `${requestedSessionId}:turn:${turnInput.providerTurnOrdinal}`;
             const providerTurnId = deriveProviderTurnId(nativeTurnId);
@@ -9124,6 +9150,12 @@ export const makeAcpAdapterV2 = Effect.fn("makeAcpAdapterV2")(function* (
               ),
           ),
           startTurn,
+          ...(flavor.resumesStoppedTurnOnEmptyPrompt === true
+            ? {
+   
… (2309 more characters in traces.json.gz)
```

## Turn 2

Thinking:

```
I'm going to read the startTurn code past line 8398 to find any steps that could fail between clearing the state and sending the prompt.


```

**shell** (completed)

```sh
sed -n 8370,8640p packages/provider-acp/src/server/adapter.ts
```

Output:

```
          yield* Ref.set(activeSessionSetup, null);
          yield* Ref.set(activeSelection, null);
          yield* Ref.set(activeInteractionMode, null);
          // A failed prompt may have been dropped, so the fresh runtime sends T3's notes again.
          yield* Ref.set(promptInstructionStates, new Map());
          yield* Ref.set(promptRuntimeInstructions, new Map());
          yield* Ref.set(compactionMarkers, new Map());
          yield* Ref.set(completedCompactionIds, new Set());
          yield* Ref.set(snapshot, emptySnapshotState());
          return true;
        });

        const startTurnUnlocked = Effect.fn("AcpAdapterV2.startTurn")(
          function* (turnInput: ProviderAdapter.ProviderAdapterV2TurnInput) {
            yield* awaitRuntimeTeardown();
            const existing = yield* Ref.get(activeTurn);
            if (existing !== null) {
              return yield* new ProviderAdapter.ProviderAdapterProtocolError({
                driver,
                detail: `ACP provider turn ${existing.providerTurnId} is still active`,
                reason: "previous_turn_active",
              });
            }
            useProviderThreadIdentity(turnInput.providerThread);
            // load/resume can invoke client methods; install the incoming policy before activation.
            latestRuntimePolicy = turnInput.runtimePolicy;
            const requestedSessionId = yield* nativeThreadId(driver, turnInput.providerThread);
            const resumeSessionId = nativeResumeSessionId;
            nativeResumeSessionId = null;
            if (
              turnInput.resume === true &&
              (resumeSessionId !== requestedSessionId || (yield* Ref.get(runtimeRestartRequired)))
            ) {
              return yield* new ProviderAdapter.ProviderResumeUnsupportedError({
                driver,
                providerThreadId: turnInput.providerThread.id,
              });
            }
            const restartAfterInterrupt = yield* restartRuntimeAfterTeardownIfRequired(
              turnInput.threadId,
            );
            const needsSessionActivation =
              (yield* Ref.get(activeSessionId)) !== requestedSessionId || restartAfterInterrupt;
            if (needsSessionActivation) {
              const activated = yield* activateSession(requestedSessionId, turnInput.threadId);
              yield* Ref.set(activeSessionId, activated.sessionId);
              yield* setActiveSessionSetup(activated);
              yield* configureSession(activated, turnInput.modelSelection, turnInput.runtimePolicy);
              yield* Ref.set(activeSelection, turnInput.modelSelection);
              yield* Ref.set(activeInteractionMode, turnInput.runtimePolicy.interactionMode);
            } else {
              const configuredSelection = yield* Ref.get(activeSelection);
              const configuredInteractionMode = yield* Ref.get(activeInteractionMode);
              if (
                configuredSelection === null ||
                !modelSelectionsEqual(configuredSelection, turnInput.modelSelection) ||
                configuredInteractionMode !== turnInput.runtimePolicy.interactionMode
              ) {
                const currentSessionSetup = yield* Ref.get(activeSessionSetup);
                if (currentSessionSetup === null) {
                  return yield* new ProviderAdapter.ProviderAdapterProtocolError({
                    driver,
                    detail: `ACP session ${requestedSessionId} has no active setup metadata`,
                  });
                }
                yield* configureSession(
                  currentSessionSetup,
                  turnInput.modelSelection,
                  turnInput.runtimePolicy,
                );
                yield* Ref.set(activeSelection, turnInput.modelSelection);
                yield* Ref.set(activeInteractionMode, turnInput.runtimePolicy.interactionMode);
              }
            }
            // Checked after activation: a l
… (9613 more characters in traces.json.gz)
```

**shell** (completed)

```sh
sed -n 9440,9530p packages/provider-acp/src/server/adapter.ts; grep -n "resume" packages/provider-acp/src/server/adapter.ts | head -50
```

Output:

```
                    );
                    if (transition === undefined) return;
                    const {
                      context,
                      restartRuntime,
                      hardRestart,
                      teardownBarrier,
                      settledSoftInterrupt,
                    } = transition;
                    const poisonTeardown = Effect.fnUntraced(function* (
                      detail: string,
                      payload?: unknown,
                    ) {
                      const error = new ProviderAdapter.ProviderAdapterProtocolError({
                        driver,
                        detail,
                        ...(payload === undefined ? {} : { payload }),
                      });
                      yield* Ref.set(runtimeTeardownState, { _tag: "Failed", error });
                      yield* Deferred.fail(teardownBarrier!, error).pipe(Effect.ignore);
                      return error;
                    });
                    const runTransition = Effect.gen(function* () {
                      context.interrupted = true;
                      if (hardRestart || turnInput.requestRuntimeRestart === true) {
                        yield* quarantineStoppedRun();
                      }
                      yield* cancelPendingRuntimeRequests();
                      // Finalize before killing so projection catches up and concurrent interrupts see activeTurn cleared.
                      if (
                        (hardRestart || context.promptSettled || settledSoftInterrupt) &&
                        !context.finalized
                      ) {
                        yield* finalizeTurn(context, "interrupted");
                      }
                      if (hardRestart) {
                        if (runtime.terminateProcessGroup === undefined) {
                          return yield* poisonTeardown(
                            "ACP runtime does not expose its required process-group teardown; the session is poisoned",
                          ).pipe(Effect.flatMap(Effect.fail));
                        }
                        const teardownExit = yield* runtime.terminateProcessGroup!.pipe(
                          Effect.exit,
                        );
                        if (Exit.isFailure(teardownExit)) {
                          return yield* poisonTeardown(
                            "ACP runtime process-group teardown failed; the session is poisoned",
                            Cause.squash(teardownExit.cause),
                          ).pipe(Effect.flatMap(Effect.fail));
                        }
                        yield* Ref.set(runtimeRestartRequired, true);
                        yield* Ref.set(runtimeTeardownState, { _tag: "Idle" });
                        yield* Deferred.succeed(teardownBarrier!, undefined).pipe(Effect.ignore);
                      } else {
                        // Settled soft interrupts have no prompt to cancel; cancel could kill background subagents.
                        if (!settledSoftInterrupt && (yield* promptStillRunsAfterHold(context))) {
                          yield* runtime.cancel;
                          if (
                            flavor.resumesStoppedTurnOnEmptyPrompt === true &&
                            turnInput.requestRuntimeRestart === true &&
                            context.tools.size > 0
                          ) {
                            nativeResumeSessionId = context.nativeThreadId;
                          }
                        }
                        if (restartRuntime && flavor.restartRuntimeAfterInterrupt === true) {
                          yield* Ref.set(runtimeRestartRequired, true);
                        }
                      }
                      const stopped = yield* Deferred.await(context.completed).pipe(
                        Effect.timeoutOption(ACP_STOP_CONFIRM_TIMEOUT_MS),
                      );
                      /
… (2596 more characters in traces.json.gz)
```

## Turn 3

Thinking:

```
I'm checking whether clearing the marker before a failed ordinary start actually matters. If a normal message clears it, that's intended, but a start that fails before the prompt is sent would lose the marker too, which is the same defect. Next I want to see whether "configure session fails" is realistic, so I'm looking at what validateModelSelection checks and how Resume gets its model selection.

I'm now checking whether resumeTurnInput takes the thread's current model selection, so I'm looking at how Resume gets its model choice.


```

**shell** (completed)

```sh
grep -rn "resumeTurnInput\|ProviderAdapterV2ResumeTurnInput" packages apps --include=*.ts | grep -v test | head; grep -n "const validateModelSelection" -A25 packages/provider-acp/src/server/adapter.ts
```

Output:

```
packages/provider-opencode/src/server/v2/adapter.ts:4711:      resumeTurn: (input) => runtime.startTurn(ProviderAdapter.resumeTurnInput(input)),
packages/provider-opencode/src/server/adapter.ts:3398:          resumeTurn: (input) => runtimeSession.startTurn(ProviderAdapter.resumeTurnInput(input)),
packages/provider-core/src/server/ProviderAdapter.ts:558:export type ProviderAdapterV2ResumeTurnInput = Omit<
packages/provider-core/src/server/ProviderAdapter.ts:565:export function resumeTurnInput(
packages/provider-core/src/server/ProviderAdapter.ts:566:  input: ProviderAdapterV2ResumeTurnInput,
packages/provider-core/src/server/ProviderAdapter.ts:740:    input: ProviderAdapterV2ResumeTurnInput,
packages/provider-acp/src/server/adapter.ts:9155:                resumeTurn: (input: ProviderAdapter.ProviderAdapterV2ResumeTurnInput) =>
packages/provider-acp/src/server/adapter.ts:9156:                  startTurn(ProviderAdapter.resumeTurnInput(input)),
packages/provider-cursor/src/server/adapter.ts:2888:          resumeTurn: (input) => startTurn(ProviderAdapter.resumeTurnInput(input)),
packages/provider-pi/src/server/adapter.ts:3066:        resumeTurn: (input) => runtime.startTurn(ProviderAdapter.resumeTurnInput(input)),
7481:        const validateModelSelection = Effect.fn("AcpAdapterV2.validateModelSelection")(function* (
7482-          modelSelection: ModelSelection,
7483-        ) {
7484-          const model = flavor.resolveModelId?.(modelSelection) ?? modelSelection.model;
7485-          if (
7486-            flavor.applyModelSelection !== undefined ||
7487-            model.length === 0 ||
7488-            model === "default" ||
7489-            model === "auto" ||
7490-            flavor.customModels?.includes(model) === true
7491-          )
7492-            return;
7493-          const option = findModelConfigOption(yield* runtime.getConfigOptions);
7494-          const models = (yield* Ref.get(activeSessionSetup))?.sessionSetupResult.models;
7495-          const available =
7496-            option?.type === "select"
7497-              ? flattenSelectChoices(option.options).some((choice) => choice.value === model)
7498-              : models?.availableModels.some((choice) => choice.modelId === model);
7499-          if (available === false) {
7500-            return yield* new AcpModelSelectionError({
7501-              model: modelSelection.model,
7502-              cause: EffectAcpErrors.AcpRequestError.invalidParams(
7503-                "The requested model is not available in this session.",
7504-              ),
7505-            });
7506-          }

```

## Turn 4

Thinking:

```
I'm checking whether the Grok flavor has applyModelSelection, though a failure in configureSession would be the real concern there. I also need to confirm that the "turn already active" check runs before any clearing. Then I'm wondering whether a Resume in Grok actually switches models, since ProviderAdapterV2ResumeTurnInput probably carries a modelSelection field.


```

**shell** (completed)

```sh
sed -n 550,580p packages/provider-core/src/server/ProviderAdapter.ts
```

Output:

```
  readonly message: ProviderAdapterV2TurnMessage;
  /** Leading characters of `message.text` that are inline handoff context, not the user's words. */
  readonly inlineContextLength?: number;
  readonly modelSelection: ModelSelection;
  readonly runtimePolicy: ProviderAdapterV2RuntimePolicy;
  readonly appContext?: ReadonlyArray<{ readonly key: string; readonly text: string }>;
}

export type ProviderAdapterV2ResumeTurnInput = Omit<
  ProviderAdapterV2TurnInput,
  "message" | "resume"
> & {
  readonly messageId: MessageId;
};

export function resumeTurnInput(
  input: ProviderAdapterV2ResumeTurnInput,
): ProviderAdapterV2TurnInput {
  const { messageId, ...turn } = input;
  return {
    ...turn,
    resume: true,
    message: { messageId, text: "", attachments: [], createdBy: "user", creationSource: "server" },
  };
}

export interface ProviderAdapterV2SteerInput {
  readonly threadId: ThreadId;
  readonly runId: RunId;
  readonly providerThread: OrchestrationV2ProviderThread;
  readonly providerTurnId: ProviderTurnId;

```

## Turn 5

Thinking:

```
I'm weighing whether candidate 0-3 is really one defect, and wondering if the Cursor adapter in the PR does the same thing. Then there's candidate 4: stopping a resumed turn before a new tool call leaves no marker. I'm not sure that counts as a defect, since the PR says Grok resumes once the stopped turn reached a tool call, so I'm checking what happens when a resumed turn is cancelled again before that point.

I'm still not sure whether Grok resumes a turn that was cancelled again before any new tool call. That depends on Grok's behavior, which I can't confirm from the code. The PR's comment only says it resumes once the stopped turn reached a tool call, and I don't see evidence that a second cancel would continue. It could also be a deliberate conservative choice, so I'd call candidate 4 plausible rather than settled.


```

I checked all five candidates against `packages/provider-acp/src/server/adapter.ts` at the PR head. Candidates 0–3 describe one confirmed defect; candidate 4 is plausible but depends on how Grok behaves.

**Candidates 0–3 (confirmed, one defect).** `startTurnUnlocked` reads the resume marker and clears it right at the start:

```ts
const resumeSessionId = nativeResumeSessionId;
nativeResumeSessionId = null;
```

After the clear, several steps can still fail before any prompt is sent:
- `restartRuntimeAfterTeardownIfRequired`
- `activateSession` or `configureSession`, including when the selected model or interaction mode changed
- `validateModelSelection`, which returns `AcpModelSelectionError` when "The requested model is not available in this session."

`resumeTurnInput` passes the user's current `modelSelection` and `runtimePolicy` through to `startTurn`, so Resume does run these steps. If one of them fails, nothing is sent to Grok and its live process still holds the stopped turn. A retry then reaches the guard `resumeSessionId !== requestedSessionId` and returns `ProviderResumeUnsupportedError`. A failed ordinary start loses the marker the same way. The fix is to clear the marker only once the prompt is actually dispatched, or to restore it when setup fails. Candidate 0 gets the verdict; 1, 2 and 3 point to it with `same_as: 0`.

**Candidate 4 (plausible).** The marker is only recorded when `context.tools.size > 0`, and each turn, including a resumed one, starts with an empty `tools: new Map()`. So if you stop a resumed turn before Grok makes a new tool call, no marker is set and a second Resume fails as unsupported. Whether that is wrong depends on Grok. The PR's own comment says Grok continues "once the stopped turn reached a tool call". The code can't show whether Grok counts the earlier tool call from the same native turn. Running a real Grok session (stop, resume, stop again before a tool call, then send an empty prompt) and seeing whether it continues natively would settle it.

```json
{"verdicts": [{"candidate": 0, "verdict": "confirmed", "file": "packages/provider-acp/src/server/adapter.ts", "line": 8398, "title": "Grok resume marker is cleared before turn setup can fail, so a failed Resume makes a retry unsupported", "body": "startTurnUnlocked does `const resumeSessionId = nativeResumeSessionId; nativeResumeSessionId = null;` before restartRuntimeAfterTeardownIfRequired, activateSession/configureSession (run when the Resume input's modelSelection or interaction mode differs from the active one) and validateModelSelection (which can fail with AcpModelSelectionError: \"The requested model is not available in this session.\"). If any of these fails, no empty continuation prompt is sent and the live Grok process still holds the stopped turn. A retry then hits `turnInput.resume === true && (resumeSessionId !== requestedSessionId || ...)` and returns ProviderResumeUnsupportedError. A failed ordinary startTurn loses the marker the same way. Fix: clear the marker only once the prompt is dispatched, or restore it when setup fails.", "reason": "The marker is cleared at line 8398, before steps that can fail and before any prompt is sent."}, {"candidate": 1, "verdict": "confirmed", "same_as": 0, "reason": "Same early clear of nativeResumeSessionId before setup that can fail."}, {"candidate": 2, "verdict": "confirmed", "same_as": 0, "reason": "Same early clear of nativeResumeSessionId before configuration and validation."}, {"candidate": 3, "verdict": "confirmed", "same_as": 0, "reason": "Same early clear of nativeResumeSessionId before activation, configuration and prompt setup."}, {"candidate": 4, "verdict": "plausible", "file": "packages/provider-acp/src/server/adapter.ts", "line": 9500, "title": "Stopping a resumed Grok turn before a new tool call records no resume marker", "body": "The marker is set only when `context.tools.size > 0`, and every turn context, including a resumed one, starts with `tools: new Map()`. Stopping a resumed turn before Grok emits a new tool_call therefore leaves nativeResumeSessionId null, and a second Resume returns ProviderResumeUnsupportedError. This is only a defect if Grok would continue that twice-stopped native turn on an empty prompt. The flavor comment says Grok continues 'once the stopped turn reached a tool call', and the code cannot show whether Grok counts the tool call from the original attempt. A live Grok run (stop, resume, stop again before a tool call, then send an empty prompt) would confirm it.", "reason": "The mechanism is real, but whether it is wrong depends on Grok CLI behavior that the code cannot show."}]}
```
