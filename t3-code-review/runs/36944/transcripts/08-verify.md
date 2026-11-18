# Session 8: verify

Model: anthropic/claude-opus-5-5 (high). Time: 1.0 min. Tokens: 20 input, 240709 cached, 4786 output.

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

[10] apps/web/src/browser/HostedBrowserWebview.tsx:313 Do not acknowledge drawing before the webview exists
The effect can run while preview configuration is still loading: it checks settings hydration but not config, even though the component returns null without config. If fullDetail is already true, two animation frames can therefore mark the tab drawn before a webview has mounted. When the configuration arrives, the effect does not rerun, and a capture that follows guest registration can be sent without waiting for the new guest's full-detail frame.

[11] apps/web/src/browser/HostedBrowserWebview.tsx:313 Do not acknowledge drawing before the webview exists
The effect can schedule and send its drawn report while preview configuration is still loading: the component returns null when config is absent, but the effect checks only hydration, bridge, serverDriven and fullDetail. If picture-in-picture or recording is already active and configuration resolves after those two frames, the host retains a drawn acknowledgement for a webview that has not yet mounted. The effect does not rerun when config arrives, so a screenshot soon after guest attachment can bypass the wait and capture before the full-detail placement has painted.

[12] apps/web/src/browser/HostedBrowserWebview.tsx:313 The drawn report can precede the webview's existence
The effect runs when settings are hydrated even if config is still unavailable, although the component returns null without mounting a webview in that state. If picture-in-picture or recording is already active, it can report drawn after two frames with no guest present. Once config arrives this effect does not rerun, so a screenshot immediately after the guest attaches can bypass the wait and capture before the new guest has painted at full detail.

[13] apps/web/src/browser/HostedBrowserWebview.tsx:314 Two embedder animation frames do not prove the out-of-process guest has re-rastered at full detail
The drawn report is computed from what the embedder requested (style committed + two rAFs in the host renderer), not from what the guest produced. The guest webview is a separate renderer process; the new compositing scale reaches it via browser-process IPC and it re-rasters on its own schedule. The host then sends Page.captureScreenshot immediately on the drawn report, so on a busy guest (heavy page, slow raster) the capture can still copy the previous low-resolution raster. The PR's own experiment showed a style change landing 60ms late still produces a blurred capture, and it did not verify that two embedder frames are sufficient for the guest frame in the real app.

[14] apps/web/src/browser/HostedBrowserWebview.tsx:323 Report drawing again after a guest is recreated
If a guest is destroyed while picture-in-picture or recording keeps fullDetail true, the desktop manager clears its drawn flag. Crash recovery then replaces the webview, but this effect does not depend on webviewGeneration or registration, so it never reports the replacement drawn while fullDetail remains true. Every subsequent screenshot waits the full second and falls back instead of receiving the draw acknowledgment.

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
I'm going to look through the code to see what's there.


```

**read** (completed)

```json
{
  "path": "apps/web/src/browser/HostedBrowserWebview.tsx",
  "offset": 60,
  "limit": 280
}
```

Output:

```
Read file apps/web/src/browser/HostedBrowserWebview.tsx, lines 60-339
60:   readonly pictureInPicture: boolean;
61:   /** Fixed for the tab lifetime; Electron reads partition before guest attachment. */
62:   readonly profileId: string | undefined;
63:   readonly zoomFactor: number;
64:   readonly serverDriven?: boolean;
65:   readonly serverRendering?: {
66:     readonly colorScheme: DesktopPreviewColorScheme;
67:     readonly zoomFactor: number;
68:   };
69: }) {
70:   const {
71:     threadRef,
72:     tabId,
73:     runtimeTabId,
74:     initialUrl,
75:     viewport,
76:     pictureInPicture,
77:     zoomFactor,
78:     profileId,
79:     serverDriven = false,
80:     serverRendering,
81:   } = props;
82:   const clientSettingsHydrated = useClientSettingsHydrated();
83:   const config = usePreviewWebviewConfig(threadRef.environmentId, profileId);
84:   const [initialSrc] = useState(() => initialUrl ?? "about:blank");
85:   const tabLeaseRef = useRef<AcquiredDesktopTab | null>(null);
86:   const wrapperRef = useRef<HTMLDivElement | null>(null);
87:   const webviewRef = useRef<ElectronWebview | null>(null);
88:   const crashRecoveryRef = useRef<WebviewCrashRecoveryState>(INITIAL_WEBVIEW_CRASH_RECOVERY_STATE);
89:   const [aspectRatioLocked, setAspectRatioLocked] = useState(false);
90:   const presentation = useBrowserSurfaceStore(
91:     useShallow((state) => {
92:       const current = state.byTabId[runtimeTabId];
93:       return {
94:         content: current?.content ?? null,
95:         cornerRadius: current?.cornerRadius ?? 0,
96:         fitSourceContent: current?.fitSourceContent ?? false,
97:         fittedSourceContent: current?.fittedSourceContent ?? null,
98:         rect: resolveBrowserSurfacePanelRect(state.byTabId, runtimeTabId),
99:         visible: current?.visible ?? false,
100:         zIndex: current?.zIndex ?? 30,
101:       };
102:     }),
103:   );
104:   const backgroundActivity = useBrowserSurfaceStore(
105:     (state) => (state.activityByTabId[runtimeTabId] ?? 0) > 0,
106:   );
107:   const recordingActive = useActiveBrowserRecordingTabIds().has(runtimeTabId);
108:   usePreviewBridge({ threadRef, tabId, runtimeTabId, serverDriven });
109: 
110:   const serverColorScheme = serverRendering?.colorScheme;
111:   const serverZoomFactor = serverRendering?.zoomFactor;
112: 
113:   // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- leases the desktop preview tab for this webview and releases it on cleanup
114:   useEffect(() => {
115:     if (!clientSettingsHydrated) return;
116:     crashRecoveryRef.current = INITIAL_WEBVIEW_CRASH_RECOVERY_STATE;
117:     const lease = acquireDesktopTab(
118:       runtimeTabId,
119:       serverDriven ? { threadId: threadRef.threadId, tabId } : undefined,
120:     );
121:     tabLeaseRef.current = lease;
122:     return () => {
123:       if (tabLeaseRef.current === lease) tabLeaseRef.current = null;
124:       lease.release();
125:     };
126:   }, [clientSettingsHydrated, runtimeTabId, serverDriven, tabId, threadRef.threadId]);
127: 
128:   // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- applies the server color scheme to the desktop preview tab through the desktop bridge
129:   useEffect(() => {
130:     const bridge = window.desktopBridge?.preview;
131:     if (!bridge || serverColorScheme === undefined) return;
132:     withDesktopTab(runtimeTabId, () => bridge.setColorScheme(runtimeTabId, serverColorScheme));
133:   }, [runtimeTabId, serverColorScheme]);
134:   // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- applies the server zoom factor to the desktop preview tab through the desktop bridge
135:   useEffect(() => {
136:     const bridge = window.desktopBridge?.preview;
137:     if (!bridge || serverZoomFactor === undefined) return;
138:     withDesktopTab(runtimeTabId, () => bridge.setZoomFactor(runtimeTabId, serverZoomFactor));
139:   }, [runtimeTabId, serverZoomFactor]);
140: 
141:   const [webviewGeneration, setWebview
… (9777 more characters in traces.json.gz)
```

## Turn 2

Thinking:

```
I'm checking what withDesktopTab does, and whether it waits for the tab lease to be ready. I also need to know whether setCaptureDrawn requires serverTab to already exist in tabsRef, and when serverTab gets set: at tab creation through the lease, or at registerWebview.

The draft has been checking whether withDesktopTab waits for the tab lease. The thought about drawnTabs is still going: a screenshot reported before the webview exists stays recorded under the tab key, so the drawn state carries over once the guest attaches. Next I'll look at withDesktopTab to see how it handles the lease.


```

**grep** (completed)

```json
{
  "pattern": "export function withDesktopTab|export const withDesktopTab|function acquireDesktopTab",
  "path": "apps/web/src"
}
```

Output:

```
Found 2 matches
/work/apps/web/src/browser/desktopTabLifetime.ts:
  Line 35: export function withDesktopTab(tabId: string, operation: () => Promise<void>): void {

  Line 44: export function acquireDesktopTab(

```

## Turn 3

**read** (completed)

```json
{
  "path": "apps/web/src/browser/desktopTabLifetime.ts"
}
```

Output:

```
Read file apps/web/src/browser/desktopTabLifetime.ts, lines 1-84
1: import { previewBridge } from "~/components/preview/previewBridge";
2: 
3: import { browserDefaultTabState, resolveBrowserDefaults } from "./browserDefaults";
4: import { stopBrowserRecording } from "./browserRecording";
5: 
6: interface DesktopTabLease {
7:   references: number;
8:   closeTimer: number | null;
9:   ready: Promise<void>;
10: }
11: 
12: const leases = new Map<string, DesktopTabLease>();
13: const pendingTabOperations = new Map<string, Promise<void>>();
14: 
15: const enqueueDesktopTabOperation = (
16:   tabId: string,
17:   operation: () => Promise<void> | void,
18: ): Promise<void> => {
19:   const previous = pendingTabOperations.get(tabId);
20:   const pending = previous
21:     ? previous.catch(() => undefined).then(operation)
22:     : Promise.resolve(operation());
23:   pendingTabOperations.set(tabId, pending);
24:   void pending
25:     .finally(() => {
26:       if (pendingTabOperations.get(tabId) === pending) {
27:         pendingTabOperations.delete(tabId);
28:       }
29:     })
30:     .catch(() => undefined);
31:   return pending;
32: };
33: 
34: /** Runs after tab creation and earlier calls. */
35: export function withDesktopTab(tabId: string, operation: () => Promise<void>): void {
36:   void enqueueDesktopTabOperation(tabId, operation).catch(() => undefined);
37: }
38: 
39: export interface AcquiredDesktopTab {
40:   readonly ready: Promise<void>;
41:   readonly release: () => void;
42: }
43: 
44: export function acquireDesktopTab(
45:   tabId: string,
46:   serverTab?: { readonly threadId: string; readonly tabId: string },
47: ): AcquiredDesktopTab {
48:   const current =
49:     leases.get(tabId) ??
50:     ({
51:       references: 0,
52:       closeTimer: null,
53:       // Include defaults at creation to avoid painting a frame at 100%/system.
54:       ready: enqueueDesktopTabOperation(tabId, async () =>
55:         previewBridge?.createTab(tabId, {
56:           ...browserDefaultTabState(await resolveBrowserDefaults()),
57:           ...(serverTab === undefined ? {} : { serverTab }),
58:         }),
59:       ),
60:     } satisfies DesktopTabLease);
61:   if (current.closeTimer !== null) window.clearTimeout(current.closeTimer);
62:   current.references += 1;
63:   current.closeTimer = null;
64:   leases.set(tabId, current);
65: 
66:   return {
67:     ready: current.ready,
68:     release: () => {
69:       const lease = leases.get(tabId);
70:       if (!lease) return;
71:       lease.references = Math.max(0, lease.references - 1);
72:       if (lease.references > 0) return;
73:       lease.closeTimer = window.setTimeout(() => {
74:         const latest = leases.get(tabId);
75:         if (!latest || latest.references > 0) return;
76:         leases.delete(tabId);
77:         void enqueueDesktopTabOperation(tabId, async () => {
78:           await stopBrowserRecording(tabId).catch(() => null);
79:           await previewBridge?.closeTab(tabId);
80:         }).catch(() => undefined);
81:       }, 0);
82:     },
83:   };
84: }
```

**grep** (completed)

```json
{
  "pattern": "serverTab|hideDestroyedGuest|const registerWebview",
  "path": "apps/desktop/src/preview/Manager.ts"
}
```

Output:

```
Found 32 matches
/work/apps/desktop/src/preview/Manager.ts:
  Line 122:   serverTab?: { readonly threadId: string; readonly tabId: string };

  Line 1022:     closedServerTab?: PreviewTabState["serverTab"],

  Line 1037:     closedServerTab?: PreviewTabState["serverTab"],

  Line 1041:       if (tab.webContentsId === control.webContentsId && tab.serverTab) {

  Line 1042:         browserHost.detach(tab.serverTab);

  Line 1433:           if (current.serverTab) {

  Line 1434:             browserHost.loadFailed(current.serverTab, { url, code, description });

  Line 1724:           ...(defaults?.serverTab === undefined ? {} : { serverTab: defaults.serverTab }),

  Line 1780:     if (closedTab.serverTab) {

  Line 1781:       browserHost.setShown(closedTab.serverTab, undefined);

  Line 1782:       browserHost.setCaptureDrawn(closedTab.serverTab, undefined);

  Line 1787:           detachControlSession(closedTab.webContentsId, closedTab.serverTab),

  Line 1830:   const registerWebviewUnlocked = Effect.fn("PreviewManager.registerWebviewUnlocked")(function* (

  Line 1980:   const registerWebview = Effect.fn("PreviewManager.registerWebview")(function* (

  Line 2010:       runFork(hideDestroyedGuest(webContentsId));

  Line 2049:         ...(current?.serverTab ? { serverTab: current.serverTab } : {}),

  Line 2471:       if (beforeAttach.serverTab) yield* listenToBrowserHost;

  Line 2477:       if (afterAttach.serverTab) {

  Line 2478:         browserHost.attach(afterAttach.serverTab, { webContents: wc, debugger: control.debugger });

  Line 2482:           browserHost.loadFailed(afterAttach.serverTab, {

  Line 2549:     const serverTab = (yield* SynchronizedRef.get(tabsRef)).get(tabId)?.serverTab;

  Line 2550:     if (serverTab) browserHost.setShown(serverTab, shown);

  Line 2557:     const serverTab = (yield* SynchronizedRef.get(tabsRef)).get(tabId)?.serverTab;

  Line 2558:     if (serverTab) browserHost.setCaptureDrawn(serverTab, drawn);

  Line 2563:   const hideDestroyedGuest = Effect.fnUntraced(function* (webContentsId: number) {

  Line 2565:       if (tab.webContentsId === webContentsId && tab.serverTab) {

  Line 2566:         browserHost.setShown(tab.serverTab, false);

  Line 2567:         browserHost.setCaptureDrawn(tab.serverTab, false);

  Line 3411:         candidate.serverTab?.threadId === pointer.key.threadId &&

  Line 3412:         candidate.serverTab.tabId === pointer.key.tabId,

  Line 3445:           candidate.serverTab?.threadId === painting.key.threadId &&

  Line 3446:           candidate.serverTab.tabId === painting.key.tabId,

```

## Turn 4

Thinking:

```
I'm tracing how the server tab state gets set at creation and that drawn gets reported early when config is still pending. Then I'm checking whether captures firing as soon as the webview mounts and the guest attaches could cause a problem, since the first frame is already drawn at full detail.

I'm still weighing whether a fresh guest could paint its first frame at the wrong raster scale, since the transform is set at mount but the scale may only reach the guest over IPC. The server also waits for the first page to load before sending captures, so the real question is whether config usually resolves before that happens. I'll check usePreviewWebviewConfig to see how long it takes.


```

**grep** (completed)

```json
{
  "pattern": "export function usePreviewWebviewConfig",
  "path": "apps/web/src",
  "literal": true
}
```

Output:

```
Found 1 matches
/work/apps/web/src/browser/previewWebviewConfigState.ts:
  Line 88: export function usePreviewWebviewConfig(

```

## Turn 5

**read** (completed)

```json
{
  "path": "apps/web/src/browser/previewWebviewConfigState.ts"
}
```

Output:

```
Read file apps/web/src/browser/previewWebviewConfigState.ts, lines 1-94
1: import { useAtomValue } from "@effect/atom-react";
2: import type {
3:   DesktopPreviewBridge,
4:   DesktopPreviewWebviewConfig,
5:   EnvironmentId,
6: } from "@t3tools/contracts";
7: import * as Effect from "effect/Effect";
8: import * as Schema from "effect/Schema";
9: import { AsyncResult, Atom } from "effect/reactivity";
10: 
11: import { previewBridge } from "~/components/preview/previewBridge";
12: 
13: const PREVIEW_CONFIG_STALE_TIME_MS = 5 * 60_000;
14: const PREVIEW_CONFIG_IDLE_TTL_MS = 10 * 60_000;
15: 
16: export class PreviewWebviewBridgeUnavailableError extends Schema.TaggedError<PreviewWebviewBridgeUnavailableError>()(
17:   "PreviewWebviewBridgeUnavailableError",
18:   { environmentId: Schema.String },
19: ) {
20:   override get message(): string {
21:     return `Desktop preview configuration is unavailable for environment "${this.environmentId}".`;
22:   }
23: }
24: 
25: export class PreviewWebviewConfigLoadError extends Schema.TaggedError<PreviewWebviewConfigLoadError>()(
26:   "PreviewWebviewConfigLoadError",
27:   {
28:     environmentId: Schema.String,
29:     cause: Schema.Defect(),
30:   },
31: ) {
32:   override get message(): string {
33:     return `Failed to load desktop preview configuration for environment "${this.environmentId}".`;
34:   }
35: }
36: 
37: export const PreviewWebviewConfigError = Schema.Union([
38:   PreviewWebviewBridgeUnavailableError,
39:   PreviewWebviewConfigLoadError,
40: ]);
41: export type PreviewWebviewConfigError = typeof PreviewWebviewConfigError.Type;
42: 
43: type PreviewConfigBridge = Pick<DesktopPreviewBridge, "getPreviewConfig">;
44: 
45: const loadPreviewWebviewConfig = (
46:   environmentId: EnvironmentId,
47:   profileId?: string,
48:   bridge: PreviewConfigBridge | null = previewBridge,
49: ): Effect.Effect<DesktopPreviewWebviewConfig, PreviewWebviewConfigError> => {
50:   if (bridge === null) {
51:     return Effect.fail(new PreviewWebviewBridgeUnavailableError({ environmentId }));
52:   }
53: 
54:   return Effect.tryPromise({
55:     try: () => bridge.getPreviewConfig(environmentId, profileId),
56:     catch: (cause) => new PreviewWebviewConfigLoadError({ environmentId, cause }),
57:   });
58: };
59: 
60: // Atom.family needs a primitive key; keep profile last so delimiter-containing ids round-trip.
61: const CONFIG_KEY_DELIMITER = "\u0000";
62: 
63: const configKey = (environmentId: EnvironmentId, profileId: string | undefined): string =>
64:   `${environmentId}${CONFIG_KEY_DELIMITER}${profileId ?? ""}`;
65: 
66: const parseConfigKey = (key: string): { environmentId: EnvironmentId; profileId?: string } => {
67:   const delimiter = key.indexOf(CONFIG_KEY_DELIMITER);
68:   const environmentId = (delimiter === -1 ? key : key.slice(0, delimiter)) as EnvironmentId;
69:   const profileId = delimiter === -1 ? "" : key.slice(delimiter + CONFIG_KEY_DELIMITER.length);
70:   return {
71:     environmentId,
72:     ...(profileId === "" ? {} : { profileId }),
73:   };
74: };
75: 
76: const previewWebviewConfigAtom = Atom.family((key: string) => {
77:   const { environmentId, profileId } = parseConfigKey(key);
78:   return Atom.make(loadPreviewWebviewConfig(environmentId, profileId)).pipe(
79:     Atom.swr({
80:       staleTime: PREVIEW_CONFIG_STALE_TIME_MS,
81:       revalidateOnMount: true,
82:     }),
83:     Atom.setIdleTTL(PREVIEW_CONFIG_IDLE_TTL_MS),
84:     Atom.withLabel(`preview:webview-config:${key}`),
85:   );
86: });
87: 
88: export function usePreviewWebviewConfig(
89:   environmentId: EnvironmentId,
90:   profileId?: string,
91: ): DesktopPreviewWebviewConfig | null {
92:   const result = useAtomValue(previewWebviewConfigAtom(configKey(environmentId, profileId)));
93:   return AsyncResult.getOrElse(result, () => null);
94: }
```

## Turn 6

Thinking:

```
I'm checking the timing: the config IPC fetch might take a bit on first load, and two animation frames come to about 33ms, with IPC probably similar. After that the webview mounts and the guest page starts loading, and the server only sends commands once that first page has loaded. Since the transform is already set at mount, I'm wondering whether the guest has rastered at full detail by the time the page is ready, or whether the raster scale propagates quickly enough to matter.

The config case seems equivalent to the normal mount case: the guest always renders under the full-detail transform, so there's no blurred frame to capture, and the drawn report before attach is already accepted by the design. I'd call the hypothesis refuted, or at most plausible.

The default compositing scale is 1.0, which already counts as full detail, so a fresh guest should never paint blurred. The blur only appears once the embedder sends a scale below 1. That makes the config-pending mount the same as a normal mount: the webview starts with the full-detail transform, so there is no low-detail frame to capture, and I'll mark this case as refuted, not just unlikely.

I'm moving on to the crash recovery candidate: when the guest is destroyed, the captured-drawn flag gets cleared, and remounting doesn't re-run the effect that sets it back. That would leave every later screenshot waiting out the one-second fallback, which is a latency cost rather than a wrong image, so I'm weighing whether it counts as a real defect.

I'm treating the crash-recovery path as a real defect, since the captured-drawn flag is cleared on destroy and never restored on remount, which would leave every screenshot for that tab waiting out the one-second fallback. Before I settle that, I want to check the code around line 2010 to see exactly when hideDestroyedGuest fires.


```

**read** (completed)

```json
{
  "path": "apps/desktop/src/preview/Manager.ts",
  "offset": 1980,
  "limit": 40
}
```

Output:

```
Read file apps/desktop/src/preview/Manager.ts, lines 1980-2019
1980:   const registerWebview = Effect.fn("PreviewManager.registerWebview")(function* (
1981:     tabId: string,
1982:     webContentsId: number,
1983:   ) {
1984:     const expectedGeneration = tabLifecycleGenerations.get(tabId);
1985:     return yield* withTabLifecycleLock(
1986:       tabId,
1987:       registerWebviewUnlocked(tabId, webContentsId, expectedGeneration),
1988:     );
1989:   });
1990: 
1991:   // URL tabs can paint before registerWebview; set the background at attach time.
1992:   const prepareWebview = Effect.fn("PreviewManager.prepareWebview")(function* (
1993:     wc: Electron.WebContents,
1994:   ) {
1995:     yield* rendererHistory.register(wc, { surface: "preview" });
1996:     const webContentsId = wc.id;
1997:     wc.on("did-start-navigation", (event) => {
1998:       if (event.isMainFrame && !event.isSameDocument) guestLoadFailures.delete(webContentsId);
1999:     });
2000:     wc.on("did-fail-load", (_event, code, description, validatedUrl, isMainFrame) => {
2001:       if (code === -3 || !isMainFrame) return;
2002:       guestLoadFailures.set(webContentsId, {
2003:         url: validatedUrl || wc.getURL(),
2004:         code,
2005:         description,
2006:       });
2007:     });
2008:     wc.once("destroyed", () => {
2009:       guestLoadFailures.delete(webContentsId);
2010:       runFork(hideDestroyedGuest(webContentsId));
2011:       runFork(detachControlSession(webContentsId));
2012:     });
2013:     yield* ensureControlSession(wc).pipe(
2014:       Effect.catchCause((cause) =>
2015:         Effect.logDebug("Preview webview control session was not opened on attach.", {
2016:           webContentsId,
2017:           cause,
2018:         }),
2019:       ),
[Output truncated. Continue reading with offset: 2020]
```

## Turn 7

Thinking:

```
I'm tracing what happens on a crash: the render process going away doesn't itself destroy the webContents, but remounting the webview with a new key does. That destroy path runs hideDestroyedGuest and sets captureDrawn to false. The new guest re-reports shown on registration but not captureDrawn, and since the effect deps haven't changed, nothing re-reports, so later captures end up waiting a second. I also need to consider the case where the whole window reloads.

Turns out the crash path is real: remounting the webview destroys the old guest, which clears captureDrawn, and the new guest only re-reports shown. So captures wait about a second instead of acknowledging right away. That's a mismatch with what the hideDestroyedGuest comment promises, though the impact is a delay rather than a hang. Candidate 13 still looks plausible, since two embedder rAFs don't guarantee the guest has re-rastered, but whether it triggers depends on Chromium timing.


```

**Results:** one candidate confirmed (14), one plausible (13), and three refuted (10, 11, 12), which all describe the same defect.

- **14, confirmed.** The new "drawn" report never gets sent again after crash recovery replaces the guest.
  - When the old guest's `webContents` is destroyed, `hideDestroyedGuest` clears the flag with `browserHost.setCaptureDrawn(tab.serverTab, false)`. Its comment says "The renderer reports again once a new guest registers."
  - That holds for `shown`, which `register()` re-sends at line 173. It does not hold for the new flag. The report-drawn effect's dependencies are `[clientSettingsHydrated, fullDetail, runtimeTabId, serverDriven]`, with no `webviewGeneration`.
  - So while picture-in-picture, recording or background activity keeps `fullDetail` true, the flag stays cleared. Every later screenshot of that tab waits out the full one-second timeout instead of going on the acknowledgement.

- **13, plausible.** The report fires after two animation frames in the embedder (the host page). Nothing confirms that the guest, which runs in its own process, has re-rastered at the new scale. A slow guest could still be captured from its old, blurry raster. Only the real Chromium/Electron timing can settle this: for example, capturing a heavy page right after turning on picture-in-picture.

- **10, 11, 12, refuted.** The ordering they describe is real: the report can go out while config is still loading and nothing is mounted. But nothing can be captured blurry because of it.
  - The webview mounts with the full-detail transform already in its first style, so no low-detail frame exists.
  - The server only sends commands once the guest is attached and its first page has loaded.
  - With config already cached, the normal mount works the same way: the report goes out two frames after mount, long before the guest loads.

```json
{"verdicts": [{"candidate": 10, "verdict": "refuted", "same_as": null, "reason": "The early report is real, but nothing blurry can be captured: the webview mounts with the full-detail transform already set (`resolveBrowserViewportTransform(layout.viewportScale, fullDetail)`), and the host only sends commands once the guest is attached with its first page up. The normal cached-config mount reports drawn just as early, two frames after mount and before the guest loads."}, {"candidate": 11, "verdict": "refuted", "same_as": 10, "reason": "Same report as candidate 10 (drawn reported before config arrives); refuted for the same reason."}, {"candidate": 12, "verdict": "refuted", "same_as": 10, "reason": "Same report as candidate 10; refuted for the same reason."}, {"candidate": 13, "verdict": "plausible", "file": "apps/web/src/browser/HostedBrowserWebview.tsx", "line": 314, "title": "Two embedder frames do not prove the guest re-rastered at full detail", "body": "The drawn report fires after two requestAnimationFrame callbacks in the embedder (`frame = requestAnimationFrame(() => withDesktopTab(runtimeTabId, () => bridge.setCaptureDrawn(runtimeTabId, true)))`). Nothing checks that the guest renderer, a separate process, has received the new raster scale and produced a frame at it. The host then sends Page.captureScreenshot at once via `drawnTabs.has(keyOf(tab.key)) ? send() : ...`, so a slow guest could still be captured from its old low-resolution raster. Confirming this needs Chromium/Electron timing: for example, capturing a heavy page right after enabling picture-in-picture or recording.", "reason": "The mechanism is real, but whether two embedder frames are enough depends on Chromium's cross-process raster timing."}, {"candidate": 14, "verdict": "confirmed", "file": "apps/web/src/browser/HostedBrowserWebview.tsx", "line": 323, "title": "Drawn flag is never reported again after crash recovery replaces the guest", "body": "Trigger: the guest crashes while fullDetail is true (picture-in-picture, recording or background activity). remountCrashedWebview bumps webviewGeneration and the old webContents is destroyed. Manager's `wc.once(\"destroyed\")` runs hideDestroyedGuest, which calls `browserHost.setCaptureDrawn(tab.serverTab, false)`. Its comment says the renderer reports again once a new guest registers, but register() only re-sends shown (line 173). The report-drawn effect's dependencies are `[clientSettingsHydrated, fullDetail, runtimeTabId, serverDriven]`, with no webviewGeneration, so it never reports drawn for the new guest. Result: every later screenshot of that tab waits the full CAPTURE_DRAW_WAIT (1 second) instead of going out on the acknowledgement, until fullDetail toggles.", "reason": "The PR clears the flag when a guest is destroyed but never sets it again for the replacement guest."}]}
```
