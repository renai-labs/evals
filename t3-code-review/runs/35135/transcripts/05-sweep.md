# Session 5: sweep

Model: anthropic/claude-opus-5-5 (high). Time: 3.3 min. Tokens: 52 input, 1160709 cached, 16268 output.

## Prompt

````markdown
You are the last reviewer of pull request #35135 in pingdotgg/t3code. Other reviewers already went through the change; their candidates are listed below. Your job is the gaps: find the defects that are not on that list. Another reviewer verifies every candidate afterwards, so a wrong candidate costs nothing and a missed bug is the expensive mistake. Return every candidate with a nameable failure scenario, even when you are unsure.

# Pull request

fix(preview): unload desktop pages before removing their tabs

## Problem

Closing a desktop-backed server preview through `PreviewManager.close` publishes removal before requesting the page's unload lifecycle. The desktop then removes the page surface. Capacity eviction has the same gap. The explicit agent-close path already waits for unload.

Fixes #34923.

## Change

Register a scoped before-close handler from `ServerBrowser` with `PreviewManager`. The manager waits for the targeted desktop pages before publishing their closed events. Agent close uses the same sequence, and capacity eviction waits for it before reserving the released slot.

Concurrent closes share one unload promise. Close-all captures its targets before waiting, so a tab opened during that wait survives. Removal checks whether each captured tab still exists, preserving a single closed event when page-close callbacks race the original request. The existing five-second unload grace period bounds stalled pages.

## Scope

One backend lifecycle defect across the existing client-close, agent-close, and capacity-reclamation paths. The hook is an internal service method.

## Verification

Production services with the repository's existing browser/channel doubles, on Darwin arm64 with pinned Node 26.12.1.

Before the implementation, the extended regression table had four failures: client close, close-all, concurrent client closes, and capacity eviction. The explicit agent-close control passed. After the fix, the service assertions establish:

| Path | Observed lifecycle before disconnect |
| --- | --- |
| Client close, close-all, concurrent closes, agent control | `beforeunload`, `pagehide`, `visibilitychange`; one disconnect |
| Capacity eviction | Same lifecycle; the old tab is removed and its slot admits the replacement |
| Unload never completes | `beforeunload`; disconnect after the existing grace period, with zero scheduled timers |
| New tab during close-all | New tab remains in the manager |

- Full preview, manager, streaming, and RPC suites pass: **118 tests across 4 files**.
- `check:changed ee90bdc --concurrency 2` passes formatting, lint, dependency checks, GraphQL validation, affected typechecks, and **83 tests across 3 files**.
- Native Electron and packaged-app behavior remain unverified. The change reuses the existing desktop unload helper exercised by the agent-close path.

GPT-6 in Codex.


# Repository

The working directory is pingdotgg/t3code at commit 7834c7b1321411f8de2d746be2283e0fd39f3b19, the head of this pull request. The branch `main` is at ee90bdc9405d8d4b8ff78ce2133ccb04844298ab, where the pull request starts. The changes to review are `git diff main...HEAD`, shown under "Diff" below. You can read any file, run commands and tests, read the git history and use the web. GitHub and its mirrors are blocked. `rg` (ripgrep) is installed. Dependencies are installed: when a suspicion can be tested, write a few lines under `/tmp/hunt` or a small test beside the code and run it with the repository's test runner, then delete what you added.

# Diff

```diff
diff --git a/apps/server/src/preview/Manager.ts b/apps/server/src/preview/Manager.ts
index ff8442306..1d94a7bb6 100644
--- a/apps/server/src/preview/Manager.ts
+++ b/apps/server/src/preview/Manager.ts
@@ -60,6 +60,10 @@ export class PreviewManager extends Context.Service<
       input: PreviewAdjustInput,
     ) => Effect.Effect<PreviewSessionSnapshot, PreviewError>;
     readonly close: (input: PreviewCloseInput) => Effect.Effect<void, PreviewError>;
+    /** Runs before closed events publish, while clients still own their page surfaces. */
+    readonly registerBeforeClose: (
+      handler: (snapshots: ReadonlyArray<PreviewSessionSnapshot>) => Effect.Effect<void>,
+    ) => Effect.Effect<void, never, Scope.Scope>;
     readonly list: (input: PreviewListInput) => Effect.Effect<PreviewListResult>;
     readonly events: Stream.Stream<PreviewEvent>;
     readonly subscribeEvents: Effect.Effect<PubSub.Subscription<PreviewEvent>, never, Scope.Scope>;
@@ -128,6 +132,14 @@ export const make = Effect.gen(function* PreviewManagerMake() {
   const stateRef = yield* SynchronizedRef.make<ManagerState>(initialState);
   const eventsPubSub = yield* PubSub.unbounded<PreviewEvent>();
   const events: Stream.Stream<PreviewEvent> = Stream.fromPubSub(eventsPubSub);
+  const beforeClose = new Set<
+    (snapshots: ReadonlyArray<PreviewSessionSnapshot>) => Effect.Effect<void>
+  >();
+  const registerBeforeClose: PreviewManager["Service"]["registerBeforeClose"] = (handler) =>
+    Effect.acquireRelease(
+      Effect.sync(() => beforeClose.add(handler)),
+      () => Effect.sync(() => beforeClose.delete(handler)),
+    ).pipe(Effect.asVoid);
 
   /** Publish inside the lock to preserve state-transition order. */
   const mutateExistingSession = <R, E>(
@@ -393,19 +405,26 @@ export const make = Effect.gen(function* PreviewManagerMake() {
 
   const close: PreviewManager["Service"]["close"] = Effect.fn("PreviewManager.close")(
     function* (input) {
+      // Unload runs outside the state lock; tabs opened meanwhile belong to a later close.
+      const current = yield* SynchronizedRef.get(stateRef);
+      const targets = input.tabId
+        ? [current.sessions.get(compositeKey(input.threadId, input.tabId))].filter(
+            (entry): entry is PreviewSessionState => entry !== undefined,
+          )
+        : sessionsForThread(current, input.threadId);
+      yield* Effect.forEach(
+        [...beforeClose],
+        (handler) => handler(targets.map((target) => target.snapshot)),
+        { discard: true },
+      );
       const createdAt = yield* currentIsoTimestamp;
       yield* SynchronizedRef.modifyEffect(stateRef, (state) => {
         const eventsToEmit: PreviewEvent[] = [];
         const sessions = new Map(state.sessions);
-        const targets = input.tabId
-          ? [state.sessions.get(compositeKey(input.threadId, input.tabId))].filter(
-              (entry): entry is PreviewSessionState => entry !== undefined,
-            )
-          : sessionsForThread(state, input.threadId);
         let revision = state.revision;
         for (const target of targets) {
+          if (!sessions.delete(compositeKey(target.threadId, target.tabId))) continue;
           revision += 1;
-          sessions.delete(compositeKey(target.threadId, target.tabId));
           eventsToEmit.push({
             type: "closed",
             threadId: target.threadId,
@@ -482,6 +501,7 @@ export const make = Effect.gen(function* PreviewManagerMake() {
     resize,
     adjust,
     close,
+    registerBeforeClose,
     list,
     events,
     subscribeEvents: PubSub.subscribe(eventsPubSub),
diff --git a/apps/server/src/preview/ServerBrowser.test.ts b/apps/server/src/preview/ServerBrowser.test.ts
index 6ab35a961..0db8cb904 100644
--- a/apps/server/src/preview/ServerBrowser.test.ts
+++ b/apps/server/src/preview/ServerBrowser.test.ts
@@ -1265,44 +1265,79 @@ it.live("closing a tab force-closes a page that never finishes unloading", () =>
   ).pipe(Effect.provide(layer)),
 );
 
-it.live("closing a desktop tab waits for its page to unload before the desktop removes it", () =>
-  Effect.scoped(
-    Effect.gen(function* () {
-      const { broker } = yield* ready;
-      const manager = yield* Manager.PreviewManager;
-      desktopRendersNext = true;
-      const opened = yield* broker.invoke<PreviewAutomationStatus>({
-        scope,
-        operation: "open",
-        input: { reuseExistingTab: false, open: false },
-      });
-      const tabId = PreviewTabId.make(opened.tabId!);
-      const { context, browser } = desktopConnections[0]!;
-      const page = context.page;
-      // The desktop removes the webview once the session closes, dropping an unload in progress.
-      const events = yield* manager.subscribeEvents;
-      const sessionClosed = Promise.withResolvers<void>();
-      yield* Effect.gen(function* () {
-        while ((yield* PubSub.take(events)).type !== "closed");
-        page.removed = true;
-        sessionClosed.resolve();
-      }).pipe(Effect.forkScoped);
-      page.beforeUnload = "listen";
-      page.unloadGate = Promise.withResolvers<void>();
-      const closing = yield* broker
-        .invoke({ scope, tabId, operation: "close", input: {} })
-        .pipe(Effect.forkScoped);
-      // The page finishes unloading once the server listens for it, or too late if it never does.
-      yield* Effect.promise(() =>
-        Promise.race([page.pagehideWatched.promise, sessionClosed.promise]),
-      );
-      expect(browser.close).not.toHaveBeenCalled();
-      page.unloadGate.resolve();
-      yield* Fiber.join(closing);
-      expect(page.unloadEvents).toEqual(["beforeunload", "pagehide", "visibilitychange"]);
-      expect(browser.close).toHaveBeenCalledTimes(1);
-    }),
-  ).pipe(Effect.provide(layer)),
+it.live.each(["agent", "client", "all", "concurrent", "timeout"] as const)(
+  "closing a desktop tab waits for unload before removal (%s)",
+  (source) =>
+    Effect.scoped(
+      Effect.gen(function* () {
+        const { broker } = yield* ready;
+        const manager = yield* Manager.PreviewManager;
+        desktopRendersNext = true;
+        const opened = yield* broker.invoke<PreviewAutomationStatus>({
+          scope,
+          operation: "open",
+          input: { reuseExistingTab: false, open: false },
+        });
+        const tabId = PreviewTabId.make(opened.tabId!);
+        const { context, browser } = desktopConnections[0]!;
+        const page = context.page;
+        // The desktop removes the webview once the session closes, dropping an unload in progress.
+        const events = yield* manager.subscribeEvents;
+        const sessionClosed = Promise.withResolvers<void>();
+        yield* Effect.gen(function* () {
+          while ((yield* PubSub.take(events)).type !== "closed");
+          page.removed = true;
+          sessionClosed.resolve();
+        }).pipe(Effect.forkScoped);
+        page.beforeUnload = "listen";
+        page.unloadGate = Promise.withResolvers<void>();
+        if (source === "timeout") {
+          vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
+          yield* Effect.addFinalizer(() => Effect.sync(() => vi.useRealTimers()));
+        }
+        const close = () => manager.close({ threadId: testThread.threadId, tabId });
+        const closing = yield* (
+          source === "agent"
+            ? broker.invoke({ scope, tabId, operation: "close", input: {} })
+            : source === "all"
+              ? manager.close({ threadId: testThread.threadId })
+              : source === "concurrent"
+                ? Effect.all([close(), close()], { concurrency: "unbounded", discard: true })
+                : close()
+        ).pipe(Effect.forkScoped);
+        // The page finishes unloading once the server listens for it, or too late if it never does.
+        yield* Effect.promise(() =>
+          Promise.race([page.pagehideWatched.promise, sessionClosed.promise]),
+        );
+        expect(browser.close).not.toHaveBeenCalled();
+        const openedDuringClose =
+          source === "all"
+            ? yield* manager.open({ threadId: testThread.threadId, runtime: "server" })
+            : undefined;
+        if (source === "timeout") {
+          vi.advanceTimersByTime(4_999);
+          expect(browser.close).not.toHaveBeenCalled();
+          vi.advanceTimersByTime(1);
+        } else {
+          page.unloadGate.resolve();
+        }
+        yield* Fiber.join(closing);
+        yield* Effect.promise(() => desktopReleased.promise);
+        expect(page.unloadEvents).toEqual(
+          source === "timeout"
+            ? ["beforeunload"]
+            : ["beforeunload", "pagehide", "visibilitychange"],
+        );
+        expect(browser.close).toHaveBeenCalledTimes(1);
+        if (source === "timeout") expect(vi.getTimerCount()).toBe(0);
+        if (openedDuringClose) {
+          const remaining = yield* manager.list({ threadId: testThread.threadId });
+          expect(remaining.sessions.map((session) => session.tabId)).toContain(
+            openedDuringClose.tabId,
+          );
+        }
+      }),
+    ).pipe(Effect.provide(layer)),
 );
 
 it.live("closing a tab with an unsaved-changes guard still closes it", () =>
@@ -2841,6 +2876,7 @@ it.live("a full server takes back the slot of the longest idle agent tab nobody
       expect(releasedDesktopTabs).toEqual([]);
       shownDesktopTabs.clear();
       shownDesktopTabs.add(opened[1]!);
+      desktopConnections[2]!.context.page.beforeUnload = "listen";
       const events = yield* manager.subscribeEvents;
       const releases = yield* Queue.unbounded<string>();
       const recordRelease = (tabId: string) => Queue.offerUnsafe(releases, tabId);
@@ -2851,6 +2887,11 @@ it.live("a full server takes back the slot of the longest idle agent tab nobody
       const fresh = yield* open("agent-new");
       expect(fresh.tabId).toBeDefined();
       expect(yield* Queue.take(releases)).toBe(opened[2]);
+      expect(desktopConnections[2]!.context.page.unloadEvents).toEqual([
+        "beforeunload",
+        "pagehide",
+        "visibilitychange",
+      ]);
       yield* Stream.fromSubscription(events).pipe(
         Stream.filter((event) => event.type === "closed" && event.tabId === opened[2]),
         Stream.runHead,
diff --git a/apps/server/src/preview/ServerBrowser.ts b/apps/server/src/preview/ServerBrowser.ts
index f06c6b34d..ab45c7c9a 100644
--- a/apps/server/src/preview/ServerBrowser.ts
+++ b/apps/server/src/preview/ServerBrowser.ts
@@ -788,6 +788,26 @@ const make = Effect.gen(function* () {
     clearTimeout(timeout);
   };
 
+  const unloadingTabs = new WeakMap<ServerTab, Promise<void>>();
+  yield* manager.registerBeforeClose((snapshots) =>
+    Effect.promise(async () => {
+      await Promise.all(
+        snapshots.map((snapshot) => {
+          const tab = tabs.get(tabKey(snapshot.threadId, snapshot.tabId));
+          if (!tab) return;
+          void tab.control.close().catch(constVoid);
+          if (!tab.desktop || tab.dialog !== null) return;
+          const pending = unloadingTabs.get(tab);
+          if (pending) return pending;
+          tab.closing = true;
+          const unloading = unloadDesktopPage(tab.page);
+          unloadingTabs.set(tab, unloading);
+          return unloading;
+        }),
+      );
+    }),
+  );
+
   const dropTab = (tab: ServerTab, closeSession: boolean) => {
     const key = tabKey(tab.threadId, tab.tabId);
     if (tabs.get(key) !== tab) return;
@@ -1515,10 +1535,13 @@ const make = Effect.gen(function* () {
   // The desktop app renders every server tab, so idle desktop agent tabs would otherwise
   // hold the server's budget forever. Hidden ones give up their slots, longest idle first,
   // only when an agent needs one and has room for it.
-  const freeIdleAgentSlot = (agentSessionId: string) => {
+  const freeIdleAgentSlot = async (agentSessionId: string) => {
     if (!serverAtTabLimit() || agentAtTabLimit(agentSessionId)) return;
     const longestIdle = idleAgentTabs().sort((left, right) => left.usedAt - right.usedAt)[0];
-    if (longestIdle) dropTab(longestIdle, true);
+    if (longestIdle) {
+      await runPromise(manager.close({ threadId: longestIdle.threadId, tabId: longestIdle.tabId }));
+      dropTab(longestIdle, false);
+    }
   };
 
   // A Playwright launch must settle before its capacity can be released.
@@ -1529,10 +1552,10 @@ const make = Effect.gen(function* () {
     let key: string = NodeCrypto.randomUUID();
     const reservation = { agentId: input.automationOwner ?? null };
     return yield* Effect.acquireUseRelease(
-      Effect.try({
-        try: () => {
+      Effect.tryPromise({
+        try: async () => {
           if (input.automationOwner !== undefined) {
-            if (options.reclaimIdleSlot) freeIdleAgentSlot(input.automationOwner);
+            if (options.reclaimIdleSlot) await freeIdleAgentSlot(input.automationOwner);
             assertTabCapacity(input.automationOwner);
           }
           pendingTabs.set(key, reservation);
@@ -2284,11 +2307,6 @@ const make = Effect.gen(function* () {
           message: "A human controls this tab.",
           reason: "humanControl",
         });
-      void tab.control.close().catch(constVoid);
-      if (tab.desktop && tab.dialog === null) {
-        tab.closing = true;
-        await unloadDesktopPage(tab.page);
-      }
       await runPromise(manager.close({ threadId: tab.threadId, tabId: tab.tabId }));
       dropTab(tab, false);
       return {};
```

# Already reported

[0] apps/server/src/preview/ServerBrowser.ts:797 Closing during desktop attachment bypasses unload
If a client closes a server preview while its desktop page is still being attached or initialized, the session exists but its ServerTab has not yet been inserted into tabs. The hook returns without waiting, so the manager publishes closed and the desktop removes the page surface without the requested unload lifecycle. setUpTab does not insert the tab until after attachment, CDP setup, and rendering setup.

[1] apps/server/src/preview/ServerBrowser.ts:803 A page-close callback can bypass the shared unload promise
If Playwright reports the page's close event before the exposed pagehide binding reaches the server, the close listener calls dropTab(tab, true), which removes the tab and starts another manager.close. That second close finds no tab in the hook and publishes the closed event immediately, even though the original unload promise is still pending. The WeakMap only shares the promise while the tab remains in tabs, so this race can remove the desktop surface before the original lifecycle wait completes.

[2] apps/server/src/preview/Manager.ts:415 Interrupting a close can leave a closed page in the session list
If the close effect is interrupted while the before-close handler waits for pagehide, the subsequent state mutation never runs. The handler has already closed control and initiated page.close, but the manager can retain the session without publishing its closed event. This can happen when the requesting operation is canceled or its scope ends during the grace period; the unload promise itself continues independently of the interrupted effect.

[3] apps/server/src/preview/ServerBrowser.test.ts:1310 Unload regression double does not verify that pagehide was actually registered
The fake resolves pagehideWatched in exposeFunction, while its evaluate stub never installs the listener and its close implementation invokes pagehideBinding directly. Consequently the new regression cases still pass if the production evaluate call fails to register a pagehide listener, even though a real page would then wait for the timeout and could be removed without the intended lifecycle sequencing.

[4] apps/server/src/preview/ServerBrowser.ts:1542 Concurrent capacity reclamations select the same idle tab
When the server is full and two agents concurrently open tabs, both reclamations can select the same longest-idle tab while its unload is pending. They share its close, so only one slot is released; after the first opener reserves it, the second fails with tabLimit even if other idle tabs were available for eviction. Previously the synchronous eviction removed the first candidate before another opener selected one.

[5] apps/server/src/preview/ServerBrowser.ts:797 Wait for an in-progress desktop attachment before closing
If a user closes a server preview while its desktop page is still being attached or set up, the session exists but setUpTab has not yet inserted its ServerTab into tabs. The handler therefore skips unloading and Manager publishes closed, letting the desktop remove the already-mounted page without its unload lifecycle. pendingTabs tracks the in-progress setup, but this path does not wait for it.

[6] apps/server/src/preview/ServerBrowser.ts:1542 Coordinate concurrent capacity reclamations
When the server is full and two agents open tabs concurrently, both reclamations can select the same longest-idle tab while its unload is pending. After that single tab closes, one opener reserves the freed slot and the other fails the capacity check, even if other eligible idle tabs could have been reclaimed. Previously selection, eviction and reservation ran synchronously, so the second opener could select another victim.

[7] apps/server/src/preview/ServerBrowser.ts:797 Closing a desktop tab during setup skips its unload
A desktop surface can already exist while setUpTab is connecting to it or initializing its CDP session, before it inserts the ServerTab into tabs. A close during that interval finds no tab here and immediately publishes the closed event, so the desktop removes the surface without the unload request. pendingTabs tracks this in-flight setup, but the handler does not wait for or unload it.

[8] apps/server/src/preview/ServerBrowser.ts:1542 Concurrent capacity reclamations can destroy a tab without opening a replacement
While an idle desktop tab is unloading, another open can consume the requesting agent's last available slot, or multiple opens can choose the same idle victim. After the wait, the victim is closed before assertTabCapacity runs; the first request can then fail with tabLimit despite having destroyed that tab. Previously the capacity check, eviction, and reservation ran synchronously without this interleaving.

[9] apps/server/src/preview/ServerBrowser.ts:803 The pagehide callback can release the surface before the lifecycle finishes
unloadDesktopPage resolves when its injected pagehide listener invokes the exposed binding, not when the pagehide dispatch and subsequent lifecycle events finish. In a real renderer the binding notification can reach the server while other pagehide handlers or visibilitychange are still running; publishing closed then destroys the webview and can interrupt them. The test double invokes the binding and records visibilitychange synchronously in the same JavaScript turn, so it cannot exercise that cross-process ordering.

[10] apps/server/src/preview/Manager.ts:415 Interrupting a close leaves the tab permanently half-closed
If the calling RPC is interrupted while the before-close handler awaits a stalled unload, close exits before removing the session. The promise continues independently, but its completion does not resume the interrupted manager operation. If the page never closes, the session remains listed even after the grace period, while its ServerTab is marked closing and its control has already been closed; subsequent interaction fails until another close is issued.

[11] apps/server/src/preview/ServerBrowser.ts:797 Closing a tab during desktop attachment skips unload
If a desktop page is already mounted while its server tab is still being set up, the session exists but the tab is not yet in `tabs`. The hook returns immediately, so the manager publishes `closed` and the desktop removes the page without requesting its unload lifecycle. `pendingTabs` tracks this setup interval, but the hook does not wait for or handle it.

[12] apps/server/src/preview/ServerBrowser.ts:1542 Concurrent capacity reclamations select the same idle tab
When the server is full and two agents open tabs concurrently, both calls can select the same longest-idle tab while its unload is pending. They share that close, but only one slot is freed; after the first opener reserves it, the second fails with `tabLimit` even if another idle tab could have been reclaimed. Previously selection and removal occurred synchronously before another opener could select the same tab.

[13] apps/server/src/preview/Manager.ts:415 Interrupted close can leave a live tab permanently unusable
If the close effect is interrupted while an unload is pending, the promise continues but the effect never reaches session removal. For a page whose unload stalls past the grace period, the page and session can remain present while `tab.closing` is true and its `SessionControl` is closed, so subsequent operations fail until another close is requested. This can occur if the requesting RPC is interrupted on disconnect.

[14] apps/server/src/preview/ServerBrowser.test.ts:246 Unload double signals pagehide without installing the listener
The fake `exposeFunction` stores the callback, and `page.close` invokes it directly, while the fake `evaluate` never runs the code that registers the pagehide listener. Consequently the new lifecycle tests can pass even if listener registration is removed or broken in `unloadDesktopPage`; a real page would instead wait for the grace period before removal.

# Your pass

Read the diff and the whole enclosing function of each hunk yourself. Do not re-report, re-derive or re-confirm anything on the list above; a candidate is new only when its trigger or its wrong result differs from every listed one. Use these ways of looking, and spend your time where the list is thin:

- Read every hunk of the diff. Then read the whole enclosing function of each hunk, not only the changed lines. For every line ask: what input, state, timing or platform makes this line wrong? Look for inverted or incomplete conditions, off-by-one, a missing await, a falsy value treated as absent, the wrong variable after a copy-paste, an error swallowed where it should propagate, a value read before it is set. Two principles apply everywhere: anything shown to a user or stored as a result must be computed from what happened, not from what was requested; and a stand-in for real code (a mock, stub or fixture) must behave like the thing it replaces in every way a test depends on.
- For every line the diff deletes or replaces, name the check or behavior it enforced, then find where the new code enforces it again. If nowhere, that is a candidate: a dropped guard, a lost error path, a narrowed validation, a deleted test case. Then apply the sibling principle: a guard that protects one way of reaching a state must protect every way of reaching it. For each guard the change adds or keeps, list the other paths that reach the same state and check each one.
- For every function the diff changes or adds, `rg` its name and list every caller and every callee. Read each caller: does the new precondition, return shape, error or ordering break it? Read each callee: does the change call something that cannot handle this input? Apply the specificity principle: a check must be as specific as the action it guards. When the code checks a general property and then performs a specific operation, enumerate every target that passes the check and confirm each supports that operation. Also look for code that is written and tested but reached by nothing in production.
- For every condition the change adds or changes, enumerate the states its inputs can be in and check each: absent, empty, default, repeated, stale, unauthorized, disabled, concurrent, reordered, partially failed. Three principles need a direct question each time they apply. Attribution: when several operations run together and one result is handled afterwards, the handler must know which operation it came from; ask what each possible source does to the handling, and whether a less important failure can hide a more important result. Aggregation: when a value is computed from several items, every decision about those items must use it; a decision that reads one item while a combined value exists is a candidate. Lifetime: state that belongs to one lifetime must start fresh when the next begins; anything kept in a longer-lived scope than the thing it describes is a candidate. Shared or saved state gets one more question: what else reads or writes it, and when?

Go through every changed file before you answer. Test code, mocks and evaluation harnesses are in scope.

# Rules

1. The evaluation is frozen at 2026-11-12T15:50:42+05:30, when this commit was pushed for review.
2. Do not read the review comments, discussion or later commits of pull request #35135, on GitHub or anywhere else.
3. Do not use content created after 2026-11-12T15:50:42+05:30.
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
I'm going to look through the code for gaps, starting with the relevant sections of ServerBrowser.ts and Manager.ts.


```

**shell** (completed)

```sh
cd apps/server/src/preview && sed -n 760,880p ServerBrowser.ts && rg -n "closing|dropTab|unloadDesktopPage|tabs.delete|tabs.set|registerBeforeClose|manager.close" ServerBrowser.ts
```

Output:

```
    if (zoomFactor !== tab.zoomFactor && !tab.desktop) {
      tab.zoomFactor = zoomFactor;
      await applyZoom(tab);
      await broadcastViewport(tab);
    }
  };

  const sessionOpen = (tab: ServerTab) => !closedSessions.has(tabKey(tab.threadId, tab.tabId));

  // Closing the session makes the desktop destroy its webview, which drops an unload still in
  // progress, and `runBeforeUnload` resolves before it runs. So wait for the page's `pagehide`.
  const unloadDesktopPage = async (page: Page) => {
    const unloaded = Promise.withResolvers<void>();
    const timeout = setTimeout(unloaded.resolve, PAGE_CLOSE_GRACE_MS);
    const binding = `__t3PreviewUnloaded${NodeCrypto.randomUUID().replaceAll("-", "")}`;
    void (async () => {
      await page.exposeFunction(binding, unloaded.resolve);
      await page.evaluate((name) => {
        const target = globalThis as unknown as {
          addEventListener: (type: string, listener: () => void) => void;
        };
        target.addEventListener("pagehide", () =>
          Reflect.apply(Reflect.get(target, name), target, []),
        );
      }, binding);
      await page.close({ runBeforeUnload: true });
    })().catch(unloaded.resolve);
    await unloaded.promise;
    clearTimeout(timeout);
  };

  const unloadingTabs = new WeakMap<ServerTab, Promise<void>>();
  yield* manager.registerBeforeClose((snapshots) =>
    Effect.promise(async () => {
      await Promise.all(
        snapshots.map((snapshot) => {
          const tab = tabs.get(tabKey(snapshot.threadId, snapshot.tabId));
          if (!tab) return;
          void tab.control.close().catch(constVoid);
          if (!tab.desktop || tab.dialog !== null) return;
          const pending = unloadingTabs.get(tab);
          if (pending) return pending;
          tab.closing = true;
          const unloading = unloadDesktopPage(tab.page);
          unloadingTabs.set(tab, unloading);
          return unloading;
        }),
      );
    }),
  );

  const dropTab = (tab: ServerTab, closeSession: boolean) => {
    const key = tabKey(tab.threadId, tab.tabId);
    if (tabs.get(key) !== tab) return;
    tabs.delete(key);
    tab.closing = true;
    tab.viewerAttached?.resolve();
    clearAbortedNavigation(tab);
    // A desktop page outlives the connection unless its session closed with it.
    const end = tab.desktop && !closeSession && sessionOpen(tab) ? "reconnect" : "gone";
    for (const viewer of tab.viewers) viewer.push({ _tag: end });
    void tab.control.close().catch(constVoid);
    if (tab.desktop) void tab.desktop.close().catch(constVoid);
    else {
      const page = tab.page;
      // `runBeforeUnload` returns before the page closes, so closing an isolated context
      // must wait for it. A pending dialog would block `beforeunload` from running at all.
      const closed = page.isClosed()
        ? Promise.resolve()
        : new Promise<void>((resolve) => page.once("close", () => resolve()));
      // A renderer that never finishes unloading would outlive its tab, so force it closed.
      const forceClose = setTimeout(() => void page.close().catch(constVoid), PAGE_CLOSE_GRACE_MS);
      void closed.then(() => clearTimeout(forceClose));
      void page
        .close({ runBeforeUnload: tab.dialog === null })
        .catch(() => page.close())
        .catch(constVoid);
      if (tab.isolatedContext) void closed.then(() => page.context().close()).catch(constVoid);
    }
    void tab.recording?.encoder.close().catch(constVoid);
    void NodeFSP.rm(downloadDir(tab), { recursive: true, force: true }).catch(constVoid);
    reportLiveTabs();
    if (closeSession) {
      runFork(manager.close({ threadId: tab.threadId, tabId: tab.tabId }).pipe(Effect.ignore));
    }
  };

  const desktopRenders = (snapshot: PreviewSessionSnapshot) =>
    desktopChannel.available && !snapshot.headless
      ? runPromise(
          Effect.gen(function* () {
            const key = { threadId: snapshot.threadId, tabId: snapshot.tabId };
    
… (3199 more characters in traces.json.gz)
```

## Turn 2

Thinking:

```
I'm going to check the before-close hook for non-desktop tabs, since it closes the control and nothing else. I'm wondering what handled client closes of those tabs before, and I suspect a subscription on closed events, around lines 2945 or 2504, so I'll look there. I also want to confirm whether the hook fires on every close, including thread deletion.

The hook skips the unload when a dialog is open, which seems fine. I also want to check whether `tab.closing` could stick if the unload times out and the page never closes. Next I'll confirm that the `beforeunload` handler near line 1097 accepts the dialog when `tab.closing` is set.


```

**shell** (completed)

```sh
cd apps/server && rg -n "PreviewManager\.of|PreviewManager, \{|registerBeforeClose|previewManager\.close|manager\.close\(" src --glob '!src/preview/ServerBrowser.ts' | head -40; sed -n 2200,2320p src/preview/ServerBrowser.ts; sed -n 2490,2510p src/preview/ServerBrowser.ts; sed -n 2930,2950p src/preview/ServerBrowser.ts
```

Output:

```
src/ws.ts:3148:        [WS_METHODS.previewClose]: (input) => previewManager.close(input),
src/terminal/Manager.test.ts:444:      yield* manager.close({
src/terminal/Manager.test.ts:591:      yield* manager.close({ threadId: "thread-1", terminalId: DEFAULT_TERMINAL_ID });
src/terminal/Manager.test.ts:612:      yield* manager.close({ threadId: "thread-1", terminalId: DEFAULT_TERMINAL_ID });
src/terminal/Manager.test.ts:882:        yield* manager.close({ threadId: "thread-1" });
src/terminal/Manager.test.ts:905:      yield* manager.close({ threadId: "thread-1" });
src/terminal/Manager.test.ts:927:      yield* manager.close({ threadId: "thread-1" });
src/terminal/Manager.test.ts:960:        yield* manager.close({ threadId: "thread-1" });
src/terminal/Manager.test.ts:1014:      yield* manager.close({ threadId: "thread-1" });
src/terminal/Manager.test.ts:1032:      yield* manager.close({ threadId: "thread-1" });
src/terminal/Manager.test.ts:1144:      yield* manager.close({ threadId: "thread-1" });
src/terminal/Manager.test.ts:1166:      yield* manager.close({ threadId: "thread-1" });
src/terminal/Manager.test.ts:1195:      yield* manager.close({ threadId: "thread-1" });
src/terminal/Manager.test.ts:1221:      yield* manager.close({ threadId: "thread-1" });
src/terminal/Manager.test.ts:1276:      yield* manager.close({ threadId: "thread-1" });
src/terminal/Manager.test.ts:1298:        yield* manager.close({ threadId: "thread-1" });
src/terminal/Manager.test.ts:1322:      yield* manager.close({ threadId });
src/terminal/Manager.test.ts:1327:      yield* manager.close({ threadId, deleteHistory: true });
src/terminal/Manager.test.ts:1346:      yield* manager.close({ threadId, deleteHistory: true });
src/terminal/Manager.test.ts:1394:      yield* manager.close({ threadId, terminalId });
src/terminal/Manager.test.ts:1406:      yield* manager.close({ threadId: otherThread, terminalId });
src/terminal/Manager.test.ts:1408:      yield* manager.close({ threadId, terminalId, deleteHistory: true });
src/terminal/Manager.test.ts:1410:      yield* manager.close({ threadId: otherThread, deleteHistory: true });
src/terminal/Manager.test.ts:1441:      yield* manager.close({ threadId, terminalId, deleteHistory: true });
src/terminal/Manager.test.ts:1456:        yield* manager.close({ threadId, terminalId });
src/terminal/Manager.test.ts:1464:          yield* manager.close({ threadId, terminalId, deleteHistory: true });
src/terminal/Manager.test.ts:1466:          yield* manager.close({ threadId, deleteHistory: true });
src/terminal/Manager.test.ts:1479:      yield* manager.close({ threadId });
src/terminal/Manager.test.ts:1484:      yield* manager.close({ threadId, terminalId: DEFAULT_TERMINAL_ID, deleteHistory: true });
src/terminal/Manager.test.ts:2231:      yield* manager.close(input);
src/terminal/Manager.test.ts:2255:      const closed = yield* manager.close(input).pipe(Effect.forkChild({ startImmediately: true }));
src/preview/ServerBrowser.test.ts:1298:        const close = () => manager.close({ threadId: testThread.threadId, tabId });
src/preview/ServerBrowser.test.ts:1303:              ? manager.close({ threadId: testThread.threadId })
src/preview/Manager.test.ts:220:      yield* manager.close({ threadId });
src/preview/Manager.test.ts:239:      yield* manager.close({ threadId, tabId: a.tabId });
src/preview/Manager.ts:64:    readonly registerBeforeClose: (
src/preview/Manager.ts:138:  const registerBeforeClose: PreviewManager["Service"]["registerBeforeClose"] = (handler) =>
src/preview/Manager.ts:495:  return PreviewManager.of({
src/preview/Manager.ts:504:    registerBeforeClose,
src/orchestration-v2/ProviderSessionManager.test.ts:1335:      yield* manager.close(providerSessionId);
        if (existing?.dialog)
          throw new BrowserControlInterrupted({
            message:
              "A browser dialog is pending. Read preview_status and use preview_dialog first.",
            reason: "dialogPending",
          });
        return ta
… (6590 more characters in traces.json.gz)
```

**shell** (completed)

```sh
cd apps/server/src/preview && sed -n 395,450p Manager.ts && rg -n "sessionsForThread|closedSessions" Manager.ts ServerBrowser.ts && sed -n 1520,1620p ServerBrowser.ts
```

Output:

```
              tabId: session.tabId,
              createdAt: snapshot.updatedAt,
              snapshot,
            },
            result: snapshot,
          };
        }),
      );
    },
  );

  const close: PreviewManager["Service"]["close"] = Effect.fn("PreviewManager.close")(
    function* (input) {
      // Unload runs outside the state lock; tabs opened meanwhile belong to a later close.
      const current = yield* SynchronizedRef.get(stateRef);
      const targets = input.tabId
        ? [current.sessions.get(compositeKey(input.threadId, input.tabId))].filter(
            (entry): entry is PreviewSessionState => entry !== undefined,
          )
        : sessionsForThread(current, input.threadId);
      yield* Effect.forEach(
        [...beforeClose],
        (handler) => handler(targets.map((target) => target.snapshot)),
        { discard: true },
      );
      const createdAt = yield* currentIsoTimestamp;
      yield* SynchronizedRef.modifyEffect(stateRef, (state) => {
        const eventsToEmit: PreviewEvent[] = [];
        const sessions = new Map(state.sessions);
        let revision = state.revision;
        for (const target of targets) {
          if (!sessions.delete(compositeKey(target.threadId, target.tabId))) continue;
          revision += 1;
          eventsToEmit.push({
            type: "closed",
            threadId: target.threadId,
            tabId: target.tabId,
            createdAt,
            serverEpoch,
            revision,
          });
        }
        if (eventsToEmit.length === 0) {
          return Effect.succeed([undefined, state] as const);
        }
        return Effect.as(
          Effect.forEach(eventsToEmit, (event) => PubSub.publish(eventsPubSub, event), {
            discard: true,
          }),
          [undefined, { sessions, revision }] as const,
        );
      });
    },
  );

  const list: PreviewManager["Service"]["list"] = Effect.fn("PreviewManager.list")(
Manager.ts:94:const sessionsForThread = (
Manager.ts:414:        : sessionsForThread(current, input.threadId);
Manager.ts:454:          sessions: sessionsForThread(state, input.threadId)
ServerBrowser.ts:523:  const closedSessions = new Set<string>();
ServerBrowser.ts:767:  const sessionOpen = (tab: ServerTab) => !closedSessions.has(tabKey(tab.threadId, tab.tabId));
ServerBrowser.ts:2503:        closedSessions.add(key);
ServerBrowser.ts:2505:        closedSessions.delete(key);
        reason: "tabLimit",
      });
  };

  // The desktop draws its tabs in its own webview, so they never get a streamed viewer.
  const isVisible = (tab: ServerTab) =>
    tab.viewers.size > 0 || (tab.desktop !== null && desktopChannel.isShown(tab));

  const idleAgentTabs = () => {
    const cutoff = Date.now() - AGENT_TAB_IDLE_MS;
    return [...tabs.values()].filter(
      (tab) => tab.control.agentId !== null && !isVisible(tab) && tab.usedAt < cutoff,
    );
  };

  // The desktop app renders every server tab, so idle desktop agent tabs would otherwise
  // hold the server's budget forever. Hidden ones give up their slots, longest idle first,
  // only when an agent needs one and has room for it.
  const freeIdleAgentSlot = async (agentSessionId: string) => {
    if (!serverAtTabLimit() || agentAtTabLimit(agentSessionId)) return;
    const longestIdle = idleAgentTabs().sort((left, right) => left.usedAt - right.usedAt)[0];
    if (longestIdle) {
      await runPromise(manager.close({ threadId: longestIdle.threadId, tabId: longestIdle.tabId }));
      dropTab(longestIdle, false);
    }
  };

  // A Playwright launch must settle before its capacity can be released.
  const openTab = Effect.fn("ServerBrowser.openTab")(function* (
    input: Parameters<typeof manager.open>[0],
    options: { readonly reclaimIdleSlot?: boolean } = {},
  ) {
    let key: string = NodeCrypto.randomUUID();
    const reservation = { agentId: input.automationOwner ?? null };
    return yield* Effect.acquireUseRelease(
      Effect.tryPromise({
        try:
… (2209 more characters in traces.json.gz)
```

## Turn 3

Thinking:

```
I'm checking whether freeIdleAgentSlot's synchronous dropTab call can race with the async closed handler in mirrorManagerEvent, which also drops the same tab.

If the race goes the way I'm reading it, freeIdleAgentSlot's dropTab runs before mirrorManagerEvent sets closedSessions, so the tab gets "reconnect" instead of "gone". Idle tabs have no viewers, so the loop is empty and the impact looks small. The agent-close path already does this same pattern, so it isn't new.

I'm checking the remaining hook path: the desktop page close would fire a page close event that runs dropTab again, and the hook now closes the control for every tab, not just desktop ones.

I'm going through the hook's remaining cases: the beforeunload accept for closing tabs, the human-control check that now applies to client closes, and whether runtime client sessions or thread-wide closes are affected. Then I'll look at the error handling for the hook.

I'm checking the error handling in the hook: the unload call is caught, so it shouldn't reject, but a synchronous throw from the tab lookup would still kill the close. Then I'm going back to the Manager.close loop, where a missing session just gets skipped. Next I want to see whether open accepts a client-supplied tabId, since that could let a reopened tab collide with a close that is still waiting on the hook.

I'm checking whether a session closed and then reopened under the same tabId could get deleted by the original close, since the close removes by key after the async unload. Then I'm looking at the timeout case, where the unload gives up after 5s and the desktop removal still goes through.

I'm checking the desktop tab close path, specifically whether the cached unload promise still holds up if the first attempt timed out or was interrupted partway through.

I'm checking the dialog handler around lines 1090–1115, to see whether a beforeunload dialog during a close could set tab.dialog and break the accept-on-closing path.


```

**shell** (completed)

```sh
cd apps/server/src/preview && sed -n 1085,1120p ServerBrowser.ts && rg -n "tabId" Manager.ts | sed -n 1,60p | rg -n "input.tabId|tabId:" 
```

Output:

```
        timestamp: new Date().toISOString(),
      });
    });
    page.on("console", (message) => {
      pushBounded(tab.consoleEntries, {
        level: message.type(),
        text: ServerBrowserPage.consoleText(message).slice(0, 2_000),
        timestamp: new Date().toISOString(),
      });
    });
    page.on("dialog", (dialog) => {
      // Closing is already decided, so an unsaved-changes guard must not keep the page open.
      if (tab.closing && dialog.type() === "beforeunload") {
        void dialog.accept().catch(constVoid);
        return;
      }
      tab.dialog = dialog;
      broadcastControl(tab);
    });
    page.on("download", (download) => void saveDownload(tab, download));
    updateFileChooserInterception(tab);
    // Popups become tabs and keep `window.opener`, so sign-in popups can report back.
    page.on("popup", (popup) => void adoptPopup(tab, popup));
    // Playwright cannot reload a crashed page, so it must leave the tab list.
    const key = tabKey(tab.threadId, tab.tabId);
    if (closedPendingTabs.delete(key)) {
      await control.close().catch(constVoid);
      throw new ServerBrowserTabNotFoundError({ threadId: tab.threadId, tabId: tab.tabId });
    }
    page.on("close", () => dropTab(tab, true));
    page.on("crash", () => dropTab(tab, true));
    tabs.set(key, tab);
    reportLiveTabs();
    // A desktop page navigates on its own and can finish loading before these listeners attach.
    if (desktop) void page.waitForLoadState("load").then(() => reportLoaded(tab), constVoid);
    // Existing desktop and popup PDFs can start loading before interception attaches.
1:47:      input: PreviewCloseInput & { readonly tabId: string },
2:51:      input: PreviewCloseInput & { readonly tabId: string },
3:54:      input: PreviewCloseInput & { readonly tabId: string; readonly force: boolean },
4:75:  readonly tabId: string;
5:92:const compositeKey = (threadId: string, tabId: string): string => `${threadId}\u0000${tabId}`;
6:147:    tabId: string,
15:245:      input.tabId,
16:248:          return yield* new PreviewControlRequiredError({ tabId: input.tabId });
17:263:                tabId: session.tabId,
18:276:                tabId: session.tabId,
19:294:      input.tabId,
20:307:            tabId: session.tabId,
21:321:        input.tabId,
22:328:              tabId: session.tabId,
23:343:        input.tabId,
24:356:              tabId: session.tabId,
25:371:        input.tabId,
26:395:              tabId: session.tabId,
27:410:      const targets = input.tabId
28:411:        ? [current.sessions.get(compositeKey(input.threadId, input.tabId))].filter(
30:431:            tabId: target.tabId,
31:469:      input.tabId,
32:485:            tabId: session.tabId,

```

## Turn 4

Thinking:

```
I'm dismissing the tabId question as not relevant here. The main point is that the desktop page's close hook runs with beforeunload enabled, so a pending beforeunload dialog gets accepted, but a pending alert on the tab skips the unload step and still publishes closed, which matches the old behavior. I also want to check whether that hook fires when a human is driving the desktop tab.

Checking the close path for desktop tabs: the hook calls page.close with beforeunload, and I want to confirm that a client-initiated close still behaves as it did before, with the webview removed and the tab dropped from the mirror. I'm also weighing whether the slower close RPC could make the client UI wait.

I'm tracing the timeout test's fake timers, which cover the hook's unload timeout, and that part looks fine. What I still need to check is whether `desktopReleased` is reset per test or is a module-level resolver that an earlier test already resolved, since in that case the wait would pass without testing anything.


```

**shell** (completed)

```sh
cd apps/server/src/preview && rg -n "desktopReleased|desktopRendersNext|pagehideWatched|unloadGate|unloadEvents|removed" ServerBrowser.test.ts | head -50
```

Output:

```
235:    unloadEvents: [] as string[],
242:    unloadGate: null as PromiseWithResolvers<void> | null,
243:    removed: false,
245:    pagehideWatched: Promise.withResolvers<void>(),
248:      page.pagehideWatched.resolve();
253:        if (closed || page.removed) return;
254:        page.unloadEvents.push("pagehide");
256:        page.unloadEvents.push("visibilitychange");
261:      page.unloadEvents.push("beforeunload");
262:      if (page.beforeUnload === "listen" && page.unloadGate) {
263:        void page.unloadGate.promise.then(finish);
389:let desktopRendersNext = false;
395:let desktopReleased = Promise.withResolvers<void>();
398:  if (desktopRendersNext) {
399:    desktopRendersNext = false;
501:          desktopReleased.resolve();
549:  desktopRendersNext = true;
575:  desktopRendersNext = false;
581:  desktopReleased = Promise.withResolvers<void>();
729:      desktopRendersNext = true;
751:      desktopRendersNext = true;
764:      yield* Effect.promise(() => desktopReleased.promise);
808:      desktopRendersNext = true;
1235:      page.unloadGate = Promise.withResolvers<void>();
1239:      page.unloadGate.resolve();
1242:      expect(page.unloadEvents).toEqual(["beforeunload", "pagehide", "visibilitychange"]);
1254:      page.unloadGate = Promise.withResolvers<void>();
1275:        desktopRendersNext = true;
1289:          page.removed = true;
1293:        page.unloadGate = Promise.withResolvers<void>();
1310:          Promise.race([page.pagehideWatched.promise, sessionClosed.promise]),
1322:          page.unloadGate.resolve();
1325:        yield* Effect.promise(() => desktopReleased.promise);
1326:        expect(page.unloadEvents).toEqual(
1369:      expect(page.unloadEvents).toEqual(["beforeunload", "pagehide", "visibilitychange"]);
2387:      yield* Effect.promise(() => desktopReleased.promise);
2403:        desktopRendersNext = true;
2655:      const removed = yield* openWork().pipe(Effect.flip);
2656:      expect(removed).toMatchObject({
2843:        desktopRendersNext = true;
2890:      expect(desktopConnections[2]!.context.page.unloadEvents).toEqual([
2997:      desktopRendersNext = true;
3029:      desktopRendersNext = true;

```

## Turn 5

**shell** (completed)

```sh
cd apps/server/src/preview && sed -n 225,275p ServerBrowser.test.ts; sed -n 385,410p ServerBrowser.test.ts; sed -n 480,590p ServerBrowser.test.ts
```

Output:

```
      interactiveElements: [],
    })),
    ariaSnapshot: vi.fn(async () => '- button "delete" [ref=e1]'),
    locator: vi.fn((): unknown => {
      throw new Error("Unexpected locator action");
    }),
    isClosed: () => closed,
    // Models Playwright: unload handlers always run, but `beforeunload` only with
    // `runBeforeUnload`, and a guarding page stays open behind a `beforeunload` dialog.
    beforeUnload: "none" as "none" | "listen" | "guard",
    unloadEvents: [] as string[],
    beforeUnloadDialog: null as null | {
      accept: ReturnType<typeof vi.fn>;
      dismiss: ReturnType<typeof vi.fn>;
    },
    // Set to hold the page open after `beforeunload` until resolved, as Playwright's
    // `runBeforeUnload` close resolves before the page actually closes.
    unloadGate: null as PromiseWithResolvers<void> | null,
    removed: false,
    pagehideBinding: null as (() => void) | null,
    pagehideWatched: Promise.withResolvers<void>(),
    exposeFunction: vi.fn(async (_name: string, callback: () => void) => {
      page.pagehideBinding = callback;
      page.pagehideWatched.resolve();
    }),
    close: vi.fn(async (options?: { runBeforeUnload?: boolean }) => {
      if (closed) return;
      const finish = () => {
        if (closed || page.removed) return;
        page.unloadEvents.push("pagehide");
        page.pagehideBinding?.();
        page.unloadEvents.push("visibilitychange");
        closed = true;
        events.emit("close");
      };
      if (!options?.runBeforeUnload || page.beforeUnload === "none") return finish();
      page.unloadEvents.push("beforeunload");
      if (page.beforeUnload === "listen" && page.unloadGate) {
        void page.unloadGate.promise.then(finish);
        return;
      }
      if (page.beforeUnload === "listen") return finish();
      const dialog = {
        type: () => "beforeunload",
        message: () => "",
        defaultValue: () => "",
        accept: vi.fn(async () => finish()),
        dismiss: vi.fn(async () => {}),
      };
      page.beforeUnloadDialog = dialog;
      events.emit("dialog", dialog);
let focusedFrame: ReturnType<typeof makeFrame> | null = null;
let contextFailure: Error | null = null;
let pageSetupFailure: Error | null = null;
let initialNavigation: (() => Promise<void>) | null = null;
let desktopRendersNext = false;
let desktopPageUrl = "about:blank";
/** Replaces the answer to the desktop page's size reads. */
let desktopSizeAnswer: (() => Promise<Record<string, unknown>>) | null = null;
const desktopDetaches = new NodeEvents.EventEmitter();
let desktopDetachReady = Promise.withResolvers<void>();
let desktopReleased = Promise.withResolvers<void>();
const desktopTabs = new Set<string>();
const desktopRenders = (tabId: string) => {
  if (desktopRendersNext) {
    desktopRendersNext = false;
    desktopTabs.add(tabId);
  }
  return desktopTabs.has(tabId);
};
/** When set, a desktop that has not attached a tab waits for it the way the real channel does. */
let desktopAttachesLate = false;
let desktopAttachWaiting = Promise.withResolvers<void>();
const shownDesktopTabs = new Set<string>();
const releasedDesktopTabs: Array<string> = [];
const desktopLoadFailures = new Map<string, PreviewAutomationLoadError>();
const desktopTurns = new NodeEvents.EventEmitter();
      ),
    ),
    attached: Stream.callback<{ threadId: string; tabId: string }>((queue) =>
      Effect.acquireRelease(
        Effect.sync(() => {
          const onAttach = (key: { threadId: string; tabId: string }) =>
            Queue.offerUnsafe(queue, key);
          desktopDetaches.on("attach", onAttach);
          return onAttach;
        }),
        (onAttach) => Effect.sync(() => desktopDetaches.off("attach", onAttach)),
      ),
    ),
    isAttached: (key) => Effect.sync(() => desktopRenders(key.tabId)),
    isShown: (key) => shownDesktopTabs.has(key.tabId),
    loadFailure: (key) => desktopLoadFailures.get(key.tabId),
    endpoint: (key) =>
      Effect.acquireRelease(Effect.s
… (3634 more characters in traces.json.gz)
```

## Turn 6

Thinking:

```
I'm checking the "all" close case in the test, where a new tab gets opened during close-all. I also notice the `ready` fixture opens a first tab without the desktop flag, so it's headless, and close-all ends up closing that tab too.

I'm going through the remaining close-all paths now. The "all" case looks fine: the tab opened during close should survive, and the timing assertion on `browser.close` still holds even if the hook were missing, since later assertions would catch it. I'm also checking the fake-timer setup and the `page.removed` ordering, and both look correct.

Next I'm looking at the desktop detached path, where dropTab runs without closing the session, so nothing extra is needed there. Then I'm checking how the hook uses tab.page after unload, which seems fine since the closed handler calls tab.desktop.close(). I'm also tracing what happens to a tab that is still closing during the five-second wait, and the existing "closing" guard already blocks agent operations on it.

I'm looking at how `freeIdleAgentSlot` interacts with the mirror's event ordering. For desktop tabs it shouldn't matter, since a tab with a visible view has no viewers, but I'm checking whether the headless idle tabs that `closeIdleAgentTabs` misses could reach the same path. Either way the hook only closes the control and the tab gets dropped normally afterward.

I'm checking the rest of the close-all path for the `PreviewManager` hook: it's only registered in `ServerBrowser`'s make, so without a server runtime there's no hook at all. I also want to see whether any hand-written mock layers implement `PreviewManager` and would need the same treatment, so I'm searching for those.


```

**shell** (completed)

```sh
cd apps/server && rg -n "PreviewManager\b" src --glob '*.ts' | rg -v "^src/preview/(Manager|ServerBrowser)\.ts" | rg "succeed|mock|of\(|make\(" | head; rg -n "export const layer|Layer\." src/preview/Manager.ts | head
```

Output:

```
src/ws.test.ts:818:  Layer.mock(PreviewManager.PreviewManager)({}),
src/provider/AgentContextBudget.test.ts:64:  Layer.mock(PreviewManager)({}),
src/orchestration-v2/runtimeLayer.test.ts:430:      Layer.mock(PreviewManager.PreviewManager)({ close: () => Effect.void }),
src/provider/userInputAttachments.test.ts:331:                Layer.mock(PreviewManager.PreviewManager)({}),
src/mcp/toolkits/previewControls/handlers.test.ts:69:        Layer.succeed(Preview.PreviewManager, manager),
511:export const layer = Layer.effect(PreviewManager, make);

```

## Turn 7

Thinking:

```
Mocks are fine since Layer.mock covers them. Next I want to see who actually calls PreviewManager.close in orchestration-v2, since the runtimeLayer test depends on it, so I'll search for previewManager there.


```

**shell** (completed)

```sh
cd apps/server && rg -n "\.close\(\{ threadId" src --glob '!**/*.test.ts' | rg -iv terminal | head; rg -n "PreviewManager" src/orchestration-v2/*.ts | rg -v test | head
```

Output:

```
src/preview/ServerBrowser.ts:843:      runFork(manager.close({ threadId: tab.threadId, tabId: tab.tabId }).pipe(Effect.ignore));
src/preview/ServerBrowser.ts:1542:      await runPromise(manager.close({ threadId: longestIdle.threadId, tabId: longestIdle.tabId }));
src/preview/ServerBrowser.ts:1584:                    .close({ threadId: ThreadId.make(snapshot.threadId), tabId: snapshot.tabId })
src/preview/ServerBrowser.ts:2233:                  await runPromise(manager.close({ threadId: tab.threadId, tabId: tab.tabId }));
src/preview/ServerBrowser.ts:2310:      await runPromise(manager.close({ threadId: tab.threadId, tabId: tab.tabId }));
src/mcp/toolkits/previewControls/handlers.ts:39:        .close({ threadId: scope.thread.threadId, tabId: input.tabId })
src/orchestration-v2/ResourceCleanupService.ts:71:          .close({ threadId, deleteHistory: true })
src/orchestration-v2/ResourceCleanupService.ts:82:          .close({ threadId: ThreadId.make(threadId) })
src/orchestration-v2/ResourceCleanupService.ts:97:            devices.close({ threadId, hostId: session.hostId, deviceId: session.deviceId }),
src/orchestration-v2/ResourceCleanupService.ts:12:import * as PreviewManager from "../preview/Manager.ts";
src/orchestration-v2/ResourceCleanupService.ts:49:    const previews = yield* PreviewManager.PreviewManager;

```

## Turn 8

**shell** (completed)

```sh
cd apps/server && sed -n 40,120p src/orchestration-v2/ResourceCleanupService.ts; sed -n 20,60p src/mcp/toolkits/previewControls/handlers.ts
```

Output:

```
    cleanupDevices: () => Effect.void,
    cleanupAttachments: () => Effect.void,
  }),
}) {}

export const layer = Layer.effect(
  ResourceCleanupService,
  Effect.gen(function* () {
    const terminals = yield* TerminalManager.TerminalManager;
    const previews = yield* PreviewManager.PreviewManager;
    const devices = yield* DeviceService.DeviceService;
    const fileSystem = yield* FileSystem.FileSystem;
    const config = yield* ServerConfig.ServerConfig;
    const scheduledTasks = yield* ScheduledTaskService.ScheduledTaskService;
    return {
      cleanupScheduledTasks: Effect.fn("ResourceCleanupService.cleanupScheduledTasks")(function (
        threadId: ThreadId,
      ) {
        return scheduledTasks
          .deleteForThread(threadId)
          .pipe(
            Effect.mapError(
              (cause) =>
                new ResourceCleanupError({ operation: "scheduled-tasks", threadId, cause }),
            ),
          );
      }),
      cleanupTerminals: Effect.fn("ResourceCleanupService.cleanupTerminals")(function (
        threadId: string,
      ) {
        return terminals
          .close({ threadId, deleteHistory: true })
          .pipe(
            Effect.mapError(
              (cause) => new ResourceCleanupError({ operation: "terminal", threadId, cause }),
            ),
          );
      }),
      cleanupPreviews: Effect.fn("ResourceCleanupService.cleanupPreviews")(function (
        threadId: string,
      ) {
        return previews
          .close({ threadId: ThreadId.make(threadId) })
          .pipe(
            Effect.mapError(
              (cause) => new ResourceCleanupError({ operation: "preview", threadId, cause }),
            ),
          );
      }),
      cleanupDevices: Effect.fn("ResourceCleanupService.cleanupDevices")(function* (
        threadId: ThreadId,
      ) {
        // One close per session, so a reconnecting host does not keep the other hosts' claims.
        const sessions = yield* devices.sessionsForThread(threadId);
        const [, failures] = yield* Effect.partition(
          sessions,
          (session) =>
            devices.close({ threadId, hostId: session.hostId, deviceId: session.deviceId }),
          { concurrency: 1 },
        );
        const [failure] = failures;
        if (failure !== undefined)
          return yield* new ResourceCleanupError({ operation: "device", threadId, cause: failure });
      }),
      cleanupAttachments: Effect.fn("ResourceCleanupService.cleanupAttachments")(function (
        attachmentIds: ReadonlyArray<string>,
      ) {
        return Effect.forEach(
          attachmentIds,
          (attachmentId) => {
            const extension = parseAttachmentFileExtension(attachmentId);
            const path =
              resolveAttachmentPathById({
                attachmentsDir: config.attachmentsDir,
                attachmentId,
              }) ??
              (extension
                ? resolveAttachmentRelativePath({
                    attachmentsDir: config.attachmentsDir,
                    relativePath: `${attachmentId}.${extension}`,
                  })
      return {
        ...result,
        sessions: result.sessions.slice(start, end),
        nextCursor: end < result.sessions.length ? end : null,
      };
    }),
  ),
  t3_preview_close: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const { scope, manager } = yield* access;
      const { sessions } = yield* manager.list({ threadId: scope.thread.threadId });
      if (
        sessions.some((session) => session.tabId === input.tabId && session.runtime === "server")
      ) {
        const broker = yield* PreviewAutomationBroker.PreviewAutomationBroker;
        yield* broker.invoke({ scope, operation: "close", input: {}, tabId: input.tabId });
        return {};
      }
      yield* manager
        .close({ threadId: scope.thread.threadId, tabId: input.tabId })
        .pipe(Effect.mapError(unavailable));
      return {};
    }),
  )
… (6 more characters in traces.json.gz)
```

## Turn 9

Thinking:

```
I'm checking whether the hook can hang during thread deletion: the desktop may already have unmounted the thread's preview surfaces, so the 5s wait for pagehide might never see one, and I'm wondering whether closing an already-removed page would reject.

I'm wondering whether the 5s wait for pagehide could just sit there if the desktop has already unmounted the thread's surfaces, or whether closing an already-removed page would reject. If the CDP connection is gone, the close event would fire and drop the tab. Thread deletion now blocks cleanup for up to 5s, so I want to check where cleanupPreviews gets called, probably in the effect worker, and whether that stalls other effects.


```

**shell** (completed)

```sh
cd apps/server && rg -n "cleanupPreviews" src --glob '!**/*.test.ts'
```

Output:

```
src/orchestration-v2/EffectWorker.ts:574:            return resourceCleanup.cleanupPreviews(effect.threadId).pipe(
src/orchestration-v2/ResourceCleanupService.ts:29:  readonly cleanupPreviews: (threadId: string) => Effect.Effect<void, ResourceCleanupError>;
src/orchestration-v2/ResourceCleanupService.ts:39:    cleanupPreviews: () => Effect.void,
src/orchestration-v2/ResourceCleanupService.ts:78:      cleanupPreviews: Effect.fn("ResourceCleanupService.cleanupPreviews")(function (

```

## Turn 10

**shell** (completed)

```sh
cd apps/server && sed -n 540,600p src/orchestration-v2/EffectWorker.ts; rg -n "concurrency|forkScoped|runForEach|drain" src/orchestration-v2/EffectWorker.ts | head -30
```

Output:

```
          case "scheduled-tasks.cleanup":
            return resourceCleanup.cleanupScheduledTasks(effect.threadId).pipe(
              Effect.mapError(
                (cause) =>
                  new OrchestrationEffectExecutionError({
                    effectId: effect.id,
                    effectType: effect.request.type,
                    cause,
                  }),
              ),
            );
          // Archive and delete queue this one per-thread teardown, so it also releases the
          // thread's device claims; the devices stay booted for other threads.
          case "terminal.cleanup":
            return Effect.partition(
              [
                resourceCleanup.cleanupTerminals(effect.threadId),
                resourceCleanup.cleanupDevices(effect.threadId),
              ],
              (cleanup) => cleanup,
            ).pipe(
              Effect.flatMap(([, [failure]]) =>
                failure === undefined ? Effect.void : Effect.fail(failure),
              ),
              Effect.mapError(
                (cause) =>
                  new OrchestrationEffectExecutionError({
                    effectId: effect.id,
                    effectType: effect.request.type,
                    cause,
                  }),
              ),
            );
          case "preview.cleanup":
            return resourceCleanup.cleanupPreviews(effect.threadId).pipe(
              Effect.mapError(
                (cause) =>
                  new OrchestrationEffectExecutionError({
                    effectId: effect.id,
                    effectType: effect.request.type,
                    cause,
                  }),
              ),
            );
          case "attachment.cleanup":
            return resourceCleanup.cleanupAttachments(effect.request.attachmentIds).pipe(
              Effect.mapError(
                (cause) =>
                  new OrchestrationEffectExecutionError({
                    effectId: effect.id,
                    effectType: effect.request.type,
                    cause,
                  }),
              ),
            );
          case "thread-title.generate":
            return threadTitleRegeneration
              .execute({
                threadId: effect.threadId,
                requestId: effect.commandId,
                kind: effect.request.kind,
680:  readonly drain: (maxEffects?: number) => Effect.Effect<number, OrchestrationEffectWorkerError>;
926:        drain: Effect.fn("EffectWorker.drain")(function* (maxEffects = Number.MAX_SAFE_INTEGER) {
940:  readonly concurrency?: number;
951:      const requestedConcurrency = options.concurrency ?? DEFAULT_EFFECT_WORKER_CONCURRENCY;
952:      const concurrency = Number.isFinite(requestedConcurrency)
961:      const claimLimits = concurrency > 1 ? { maxRunningTitleGenerations: concurrency - 1 } : {};
1009:        Array.from({ length: concurrency }, () => runWorker),
1011:          concurrency: "unbounded",

```

## Turn 11

Thinking:

```
I'm checking how the worker concurrency limit interacts with a stalled desktop page in a deleted thread, which holds a worker slot for about five seconds. I'm also looking at whether the desktop removing an archived thread's webviews before cleanup runs causes page.close to fail and the close event to drop the tab, along with the exposeFunction rejection in unloadDesktopPage that gets caught.

I'm now weighing whether an effect timeout or interruption could cut the worker loose, and I'm noting that beforeunload is already handled by the dialog accept and that Promise.all covers the thread-wide close.

I'm checking how the agent close path changed: the old explicit `control.close()` and unload calls ran before `manager.close`, and now the hook does that work, looking up the same tab by key. I'm also confirming that popups and the human-controlled UI close path don't need any changes.

I'm going over the headless tabs: their control gets closed before the publish, so for a moment they stay in the tab list and agent calls would hit a control-closed error. I think that's minor. The concurrent close and the stale snapshot both look fine, and the announce retries that hit a closed session should just be ignored.

I'm checking the timeout case next, where the fake timers are installed after the open but before the close, so the unload's grace period timer is faked too.

I'm checking the timeout test next: the fake timers are installed after the open, so the grace-period timer is faked too, and advancing by 4999ms should leave the tab still open. After one more millisecond the hook's promise resolves and the close is published. I don't see any timers left behind for desktop tab drops.

I'm checking what happens when the hook calls `tab.control.close()` from inside the running agent action: whether close waits for the queue to drain or interrupts the current callback. If it interrupts, the `void` means nothing awaits it, so the original failure could get replaced by an interruption error.

I'm confirming that dropTab with `false` still calls control.close before rethrowing the cause, so the existing order holds and nothing changes there. Inside the agent action, the hook's unload ends up behind control close, which is the intended interruption of an in-flight action. I'm also wondering whether the desktop treats a closed webview as a detach and triggers a second drop, which I still need to check.

I'm checking whether dropTab with closeSession set to true runs before the original manager.close publishes, since the desktop endpoint release would then come ahead of the closed event. I'm also noting that the page close handler's second manager.close finds no tab and publishes right away, which is already covered.

I'm noting that the hook's publish and the page close handler can race, but in the real success path the close runs after the pagehide binding and that should be harmless. I also want to check whether releasing the desktop endpoint actually tells the desktop to remove the webview, or only detaches the debugger.

I'm checking `idleAgentTabs()` and whether `freeIdleAgentSlot` might pick a tab that is already closing; that would share the in-flight unload, which seems fine. I'm also confirming that a tab with a pending dialog is skipped by the hook.

I'm now considering whether the web client waits on the close RPC before removing the tab, since a page with a slow beforeunload or pagehide could keep the tab visible for up to five seconds after the user clicks close.

I'm checking whether the web client removes a server tab locally as soon as close is requested, or waits for the server's closed event, since a slow beforeunload or pagehide could leave the tab visible for up to five seconds.


```

**shell** (completed)

```sh
cd apps && rg -n "previewClose" --glob '!**/*.test.*' -l | head; rg -n "PAGE_CLOSE_GRACE_MS =" server/src/preview/ServerBrowser.ts
```

Output:

```
server/src/ws.ts
server/src/observability/RpcInstrumentation.ts
server/src/auth/RpcAuthorization.ts
392:const PAGE_CLOSE_GRACE_MS = 5_000;

```

## Turn 12

**shell** (completed)

```sh
cd /work && rg -n "preview\.close|previewClose|closePreview" packages/client-runtime/src apps/web/src --glob '!**/*.test.*' | head -20
```

Output:

```
packages/client-runtime/src/state/preview.ts:62:      tag: WS_METHODS.previewClose,
apps/web/src/hooks/useRightPanelSurfaceClose.ts:10:import { closePreviewSession } from "../components/preview/closePreviewSession";
apps/web/src/hooks/useRightPanelSurfaceClose.ts:41:  const closePreview = useAtomCommand(previewEnvironment.close, "preview close");
apps/web/src/hooks/useRightPanelSurfaceClose.ts:57:      void closePreviewSession({
apps/web/src/hooks/useRightPanelSurfaceClose.ts:58:        closePreview,
apps/web/src/components/chat/useRightPanelActions.ts:165:  const closePreviewPanel = () => {
apps/web/src/components/chat/useRightPanelActions.ts:182:  const closePreviewPanelStable = useStableCallback(closePreviewPanel);
apps/web/src/components/chat/useRightPanelActions.ts:186:      closePreviewPanel();
apps/web/src/components/chat/useRightPanelActions.ts:215:      closePreviewPanel();
apps/web/src/components/chat/useRightPanelActions.ts:336:    closePreviewPanelStable,
apps/web/src/components/ChatView.tsx:2360:    closePreviewPanelStable,
apps/web/src/components/ChatView.tsx:3958:          onCloseSheet={closePreviewPanelStable}
apps/web/src/components/preview/closePreviewSession.ts:13:  readonly closePreview: (input: {
apps/web/src/components/preview/closePreviewSession.ts:22:export async function closePreviewSession<E>(
apps/web/src/components/preview/closePreviewSession.ts:26:  const result = await input.closePreview({
apps/web/src/components/preview/PreviewView.tsx:69:import { closePreviewSession } from "./closePreviewSession";
apps/web/src/components/preview/PreviewView.tsx:192:  const closePreview = useAtomCommand(previewEnvironment.close, "preview close");
apps/web/src/components/preview/PreviewView.tsx:474:    await closePreviewSession({ closePreview, snapshot, tabId, threadRef });

```

## Turn 13

**shell** (completed)

```sh
cd /work && cat apps/web/src/components/preview/closePreviewSession.ts; sed -n 30,75p apps/web/src/hooks/useRightPanelSurfaceClose.ts
```

Output:

```
import type { AtomCommandResult } from "@t3tools/client-runtime/state/runtime";
import type {
  EnvironmentId,
  PreviewCloseInput,
  PreviewSessionSnapshot,
  ScopedThreadRef,
} from "@t3tools/contracts";

import { useClosedViewStore } from "~/closedViewStore";
import { beginPreviewSessionClose, cancelPreviewSessionClose } from "~/previewStateStore";

interface ClosePreviewSessionInput<E> {
  readonly closePreview: (input: {
    readonly environmentId: EnvironmentId;
    readonly input: PreviewCloseInput;
  }) => Promise<AtomCommandResult<void, E>>;
  readonly snapshot: PreviewSessionSnapshot | null;
  readonly tabId: string;
  readonly threadRef: ScopedThreadRef;
}

export async function closePreviewSession<E>(
  input: ClosePreviewSessionInput<E>,
): Promise<AtomCommandResult<void, E>> {
  beginPreviewSessionClose(input.threadRef, input.tabId);
  const result = await input.closePreview({
    environmentId: input.threadRef.environmentId,
    input: { threadId: input.threadRef.threadId, tabId: input.tabId },
  });
  if (result._tag === "Failure") {
    cancelPreviewSessionClose(input.threadRef, input.snapshot, input.tabId);
  } else if (input.snapshot) {
    useClosedViewStore.getState().remember({
      kind: "browser",
      threadRef: input.threadRef,
      snapshot: input.snapshot,
    });
  }
  return result;
}
import { useStableCallback } from "./useStableCallback";

/**
 * Closing releases preview and terminal sessions, and deletes a side chat that never ran.
 * Agent-driven browsers and terminal tabs require confirmation.
 */
export function useRightPanelSurfaceClose(input: {
  readonly threadRef: ScopedThreadRef | null;
  readonly terminalLabelsById: ReadonlyMap<string, string>;
}) {
  const { threadRef, terminalLabelsById } = input;
  const closePreview = useAtomCommand(previewEnvironment.close, "preview close");
  const deleteThread = useAtomCommand(threadEnvironment.delete, "side chat delete");
  const canOperatePreview = useEnvironmentScope(
    threadRef?.environmentId ?? null,
    AuthPreviewOperateScope,
  );
  const previewState = useThreadPreviewState(threadRef);
  const terminalActions = useThreadTerminalActions(threadRef);
  const storeCloseTerminal = useTerminalUiStateStore((state) => state.closeTerminal);
  const surfaces = useRightPanelStore(
    (state) => selectThreadRightPanelState(state.byThreadKey, threadRef).surfaces,
  );

  const releaseSurfaceResources = (ref: ScopedThreadRef, surface: RightPanelSurface) => {
    // Without preview access, server state remains until an authorized close or restart.
    if (canOperatePreview && surface.kind === "preview" && surface.resourceId) {
      void closePreviewSession({
        closePreview,
        snapshot: previewState.sessions[surface.resourceId] ?? null,
        tabId: surface.resourceId,
        threadRef: ref,
      });
    }
    if (
      surface.kind === "terminal" &&
      readEnvironmentScope(ref.environmentId, AuthTerminalOperateScope)
    ) {
      for (const terminalId of surface.terminalIds) {
        storeCloseTerminal(ref, terminalId);
        terminalActions.closeTerminalSession(terminalId, ref);
      }
    }
    if (
      surface.kind === "side-chat" &&
      readEnvironmentScope(ref.environmentId, AuthOrchestrationOperateScope) &&

```

## Turn 14

Thinking:

```
I'm checking whether the desktop drops the page surface as soon as beginPreviewSessionClose fires, since an optimistic hide would let the webview unmount before the server publishes closed. If that happens, the unload fix wouldn't cover client-initiated closes. I'll look at previewStateStore and the desktop's webview mount condition to confirm.


```

**shell** (completed)

```sh
cd /work && rg -n "beginPreviewSessionClose|closingSessions|closing" apps/web/src/previewStateStore.ts | head -30
```

Output:

```
422:export function beginPreviewSessionClose(ref: ScopedThreadRef, tabId: string): void {

```

## Turn 15

**shell** (completed)

```sh
cd /work && sed -n 400,470p apps/web/src/previewStateStore.ts
```

Output:

```
}

export function applyPreviewDesktopState(
  ref: ScopedThreadRef,
  tabId: string,
  overlay: DesktopPreviewOverlay | null,
): void {
  updateThreadPreviewState(ref, (current) => {
    if (isPreviewStateEqual(current.desktopByTabId[tabId] ?? null, overlay)) {
      return current;
    }
    const desktopByTabId = { ...current.desktopByTabId };
    if (overlay) desktopByTabId[tabId] = overlay;
    else delete desktopByTabId[tabId];
    return {
      ...current,
      desktopByTabId,
      desktopOverlay: current.activeTabId === tabId ? overlay : current.desktopOverlay,
    };
  });
}

export function beginPreviewSessionClose(ref: ScopedThreadRef, tabId: string): void {
  updateThreadPreviewState(ref, (current) => {
    const suppressedTabIds = new Set(current.suppressedTabIds);
    suppressedTabIds.add(tabId);
    return {
      ...removeSession(current, tabId),
      suppressedTabIds,
    };
  });
}

export function cancelPreviewSessionClose(
  ref: ScopedThreadRef,
  snapshot: PreviewSessionSnapshot | null,
  tabId: string,
): void {
  updateThreadPreviewState(ref, (current) => {
    if (!current.suppressedTabIds.has(tabId)) return current;
    const suppressedTabIds = new Set(current.suppressedTabIds);
    suppressedTabIds.delete(tabId);
    if (!snapshot) {
      return { ...current, suppressedTabIds };
    }
    const recentlySeenUrls =
      snapshot.navStatus._tag !== "Idle"
        ? dedupeRecentUrls(current.recentlySeenUrls, snapshot.navStatus.url)
        : current.recentlySeenUrls;
    return {
      ...current,
      snapshot,
      sessions: { ...current.sessions, [snapshot.tabId]: snapshot },
      suppressedTabIds,
      activeTabId: snapshot.tabId,
      desktopOverlay: current.desktopByTabId[snapshot.tabId] ?? null,
      recentlySeenUrls,
    };
  });
}

export function setActivePreviewTab(ref: ScopedThreadRef, tabId: string): void {
  updateThreadPreviewState(ref, (current) => {
    const snapshot = current.sessions[tabId];
    if (!snapshot || current.activeTabId === tabId) return current;
    return {
      ...current,
      activeTabId: tabId,
      snapshot,
      desktopOverlay: current.desktopByTabId[tabId] ?? null,
    };

```

## Turn 16

Thinking:

```
I removed the session from local state right away when the client closes it, so I'm checking whether the desktop renderer mounts server-tab webviews from this same web session state. If it does, the webview would unmount as soon as the user clicks close, before the server gets the RPC, which means the fix doesn't cover a user-initiated client close.

I'm still on the same point: the desktop that started the close would lose its webview before the server gets the RPC, so the fix wouldn't help there. Now I need to find where desktop renders those webviews.


```

**shell** (completed)

```sh
cd /work && rg -n "suppressedTabIds" apps/web/src --glob '!**/*.test.*' | head -20; rg -ln "runtime === \"server\"" apps/web/src/components/preview | head
```

Output:

```
apps/web/src/previewStateStore.ts:34:  suppressedTabIds: ReadonlySet<string>;
apps/web/src/previewStateStore.ts:47:  suppressedTabIds: new Set<string>(),
apps/web/src/previewStateStore.ts:192:          if (current.suppressedTabIds.has(snapshot.tabId)) return current;
apps/web/src/previewStateStore.ts:233:          if (!closed.suppressedTabIds.has(event.tabId)) return closed;
apps/web/src/previewStateStore.ts:234:          const suppressedTabIds = new Set(closed.suppressedTabIds);
apps/web/src/previewStateStore.ts:235:          suppressedTabIds.delete(event.tabId);
apps/web/src/previewStateStore.ts:236:          return { ...closed, suppressedTabIds };
apps/web/src/previewStateStore.ts:266:    if (current.suppressedTabIds.has(snapshot.tabId)) return current;
apps/web/src/previewStateStore.ts:287:    if (current.suppressedTabIds.has(snapshot.tabId)) return current;
apps/web/src/previewStateStore.ts:316:    const currentSuppressedTabIds = sameServer ? current.suppressedTabIds : new Set<string>();
apps/web/src/previewStateStore.ts:337:    const suppressedTabIds = new Set(
apps/web/src/previewStateStore.ts:353:      current.suppressedTabIds.size === suppressedTabIds.size
apps/web/src/previewStateStore.ts:360:      suppressedTabIds,
apps/web/src/previewStateStore.ts:424:    const suppressedTabIds = new Set(current.suppressedTabIds);
apps/web/src/previewStateStore.ts:425:    suppressedTabIds.add(tabId);
apps/web/src/previewStateStore.ts:428:      suppressedTabIds,
apps/web/src/previewStateStore.ts:439:    if (!current.suppressedTabIds.has(tabId)) return current;
apps/web/src/previewStateStore.ts:440:    const suppressedTabIds = new Set(current.suppressedTabIds);
apps/web/src/previewStateStore.ts:441:    suppressedTabIds.delete(tabId);
apps/web/src/previewStateStore.ts:443:      return { ...current, suppressedTabIds };
apps/web/src/components/preview/ThreadPreviewMiniPlayer.tsx
apps/web/src/components/preview/PreviewView.tsx
apps/web/src/components/preview/agentOpenedPreviews.ts

```

## Turn 17

**shell** (completed)

```sh
cd /work && rg -n "webview|DesktopServerTab|desktopRenders|serverTab" apps/web/src/components/preview/*.tsx | head -30; ls apps/web/src/components/preview | head -60
```

Output:

```
apps/web/src/components/preview/ThreadPreviewMiniPlayer.tsx:141:  const serverTab =
apps/web/src/components/preview/ThreadPreviewMiniPlayer.tsx:154:    serverTab && streamViewport
apps/web/src/components/preview/ThreadPreviewMiniPlayer.tsx:161:  return { serverEpoch: previewState.serverEpoch, snapshot, desktopOverlay, serverTab, sourceSize };
apps/web/src/components/preview/ThreadPreviewMiniPlayer.tsx:215:  const { serverEpoch, snapshot, desktopOverlay, serverTab, sourceSize } =
apps/web/src/components/preview/ThreadPreviewMiniPlayer.tsx:237:      if (serverTab) {
apps/web/src/components/preview/ThreadPreviewMiniPlayer.tsx:254:        title: serverTab ? "Unable to pop out preview" : "Unable to update popped-out preview",
apps/web/src/components/preview/ThreadPreviewMiniPlayer.tsx:265:  const poppedOut = serverTab ? serverPictureInPicture : Boolean(desktopOverlay?.pictureInPicture);
apps/web/src/components/preview/ThreadPreviewMiniPlayer.tsx:266:  const canPopOut = serverTab
apps/web/src/components/preview/ThreadPreviewMiniPlayer.tsx:289:                  disabled={!serverTab && !desktopOverlay?.hasWebContents}
apps/web/src/components/preview/ThreadPreviewMiniPlayer.tsx:305:        serverTab ? (
apps/web/src/components/preview/PreviewView.tsx:152:    .querySelector<HTMLElement>(`[data-preview-viewport="${CSS.escape(runtimeTabId)}"] webview`)
apps/web/src/components/preview/PreviewView.tsx:832:      // presses would stay in the app; only focusing the <webview> element hands them to the page.
addBrowserSurface.ts
AgentBrowserCursor.tsx
agentBrowserCursorLogic.ts
agentOpenedPreviews.test.ts
agentOpenedPreviews.ts
BrowserMockup.tsx
closePreviewSession.test.ts
closePreviewSession.ts
errorCodeMessages.ts
fileExplorerLabel.ts
openDiscoveredPort.ts
openPreviewSession.test.ts
openPreviewSession.ts
openTerminalLinkInPreview.test.ts
openTerminalLinkInPreview.ts
previewActionBus.ts
PreviewAnnotationSpeech.tsx
previewBridge.ts
PreviewChromeRow.tsx
previewConstants.ts
PreviewEmptyState.tsx
previewEmptyStateLogic.ts
PreviewFaviconIcon.tsx
PreviewFindBar.tsx
PreviewLocalServerCard.tsx
previewMiniPlayerLayout.test.ts
previewMiniPlayerLayout.ts
PreviewMoreMenu.tsx
PreviewPanel.tsx
PreviewPanelShell.browser.test.tsx
PreviewPanelShell.tsx
PreviewRecentUrlCard.tsx
previewSessionSync.browser.test.ts
PreviewUnreachable.tsx
PreviewView.browser.test.tsx
PreviewView.tsx
RightPanelResizeHandle.tsx
showPreviewPopup.ts
ThreadPreviewMiniPlayer.tsx
thumbButtons.ts
useDiscoveredLocalServers.test.ts
useDiscoveredLocalServers.ts
usePreviewBridge.test.ts
usePreviewBridge.ts
usePreviewSession.ts
ZoomIndicator.tsx

```

## Turn 18

Thinking:

```
I'm looking for where the desktop mounts the server-tab webviews, starting with a search for "server" and "attach" in apps/desktop. My guess is they live in the main process as WebContentsView instances keyed by preview events. I also want to check how removal is decided, so I'll look at previewSessionSync and usePreviewBridge in the web app, plus any "closed" handling in its preview bridge.


```

**shell** (completed)

```sh
cd /work && rg -n "removeServerTab|destroy|closeTab|\.close\(" apps/web/src/components/preview/previewBridge.ts apps/web/src/components/preview/usePreviewBridge.ts | head -20; rg -ln "server.*tab|serverTab" apps/desktop/src | head
```

Output:

```
apps/desktop/src/preload.ts
apps/desktop/src/ipc/methods/preview.ts
apps/desktop/src/preview/DesktopBrowserHost.test.ts
apps/desktop/src/preview/Manager.test.ts
apps/desktop/src/preview/Manager.ts

```

## Turn 19

**shell** (completed)

```sh
cd /work && rg -n "server" apps/desktop/src/ipc/methods/preview.ts | head -20; rg -n "syncServerTabs|serverTabs|ServerTab" apps/web/src apps/desktop/src/preview/Manager.ts --glob '!**/*.test.*' | head -30
```

Output:

```
86:    serverTab,
89:    yield* manager.createTab(tabId, { zoomFactor, colorScheme, serverTab });
apps/desktop/src/preview/Manager.ts:1022:    closedServerTab?: PreviewTabState["serverTab"],
apps/desktop/src/preview/Manager.ts:1030:    if (control) yield* releaseControlSession(control, closedServerTab);
apps/desktop/src/preview/Manager.ts:1037:    closedServerTab?: PreviewTabState["serverTab"],
apps/desktop/src/preview/Manager.ts:1039:    if (closedServerTab) browserHost.detach(closedServerTab);
apps/desktop/src/preview/Manager.ts:3426:  const updateServerTabCapturing = Effect.fn("PreviewManager.updateServerTabCapturing")(
apps/desktop/src/preview/Manager.ts:3450:        browserHost.painting.pipe(Stream.runForEach(updateServerTabCapturing), listen),
apps/web/src/browser/ElectronBrowserHost.tsx:32:import { rendersServerTabNatively } from "./previewRuntime";
apps/web/src/browser/ElectronBrowserHost.tsx:47:              rendersServerTabNatively(threadRef.environmentId, primaryEnvironmentId, snapshot),
apps/web/src/browser/previewRuntime.ts:44:export function rendersServerTabNatively(
apps/web/src/browser/previewRuntime.ts:58:export function useRendersServerTabNatively(
apps/web/src/browser/previewRuntime.ts:62:  return rendersServerTabNatively(environmentId, useAtomValue(primaryEnvironmentIdAtom), snapshot);
apps/web/src/components/preview/ThreadPreviewMiniPlayer.tsx:26:import { rendersServerTabNatively } from "~/browser/previewRuntime";
apps/web/src/components/preview/ThreadPreviewMiniPlayer.tsx:144:    !rendersServerTabNatively(threadRef.environmentId, primaryEnvironmentId, snapshot);
apps/web/src/components/preview/PreviewView.tsx:87:import { alternatePreviewRuntime, useRendersServerTabNatively } from "~/browser/previewRuntime";
apps/web/src/components/preview/PreviewView.tsx:126:function ServerTabFileNotShown(props: {
apps/web/src/components/preview/PreviewView.tsx:212:  const nativeServerTab = useRendersServerTabNatively(threadRef.environmentId, snapshot);
apps/web/src/components/preview/PreviewView.tsx:213:  const isServerTab = snapshot?.runtime === "server" && !nativeServerTab;
apps/web/src/components/preview/PreviewView.tsx:230:  const serverInputDisabled = isServerTab && serverControlledTabId !== runtimeTabId;
apps/web/src/components/preview/PreviewView.tsx:234:    tabId && !isServerTab ? (previewState.desktopByTabId[tabId] ?? null) : null;
apps/web/src/components/preview/PreviewView.tsx:245:    isServerTab && !showEmptyState && !isUnreachable && serverFrameTabId !== runtimeTabId;
apps/web/src/components/preview/PreviewView.tsx:258:    if (isServerTab && serverSurfaceRef.current) {
apps/web/src/components/preview/PreviewView.tsx:312:        isServerTab || !previewBridge
apps/web/src/components/preview/PreviewView.tsx:332:    if (isServerTab) serverSurfaceRef.current?.reload();
apps/web/src/components/preview/PreviewView.tsx:336:  const adjustServerTab = async (change: Omit<PreviewAdjustInput, "threadId" | "tabId">) => {
apps/web/src/components/preview/PreviewView.tsx:366:    if (next !== serverZoomFactor) void adjustServerTab({ zoomFactor: next });
apps/web/src/components/preview/PreviewView.tsx:373:    !isServerTab &&
apps/web/src/components/preview/PreviewView.tsx:418:        zoomFactor: isServerTab ? serverZoomFactor : layoutZoomFactor,
apps/web/src/components/preview/PreviewView.tsx:424:    if (isServerTab) serverSurfaceRef.current?.history(-1);
apps/web/src/components/preview/PreviewView.tsx:429:    if (isServerTab) serverSurfaceRef.current?.history(1);
apps/web/src/components/preview/PreviewView.tsx:492:        hardReload: () => void adjustServerTab({ hardReload: true }),

```

## Turn 20

**shell** (completed)

```sh
cd /work && sed -n 25,110p apps/web/src/browser/ElectronBrowserHost.tsx
```

Output:

```
import { useEnvironmentScope } from "~/state/session";

import { readPreviewAnnotationTheme } from "./annotationTheme";
import { useBrowserDefaults } from "./browserDefaults";
import { useBrowserPointerStore } from "./browserPointerStore";
import { HostedBrowserWebview } from "./HostedBrowserWebview";
import { openUrlInPreview } from "./openFileInPreview";
import { rendersServerTabNatively } from "./previewRuntime";
import { previewRuntimeTabId } from "./previewRuntimeTabId";

/** Every session this window renders as a hosted webview, in a fixed (non-display) order. */
function hostedBrowserSessions(
  previewByThreadKey: Record<string, ThreadPreviewState>,
  primaryEnvironmentId: EnvironmentId | null,
) {
  const activeSessions = Object.entries(previewByThreadKey).flatMap(([threadKey, previewState]) => {
    const threadRef = parseScopedThreadKey(threadKey);
    return threadRef
      ? Object.values(previewState.sessions)
          .filter(
            (snapshot) =>
              snapshot.runtime !== "server" ||
              rendersServerTabNatively(threadRef.environmentId, primaryEnvironmentId, snapshot),
          )
          .map((snapshot) => ({
            threadRef,
            snapshot,
            runtimeTabId: previewRuntimeTabId(threadRef, previewState.serverEpoch, snapshot.tabId),
            pictureInPicture:
              previewState.desktopByTabId[snapshot.tabId]?.pictureInPicture ?? false,
            zoomFactor: previewState.desktopByTabId[snapshot.tabId]?.zoomFactor ?? 1,
          }))
      : [];
  });
  // Electron destroys a moved webview's guest, so the render order must not follow the server's
  // updatedAt order. Any fixed order works; this one is not a display order.
  return activeSessions.toSorted((left, right) =>
    left.runtimeTabId < right.runtimeTabId ? -1 : left.runtimeTabId > right.runtimeTabId ? 1 : 0,
  );
}

function startAnnotationThemeSync(preview: DesktopPreviewBridge): () => void {
  let lastSerializedTheme = "";
  const syncTheme = () => {
    const theme = readPreviewAnnotationTheme();
    const serializedTheme = JSON.stringify(theme);
    if (serializedTheme === lastSerializedTheme) return;
    lastSerializedTheme = serializedTheme;
    void preview.setAnnotationTheme(theme).catch(() => {
      lastSerializedTheme = "";
    });
  };
  // App services start before the first paint, when the theme styles may not be applied yet.
  const frameId = window.requestAnimationFrame(syncTheme);
  const observer = new MutationObserver(syncTheme);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["class", "style"],
  });
  const headObserver = new MutationObserver(syncTheme);
  headObserver.observe(document.head, {
    childList: true,
    subtree: true,
    characterData: true,
  });
  return () => {
    window.cancelAnimationFrame(frameId);
    observer.disconnect();
    headObserver.disconnect();
  };
}

function openLinkInPreview({ tabId, url, background }: DesktopPreviewOpenLinkEvent): void {
  const source = hostedBrowserSessions(
    readActivePreviewSessions(),
    appAtomRegistry.get(primaryEnvironmentIdAtom),
  ).find((session) => session.runtimeTabId === tabId);
  if (!source) return;
  void openUrlInPreview({
    threadRef: source.threadRef,
    url,
    openPreview: (input) => runAtomCommand(appAtomRegistry, previewEnvironment.open, input),
    profileId: source.snapshot.profileId,
    background,
  });
}

```

## Turn 21

Thinking:

```
I'm checking the hosted-webview path: the tab is removed from `previewState.sessions` synchronously in `beginPreviewSessionClose`, before the close RPC goes out. So when the user closes a tab from the desktop app, the webview disappears before the server-side hook can run, which means the server fix won't help in that case. The CDP `page.close` call comes after that.

The fix would fail for client-initiated closes: the webview is pulled from the session list synchronously before the close request even goes out, so the CDP page close lands on a webview that's already gone. I want to confirm that `removeSession` really drops the entry from `sessions`.


```

**shell** (completed)

```sh
cd /work && rg -n "function removeSession" -A20 apps/web/src/previewStateStore.ts
```

Output:

```
(no output)Exit code: 1
```

## Turn 22

**shell** (completed)

```sh
cd /work && rg -n "removeSession" apps/web/src/previewStateStore.ts; rg -n "const removeSession" -A15 apps/web/src packages/client-runtime/src
```

Output:

```
147:const removeSession = (current: ThreadPreviewState, tabId: string): ThreadPreviewState => {
232:          const closed = removeSession(current, event.tabId);
427:      ...removeSession(current, tabId),
apps/web/src/previewStateStore.ts:147:const removeSession = (current: ThreadPreviewState, tabId: string): ThreadPreviewState => {
apps/web/src/previewStateStore.ts-148-  if (!current.sessions[tabId]) return current;
apps/web/src/previewStateStore.ts-149-  const { [tabId]: _closed, ...sessions } = current.sessions;
apps/web/src/previewStateStore.ts-150-  const { [tabId]: _desktop, ...desktopByTabId } = current.desktopByTabId;
apps/web/src/previewStateStore.ts-151-  const nextSnapshot = latestSnapshot(sessions);
apps/web/src/previewStateStore.ts-152-  const activeTabId =
apps/web/src/previewStateStore.ts-153-    current.activeTabId === tabId ? (nextSnapshot?.tabId ?? null) : current.activeTabId;
apps/web/src/previewStateStore.ts-154-  const snapshot = activeTabId ? (sessions[activeTabId] ?? nextSnapshot) : nextSnapshot;
apps/web/src/previewStateStore.ts-155-  return {
apps/web/src/previewStateStore.ts-156-    ...current,
apps/web/src/previewStateStore.ts-157-    sessions,
apps/web/src/previewStateStore.ts-158-    desktopByTabId,
apps/web/src/previewStateStore.ts-159-    activeTabId: snapshot?.tabId ?? null,
apps/web/src/previewStateStore.ts-160-    snapshot,
apps/web/src/previewStateStore.ts-161-    desktopOverlay: snapshot ? (desktopByTabId[snapshot.tabId] ?? null) : null,
apps/web/src/previewStateStore.ts-162-  };

```

## Turn 23

Thinking:

```
The removed webview could be the cause here: the desktop's own optimistic close fires a "detached" stream event, which drops the tab from `tabs`. The hook's lookup for that tab might then miss, or its unload could be running against a page that's already gone. If the detach lands mid-unload, the page is closed, the exposed function rejects, and the hook just resolves, so that path is fine.

I also need to account for the hook's 5-second wait, which adds to RPC latency.

I'm checking whether the desktop's own detach event, which drops the tab, causes the hook's lookup to miss. The web close also waits on the RPC first, which seems harmless. Next I want to look at whether releasing the desktop endpoint during unload changes what the desktop does with the still-open session.

Next I'm working through the success path: once the hook's unload completes, the page close drops the tab with the session marked open, and the later manager close and the original close both turn out to be no-ops. I'm also checking the timeout case, where the hook resolves after 5 seconds and the mirror drops the tab while the stuck page is removed with the webview. The dialog-tab and human-controller cases are next.

Next I'm checking the remaining edge cases: whether the headless idle-slot path now closing through `dropTab(false)` is equivalent to the old behavior, and whether `Promise.all([])` handles an empty close list. I also want to confirm the "all" test still routes a reopened tab to a headless context, and whether the timeout test's fake timers could interfere with Effect's scheduler.

I'm checking whether the open operation's deadline could be exceeded, since freeIdleAgentSlot can wait up to 5 seconds for unload inside the broker call.

I'm settling on the desktop UI close as the main candidate: the optimistic removal unmounts the webview before the RPC goes out, so the server-side hook can't help there. I'm also weighing whether thread archive or delete cleanup could block the effect worker for up to 5 seconds per page.

Next I'm looking at whether unloading stalled desktop pages during close-all holds up removal of the other tabs for up to 5 seconds, which would also stall other clients' views. I'm also checking the initial navigation failure path, where the unload hook now runs inside the agent's control queue and could delay the error by that same window.

I'm checking the initial navigation failure path too: the unload hook now runs inside the agent's control queue, so the error could be held back by up to 5 seconds of unload for a page that already failed to load. That's a small, low-risk delay.


```

I went through all three changed files and the callers of `PreviewManager.close`. I found three gaps that are not on the list, plus one lower-confidence side effect.

1. **The fix doesn't cover the most common case: the user closes a tab in the desktop app.** Before the client sends the close request, `closePreviewSession` calls `beginPreviewSessionClose`, which runs `removeSession` and deletes the tab from `previewState.sessions` right away. `hostedBrowserSessions` in `apps/web/src/browser/ElectronBrowserHost.tsx` builds the list of hosted webviews from that same state. So the desktop removes the webview before the server receives the request, and the new server-side wait has no page left to unload. It only helps when the close comes from another client, an agent, or capacity eviction. The tests drive `manager.close` directly and never go through this client step.

2. **Thread archive and delete now wait on page unload inside the effect worker.** The `preview.cleanup` effect calls `previews.close({ threadId })`, which now runs the unload hook for every desktop tab in the thread. A page that never finishes unloading holds one of the worker's limited slots for the 5-second grace period.

3. **One slow page delays the whole close-all.** The `closed` events are published only after every page in the thread has unloaded. Meanwhile, the hook has already closed the controls of all the targeted tabs. Fast or headless tabs therefore stay listed for up to 5 seconds, and agent actions on them fail during that window.

4. **Lower confidence: a failed first navigation now waits for unload.** When an agent-opened desktop tab fails its initial navigation, the error path calls `manager.close` from inside the agent's control action. That path now runs a full unload, which can delay the error by up to the grace period. Before this change it removed the tab immediately.

```json
{"candidates": [{"file": "apps/web/src/components/preview/closePreviewSession.ts", "line": 25, "title": "Desktop-initiated client close still removes the webview before the server can request unload", "body": "Trigger: a user closes a natively rendered server preview tab in the desktop app (the primary client-close path the PR claims to fix). closePreviewSession calls beginPreviewSessionClose before sending previewClose; that calls removeSession, which deletes the tab from previewState.sessions synchronously. ElectronBrowserHost.hostedBrowserSessions builds the hosted webviews directly from previewState.sessions, so the desktop unmounts/destroys the webview before the server receives the RPC. The new registerBeforeClose hook in ServerBrowser then calls unloadDesktopPage on a page whose surface is already gone (or finds the tab already dropped by the detach stream), so beforeunload/pagehide never run in order. The server-side wait only helps closes from other clients, agents or eviction; the tests call manager.close directly and never exercise the client's optimistic removal.", "sure": 3}, {"file": "apps/server/src/preview/Manager.ts", "line": 418, "title": "Thread archive/delete cleanup now blocks an effect-worker slot on desktop page unloads", "body": "ResourceCleanupService.cleanupPreviews (preview.cleanup effect run by the orchestration EffectWorker) calls previews.close({ threadId }). With this change close first awaits every before-close handler, i.e. unloadDesktopPage for each desktop tab in the thread, up to PAGE_CLOSE_GRACE_MS (5s) when a page stalls or its pagehide is never delivered. The worker has limited concurrency, so archiving or deleting threads with desktop browser tabs now occupies worker slots for seconds and delays unrelated queued effects (turn starts, checkpoints, titles). Before, cleanup published the closed events immediately.", "sure": 2}, {"file": "apps/server/src/preview/Manager.ts", "line": 418, "title": "Close-all delays every tab's closed event until the slowest page finishes unloading", "body": "For close without tabId, all targets go to the handler together and ServerBrowser awaits Promise.all of every desktop unload before any closed event is published. Meanwhile the handler has already called tab.control.close() on every targeted tab, including headless ones. One stalled page therefore keeps every other tab in the thread listed for up to the 5s grace period. Their controls are already closed, so agent operations on them fail and clients still show them. Publishing per tab as each unload completes would avoid coupling them.", "sure": 2}, {"file": "apps/server/src/preview/ServerBrowser.ts", "line": 2233, "title": "Failed initial navigation now waits for a desktop unload inside the agent's control action", "body": "When an agent-opened desktop tab's initial navigation fails, the catch handler runs inside tab.control.agent(...) and calls manager.close. That close now runs the before-close hook, which closes the control and runs unloadDesktopPage (beforeunload plus a wait for pagehide, up to 5s) before the session is removed. Before this change the error path removed the tab immediately. Now the agent's failed open can be delayed by up to the grace period, and a beforeunload is run on a page that failed to load.", "sure": 1}]}
```
