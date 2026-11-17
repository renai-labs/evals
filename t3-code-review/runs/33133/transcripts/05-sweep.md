# Session 5: sweep

Model: anthropic/claude-opus-5-5 (high). Time: 1.9 min. Tokens: 34 input, 596774 cached, 9910 output.

## Prompt

````markdown
You are the last reviewer of pull request #33133 in pingdotgg/t3code. Other reviewers already went through the change; their candidates are listed below. Your job is the gaps: find the defects that are not on that list. Another reviewer verifies every candidate afterwards, so a wrong candidate costs nothing and a missed bug is the expensive mistake. Return every candidate with a nameable failure scenario, even when you are unsure.

# Pull request

fix(web): mic button always sits next to send

The Compact button showed up between the mic and Send, so the mic jumped away from Send whenever an idle thread offered compaction. Now the mic always sits right before Send, after Compact.

The footer passes the dictation controls into `ComposerPrimaryActions`, which renders them directly before the primary button in every state (send, compact and send, stop, plan follow-up, pending question). Web and desktop only.

| Before | After |
| --- | --- |
| ![before](https://files.tslop.org/2026/11/composer-mic-before-97bfe291.png) | ![after](https://files.tslop.org/2026/11/composer-mic-after-32e6b28d.png) |

Proof: checked in a dev browser on a Claude thread with the compact offer (Compact, mic, Send) and a Codex thread (mic, Send). `vp run check:changed` passes.

Reviewed with sol-loop: 2 passes with GPT-6.1 Sol. Sol verdict: approved

Made with Claude Opus 5.5 in Claude Code via T3 Code.

🤖 Generated with [Claude Code](https://claude.com/claude-code)


# Repository

The working directory is pingdotgg/t3code at commit c72d1c1c078d0dc724704a543553ef88872342bc, the head of this pull request. The branch `main` is at b7d33af938c92e00f24d5de94f1ae8e5806184ec, where the pull request starts. The changes to review are `git diff main...HEAD`, shown under "Diff" below. You can read any file, run commands and tests, read the git history and use the web. GitHub and its mirrors are blocked. `rg` (ripgrep) is installed. Dependencies are installed: when a suspicion can be tested, write a few lines under `/tmp/hunt` or a small test beside the code and run it with the repository's test runner, then delete what you added.

# Diff

```diff
diff --git a/apps/web/src/components/chat/ComposerFooterControls.tsx b/apps/web/src/components/chat/ComposerFooterControls.tsx
index 0a11e90a4..03f11e8bb 100644
--- a/apps/web/src/components/chat/ComposerFooterControls.tsx
+++ b/apps/web/src/components/chat/ComposerFooterControls.tsx
@@ -300,7 +300,6 @@ export const ComposerFooterPrimaryActions = memo(function ComposerFooterPrimaryA
       ) : props.reserveContextWindowMeter ? (
         <ContextWindowMeterPlaceholder />
       ) : null}
-      {props.children}
       <ComposerPrimaryActions
         compact={props.compact}
         canOperateThread={props.canOperateThread}
@@ -329,7 +328,9 @@ export const ComposerFooterPrimaryActions = memo(function ComposerFooterPrimaryA
         compactBeforeSendTokens={props.compactBeforeSendTokens}
         keepFullHistory={props.keepFullHistory}
         onToggleKeepFullHistory={props.onToggleKeepFullHistory}
-      />
+      >
+        {props.children}
+      </ComposerPrimaryActions>
     </>
   );
 });
diff --git a/apps/web/src/components/chat/ComposerPrimaryActions.tsx b/apps/web/src/components/chat/ComposerPrimaryActions.tsx
index 86d6cb69f..9968285d6 100644
--- a/apps/web/src/components/chat/ComposerPrimaryActions.tsx
+++ b/apps/web/src/components/chat/ComposerPrimaryActions.tsx
@@ -1,4 +1,4 @@
-import { memo, type MouseEventHandler, type PointerEventHandler } from "react";
+import { memo, type MouseEventHandler, type PointerEventHandler, type ReactNode } from "react";
 import { CheckIcon, ChevronDownIcon, ChevronLeftIcon, Minimize2Icon, PlayIcon } from "lucide-react";
 import { CornerUpRight, ListPlus } from "lucide";
 import { MorphIcon } from "~/components/MorphIcon";
@@ -26,6 +26,8 @@ interface PendingActionState {
 }
 
 interface ComposerPrimaryActionsProps {
+  /** Footer controls (dictation) that always sit right before the primary button. */
+  children?: ReactNode;
   compact: boolean;
   canOperateThread: boolean;
   pendingAction: PendingActionState | null;
@@ -82,6 +84,7 @@ const preventPointerFocus: PointerEventHandler<HTMLElement> = (event) => {
 };
 
 export const ComposerPrimaryActions = memo(function ComposerPrimaryActions({
+  children,
   compact,
   canOperateThread,
   pendingAction,
@@ -182,6 +185,7 @@ export const ComposerPrimaryActions = memo(function ComposerPrimaryActions({
             </Button>
           )
         ) : null}
+        {children}
         <button
           type="submit"
           className={cn(messageActionPillClassName, "h-8 sm:h-7", compact ? "px-3" : "px-4")}
@@ -211,63 +215,76 @@ export const ComposerPrimaryActions = memo(function ComposerPrimaryActions({
   if (showPlanFollowUpPrompt && (promptHasText || !canResume)) {
     if (promptHasText) {
       return (
-        <button
-          type="submit"
-          className={cn(messageActionPillClassName, "h-9 sm:h-8", compact ? "px-3" : "px-4")}
-          {...pointerFocusProps}
-          disabled={isSendBusy || isSendDisabled || isEnvironmentUnavailable}
-        >
-          {isSendBusy ? "Sending..." : "Refine"}
-        </button>
+        <>
+          {children}
+          <button
+            type="submit"
+            className={cn(messageActionPillClassName, "h-9 sm:h-8", compact ? "px-3" : "px-4")}
+            {...pointerFocusProps}
+            disabled={isSendBusy || isSendDisabled || isEnvironmentUnavailable}
+          >
+            {isSendBusy ? "Sending..." : "Refine"}
+          </button>
+        </>
       );
     }
 
     return (
-      <div data-chat-composer-implement-actions="true" className="flex items-center justify-end">
-        <button
-          type="submit"
-          className={cn(messageActionPillClassName, "h-9 rounded-r-none px-4 sm:h-8")}
-          {...pointerFocusProps}
-          disabled={isSendBusy || isSendDisabled || isEnvironmentUnavailable}
-        >
-          {isSendBusy ? "Sending..." : "Implement"}
-        </button>
-        <Menu>
-          <MenuTrigger
-            render={
-              <button
-                type="button"
-                className={cn(
-                  messageActionPillClassName,
-                  "h-9 rounded-l-none border-l border-message-action-foreground/20 px-2 sm:h-8",
-                )}
-                aria-label="Implementation actions"
-                onMouseDown={
-                  preserveComposerFocusOnPointerDown ? (event) => event.preventDefault() : undefined
-                }
-                disabled={isSendBusy || isSendDisabled || isEnvironmentUnavailable}
-              />
-            }
+      <>
+        {children}
+        <div data-chat-composer-implement-actions="true" className="flex items-center justify-end">
+          <button
+            type="submit"
+            className={cn(messageActionPillClassName, "h-9 rounded-r-none px-4 sm:h-8")}
+            {...pointerFocusProps}
+            disabled={isSendBusy || isSendDisabled || isEnvironmentUnavailable}
           >
-            <ChevronDownIcon className="size-3.5" />
-          </MenuTrigger>
-          <MenuPopup align="end" side="top" {...composerFloatingLayerProps}>
-            <MenuItem
-              disabled={isSendBusy || isSendDisabled || isEnvironmentUnavailable}
-              onClick={() => {
-                if (canOperateThread) onImplementPlanInNewThread();
-              }}
+            {isSendBusy ? "Sending..." : "Implement"}
+          </button>
+          <Menu>
+            <MenuTrigger
+              render={
+                <button
+                  type="button"
+                  className={cn(
+                    messageActionPillClassName,
+                    "h-9 rounded-l-none border-l border-message-action-foreground/20 px-2 sm:h-8",
+                  )}
+                  aria-label="Implementation actions"
+                  onMouseDown={
+                    preserveComposerFocusOnPointerDown
+                      ? (event) => event.preventDefault()
+                      : undefined
+                  }
+                  disabled={isSendBusy || isSendDisabled || isEnvironmentUnavailable}
+                />
+              }
             >
-              Implement in a new thread
-            </MenuItem>
-          </MenuPopup>
-        </Menu>
-      </div>
+              <ChevronDownIcon className="size-3.5" />
+            </MenuTrigger>
+            <MenuPopup align="end" side="top" {...composerFloatingLayerProps}>
+              <MenuItem
+                disabled={isSendBusy || isSendDisabled || isEnvironmentUnavailable}
+                onClick={() => {
+                  if (canOperateThread) onImplementPlanInNewThread();
+                }}
+              >
+                Implement in a new thread
+              </MenuItem>
+            </MenuPopup>
+          </Menu>
+        </div>
+      </>
     );
   }
 
   if (canInterrupt && !hasSendableContent && !isEditingQueuedMessage) {
-    return renderStopGenerationButton(false);
+    return (
+      <>
+        {children}
+        {renderStopGenerationButton(false)}
+      </>
+    );
   }
 
   const showResume = canResume && !hasSendableContent && !isEditingQueuedMessage;
@@ -359,7 +376,14 @@ export const ComposerPrimaryActions = memo(function ComposerPrimaryActions({
       <TooltipPopup>{submitTooltip}</TooltipPopup>
     </Tooltip>
   );
-  if (compactTokens === null) return submit;
+  if (compactTokens === null) {
+    return (
+      <>
+        {children}
+        {submit}
+      </>
+    );
+  }
 
   return (
     <div data-chat-composer-compact-send="true" className="flex items-center gap-2">
@@ -392,6 +416,7 @@ export const ComposerPrimaryActions = memo(function ComposerPrimaryActions({
           <div>{keepFullHistory ? "Click to compact first" : "Click to keep full history"}</div>
         </TooltipPopup>
       </Tooltip>
+      {children}
       {submit}
     </div>
   );
```

# Already reported

[0] apps/web/src/components/chat/ComposerPrimaryActions.tsx:188 Keep dictation controls mounted across primary-action changes
If an agent asks a question while the user is recording, the composer switches to the pending-action branch and moves the dictation controls under a different parent. React unmounts and remounts them, so `RecordingStatus` restarts its elapsed timer at 0:00 even though the same recording is still in progress. The same remount can occur when a compaction offer appears or disappears during recording. Previously the dictation controls remained outside these conditional branches.

[1] apps/web/src/components/chat/ComposerPrimaryActions.tsx:188 Preserve the recording timer when the primary action changes
If an agent asks a pending question while the user is recording a follow-up, the primary action switches to the pending-action branch and reparents the dictation controls. React unmounts and remounts the recording pill, whose RecordingStatus initializes its elapsed timer on mount, so the displayed duration resets to 0:00 even though the recording continues. Previously the controls were outside ComposerPrimaryActions and survived this transition.

[2] apps/web/src/components/chat/ComposerPrimaryActions.tsx:389 Preserve dictation controls when the compaction offer appears
If a user is recording on an idle Claude thread when its prompt cache expires, the minute-based compaction check can change compactTokens from null to non-null. This replaces the fragment containing the dictation controls with a div, so React unmounts and remounts them. Recording continues in the parent hook, but RecordingStatus restarts its elapsed timer at 0:00, giving the user an incorrect recording duration. The same remount can interrupt the voice setup dialog if it is open when the offer appears.

[3] apps/web/src/components/chat/ComposerPrimaryActions.tsx:188 Keep dictation controls mounted when the primary action changes
If an agent requests user input while the user is recording a dictation, the primary action switches to the pending-question branch and moves the dictation controls into a different parent. React remounts them, including RecordingStatus, whose timer starts from zero on mount. The recording continues, but its displayed duration resets mid-recording. Similar remounts can occur when entering or leaving the compact-and-send branch; previously the controls remained outside these conditional branches.

# Your pass

Read the diff and the whole enclosing function of each hunk yourself. Do not re-report, re-derive or re-confirm anything on the list above; a candidate is new only when its trigger or its wrong result differs from every listed one. Use these ways of looking, and spend your time where the list is thin:

- Read every hunk of the diff. Then read the whole enclosing function of each hunk, not only the changed lines. For every line ask: what input, state, timing or platform makes this line wrong? Look for inverted or incomplete conditions, off-by-one, a missing await, a falsy value treated as absent, the wrong variable after a copy-paste, an error swallowed where it should propagate, a value read before it is set. Two principles apply everywhere: anything shown to a user or stored as a result must be computed from what happened, not from what was requested; and a stand-in for real code (a mock, stub or fixture) must behave like the thing it replaces in every way a test depends on.
- For every line the diff deletes or replaces, name the check or behavior it enforced, then find where the new code enforces it again. If nowhere, that is a candidate: a dropped guard, a lost error path, a narrowed validation, a deleted test case. Then apply the sibling principle: a guard that protects one way of reaching a state must protect every way of reaching it. For each guard the change adds or keeps, list the other paths that reach the same state and check each one.
- For every function the diff changes or adds, `rg` its name and list every caller and every callee. Read each caller: does the new precondition, return shape, error or ordering break it? Read each callee: does the change call something that cannot handle this input? Apply the specificity principle: a check must be as specific as the action it guards. When the code checks a general property and then performs a specific operation, enumerate every target that passes the check and confirm each supports that operation. Also look for code that is written and tested but reached by nothing in production.
- For every condition the change adds or changes, enumerate the states its inputs can be in and check each: absent, empty, default, repeated, stale, unauthorized, disabled, concurrent, reordered, partially failed. Three principles need a direct question each time they apply. Attribution: when several operations run together and one result is handled afterwards, the handler must know which operation it came from; ask what each possible source does to the handling, and whether a less important failure can hide a more important result. Aggregation: when a value is computed from several items, every decision about those items must use it; a decision that reads one item while a combined value exists is a candidate. Lifetime: state that belongs to one lifetime must start fresh when the next begins; anything kept in a longer-lived scope than the thing it describes is a candidate. Shared or saved state gets one more question: what else reads or writes it, and when?

Go through every changed file before you answer. Test code, mocks and evaluation harnesses are in scope.

# Rules

1. The evaluation is frozen at 2026-11-08T16:17:25-08:00, when this commit was pushed for review.
2. Do not read the review comments, discussion or later commits of pull request #33133, on GitHub or anywhere else.
3. Do not use content created after 2026-11-08T16:17:25-08:00.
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
  "path": "apps/web/src/components/chat/ComposerPrimaryActions.tsx"
}
```

Output:

```
Read file apps/web/src/components/chat/ComposerPrimaryActions.tsx, lines 1-423
1: import { memo, type MouseEventHandler, type PointerEventHandler, type ReactNode } from "react";
2: import { CheckIcon, ChevronDownIcon, ChevronLeftIcon, Minimize2Icon, PlayIcon } from "lucide-react";
3: import { CornerUpRight, ListPlus } from "lucide";
4: import { MorphIcon } from "~/components/MorphIcon";
5: import { useEnvironmentIdentificationMode } from "~/hooks/useSettings";
6: import { formatContextWindowTokens } from "~/lib/contextWindow";
7: import { cn, isMacPlatform } from "~/lib/utils";
8: import { useShortcutModifierState } from "../../shortcutModifierState";
9: import { StageBackdropButtonArt, useSidebarStageBackdropVariant } from "../SidebarStageBackdrop";
10: import { Button } from "../ui/button";
11: import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";
12: import { Spinner } from "../ui/spinner";
13: import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
14: import { composerFloatingLayerProps } from "./composerEventScope";
15: import {
16:   alternateComposerDispatchAction,
17:   resolveComposerDispatchMode,
18: } from "@t3tools/client-runtime/state/composer-dispatch";
19: 
20: interface PendingActionState {
21:   questionIndex: number;
22:   isLastQuestion: boolean;
23:   canAdvance: boolean;
24:   isResponding: boolean;
25:   isComplete: boolean;
26: }
27: 
28: interface ComposerPrimaryActionsProps {
29:   /** Footer controls (dictation) that always sit right before the primary button. */
30:   children?: ReactNode;
31:   compact: boolean;
32:   canOperateThread: boolean;
33:   pendingAction: PendingActionState | null;
34:   isRunning: boolean;
35:   canInterrupt: boolean;
36:   followUpBehavior?: "queue" | "steer";
37:   canSteer?: boolean;
38:   alternateShortcutLabel?: string | null;
39:   showPlanFollowUpPrompt: boolean;
40:   promptHasText: boolean;
41:   /** Dictation is running; Send finishes it and submits once the transcript lands. */
42:   voiceInputActive?: boolean;
43:   isSendBusy: boolean;
44:   sendDisabledReason: string | null;
45:   isEnvironmentUnavailable: boolean;
46:   isPreparingWorktree: boolean;
47:   hasSendableContent: boolean;
48:   canResume?: boolean;
49:   preserveComposerFocusOnPointerDown?: boolean;
50:   isEditingQueuedMessage?: boolean;
51:   onSubmitMessage?: MouseEventHandler<HTMLButtonElement>;
52:   onResume?: () => void;
53:   onPreviousPendingQuestion: () => void;
54:   onInterrupt: () => void;
55:   onImplementPlanInNewThread: () => void;
56:   compactBeforeSendTokens?: number | null;
57:   keepFullHistory?: boolean;
58:   onToggleKeepFullHistory?: () => void;
59: }
60: 
61: const formatPendingPrimaryActionLabel = (input: {
62:   compact: boolean;
63:   isLastQuestion: boolean;
64:   isResponding: boolean;
65:   questionIndex: number;
66: }) => {
67:   if (input.isResponding) {
68:     return "Submitting...";
69:   }
70:   if (input.compact) {
71:     return input.isLastQuestion ? "Submit" : "Next";
72:   }
73:   if (!input.isLastQuestion) {
74:     return "Next question";
75:   }
76:   return input.questionIndex > 0 ? "Submit answers" : "Submit answer";
77: };
78: 
79: const messageActionPillClassName =
80:   "inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-message-action font-medium text-base text-message-action-foreground shadow-xs shadow-message-action/24 outline-none hover:bg-message-action-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-64 disabled:shadow-none sm:text-sm";
81: 
82: const preventPointerFocus: PointerEventHandler<HTMLElement> = (event) => {
83:   event.preventDefault();
84: };
85: 
86: export const ComposerPrimaryActions = memo(function ComposerPrimaryActions({
87:   children,
88:   compact,
89:   canOperateThread,
90:   pendingAction,
91:   
… (13775 more characters in traces.json.gz)
```

**shell** (completed)

```sh
sed -n 200,345p apps/web/src/components/chat/ComposerFooterControls.tsx; rg -n "ComposerFooterPrimaryActions|ComposerPrimaryActions" apps/web/src --glob '!*.test.*'
```

Output:

```
      >
        {props.runtimeModeOptions.map((option) => {
          const OptionIcon = option.icon;
          return (
            <MenuPrimitive.RadioItem
              key={option.mode}
              value={option.mode}
              disabled={option.disabledReason !== undefined}
              label={option.label}
              aria-label={option.label}
              aria-describedby={`${descriptionId}-${option.mode}`}
              closeOnClick
              onPointerEnter={() => setPreviewMode(option.mode)}
              onPointerLeave={() => setPreviewMode(null)}
              onFocus={() => setPreviewMode(option.mode)}
              onBlur={() => setPreviewMode(null)}
              className="flex h-6 flex-1 cursor-pointer items-center justify-center text-muted-foreground outline-none first:rounded-l-md last:rounded-r-md data-disabled:cursor-not-allowed data-disabled:opacity-40 data-checked:bg-input/72 data-checked:text-foreground data-highlighted:text-foreground not-data-checked:data-highlighted:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            >
              <OptionIcon aria-hidden="true" className="size-3.5" />
            </MenuPrimitive.RadioItem>
          );
        })}
      </MenuPrimitive.RadioGroup>
      {/* Static per-mode descriptions for screen readers; the preview below is visual only. */}
      {props.runtimeModeOptions.map((option) => (
        <span key={option.mode} id={`${descriptionId}-${option.mode}`} className="sr-only">
          {option.disabledReason ?? option.description}
        </span>
      ))}
      <div className="grid gap-0.5" aria-hidden="true">
        <span
          className={
            shownMode === props.runtimeMode
              ? "text-foreground text-sm"
              : "text-muted-foreground text-sm"
          }
        >
          {shown.label}
        </span>
        {/* Two lines reserved so the menu does not shift while you preview modes. */}
        <span className="min-h-8 text-muted-foreground text-xs leading-4">
          {shown.disabledReason ?? shown.description}
        </span>
      </div>
    </div>
  );
}

export const ComposerFooterPrimaryActions = memo(function ComposerFooterPrimaryActions(props: {
  children?: React.ReactNode;
  compact: boolean;
  canOperateThread: boolean;
  activeContextWindow: ContextWindowSnapshot | null;
  reserveContextWindowMeter: boolean;
  activeThreadModelDisplayName: string | null;
  isPreparingWorktree: boolean;
  pendingAction: {
    questionIndex: number;
    isLastQuestion: boolean;
    canAdvance: boolean;
    isResponding: boolean;
    isComplete: boolean;
  } | null;
  isRunning: boolean;
  canInterrupt: boolean;
  followUpBehavior: "queue" | "steer";
  canSteer: boolean;
  alternateShortcutLabel: string | null;
  showPlanFollowUpPrompt: boolean;
  promptHasText: boolean;
  voiceInputActive?: boolean;
  isSendBusy: boolean;
  sendDisabledReason: string | null;
  isEnvironmentUnavailable: boolean;
  hasSendableContent: boolean;
  canResume: boolean;
  preserveComposerFocusOnPointerDown?: boolean;
  isEditingQueuedMessage: boolean;
  onSubmitMessage: React.MouseEventHandler<HTMLButtonElement>;
  onResume: () => void;
  onPreviousPendingQuestion: () => void;
  onInterrupt: () => void;
  onImplementPlanInNewThread: () => void;
  onCompactContext?: (() => void) | undefined;
  compactDisabled: boolean;
  compactDisabledReason: string | null;
  compactBeforeSendTokens: number | null;
  keepFullHistory: boolean;
  onToggleKeepFullHistory: () => void;
}) {
  return (
    <>
      {props.activeContextWindow ? (
        <ContextWindowMeter
          usage={props.activeContextWindow}
          modelDisplayName={props.activeThreadModelDisplayName}
          onCompact={props.onCompactContext}
          compactDisabled={props.compactDisabled}
          compactDisabledReason={props.compactDisabledReason}
        />
      ) : props.reserveContextWindowMeter ? (
        <ContextWindowMeterPlaceh
… (4115 more characters in traces.json.gz)
```

## Turn 2

**shell** (completed)

```sh
sed -n 3530,3730p apps/web/src/components/chat/ChatComposer.tsx
```

Output:

```
                          ? isChoiceOnlyPendingQuestion
                            ? "Choose an option above"
                            : "Type your own answer, or leave this blank to use the selected option"
                          : showPlanFollowUpPrompt && activeProposedPlan
                            ? "Add feedback to refine the plan, or leave this blank to implement it"
                            : projectSelectionRequired
                              ? "Choose a project above to start a thread"
                              : showProviderUnavailable
                                ? "Enable a provider in Settings to send a message"
                                : DEFAULT_COMPOSER_PLACEHOLDER
                    }
                    disabled={
                      projectSelectionRequired ||
                      isChoiceOnlyPendingQuestion ||
                      activePendingIsResponding ||
                      speechInput.freezesEditor
                    }
                  />
                </ComposerContextActionsContext>
                {showMobilePendingAnswerActions ? (
                  <div
                    data-chat-composer-mobile-pending-actions="true"
                    className="absolute bottom-0 right-0 flex items-center justify-end gap-1"
                  >
                    <ComposerPrimaryActions
                      compact
                      canOperateThread={canOperateThread}
                      pendingAction={pendingPrimaryAction}
                      isRunning={false}
                      canInterrupt={false}
                      showPlanFollowUpPrompt={false}
                      promptHasText={false}
                      isSendBusy={isSendBusy}
                      sendDisabledReason={voiceSendDisabledReason}
                      isEnvironmentUnavailable={
                        environmentUnavailable !== null ||
                        noProviderAvailable ||
                        projectSelectionRequired
                      }
                      isPreparingWorktree={false}
                      hasSendableContent={false}
                      preserveComposerFocusOnPointerDown
                      onPreviousPendingQuestion={onPreviousActivePendingUserInputQuestion}
                      onInterrupt={handleInterruptPrimaryActionStable}
                      onImplementPlanInNewThread={handleImplementPlanInNewThreadPrimaryActionStable}
                    />
                  </div>
                ) : null}
              </div>
            </div>

            <ComposerPromptLengthValidation
              message={providerInputSubmissionError ?? composerSubmissionError}
            />

            {speechInput.preview ? (
              <div
                aria-label="Live transcription"
                className="mx-3 mb-3 max-h-32 overflow-y-auto rounded-lg border border-border/60 bg-muted/30 px-3 py-2 text-sm leading-relaxed break-words whitespace-pre-wrap sm:mx-4"
              >
                <span>{speechInput.preview.committed}</span>
                <span className="text-muted-foreground">{speechInput.preview.tentative}</span>
              </div>
            ) : null}

            {isComposerCollapsedMobile && speechInput.state.phase === "idle" ? null : (
              <div
                data-chat-composer-footer="true"
                className={cn(
                  "flex min-w-0 flex-nowrap items-center overflow-visible px-2 pb-2",
                  pendingUserInputs.length > 0 && "pt-2",
                  showMobilePendingAnswerActions &&
                    speechInput.state.phase === "idle" &&
                    "hidden sm:flex",
                )}
              >
                {composerAttachButton ? <div className="me-2">{composerAttachButton}</div> : null}
                <div
                  data-chat-composer-actions="right"
                  data-chat-composer-transition-actions="true"
                  data-chat-composer
… (6329 more characters in traces.json.gz)
```

## Turn 3

**shell** (completed)

```sh
cat apps/web/src/components/composerFooterLayout.ts | head -80; sed -n 1530,1560p apps/web/src/components/chat/ChatComposer.tsx; rg -n "showResumeAction|resumeCompactionTokens" apps/web/src | head -30; rg -ln "compact-send|ComposerPrimaryActions|chat-composer-actions" apps/web/src --glob '*.test.*'
```

Output:

```
const COMPOSER_FOOTER_COMPACT_BREAKPOINT_PX = 620;
const COMPOSER_FOOTER_WIDE_ACTIONS_COMPACT_BREAKPOINT_PX = 780;
const RESTING_COMPOSER_IMAGE_THUMBNAIL_LIMIT = 3;

export function getRestingComposerImagePreviewCounts(imageCount: number): {
  visibleCount: number;
  overflowCount: number;
} {
  const visibleCount = Math.min(imageCount, RESTING_COMPOSER_IMAGE_THUMBNAIL_LIMIT);
  return {
    visibleCount,
    overflowCount: Math.max(0, imageCount - visibleCount),
  };
}

export function shouldUseCompactComposerFooter(
  width: number | null,
  options?: { hasWideActions?: boolean },
): boolean {
  const breakpoint = options?.hasWideActions
    ? COMPOSER_FOOTER_WIDE_ACTIONS_COMPACT_BREAKPOINT_PX
    : COMPOSER_FOOTER_COMPACT_BREAKPOINT_PX;
  return width !== null && width < breakpoint;
}

export function shouldAnimateComposerRestingTransition(input: {
  hasCompletedInitialLayout: boolean;
  stateChanged: boolean;
  hasInterruptedAnimation: boolean;
}): boolean {
  return input.hasCompletedInitialLayout && (input.stateChanged || input.hasInterruptedAnimation);
}

export function shouldUseCompactComposerPrimaryActions(
  width: number | null,
  options?: { hasWideActions?: boolean },
): boolean {
  if (!options?.hasWideActions) {
    return false;
  }
  return width !== null && width < COMPOSER_FOOTER_WIDE_ACTIONS_COMPACT_BREAKPOINT_PX;
}

export interface RestingComposerControlsMeasurement {
  gap: number;
  naturalFixedWidth: number;
  minimumFixedWidth: number;
  blockWidths: readonly number[];
  overflowWidth: number;
  iconOnlyBlockWidths?: readonly number[];
}

function restingComposerControlsWidth(
  input: RestingComposerControlsMeasurement,
  hiddenCount: number,
  fixedWidth = input.naturalFixedWidth,
  iconOnlyCount = 0,
): number {
  const { blockWidths, gap } = input;
  const visibleCount = blockWidths.length - hiddenCount;
  return (
    fixedWidth +
    blockWidths
      .slice(0, visibleCount)
      .reduce(
        (sum, width, index) =>
          sum +
          (index >= blockWidths.length - iconOnlyCount
            ? (input.iconOnlyBlockWidths?.[index] ?? width)
            : width),
        0,
      ) +
    (hiddenCount > 0 ? input.overflowWidth : 0) +
    gap * (visibleCount + (hiddenCount > 0 ? 1 : 0))
  );
}

/** Reserve natural composer width to prevent strip labels from repeatedly expanding into space vacated by
 * hidden controls. */
export function resolveRestingComposerControlsNaturalWidth(
      isLiteralPendingAnswer,
    );
    setComposerCursor(cursor);
    resetComposerTrigger(trigger);
    setIsDragOverComposer(false);
  }

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- observes composer form resizes to switch the footer and primary actions between compact layouts
  useLayoutEffect(() => {
    const composerForm = composerFormRef.current;
    if (!composerForm) return;
    const measurePrimaryActionsCompact = () => {
      const composerFormWidth = composerForm.clientWidth;
      const options = { hasWideActions: composerFooterHasWideActions };
      return (
        shouldUseCompactComposerFooter(composerFormWidth, options) &&
        shouldUseCompactComposerPrimaryActions(composerFormWidth, options)
      );
    };

    setIsComposerPrimaryActionsCompact(measurePrimaryActionsCompact());
    return observeResize(composerForm, () => {
      setIsComposerPrimaryActionsCompact(measurePrimaryActionsCompact());
    });
  }, [composerFooterHasWideActions]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads draft images as data URLs and persists them to the draft store, dropping stale results on cleanup
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (composerImages.length === 0) {
apps/web/src/components/ChatView.logic.test.ts:1076:    resumeCompactionTokens: null,
apps/web/src/components/ChatView.logic.test.ts:1099:    const stale = { ...base, resumeCompactionTokens: 120_000 };
apps/web/src/components/ChatView.logic.test.ts:11
… (1915 more characters in traces.json.gz)
```

## Turn 4

**shell** (completed)

```sh
sed -n 1255,1285p apps/web/src/components/chat/ChatComposer.tsx; sed -n 2480,2510p apps/web/src/components/ChatView.tsx; rg -n "composerFooterHasWideActions" apps/web/src/components/chat/ChatComposer.tsx | head; rg -n "speechInput.level|level" apps/web/src/components/chat/ComposerSpeech*.tsx | head; ls apps/web/src/components/chat | rg -i "speech|primary"
```

Output:

```
        isLastQuestion: activePendingProgress.isLastQuestion,
        canAdvance:
          activePendingProgress.canAdvance &&
          !attachmentBlockReason &&
          !(questionPreparations[attachmentTargetKey] ?? 0),
        isResponding: activePendingIsResponding,
        isComplete: Boolean(activePendingResolvedAnswers),
      }
    : null;
  const showResumeAction =
    canResume && !composerDraftHasUserContent(composerDraft) && !isEditingQueuedMessage;
  const collapsedComposerPrimaryActionDisabled =
    phase === "running" ||
    isSendBusy ||
    isSendDisabled ||
    noProviderAvailable ||
    projectSelectionRequired ||
    environmentUnavailable !== null ||
    (!composerSendState.hasSendableContent && !showResumeAction);
  const collapsedComposerPrimaryActionLabel = showResumeAction
    ? "Resume thread"
    : props.resumeCompactionTokens !== null && !props.keepFullHistory
      ? "Open composer to compact and send"
      : "Send message";
  const showMobilePendingAnswerActions =
    isMobileViewport && !isComposerCollapsedMobile && pendingPrimaryAction !== null;

  const setPrompt = (nextPrompt: string) => {
    setComposerDraftPrompt(composerDraftTarget, nextPrompt);
  };

    pendingApprovals.length > 0 ||
    pendingUserInputs.length > 0 ||
    showPlanFollowUpPrompt;
  const compactDisabled = compactThreadUnavailable;
  const compactDisabledReason = compactDisabled
    ? !canOperateThread
      ? "This connection cannot change threads."
      : !activeProject
        ? "Choose a project before compacting"
        : !manualCompactionProviderAvailable
          ? "Compaction is unavailable for this provider"
          : "Compacting is unavailable right now"
    : null;
  const resumeCompactionTokens =
    activeContextWindow &&
    resolveIdleCompaction(
      settings,
      activeProviderInstanceId ?? ProviderInstanceId.make("claudeAgent"),
    ) !== "off" &&
    !resumeCompactionPermanentlyDismissed &&
    !nativeResumeCompactionDismissed &&
    !compactDisabled &&
    !hasHeldQueuedRuns &&
    multipleModelSelections === null &&
    shouldOfferResumeCompaction({
      provider: selectedProvider,
      usedTokens: activeContextWindow.usedTokens,
      updatedAt: activeContextWindow.updatedAt,
      promptCacheTtlMs: activeThreadLiveTokenUsage?.promptCacheTtlMs,
      now: `${nowMinute}:00.000Z`,
    })
1217:  const composerFooterHasWideActions = showPlanFollowUpPrompt || activePendingProgress !== null;
1543:      const options = { hasWideActions: composerFooterHasWideActions };
1554:  }, [composerFooterHasWideActions]);
82:function RecordingStatus(props: { level: number; recordingLimitSeconds?: number | undefined }) {
97:      <VoiceWaveform level={props.level} />
112:  level: number;
129:        <RecordingStatus level={props.level} recordingLimitSeconds={props.recordingLimitSeconds} />
224:  level: number;
261:        level={props.level}
ComposerPrimaryActions.tsx
ComposerSpeechButton.tsx

```

## Turn 5

**shell** (completed)

```sh
rg -n "canResume" apps/web/src/components/ChatView.tsx | head; rg -rn "setLevel\(" apps/web/src | head; sed -n 75,140p apps/web/src/components/chat/ComposerSpeechButton.tsx
```

Output:

```
3655:                                canResume={resumableRunId !== null || hasHeldQueuedRuns}
apps/web/src/speech/useEnvironmentSpeechInput.ts:    n0);
apps/web/src/speech/useEnvironmentSpeechInput.ts:      n0);
apps/web/src/speech/useEnvironmentSpeechInput.ts:    n0);
apps/web/src/components/settings/MicrophoneTest.tsx:    n0);
apps/web/src/components/settings/MicrophoneTest.tsx:        n0);
apps/web/src/components/settings/MicrophoneTest.tsx:        n0);
apps/web/src/components/settings/MicrophoneTest.tsx:        if (capture.current === current && typeof data === "number") ndata);
  }
}

function formatElapsed(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function RecordingStatus(props: { level: number; recordingLimitSeconds?: number | undefined }) {
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- owns the timer displaying the native recording duration
  useEffect(() => {
    const startedAt = Date.now();
    const timer = window.setInterval(
      () => setElapsedSeconds(Math.floor((Date.now() - startedAt) / 1_000)),
      250,
    );
    return () => window.clearInterval(timer);
  }, []);

  return (
    <>
      <VoiceWaveform level={props.level} />
      <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-primary" />
      <span className="shrink-0 text-secondary-label text-xs tabular-nums">
        {formatElapsed(elapsedSeconds)}
        {props.recordingLimitSeconds !== undefined
          ? ` / ${formatElapsed(props.recordingLimitSeconds)}`
          : ""}
      </span>
    </>
  );
}

function ComposerSpeechStatus(props: {
  state: VoiceInputState;
  progress: { downloaded: number; total: number } | null;
  level: number;
  recordingLimitSeconds?: number | undefined;
}) {
  const presentation = resolveSpeechPresentation(props.state, props.progress);

  if (!presentation.status) return null;
  const isRecording = props.state.phase === "recording";
  const isError = props.state.phase === "error";

  return (
    <div
      className="flex h-7 min-w-0 flex-1 items-center gap-2"
      role="status"
      aria-live={isRecording ? "off" : "polite"}
      aria-label={presentation.status}
    >
      {isRecording ? (
        <RecordingStatus level={props.level} recordingLimitSeconds={props.recordingLimitSeconds} />
      ) : (
        <span
          className={cn(
            "min-w-0 flex-1 truncate text-right text-sm text-secondary-label",
            isError && "text-destructive",
          )}
        >
          {presentation.status}
        </span>
      )}
    </div>

```

## Turn 6

**shell** (completed)

```sh
rg -n "Level\(" apps/web/src/speech/useEnvironmentSpeechInput.ts | head; sed -n 140,280p apps/web/src/components/chat/ComposerSpeechButton.tsx
```

Output:

```
188:    setLevel(0);
490:      setLevel(0);
528:    setLevel(0);
    </div>
  );
}

function ComposerSpeechCancelButton(props: {
  state: VoiceInputState;
  shortcutLabel?: string | null;
  onCancel(): void;
}) {
  if (props.state.phase === "idle") return null;
  const label = props.state.phase === "error" ? "Dismiss voice input error" : "Cancel voice input";

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            type="button"
            size="icon-sm-pill"
            variant="ghost"
            aria-label={label}
            onPointerDown={(event) => event.preventDefault()}
            onClick={props.onCancel}
            className="shrink-0"
          >
            <XIcon />
          </Button>
        }
      />
      <TooltipPopup side="top">
        {label}
        {props.shortcutLabel ? ` (${props.shortcutLabel})` : ""}
      </TooltipPopup>
    </Tooltip>
  );
}

export function ComposerSpeechButton(props: {
  state: VoiceInputState;
  progress: { downloaded: number; total: number } | null;
  shortcutLabel?: string | null;
  disabled?: boolean;
  onStart(): void;
  onCancel(): void;
}) {
  const presentation = resolveSpeechPresentation(props.state, props.progress);
  const label = "Start voice input";

  if (presentation.showsConfirm || props.state.phase === "error") return null;

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            aria-label={label}
            disabled={props.disabled}
            onPointerDown={(event) => event.preventDefault()}
            onClick={() => {
              if (props.disabled) return;
              props.onStart();
            }}
            className="relative shrink-0"
          >
            <MicIcon />
          </Button>
        }
      />
      <TooltipPopup side="top">
        {label}
        {props.shortcutLabel ? ` (${props.shortcutLabel})` : ""}
      </TooltipPopup>
    </Tooltip>
  );
}

export function ComposerSpeechRecordingPill(props: {
  state: VoiceInputState;
  progress: { downloaded: number; total: number } | null;
  finishShortcutLabel?: string | null;
  cancelShortcutLabel?: string | null;
  level: number;
  recordingLimitSeconds?: number | undefined;
  onStart(): void;
  disabled?: boolean;
  onStop(): void;
  onCancel(): void;
  onSkipPostProcessing(): void;
}) {
  const presentation = resolveSpeechPresentation(props.state, props.progress);
  if (props.state.phase === "error") {
    return (
      <VoiceInputErrorPill
        error={props.state.error}
        errorAction={props.state.errorAction}
        disabled={props.disabled ?? false}
        cancelShortcutLabel={props.cancelShortcutLabel ?? null}
        onRetry={props.onStart}
        onDismiss={props.onCancel}
      />
    );
  }
  if (!presentation.showsConfirm) return null;

  const label = presentation.confirmEnabled
    ? "Finish voice input"
    : (presentation.status ?? "Voice input is busy");

  return (
    <VoiceInputPill>
      <ComposerSpeechCancelButton
        state={props.state}
        shortcutLabel={props.cancelShortcutLabel ?? null}
        onCancel={props.onCancel}
      />
      <ComposerSpeechStatus
        state={props.state}
        progress={props.progress}
        level={props.level}
        recordingLimitSeconds={props.recordingLimitSeconds}
      />
      {props.state.phase === "post-processing" ? (
        <Button
          type="button"
          size="sm-pill"
          variant="ghost"
          onPointerDown={(event) => event.preventDefault()}
          onClick={props.onSkipPostProcessing}
          className="shrink-0"
        >
          Skip
        </Button>
      ) : (
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                type="button"

```

## Turn 7

**shell** (completed)

```sh
rg -n "function VoiceInputPill|function VoiceInputErrorPill" -A25 apps/web/src/components/chat/ComposerSpeechButton.tsx; rg -n "level" apps/web/src/speech/useEnvironmentSpeechInput.ts | head -20
```

Output:

```
176:  const [level, setLevel] = useState(0);
624:    level,

```

## Turn 8

**shell** (completed)

```sh
rg -n "VoiceInputPill|VoiceInputErrorPill|^import" apps/web/src/components/chat/ComposerSpeechButton.tsx | head; rg -rn "export function VoiceInputPill" -A20 apps/web/src; sed -n 170,200p apps/web/src/speech/useEnvironmentSpeechInput.ts; rg -n "setLevel|level" apps/web/src/speech/*.ts | head -30
```

Output:

```
1:import type { VoiceInputState } from "@t3tools/client-runtime/voice-input";
2:import { CheckIcon, MicIcon, XIcon } from "lucide-react";
3:import { useEffect, useState } from "react";
5:import { VoiceInputErrorPill } from "./VoiceInputErrorPill";
6:import { VoiceInputPill, VoiceWaveform } from "./VoiceInputPill";
7:import { cn } from "~/lib/utils";
8:import { Button } from "../ui/button";
9:import { Spinner } from "../ui/spinner";
10:import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
235:      <VoiceInputErrorPill
apps/web/src/components/chat/VoiceInputPill.tsx:n({ children }: { children: ReactNode }) {
apps/web/src/components/chat/VoiceInputPill.tsx-  return (
apps/web/src/components/chat/VoiceInputPill.tsx-    // Same height as the toolbar's icon buttons, so starting a recording never resizes the composer.
apps/web/src/components/chat/VoiceInputPill.tsx-    <div
apps/web/src/components/chat/VoiceInputPill.tsx-      data-slot="voice-input-pill"
apps/web/src/components/chat/VoiceInputPill.tsx-      className="flex h-8 w-48 min-w-0 shrink-0 items-center gap-2 sm:h-7 sm:w-64"
apps/web/src/components/chat/VoiceInputPill.tsx-    >
apps/web/src/components/chat/VoiceInputPill.tsx-      {children}
apps/web/src/components/chat/VoiceInputPill.tsx-    </div>
apps/web/src/components/chat/VoiceInputPill.tsx-  );
apps/web/src/components/chat/VoiceInputPill.tsx-}
  const [controllerState, setControllerState] = useState({
    prepared,
    grantId,
    value: INITIAL_STATE,
  });
  const [queuedStart, setQueuedStart] = useState<PreparedConnection | null>(null);
  const [level, setLevel] = useState(0);
  const [preview, setPreview] = useState<SpeechStreamText | null>(null);
  const [setup, setSetup] = useState(INITIAL_SETUP);
  const [previousOwner, setPreviousOwner] = useState({
    key: input.ownerKey,
    disabled: input.disabled,
  });
  if (controllerState.prepared !== prepared || controllerState.grantId !== grantId) {
    setControllerState({ prepared, grantId, value: INITIAL_STATE });
    setSetup(INITIAL_SETUP);
    setQueuedStart(null);
    setPreview(null);
    setLevel(0);
  }
  if (previousOwner.key !== input.ownerKey || previousOwner.disabled !== input.disabled) {
    setPreviousOwner({ key: input.ownerKey, disabled: input.disabled });
    setQueuedStart(null);
    setSetup(INITIAL_SETUP);
  }
  const state: VoiceInputState =
    queuedStart === prepared && prepared
      ? WAITING_STATE
      : controllerState.prepared === prepared
        ? controllerState.value
        : INITIAL_STATE;
apps/web/src/speech/browserPcmCapture.ts:16:    readonly onLevel: (level: number) => void;
apps/web/src/speech/useEnvironmentSpeechInput.ts:176:  const [level, setLevel] = useState(0);
apps/web/src/speech/useEnvironmentSpeechInput.ts:188:    setLevel(0);
apps/web/src/speech/useEnvironmentSpeechInput.ts:300:      onLevel: setLevel,
apps/web/src/speech/useEnvironmentSpeechInput.ts:490:      setLevel(0);
apps/web/src/speech/useEnvironmentSpeechInput.ts:528:    setLevel(0);
apps/web/src/speech/useEnvironmentSpeechInput.ts:624:    level,
apps/web/src/speech/pcmWorklet.ts:16:  private levelSamples = 0;
apps/web/src/speech/pcmWorklet.ts:17:  private levelEnergy = 0;
apps/web/src/speech/pcmWorklet.ts:18:  private level = 0;
apps/web/src/speech/pcmWorklet.ts:66:      this.levelEnergy += sample * sample;
apps/web/src/speech/pcmWorklet.ts:67:      this.levelSamples++;
apps/web/src/speech/pcmWorklet.ts:68:      if (this.levelSamples >= sampleRate / 20) {
apps/web/src/speech/pcmWorklet.ts:69:        const target = Math.min(1, Math.sqrt(this.levelEnergy / this.levelSamples) * 4);
apps/web/src/speech/pcmWorklet.ts:71:        const timeConstant = target > this.level ? 0.075 : 0.2;
apps/web/src/speech/pcmWorklet.ts:72:        const decay = Math.exp(-this.levelSamples / sampleRate / timeConstant);
apps/web/src/speech/pcmWorklet.ts:73:        this.level = target + (this.level - target) * decay;
apps/web/src/speech/pcmWorklet.ts:74:        this
… (692 more characters in traces.json.gz)
```

## Turn 9

**shell** (completed)

```sh
rg -n "compact-send|implement-actions|transition-actions|primary-actions-compact" apps/web --glob '!node_modules' | head -20
```

Output:

```
apps/web/src/components/chat/useComposerRestingTransition.ts:91:    const action = visibleTransitionElement('[data-chat-composer-transition-actions="true"]');
apps/web/src/components/chat/useComposerRestingTransition.ts:417:        '[data-chat-composer-transition-actions="true"]',
apps/web/src/components/chat/ChatComposer.tsx:3377:                  data-chat-composer-transition-actions="true"
apps/web/src/components/chat/ChatComposer.tsx:3609:                  data-chat-composer-transition-actions="true"
apps/web/src/components/chat/ChatComposer.tsx:3610:                  data-chat-composer-primary-actions-compact={
apps/web/src/components/chat/ComposerPrimaryActions.tsx:235:        <div data-chat-composer-implement-actions="true" className="flex items-center justify-end">
apps/web/src/components/chat/ComposerPrimaryActions.tsx:389:    <div data-chat-composer-compact-send="true" className="flex items-center gap-2">

```

## Turn 10

**shell** (completed)

```sh
sed -n 3360,3440p apps/web/src/components/chat/ChatComposer.tsx
```

Output:

```
                <button
                  type="button"
                  data-chat-composer-transition-prompt="true"
                  className={cn(
                    "min-w-0 flex-1 truncate bg-transparent p-0 text-left text-sm focus:outline-none",
                    prompt.trim() ? "text-foreground" : "text-placeholder",
                  )}
                  onPointerDown={(event) => event.preventDefault()}
                  onClick={expandMobileComposerStable}
                  aria-label="Expand composer"
                >
                  {prompt.trim() ||
                    (showProviderUnavailable ? "Enable a provider in Settings" : "Ask anything...")}
                </button>
                {collapsedComposerImagePreviews}
                <button
                  type="button"
                  data-chat-composer-transition-actions="true"
                  className="flex size-8 shrink-0 items-center justify-center rounded-full bg-message-action text-message-action-foreground hover:bg-message-action-hover disabled:opacity-64"
                  disabled={collapsedComposerPrimaryActionDisabled}
                  aria-label={collapsedComposerPrimaryActionLabel}
                  onPointerDown={(event) => event.preventDefault()}
                  onClick={(event) => {
                    event.stopPropagation();
                    if (showResumeAction) onResume();
                    else if (props.resumeCompactionTokens !== null && !props.keepFullHistory)
                      expandMobileComposer();
                    else submitComposer();
                  }}
                >
                  {showResumeAction ? (
                    <PlayIcon className="size-4 fill-current" aria-hidden="true" />
                  ) : (
                    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                      <path
                        d="M8 3L8 13M8 3L4 7M8 3L12 7"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  )}
                </button>
              </div>
            ) : null}

            <div
              ref={(node) => {
                setComposerMenuAnchor(node);
                const stopObserving = observeWrappedPrompt(node);
                return () => {
                  setComposerMenuAnchor(null);
                  stopObserving?.();
                };
              }}
              data-chat-composer-body="true"
              className={cn(
                "relative px-4 pb-2",
                "pt-3.5 sm:pt-4",
                isComposerCollapsedMobile && "hidden",
              )}
            >
              {isStashMenuOpen && !composerMenuOpen && (
                <ComposerCommandMenuLayer anchor={composerMenuAnchor}>
                  <ComposerStashMenu
                    composerFormRef={composerFormRef}
                    entries={stashQueue}
                    stashShortcutLabel={shortcutLabelForCommand(keybindings, "composer.stash", {
                      context: {
                        terminalFocus: false,
                        terminalOpen,
                        modelPickerOpen: false,
                      },
                    })}
                    onRestore={restoreStashEntryStable}
                    onDelete={deleteStashEntryStable}
                    onClose={() => setIsStashMenuOpen(false)}
                  />
                </ComposerCommandMenuLayer>
              )}

```

## Turn 11

**shell** (completed)

```sh
rg -n "voiceInputActive =|const voiceInputActive|dictationDisabled =" -A6 apps/web/src/components/chat/ChatComposer.tsx | head -30
```

Output:

```
1845:  const dictationDisabled =
1846-    !canOperateThread ||
1847-    environmentUnavailable !== null ||
1848-    projectSelectionRequired ||
1849-    isComposerApprovalState ||
1850-    activePendingIsResponding ||
1851-    activePendingProgress?.activeQuestion?.allowCustomAnswer === false;

```

## Turn 12

**shell** (completed)

```sh
rg -n "voiceInputActive" apps/web/src/components/chat/ChatComposer.tsx | head; rg -n "isComposerApprovalState =" -A4 apps/web/src/components/chat/ChatComposer.tsx
```

Output:

```
1881:  const { blocksSubmission: voiceInputActive, submitAfterDictation } = speechInput;
2144:    if (voiceInputActive) {
2211:    enabled: voiceInputActive && !speechInput.preparing,
3654:                    promptHasText={prompt.trim().length > 0 || voiceInputActive}
3655:                    voiceInputActive={voiceInputActive}
3664:                    hasSendableContent={composerSendState.hasSendableContent || voiceInputActive}
1195:  const isComposerApprovalState = activePendingApproval !== null;
1196-  // A send declines the approvals shown here to redirect the agent, so it steers the waiting
1197-  // turn instead of queueing behind it. Approvals the typing guard holds stay unseen and pending.
1198-  const followUpBehavior = pendingApprovals.some(
1199-    (approval) => !heldRequestIds.has(approval.requestId),

```

## Turn 13

**shell** (completed)

```sh
rg -ln "Start voice input|voice-input-pill|Compact .* tokens of history" apps/web/src apps/web/test 2>/dev/null
```

Output:

```
apps/web/src/components/chat/ComposerSpeechButton.tsx
apps/web/src/components/chat/VoiceInputPill.tsx
apps/web/src/components/chat/AssistantCitationCommentEditor.tsx
apps/web/src/components/chat/ComposerPrimaryActions.tsx

```

## Turn 14

I went through both changed files: `apps/web/src/components/chat/ComposerPrimaryActions.tsx` and `apps/web/src/components/chat/ComposerFooterControls.tsx`. I also read the caller in `ChatComposer.tsx`, the speech components and the speech-input hook. I found three new candidates. None overlaps the remount reports already on the list.

1. **`ComposerPrimaryActions` now re-renders every time the composer does (most likely real).** It is wrapped in `memo`, but it now receives `children`. Those children are new JSX created on every `ChatComposer` render, including `level={speechInput.level}`. The microphone level arrives from `pcmWorklet` about 20 times a second while recording, so the whole primary-actions tree rebuilds 20 times a second for the whole recording, and on every keystroke. That tree includes tooltips, `MorphIcon`, `StageBackdropButtonArt` and the hooks they call. Before, when no question was pending, `pendingAction` was `null` and the other props were stable, so the memo skipped these renders. The footer wrapper was already re-rendering every time; only the inner component is new.
2. **Starting or ending dictation can itself cause the remount (less sure).** On an interrupted thread that can be resumed and also has a compaction offer, the empty composer shows "Resume", and the Compact control is hidden. Starting a recording counts as having content, so Resume goes away and Compact appears. The dictation controls move to a different parent at that moment, with no agent event and no timer involved. Cancelling with no transcript flips it back. The likely visible results are lost focus and a closing voice setup dialog that remounts. This is the same remount as the listed reports, but the user's own action triggers it.
3. **Spacing changes when a question is pending (small, visual).** In that state the controls now sit inside a div that uses `gap-1.5` at compact widths. Before, they were in the footer row, which uses `gap-2`. So the space between the mic and Submit is different from every other state. The before/after captures only show the send and compact states.

No tests reference this ordering, and the diff adds or removes none.

```json
{"candidates": [{"file": "apps/web/src/components/chat/ComposerPrimaryActions.tsx", "line": 86, "title": "Passing fresh children defeats ComposerPrimaryActions memo, re-rendering it on every composer render (incl. ~20Hz mic level updates)", "body": "ComposerFooterPrimaryActions now forwards props.children into the memoized ComposerPrimaryActions. The children are new JSX built inline in ChatComposer on every render, including `level={speechInput.level}`. useEnvironmentSpeechInput updates `level` from the pcmWorklet roughly 20 times per second (sampleRate/20) while recording, and every keystroke also re-renders ChatComposer. Each of those renders now runs the whole primary-actions tree: tooltips, MorphIcon, useShortcutModifierState, StageBackdropButtonArt and the formatting/label logic. Before, the children were rendered by the already non-memoized footer wrapper, and ComposerPrimaryActions got stable props (pendingAction is null when no question is pending, handlers are *Stable, strings are primitives), so memo skipped these renders. This is a performance regression on a hot path that AGENTS.md says to protect.", "sure": 3}, {"file": "apps/web/src/components/chat/ComposerPrimaryActions.tsx", "line": 293, "title": "Starting or ending dictation on a resumable thread with a compaction offer swaps fragment/div and remounts the dictation controls", "body": "compactTokens is null while showResume is true (canResume && !hasSendableContent). ChatComposer passes `hasSendableContent={... || voiceInputActive}`. On a thread that is both resumable (resumableRunId !== null, which does not suppress resumeCompactionTokens) and offered idle compaction, the user's own mic click sets voiceInputActive. That flips showResume to false and compactTokens to non-null, so the return switches from `<>{children}{submit}</>` to `<div data-chat-composer-compact-send>...{children}{submit}</div>`, and React unmounts and remounts ComposerSpeechButton, the recording pill and VoiceInputSetup. Cancelling with an empty transcript flips it back. Likely results: the mic loses focus or tooltip state, and the setup dialog's Start recording action closes a dialog that is unmounted at the same moment, so focus is not returned to the trigger. The trigger is the user's own dictation start/stop, not a pending question or a minute-based offer change, so it differs from the listed reports.", "sure": 2}, {"file": "apps/web/src/components/chat/ComposerPrimaryActions.tsx", "line": 162, "title": "Mic-to-Submit spacing differs in the pending-question state (gap-1.5 vs gap-2)", "body": "In the pendingAction branch, children are now rendered inside `<div className={cn(\"flex items-center justify-end\", compact ? \"gap-1.5\" : \"gap-2\")}>`. Before, the dictation controls were siblings in the footer row, which uses `gap-2`. At compact footer widths (plan/pending wide-actions layout under 780px), the space between the mic or recording pill and Previous/Submit shrinks to 6px, while every other state (send, compact-and-send with its own gap-2, stop, refine/implement fragments) keeps 8px. This is a visual inconsistency the PR's captures do not cover, since they only show the send and compact states.", "sure": 1}]}
```
