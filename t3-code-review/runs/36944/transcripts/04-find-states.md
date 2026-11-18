# Session 4: find

Model: openai/gpt-6.1-terra (high). Time: 0.8 min. Tokens: 123546 input, 79488 cached, 1337 output.

## Prompt

````markdown
You are one of several reviewers of pull request #36944 in pingdotgg/t3code. Each reviewer has one job. Yours is below under "Your pass". Another reviewer verifies every candidate afterwards, so a wrong candidate costs nothing and a missed bug is the expensive mistake. Return every candidate with a nameable failure scenario, even when you are unsure.

# Pull request

fix(desktop): agent snapshots keep full detail in narrow and mini previews

Cause: Chromium rasters a CSS-scaled <webview> guest at its on-screen scale, so CDP Page.captureScreenshot/screencast (agent preview_snapshot and recordings) copied a low-res raster enlarged to the viewport size. Reproduced in a standalone Electron script (1280x800 guest at scale(0.25), DPR 1, --disable-gpu): 1px stripe contrast 0/255 with scale(), 232/255 with the full-detail matrix3d placement, same 1280x800 size; a style change landing 60ms after the capture was sent still produced a blurred capture, so the host must wait for the client. Fix: (1) HostedBrowserWebview draws the guest with resolveBrowserViewportTransform's matrix3d (x/y columns keep the fitted scale, extra z terms make Chromium's raster scale 1; a preserve-3d wrapper keeps them, the screen drops z so it looks identical to scale()) while the desktop host is painting it for a capture (backgroundActivity), and during picture-in-picture or recording. Normal display still uses scale(). (2) After drawing that placement (two animation frames) the client calls the new bridge method preview.setCaptureDrawn(tabId, true) (contracts, preload, IPC channel, PreviewManager.setCaptureDrawn, DesktopBrowserHost.setCaptureDrawn), and false when it stops; tab close and guest destroy clear it. (3) DesktopBrowserHost holds a screenshot until the client reports drawn, for at most 1 second (Effect.sleep), so a client that cannot draw only delays the capture; an already-drawn tab sends synchronously, keeping CDP command order, and staleness (navigation, released relay) is rechecked after the wait. No new regex or parser. Visible change: only while a capture is pending, recording or picture-in-picture is open; #31568 measured identical panel rendering at 0.6 and slightly harder small-text edges at 0.33. Not verified end to end in the full desktop app after the change; evidence is the standalone Electron experiment plus unit tests.

Fixes pingdotgg/t3code#9872

## Reproduction on main

Commit b68aedfdb7 (origin/main). Ran `T3CODE_DEV_SEED=0 T3CODE_DESKTOP_REMOTE_DEBUGGING_PORT=9333 headless-desktop vp run dev:desktop` (Electron launched with --no-sandbox --disable-gpu via a local, uncommitted launch-flag edit; DPR 1, window 1100x780). Served the issue's test page on localhost:8765, created a project through the welcome flow, opened the Browser panel, loaded the page, used 'Show device toolbar' to set a 1280x800 viewport (guest innerWidth/innerHeight confirmed 1280x800). Captured the guest webview with CDP Page.captureScreenshot (the route the agent preview_snapshot uses for desktop-drawn tabs) in each state: default narrow panel (webview style transform: scale(0.361719)), maximized panel (scale(0.64375)), mini player after closing the panel (scale(0.25)). Reference: maximized panel with a 640x400 viewport (no transform, scale 1). All 1280x800 PNGs are 1280x800. Results: scale 1 has sharp text and every 1px line resolved; 0.64 has readable text but the 1px lines merge into broad bands; 0.36 has blurry, smeared text and irregular lines; 0.25 has unreadable text and the lines collapse into a solid black block. Fully hidden (mini player closed, transform removed) the CDP capture hung and never returned (see #23139). Comparison: https://gh-file-drop-api-prod-mi5fy3sowv63ufte.pinglabs.workers.dev/f/1f4595c1d04a72ec/cmp-all.png

## Evidence

_Being captured: before and after in the real app. This section is filled in before the pull request can merge._

## Tests

Standalone Electron experiment (scratch, not committed): stripe score 0 with scale(0.25) vs 232 with matrix3d; 60ms-late style change still blurred (race confirmed). vp test run apps/desktop src/preview/DesktopBrowserHost.test.ts src/preview/Manager.test.ts src/preview/CdpRelay.test.ts: 127 passed (new case: screenshot waits for the client's drawn report and falls back after 1s; Manager capture test now reports drawn via manager.setCaptureDrawn). vp test run apps/web src/browser/browserViewportLayout.test.ts src/components/preview: 72 passed, and browserViewportLayout.test.ts with the new transform case: 3 passed. vp run check:changed: format, lint, knip, typecheck (37 packages), tests (5 files), react compiler all pass.

## Not in this change

- Screenshot button and annotation crops (Manager.captureScreenshot via capturePage) still capture the scaled raster; PR #9916 targets that path.
- CDP captures of a guest that is fully hidden, or in a minimized or covered window, can hang (#23139); the new 1s wait just falls back to today's behaviour there.
- On displays scaled above 100%, agent screenshots come back smaller than the viewport size (#16690).
- Using the full-detail transform at all times was not done: it would change how the scaled panel looks at strong downscales and raise raster cost.

## Who did the work

- Written by Claude Opus 5.5, in Claude Code
- Reviewed by GPT-6.1 Sol, in Codex, and by Claude Opus 5.5, each on its own
- Proof captured by GPT-6.1 Sol and checked by Claude Opus 5.5

Run by the t3code factory in [T3 Code](https://github.com/pingdotgg/t3code).

# Repository

The working directory is pingdotgg/t3code at commit 92d9624b930ea24282ba898f0408e99865bdc4ad, the head of this pull request. The branch `main` is at b68aedfdb71534bfdfbe55771ef2e686742faa8e, where the pull request starts. The changes to review are `git diff main...HEAD`, shown under "Diff" below. You can read any file, run commands and tests, read the git history and use the web. GitHub and its mirrors are blocked. `rg` (ripgrep) is installed. Dependencies are installed: when a suspicion can be tested, write a few lines under `/tmp/hunt` or a small test beside the code and run it with the repository's test runner, then delete what you added.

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

The folder `.review-history/` has notes on the past of the changed files, from main before 2026-11-09: earlier fixes, the tests that they added, and earlier bot review comments with their outcome. Each note is at the path of its source file plus `.md`. `.review-history/INDEX.md` lists them. Before you finish with a changed file, read its note. Check if this change breaks an earlier fix again or makes the same mistake in new code. Use the test names as edge cases to check. A note is a lead, not a finding: report only what the current code shows.

# Your pass

For every condition the change adds or changes, enumerate the states its inputs can be in and check each: absent, empty, default, repeated, stale, unauthorized, disabled, concurrent, reordered, partially failed. Three principles need a direct question each time they apply. Attribution: when several operations run together and one result is handled afterwards, the handler must know which operation it came from; ask what each possible source does to the handling, and whether a less important failure can hide a more important result. Aggregation: when a value is computed from several items, every decision about those items must use it; a decision that reads one item while a combined value exists is a candidate. Lifetime: state that belongs to one lifetime must start fresh when the next begins; anything kept in a longer-lived scope than the thing it describes is a candidate. Shared or saved state gets one more question: what else reads or writes it, and when?

Go through every changed file before you answer. Do not stop after the first candidate. Test code, mocks and evaluation harnesses are in scope: a mock that behaves differently from the real implementation, or an assertion that cannot fail, is a bug.

# Rules

1. The evaluation is frozen at 2026-11-12T09:25:00+00:00, when this commit was pushed for review.
2. Do not read the review comments, discussion or later commits of pull request #36944, on GitHub or anywhere else.
3. Do not use content created after 2026-11-12T09:25:00+00:00.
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
**Inspecting history and code**
```

**shell** (completed)

```sh
git diff --name-only main...HEAD
```

Output:

```
apps/desktop/src/ipc/channels.ts
apps/desktop/src/ipc/methods/preview.ts
apps/desktop/src/preload.ts
apps/desktop/src/preview/DesktopBrowserHost.test.ts
apps/desktop/src/preview/DesktopBrowserHost.ts
apps/desktop/src/preview/Manager.test.ts
apps/desktop/src/preview/Manager.ts
apps/web/src/browser/HostedBrowserWebview.tsx
apps/web/src/browser/browserViewportLayout.test.ts
apps/web/src/browser/browserViewportLayout.ts
packages/contracts/src/ipc.ts

```

**read** (completed)

```json
{
  "path": ".review-history/INDEX.md"
}
```

Output:

```
Read file .review-history/INDEX.md, lines 1-12
1: # Index
2: 
3: Notes on the files that this pull request changes, from main before 2026-11-09. This pull request is not included. Each note is at the path of its source file plus `.md`.
4: 
5: - apps/web/src/browser/HostedBrowserWebview.tsx.md: 6 past fixes, 0 past bot comments.
6: - apps/desktop/src/preview/DesktopBrowserHost.ts.md: 6 past fixes, 3 past bot comments.
7: - apps/desktop/src/preview/Manager.ts.md: 6 past fixes, 2 past bot comments.
8: - apps/web/src/browser/browserViewportLayout.ts.md: 3 past fixes, 0 past bot comments.
9: - apps/desktop/src/ipc/methods/preview.ts.md: 6 past fixes, 3 past bot comments.
10: - packages/contracts/src/ipc.ts.md: 6 past fixes, 0 past bot comments.
11: - apps/desktop/src/preload.ts.md: 6 past fixes, 0 past bot comments.
12: - apps/desktop/src/ipc/channels.ts.md: 6 past fixes, 0 past bot comments.
```

**read** (completed)

```json
{
  "path": "apps/web/src/browser/HostedBrowserWebview.tsx"
}
```

Output:

```
Read file apps/web/src/browser/HostedBrowserWebview.tsx, lines 1-442
1: import type {
2:   DesktopPreviewColorScheme,
3:   PreviewViewportSetting,
4:   ScopedThreadRef,
5: } from "@t3tools/contracts";
6: import { useShallow } from "zustand/react/shallow";
7: import { useEffect, useEffectEvent, useRef, useState } from "react";
8: 
9: import { previewBridge } from "~/components/preview/previewBridge";
10: import {
11:   preventThumbButtonFocus,
12:   takeThumbButtonNavigation,
13: } from "~/components/preview/thumbButtons";
14: import { usePreviewBridge } from "~/components/preview/usePreviewBridge";
15: import { useClientSettingsHydrated } from "~/hooks/useSettings";
16: import { cn, isMacPlatform } from "~/lib/utils";
17: 
18: import { resolveBrowserSurfacePanelRect, useBrowserSurfaceStore } from "./browserSurfaceStore";
19: import { useActiveBrowserRecordingTabIds } from "./browserRecording";
20: import {
21:   browserViewportSettingKey,
22:   resolveBrowserViewportLayout,
23:   resolveBrowserViewportTransform,
24:   resolveFittedBrowserViewport,
25: } from "./browserViewportLayout";
26: import { BrowserDeviceToolbar } from "./BrowserDeviceToolbar";
27: import { BrowserViewportResizeHandles } from "./BrowserViewportResizeHandles";
28: import { acquireDesktopTab, type AcquiredDesktopTab, withDesktopTab } from "./desktopTabLifetime";
29: import { resolveHostedBrowserWebviewWrapperStyle } from "./hostedBrowserWebviewStyle";
30: import { usePreviewWebviewConfig } from "./previewWebviewConfigState";
31: import { useBrowserLayoutZoomFactor } from "./useBrowserLayoutZoomFactor";
32: import { useBrowserViewportResize } from "./useBrowserViewportResize";
33: import {
34:   INITIAL_WEBVIEW_CRASH_RECOVERY_STATE,
35:   planWebviewCrashRecovery,
36:   type WebviewCrashRecoveryState,
37: } from "./webviewCrashRecovery";
38: 
39: interface ElectronWebview extends HTMLElement {
40:   src: string;
41:   partition: string;
42:   preload?: string;
43:   webpreferences?: string;
44:   getWebContentsId: () => number;
45:   executeJavaScript: (code: string, userGesture?: boolean) => Promise<unknown>;
46: }
47: 
48: declare global {
49:   interface HTMLElementTagNameMap {
50:     webview: ElectronWebview;
51:   }
52: }
53: 
54: export function HostedBrowserWebview(props: {
55:   readonly threadRef: ScopedThreadRef;
56:   readonly tabId: string;
57:   readonly runtimeTabId: string;
58:   readonly initialUrl: string | null;
59:   readonly viewport: PreviewViewportSetting;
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
96:         fit
… (17015 more characters in traces.json.gz)
```

**read** (completed)

```json
{
  "path": "apps/desktop/src/preview/DesktopBrowserHost.ts"
}
```

Output:

```
Read file apps/desktop/src/preview/DesktopBrowserHost.ts, lines 1-654
1: // @effect-diagnostics nodeBuiltinImport:off - Names download files on the shared disk.
2: /** The manager owns the single debugger attachment; the relay shares it. */
3: import {
4:   DesktopBrowserCommand,
5:   DesktopBrowserEvent,
6:   type DesktopBrowserEvent as DesktopBrowserEventType,
7:   type PreviewAutomationLoadError,
8: } from "@t3tools/contracts";
9: import * as Context from "effect/Context";
10: import * as NodePath from "node:path";
11: import * as Effect from "effect/Effect";
12: import * as Fiber from "effect/Fiber";
13: import * as Layer from "effect/Layer";
14: import * as Option from "effect/Option";
15: import * as PubSub from "effect/PubSub";
16: import * as Schema from "effect/Schema";
17: import * as Stream from "effect/Stream";
18: 
19: import { createCdpRelayConnection, type CdpRelayConnection } from "./CdpRelay.ts";
20: import { sendPageCommand } from "./GuestInput.ts";
21: 
22: const encodeEvent = Schema.encodeSync(Schema.fromJsonString(DesktopBrowserEvent));
23: const decodeCommand = Schema.decodeUnknownOption(Schema.fromJsonString(DesktopBrowserCommand));
24: const lineEncoder = new TextEncoder();
25: const AGENT_INPUT_COMMAND =
26:   /"method":"(?:Input\.|Page\.navigate"|Runtime\.(?:evaluate|callFunctionOn)")/;
27: /** The same commands as above, by method, for the relay's sends. */
28: const AGENT_INPUT_METHOD = /^(?:Input\.|Page\.navigate$|Runtime\.(?:evaluate|callFunctionOn)$)/;
29: const AGENT_DOWNLOAD_WINDOW_MS = 5_000;
30: const FOCUS_IDLE = "5 seconds";
31: /** How long a screenshot waits for the client to draw its guest at full detail. */
32: const CAPTURE_DRAW_WAIT = "1 second";
33: /** Well inside the server's 10 s DESKTOP_ATTACH_TIMEOUT, for a first page that never reports it is up. */
34: const FIRST_PAGE_TIMEOUT = "5 seconds";
35: const ERR_ABORTED = -3;
36: 
37: export interface DesktopBrowserTabKey {
38:   readonly threadId: string;
39:   readonly tabId: string;
40: }
41: 
42: export interface DesktopBrowserTabDebugger {
43:   readonly webContents: Electron.WebContents;
44:   readonly debugger: Electron.Debugger;
45: }
46: 
47: const keyOf = ({ threadId, tabId }: DesktopBrowserTabKey) => `${threadId}\u0000${tabId}`;
48: 
49: interface AttachedTab {
50:   readonly key: DesktopBrowserTabKey;
51:   readonly debuggee: DesktopBrowserTabDebugger;
52:   relay: CdpRelayConnection | null;
53:   screenshotTurn: object | null;
54:   /** Each keeps the guest painting while whoever queued it still waits, and focused while `held`. */
55:   readonly waitingScreenshots: Array<{
56:     readonly start: () => void;
57:     readonly live: () => boolean;
58:     held: boolean;
59:   }>;
60:   downloadDirectory: string | null;
61:   pendingDownloadGuid: string | null;
62:   agentInputAt: number;
63:   focusEmulated: boolean;
64:   focusChange: Promise<void> | null;
65:   focusUses: number;
66:   /** Each pending command, by the extra session waiting on it; the main connection's have none. */
67:   readonly focusPending: Map<object, string | undefined>;
68:   /** Screenshots Chromium was sent and has not answered; each keeps its wake lock until then. */
69:   readonly capturing: Set<object>;
70:   /** Whether the client keeps the guest painting, as published on `painting`. */
71:   painting: boolean;
72:   /**
73:    * Driven by the agent since its thread's last turn ended or the guest last throttled. A
74:    * turn's start can reach us after its first command, so this holds focus once it does.
75:    */
76:   agentUsed: boolean;
77:   focusReleasing: boolean;
78:   /** The sessions streaming the guest; one stopping leaves the others' screencasts running. */
79:   readonly screencasts: Set<string | undefined>;
80:   readonly onMessage: (
81:     event: Electron.Event,
82:     method: string,
83:     params: unknown,
84:     sessionId: string,
85:   ) => void;
86:   readonly onNewDocument: () => void;
87:   /** Stops waiting for the
… (25098 more characters in traces.json.gz)
```

## Turn 2

Thinking:

```
**Reading all notes**
```

**shell** (completed)

```sh
for f in .review-history/apps/web/src/browser/HostedBrowserWebview.tsx.md .review-history/apps/desktop/src/preview/DesktopBrowserHost.ts.md .review-history/apps/desktop/src/preview/Manager.ts.md .review-history/apps/web/src/browser/browserViewportLayout.ts.md .review-history/apps/desktop/src/ipc/methods/preview.ts.md .review-history/packages/contracts/src/ipc.ts.md .review-history/apps/desktop/src/preload.ts.md .review-history/apps/desktop/src/ipc/channels.ts.md; do cat "$f"; done
```

Output:

```
# apps/web/src/browser/HostedBrowserWebview.tsx

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-11-05. Idle agent tabs free a slot when the server's 32-tab browser limit is full. Tests: "re-sends shown to a backend that starts later and when a tab attaches again", "replays an explicit hidden report before announcing another tab", "protects unknown desktop visibility until an explicit hidden report arrives", "a full server takes back the slot of the longest idle agent tab nobody views".
- 2026-10-26. Browser viewport resizes work without an open preview panel. Tests: "reports each environment once per config and input", "reports every target again when the profile settings change", "reports an environment again once it becomes operable again", "resizes a tab that no preview panel is showing".
- 2026-10-19. Preview viewports keep their size when the main window is zoomed. Tests: "keeps fixed viewports sized in guest pixels across host zoom and fitted surfaces", "preserves preview scaling with an older bridge or no desktop bridge".
- 2026-09-24. Appearance classes use theme tokens and scale values.
- 2026-09-22. Close menus when clicking into the browser tab.
- 2026-09-03. Keep agent browser preview visible. Tests: "keeps the requested layer with the active surface lease", "only hides the duplicate while the same browser is rendered in the panel", "distinguishes an explicit background request from a disabled preference", "records floating-preview intent whenever an agent uses the tab".
# apps/desktop/src/preview/DesktopBrowserHost.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-11-05. Idle agent tabs free a slot when the server's 32-tab browser limit is full. Tests: "re-sends shown to a backend that starts later and when a tab attaches again", "replays an explicit hidden report before announcing another tab", "protects unknown desktop visibility until an explicit hidden report arrives", "a full server takes back the slot of the longest idle agent tab nobody views".
- 2026-11-01. Keep preview download settings out of app exports. Tests: "captures preview downloads without changing the default browser context", "keeps denial scoped to the preview and restores Electron", "does not publish download events when the connection has disabled them".
- 2026-11-01. Preserve host focus on preview pointer presses.
- 2026-10-30. Oversized preview events no longer take down the app. Tests: "fails only an oversized reply and still returns a large screenshot", "detaches only the tab whose CDP event is too large to relay".
- 2026-10-25. Hidden preview tabs throttle instead of running at full speed. Tests: "acknowledges Playwright", "emulates focus while the server drives a guest, then lets a hidden one throttle", "keeps a guest focused while a command it is running is still pending", "lets a guest throttle once Chromium can no longer answer its pending command".
- 2026-10-23. Reduce app crashes when a preview tab's renderer dies during agent screenshots. Tests: "sends a page one screenshot at a time", "stops waiting on a screenshot the page navigated away from", "drops screenshots a released relay left waiting".

Past bot comments:
- Lines changed later. High. After an oversized event, newly created iframe and worker targets remain paused, so page activity that depends on them hangs.
- Lines changed later. Medium. A screenshot whose session detaches while `tab.focusChange` is pending is still sent; `dropSessionHolds` has already removed its painting hold, so an unanswered capture can keep `screenshotTurn` occupied and block later screenshots. Reply: Owner liveness now sits in the screenshot's `live` predicate, and `forward` checks it right before send, after any pending foc
… (11396 more characters in traces.json.gz)
```

## Turn 3

Thinking:

```
**Inspecting initial frames**
```

I’m checking the new draw acknowledgment against tab replacement, capture ordering, and recording lifetimes, including the earlier fixes noted for these files.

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
  "pattern": "setCaptureDrawn|hideDestroyedGuest|registerWebview|painting",
  "path": "apps/desktop/src/preview/Manager.ts"
}
```

Output:

```
Found 30 matches
/work/apps/desktop/src/preview/Manager.ts:
  Line 608:   // A guest can fail its first load before registerWebview installs its tab listeners.

  Line 1782:       browserHost.setCaptureDrawn(closedTab.serverTab, undefined);

  Line 1830:   const registerWebviewUnlocked = Effect.fn("PreviewManager.registerWebviewUnlocked")(function* (

  Line 1860:       yield* attempt({ operation: "registerWebview.sendTheme", tabId, webContentsId }, () => {

  Line 1891:     yield* attempt({ operation: "registerWebview.restoreZoomFactor", tabId, webContentsId }, () =>

  Line 1895:     yield* attempt({ operation: "registerWebview.restoreAudioMuted", tabId, webContentsId }, () =>

  Line 1900:       { operation: "registerWebview.readAudible", tabId, webContentsId },

  Line 1961:     yield* attempt({ operation: "registerWebview.sendTheme", tabId, webContentsId }, () => {

  Line 1973:         attemptPromise({ operation: "registerWebview.loadPendingUrl", tabId, webContentsId }, () =>

  Line 1980:   const registerWebview = Effect.fn("PreviewManager.registerWebview")(function* (

  Line 1987:       registerWebviewUnlocked(tabId, webContentsId, expectedGeneration),

  Line 1991:   // URL tabs can paint before registerWebview; set the background at attach time.

  Line 2010:       runFork(hideDestroyedGuest(webContentsId));

  Line 2540:     // registerWebview may swap guests during the update; apply to the current one.

  Line 2553:   const setCaptureDrawn = Effect.fn("PreviewManager.setCaptureDrawn")(function* (

  Line 2558:     if (serverTab) browserHost.setCaptureDrawn(serverTab, drawn);

  Line 2563:   const hideDestroyedGuest = Effect.fnUntraced(function* (webContentsId: number) {

  Line 2567:         browserHost.setCaptureDrawn(tab.serverTab, false);

  Line 3439:     function* (painting: {

  Line 3445:           candidate.serverTab?.threadId === painting.key.threadId &&

  Line 3446:           candidate.serverTab.tabId === painting.key.tabId,

  Line 3448:       if (tab && tab.capturing !== painting.active) {

  Line 3449:         yield* update(tab.tabId, { capturing: painting.active });

  Line 3462:         browserHost.painting.pipe(Stream.runForEach(updateServerTabCapturing), listen),

  Line 3537:     registerWebview,

  Line 3547:     setCaptureDrawn,

  Line 3730:     readonly registerWebview: (

  Line 3763:     readonly setCaptureDrawn: (tabId: string, drawn: boolean) => Effect.Effect<void>;

  Line 3908:     registerWebview: operations.registerWebview,

  Line 3925:     setCaptureDrawn: operations.setCaptureDrawn,

```

**grep** (completed)

```json
{
  "pattern": "startScreencast|recordingActive|acquireBrowserSurface",
  "path": "apps/web/src/browser"
}
```

Output:

```
Found 25 matches
/work/apps/web/src/browser/browserSurfaceStore.ts:
  Line 207: export const acquireBrowserSurfaceActivity = (tabId: string): (() => void) =>

  Line 210: export function acquireBrowserSurface(


/work/apps/web/src/browser/browserRecording.ts:
  Line 16: import { acquireBrowserSurfaceActivity } from "./browserSurfaceStore";

  Line 533:   const releaseSurfaceActivity = acquireBrowserSurfaceActivity(tabId);

  Line 582:         await bridge.recording.startScreencast(tabId);


/work/apps/web/src/browser/BrowserSurfaceSlot.tsx:
  Line 3: import { acquireBrowserSurface } from "./browserSurfaceStore";

  Line 29:     let lease = acquireBrowserSurface(tabId, fitSourceContent);

  Line 46:         lease = acquireBrowserSurface(tabId, fitSourceContent);


/work/apps/web/src/browser/browserRecording.test.ts:
  Line 17:   startScreencast,

  Line 40:     startScreencast: vi.fn<DesktopPreviewBridge["recording"]["startScreencast"]>(async (_tabId) => {

  Line 55:           startScreencast: async (tabId: string) => {

  Line 56:             const result = await startScreencast(tabId);

  Line 227:     expect(startScreencast).toHaveBeenCalledTimes(2);

  Line 250:     expect(startScreencast).toHaveBeenCalledWith(runtimeTabId);

  Line 261:     expect(startScreencast).toHaveBeenCalledTimes(1);


/work/apps/web/src/browser/browserSurfaceStore.test.ts:
  Line 4:   acquireBrowserSurface,

  Line 5:   acquireBrowserSurfaceActivity,

  Line 15:     const first = acquireBrowserSurfaceActivity("background-browser");

  Line 16:     const second = acquireBrowserSurfaceActivity("background-browser");

  Line 40:     const fittedLease = acquireBrowserSurface(tabId, true);

  Line 58:     const staleLease = acquireBrowserSurface(tabId);

  Line 61:     const liveLease = acquireBrowserSurface(tabId);


/work/apps/web/src/browser/HostedBrowserWebview.tsx:
  Line 107:   const recordingActive = useActiveBrowserRecordingTabIds().has(runtimeTabId);

  Line 309:   const fullDetail = backgroundActivity || pictureInPicture || recordingActive;

  Line 333:   const renderingActive = active || backgroundActivity || pictureInPicture || recordingActive;

```

**read** (completed)

```json
{
  "path": "apps/web/src/browser/hostedBrowserWebviewStyle.ts"
}
```

Output:

```
Read file apps/web/src/browser/hostedBrowserWebviewStyle.ts, lines 1-73
1: import type { BrowserSurfaceRect } from "./browserSurfaceStore";
2: 
3: export interface HostedBrowserWebviewSize {
4:   readonly width: number;
5:   readonly height: number;
6: }
7: 
8: export interface HostedBrowserWebviewWrapperStyle {
9:   readonly left: number;
10:   readonly top: number;
11:   readonly width: number;
12:   readonly height: number;
13:   readonly zIndex: number;
14:   readonly pointerEvents: "auto" | "none";
15:   readonly borderRadius?: number;
16:   readonly visibility?: "hidden" | "visible";
17: }
18: 
19: const HIDDEN_BROWSER_WEBVIEW_OFFSET = -100_000;
20: 
21: export function resolveHostedBrowserWebviewWrapperStyle(input: {
22:   readonly active: boolean;
23:   readonly renderingActive: boolean;
24:   readonly keepPaintableWhenInactive?: boolean;
25:   readonly cornerRadius?: number;
26:   readonly zIndex?: number;
27:   readonly rect: BrowserSurfaceRect | null;
28:   readonly hiddenSize: HostedBrowserWebviewSize;
29: }): HostedBrowserWebviewWrapperStyle {
30:   const {
31:     active,
32:     cornerRadius = 0,
33:     hiddenSize,
34:     keepPaintableWhenInactive = false,
35:     rect,
36:     renderingActive,
37:     zIndex = 30,
38:   } = input;
39:   if (active && rect) {
40:     return {
41:       left: rect.x,
42:       top: rect.y,
43:       width: rect.width,
44:       height: rect.height,
45:       zIndex,
46:       pointerEvents: "auto",
47:       ...(cornerRadius > 0 ? { borderRadius: cornerRadius } : {}),
48:     };
49:   }
50: 
51:   if (renderingActive) {
52:     // Electron stops compositing offscreen guests; keep capture-active guests inside the viewport behind the app.
53:     return {
54:       left: 0,
55:       top: 0,
56:       width: hiddenSize.width,
57:       height: hiddenSize.height,
58:       zIndex: -1,
59:       pointerEvents: "none",
60:       visibility: "visible",
61:     };
62:   }
63: 
64:   return {
65:     left: HIDDEN_BROWSER_WEBVIEW_OFFSET,
66:     top: HIDDEN_BROWSER_WEBVIEW_OFFSET,
67:     width: hiddenSize.width,
68:     height: hiddenSize.height,
69:     zIndex: -1,
70:     pointerEvents: "none",
71:     visibility: keepPaintableWhenInactive ? "visible" : "hidden",
72:   };
73: }
```

## Turn 4

Thinking:

```
**Checking recording and PiP**
```

**read** (completed)

```json
{
  "path": "apps/web/src/browser/browserRecording.ts",
  "offset": 510,
  "limit": 105
}
```

Output:

```
Read file apps/web/src/browser/browserRecording.ts, lines 510-614
510:     if (activeRecording.lifecycle.phase === "recording") {
511:       return activeRecording.startedAt;
512:     }
513:     throw new BrowserRecordingConflictError({
514:       requestedTabId: tabId,
515:       activeTabId: activeRecording.tabId,
516:     });
517:   }
518:   const activeLogicalRecording =
519:     threadRef === null ? null : findActiveBrowserRecordingRuntimeTabId(threadRef, serverTabId);
520:   if (activeLogicalRecording !== null) {
521:     throw new BrowserRecordingConflictError({
522:       requestedTabId: tabId,
523:       activeTabId: activeLogicalRecording,
524:     });
525:   }
526:   const startedAt = new Date().toISOString();
527:   const chunks: Blob[] = [];
528:   let settleStartup: (() => void) | undefined;
529:   const startupSettled = new Promise<void>((resolve) => {
530:     settleStartup = resolve;
531:   });
532:   const startingLifecycle = makeStartingBrowserRecordingLifecycle();
533:   const releaseSurfaceActivity = acquireBrowserSurfaceActivity(tabId);
534:   const recording: ActiveRecording = {
535:     tabId,
536:     serverTabId,
537:     threadRef,
538:     chunks,
539:     startedAt,
540:     startupSettled,
541:     releaseSurfaceActivity,
542:     stream: null,
543:     recorder: null,
544:     compositor: null,
545:     lifecycle: startingLifecycle,
546:   };
547:   activeRecordings.set(tabId, recording);
548:   publishActiveRecordingTabIds();
549:   try {
550:     await ensureClientSettingsHydrated().catch((cause: unknown) => {
551:       clearActiveRecording(recording);
552:       throw cause;
553:     });
554:     const settings = getClientSettings();
555:     const frameRate = settings.browserRecordingFrameRate;
556:     await waitForBrowserRecordingPaint();
557:     const throwIfStartupCancelled = async (): Promise<void> => {
558:       if (activeRecordings.get(tabId) === recording) return;
559:       try {
560:         await bridge.recording.stopScreencast(tabId);
561:       } catch (cause) {
562:         throw recordingStartupCancelledError(
563:           recording,
564:           new AggregateError(
565:             [new Error(`Browser recording startup was cancelled for tab ${tabId}.`), cause],
566:             `Browser recording startup cancellation failed for tab ${tabId}.`,
567:             { cause },
568:           ),
569:         );
570:       }
571:       throw recordingStartupCancelledError(recording);
572:     };
573:     // Electron grants one display-media request at a time; serialize handoff, not recording.
574:     const grant = queueDisplayMediaGrant(async () => {
575:       if (startingLifecycle.cancelledBeforeGrant) {
576:         throw new BrowserRecordingStartCancelledError({ tabId });
577:       }
578:       startingLifecycle.grantStarted = true;
579:       await throwIfStartupCancelled();
580:       const capture = prepareTabMediaCapture(tabId, frameRate);
581:       try {
582:         await bridge.recording.startScreencast(tabId);
583:       } catch (cause) {
584:         capture.cancel();
585:         if (!isRecordingStarting(recording)) {
586:           throw recordingStartupCancelledError(recording, cause);
587:         }
588:         clearActiveRecording(recording);
589:         throw new BrowserRecordingOperationError({
590:           operation: "start-screencast",
591:           tabId,
592:           cause,
593:         });
594:       }
595:       try {
596:         await throwIfStartupCancelled();
597:       } catch (cause) {
598:         capture.cancel();
599:         throw cause;
600:       }
601:       try {
602:         recording.stream = await captureTabMediaStreamWithTimeout(tabId, capture.capturePromise);
603:         return recording.stream;
604:       } catch (cause) {
605:         const cleanupCause = await cleanupFailedRecordingStart(bridge, recording);
606:         if (isBrowserRecordingCaptureTimeoutError(cause) && cleanupCause === undefined) throw cause;
607:    
… (353 more characters in traces.json.gz)
```

**read** (completed)

```json
{
  "path": "apps/desktop/src/preview/Manager.ts",
  "offset": 1820,
  "limit": 190
}
```

Output:

```
Read file apps/desktop/src/preview/Manager.ts, lines 1820-2009
1820:         Ref.update(closingTabIdsRef, (closingTabIds) => {
1821:           if (!closingTabIds.has(tabId)) return closingTabIds;
1822:           const next = new Set(closingTabIds);
1823:           next.delete(tabId);
1824:           return next;
1825:         }),
1826:       ),
1827:     );
1828:   });
1829: 
1830:   const registerWebviewUnlocked = Effect.fn("PreviewManager.registerWebviewUnlocked")(function* (
1831:     tabId: string,
1832:     webContentsId: number,
1833:     expectedGeneration: number | undefined,
1834:   ) {
1835:     const tab = (yield* SynchronizedRef.get(tabsRef)).get(tabId);
1836:     if (
1837:       !tab ||
1838:       tabLifecycleGenerations.get(tabId) !== expectedGeneration ||
1839:       (yield* Ref.get(closingTabIdsRef)).has(tabId)
1840:     ) {
1841:       return yield* new PreviewTabNotFoundError({ tabId });
1842:     }
1843:     const wc = webContents.fromId(webContentsId);
1844:     const mainWindow = yield* Ref.get(mainWindowRef);
1845:     if (
1846:       !wc ||
1847:       wc.isDestroyed() ||
1848:       wc.getType() !== "webview" ||
1849:       (Option.isSome(mainWindow) && wc.hostWebContents !== mainWindow.value.webContents)
1850:     ) {
1851:       return yield* new PreviewWebContentsNotFoundError({ tabId, webContentsId });
1852:     }
1853:     yield* rendererHistory.register(wc, { surface: "preview", tabId });
1854:     const attached = yield* Ref.get(attachedRef);
1855:     const annotationTheme = yield* Ref.get(annotationThemeRef);
1856:     const currentAttachment = attached.get(webContentsId);
1857:     yield* keepFrameCaptureWebContentsUnthrottled(tabId, wc);
1858:     if (tab.webContentsId === webContentsId && currentAttachment?.webContents === wc) {
1859:       yield* assertTabZoom(tabId);
1860:       yield* attempt({ operation: "registerWebview.sendTheme", tabId, webContentsId }, () => {
1861:         wc.send(ANNOTATION_THEME_CHANNEL, annotationTheme);
1862:         wc.send(ANNOTATION_SEND_ENABLED_CHANNEL, annotationSendEnabled.get(tabId) === true);
1863:       });
1864:       return;
1865:     }
1866:     const replacedWebContentsId =
1867:       tab.webContentsId != null &&
1868:       (tab.webContentsId !== webContentsId || currentAttachment?.webContents !== wc)
1869:         ? tab.webContentsId
1870:         : null;
1871:     if (replacedWebContentsId !== null) {
1872:       clearPendingRecording(tabId);
1873:       yield* Effect.all(
1874:         [
1875:           detachControlSession(replacedWebContentsId),
1876:           detachListeners(replacedWebContentsId),
1877:           cancelPickElement(tabId),
1878:         ],
1879:         { concurrency: 3, discard: true },
1880:       );
1881:     }
1882:     const currentTab = (yield* SynchronizedRef.get(tabsRef)).get(tabId);
1883:     if (
1884:       !currentTab ||
1885:       tabLifecycleGenerations.get(tabId) !== expectedGeneration ||
1886:       (yield* Ref.get(closingTabIdsRef)).has(tabId)
1887:     ) {
1888:       return yield* new PreviewTabNotFoundError({ tabId });
1889:     }
1890:     // Restore the tab's zoom before publishing the guest so it never paints at inherited app zoom.
1891:     yield* attempt({ operation: "registerWebview.restoreZoomFactor", tabId, webContentsId }, () =>
1892:       wc.setZoomFactor(currentTab.zoomFactor),
1893:     );
1894:     // Replacement guests start unmuted; restore mute before publishing them.
1895:     yield* attempt({ operation: "registerWebview.restoreAudioMuted", tabId, webContentsId }, () =>
1896:       wc.setAudioMuted(currentTab.audioMuted),
1897:     );
1898:     yield* attachListeners(tabId, wc);
1899:     const readAudible = attempt(
1900:       { operation: "registerWebview.readAudible", tabId, webContentsId },
1901:       () => wc.isCurrentlyAudible(),
1902:     ).pipe(Effect.orElseSucceed(() => false));
1903:     const attachedAudible = yield* readAudible;
1904:     const registeredAt = yield* cu
… (4839 more characters in traces.json.gz)
```

**grep** (completed)

```json
{
  "pattern": "capturing|acquireBrowserSurfaceActivity",
  "path": "apps/web/src/components/preview"
}
```

Output:

```
Found 6 matches
/work/apps/web/src/components/preview/usePreviewBridge.ts:
  Line 11: import { acquireBrowserSurfaceActivity } from "~/browser/browserSurfaceStore";

  Line 32:   const update = (capturing: boolean) => {

  Line 33:     if (capturing && !release) release = acquireBrowserSurfaceActivity(tabId);

  Line 34:     else if (!capturing && release) {

  Line 66:       captureActivity.current?.update(state.capturing);


/work/apps/web/src/components/preview/usePreviewBridge.test.ts:
  Line 27:     capturing: false,

```

**read** (completed)

```json
{
  "path": "apps/web/src/browser/browserViewportLayout.ts",
  "limit": 145
}
```

Output:

```
Read file apps/web/src/browser/browserViewportLayout.ts, lines 1-145
1: import {
2:   PREVIEW_VIEWPORT_MAX_AREA,
3:   PREVIEW_VIEWPORT_MAX_DIMENSION,
4:   PREVIEW_VIEWPORT_MIN_DIMENSION,
5:   type PreviewViewportSetting,
6:   type PreviewViewportSize,
7: } from "@t3tools/contracts";
8: 
9: export interface BrowserViewportLayout {
10:   readonly canvasWidth: number;
11:   readonly canvasHeight: number;
12:   readonly viewportX: number;
13:   readonly viewportY: number;
14:   readonly viewportWidth: number;
15:   readonly viewportHeight: number;
16:   readonly viewportScale: number;
17:   readonly fillsPanel: boolean;
18: }
19: 
20: export const BROWSER_DEVICE_TOOLBAR_HEIGHT = 38;
21: export const BROWSER_VIEWPORT_RESIZE_RAIL_SIZE = 10;
22: 
23: export type BrowserViewportResizeDirection =
24:   | "north"
25:   | "northeast"
26:   | "east"
27:   | "southeast"
28:   | "south"
29:   | "southwest"
30:   | "west"
31:   | "northwest";
32: 
33: export const browserViewportSettingKey = (setting: PreviewViewportSetting): string =>
34:   setting._tag === "fill"
35:     ? "fill"
36:     : `${setting._tag}:${setting.width}:${setting.height}:${setting._tag === "preset" ? setting.presetId : ""}`;
37: 
38: const normalizeZoomFactor = (zoomFactor: number): number =>
39:   Number.isFinite(zoomFactor) && zoomFactor > 0 ? zoomFactor : 1;
40: 
41: // Convert guest CSS pixels to host CSS pixels without changing the guest's page zoom.
42: export const resolveBrowserLayoutZoomFactor = (
43:   previewZoomFactor: number,
44:   windowZoomFactor: number,
45: ): number => normalizeZoomFactor(previewZoomFactor) / normalizeZoomFactor(windowZoomFactor);
46: 
47: export function resolveFittedBrowserViewport(
48:   setting: PreviewViewportSetting,
49:   sourceContent: {
50:     readonly width: number;
51:     readonly height: number;
52:     readonly scale: number;
53:   } | null,
54:   zoomFactor = 1,
55: ): Exclude<PreviewViewportSetting, { readonly _tag: "fill" }> {
56:   if (setting._tag !== "fill") return setting;
57:   const normalizedZoomFactor = normalizeZoomFactor(zoomFactor);
58:   if (sourceContent) {
59:     return {
60:       _tag: "freeform",
61:       width: Math.max(
62:         1,
63:         Math.round(sourceContent.width / sourceContent.scale / normalizedZoomFactor),
64:       ),
65:       height: Math.max(
66:         1,
67:         Math.round(sourceContent.height / sourceContent.scale / normalizedZoomFactor),
68:       ),
69:     };
70:   }
71:   return { _tag: "freeform", width: 1280, height: 800 };
72: }
73: 
74: export function resolveBrowserDeviceViewportArea(container: {
75:   readonly width: number;
76:   readonly height: number;
77: }): PreviewViewportSize {
78:   return {
79:     width: Math.max(1, container.width - BROWSER_VIEWPORT_RESIZE_RAIL_SIZE * 2),
80:     height: Math.max(
81:       1,
82:       container.height - BROWSER_DEVICE_TOOLBAR_HEIGHT - BROWSER_VIEWPORT_RESIZE_RAIL_SIZE,
83:     ),
84:   };
85: }
86: 
87: export function resolveBrowserViewportLayout(
88:   container: { readonly width: number; readonly height: number },
89:   setting: PreviewViewportSetting,
90:   zoomFactor = 1,
91: ): BrowserViewportLayout {
92:   const containerWidth = Math.max(1, Math.round(container.width));
93:   const containerHeight = Math.max(1, Math.round(container.height));
94:   if (setting._tag === "fill") {
95:     return {
96:       canvasWidth: containerWidth,
97:       canvasHeight: containerHeight,
98:       viewportX: 0,
99:       viewportY: 0,
100:       viewportWidth: containerWidth,
101:       viewportHeight: containerHeight,
102:       viewportScale: 1,
103:       fillsPanel: true,
104:     };
105:   }
106:   const normalizedZoomFactor = normalizeZoomFactor(zoomFactor);
107:   const renderedWidth = setting.width * normalizedZoomFactor;
108:   const renderedHeight = setting.height * normalizedZoomFactor;
109:   const viewportScale = Math.min(
110:     1,
111:     containerWidth / renderedWidth,
112:     containerHeight / render
… (1486 more characters in traces.json.gz)
```

## Turn 5

Thinking:

```
**Checking screenshot timing**
```

Thinking:

```
**Checking screencast timing**
```

```json
{"candidates":[{"file":"apps/desktop/src/preview/DesktopBrowserHost.ts","line":292,"title":"A waiting screenshot can be overtaken by later CDP commands","body":"When a tab is not already marked drawn, Page.captureScreenshot is deferred for up to one second, but subsequent non-screenshot commands are forwarded immediately. For example, a screenshot followed by Runtime.evaluate that changes the page can capture the changed page even though the screenshot command arrived first. Previously the screenshot was sent synchronously, and the new fast path preserves ordering only for already-drawn tabs.","sure":5},{"file":"apps/web/src/browser/HostedBrowserWebview.tsx","line":323,"title":"A replacement guest never re-reports its drawn state","body":"If a guest crashes while picture-in-picture or recording keeps fullDetail true, the desktop manager clears its drawn state when the old guest is destroyed. Crash recovery remounts the webview by changing webviewGeneration, but this effect does not depend on that generation and therefore never sends true for the replacement. Subsequent screenshots of that tab unnecessarily wait for the one-second fallback for as long as fullDetail remains true.","sure":5},{"file":"apps/web/src/browser/HostedBrowserWebview.tsx","line":313,"title":"The drawn report can precede the webview's existence","body":"The effect runs when settings are hydrated even if config is still unavailable, although the component returns null without mounting a webview in that state. If picture-in-picture or recording is already active, it can report drawn after two frames with no guest present. Once config arrives this effect does not rerun, so a screenshot immediately after the guest attaches can bypass the wait and capture before the new guest has painted at full detail.","sure":4}]}
```
