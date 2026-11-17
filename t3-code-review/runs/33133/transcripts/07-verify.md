# Session 7: verify

Model: anthropic/claude-opus-5-5 (high). Time: 1.2 min. Tokens: 38 input, 574773 cached, 6333 output.

## Prompt

````markdown
You verify candidate bugs that other reviewers found in pull request #33133 in pingdotgg/t3code ("fix(web): mic button always sits next to send"). You get a few candidates, so check each one properly in the code before you decide.

# Repository

The working directory is pingdotgg/t3code at commit c72d1c1c078d0dc724704a543553ef88872342bc, the head of this pull request. The branch `main` is at b7d33af938c92e00f24d5de94f1ae8e5806184ec. The changes under review are `git diff main...HEAD`, shown under "Diff" below. You can read any file and run read-only commands such as `rg`, `git` and `sed`. Do not write files and do not run tests: decide each candidate from the code. Other verifiers work in the same checkout at the same time.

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

# Candidates

[5] apps/web/src/components/chat/ComposerPrimaryActions.tsx:293 Starting or ending dictation on a resumable thread with a compaction offer swaps fragment/div and remounts the dictation controls
compactTokens is null while showResume is true (canResume && !hasSendableContent). ChatComposer passes `hasSendableContent={... || voiceInputActive}`. On a thread that is both resumable (resumableRunId !== null, which does not suppress resumeCompactionTokens) and offered idle compaction, the user's own mic click sets voiceInputActive. That flips showResume to false and compactTokens to non-null, so the return switches from `<>{children}{submit}</>` to `<div data-chat-composer-compact-send>...{children}{submit}</div>`, and React unmounts and remounts ComposerSpeechButton, the recording pill and VoiceInputSetup. Cancelling with an empty transcript flips it back. Likely results: the mic loses focus or tooltip state, and the setup dialog's Start recording action closes a dialog that is unmounted at the same moment, so focus is not returned to the trigger. The trigger is the user's own dictation start/stop, not a pending question or a minute-based offer change, so it differs from the listed reports.

[6] apps/web/src/components/chat/ComposerPrimaryActions.tsx:389 Preserve dictation controls when the compaction offer appears
If a user is recording on an idle Claude thread when its prompt cache expires, the minute-based compaction check can change compactTokens from null to non-null. This replaces the fragment containing the dictation controls with a div, so React unmounts and remounts them. Recording continues in the parent hook, but RecordingStatus restarts its elapsed timer at 0:00, giving the user an incorrect recording duration. The same remount can interrupt the voice setup dialog if it is open when the offer appears.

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

1. The evaluation is frozen at 2026-11-08T16:17:25-08:00. Do not read the review comments, discussion or later commits of pull request #33133. Do not use content created after 2026-11-08T16:17:25-08:00.
2. Your full trace is published.

# Output

End your answer with one JSON code block, and nothing after it. Give every candidate index once:

```json
{"verdicts": [{"candidate": 0, "verdict": "confirmed", "file": "path", "line": 123, "title": "one line", "body": "the trigger, the wrong result, and the quoted line", "reason": "short"}, {"candidate": 1, "verdict": "refuted", "same_as": null, "reason": "short, with the quoted line or guard"}]}
```

````

## Turn 1

**read** (completed)

```json
{
  "path": "apps/web/src/components/chat/ComposerPrimaryActions.tsx",
  "offset": 90,
  "limit": 340
}
```

Output:

```
Read file apps/web/src/components/chat/ComposerPrimaryActions.tsx, lines 90-423
90:   pendingAction,
91:   isRunning,
92:   canInterrupt,
93:   followUpBehavior = "steer",
94:   canSteer = true,
95:   alternateShortcutLabel = null,
96:   showPlanFollowUpPrompt,
97:   promptHasText,
98:   voiceInputActive = false,
99:   isSendBusy,
100:   sendDisabledReason,
101:   isEnvironmentUnavailable,
102:   isPreparingWorktree,
103:   hasSendableContent,
104:   canResume = false,
105:   preserveComposerFocusOnPointerDown = false,
106:   isEditingQueuedMessage = false,
107:   onSubmitMessage,
108:   onResume,
109:   onPreviousPendingQuestion,
110:   onInterrupt,
111:   onImplementPlanInNewThread,
112:   compactBeforeSendTokens = null,
113:   keepFullHistory = false,
114:   onToggleKeepFullHistory,
115: }: ComposerPrimaryActionsProps) {
116:   const pointerFocusProps = preserveComposerFocusOnPointerDown
117:     ? { onPointerDown: preventPointerFocus }
118:     : undefined;
119:   const environmentIdentificationMode = useEnvironmentIdentificationMode();
120:   const shortcutModifiers = useShortcutModifierState();
121:   const isQueuing =
122:     !isEditingQueuedMessage &&
123:     resolveComposerDispatchMode({
124:       running: isRunning,
125:       activeTurnDefault: followUpBehavior,
126:       canSteer,
127:       alternateModifier: shortcutModifiers.metaKey || shortcutModifiers.ctrlKey,
128:     }) === "queue";
129:   const alternateAction = alternateComposerDispatchAction(followUpBehavior);
130:   const isSendDisabled = !canOperateThread || sendDisabledReason !== null;
131:   const stageBackdropVariant = useSidebarStageBackdropVariant(environmentIdentificationMode);
132: 
133:   const renderStopGenerationButton = (insidePendingAction: boolean) => (
134:     <Tooltip key="interrupt">
135:       <TooltipTrigger
136:         render={
137:           <button
138:             type="button"
139:             className={cn(
140:               "flex shrink-0 cursor-pointer items-center justify-center rounded-full bg-destructive/90 text-white shadow-xs shadow-destructive/24 inset-shadow-control-highlight transition-colors duration-150 hover:bg-destructive active:inset-shadow-control-pressed active:shadow-none [&_svg]:pointer-events-none",
141:               insidePendingAction ? "size-8 sm:size-7" : "size-8 sm:h-8 sm:w-8",
142:             )}
143:             {...pointerFocusProps}
144:             disabled={!canOperateThread}
145:             onClick={() => {
146:               if (canOperateThread) onInterrupt();
147:             }}
148:             aria-label="Stop generation"
149:           />
150:         }
151:       >
152:         <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
153:           <rect x="2" y="2" width="8" height="8" rx="1.5" />
154:         </svg>
155:       </TooltipTrigger>
156:       <TooltipPopup>Interrupt</TooltipPopup>
157:     </Tooltip>
158:   );
159: 
160:   if (pendingAction) {
161:     return (
162:       <div className={cn("flex items-center justify-end", compact ? "gap-1.5" : "gap-2")}>
163:         {canInterrupt ? renderStopGenerationButton(true) : null}
164:         {pendingAction.questionIndex > 0 ? (
165:           compact ? (
166:             <Button
167:               size="icon-sm"
168:               variant="outline"
169:               {...pointerFocusProps}
170:               onClick={onPreviousPendingQuestion}
171:               disabled={pendingAction.isResponding}
172:               aria-label="Previous question"
173:             >
174:               <ChevronLeftIcon className="size-3.5" />
175:             </Button>
176:           ) : (
177:             <Button
178:               size="sm"
179:               variant="outline"
180:               {...pointerFocusProps}
181:               onClick={onPreviousPendingQuestion}
182:               disabled={pendingAction.isResponding}
183:             >
184:               Previous
185:             </Button>
186:  
… (9882 more characters in traces.json.gz)
```

**grep** (completed)

```json
{
  "pattern": "voiceInputActive|hasSendableContent|compactBeforeSendTokens|resumeCompaction|ComposerFooterPrimaryActions",
  "path": "apps/web/src/components/chat"
}
```

Output:

```
Found 48 matches
/work/apps/web/src/components/chat/ComposerFooterControls.tsx:
  Line 248: export const ComposerFooterPrimaryActions = memo(function ComposerFooterPrimaryActions(props: {

  Line 270:   voiceInputActive?: boolean;

  Line 274:   hasSendableContent: boolean;

  Line 286:   compactBeforeSendTokens: number | null;

  Line 314:         voiceInputActive={props.voiceInputActive ?? false}

  Line 319:         hasSendableContent={props.hasSendableContent}

  Line 328:         compactBeforeSendTokens={props.compactBeforeSendTokens}


/work/apps/web/src/components/chat/useQueuedRunEdit.browser.test.tsx:
  Line 120:       hasSendableContent={sendState.hasSendableContent}


/work/apps/web/src/components/chat/ChatComposer.tsx:
  Line 211: import { ComposerFooterPrimaryActions } from "./ComposerFooterControls";

  Line 386:   resumeCompactionTokens: number | null;

  Line 1273:     (!composerSendState.hasSendableContent && !showResumeAction);

  Line 1276:     : props.resumeCompactionTokens !== null && !props.keepFullHistory

  Line 1881:   const { blocksSubmission: voiceInputActive, submitAfterDictation } = speechInput;

  Line 2133:     return showPlanFollowUpPrompt || composerSendState.hasSendableContent;

  Line 2144:     if (voiceInputActive) {

  Line 2211:     enabled: voiceInputActive && !speechInput.preparing,

  Line 3385:                     else if (props.resumeCompactionTokens !== null && !props.keepFullHistory)

  Line 3570:                       hasSendableContent={false}

  Line 3623:                   <ComposerFooterPrimaryActions

  Line 3654:                     promptHasText={prompt.trim().length > 0 || voiceInputActive}

  Line 3655:                     voiceInputActive={voiceInputActive}

  Line 3664:                     hasSendableContent={composerSendState.hasSendableContent || voiceInputActive}

  Line 3673:                     compactBeforeSendTokens={props.resumeCompactionTokens}

  Line 3721:                   </ComposerFooterPrimaryActions>


/work/apps/web/src/components/chat/useComposerSend.ts:
  Line 213:   readonly resumeCompactionTokens: number | null;

  Line 309:     resumeCompactionTokens,

  Line 655:       hasSendableContent,

  Line 833:     if (!hasSendableContent) {

  Line 895:       resumeCompactionTokens,


/work/apps/web/src/components/chat/ComposerPrimaryActions.tsx:
  Line 42:   voiceInputActive?: boolean;

  Line 47:   hasSendableContent: boolean;

  Line 56:   compactBeforeSendTokens?: number | null;

  Line 98:   voiceInputActive = false,

  Line 103:   hasSendableContent,

  Line 112:   compactBeforeSendTokens = null,

  Line 198:             (!voiceInputActive &&

  Line 281:   if (canInterrupt && !hasSendableContent && !isEditingQueuedMessage) {

  Line 290:   const showResume = canResume && !hasSendableContent && !isEditingQueuedMessage;

  Line 293:     compactBeforeSendTokens !== null && !showResume && !isEditingQueuedMessage

  Line 294:       ? formatContextWindowTokens(compactBeforeSendTokens)

  Line 342:         (!hasSendableContent && !showResume)


/work/apps/web/src/components/chat/MessagesTimeline.logic.ts:
  Line 1702:   const resumeCompactionAgeByEntryId = new Map<string, string>();

  Line 1715:           resumeCompactionAgeByEntryId.set(entry.id, age);

  Line 1729:     const age = resumeCompactionAgeByEntryId.get(entryId);

  Line 1760:   const resumeCompactionEntry =

  Line 1762:     resumeCompactionAgeByEntryId.has(activeCompactionEntry.id)

  Line 1767:     : (resumeCompactionEntry?.entry.runId ?? null);

  Line 1781:         (compactsOnReturn ? undefined : resumeCompactionEntry?.entry.createdAt) ??

```

## Turn 2

**read** (completed)

```json
{
  "path": "apps/web/src/components/chat/ChatComposer.tsx",
  "offset": 3620,
  "limit": 105
}
```

Output:

```
Read file apps/web/src/components/chat/ChatComposer.tsx, lines 3620-3724
3620:                   >
3621:                     {composerControls}
3622:                   </div>
3623:                   <ComposerFooterPrimaryActions
3624:                     compact={isComposerPrimaryActionsCompact}
3625:                     canOperateThread={canOperateThread}
3626:                     activeContextWindow={
3627:                       settings.contextWindowMeterEnabled ? activeContextWindow : null
3628:                     }
3629:                     reserveContextWindowMeter={reserveContextWindowMeter}
3630:                     activeThreadModelDisplayName={activeThreadModelDisplayName}
3631:                     pendingAction={pendingPrimaryAction}
3632:                     isRunning={phase === "running"}
3633:                     canInterrupt={canInterrupt}
3634:                     followUpBehavior={followUpBehavior}
3635:                     canSteer={!isCompacting}
3636:                     alternateShortcutLabel={shortcutLabelForCommand(
3637:                       keybindings,
3638:                       "composer.sendAlternate",
3639:                       {
3640:                         context: {
3641:                           composerFocus: true,
3642:                           draftThreadRoute: routeKind === "draft",
3643:                           turnRunning: true,
3644:                           composerRequiresModifier: composerRequiresModifier(
3645:                             settings.sendShortcut,
3646:                             prompt,
3647:                           ),
3648:                         },
3649:                       },
3650:                     )}
3651:                     showPlanFollowUpPrompt={
3652:                       pendingUserInputs.length === 0 && showPlanFollowUpPrompt
3653:                     }
3654:                     promptHasText={prompt.trim().length > 0 || voiceInputActive}
3655:                     voiceInputActive={voiceInputActive}
3656:                     isSendBusy={isSendBusy}
3657:                     sendDisabledReason={voiceSendDisabledReason}
3658:                     isEnvironmentUnavailable={
3659:                       environmentUnavailable !== null ||
3660:                       noProviderAvailable ||
3661:                       projectSelectionRequired
3662:                     }
3663:                     isPreparingWorktree={isPreparingWorktree}
3664:                     hasSendableContent={composerSendState.hasSendableContent || voiceInputActive}
3665:                     canResume={showResumeAction}
3666:                     preserveComposerFocusOnPointerDown={isMobileViewport}
3667:                     isEditingQueuedMessage={isEditingQueuedMessage}
3668:                     onSubmitMessage={handleSubmitMessageStable}
3669:                     onResume={onResume}
3670:                     onPreviousPendingQuestion={onPreviousActivePendingUserInputQuestion}
3671:                     onInterrupt={handleInterruptPrimaryActionStable}
3672:                     onImplementPlanInNewThread={handleImplementPlanInNewThreadPrimaryActionStable}
3673:                     compactBeforeSendTokens={props.resumeCompactionTokens}
3674:                     keepFullHistory={props.keepFullHistory}
3675:                     onToggleKeepFullHistory={props.onToggleKeepFullHistory}
3676:                     compactDisabled={compactDisabled || noProviderAvailable || isSendBusy}
3677:                     compactDisabledReason={resolvedCompactDisabledReason}
3678:                     {...(compactCommandAvailable
3679:                       ? { onCompactContext: compactThreadContextStable }
3680:                       : {})}
3681:                   >
3682:                     {speechInput.available ? (
3683:                       <>
3684:                         <ComposerSpeechRecordingPill
3685:                           state={speechInput.state}
3686:                           pr
… (2327 more characters in traces.json.gz)
```

**grep** (completed)

```json
{
  "pattern": "resumeCompactionTokens|resumableRunId",
  "path": "apps/web/src"
}
```

Output:

```
Found 24 matches
/work/apps/web/src/components/ChatView.tsx:
  Line 821:   const resumableRunId =

  Line 2493:   const resumeCompactionTokens =

  Line 2892:     resumableRunId,

  Line 2963:     resumeCompactionTokens,

  Line 3655:                                 canResume={resumableRunId !== null || hasHeldQueuedRuns}

  Line 3678:                                 resumeCompactionTokens={resumeCompactionTokens}


/work/apps/web/src/components/ChatView.logic.ts:
  Line 1410:   readonly resumeCompactionTokens: number | null;

  Line 1426:     input.resumeCompactionTokens !== null &&


/work/apps/web/src/components/chat/useComposerResume.ts:
  Line 28:   readonly resumableRunId: RunId | null;

  Line 60:     resumableRunId,

  Line 90:       (resumableRunId === null && !hasHeldQueuedRuns) ||

  Line 106:       if (resumableRunId === null) {

  Line 127:           manualContinuationOfRunId: resumableRunId,


/work/apps/web/src/components/chat/ChatComposer.tsx:
  Line 386:   resumeCompactionTokens: number | null;

  Line 1276:     : props.resumeCompactionTokens !== null && !props.keepFullHistory

  Line 3385:                     else if (props.resumeCompactionTokens !== null && !props.keepFullHistory)

  Line 3673:                     compactBeforeSendTokens={props.resumeCompactionTokens}


/work/apps/web/src/components/chat/useComposerSend.ts:
  Line 213:   readonly resumeCompactionTokens: number | null;

  Line 309:     resumeCompactionTokens,

  Line 895:       resumeCompactionTokens,


/work/apps/web/src/components/chat/useComposerResume.browser.test.tsx:
  Line 53:     resumableRunId: RunId.make("run:interrupted"),


/work/apps/web/src/components/ChatView.logic.test.ts:
  Line 1076:     resumeCompactionTokens: null,

  Line 1099:     const stale = { ...base, resumeCompactionTokens: 120_000 };

  Line 1136:         resumeCompactionTokens: 120_000,

```

## Turn 3

**read** (completed)

```json
{
  "path": "apps/web/src/components/ChatView.tsx",
  "offset": 2470,
  "limit": 50
}
```

Output:

```
Read file apps/web/src/components/ChatView.tsx, lines 2470-2519
2470:     !activeThreadHasCompactableConversation ||
2471:     !activeProject ||
2472:     !isServerThread ||
2473:     !manualCompactionProviderAvailable ||
2474:     isWorking ||
2475:     isRevertingCheckpoint ||
2476:     threadDetailLoading ||
2477:     isPreparingWorktree ||
2478:     activeEnvironmentUnavailable ||
2479:     feedbackUploading ||
2480:     pendingApprovals.length > 0 ||
2481:     pendingUserInputs.length > 0 ||
2482:     showPlanFollowUpPrompt;
2483:   const compactDisabled = compactThreadUnavailable;
2484:   const compactDisabledReason = compactDisabled
2485:     ? !canOperateThread
2486:       ? "This connection cannot change threads."
2487:       : !activeProject
2488:         ? "Choose a project before compacting"
2489:         : !manualCompactionProviderAvailable
2490:           ? "Compaction is unavailable for this provider"
2491:           : "Compacting is unavailable right now"
2492:     : null;
2493:   const resumeCompactionTokens =
2494:     activeContextWindow &&
2495:     resolveIdleCompaction(
2496:       settings,
2497:       activeProviderInstanceId ?? ProviderInstanceId.make("claudeAgent"),
2498:     ) !== "off" &&
2499:     !resumeCompactionPermanentlyDismissed &&
2500:     !nativeResumeCompactionDismissed &&
2501:     !compactDisabled &&
2502:     !hasHeldQueuedRuns &&
2503:     multipleModelSelections === null &&
2504:     shouldOfferResumeCompaction({
2505:       provider: selectedProvider,
2506:       usedTokens: activeContextWindow.usedTokens,
2507:       updatedAt: activeContextWindow.updatedAt,
2508:       promptCacheTtlMs: activeThreadLiveTokenUsage?.promptCacheTtlMs,
2509:       now: `${nowMinute}:00.000Z`,
2510:     })
2511:       ? activeContextWindow.usedTokens
2512:       : null;
2513:   const [fullHistoryThreadKeys, setFullHistoryThreadKeys] = useState<ReadonlySet<string>>(
2514:     () => new Set(),
2515:   );
2516:   const keepFullHistory = fullHistoryThreadKeys.has(routeThreadKey);
2517:   const setKeepFullHistory = (threadKey: string, keep: boolean) => {
2518:     setFullHistoryThreadKeys((current) => {
2519:       if (current.has(threadKey) === keep) return current;
[Output truncated. Continue reading with offset: 2520]
```

**read** (completed)

```json
{
  "path": "apps/web/src/components/ChatView.tsx",
  "offset": 810,
  "limit": 30
}
```

Output:

```
Read file apps/web/src/components/ChatView.tsx, lines 810-839
810:     serverProjection === null ? null : deriveProviderSubagentStatus(serverProjection);
811:   const isProviderSubagent =
812:     serverThread !== null && isProviderNativeSubagentThread(serverThread.source);
813:   const supportsProviderSwitchingViaHandoff = threadSupportsProviderHandoff(serverProjection);
814:   const activeLatestRun = isServerThread ? serverLatestRun : (activeThread?.latestRun ?? null);
815:   const activeActivityRun = isServerThread ? serverActivityRun : (activeThread?.latestRun ?? null);
816:   const activeRuntime = isServerThread ? serverRuntime : (activeThread?.runtime ?? null);
817:   const hasHeldQueuedRuns =
818:     isServerThread &&
819:     serverProjection?.runs.some((run) => run.status === "queued" && run.queueHeld === true) ===
820:       true;
821:   const resumableRunId =
822:     !isServerThread || serverProjection === null
823:       ? null
824:       : deriveResumableRunId(serverProjection, serverRuntime);
825:   const parentSubagentThreadId =
826:     activeThread?.lineage.relationshipToParent === "subagent"
827:       ? activeThread.lineage.parentThreadId
828:       : null;
829:   const parentSubagentEnvironmentId = activeThread?.environmentId ?? null;
830:   const parentSubagentThreadRef = (() => {
831:     if (parentSubagentEnvironmentId === null || parentSubagentThreadId === null) {
832:       return null;
833:     }
834:     return scopeThreadRef(parentSubagentEnvironmentId, parentSubagentThreadId);
835:   })();
836:   const parentSubagentThread = useQuietThreadShell(parentSubagentThreadRef);
837:   // Workflow threads open with a script; their replacement plan lives on the parent's coordinator row.
838:   const workflowOpeningParentId =
839:     serverProjection === null
[Output truncated. Continue reading with offset: 840]
```

## Turn 4

**read** (completed)

```json
{
  "path": "apps/web/src/components/chat/ChatComposer.tsx",
  "offset": 1262,
  "limit": 22
}
```

Output:

```
Read file apps/web/src/components/chat/ChatComposer.tsx, lines 1262-1283
1262:       }
1263:     : null;
1264:   const showResumeAction =
1265:     canResume && !composerDraftHasUserContent(composerDraft) && !isEditingQueuedMessage;
1266:   const collapsedComposerPrimaryActionDisabled =
1267:     phase === "running" ||
1268:     isSendBusy ||
1269:     isSendDisabled ||
1270:     noProviderAvailable ||
1271:     projectSelectionRequired ||
1272:     environmentUnavailable !== null ||
1273:     (!composerSendState.hasSendableContent && !showResumeAction);
1274:   const collapsedComposerPrimaryActionLabel = showResumeAction
1275:     ? "Resume thread"
1276:     : props.resumeCompactionTokens !== null && !props.keepFullHistory
1277:       ? "Open composer to compact and send"
1278:       : "Send message";
1279:   const showMobilePendingAnswerActions =
1280:     isMobileViewport && !isComposerCollapsedMobile && pendingPrimaryAction !== null;
1281: 
1282:   const setPrompt = (nextPrompt: string) => {
1283:     setComposerDraftPrompt(composerDraftTarget, nextPrompt);
[Output truncated. Continue reading with offset: 1284]
```

**grep** (completed)

```json
{
  "pattern": "export function deriveResumableRunId",
  "path": "apps/web/src"
}
```

Output:

```
No matches found
```

## Turn 5

**grep** (completed)

```json
{
  "pattern": "deriveResumableRunId\\s*[=(]",
  "path": "apps/web/src"
}
```

Output:

```
Found 1 matches
/work/apps/web/src/components/ChatView.tsx:
  Line 824:       : deriveResumableRunId(serverProjection, serverRuntime);

```

## Turn 6

**grep** (completed)

```json
{
  "pattern": "deriveResumableRunId",
  "path": "packages"
}
```

Output:

```
Found 6 matches
/work/packages/client-runtime/src/state/threadExecution.ts:
  Line 289: export function deriveResumableRunId(


/work/packages/client-runtime/src/state/threadExecution.test.ts:
  Line 27:   deriveResumableRunId,

  Line 163:     expect(deriveResumableRunId(projection, deriveThreadRuntime(projection))).toBe(failed.id);

  Line 234:     expect(deriveResumableRunId(projection, deriveThreadRuntime(projection))).toBe(failed.id);

  Line 254:     expect(deriveResumableRunId(providerError, deriveThreadRuntime(providerError))).toBeNull();

  Line 315:     expect(deriveResumableRunId(projection, deriveThreadRuntime(projection))).toBe(interrupted.id);

```

## Turn 7

**read** (completed)

```json
{
  "path": "packages/client-runtime/src/state/threadExecution.ts",
  "offset": 280,
  "limit": 40
}
```

Output:

```
Read file packages/client-runtime/src/state/threadExecution.ts, lines 280-319
280:     : status.completedAt === null
281:       ? Number.NaN
282:       : Date.parse(status.completedAt);
283:   if (!Number.isFinite(start) || !Number.isFinite(end)) return label;
284:   const elapsed = formatDuration(Math.max(1_000, Math.floor((end - start) / 1_000) * 1_000));
285:   return live ? `${label} ${elapsed}` : `${label} in ${elapsed}`;
286: }
287: 
288: /** The run a manual continuation resumes; the server holds the queue until it does. */
289: export function deriveResumableRunId(
290:   projection: Pick<ThreadStructure, "runs" | "turnItems">,
291:   runtime: Pick<ThreadStructureRuntime, "lastErrorClass"> | null,
292: ): RunId | null {
293:   const run = latestExecutedRun(projection.runs);
294:   if (run?.status === "interrupted") return run.id;
295:   return run?.status === "failed" &&
296:     runtime?.lastErrorClass === "usage_limit" &&
297:     latestRootProviderFailure(run, projection.turnItems)?.class === "usage_limit"
298:     ? run.id
299:     : null;
300: }
301: 
302: export function deriveThreadRuntime(
303:   projection: ThreadStructure & Pick<OrchestrationV2ThreadProjection, "updatedAt">,
304: ): ThreadRuntimeSummary | null {
305:   const runtime = deriveThreadStructureRuntime(projection);
306:   return runtime === null
307:     ? null
308:     : { ...runtime, updatedAt: DateTime.formatIso(projection.updatedAt) };
309: }
310: 
311: /** The runtime summary a thread's structure determines: all of it but `updatedAt`. */
312: export function deriveThreadStructureRuntime(
313:   projection: ThreadStructure,
314: ): ThreadStructureRuntime | null {
315:   const latestRun = deriveLatestThreadRun(projection);
316:   const providerSession = projection.providerSessions.findLast(
317:     (session) => session.providerInstanceId === projection.thread.providerInstanceId,
318:   );
319:   const usageLimitedRun = presentedUsageLimitRun(projection);
[Output truncated. Continue reading with offset: 320]
```

## Turn 8

**grep** (completed)

```json
{
  "pattern": "blocksSubmission",
  "path": "apps/web/src"
}
```

Output:

```
Found 14 matches
/work/apps/web/src/speech/useEnvironmentSpeechInput.ts:
  Line 626:     blocksSubmission: voiceInputBlocksSubmission(state),


/work/apps/web/src/components/pullRequest/PullRequestReviewForm.browser.test.tsx:
  Line 14:   useTextFieldSpeech: () => ({ blocksSubmission: true, submitAfterDictation: mocks.queue }),


/work/apps/web/src/components/pullRequest/PullRequestReviewForm.tsx:
  Line 215:             (!canSubmit(selectedVerdict.value, body, comments.length) && !speech.blocksSubmission)


/work/apps/web/src/components/pullRequest/PullRequestCommentForm.tsx:
  Line 110:     speech.preparing || (body.trim().length === 0 && !speech.blocksSubmission) || locked;


/work/apps/web/src/components/chat/ChatComposer.tsx:
  Line 1881:   const { blocksSubmission: voiceInputActive, submitAfterDictation } = speechInput;


/work/apps/web/src/components/pullRequest/PullRequestReviewAnnotation.tsx:
  Line 377:                         allowEmpty: speech.blocksSubmission,

  Line 393:                           (!speech.blocksSubmission && reply.trim().length === 0)


/work/apps/web/src/components/chat/AssistantCitationCommentEditor.tsx:
  Line 135:           disabled={speech.preparing || (commentTooLong && !speech.blocksSubmission)}


/work/apps/web/src/components/settings/VoiceSettingsPanel.browser.test.tsx:
  Line 178:           blocksSubmission: false,


/work/apps/web/src/components/preview/PreviewAnnotationSpeech.tsx:
  Line 91:   const { available, state, preview, freezesEditor, blocksSubmission, level } = speech;

  Line 103:     blocksSubmission,


/work/apps/web/src/components/diffs/DiffCommentAnnotation.tsx:
  Line 151:           if (isCommentSubmitShortcut(event, trimmedText, pending, speech?.blocksSubmission)) {

  Line 170:               (!speech?.blocksSubmission && !secondaryAction.allowEmpty && !trimmedText)

  Line 180:           disabled={speech?.preparing || pending || (!speech?.blocksSubmission && !trimmedText)}

```

**grep** (completed)

```json
{
  "pattern": "RecordingStatus|useState|useEffect|Date.now|elapsed",
  "path": "apps/web/src/components/chat/ComposerSpeechButton.tsx"
}
```

Output:

```
Found 8 matches
/work/apps/web/src/components/chat/ComposerSpeechButton.tsx:
  Line 3: import { useEffect, useState } from "react";

  Line 82: function RecordingStatus(props: { level: number; recordingLimitSeconds?: number | undefined }) {

  Line 83:   const [elapsedSeconds, setElapsedSeconds] = useState(0);

  Line 86:   useEffect(() => {

  Line 87:     const startedAt = Date.now();

  Line 89:       () => setElapsedSeconds(Math.floor((Date.now() - startedAt) / 1_000)),

  Line 100:         {formatElapsed(elapsedSeconds)}

  Line 129:         <RecordingStatus level={props.level} recordingLimitSeconds={props.recordingLimitSeconds} />

```

## Turn 9

**grep** (completed)

```json
{
  "pattern": "function voiceInputBlocksSubmission",
  "path": "apps/web/src",
  "literal": false
}
```

Output:

```
No matches found
```

## Turn 10

**grep** (completed)

```json
{
  "pattern": "voiceInputBlocksSubmission",
  "path": "apps/web/src"
}
```

Output:

```
Found 4 matches
/work/apps/web/src/speech/useEnvironmentSpeechInput.ts:
  Line 9:   voiceInputBlocksSubmission,

  Line 443:     if (!controller || !voiceInputBlocksSubmission(state)) {

  Line 626:     blocksSubmission: voiceInputBlocksSubmission(state),

  Line 627:     freezesEditor: voiceInputBlocksSubmission(state),

```

## Turn 11

**grep** (completed)

```json
{
  "pattern": "voiceInputBlocksSubmission",
  "path": "packages",
  "limit": 5
}
```

Output:

```
Found 2 matches
/work/packages/client-runtime/src/voice-input/controller.ts:
  Line 40: export function voiceInputBlocksSubmission(state: VoiceInputState): boolean {


/work/packages/client-runtime/src/voice-input/index.ts:
  Line 5:   voiceInputBlocksSubmission,

```

## Turn 12

**read** (completed)

```json
{
  "path": "packages/client-runtime/src/voice-input/controller.ts",
  "offset": 30,
  "limit": 25
}
```

Output:

```
Read file packages/client-runtime/src/voice-input/controller.ts, lines 30-54
30:   | "transcribing"
31:   | "post-processing"
32:   | "error";
33: 
34: export type VoiceInputState = {
35:   readonly phase: VoiceInputPhase;
36:   readonly error: string | null;
37:   readonly errorAction: "retry" | "settings" | null;
38: };
39: 
40: export function voiceInputBlocksSubmission(state: VoiceInputState): boolean {
41:   return (
42:     state.phase === "preparing" ||
43:     state.phase === "recording" ||
44:     state.phase === "transcribing" ||
45:     state.phase === "post-processing"
46:   );
47: }
48: 
49: export type VoiceDraftSnapshot = {
50:   readonly ownerKey: string;
51:   readonly text: string;
52:   readonly selection: { readonly start: number; readonly end: number };
53:   readonly revision: number;
54: };
[Output truncated. Continue reading with offset: 55]
```

**read** (completed)

```json
{
  "path": "apps/web/src/components/chat/ComposerSpeechButton.tsx"
}
```

Output:

```
Read file apps/web/src/components/chat/ComposerSpeechButton.tsx, lines 1-302
1: import type { VoiceInputState } from "@t3tools/client-runtime/voice-input";
2: import { CheckIcon, MicIcon, XIcon } from "lucide-react";
3: import { useEffect, useState } from "react";
4: 
5: import { VoiceInputErrorPill } from "./VoiceInputErrorPill";
6: import { VoiceInputPill, VoiceWaveform } from "./VoiceInputPill";
7: import { cn } from "~/lib/utils";
8: import { Button } from "../ui/button";
9: import { Spinner } from "../ui/spinner";
10: import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
11: 
12: type SpeechPresentation = {
13:   status: string | null;
14:   showsCancel: boolean;
15:   showsConfirm: boolean;
16:   confirmEnabled: boolean;
17:   showsSend: boolean;
18: };
19: 
20: export function resolveSpeechPresentation(
21:   state: VoiceInputState,
22:   progress: { downloaded: number; total: number } | null,
23: ): SpeechPresentation {
24:   switch (state.phase) {
25:     case "idle":
26:       return {
27:         status: null,
28:         showsCancel: false,
29:         showsConfirm: false,
30:         confirmEnabled: false,
31:         showsSend: true,
32:       };
33:     case "error":
34:       return {
35:         status: state.error ?? "Voice input failed",
36:         showsCancel: false,
37:         showsConfirm: false,
38:         confirmEnabled: false,
39:         showsSend: true,
40:       };
41:     case "preparing":
42:       return {
43:         status: progress
44:           ? `Downloading speech model ${Math.round((progress.downloaded / Math.max(1, progress.total)) * 100)}%`
45:           : "Preparing",
46:         showsCancel: true,
47:         showsConfirm: true,
48:         confirmEnabled: false,
49:         showsSend: true,
50:       };
51:     case "recording":
52:       return {
53:         status: "Recording",
54:         showsCancel: true,
55:         showsConfirm: true,
56:         confirmEnabled: true,
57:         showsSend: true,
58:       };
59:     case "transcribing":
60:       return {
61:         status: "Transcribing",
62:         showsCancel: true,
63:         showsConfirm: true,
64:         confirmEnabled: false,
65:         showsSend: true,
66:       };
67:     case "post-processing":
68:       return {
69:         status: "Post-processing",
70:         showsCancel: true,
71:         showsConfirm: true,
72:         confirmEnabled: false,
73:         showsSend: true,
74:       };
75:   }
76: }
77: 
78: function formatElapsed(seconds: number) {
79:   return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
80: }
81: 
82: function RecordingStatus(props: { level: number; recordingLimitSeconds?: number | undefined }) {
83:   const [elapsedSeconds, setElapsedSeconds] = useState(0);
84: 
85:   // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- owns the timer displaying the native recording duration
86:   useEffect(() => {
87:     const startedAt = Date.now();
88:     const timer = window.setInterval(
89:       () => setElapsedSeconds(Math.floor((Date.now() - startedAt) / 1_000)),
90:       250,
91:     );
92:     return () => window.clearInterval(timer);
93:   }, []);
94: 
95:   return (
96:     <>
97:       <VoiceWaveform level={props.level} />
98:       <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-primary" />
99:       <span className="shrink-0 text-secondary-label text-xs tabular-nums">
100:         {formatElapsed(elapsedSeconds)}
101:         {props.recordingLimitSeconds !== undefined
102:           ? ` / ${formatElapsed(props.recordingLimitSeconds)}`
103:           : ""}
104:       </span>
105:     </>
106:   );
107: }
108: 
109: function ComposerSpeechStatus(props: {
110:   state: VoiceInputState;
111:   progress: { downloaded: number; total: number } | null;
112:   level: number;
113:   recordingLimitSeconds?: number | undefined;
114: }) {
115:   const presentation = resolveSpeechPresentation(props.state, props.progress);
116: 
117
… (6154 more characters in traces.json.gz)
```

## Turn 13

**grep** (completed)

```json
{
  "pattern": "export function VoiceInputSetup|useState|useRef|finalFocus|Dialog",
  "path": "apps/web/src/components/chat/VoiceInputSetup.tsx"
}
```

Output:

```
Found 8 matches
/work/apps/web/src/components/chat/VoiceInputSetup.tsx:
  Line 10: import { useEffect, useState } from "react";

  Line 18: import { Dialog } from "../ui/dialog";

  Line 22: export function VoiceInputSetup(props: {

  Line 42:   const [microphones, setMicrophones] = useState<BrowserMicrophone[]>([]);

  Line 43:   const [loadingMicrophones, setLoadingMicrophones] = useState(false);

  Line 44:   const [microphoneError, setMicrophoneError] = useState<string | null>(null);

  Line 81:     <Dialog open={props.open} onOpenChange={props.onOpenChange}>

  Line 256:     </Dialog>

```

## Turn 14

**grep** (completed)

```json
{
  "pattern": "startRecording|setOpen\\(false|setSetupOpen",
  "path": "apps/web/src/speech/useEnvironmentSpeechInput.ts"
}
```

Output:

```
Found 1 matches
/work/apps/web/src/speech/useEnvironmentSpeechInput.ts:
  Line 617:       startRecording: async () => {

```

## Turn 15

**read** (completed)

```json
{
  "path": "apps/web/src/speech/useEnvironmentSpeechInput.ts",
  "offset": 590,
  "limit": 40
}
```

Output:

```
Read file apps/web/src/speech/useEnvironmentSpeechInput.ts, lines 590-629
590:     }
591:   });
592: 
593:   const destinationReady =
594:     grantId === null
595:       ? Boolean(destination.offerFirstRunSetup) && input.offerSetup !== false
596:       : prepared !== null &&
597:         (cloudProvider !== undefined ||
598:           (status?.prepared === prepared && status.value?.supported !== false));
599:   return {
600:     available:
601:       destinationReady &&
602:       typeof navigator !== "undefined" &&
603:       Boolean(navigator.mediaDevices?.getUserMedia) &&
604:       typeof AudioWorkletNode !== "undefined",
605:     status: currentStatus,
606:     transcriptionEnvironmentId: destination.environmentId,
607:     transcriptionEnvironmentLabel: destination.label,
608:     setup: {
609:       ...setup,
610:       setOpen: (open: boolean) => setSetup((current) => ({ ...current, open })),
611:       retryCatalog:
612:         setup.open && setup.catalogFailed && prepared && currentStatus?.supported
613:           ? () => loadSetupCatalog(prepared, currentStatus.modelId, ++startRequestRef.current)
614:           : null,
615:       download: downloadSetupModel,
616:       cancelDownload: cancelSetupDownload,
617:       startRecording: async () => {
618:         setSetup((current) => ({ ...current, open: false }));
619:         await start();
620:       },
621:     },
622:     state,
623:     preview: state.phase === "recording" || state.phase === "transcribing" ? preview : null,
624:     level,
625:     preparing: state.phase === "preparing",
626:     blocksSubmission: voiceInputBlocksSubmission(state),
627:     freezesEditor: voiceInputBlocksSubmission(state),
628:     start,
629:     submitAfterDictation,
[Output truncated. Continue reading with offset: 630]
```

## Turn 16

I checked both candidates against the code. The mechanism they share is real: this PR moved the dictation controls (`props.children`) inside `ComposerPrimaryActions`. The send-button branch at line 379 wraps them in a fragment (`<>{children}{submit}</>`). The compaction branch at line 389 wraps them in `<div data-chat-composer-compact-send>`. When the component switches from one branch to the other, React unmounts and remounts everything below it. Before this PR the children sat outside `ComposerPrimaryActions`, so this switch never affected them.

**Candidate 6 — confirmed.**
- **Trigger:** the user is recording, so `voiceInputActive` is true, `hasSendableContent` is true and `showResume` is false. `compactTokens` then just follows `props.resumeCompactionTokens`. `ChatView.tsx:2493–2510` recomputes that value every minute through `shouldOfferResumeCompaction({ ..., promptCacheTtlMs, now: \`${nowMinute}:00.000Z\` })`. When the prompt cache expires mid-recording, the value goes from `null` to a number.
- **Wrong result:** the component switches from the fragment to the compact-send `<div>` at line 389, and the recording pill remounts. `RecordingStatus` keeps its own timer (`const [elapsedSeconds, setElapsedSeconds] = useState(0)` with `const startedAt = Date.now()` in a mount effect), so the timer jumps back to 0:00 while recording carries on. The "elapsed / limit" display then understates how long the user has been recording.

**Candidate 5 — refuted.** The fragment/div switch does happen on mic start and cancel, but it lines up with changes the dictation controls already make on their own:
- On start, `ComposerSpeechButton` already returns `null` once dictation is preparing (`if (presentation.showsConfirm || props.state.phase === "error") return null;`). The mic button disappears either way, as it did before this PR.
- On start, the recording pill was `null` while idle, so it mounts fresh anyway. The timer only starts in the recording phase, after the switch.
- On cancel, the pill unmounts and the mic button mounts again regardless.
- `setup.startRecording` already closes the dialog in the same update (`setSetup((current) => ({ ...current, open: false }))`). The dialog has no trigger element that would otherwise get focus back.

So no visible state is lost because of the switch at these moments.

```json
{"verdicts": [{"candidate": 5, "verdict": "refuted", "same_as": null, "reason": "The fragment/div switch happens on mic start and cancel, but the dictation controls mount or unmount at those moments anyway. ComposerSpeechButton already returns null once dictation is preparing (`if (presentation.showsConfirm || props.state.phase === \"error\") return null;`). The recording pill was null while idle and mounts fresh; on cancel it unmounts and the mic button returns as it would anyway. `startRecording` already sets `open: false` on the setup dialog in the same update. The mic button's focus and tooltip disappear before and after this PR alike, and the recording timer starts after the switch, so nothing visible is lost."}, {"candidate": 6, "verdict": "confirmed", "file": "apps/web/src/components/chat/ComposerPrimaryActions.tsx", "line": 389, "title": "Compaction offer appearing mid-recording remounts dictation controls and resets the recording timer", "body": "Trigger: the user is recording dictation on an idle thread. voiceInputActive makes hasSendableContent true, so showResume is false and compactTokens just follows compactBeforeSendTokens. ChatView recomputes resumeCompactionTokens every minute via shouldOfferResumeCompaction({... promptCacheTtlMs, now: `${nowMinute}:00.000Z`}). When the prompt cache TTL expires during recording it changes from null to a number. The component then switches from `if (compactTokens === null) { return (<>{children}{submit}</>); }` to `<div data-chat-composer-compact-send=\"true\" ...>... {children}{submit}</div>` (line 389). Because the element type changes, React unmounts and remounts the children: the recording pill, the mic button and VoiceInputSetup. RecordingStatus keeps its timer in local state (`const [elapsedSeconds, setElapsedSeconds] = useState(0)` with `const startedAt = Date.now()` in a mount effect), so the elapsed time jumps back to 0:00 while recording continues, and the elapsed/limit display understates how long the user has recorded. Before this PR the children were rendered as siblings outside ComposerPrimaryActions in ComposerFooterPrimaryActions, so this switch never remounted them.", "reason": "PR moved children inside branches whose wrapper type changes (fragment vs div) on a minute-based offer change during recording"}]}
```
