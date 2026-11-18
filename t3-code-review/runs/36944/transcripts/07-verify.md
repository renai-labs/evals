# Session 7: verify

Model: anthropic/claude-opus-5-5 (high). Time: 1.6 min. Tokens: 24 input, 375724 cached, 6332 output.

## Prompt

````markdown
You verify candidate bugs that other reviewers found in pull request #36944 in pingdotgg/t3code ("fix(desktop): agent snapshots keep full detail in narrow and mini previews"). You get a few candidates, so check each one properly in the code before you decide.

# Repository

The working directory is pingdotgg/t3code at commit 92d9624b930ea24282ba898f0408e99865bdc4ad, the head of this pull request. The branch `main` is at b68aedfdb71534bfdfbe55771ef2e686742faa8e. The changes under review are `git diff main...HEAD`, shown under "Diff" below. You can read any file and run read-only commands such as `rg`, `git` and `sed`. Do not write files and do not run tests: decide each candidate from the code. Other verifiers work in the same checkout at the same time.

# Diff

```diff
diff --git a/apps/desktop/src/ipc/channels.ts b/apps/desktop/src/ipc/channels.ts
index 80053c78c..1e4398e32 100644
--- a/apps/desktop/src/ipc/channels.ts
+++ b/apps/desktop/src/ipc/channels.ts
@@ -99,6 +99,7 @@ export const PREVIEW_SET_AUDIO_MUTED_CHANNEL = "desktop:preview-set-audio-muted"
 export const PREVIEW_FIND_IN_PAGE_CHANNEL = "desktop:preview-find-in-page";
 export const PREVIEW_STOP_FIND_IN_PAGE_CHANNEL = "desktop:preview-stop-find-in-page";
 export const PREVIEW_SET_SHOWN_CHANNEL = "desktop:preview-set-shown";
+export const PREVIEW_SET_CAPTURE_DRAWN_CHANNEL = "desktop:preview-set-capture-drawn";
 export const PREVIEW_OPEN_DEVTOOLS_CHANNEL = "desktop:preview-open-devtools";
 export const PREVIEW_CLEAR_COOKIES_CHANNEL = "desktop:preview-clear-cookies";
 export const PREVIEW_CLEAR_CACHE_CHANNEL = "desktop:preview-clear-cache";
diff --git a/apps/desktop/src/ipc/methods/preview.ts b/apps/desktop/src/ipc/methods/preview.ts
index ea291b66b..6c80f29a4 100644
--- a/apps/desktop/src/ipc/methods/preview.ts
+++ b/apps/desktop/src/ipc/methods/preview.ts
@@ -13,6 +13,7 @@ import {
   DesktopPreviewScreenshotArtifactSchema,
   DesktopPreviewSetAudioMutedInputSchema,
   DesktopPreviewSetShownInputSchema,
+  DesktopPreviewSetCaptureDrawnInputSchema,
   DesktopPreviewSetColorSchemeInputSchema,
   DesktopPreviewSetZoomFactorInputSchema,
   BrowserImportResult,
@@ -229,6 +230,15 @@ const setShown = DesktopIpc.makeIpcMethod({
     yield* manager.setShown(tabId, shown);
   }),
 });
+const setCaptureDrawn = DesktopIpc.makeIpcMethod({
+  channel: IpcChannels.PREVIEW_SET_CAPTURE_DRAWN_CHANNEL,
+  payload: DesktopPreviewSetCaptureDrawnInputSchema,
+  result: Schema.Void,
+  handler: Effect.fn("desktop.ipc.preview.setCaptureDrawn")(function* ({ tabId, drawn }) {
+    const manager = yield* PreviewManager.PreviewManager;
+    yield* manager.setCaptureDrawn(tabId, drawn);
+  }),
+});
 const openDevTools = tabMethod(
   IpcChannels.PREVIEW_OPEN_DEVTOOLS_CHANNEL,
   "desktop.ipc.preview.openDevTools",
@@ -482,6 +492,7 @@ export const methods = [
   setZoomFactor,
   setAudioMuted,
   setShown,
+  setCaptureDrawn,
   openDevTools,
   clearCookies,
   clearCache,
diff --git a/apps/desktop/src/preload.ts b/apps/desktop/src/preload.ts
index a538b821f..6ac78145b 100644
--- a/apps/desktop/src/preload.ts
+++ b/apps/desktop/src/preload.ts
@@ -410,6 +410,8 @@ contextBridge.exposeInMainWorld("desktopBridge", {
       ipcRenderer.invoke(IpcChannels.PREVIEW_STOP_FIND_IN_PAGE_CHANNEL, { tabId }),
     setShown: (tabId, shown) =>
       ipcRenderer.invoke(IpcChannels.PREVIEW_SET_SHOWN_CHANNEL, { tabId, shown }),
+    setCaptureDrawn: (tabId, drawn) =>
+      ipcRenderer.invoke(IpcChannels.PREVIEW_SET_CAPTURE_DRAWN_CHANNEL, { tabId, drawn }),
     openDevTools: (tabId) =>
       ipcRenderer.invoke(IpcChannels.PREVIEW_OPEN_DEVTOOLS_CHANNEL, { tabId }),
     listBrowserImportSources: () => ipcRenderer.invoke(IpcChannels.PREVIEW_IMPORT_SOURCES_CHANNEL),
diff --git a/apps/desktop/src/preview/DesktopBrowserHost.test.ts b/apps/desktop/src/preview/DesktopBrowserHost.test.ts
index 94809f0d1..dae1f0bce 100644
--- a/apps/desktop/src/preview/DesktopBrowserHost.test.ts
+++ b/apps/desktop/src/preview/DesktopBrowserHost.test.ts
@@ -17,6 +17,11 @@ const decodeCdpReply = Schema.decodeUnknownSync(
   Schema.fromJsonString(Schema.Struct({ id: Schema.Number })),
 );
 const key = { threadId: "thread-1", tabId: "tab-1" };
+
+/** A host whose client already draws `key` at full detail, so its screenshots go out at once. */
+const makeDrawnHost = Effect.tap(DesktopBrowserHost.make, (host) =>
+  Effect.sync(() => host.setCaptureDrawn(key, true)),
+);
 /** Sends a page command whose id the fake debugger records as it receives it. */
 const command = (
   host: DesktopBrowserHost.DesktopBrowserHost["Service"],
@@ -147,7 +152,7 @@ const watchPainting = (host: DesktopBrowserHost.DesktopBrowserHost["Service"]) =
 describe("DesktopBrowserHost", () => {
   it.effect("announces tabs already attached to a backend that starts later", () =>
     Effect.gen(function* () {
-      const host = yield* DesktopBrowserHost.make;
+      const host = yield* makeDrawnHost;
       host.attach(key, makeDebuggee().tab);
 
       expect(yield* takeEvents(host, 1)).toEqual([{ type: "attached", ...key }]);
@@ -157,7 +162,7 @@ describe("DesktopBrowserHost", () => {
 
   it.effect("announces a guest still loading its first page only once that page is up", () =>
     Effect.gen(function* () {
-      const host = yield* DesktopBrowserHost.make;
+      const host = yield* makeDrawnHost;
       const loading = makeDebuggee({ loading: true });
       const other = { ...key, tabId: "tab-2" };
       const reader = yield* takeEvents(host, 3).pipe(Effect.forkScoped);
@@ -180,7 +185,7 @@ describe("DesktopBrowserHost", () => {
     "keeps a loading guest unannounced across a replaced navigation and a new backend",
     () =>
       Effect.gen(function* () {
-        const host = yield* DesktopBrowserHost.make;
+        const host = yield* makeDrawnHost;
         const loading = makeDebuggee({ loading: true });
         const other = { ...key, tabId: "tab-2" };
         host.attach(key, loading.tab);
@@ -202,7 +207,7 @@ describe("DesktopBrowserHost", () => {
     "announces a first page that never comes up, but never a tab closed or destroyed first",
     () =>
       Effect.gen(function* () {
-        const host = yield* DesktopBrowserHost.make;
+        const host = yield* makeDrawnHost;
         const closed = { ...key, tabId: "tab-2" };
         const destroyed = { ...key, tabId: "tab-3" };
         const destroyedGuest = makeDebuggee({ loading: true });
@@ -222,7 +227,7 @@ describe("DesktopBrowserHost", () => {
 
   it.effect("re-sends shown to a backend that starts later and when a tab attaches again", () =>
     Effect.gen(function* () {
-      const host = yield* DesktopBrowserHost.make;
+      const host = yield* makeDrawnHost;
       host.attach(key, makeDebuggee().tab);
       host.setShown(key, true);
       const reader = yield* takeEvents(host, 5).pipe(Effect.forkScoped);
@@ -243,7 +248,7 @@ describe("DesktopBrowserHost", () => {
 
   it.effect("replays an explicit hidden report before announcing another tab", () =>
     Effect.gen(function* () {
-      const host = yield* DesktopBrowserHost.make;
+      const host = yield* makeDrawnHost;
       const other = { ...key, tabId: "tab-2" };
       host.setShown(key, false);
       host.attach(key, makeDebuggee().tab);
@@ -260,7 +265,7 @@ describe("DesktopBrowserHost", () => {
 
   it.effect("drops replies from a relay the server released", () =>
     Effect.gen(function* () {
-      const host = yield* DesktopBrowserHost.make;
+      const host = yield* makeDrawnHost;
       const debuggee = makeDebuggee();
       host.attach(key, debuggee.tab);
       const reader = yield* takeEvents(host, 2).pipe(Effect.forkScoped);
@@ -288,7 +293,7 @@ describe("DesktopBrowserHost", () => {
 
   it.effect("sends a page one screenshot at a time", () =>
     Effect.gen(function* () {
-      const host = yield* DesktopBrowserHost.make;
+      const host = yield* makeDrawnHost;
       const debuggee = makeDebuggee();
       host.attach(key, debuggee.tab);
       const replies = yield* watchReplies(host);
@@ -305,9 +310,38 @@ describe("DesktopBrowserHost", () => {
     }).pipe(Effect.scoped),
   );
 
+  it.effect(
+    "sends a screenshot once the client draws the guest at full detail, or soon after",
+    () =>
+      Effect.gen(function* () {
+        const host = yield* DesktopBrowserHost.make;
+        const debuggee = makeDebuggee();
+        host.attach(key, debuggee.tab);
+        const replies = yield* watchReplies(host);
+
+        yield* command(host, 1, "Page.captureScreenshot");
+        yield* settle;
+        expect(debuggee.sent).toEqual([]);
+        host.setCaptureDrawn(key, true);
+        yield* settle;
+        expect(debuggee.sent).toEqual([1]);
+        debuggee.releaseFirst();
+        expect(yield* Queue.take(replies)).toBe(1);
+
+        // A client that never draws, such as a hidden window, only delays the capture.
+        host.setCaptureDrawn(key, false);
+        yield* command(host, 2, "Page.captureScreenshot");
+        yield* settle;
+        expect(debuggee.sent).toEqual([1]);
+        yield* TestClock.adjust("1 second");
+        yield* settle;
+        expect(debuggee.sent).toEqual([1, 2]);
+      }).pipe(Effect.scoped),
+  );
+
   it.effect("stops waiting on a screenshot the page navigated away from", () =>
     Effect.gen(function* () {
-      const host = yield* DesktopBrowserHost.make;
+      const host = yield* makeDrawnHost;
       const debuggee = makeDebuggee();
       host.attach(key, debuggee.tab);
       const replies = yield* watchReplies(host);
@@ -332,7 +366,7 @@ describe("DesktopBrowserHost", () => {
 
   it.effect("drops screenshots a released relay left waiting", () =>
     Effect.gen(function* () {
-      const host = yield* DesktopBrowserHost.make;
+      const host = yield* makeDrawnHost;
       const debuggee = makeDebuggee();
       host.attach(key, debuggee.tab);
 
@@ -352,7 +386,7 @@ describe("DesktopBrowserHost", () => {
 
   it.effect("emulates focus while the server drives a guest, then lets a hidden one throttle", () =>
     Effect.gen(function* () {
-      const host = yield* DesktopBrowserHost.make;
+      const host = yield* makeDrawnHost;
       const debuggee = makeDebuggee();
       host.attach(key, debuggee.tab);
 
@@ -383,7 +417,7 @@ describe("DesktopBrowserHost", () => {
 
   it.effect("keeps a guest focused while a command it is running is still pending", () =>
     Effect.gen(function* () {
-      const host = yield* DesktopBrowserHost.make;
+      const host = yield* makeDrawnHost;
       const debuggee = makeDebuggee();
       host.attach(key, debuggee.tab);
       const replies = yield* watchReplies(host);
@@ -404,7 +438,7 @@ describe("DesktopBrowserHost", () => {
 
   it.effect("lets a guest throttle once Chromium can no longer answer its pending command", () =>
     Effect.gen(function* () {
-      const host = yield* DesktopBrowserHost.make;
+      const host = yield* makeDrawnHost;
       const debuggee = makeDebuggee();
       host.attach(key, debuggee.tab);
 
@@ -426,7 +460,7 @@ describe("DesktopBrowserHost", () => {
 
   it.effect("keeps a guest focused for the screenshot a navigation lets start", () =>
     Effect.gen(function* () {
-      const host = yield* DesktopBrowserHost.make;
+      const host = yield* makeDrawnHost;
       const debuggee = makeDebuggee();
       host.attach(key, debuggee.tab);
 
@@ -442,7 +476,7 @@ describe("DesktopBrowserHost", () => {
 
   it.effect("never sends a screenshot a navigation superseded while focus was changing", () =>
     Effect.gen(function* () {
-      const host = yield* DesktopBrowserHost.make;
+      const host = yield* makeDrawnHost;
       const debuggee = makeDebuggee({ deferFocus: true });
       host.attach(key, debuggee.tab);
 
@@ -459,7 +493,7 @@ describe("DesktopBrowserHost", () => {
 
   it.effect("keeps a guest focused when its turn starts after the agent's first command", () =>
     Effect.gen(function* () {
-      const host = yield* DesktopBrowserHost.make;
+      const host = yield* makeDrawnHost;
       const debuggee = makeDebuggee();
       host.attach(key, debuggee.tab);
       const turn = (active: boolean) =>
@@ -481,7 +515,7 @@ describe("DesktopBrowserHost", () => {
 
   it.effect("lets a guest throttle through a turn that only sent it housekeeping", () =>
     Effect.gen(function* () {
-      const host = yield* DesktopBrowserHost.make;
+      const host = yield* makeDrawnHost;
       const debuggee = makeDebuggee();
       host.attach(key, debuggee.tab);
       yield* host.handleCommandLine(
@@ -510,7 +544,7 @@ describe("DesktopBrowserHost", () => {
 
   it.effect("keeps a guest the agent used focused through its turn's pauses", () =>
     Effect.gen(function* () {
-      const host = yield* DesktopBrowserHost.make;
+      const host = yield* makeDrawnHost;
       const debuggee = makeDebuggee();
       host.attach(key, debuggee.tab);
       const turn = (active: boolean) =>
@@ -538,7 +572,7 @@ describe("DesktopBrowserHost", () => {
     "ends a command's hold with the turn that sent it, even if Chromium never answers",
     () =>
       Effect.gen(function* () {
-        const host = yield* DesktopBrowserHost.make;
+        const host = yield* makeDrawnHost;
         const debuggee = makeDebuggee();
         host.attach(key, debuggee.tab);
         yield* host.handleCommandLine(
@@ -559,7 +593,7 @@ describe("DesktopBrowserHost", () => {
 
   it.effect("ends the agent's own session's holds with its turn, but not a viewer's stream", () =>
     Effect.gen(function* () {
-      const host = yield* DesktopBrowserHost.make;
+      const host = yield* makeDrawnHost;
       const debuggee = makeDebuggee();
       host.attach(key, debuggee.tab);
       const replies = yield* watchReplies(host);
@@ -592,7 +626,7 @@ describe("DesktopBrowserHost", () => {
 
   it.effect("paints for a screenshot queued behind one its viewer abandoned mid-capture", () =>
     Effect.gen(function* () {
-      const host = yield* DesktopBrowserHost.make;
+      const host = yield* makeDrawnHost;
       const debuggee = makeDebuggee();
       host.attach(key, debuggee.tab);
       const replies = yield* watchReplies(host);
@@ -630,7 +664,7 @@ describe("DesktopBrowserHost", () => {
 
   it.effect("stops painting for a queued screenshot once its session detaches", () =>
     Effect.gen(function* () {
-      const host = yield* DesktopBrowserHost.make;
+      const host = yield* makeDrawnHost;
       const debuggee = makeDebuggee();
       host.attach(key, debuggee.tab);
       const replies = yield* watchReplies(host);
@@ -669,7 +703,7 @@ describe("DesktopBrowserHost", () => {
 
   it.effect("never sends a screenshot whose session detached while focus was changing", () =>
     Effect.gen(function* () {
-      const host = yield* DesktopBrowserHost.make;
+      const host = yield* makeDrawnHost;
       const debuggee = makeDebuggee({ deferFocus: true });
       host.attach(key, debuggee.tab);
       const replies = yield* watchReplies(host);
@@ -693,7 +727,7 @@ describe("DesktopBrowserHost", () => {
 
   it.effect("holds no focus for a screenshot still queued when the agent's turn ends", () =>
     Effect.gen(function* () {
-      const host = yield* DesktopBrowserHost.make;
+      const host = yield* makeDrawnHost;
       const debuggee = makeDebuggee();
       host.attach(key, debuggee.tab);
       const painting = yield* watchPainting(host);
@@ -723,7 +757,7 @@ describe("DesktopBrowserHost", () => {
 
   it.effect("lets a guest throttle when Chromium refuses a viewer's screencast", () =>
     Effect.gen(function* () {
-      const host = yield* DesktopBrowserHost.make;
+      const host = yield* makeDrawnHost;
       const debuggee = makeDebuggee({ refuse: (method) => method === "Page.startScreencast" });
       host.attach(key, debuggee.tab);
       const replies = yield* watchReplies(host);
@@ -744,7 +778,7 @@ describe("DesktopBrowserHost", () => {
 
   it.effect("lets a guest throttle after a person's input through a viewer that then closed", () =>
     Effect.gen(function* () {
-      const host = yield* DesktopBrowserHost.make;
+      const host = yield* makeDrawnHost;
       const debuggee = makeDebuggee();
       host.attach(key, debuggee.tab);
       const replies = yield* watchReplies(host);
@@ -773,7 +807,7 @@ describe("DesktopBrowserHost", () => {
 
   it.effect("keeps a page's screencast when a child session's screencast is refused", () =>
     Effect.gen(function* () {
-      const host = yield* DesktopBrowserHost.make;
+      const host = yield* makeDrawnHost;
       const debuggee = makeDebuggee({
         refuse: (method, sessionId) => method === "Page.startScreencast" && sessionId !== undefined,
       });
@@ -795,7 +829,7 @@ describe("DesktopBrowserHost", () => {
 
   it.effect("ignores a screencast that arrives on a session after it detached", () =>
     Effect.gen(function* () {
-      const host = yield* DesktopBrowserHost.make;
+      const host = yield* makeDrawnHost;
       const debuggee = makeDebuggee();
       host.attach(key, debuggee.tab);
       const replies = yield* watchReplies(host);
@@ -821,7 +855,7 @@ describe("DesktopBrowserHost", () => {
 
   it.effect("lets a guest throttle once the session waiting on its command detaches", () =>
     Effect.gen(function* () {
-      const host = yield* DesktopBrowserHost.make;
+      const host = yield* makeDrawnHost;
       const debuggee = makeDebuggee();
       host.attach(key, debuggee.tab);
       const replies = yield* watchReplies(host);
@@ -848,7 +882,7 @@ describe("DesktopBrowserHost", () => {
 
   it.effect("never sends a screenshot queued by a session that has since detached", () =>
     Effect.gen(function* () {
-      const host = yield* DesktopBrowserHost.make;
+      const host = yield* makeDrawnHost;
       const debuggee = makeDebuggee();
       host.attach(key, debuggee.tab);
       const replies = yield* watchReplies(host);
@@ -879,7 +913,7 @@ describe("DesktopBrowserHost", () => {
 
   it.effect("keeps a streamed guest focused until its screencast ends", () =>
     Effect.gen(function* () {
-      const host = yield* DesktopBrowserHost.make;
+      const host = yield* makeDrawnHost;
       const debuggee = makeDebuggee();
       host.attach(key, debuggee.tab);
 
@@ -908,7 +942,7 @@ describe("DesktopBrowserHost", () => {
 
   it.effect("keeps a guest focused while any of its screencasts runs", () =>
     Effect.gen(function* () {
-      const host = yield* DesktopBrowserHost.make;
+      const host = yield* makeDrawnHost;
       const debuggee = makeDebuggee();
       host.attach(key, debuggee.tab);
       const replies = yield* watchReplies(host);
@@ -940,7 +974,7 @@ describe("DesktopBrowserHost", () => {
 
   it.effect("paints a hidden guest only while the screenshot it is taking is pending", () =>
     Effect.gen(function* () {
-      const host = yield* DesktopBrowserHost.make;
+      const host = yield* makeDrawnHost;
       const debuggee = makeDebuggee();
       host.attach(key, debuggee.tab);
       const painting = yield* watchPainting(host);
@@ -966,7 +1000,7 @@ describe("DesktopBrowserHost", () => {
 
   it.effect("stops painting for a screenshot Chromium never answers once its document goes", () =>
     Effect.gen(function* () {
-      const host = yield* DesktopBrowserHost.make;
+      const host = yield* makeDrawnHost;
       const debuggee = makeDebuggee();
       host.attach(key, debuggee.tab);
       const painting = yield* watchPainting(host);
@@ -1011,7 +1045,7 @@ describe("DesktopBrowserHost", () => {
 
   it.effect("paints a streamed guest until its last screencast ends", () =>
     Effect.gen(function* () {
-      const host = yield* DesktopBrowserHost.make;
+      const host = yield* makeDrawnHost;
       const debuggee = makeDebuggee();
       host.attach(key, debuggee.tab);
       const replies = yield* watchReplies(host);
@@ -1042,7 +1076,7 @@ describe("DesktopBrowserHost", () => {
 
   it.effect("saves a server tab's download under its CDP guid where the server asked", () =>
     Effect.gen(function* () {
-      const host = yield* DesktopBrowserHost.make;
+      const host = yield* makeDrawnHost;
       const debuggee = makeDebuggee();
       host.attach(key, debuggee.tab);
       const replies = yield* watchReplies(host);
@@ -1077,7 +1111,7 @@ describe("DesktopBrowserHost", () => {
 
   it.effect("tells a download the person clicked from one the agent's input started", () =>
     Effect.gen(function* () {
-      const host = yield* DesktopBrowserHost.make;
+      const host = yield* makeDrawnHost;
       const debuggee = makeDebuggee();
       host.attach(key, debuggee.tab);
 
@@ -1106,7 +1140,7 @@ describe("DesktopBrowserHost", () => {
 
   it.effect("detaches only the tab whose CDP event is too large to relay", () =>
     Effect.gen(function* () {
-      const host = yield* DesktopBrowserHost.make;
+      const host = yield* makeDrawnHost;
       const tabs = [makeDebuggee({ deferFocus: true }), makeDebuggee()];
       const send = vi.spyOn(tabs[0]!.tab.debugger, "sendCommand");
       const keys = [key, { threadId: "thread-2", tabId: "tab-2" }];
diff --git a/apps/desktop/src/preview/DesktopBrowserHost.ts b/apps/desktop/src/preview/DesktopBrowserHost.ts
index 2cda717a8..eee3dc85b 100644
--- a/apps/desktop/src/preview/DesktopBrowserHost.ts
+++ b/apps/desktop/src/preview/DesktopBrowserHost.ts
@@ -28,6 +28,8 @@ const AGENT_INPUT_COMMAND =
 const AGENT_INPUT_METHOD = /^(?:Input\.|Page\.navigate$|Runtime\.(?:evaluate|callFunctionOn)$)/;
 const AGENT_DOWNLOAD_WINDOW_MS = 5_000;
 const FOCUS_IDLE = "5 seconds";
+/** How long a screenshot waits for the client to draw its guest at full detail. */
+const CAPTURE_DRAW_WAIT = "1 second";
 /** Well inside the server's 10 s DESKTOP_ATTACH_TIMEOUT, for a first page that never reports it is up. */
 const FIRST_PAGE_TIMEOUT = "5 seconds";
 const ERR_ABORTED = -3;
@@ -95,6 +97,8 @@ export class DesktopBrowserHost extends Context.Service<
     readonly detach: (key: DesktopBrowserTabKey) => void;
     readonly loadFailed: (key: DesktopBrowserTabKey, failure: PreviewAutomationLoadError) => void;
     readonly setShown: (key: DesktopBrowserTabKey, shown: boolean | undefined) => void;
+    /** Whether the client draws the guest at full detail while it is captured. */
+    readonly setCaptureDrawn: (key: DesktopBrowserTabKey, drawn: boolean | undefined) => void;
     readonly humanStartedDownload: (source: Electron.WebContents) => boolean;
     readonly placeDownload: (source: Electron.WebContents, item: Electron.DownloadItem) => boolean;
     readonly pointers: Stream.Stream<{
@@ -130,6 +134,8 @@ export const make = Effect.gen(function* () {
   // Kept apart from attachment: the renderer can show a webview before its debugger attaches,
   // and the server forgets `shown` on detach, for example while DevTools holds the debugger.
   const shownTabs = new Map<string, boolean>();
+  const drawnTabs = new Set<string>();
+  const drawWaiters = new Map<string, Set<() => void>>();
   const emit = (event: DesktopBrowserEventType) => runFork(PubSub.publish(outbox, event));
 
   const nextScreenshot = (tab: AttachedTab) => {
@@ -258,12 +264,32 @@ export const make = Effect.gen(function* () {
     });
   };
 
+  /**
+   * A scaled guest rasters at its on-screen size until the client draws it at full detail,
+   * and a screenshot taken before that copies the blurred frame. A client that cannot draw
+   * (a hidden window, say) only delays the capture.
+   */
+  const whenDrawn = (tab: AttachedTab) =>
+    new Promise<void>((resolve) => {
+      const id = keyOf(tab.key);
+      const waiters = drawWaiters.get(id) ?? new Set();
+      drawWaiters.set(id, waiters);
+      const done = () => {
+        waiters.delete(done);
+        if (waiters.size === 0 && drawWaiters.get(id) === waiters) drawWaiters.delete(id);
+        resolve();
+      };
+      waiters.add(done);
+      runFork(Effect.sleep(CAPTURE_DRAW_WAIT).pipe(Effect.andThen(Effect.sync(done))));
+    });
+
   /** Chromium answers a capture, and frees its wake lock, only once the guest paints a frame. */
   const paintUntilAnswered = <A>(tab: AttachedTab, send: () => Promise<A>) => {
     const sent = {};
     tab.capturing.add(sent);
     syncPainting(tab);
-    return send().finally(() => {
+    // Sent at once when already drawn, so it keeps its place among the commands after it.
+    return (drawnTabs.has(keyOf(tab.key)) ? send() : whenDrawn(tab).then(send)).finally(() => {
       tab.capturing.delete(sent);
       syncPainting(tab);
     });
@@ -343,12 +369,15 @@ export const make = Effect.gen(function* () {
           // Waits for focus emulation; insertText and other non-CDP input would not queue behind it.
           const forward = (current?: () => boolean) => {
             const change = tab.focusChange;
-            const run = () =>
-              tab.relay !== relay || (current !== undefined && !current())
+            const stale = () => tab.relay !== relay || (current !== undefined && !current());
+            const sendUnlessStale = () =>
+              stale()
                 ? Promise.reject(new Error("The page this screenshot was for has moved on."))
-                : current === undefined
-                  ? send(method, params, sessionId)
-                  : paintUntilAnswered(tab, () => send(method, params, sessionId));
+                : send(method, params, sessionId);
+            const run = () =>
+              current === undefined || stale()
+                ? sendUnlessStale()
+                : paintUntilAnswered(tab, sendUnlessStale);
             return change === null ? run() : change.then(run);
           };
           return method === "Page.captureScreenshot"
@@ -534,6 +563,17 @@ export const make = Effect.gen(function* () {
     if (tabs.get(id)?.stopWaiting === null) emit({ type: "shown", ...key, shown });
   };
 
+  const setCaptureDrawn = (key: DesktopBrowserTabKey, drawn: boolean | undefined) => {
+    const id = keyOf(key);
+    if (!drawn) {
+      drawnTabs.delete(id);
+      return;
+    }
+    drawnTabs.add(id);
+    for (const done of drawWaiters.get(id) ?? []) done();
+    drawWaiters.delete(id);
+  };
+
   const loadFailed: DesktopBrowserHost["Service"]["loadFailed"] = (key, failure) => {
     if (tabs.has(keyOf(key))) emit({ type: "loadFailed", ...key, ...failure });
   };
@@ -605,6 +645,7 @@ export const make = Effect.gen(function* () {
     detach,
     loadFailed,
     setShown,
+    setCaptureDrawn,
     placeDownload,
     humanStartedDownload,
   });
diff --git a/apps/desktop/src/preview/Manager.test.ts b/apps/desktop/src/preview/Manager.test.ts
index a178edeb9..9cb2651e1 100644
--- a/apps/desktop/src/preview/Manager.test.ts
+++ b/apps/desktop/src/preview/Manager.test.ts
@@ -616,6 +616,7 @@ describe("PreviewManager", () => {
                 attach: () => {},
                 detach: () => {},
                 setShown: () => {},
+                setCaptureDrawn: () => {},
                 loadFailed: () => {},
                 humanStartedDownload: () => true,
                 placeDownload: () => true,
@@ -2112,6 +2113,7 @@ describe("PreviewManager", () => {
           }),
         );
         expect(yield* Queue.take(capturing)).toBe(true);
+        yield* manager.setCaptureDrawn("tab_1", true);
         screenshot.resolve({ data: "" });
         expect(yield* Queue.take(capturing)).toBe(false);
       }).pipe(Effect.provide(managerLayer()), Effect.scoped),
diff --git a/apps/desktop/src/preview/Manager.ts b/apps/desktop/src/preview/Manager.ts
index 7f39a92bd..618db04db 100644
--- a/apps/desktop/src/preview/Manager.ts
+++ b/apps/desktop/src/preview/Manager.ts
@@ -1777,7 +1777,10 @@ const makeNativeOperations = Effect.fn("PreviewManager.makeOperations")(function
     });
     if (Option.isNone(tab)) return;
     const closedTab = tab.value;
-    if (closedTab.serverTab) browserHost.setShown(closedTab.serverTab, undefined);
+    if (closedTab.serverTab) {
+      browserHost.setShown(closedTab.serverTab, undefined);
+      browserHost.setCaptureDrawn(closedTab.serverTab, undefined);
+    }
     if (closedTab.webContentsId != null) {
       yield* Effect.all(
         [
@@ -2547,12 +2550,21 @@ const makeNativeOperations = Effect.fn("PreviewManager.makeOperations")(function
     if (serverTab) browserHost.setShown(serverTab, shown);
   });
 
+  const setCaptureDrawn = Effect.fn("PreviewManager.setCaptureDrawn")(function* (
+    tabId: string,
+    drawn: boolean,
+  ) {
+    const serverTab = (yield* SynchronizedRef.get(tabsRef)).get(tabId)?.serverTab;
+    if (serverTab) browserHost.setCaptureDrawn(serverTab, drawn);
+  });
+
   // A window reload or guest crash destroys the guest without the renderer reporting it hidden.
   // The renderer reports again once a new guest registers.
   const hideDestroyedGuest = Effect.fnUntraced(function* (webContentsId: number) {
     for (const tab of (yield* SynchronizedRef.get(tabsRef)).values()) {
       if (tab.webContentsId === webContentsId && tab.serverTab) {
         browserHost.setShown(tab.serverTab, false);
+        browserHost.setCaptureDrawn(tab.serverTab, false);
       }
     }
   });
@@ -3532,6 +3544,7 @@ const makeNativeOperations = Effect.fn("PreviewManager.makeOperations")(function
     setAnnotationSendEnabled,
     setAudioMuted,
     setShown,
+    setCaptureDrawn,
     setColorScheme,
     setMainWindow,
     setForwardedShortcuts: (shortcuts: ReadonlyArray<PreviewForwardedShortcut>) =>
@@ -3747,6 +3760,7 @@ export class PreviewManager extends Context.Service<
       audioMuted: boolean,
     ) => Effect.Effect<void, PreviewManagerError>;
     readonly setShown: (tabId: string, shown: boolean) => Effect.Effect<void>;
+    readonly setCaptureDrawn: (tabId: string, drawn: boolean) => Effect.Effect<void>;
     readonly openDevTools: (tabId: string) => Effect.Effect<void, PreviewManagerError>;
     readonly clearCookies: (
       partitions?: ReadonlyArray<string>,
@@ -3908,6 +3922,7 @@ export const make = Effect.gen(function* PreviewManagerMake() {
     setZoomFactor: operations.setZoomFactor,
     setAudioMuted: operations.setAudioMuted,
     setShown: operations.setShown,
+    setCaptureDrawn: operations.setCaptureDrawn,
     openDevTools: operations.openDevTools,
     clearCookies: Effect.fn("PreviewManager.clearCookies")(function* (partitions) {
       yield* browserSession
diff --git a/apps/web/src/browser/HostedBrowserWebview.tsx b/apps/web/src/browser/HostedBrowserWebview.tsx
index 44de1196b..cd1d1ae03 100644
--- a/apps/web/src/browser/HostedBrowserWebview.tsx
+++ b/apps/web/src/browser/HostedBrowserWebview.tsx
@@ -20,6 +20,7 @@ import { useActiveBrowserRecordingTabIds } from "./browserRecording";
 import {
   browserViewportSettingKey,
   resolveBrowserViewportLayout,
+  resolveBrowserViewportTransform,
   resolveFittedBrowserViewport,
 } from "./browserViewportLayout";
 import { BrowserDeviceToolbar } from "./BrowserDeviceToolbar";
@@ -304,6 +305,23 @@ export function HostedBrowserWebview(props: {
     return () => withDesktopTab(runtimeTabId, () => bridge.setShown(runtimeTabId, false));
   }, [clientSettingsHydrated, runtimeTabId, serverDriven, shown]);
 
+  // Captures copy the guest's raster, which a scaled guest only keeps at full detail on request.
+  const fullDetail = backgroundActivity || pictureInPicture || recordingActive;
+  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- tells the desktop host once the guest is drawn at full detail, so its screenshot waits for that frame
+  useEffect(() => {
+    const bridge = window.desktopBridge?.preview;
+    if (!clientSettingsHydrated || !bridge || !serverDriven || !fullDetail) return;
+    let frame = requestAnimationFrame(() => {
+      frame = requestAnimationFrame(() =>
+        withDesktopTab(runtimeTabId, () => bridge.setCaptureDrawn(runtimeTabId, true)),
+      );
+    });
+    return () => {
+      cancelAnimationFrame(frame);
+      withDesktopTab(runtimeTabId, () => bridge.setCaptureDrawn(runtimeTabId, false));
+    };
+  }, [clientSettingsHydrated, fullDetail, runtimeTabId, serverDriven]);
+
   if (!clientSettingsHydrated || !config) return null;
 
   // This fixed wrapper sits outside the right panel shell, so it takes thumb presses itself.
@@ -313,6 +331,7 @@ export function HostedBrowserWebview(props: {
   };
 
   const renderingActive = active || backgroundActivity || pictureInPicture || recordingActive;
+  const viewportTransform = resolveBrowserViewportTransform(layout.viewportScale, fullDetail);
   const wrapperStyle = resolveHostedBrowserWebviewWrapperStyle({
     active,
     renderingActive,
@@ -345,47 +364,56 @@ export function HostedBrowserWebview(props: {
             onChange={commitViewportChange}
           />
         ) : null}
-        <webview
-          key={webviewGeneration}
-          ref={setWebviewRef}
-          // Electron needs allowpopups at attachment. React drops boolean values for unknown attributes.
-          {...({ allowpopups: "true" } as unknown as { readonly allowpopups?: boolean })}
-          src={webviewGeneration === 0 ? initialSrc : recoverySrc}
-          partition={config.partition}
-          webpreferences={config.webPreferences}
-          {...(config.preloadUrl ? { preload: config.preloadUrl } : {})}
-          data-preview-tab={runtimeTabId}
-          data-preview-server-tab={tabId}
-          data-preview-viewport-mode={effectiveViewport._tag}
-          data-preview-viewport-key={browserViewportSettingKey(effectiveViewport)}
-          data-preview-css-width={
-            fittedSourceViewport
-              ? fittedSourceViewport.width
-              : effectiveViewport._tag === "fill"
-                ? Math.max(1, Math.round(layout.viewportWidth / layoutZoomFactor))
-                : effectiveViewport.width
-          }
-          data-preview-css-height={
-            fittedSourceViewport
-              ? fittedSourceViewport.height
-              : effectiveViewport._tag === "fill"
-                ? Math.max(1, Math.round(layout.viewportHeight / layoutZoomFactor))
-                : effectiveViewport.height
-          }
-          aria-hidden={active ? undefined : true}
-          className={cn(
-            "absolute flex overflow-hidden bg-white",
-            active && !layout.fillsPanel && "ring-1 ring-border/70 shadow-sm",
-          )}
+        <div
+          className="absolute"
           style={{
             left: layout.viewportX,
             top: layout.viewportY,
-            width: layout.viewportWidth / layout.viewportScale,
-            height: layout.viewportHeight / layout.viewportScale,
-            transform: layout.viewportScale < 1 ? `scale(${layout.viewportScale})` : undefined,
-            transformOrigin: "top left",
+            width: layout.viewportWidth,
+            height: layout.viewportHeight,
+            transformStyle: viewportTransform && fullDetail ? "preserve-3d" : undefined,
           }}
-        />
+        >
+          <webview
+            key={webviewGeneration}
+            ref={setWebviewRef}
+            // Electron needs allowpopups at attachment. React drops boolean values for unknown attributes.
+            {...({ allowpopups: "true" } as unknown as { readonly allowpopups?: boolean })}
+            src={webviewGeneration === 0 ? initialSrc : recoverySrc}
+            partition={config.partition}
+            webpreferences={config.webPreferences}
+            {...(config.preloadUrl ? { preload: config.preloadUrl } : {})}
+            data-preview-tab={runtimeTabId}
+            data-preview-server-tab={tabId}
+            data-preview-viewport-mode={effectiveViewport._tag}
+            data-preview-viewport-key={browserViewportSettingKey(effectiveViewport)}
+            data-preview-css-width={
+              fittedSourceViewport
+                ? fittedSourceViewport.width
+                : effectiveViewport._tag === "fill"
+                  ? Math.max(1, Math.round(layout.viewportWidth / layoutZoomFactor))
+                  : effectiveViewport.width
+            }
+            data-preview-css-height={
+              fittedSourceViewport
+                ? fittedSourceViewport.height
+                : effectiveViewport._tag === "fill"
+                  ? Math.max(1, Math.round(layout.viewportHeight / layoutZoomFactor))
+                  : effectiveViewport.height
+            }
+            aria-hidden={active ? undefined : true}
+            className={cn(
+              "absolute top-0 left-0 flex overflow-hidden bg-white",
+              active && !layout.fillsPanel && "ring-1 ring-border/70 shadow-sm",
+            )}
+            style={{
+              width: layout.viewportWidth / layout.viewportScale,
+              height: layout.viewportHeight / layout.viewportScale,
+              transform: viewportTransform,
+              transformOrigin: "top left",
+            }}
+          />
+        </div>
         {active && effectiveViewport._tag !== "fill" && !fittedSourceViewport ? (
           <>
             <BrowserViewportResizeHandles
diff --git a/apps/web/src/browser/browserViewportLayout.test.ts b/apps/web/src/browser/browserViewportLayout.test.ts
index 1932a634f..c72f68e1e 100644
--- a/apps/web/src/browser/browserViewportLayout.test.ts
+++ b/apps/web/src/browser/browserViewportLayout.test.ts
@@ -2,6 +2,7 @@ import { describe, expect, it } from "vite-plus/test";
 
 import {
   resizeBrowserViewportFromRail,
+  resolveBrowserViewportTransform,
   resolveFittedBrowserViewport,
 } from "./browserViewportLayout";
 
@@ -43,3 +44,19 @@ describe("resolveBrowserViewportLayout", () => {
     ).toEqual({ width: 460, height: 409 });
   });
 });
+
+describe("resolveBrowserViewportTransform", () => {
+  it("keeps a full-detail guest at raster scale 1 while it draws at the fitted scale", () => {
+    expect(resolveBrowserViewportTransform(1, true)).toBeUndefined();
+    expect(resolveBrowserViewportTransform(0.6, false)).toBe("scale(0.6)");
+    const values = resolveBrowserViewportTransform(0.6, true)
+      ?.match(/^matrix3d\((.*)\)$/)?.[1]
+      ?.split(",")
+      .map(Number);
+    // Column-major: the x and y columns keep their 0.6 screen terms and reach length 1 through z.
+    expect(values?.slice(0, 2)).toEqual([0.6, 0]);
+    expect(values?.slice(4, 6)).toEqual([0, 0.6]);
+    expect(Math.hypot(...(values?.slice(0, 3) ?? []))).toBeCloseTo(1);
+    expect(Math.hypot(...(values?.slice(4, 7) ?? []))).toBeCloseTo(1);
+  });
+});
diff --git a/apps/web/src/browser/browserViewportLayout.ts b/apps/web/src/browser/browserViewportLayout.ts
index 2fe4e0351..7fe6b170c 100644
--- a/apps/web/src/browser/browserViewportLayout.ts
+++ b/apps/web/src/browser/browserViewportLayout.ts
@@ -125,6 +125,22 @@ export function resolveBrowserViewportLayout(
   };
 }
 
+/**
+ * Chromium rasters a CSS-scaled guest at its on-screen scale, so captures of it lose detail.
+ * Its raster scale also counts x/y-to-z terms, which a `preserve-3d` parent keeps and the
+ * screen drops, so `fullDetail` draws like `scale()` but keeps full-resolution frames.
+ */
+export function resolveBrowserViewportTransform(
+  scale: number,
+  fullDetail: boolean,
+): string | undefined {
+  if (scale >= 1) return undefined;
+  if (!fullDetail) return `scale(${scale})`;
+  // Positive depth keeps the guest in front of its parent for hit testing.
+  const depth = Math.sqrt(1 - scale * scale);
+  return `matrix3d(${scale}, 0, ${depth}, 0, 0, ${scale}, ${depth}, 0, 0, 0, 1, 0, 0, 0, 0, 1)`;
+}
+
 export function resolveBrowserDeviceViewportLayout(
   container: { readonly width: number; readonly height: number },
   setting: Exclude<PreviewViewportSetting, { readonly _tag: "fill" }>,
diff --git a/packages/contracts/src/ipc.ts b/packages/contracts/src/ipc.ts
index 14e58a42a..2f13e3f4a 100644
--- a/packages/contracts/src/ipc.ts
+++ b/packages/contracts/src/ipc.ts
@@ -1016,6 +1016,11 @@ export const DesktopPreviewSetShownInputSchema = Schema.Struct({
   shown: Schema.Boolean,
 });
 
+export const DesktopPreviewSetCaptureDrawnInputSchema = Schema.Struct({
+  tabId: DesktopPreviewTabIdSchema,
+  drawn: Schema.Boolean,
+});
+
 export const DesktopPreviewAnnotationThemeInputSchema = Schema.Struct({
   theme: DesktopPreviewAnnotationThemeSchema,
 });
@@ -1278,6 +1283,8 @@ export interface DesktopPreviewBridge {
   stopFindInPage: (tabId: string) => Promise<void>;
   /** Tells the tab's server whether its webview is on screen. */
   setShown: (tabId: string, shown: boolean) => Promise<void>;
+  /** Tells the tab's server whether its webview is drawn at full detail for a capture. */
+  setCaptureDrawn: (tabId: string, drawn: boolean) => Promise<void>;
   openDevTools: (tabId: string) => Promise<void>;
   clearCookies: (environmentId: EnvironmentId, profileId?: string) => Promise<void>;
   clearCache: (environmentId: EnvironmentId, profileId?: string) => Promise<void>;
```

# Candidates

[5] apps/desktop/src/preview/DesktopBrowserHost.ts:354 Wait for full-detail drawing before starting a screencast
Page.startScreencast publishes the painting request and is forwarded immediately; unlike Page.captureScreenshot, it never waits for setCaptureDrawn. When a remote viewer starts streaming a narrow preview, Chromium can capture and deliver the first frame before the renderer has switched from scale() to matrix3d, producing a blurred initial frame. The new acknowledgment only protects screenshots.

[6] apps/desktop/src/preview/DesktopBrowserHost.ts:391 Screencasts start before the full-detail placement is drawn
Page.startScreencast enables painting but is forwarded without the drawn handshake used for screenshots. Starting a remote viewer or server recording while a guest is scaled can therefore deliver initial frames from the old low-resolution raster. The server recording path starts its screencast after a seed screenshot, during which the screenshot's painting hold may already have ended, so that seed does not guarantee the screencast remains drawn at full detail.

[7] apps/desktop/src/preview/DesktopBrowserHost.ts:391 Screencasts start before the full-detail placement is drawn
Page.startScreencast sets painting activity but immediately forwards the CDP command without the draw handshake used for screenshots. For a narrow desktop preview, the first screencast frames can therefore be captured from the existing low-resolution raster before the renderer receives the activity update and paints the matrix transform. Server-side recordings and viewers use Page.startScreencast, so the beginning of a recording can still contain blurred frames despite this change.

[8] apps/desktop/src/preview/DesktopBrowserHost.ts:566 Drawn flag outlives the capture's painting request, so a back-to-back screenshot is sent while the client has already reverted to scale()
drawnTabs is only cleared when the client reports drawn=false; the host never clears it when painting goes inactive (syncPainting publishing active=false). Sequence: screenshot 1 completes -> host publishes painting false -> Manager updates tab.capturing -> renderer releases backgroundActivity -> HostedBrowserWebview re-renders with resolveBrowserViewportTransform(scale, false) = scale() and paints it -> only afterwards the passive-effect cleanup enqueues setCaptureDrawn(false) through withDesktopTab and IPC. If the agent's next Page.captureScreenshot reaches the host in that window (common: snapshot after each action), paintUntilAnswered sees drawnTabs.has(key) and sends synchronously, while the guest is drawn (or about to be redrawn) at the low-resolution scale() raster; the client then flips back to matrix3d on painting=true, but the capture already raced it, yielding the blurred image this PR fixes. The acknowledgement should be scoped to the painting episode (clear drawnTabs when painting turns false / tie the ack to the request) rather than relying on a later client report.

[9] apps/web/src/browser/HostedBrowserWebview.tsx:309 Picture-in-picture keeps the guest at full raster resolution permanently, even with no capture pending
fullDetail includes pictureInPicture, so while the mini player (scale ~0.25) is open the guest is always rastered at scale 1, about 16x the pixels of what is shown, for as long as PiP stays open, even when nothing is capturing. Captures already flip to full detail via backgroundActivity (capturing/screencast painting), so PiP does not need it for correctness. This raises GPU/raster cost on a surface users leave open all day, contrary to the repo's performance priority.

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

1. The evaluation is frozen at 2026-11-12T09:25:00+00:00. Do not read the review comments, discussion or later commits of pull request #36944. Do not use content created after 2026-11-12T09:25:00+00:00.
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
I'm going to look at the code to see what's going on.


```

**shell** (completed)

```sh
sed -n 130,460p apps/desktop/src/preview/DesktopBrowserHost.ts
```

Output:

```
  const runFork = Effect.runForkWith(yield* Effect.context<never>());
  const tabs = new Map<string, AttachedTab>();
  /** Threads whose agent turn runs, by the server's account. */
  const agentTurns = new Set<string>();
  // Kept apart from attachment: the renderer can show a webview before its debugger attaches,
  // and the server forgets `shown` on detach, for example while DevTools holds the debugger.
  const shownTabs = new Map<string, boolean>();
  const drawnTabs = new Set<string>();
  const drawWaiters = new Map<string, Set<() => void>>();
  const emit = (event: DesktopBrowserEventType) => runFork(PubSub.publish(outbox, event));

  const nextScreenshot = (tab: AttachedTab) => {
    tab.screenshotTurn = null;
    tab.waitingScreenshots.shift()?.start();
    releaseFocusWhenIdle(tab);
    syncPainting(tab);
  };

  /**
   * Chromium below 157 crashes the whole app when a guest's renderer exits with a
   * screenshot copy in flight (crbug.com/567321049). Overlapping screenshots make that
   * far likelier, and one the server gave up on stays pending in Chromium, so each guest
   * gets one at a time. One whose relay or session has since gone is dropped unsent.
   */
  const takeScreenshot = (
    tab: AttachedTab,
    relay: CdpRelayConnection,
    ownerLive: () => boolean,
    /** Sends only while `current` holds; holds focus only while `held`. */
    capture: (current: () => boolean, held: boolean) => Promise<unknown>,
  ) =>
    new Promise<unknown>((resolve, reject) => {
      const live = () => tab.relay === relay && ownerLive();
      const waiting = {
        start: () => {
          if (!live()) {
            reject(new Error("The preview connection that asked for this screenshot closed."));
            nextScreenshot(tab);
            return;
          }
          const turn = {};
          tab.screenshotTurn = turn;
          capture(() => tab.screenshotTurn === turn && live(), waiting.held)
            .finally(() => {
              if (tab.screenshotTurn === turn) nextScreenshot(tab);
            })
            .then(resolve, reject);
        },
        live,
        held: true,
      };
      if (tab.screenshotTurn === null) waiting.start();
      else {
        // The one ahead may be abandoned mid-capture; it needs frames to finish and free its turn.
        tab.waitingScreenshots.push(waiting);
        setFocusEmulation(tab, true);
        syncPainting(tab);
      }
    });

  /**
   * Chromium counts a focus-emulated guest as captured, so a guest the panel hides would
   * never throttle. Without it, a hidden guest paints no frames and focus() fires no focus
   * events, so the guest is emulated focused while the server drives it or streams it.
   */
  const setFocusEmulation = (tab: AttachedTab, enabled: boolean) => {
    if (tab.focusEmulated === enabled) return;
    tab.focusEmulated = enabled;
    // A guest that refuses it, or a debugger already gone, behaves as unfocused.
    const change: Promise<void> = tab.debuggee.debugger
      .sendCommand("Emulation.setFocusEmulationEnabled", { enabled })
      .then(
        () => undefined,
        () => undefined,
      )
      .finally(() => {
        if (tab.focusChange === change) tab.focusChange = null;
      });
    tab.focusChange = change;
  };

  const waitingHolds = (tab: AttachedTab) =>
    tab.waitingScreenshots.some((waiting) => waiting.held && waiting.live());

  const releaseFocusWhenIdle = (tab: AttachedTab) => {
    if (tab.focusReleasing) return;
    tab.focusReleasing = true;
    runFork(
      Effect.gen(function* () {
        let uses: number;
        do {
          uses = tab.focusUses;
          yield* Effect.sleep(FOCUS_IDLE);
        } while (uses !== tab.focusUses);
        tab.focusReleasing = false;
        // The last pending command to settle starts another idle wait.
        if (tab.focusPending.size > 0 || tab.screencasts.size > 0 || waitingHolds(tab)) {
          return;
        }
        // The agent pauses to think betwe
… (9562 more characters in traces.json.gz)
```

## Turn 2

Thinking:

```
I'm checking whether the screencast candidates are a regression from the PR. The frames start blurred and then sharpen once the client switches to matrix3d, and before the PR they were always blurred, so the first blurry frames look like an improvement rather than a new defect.

I'm reading this as an incomplete improvement rather than a regression: before the PR every screencast frame was blurred at scale, so the brief blurry start after the matrix3d switch isn't a new defect, and the stream sharpens quickly once the raster scale change produces a new frame. Candidate 8 is next: I want to trace how drawnTabs can go stale after painting turns false, starting from the first screenshot's capture cleanup.

I'm checking whether drawnTabs can still read true after painting flips to false, since the renderer has to process that change and report back before the flag clears. I'm also wondering whether the Manager debounces or holds the release, which would widen that window, though even if the renderer never applied the change, a true drawnTabs would still be correct.

I'm checking whether drawnTabs could still read true after painting flips to false, since the renderer has to receive that change, apply it, and report back before the flag clears. The cleanup runs after paint, so the window looks short, but I want to see whether the Manager adds any delay on the painting=false path to the renderer.


```

**grep** (completed)

```json
{
  "pattern": "painting|capturing",
  "path": "apps/desktop/src/preview/Manager.ts"
}
```

Output:

```
Found 10 matches
/work/apps/desktop/src/preview/Manager.ts:
  Line 120:   capturing: boolean;

  Line 1728:           capturing: false,

  Line 1806:       capturing: false,

  Line 2047:         capturing: current?.capturing ?? false,

  Line 3439:     function* (painting: {

  Line 3445:           candidate.serverTab?.threadId === painting.key.threadId &&

  Line 3446:           candidate.serverTab.tabId === painting.key.tabId,

  Line 3448:       if (tab && tab.capturing !== painting.active) {

  Line 3449:         yield* update(tab.tabId, { capturing: painting.active });

  Line 3462:         browserHost.painting.pipe(Stream.runForEach(updateServerTabCapturing), listen),

```

## Turn 3

**shell** (completed)

```sh
sed -n 3430,3470p apps/desktop/src/preview/Manager.ts; rg -n "capturing" apps/web/src/browser | head -40
```

Output:

```
    }
    const listeners = yield* Ref.get(pointerEventListenersRef);
    yield* Effect.forEach(
      listeners,
      (listener) => deliverEvent("pointer-event", tab.tabId, () => listener(event)),
      { discard: true },
    );
  });
  const updateServerTabCapturing = Effect.fn("PreviewManager.updateServerTabCapturing")(
    function* (painting: {
      readonly key: { readonly threadId: string; readonly tabId: string };
      readonly active: boolean;
    }) {
      const tab = [...(yield* SynchronizedRef.get(tabsRef)).values()].find(
        (candidate) =>
          candidate.serverTab?.threadId === painting.key.threadId &&
          candidate.serverTab.tabId === painting.key.tabId,
      );
      if (tab && tab.capturing !== painting.active) {
        yield* update(tab.tabId, { capturing: painting.active });
      }
    },
  );
  let browserHostStarted = false;
  // Subscribes before the attach that follows, so no event falls between the two.
  const listenToBrowserHost = Effect.suspend(() => {
    if (browserHostStarted) return Effect.void;
    browserHostStarted = true;
    const listen = Effect.forkIn(parentScope, { startImmediately: true });
    return Effect.all(
      [
        browserHost.pointers.pipe(Stream.runForEach(emitAgentPointer), listen),
        browserHost.painting.pipe(Stream.runForEach(updateServerTabCapturing), listen),
      ],
      { discard: true },
    );
  });

  const emitOpenLink = Effect.fn("PreviewManager.emitOpenLink")(function* (
    event: DesktopPreviewOpenLinkEvent,
  ) {

```

## Turn 4

**shell** (completed)

```sh
rg -n "capturing|backgroundActivity" apps/web/src --glob '!*.test.*' | head -40
```

Output:

```
apps/web/src/connection/runtime.ts:15:import * as BackgroundActivityReporter from "../lib/backgroundActivityReporter";
apps/web/src/browser/HostedBrowserWebview.tsx:104:  const backgroundActivity = useBrowserSurfaceStore(
apps/web/src/browser/HostedBrowserWebview.tsx:309:  const fullDetail = backgroundActivity || pictureInPicture || recordingActive;
apps/web/src/browser/HostedBrowserWebview.tsx:333:  const renderingActive = active || backgroundActivity || pictureInPicture || recordingActive;
apps/web/src/components/ComposerPromptEditorTiptap.tsx:1665:  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- restores ProseMirror focus and caret scroll when the keyed editor remounts, capturing focus on teardown
apps/web/src/components/settings/SnapShotSetupDialog.tsx:49:    description: "Enable T3 Code SnapShots to start capturing windows.",
apps/web/src/components/settings/SnapShotSetupDialog.tsx:196:                        : "Allow access when prompted to start capturing windows.",
apps/web/src/lib/backgroundActivityReporter.ts:24:const CLIENT_ID_STORAGE_KEY = "t3.backgroundActivity.clientId";
apps/web/src/lib/backgroundActivityReporter.ts:216:    }).pipe(Effect.withSpan("web.backgroundActivity.report"));
apps/web/src/components/settings/BackgroundActivitySettings.tsx:6:import { resolveServerBackgroundActivitySettings } from "@t3tools/shared/backgroundActivitySettings";
apps/web/src/components/settings/BackgroundActivitySettings.tsx:29:  backgroundActivityOverrideSettings,
apps/web/src/components/settings/BackgroundActivitySettings.tsx:30:  backgroundActivitySharedPolicySettings,
apps/web/src/components/settings/BackgroundActivitySettings.tsx:76:    backgroundActivity: DEFAULT_UNIFIED_SETTINGS.backgroundActivity,
apps/web/src/components/settings/BackgroundActivitySettings.tsx:80:function backgroundActivityProfileSettings(profile: BackgroundActivityProfile) {
apps/web/src/components/settings/BackgroundActivitySettings.tsx:82:    backgroundActivity: {
apps/web/src/components/settings/BackgroundActivitySettings.tsx:145:                      backgroundActivity: backgroundActivitySharedPolicySettings(settings, value),
apps/web/src/components/settings/BackgroundActivitySettings.tsx:188:                      backgroundActivityOverrideSettings(
apps/web/src/components/settings/BackgroundActivitySettings.tsx:189:                        settings.backgroundActivity,
apps/web/src/components/settings/BackgroundActivitySettings.tsx:217:                      backgroundActivityOverrideSettings(
apps/web/src/components/settings/BackgroundActivitySettings.tsx:218:                        settings.backgroundActivity,
apps/web/src/components/settings/BackgroundActivitySettings.tsx:245:                      backgroundActivityOverrideSettings(
apps/web/src/components/settings/BackgroundActivitySettings.tsx:246:                        settings.backgroundActivity,
apps/web/src/components/settings/BackgroundActivitySettings.tsx:273:                      backgroundActivityOverrideSettings(
apps/web/src/components/settings/BackgroundActivitySettings.tsx:274:                        settings.backgroundActivity,
apps/web/src/components/settings/BackgroundActivitySettings.tsx:297:                        backgroundActivityOverrideSettings(
apps/web/src/components/settings/BackgroundActivitySettings.tsx:298:                          settings.backgroundActivity,
apps/web/src/components/settings/BackgroundActivitySettings.tsx:334:  const [backgroundActivityDialogOpen, setBackgroundActivityDialogOpen] = useState(false);
apps/web/src/components/settings/BackgroundActivitySettings.tsx:335:  const mixedBackgroundActivity = useScopedSettingsMixed(["backgroundActivity"]);
apps/web/src/components/settings/BackgroundActivitySettings.tsx:338:  const backgroundActivityProfileOption = resolveBackgroundActivityProfileOption(settings);
apps/web/src/components/settings/BackgroundActivitySettings.tsx:339:  const backgroundActivityDescription =
apps/web/src/components/se
… (1214 more characters in traces.json.gz)
```

## Turn 5

**shell** (completed)

```sh
sed -n 90,130p apps/web/src/browser/HostedBrowserWebview.tsx; rg -n "backgroundActivity" apps/web/src/browser/*Store* apps/web/src/browser/*.ts | head -20
```

Output:

```
  const presentation = useBrowserSurfaceStore(
    useShallow((state) => {
      const current = state.byTabId[runtimeTabId];
      return {
        content: current?.content ?? null,
        cornerRadius: current?.cornerRadius ?? 0,
        fitSourceContent: current?.fitSourceContent ?? false,
        fittedSourceContent: current?.fittedSourceContent ?? null,
        rect: resolveBrowserSurfacePanelRect(state.byTabId, runtimeTabId),
        visible: current?.visible ?? false,
        zIndex: current?.zIndex ?? 30,
      };
    }),
  );
  const backgroundActivity = useBrowserSurfaceStore(
    (state) => (state.activityByTabId[runtimeTabId] ?? 0) > 0,
  );
  const recordingActive = useActiveBrowserRecordingTabIds().has(runtimeTabId);
  usePreviewBridge({ threadRef, tabId, runtimeTabId, serverDriven });

  const serverColorScheme = serverRendering?.colorScheme;
  const serverZoomFactor = serverRendering?.zoomFactor;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- leases the desktop preview tab for this webview and releases it on cleanup
  useEffect(() => {
    if (!clientSettingsHydrated) return;
    crashRecoveryRef.current = INITIAL_WEBVIEW_CRASH_RECOVERY_STATE;
    const lease = acquireDesktopTab(
      runtimeTabId,
      serverDriven ? { threadId: threadRef.threadId, tabId } : undefined,
    );
    tabLeaseRef.current = lease;
    return () => {
      if (tabLeaseRef.current === lease) tabLeaseRef.current = null;
      lease.release();
    };
  }, [clientSettingsHydrated, runtimeTabId, serverDriven, tabId, threadRef.threadId]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- applies the server color scheme to the desktop preview tab through the desktop bridge
  useEffect(() => {
    const bridge = window.desktopBridge?.preview;

```

## Turn 6

**grep** (completed)

```json
{
  "pattern": "activityByTabId|capturing",
  "path": "apps/web/src",
  "include": "*.{ts,tsx}"
}
```

Output:

```
Found 31 matches
/work/apps/web/src/session-logic.test.ts:
  Line 293:       // Runs 1 and 3 were rewound; run 5 stopped without capturing a checkpoint.


/work/apps/web/src/components/ComposerPromptEditorTiptap.tsx:
  Line 1665:   // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- restores ProseMirror focus and caret scroll when the keyed editor remounts, capturing focus on teardown


/work/apps/web/src/browser/browserSurfaceStore.ts:
  Line 33:   readonly activityByTabId: Record<string, number>;

  Line 75:   activityByTabId: {},

  Line 80:       activityByTabId: {

  Line 81:         ...state.activityByTabId,

  Line 82:         [tabId]: (state.activityByTabId[tabId] ?? 0) + 1,

  Line 89:         const count = state.activityByTabId[tabId] ?? 0;

  Line 90:         const activityByTabId = { ...state.activityByTabId };

  Line 91:         if (count <= 1) delete activityByTabId[tabId];

  Line 92:         else activityByTabId[tabId] = count - 1;

  Line 93:         return { activityByTabId };


/work/apps/web/src/browser/browserSurfaceStore.test.ts:
  Line 11:     useBrowserSurfaceStore.setState({ activityByTabId: {}, byTabId: {} });

  Line 19:     expect(useBrowserSurfaceStore.getState().activityByTabId["background-browser"]).toBe(1);

  Line 22:     expect(useBrowserSurfaceStore.getState().activityByTabId["background-browser"]).toBeUndefined();


/work/apps/web/src/browser/browserRecording.test.ts:
  Line 170:     useBrowserSurfaceStore.setState({ activityByTabId: {}, byTabId: {} });


/work/apps/web/src/browser/HostedBrowserWebview.tsx:
  Line 105:     (state) => (state.activityByTabId[runtimeTabId] ?? 0) > 0,


/work/apps/web/src/components/settings/SnapShotSetupDialog.tsx:
  Line 49:     description: "Enable T3 Code SnapShots to start capturing windows.",

  Line 196:                         : "Allow access when prompted to start capturing windows.",


/work/apps/web/src/components/device/DeviceWorkspace.tsx:
  Line 34:   const capturing = useRef(false);

  Line 44:     if (!access || capturing.current || !props.visible) return;

  Line 45:     capturing.current = true;

  Line 50:       // Never aborted: see `capturing` above.

  Line 72:         capturing.current = false;


/work/apps/web/src/components/preview/usePreviewBridge.ts:
  Line 32:   const update = (capturing: boolean) => {

  Line 33:     if (capturing && !release) release = acquireBrowserSurfaceActivity(tabId);

  Line 34:     else if (!capturing && release) {

  Line 66:       captureActivity.current?.update(state.capturing);


/work/apps/web/src/components/preview/usePreviewBridge.test.ts:
  Line 27:     capturing: false,

  Line 57:     const activity = () => useBrowserSurfaceStore.getState().activityByTabId["tab-1"];


/work/apps/web/src/components/chat/useThreadFindNavigation.ts:
  Line 227:   // them without a latest-ref mirror, and capturing them would re-attach the

```

## Turn 7

**read** (completed)

```json
{
  "path": "apps/web/src/components/preview/usePreviewBridge.ts"
}
```

Output:

```
Read file apps/web/src/components/preview/usePreviewBridge.ts, lines 1-188
1: import type {
2:   DesktopPreviewTabState,
3:   PreviewReportStatusInput,
4:   ScopedThreadRef,
5:   ThreadId,
6: } from "@t3tools/contracts";
7: import { useEffect, useEffectEvent, useRef } from "react";
8: 
9: import { recordFaviconForThread } from "~/browserFaviconStore";
10: import { useBrowserPointerStore } from "~/browser/browserPointerStore";
11: import { acquireBrowserSurfaceActivity } from "~/browser/browserSurfaceStore";
12: import { applyPreviewDesktopState, type DesktopPreviewOverlay } from "~/previewStateStore";
13: import { previewEnvironment } from "~/state/preview";
14: import { useAtomCommand } from "~/state/use-atom-command";
15: 
16: import { previewBridge } from "./previewBridge";
17: 
18: function originOf(url: string): string | null {
19:   try {
20:     return new URL(url).origin;
21:   } catch {
22:     return null;
23:   }
24: }
25: 
26: /**
27:  * Keeps a hidden guest painting behind the app while the desktop host captures it; Electron
28:  * composites no offscreen guest, so its screenshot or stream would otherwise never finish.
29:  */
30: export function createCaptureActivity(tabId: string) {
31:   let release: (() => void) | null = null;
32:   const update = (capturing: boolean) => {
33:     if (capturing && !release) release = acquireBrowserSurfaceActivity(tabId);
34:     else if (!capturing && release) {
35:       release();
36:       release = null;
37:     }
38:   };
39:   return { update, release: () => update(false) };
40: }
41: 
42: /** ElectronBrowserHost owns webview lifetime. */
43: export function usePreviewBridge(input: {
44:   threadRef: ScopedThreadRef;
45:   tabId: string;
46:   runtimeTabId: string;
47:   serverDriven?: boolean;
48: }): void {
49:   const { threadRef, tabId, runtimeTabId, serverDriven = false } = input;
50:   const clearBrowserPointer = useBrowserPointerStore((state) => state.clear);
51:   const reportStatus = useAtomCommand(previewEnvironment.reportStatus, "preview status report");
52:   const { environmentId, threadId } = threadRef;
53:   const stableThreadRef: ScopedThreadRef = { environmentId, threadId };
54: 
55:   const lastReportedUrl = useRef<string | null>(null);
56:   const lastReportedKind = useRef<DesktopPreviewTabState["navStatus"]["kind"] | null>(null);
57:   const lastDesktopNavStatus = useRef<DesktopPreviewTabState["navStatus"] | null>(null);
58:   const captureActivity = useRef<ReturnType<typeof createCaptureActivity> | null>(null);
59:   const handleStateChange = useEffectEvent(
60:     (changedTabId: string, state: DesktopPreviewTabState): void => {
61:       if (changedTabId !== runtimeTabId) return;
62:       if (shouldClearBrowserPointer(lastDesktopNavStatus.current, state.navStatus)) {
63:         clearBrowserPointer(runtimeTabId);
64:       }
65:       lastDesktopNavStatus.current = state.navStatus;
66:       captureActivity.current?.update(state.capturing);
67:       applyPreviewDesktopState(stableThreadRef, tabId, projectDesktopState(state));
68:       if (state.favicon) {
69:         recordFaviconForThread(stableThreadRef, state.favicon);
70:       }
71:       const reported = buildReportInput({
72:         threadId: stableThreadRef.threadId,
73:         tabId,
74:         state,
75:         lastReportedUrl: lastReportedUrl.current,
76:         lastReportedKind: lastReportedKind.current,
77:       });
78:       if (!reported || serverDriven) return;
79:       lastReportedUrl.current = reported.lastReportedUrl;
80:       lastReportedKind.current = reported.lastReportedKind;
81:       void reportStatus({
82:         environmentId: stableThreadRef.environmentId,
83:         input: reported.input,
84:       });
85:     },
86:   );
87:   // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes to preview bridge state changes and capture activity for the current tab
88:   useEffect(() => {
89:     if (!previewBridge || typeof window === "undefined") r
… (3659 more characters in traces.json.gz)
```

## Turn 8

Thinking:

```
I'm tracing the candidate 8 timeline: after the first screenshot finishes, painting goes false, the state change flows over IPC to the renderer, React re-renders and commits the scale transform, then the cleanup sends setCaptureDrawn(false) back to main. In that gap, drawnTabs still holds the key, so a second screenshot arriving at the host would be sent straight away, while painting true is being published to the renderer.

I'm checking whether the capture could pick up a blurred frame: if the renderer has already committed the scale() transform before the capture lands, the guest rasters at lower resolution. The risky window runs from that commit until setCaptureDrawn(false) reaches main, which is usually about a frame.

I'm checking whether painting false followed by painting true could land in quick succession, which would let screenshot 2 get sent while drawnTabs still holds the key. Queued screenshots, like waitingScreenshots, would make that gap realistic, since agent turns between screenshots normally take seconds.

I'm checking whether queued screenshots keep painting active: the first one's finally clears its capturing entry, but waitingScreenshots still holds the second, so painting stays on and only a back-to-back screenshot within a few tens of milliseconds would hit the race. I'm also noting that the drawn flag stays correct when fullDetail remains true for picture-in-picture or recording.

I'm checking whether the stale drawn flag matters in practice: painting has already switched back on in the renderer, so the risk depends on timing rather than mechanism. The mechanism holds up, but the race only shows up for a back-to-back screenshot that lands within a few tens of milliseconds, which normal agent turns rarely produce.

I'm ruling out candidate 9: keeping full detail on for picture-in-picture is a deliberate, bounded cost, since the guest is static rather than repainting continuously. Next I'll look at candidates 5 through 7, the screencast paths.

I'm now checking whether the screencast path has the same blur problem: the screencast raises the painting flag, so later frames come out at full detail, but the early frames before that switch may be captured at the lower scale. I'm also looking at how recording state feeds into the full-detail decision.

I'm checking whether the recording state feeding fullDetail comes from the server recording or from a client-side one, since that decides whether fullDetail stays true for the whole recording or only for the early frames.


```

**shell** (completed)

```sh
rg -n "useActiveBrowserRecordingTabIds" -A25 apps/web/src/browser/browserRecording.ts | head -60
```

Output:

```
164:export function useActiveBrowserRecordingTabIds(): ReadonlySet<string> {
165-  return useAtomValue(activeBrowserRecordingTabIdsAtom).tabIds;
166-}
167-
168-const activeRecordings = new Map<string, ActiveRecording>();
169-let displayMediaGrantTail = Promise.resolve();
170-let displayMediaGrantQueueDepth = 0;
171-
172-const makeStartingBrowserRecordingLifecycle = (): StartingBrowserRecordingLifecycle => {
173-  let signalCancellation!: () => void;
174-  const cancelledBeforeGrantSignal = new Promise<void>((resolve) => {
175-    signalCancellation = resolve;
176-  });
177-  const lifecycle: StartingBrowserRecordingLifecycle = {
178-    phase: "starting",
179-    queuedForGrant: null,
180-    grantStarted: false,
181-    stopRequestedBeforeGrant: false,
182-    cancelledBeforeGrant: false,
183-    cancelledBeforeGrantSignal,
184-    cancelBeforeGrant: () => {
185-      lifecycle.stopRequestedBeforeGrant = true;
186-      if (lifecycle.queuedForGrant && !lifecycle.grantStarted && !lifecycle.cancelledBeforeGrant) {
187-        lifecycle.cancelledBeforeGrant = true;
188-        signalCancellation();
189-      }

```

## Turn 9

Thinking:

```
I'm checking whether this is client-side display media recording, since server recording runs through screencast. For screencasts, the PR's title says it keeps full detail in narrow and mini previews, but the initial frames still look blurry before the matrix3d transform is drawn, and before this PR every frame was blurry. I'm wondering whether the PR was meant to cover screencasts at all, given that fullDetail includes background activity, which does include screencasts.

I'm checking the pre-PR baseline: the initial screencast frames were already blurry before this change, so it isn't a regression. The seed screenshot waits for the drawn state, but painting briefly goes false before the screencast starts, which would make the recording's first frames blurry again, though no worse than before. I'll treat that as the same defect as the first one and mark both as refuted.


```

**Verdicts:**
- **Candidate 8 (plausible):** the stale-flag mechanism is real, but whether it happens depends on timing.
- **Candidates 5, 6 and 7 (refuted):** these are one defect. The first screencast frames are blurred, but the PR doesn't cause that; before it, every frame was blurred.
- **Candidate 9 (refuted):** it's a deliberate choice whose cost is bounded.

**Candidates 5, 6, 7: screencasts start without waiting for full detail**
- It's true that `Page.startScreencast` goes out through `holdFocus(tab, owner, forward)` without the `whenDrawn` handshake that screenshots use. So the first frames can come from the `scale()` raster before the client switches to `matrix3d`.
- This is not a regression. Before this PR the guest was always drawn with `scale()`, so every screencast frame was low-resolution.
- Now a screencast turns painting on through `tab.screencasts.add(owner); … syncPainting(tab)`. That feeds `backgroundActivity`, and from there `fullDetail = backgroundActivity || pictureInPicture || recordingActive`. Frames switch to full detail shortly after the stream starts.
- A recording still starts with a few blurred frames, the same as on `main`, so the change makes nothing worse. The PR targets agent snapshots (screenshots), and those do wait.
- Candidate 6's point about the seed screenshot also describes a brief blurred start, which again is no worse than before. Candidates 6 and 7 are the same defect as 5.

**Candidate 8: the drawn flag can outlive the painting request (plausible)**
- `drawnTabs` is cleared only when the client reports `false`; the host never clears it when painting stops.
- When screenshot 1 settles, `paintUntilAnswered`'s `finally` runs `capturing.delete(sent); syncPainting(tab)`, which publishes `active=false`. That travels Manager → `capturing` state → `usePreviewBridge` → React commit, where the guest goes back to `scale()`. Only after that does the passive-effect cleanup send `setCaptureDrawn(false)` back over IPC.
- If screenshot 2 reaches the host before that `false` arrives, this line sends it at once, possibly while the guest is drawn with `scale()`:
  `return (drawnTabs.has(keyOf(tab.key)) ? send() : whenDrawn(tab).then(send))`
- Queued screenshots are safe: `syncPainting` counts live entries in `waitingScreenshots`, so painting never drops between them. The race needs a separate request arriving within about one IPC round trip plus a React commit, and whether Chromium then copies a low-scale frame depends on runtime timing.
- What would confirm it: an Electron run of two back-to-back, non-overlapping `Page.captureScreenshot` calls on a narrow preview, logging the order of `setCaptureDrawn(false)` and the second send, and checking the second image for blur.

**Candidate 9: picture-in-picture keeps full detail all the time (refuted)**
- Including `pictureInPicture` in `fullDetail` is explicit in `const fullDetail = backgroundActivity || pictureInPicture || recordingActive;`, so it's a design choice.
- The cost is a fixed-size raster that is only redrawn when the page changes; nothing animates continuously. The rules exclude performance concerns unless they are unbounded or block a hot path.

```json
{"verdicts": [{"candidate": 5, "verdict": "refuted", "same_as": null, "reason": "Pre-existing, not a regression: before the PR every screencast frame came from the scale() raster. Now startScreencast turns painting on (`tab.screencasts.add(owner); ... syncPainting(tab)`), which sets backgroundActivity and so fullDetail, and frames reach full detail shortly after. Only the first frames stay blurred, as they were on main. The PR targets screenshots, and those wait."}, {"candidate": 6, "verdict": "refuted", "same_as": 5, "reason": "Same screencast-start case as 5. The brief blurred start of a recording after its seed screenshot is no worse than main, where every frame was blurred."}, {"candidate": 7, "verdict": "refuted", "same_as": 5, "reason": "Same as 5."}, {"candidate": 8, "verdict": "plausible", "file": "apps/desktop/src/preview/DesktopBrowserHost.ts", "line": 292, "title": "drawnTabs survives the end of a painting episode, so a back-to-back screenshot can skip the draw wait while the client has reverted to scale()", "body": "drawnTabs is cleared only when the client reports drawn=false. When screenshot 1 settles, paintUntilAnswered's finally runs `tab.capturing.delete(sent); syncPainting(tab)`, which publishes painting=false. The Manager updates capturing, usePreviewBridge releases backgroundActivity, React commits scale(), and only then does the passive-effect cleanup send setCaptureDrawn(false) over IPC. A non-queued Page.captureScreenshot that reaches the host in that window takes the fast path `return (drawnTabs.has(keyOf(tab.key)) ? send() : whenDrawn(tab).then(send))` and may copy the low-scale raster this PR is meant to avoid. Queued screenshots are safe because syncPainting counts waitingScreenshots. Confirm with an Electron run of two back-to-back, non-overlapping captures on a narrow preview, logging the order of setCaptureDrawn(false) and the second send, and checking the second image for blur.", "reason": "The stale-flag mechanism is in the code, but whether the race window is hit depends on IPC and React commit timing."}, {"candidate": 9, "verdict": "refuted", "same_as": null, "reason": "Deliberate: `const fullDetail = backgroundActivity || pictureInPicture || recordingActive;`. The cost is a bounded, static raster with no continuous repaint, and performance concerns that are neither unbounded nor on a hot path are excluded."}]}
```
