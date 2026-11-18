# Session 2: find

Model: openai/gpt-6.1-terra (high). Time: 1.9 min. Tokens: 102926 input, 365056 cached, 2591 output.

## Prompt

````markdown
You are one of several reviewers of pull request #37103 in pingdotgg/t3code. Each reviewer has one job. Yours is below under "Your pass". Another reviewer verifies every candidate afterwards, so a wrong candidate costs nothing and a missed bug is the expensive mistake. Return every candidate with a nameable failure scenario, even when you are unsure.

# Pull request

fix(web): large terminal pastes reach the program intact

Large terminal pastes in web and desktop fail with `[terminal] Schema validation failed`: the browser rejects the entire encoded paste before sending it to the PTY. This was found by the terminal improvement bughunt (GPT 6.1 Sol) and independently confirmed by Claude Opus 5.5 on `d738edf401`.

Split encoded input using the contract's shared UTF-16 chunker, preserving surrogate pairs and bracket framing. Bound outstanding writes, keep surrounding input ordered, and cancel queued payload on shell or surface replacement. Interrupted framing recovery belongs to the terminal and survives view remounts and grant changes; payload is never retried. Mobile imports the same chunker with its existing paste behavior.

## Verification

- `pnpm exec vp run scenarios:prove scripts/scenarios/terminal-large-paste-reaches-program.e2e.ts --base pingdotgg/main --target web`: fails on upstream main `f2c944947d` and passes on `7afa72c76d`. The real browser pastes multiline Unicode into a raw-mode program through the real RPC/server/PTY path; the receiver must match the exact encoded input.
- `pnpm exec vp run check:changed`: passes.
- Focused public-contract tests cover delayed acknowledgements, bounded dispatch, split ordering, real restart projection, lost opening acknowledgement, remount and operate/observe transitions, failure recovery and notices. The new lifecycle cases fail with the corresponding fixes reverted.
- Local cubic found no issues on the first reviewed head; fork repository context was unavailable.

Before:

![Oversized paste rejected in the browser](https://pub-b182a4071edc4521829926b34990540b.r2.dev/files/01d42628-cdf4-4e7a-96a7-9bb9bf64af34/terminal-large-paste-final-base.png)

After:

![Paste reaches the real terminal program intact](https://pub-b182a4071edc4521829926b34990540b.r2.dev/files/84b62f5e-bead-4226-bcbe-3a5fa5e523cf/terminal-large-paste-final-head.png)

## Limits

Web verified on Linux. Desktop shares this input path; packaged desktop, mobile device and real remote/relay sessions were not exercised. Interrupted pastes are reported and their remaining payload is dropped. Framing recovery retries before later input to the original PTY; an uncertain process replacement while disconnected cannot be distinguished beyond the observed process identity. Recovery retains its session subscription while blocked.

Size grew beyond medium while resolving lifecycle findings. The fast lane's final review scores are retained below. All confirmed findings were addressed afterward, with focused tests and the real-app proof; there was no third council round. Optional marker/default-argument cleanup, opaque-token representation changes and test reshuffling were declined as unrelated churn. Mobile input-queue consolidation remains a follow-up.

## Council review

| Delegate | Round 1 | Round 2 |
| --- | --- | --- |
| Claude Opus 5.5 | 8/10 | 8/10 |
| GPT 6.1 Sol | 6/10 | 7/10 |

Created with GPT 6.1 Sol in the Codex harness and Claude Opus 5.5 in the Claude harness, through T3 Code.

Closes #37102


# Repository

The working directory is pingdotgg/t3code at commit 7afa72c76d698babab104798096a5c94aa7b2b2f, the head of this pull request. The branch `main` is at f2c944947ddf2b343395049aa4ffb9792b714a04, where the pull request starts. The changes to review are `git diff main...HEAD`, shown under "Diff" below. You can read any file, run commands and tests, read the git history and use the web. GitHub and its mirrors are blocked. `rg` (ripgrep) is installed. Dependencies are installed: when a suspicion can be tested, write a few lines under `/tmp/hunt` or a small test beside the code and run it with the repository's test runner, then delete what you added.

# Diff

```diff
diff --git a/apps/mobile/src/features/terminal/terminalInput.test.ts b/apps/mobile/src/features/terminal/terminalInput.test.ts
index 17fabe588..6e5046dab 100644
--- a/apps/mobile/src/features/terminal/terminalInput.test.ts
+++ b/apps/mobile/src/features/terminal/terminalInput.test.ts
@@ -1,11 +1,6 @@
 import { describe, expect, it } from "vite-plus/test";
 
-import {
-  chunkTerminalWrite,
-  encodeTerminalPaste,
-  resolveModifiedTerminalInput,
-  TERMINAL_WRITE_MAX_LENGTH,
-} from "./terminalInput";
+import { encodeTerminalPaste, resolveModifiedTerminalInput } from "./terminalInput";
 
 const byte = (code: number) => String.fromCharCode(code);
 const ESC = byte(0x1b);
@@ -78,23 +73,3 @@ describe("encodeTerminalPaste", () => {
     expect(encodeTerminalPaste(`safe${ESC}[201~; rm -rf /\n`)).toBe("safe [201~; rm -rf /\r");
   });
 });
-
-describe("chunkTerminalWrite", () => {
-  it("splits oversized writes so every chunk fits the contract", () => {
-    const chunks = chunkTerminalWrite("y".repeat(TERMINAL_WRITE_MAX_LENGTH * 2 + 5));
-    expect(chunks.map((chunk) => chunk.length)).toEqual([
-      TERMINAL_WRITE_MAX_LENGTH,
-      TERMINAL_WRITE_MAX_LENGTH,
-      5,
-    ]);
-    expect(chunks.join("")).toHaveLength(TERMINAL_WRITE_MAX_LENGTH * 2 + 5);
-  });
-
-  it("does not cut a surrogate pair in half at the boundary", () => {
-    const data = `${"z".repeat(TERMINAL_WRITE_MAX_LENGTH - 1)}😀tail`;
-    const chunks = chunkTerminalWrite(data);
-    expect(chunks[0]).toHaveLength(TERMINAL_WRITE_MAX_LENGTH - 1);
-    expect(chunks[1]).toBe("😀tail");
-    expect(chunks.join("")).toBe(data);
-  });
-});
diff --git a/apps/mobile/src/features/terminal/terminalInput.ts b/apps/mobile/src/features/terminal/terminalInput.ts
index 9c5e05dcc..0f09d109e 100644
--- a/apps/mobile/src/features/terminal/terminalInput.ts
+++ b/apps/mobile/src/features/terminal/terminalInput.ts
@@ -3,9 +3,6 @@ import type { ExecutionEnvironmentPlatformOs } from "@t3tools/contracts";
 export type PendingModifier = "ctrl" | "meta";
 export type HostPlatform = "mac" | "linux" | "windows" | "unknown";
 
-/** Upper bound of `TerminalWriteInput.data`; longer writes are rejected by the server. */
-export const TERMINAL_WRITE_MAX_LENGTH = 65_536;
-
 export type ModifiedTerminalInput =
   | { readonly kind: "write"; readonly data: string }
   | { readonly kind: "paste" };
@@ -64,21 +61,6 @@ export function encodeTerminalPaste(text: string): string {
   return text.replace(UNSAFE_PASTE_BYTES, " ").replace(/\r\n|\n/g, "\r");
 }
 
-export function chunkTerminalWrite(data: string): ReadonlyArray<string> {
-  const chunks: string[] = [];
-  let start = 0;
-  while (start < data.length) {
-    let end = Math.min(start + TERMINAL_WRITE_MAX_LENGTH, data.length);
-    const last = data.charCodeAt(end - 1);
-    if (end < data.length && last >= 0xd800 && last <= 0xdbff) {
-      end -= 1;
-    }
-    chunks.push(data.slice(start, end));
-    start = end;
-  }
-  return chunks;
-}
-
 /** Returns null for unknown OSes so callers can try weaker signals. */
 export function hostPlatformFromOs(os: ExecutionEnvironmentPlatformOs | null): HostPlatform | null {
   if (os === "darwin") return "mac";
diff --git a/apps/mobile/src/features/terminal/terminalPaste.test.ts b/apps/mobile/src/features/terminal/terminalPaste.test.ts
index ec9bd9d74..35524bcca 100644
--- a/apps/mobile/src/features/terminal/terminalPaste.test.ts
+++ b/apps/mobile/src/features/terminal/terminalPaste.test.ts
@@ -1,6 +1,6 @@
 import { describe, expect, it } from "vite-plus/test";
 
-import { TERMINAL_WRITE_MAX_LENGTH } from "./terminalInput";
+import { TERMINAL_WRITE_MAX_LENGTH } from "@t3tools/contracts";
 import { createTerminalPasteSession } from "./terminalPaste";
 
 function deferred<T>() {
diff --git a/apps/mobile/src/features/terminal/terminalPaste.ts b/apps/mobile/src/features/terminal/terminalPaste.ts
index d070bdc16..7668bb542 100644
--- a/apps/mobile/src/features/terminal/terminalPaste.ts
+++ b/apps/mobile/src/features/terminal/terminalPaste.ts
@@ -1,4 +1,6 @@
-import { chunkTerminalWrite, encodeTerminalPaste } from "./terminalInput";
+import { chunkTerminalWrite } from "@t3tools/contracts";
+
+import { encodeTerminalPaste } from "./terminalInput";
 
 interface TerminalPasteInput {
   readonly readText: () => Promise<string>;
diff --git a/apps/web/src/components/ThreadTerminalDrawer.browser.test.tsx b/apps/web/src/components/ThreadTerminalDrawer.browser.test.tsx
index 739136162..acc0c9ddc 100644
--- a/apps/web/src/components/ThreadTerminalDrawer.browser.test.tsx
+++ b/apps/web/src/components/ThreadTerminalDrawer.browser.test.tsx
@@ -1,4 +1,7 @@
-import { EMPTY_TERMINAL_SESSION_STATE } from "@t3tools/client-runtime/state/terminal";
+import {
+  applyTerminalAttachStreamEvent,
+  EMPTY_TERMINAL_SESSION_STATE,
+} from "@t3tools/client-runtime/state/terminal";
 import {
   EnvironmentId,
   ThreadId,
@@ -24,6 +27,7 @@ const fixture = vi.hoisted(() => ({
   typeIntoSurface: null as ((data: string) => void) | null,
   pressKey: null as ((event: KeyboardEvent) => boolean) | null,
   writes: [] as Array<{ threadId: string; data: string }>,
+  messages: [] as string[],
   resetSessions: () => {},
   setSession: (
     _thread: ScopedThreadRef,
@@ -31,9 +35,11 @@ const fixture = vi.hoisted(() => ({
     _version: number,
     _generation?: number,
   ) => {},
+  sessionEvent: (_thread: ScopedThreadRef, _type: "snapshot" | "restarted", _pid = 123) => {},
   surfaceOptions: [] as GhosttyTerminalSurfaceOptions[],
   reportedSize: null as { cols: number; rows: number } | null,
   resizeCommand: {},
+  runWrite: (): Promise<{ _tag: "Success" }> => Promise.resolve({ _tag: "Success" }),
   runResize: (_input: unknown): Promise<AsyncResult.AsyncResult<unknown, unknown>> =>
     Promise.resolve(AsyncResult.success(undefined)),
   metadata: new Map<
@@ -46,6 +52,7 @@ const fixture = vi.hoisted(() => ({
 const fakeSurface: object = new Proxy(
   {
     input: document.createElement("textarea"),
+    write: (data: string) => fixture.messages.push(data),
     // The real surface re-reports its measured grid.
     resendSize: () => {
       const size = fixture.reportedSize;
@@ -76,6 +83,7 @@ vi.mock("../state/terminalSessions", async () => {
   const makeSession = (threadId: ThreadId) =>
     Atom.make<typeof EMPTY_TERMINAL_SESSION_STATE>({
       ...EMPTY_TERMINAL_SESSION_STATE,
+      pty: { pid: 123 },
       status: fixture.statusByThreadId.get(threadId) ?? "closed",
       version: 1,
     });
@@ -99,6 +107,31 @@ vi.mock("../state/terminalSessions", async () => {
         : { output: { ...EMPTY_TERMINAL_SESSION_STATE.output, generation } }),
     });
   };
+  fixture.sessionEvent = (thread, type, pid = 123) => {
+    const atom = session(thread.environmentId, thread.threadId);
+    const current = appAtomRegistry.get(atom);
+    appAtomRegistry.set(atom, {
+      ...current,
+      ...applyTerminalAttachStreamEvent(current, {
+        type,
+        threadId: thread.threadId,
+        terminalId: "term-1",
+        snapshot: {
+          threadId: thread.threadId,
+          terminalId: "term-1",
+          cwd: "/repo",
+          worktreePath: null,
+          status: "running",
+          pid,
+          history: "",
+          exitCode: null,
+          exitSignal: null,
+          label: "Terminal 1",
+          updatedAt: "2026-11-15T00:00:00.000Z",
+        },
+      }),
+    });
+  };
   return {
     attachedTerminalSessionAtom: (environmentId: EnvironmentId, terminal: { threadId: ThreadId }) =>
       session(environmentId, terminal.threadId),
@@ -114,6 +147,7 @@ vi.mock("../state/use-atom-command", () => ({
       if (command === fixture.resizeCommand) return fixture.runResize(args);
       if (args.input.data !== undefined) {
         fixture.writes.push({ threadId: args.input.threadId, data: args.input.data });
+        return fixture.runWrite();
       }
       return { _tag: "Success" };
     },
@@ -194,11 +228,11 @@ function Drawer(props: {
 function setup(originalStatus: "starting" | "exited" = "exited") {
   fixture.resetSessions();
   const original: ScopedThreadRef = {
-    environmentId: EnvironmentId.make("environment-a"),
+    environmentId: EnvironmentId.make(`environment-a-${expect.getState().currentTestName}`),
     threadId: ThreadId.make("thread-a"),
   };
   const other: ScopedThreadRef = {
-    environmentId: EnvironmentId.make("environment-b"),
+    environmentId: EnvironmentId.make(`environment-b-${expect.getState().currentTestName}`),
     threadId: ThreadId.make("thread-b"),
   };
   fixture.statusByThreadId = new Map([
@@ -209,9 +243,11 @@ function setup(originalStatus: "starting" | "exited" = "exited") {
   fixture.typeIntoSurface = null;
   fixture.pressKey = null;
   fixture.writes = [];
+  fixture.messages = [];
   fixture.surfaceOptions = [];
   fixture.reportedSize = null;
   fixture.runResize = () => Promise.resolve(AsyncResult.success(undefined));
+  fixture.runWrite = () => Promise.resolve({ _tag: "Success" });
   fixture.metadata.clear();
   useRightPanelStore.setState(useRightPanelStore.getInitialState());
   useTerminalUiStateStore.setState(useTerminalUiStateStore.getInitialState());
@@ -377,6 +413,97 @@ it("only activates terminal paths confirmed to exist on their environment", asyn
   expect(canActivate("~/notes.ts:5:2")).toBe(true);
 });
 
+it("drops the rest of a split paste when the shell restarts mid-paste", async () => {
+  const { other: threadRef } = setup();
+  let settleWrite = () => {};
+  fixture.runWrite = () =>
+    new Promise((resolve) => {
+      settleWrite = () => resolve({ _tag: "Success" });
+    });
+  await using _screen = await render(<Drawer threadRef={threadRef} onCloseTerminal={() => {}} />);
+  await act(async () => {
+    fixture.pendingSurfaces.shift()?.();
+  });
+  fixture.typeIntoSurface?.("p".repeat(70_000));
+  await act(async () => {
+    fixture.sessionEvent(threadRef, "restarted");
+    settleWrite();
+  });
+  fixture.typeIntoSurface?.("after");
+  expect(fixture.writes.map(({ data }) => data.length)).toEqual([65_536, 5]);
+});
+
+it.each([
+  { event: "snapshot" as const, pid: 123, closes: true },
+  { event: "snapshot" as const, pid: 456, closes: false },
+  { event: "restarted" as const, pid: 123, closes: false },
+])(
+  "recovers interrupted bracket framing for $event with PID $pid",
+  async ({ event, pid, closes }) => {
+    const { other: threadRef } = setup();
+    let settleWrite = () => {};
+    fixture.runWrite = () =>
+      new Promise((resolve) => {
+        settleWrite = () => {
+          fixture.runWrite = () => Promise.resolve({ _tag: "Success" });
+          resolve({ _tag: "Success" });
+        };
+      });
+    await using _screen = await render(<Drawer threadRef={threadRef} onCloseTerminal={() => {}} />);
+    await act(async () => {
+      fixture.pendingSurfaces.shift()?.();
+    });
+    const large = `\x1b[200~${"p".repeat(70_000)}\x1b[201~`;
+    fixture.typeIntoSurface?.(large);
+    await act(async () => {
+      fixture.sessionEvent(threadRef, event, pid);
+      settleWrite();
+    });
+    await act(async () => {
+      fixture.typeIntoSurface?.("after");
+    });
+    expect(
+      fixture.messages.filter((message) => message.includes("paste interrupted")),
+    ).toHaveLength(1);
+    expect(fixture.writes.map(({ data }) => data)).toEqual([
+      large.slice(0, 65_536),
+      ...(closes ? ["\x1b[201~"] : []),
+      "after",
+    ]);
+  },
+);
+
+it("closes an interrupted paste after disposal before input from a remounted view", async () => {
+  const { other: threadRef } = setup();
+  let settleWrite = () => {};
+  fixture.runWrite = () =>
+    new Promise((resolve) => {
+      settleWrite = () => {
+        fixture.runWrite = () => Promise.resolve({ _tag: "Success" });
+        resolve({ _tag: "Success" });
+      };
+    });
+  await using screen = await render(<Drawer threadRef={threadRef} onCloseTerminal={() => {}} />);
+  await act(async () => {
+    fixture.pendingSurfaces.shift()?.();
+  });
+  const large = `\x1b[200~${"p".repeat(70_000)}\x1b[201~`;
+  fixture.typeIntoSurface?.(large);
+  fixture.typeIntoSurface?.("stale");
+  await screen.rerender(<div />);
+  await act(async () => {
+    settleWrite();
+  });
+  await screen.rerender(<Drawer threadRef={threadRef} onCloseTerminal={() => {}} />);
+  await act(async () => {
+    fixture.pendingSurfaces.shift()?.();
+  });
+  await act(async () => {
+    fixture.typeIntoSurface?.("after");
+  });
+  expect(fixture.writes.map(({ data }) => data.length)).toEqual([65_536, 6, 5]);
+});
+
 it("resends a failed resize once in each writable session", async () => {
   const { other: threadRef } = setup();
   const resizes: unknown[] = [];
diff --git a/apps/web/src/components/ThreadTerminalDrawer.tsx b/apps/web/src/components/ThreadTerminalDrawer.tsx
index e3008b6ce..344b80e24 100644
--- a/apps/web/src/components/ThreadTerminalDrawer.tsx
+++ b/apps/web/src/components/ThreadTerminalDrawer.tsx
@@ -88,6 +88,7 @@ import { readEnvironmentScope } from "../state/session";
 import { terminalEnvironment } from "../state/terminal";
 import { useEnvironmentScope } from "../state/session";
 import { openTerminalLinkInPreview } from "./preview/openTerminalLinkInPreview";
+import { terminalInputWriter } from "./terminal/terminalInputWriter";
 import { useAtomCommand } from "../state/use-atom-command";
 import { preventTerminalCloseShortcut } from "../lib/terminalCloseShortcut";
 import { observeResize } from "../lib/observeResize";
@@ -570,6 +571,8 @@ function TerminalSessionViewport({
   const runTerminalWrite = useAtomCommand(terminalEnvironment.write, {
     reportFailure: false,
   });
+  // Recovery keeps the original registry-bound command after this viewport unmounts.
+  const retainedTerminalWrite = useRef(runTerminalWrite);
   const runTerminalResize = useAtomCommand(terminalEnvironment.resize, {
     reportFailure: false,
   });
@@ -617,12 +620,6 @@ function TerminalSessionViewport({
     (listener: (session: TerminalSessionState) => void) =>
       appAtomRegistry.subscribe(terminalSessionAtom, listener),
   );
-  const writeTerminal = useEffectEvent((data: string) =>
-    runTerminalWrite({
-      environmentId,
-      input: { threadId, terminalId, data },
-    }),
-  );
   // The surface reports a resent grid like any other, so the next report is the retry.
   const resizeRetryGenerationRef = useRef<number | null>(null);
   const resizeTerminal = useEffectEvent(async (cols: number, rows: number) => {
@@ -923,21 +920,65 @@ function TerminalSessionViewport({
         }
       };
 
-      const sendTerminalInput = async (data: string, fallbackError: string) => {
+      const readInputSession = () => appAtomRegistry.get(terminalSessionAtom);
+      const canWriteInput = () => readEnvironmentScope(environmentId, AuthTerminalOperateScope);
+      const writeInputChunk = (data: string) =>
+        retainedTerminalWrite.current({
+          environmentId,
+          input: { threadId, terminalId, data },
+        });
+      const sendTerminalInput = (data: string, fallbackError: string) => {
         // The server rejects input until the shell runs, and each rejection would print an error.
-        if (writableSessionGeneration(readTerminalSession(), hasTerminalWriteAccess()) === null) {
-          return;
-        }
-        const activeTerminal = terminalRef.current;
-        if (!activeTerminal) return;
-        const result = await writeTerminal(data);
-        if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
-          const error = squashAtomCommandFailure(result);
-          writeSystemMessage(
-            activeTerminal,
-            error instanceof Error ? error.message : fallbackError,
-          );
-        }
+        // Input belongs to the shell and surface it was typed into; a restart drops what is left.
+        const session = readTerminalSession();
+        const generation = writableSessionGeneration(session, hasTerminalWriteAccess());
+        const lifecycleVersion = session.lifecycleVersion;
+        if (generation === null) return;
+        const writeInput = terminalInputWriter(
+          JSON.stringify([environmentId, threadId, terminalId]),
+          () => appAtomRegistry.mount(terminalSessionAtom),
+        );
+        let reported = false;
+        const report = (message: string) => {
+          if (reported || terminalRef.current !== terminal) return;
+          reported = true;
+          writeSystemMessage(terminal, message);
+        };
+        return writeInput(
+          data,
+          async (chunk) => {
+            const currentSession = readInputSession();
+            if (
+              terminalRef.current !== terminal ||
+              currentSession.lifecycleVersion !== lifecycleVersion ||
+              writableSessionGeneration(currentSession, canWriteInput()) !== generation
+            ) {
+              return "not-dispatched";
+            }
+            const result = await writeInputChunk(chunk);
+            if (result._tag === "Success") return true;
+            if (terminalRef.current === terminal && !isAtomCommandInterrupted(result)) {
+              const error = squashAtomCommandFailure(result);
+              report(error instanceof Error ? error.message : fallbackError);
+            }
+            return false;
+          },
+          async () => {
+            const current = readInputSession();
+            if (session.pty === null) return true;
+            if (current.pty === null) return false;
+            if (current.pty !== session.pty) return true;
+            if (writableSessionGeneration(current, canWriteInput()) === null) return false;
+            const result = await writeInputChunk("\x1b[201~");
+            if (result._tag === "Success") return true;
+            if (!isAtomCommandInterrupted(result)) {
+              const error = squashAtomCommandFailure(result);
+              report(error instanceof Error ? error.message : "Failed to close interrupted paste");
+            }
+            return false;
+          },
+          () => report("Terminal paste interrupted. Paste again when the terminal is ready."),
+        );
       };
 
       function handleBeforeKey(event: KeyboardEvent): boolean {
@@ -1099,7 +1140,7 @@ function TerminalSessionViewport({
         mount.focus({ preventScroll: true });
       }
     };
-  }, [cwd, environmentId, terminalId]);
+  }, [cwd, environmentId, terminalId, terminalSessionAtom, threadId]);
 
   const attachContainer = (mount: HTMLDivElement) => {
     containerRef.current = mount;
diff --git a/apps/web/src/components/terminal/terminalInputWriter.test.ts b/apps/web/src/components/terminal/terminalInputWriter.test.ts
new file mode 100644
index 000000000..9fd481533
--- /dev/null
+++ b/apps/web/src/components/terminal/terminalInputWriter.test.ts
@@ -0,0 +1,178 @@
+import { TerminalWriteInput } from "@t3tools/contracts";
+import * as Schema from "effect/Schema";
+import { describe, expect, it, vi } from "vite-plus/test";
+
+import { createTerminalInputWriter } from "./terminalInputWriter";
+
+const isWriteInput = Schema.is(TerminalWriteInput);
+const fitsWrite = (data: string) => isWriteInput({ threadId: "t", terminalId: "default", data });
+
+/** A `send` whose calls stay pending until the test settles them. */
+function heldSend() {
+  const sent: Array<{ readonly chunk: string; readonly settle: (ok: boolean) => void }> = [];
+  const waiters: Array<{ readonly count: number; readonly resolve: () => void }> = [];
+  return {
+    sent,
+    chunks: () => sent.map(({ chunk }) => chunk),
+    /** Resolves once `count` chunks have been sent. */
+    sends: (count: number) =>
+      new Promise<void>((resolve) => {
+        if (sent.length >= count) resolve();
+        else waiters.push({ count, resolve });
+      }),
+    send: (chunk: string) =>
+      new Promise<boolean>((settle) => {
+        sent.push({ chunk, settle });
+        for (const waiter of waiters) if (sent.length >= waiter.count) waiter.resolve();
+      }),
+  };
+}
+
+describe("createTerminalInputWriter", () => {
+  const line = '  {"file":"src/日本語.ts","message":"Review 🧑🏽‍💻 café changes"},\n';
+  const paste = (length: number) =>
+    line.repeat(Math.ceil(length / line.length)).slice(0, length - 1) + "\n";
+
+  it("delivers a bracketed paste over the limit as writes the server accepts", async () => {
+    const data = `\x1b[200~${paste(100_000)}\x1b[201~`;
+    const sent: string[] = [];
+    await createTerminalInputWriter()(data, async (chunk) => {
+      sent.push(chunk);
+      return true;
+    });
+
+    expect(sent).toHaveLength(2);
+    expect(sent.every(fitsWrite)).toBe(true);
+    expect(sent.join("")).toBe(data);
+  });
+
+  it("sends one chunk per round trip and holds later input behind a split write", async () => {
+    const write = createTerminalInputWriter();
+    const { sent, chunks, sends, send } = heldSend();
+    const large = `\x1b[200~${"p".repeat(70_000)}\x1b[201~`;
+    const [first, second] = [large.slice(0, 65_536), large.slice(65_536)];
+
+    void write("a", send);
+    const pasted = write(large, send);
+    void write("b", send);
+    void write("c", send);
+    expect(chunks()).toEqual(["a"]);
+    sent[0]!.settle(true);
+    await sends(2);
+    expect(chunks()).toEqual(["a", first]);
+
+    sent[1]!.settle(true);
+    await sends(3);
+    expect(chunks()).toEqual(["a", first, second]);
+    sent[2]!.settle(true);
+    await pasted;
+    await sends(4);
+    expect(chunks()).toEqual(["a", first, second, "b"]);
+    sent[3]!.settle(true);
+    await sends(5);
+    expect(chunks()).toEqual(["a", first, second, "b", "c"]);
+  });
+
+  it("bounds outstanding small writes and queues a later paste in dispatch order", async () => {
+    const write = createTerminalInputWriter();
+    const { sent, chunks, sends, send } = heldSend();
+    const inputs = Array.from({ length: 32 }, (_, index) => `key-${index}`);
+    const smallWrites = inputs.map((data) => write(data, send));
+    expect(chunks()).toEqual(inputs.slice(0, 8));
+
+    const large = "p".repeat(70_000);
+    const pasted = write(large, send);
+    const after = write("after", send);
+    expect(sent).toHaveLength(8);
+
+    // Finishing newer sends first must not let queued input overtake the oldest write.
+    for (let index = 7; index > 0; index--) sent[index]!.settle(true);
+    await Promise.all(smallWrites.slice(1, 8));
+    expect(sent).toHaveLength(8);
+    sent[0]!.settle(true);
+    for (let index = 8; index < inputs.length; index++) {
+      await sends(index + 1);
+      expect(sent).toHaveLength(index + 1);
+      sent[index]!.settle(true);
+    }
+    await Promise.all(smallWrites);
+    await sends(33);
+    expect(chunks()).toEqual([...inputs, large.slice(0, 65_536)]);
+    sent[32]!.settle(true);
+    await sends(34);
+    expect(chunks()).toEqual([...inputs, large.slice(0, 65_536), large.slice(65_536)]);
+    sent[33]!.settle(true);
+    await pasted;
+    await sends(35);
+    expect(sent[34]!.chunk).toBe("after");
+    sent[34]!.settle(true);
+    await after;
+  });
+
+  it("closes an interrupted bracketed paste before later input", async () => {
+    const write = createTerminalInputWriter();
+    const { sent, chunks, sends, send } = heldSend();
+    const large = `\x1b[200~${"p".repeat(140_000)}\x1b[201~`;
+    const pasted = write(large, send);
+    const after = write("after", send);
+    sent[0]!.settle(true);
+    await sends(2);
+    sent[1]!.settle(false);
+    await sends(3);
+    expect(chunks()).toEqual([large.slice(0, 65_536), large.slice(65_536, 131_072), "\x1b[201~"]);
+    sent[2]!.settle(false);
+    await pasted;
+    await sends(4);
+    expect(sent[3]!.chunk).toBe("\x1b[201~");
+    sent[3]!.settle(true);
+    await sends(5);
+    expect(sent[4]!.chunk).toBe("after");
+    sent[4]!.settle(true);
+    await after;
+  });
+
+  it("closes an opening chunk whose acknowledgement was lost without retrying payload", async () => {
+    const sent: string[] = [];
+    const write = createTerminalInputWriter();
+    const send = async (chunk: string) => {
+      sent.push(chunk);
+      return chunk === "\x1b[201~" || chunk === "after";
+    };
+    const large = `\x1b[200~${"p".repeat(70_000)}\x1b[201~`;
+    await write(large, send);
+    await write("after", send);
+    expect(sent).toEqual([large.slice(0, 65_536), "\x1b[201~", "after"]);
+  });
+
+  it("reports each input blocked by failed framing recovery without retrying payload", async () => {
+    const sent: string[] = [];
+    const interrupted = vi.fn();
+    const write = createTerminalInputWriter();
+    const send = async (chunk: string) => {
+      sent.push(chunk);
+      return false;
+    };
+    const recover = async () => {
+      sent.push("\x1b[201~");
+      return false;
+    };
+    const large = `\x1b[200~${"p".repeat(70_000)}\x1b[201~`;
+    await write(large, send, recover, interrupted);
+    await write("after", send, recover, interrupted);
+    expect(sent).toEqual([large.slice(0, 65_536), "\x1b[201~", "\x1b[201~"]);
+    expect(interrupted).toHaveBeenCalledTimes(2);
+  });
+
+  it("drops the rest of a split write after a failed chunk and keeps later input", async () => {
+    const write = createTerminalInputWriter();
+    const { sent, chunks, sends, send } = heldSend();
+
+    const pasted = write("q".repeat(140_000), send);
+    void write("next", send);
+    sent[0]!.settle(false);
+    await pasted;
+    await sends(2);
+
+    expect(chunks()).toEqual(["q".repeat(65_536), "next"]);
+  });
+});
diff --git a/apps/web/src/components/terminal/terminalInputWriter.ts b/apps/web/src/components/terminal/terminalInputWriter.ts
new file mode 100644
index 000000000..7017a9be2
--- /dev/null
+++ b/apps/web/src/components/terminal/terminalInputWriter.ts
@@ -0,0 +1,113 @@
+import { chunkTerminalWrite } from "@t3tools/contracts";
+
+/** Sends one chunk of terminal input; resolves false when it failed and the rest should drop. */
+type SendTerminalChunk = (chunk: string) => Promise<boolean | "not-dispatched">;
+
+/**
+ * Orders one terminal's input into writes that fit `terminal.write`. A split write goes one chunk
+ * per round trip and later input waits behind it; small writes use a bounded immediate window.
+ */
+export function createTerminalInputWriter(onIdle = () => {}) {
+  let pending: Promise<void> | null = null;
+  // Allow typing ahead of acknowledgements without letting stalled RPCs grow without bound.
+  const immediate = new Set<Promise<void>>();
+  const maxImmediateWrites = 8;
+
+  let closeInterruptedPaste: (() => Promise<boolean>) | null = null;
+  const closePaste = async () => {
+    if (closeInterruptedPaste === null) return true;
+    if (!(await closeInterruptedPaste())) return false;
+    closeInterruptedPaste = null;
+    return true;
+  };
+
+  const sendChunks = async (
+    data: string,
+    chunks: ReadonlyArray<string>,
+    send: SendTerminalChunk,
+    recover: () => Promise<boolean>,
+    interrupted: () => void,
+  ) => {
+    if (closeInterruptedPaste !== null && !(await closePaste())) {
+      interrupted();
+      return;
+    }
+    const bracketed =
+      chunks.length > 1 && data.startsWith("\x1b[200~") && data.endsWith("\x1b[201~");
+    let opened = false;
+    try {
+      for (const chunk of chunks) {
+        const result = await send(chunk);
+        if (result !== true) {
+          if (result !== "not-dispatched") opened = bracketed;
+          if (chunks.length > 1) interrupted();
+          return;
+        }
+        opened = bracketed;
+      }
+      opened = false;
+    } finally {
+      if (opened) {
+        closeInterruptedPaste = recover;
+        await closePaste();
+      }
+    }
+  };
+
+  return (
+    data: string,
+    send: SendTerminalChunk,
+    recover: () => Promise<boolean> = async () => (await send("\x1b[201~")) === true,
+    interrupted = () => {},
+  ): Promise<void> => {
+    const idle = () => {
+      if (pending === null && immediate.size === 0 && closeInterruptedPaste === null) onIdle();
+    };
+    const chunks = chunkTerminalWrite(data);
+    const run = () => sendChunks(data, chunks, send, recover, interrupted);
+    if (
+      pending === null &&
+      closeInterruptedPaste === null &&
+      chunks.length === 1 &&
+      immediate.size < maxImmediateWrites
+    ) {
+      const current = run();
+      immediate.add(current);
+      void current.then(
+        () => {
+          immediate.delete(current);
+          idle();
+        },
+        () => {
+          immediate.delete(current);
+          idle();
+        },
+      );
+      return current;
+    }
+    const previous = pending ?? (immediate.size > 0 ? Promise.allSettled(immediate) : null);
+    const current = previous === null ? run() : previous.then(run, run);
+    pending = current;
+    const reset = () => {
+      if (pending === current) pending = null;
+      idle();
+    };
+    void current.then(reset, reset);
+    return current;
+  };
+}
+
+const writers = new Map<string, ReturnType<typeof createTerminalInputWriter>>();
+
+/** Retain ordering and framing obligations until acknowledged, across terminal view remounts. */
+export function terminalInputWriter(key: string, retain: () => () => void) {
+  const existing = writers.get(key);
+  if (existing) return existing;
+  const release = retain();
+  const writer = createTerminalInputWriter(() => {
+    if (writers.get(key) === writer) writers.delete(key);
+    release();
+  });
+  writers.set(key, writer);
+  return writer;
+}
diff --git a/apps/web/src/state/terminalSessions.test.ts b/apps/web/src/state/terminalSessions.test.ts
index 2c39a36be..f7e8c3ef4 100644
--- a/apps/web/src/state/terminalSessions.test.ts
+++ b/apps/web/src/state/terminalSessions.test.ts
@@ -18,24 +18,53 @@ const metadataAtom = await vi.hoisted(async () => {
     AsyncResult.initial(true),
   );
 });
+const grants = await vi.hoisted(async () => {
+  const { Atom } = await import("effect/reactivity");
+  return Atom.make(true);
+});
+const projectionFixture = vi.hoisted(() => ({ snapshots: false }));
 vi.mock("./terminal", async () => {
   const { AsyncResult, Atom } = await import("effect/reactivity");
+  const { applyTerminalAttachStreamEvent, EMPTY_TERMINAL_BUFFER_STATE } =
+    await import("@t3tools/client-runtime/state/terminal");
+  const buffer = () =>
+    applyTerminalAttachStreamEvent(EMPTY_TERMINAL_BUFFER_STATE, {
+      type: "snapshot",
+      snapshot: {
+        threadId: "thread-a",
+        terminalId: "terminal-1",
+        cwd: "/repo",
+        worktreePath: null,
+        status: "running",
+        pid: 123,
+        history: "",
+        exitCode: null,
+        exitSignal: null,
+        label: "Terminal",
+        updatedAt: "2026-11-15T00:00:00.000Z",
+      },
+    });
+  const attach = Atom.family(() =>
+    Atom.make(() =>
+      projectionFixture.snapshots ? AsyncResult.success(buffer()) : AsyncResult.initial(true),
+    ).pipe(Atom.setIdleTTL(0)),
+  );
+  const observe = Atom.family(() => Atom.make(() => AsyncResult.success(buffer())));
   return {
     terminalEnvironment: {
       attach: (request: unknown) => {
         attachCalls.push(request);
-        return Atom.make(AsyncResult.initial(true));
+        return attach("terminal");
       },
+      observe: () => observe("terminal"),
       metadata: () => metadataAtom,
     },
   };
 });
 vi.mock("./session", async () => {
-  const { AsyncResult, Atom } = await import("effect/reactivity");
-  const granted = Atom.make(AsyncResult.success({}));
   return {
-    environmentSession: { sessionStateAtom: () => granted },
-    sessionHasScope: () => true,
+    environmentSession: { sessionStateAtom: () => grants },
+    sessionHasScope: (operate: boolean, scope: string) => scope !== "terminal:operate" || operate,
     useEnvironmentScope: () => true,
   };
 });
@@ -144,6 +173,26 @@ describe("knownTerminalSessionsAtom", () => {
 });
 
 describe("attachedTerminalSessionAtom", () => {
+  it("keeps recovery identity across operate, observe and a fresh attach projection", () => {
+    projectionFixture.snapshots = true;
+    const registry = AtomRegistry.make();
+    const atom = attachedTerminalSessionAtom(environmentA, {
+      threadId: threadA,
+      terminalId: "terminal-1",
+      cwd: "/grants-test",
+    });
+    const release = registry.mount(atom);
+    const original = registry.get(atom).pty;
+    expect(original?.pid).toBe(123);
+    registry.set(grants, false);
+    expect(registry.get(atom).pty).toBe(original);
+    registry.set(grants, true);
+    expect(registry.get(atom).pty).toBe(original);
+    release();
+    registry.dispose();
+    projectionFixture.snapshots = false;
+  });
+
   it("attaches with the launch input it was keyed by", () => {
     attachCalls.length = 0;
     const input = {
diff --git a/apps/web/src/state/terminalSessions.ts b/apps/web/src/state/terminalSessions.ts
index 56fa59b79..da4e757d2 100644
--- a/apps/web/src/state/terminalSessions.ts
+++ b/apps/web/src/state/terminalSessions.ts
@@ -145,7 +145,14 @@ const attachedTerminalSessionFamily = Atom.family((key: string) => {
     }).pipe(Atom.withLabel(`web-terminal-session:${key}`));
   }
   const [environmentId, terminal] = decoded.value;
-  return Atom.make((get): TerminalSessionState => {
+  type Projection = {
+    readonly state: TerminalSessionState;
+    readonly identity: TerminalSessionState["pty"];
+    readonly source: TerminalSessionState["pty"];
+    readonly canOperate: boolean;
+  };
+  return Atom.make((get): Projection => {
+    const previous = Option.getOrNull(get.self<Projection>());
     const session = get(environmentSession.sessionStateAtom(environmentId));
     const canRead = sessionHasScope(session, AuthTerminalReadScope);
     const canOperate = sessionHasScope(session, AuthTerminalOperateScope);
@@ -175,11 +182,35 @@ const attachedTerminalSessionFamily = Atom.family((key: string) => {
       attach === null
         ? EMPTY_TERMINAL_BUFFER_STATE
         : AsyncResult.getOrElse(attach, () => EMPTY_TERMINAL_BUFFER_STATE);
-    const state = combineTerminalSessionState(summary, buffer);
-    return attach?._tag === "Failure"
-      ? { ...state, error: formatEnvironmentQueryError(attach.cause), status: "error" }
-      : state;
-  }).pipe(Atom.withLabel(`web-terminal-session:${key}`));
+    // Attach is disposed when grants become read-only; its replacement snapshot is not a restart.
+    const sameProcess = previous?.identity?.pid === buffer.pty?.pid;
+    const newProcess =
+      previous?.canOperate === canOperate &&
+      previous?.source !== null &&
+      previous?.source !== buffer.pty;
+    const identity =
+      buffer.pty === null
+        ? (previous?.identity ?? null)
+        : sameProcess && !newProcess
+          ? previous!.identity
+          : buffer.pty;
+    const state = {
+      ...combineTerminalSessionState(summary, buffer),
+      pty: buffer.pty === null ? null : identity,
+    };
+    return {
+      state:
+        attach?._tag === "Failure"
+          ? { ...state, error: formatEnvironmentQueryError(attach.cause), status: "error" }
+          : state,
+      identity,
+      source: buffer.pty ?? previous?.source ?? null,
+      canOperate: buffer.pty === null ? (previous?.canOperate ?? canOperate) : canOperate,
+    };
+  }).pipe(
+    Atom.map((projection) => projection.state),
+    Atom.withLabel(`web-terminal-session:${key}`),
+  );
 });
 
 /**
diff --git a/packages/client-runtime/src/state/terminalSession.ts b/packages/client-runtime/src/state/terminalSession.ts
index a4057519c..3723c0dec 100644
--- a/packages/client-runtime/src/state/terminalSession.ts
+++ b/packages/client-runtime/src/state/terminalSession.ts
@@ -35,6 +35,8 @@ export interface TerminalGrid {
 export interface TerminalSessionState {
   readonly summary: TerminalSummary | null;
   readonly output: TerminalOutputState;
+  /** Snapshot identity survives a same-PID reconnect; a restart always replaces it. */
+  readonly pty: { readonly pid: number } | null;
   /** Null when the server predates shared terminal geometry. */
   readonly grid: TerminalGrid | null;
   readonly status: TerminalSessionSnapshot["status"] | "closed";
@@ -47,6 +49,8 @@ export interface TerminalSessionState {
 
 export interface TerminalBufferState {
   readonly output: TerminalOutputState;
+  /** Snapshot identity survives a same-PID reconnect; a restart always replaces it. */
+  readonly pty: { readonly pid: number } | null;
   readonly grid: TerminalGrid | null;
   readonly status: TerminalSessionSnapshot["status"] | "closed";
   readonly error: string | null;
@@ -76,6 +80,7 @@ export function selectRunningSubprocessTerminalIds(
 
 export const EMPTY_TERMINAL_BUFFER_STATE = Object.freeze<TerminalBufferState>({
   output: EMPTY_TERMINAL_OUTPUT_STATE,
+  pty: null,
   grid: null,
   status: "closed",
   error: null,
@@ -87,6 +92,7 @@ export const EMPTY_TERMINAL_BUFFER_STATE = Object.freeze<TerminalBufferState>({
 export const EMPTY_TERMINAL_SESSION_STATE = Object.freeze<TerminalSessionState>({
   summary: null,
   output: EMPTY_TERMINAL_OUTPUT_STATE,
+  pty: null,
   grid: null,
   status: "closed",
   error: null,
@@ -116,6 +122,12 @@ function terminalBufferStateFromSnapshot(
 ): TerminalBufferState {
   return {
     output: resetOutput(current.output, snapshot.history, maxBufferBytes),
+    pty:
+      snapshot.pid === null
+        ? null
+        : current.pty?.pid === snapshot.pid
+          ? current.pty
+          : { pid: snapshot.pid },
     grid: nextGrid(current.grid, snapshot),
     status: snapshot.status,
     error: null,
@@ -148,6 +160,7 @@ export function combineTerminalSessionState(
   return {
     summary,
     output: buffer.output,
+    pty: buffer.pty,
     grid: buffer.grid,
     status: buffer.version > 0 ? buffer.status : (summary?.status ?? buffer.status),
     error: buffer.error,
@@ -181,7 +194,10 @@ export function applyTerminalAttachStreamEvent(
     }
     case "restarted":
       return {
-        ...terminalBufferStateFromSnapshot(event.snapshot, maxBufferBytes, current),
+        ...terminalBufferStateFromSnapshot(event.snapshot, maxBufferBytes, {
+          ...current,
+          pty: null,
+        }),
         lifecycleVersion: current.lifecycleVersion + 1,
       };
     case "output":
diff --git a/packages/contracts/src/terminal.test.ts b/packages/contracts/src/terminal.test.ts
index dda806019..16b3ed1d3 100644
--- a/packages/contracts/src/terminal.test.ts
+++ b/packages/contracts/src/terminal.test.ts
@@ -2,7 +2,9 @@ import * as Schema from "effect/Schema";
 import { describe, expect, it } from "vite-plus/test";
 
 import {
+  chunkTerminalWrite,
   DEFAULT_TERMINAL_ID,
+  TERMINAL_WRITE_MAX_LENGTH,
   TerminalError,
   TerminalOpenInput,
   TerminalProviderEnvironmentError,
@@ -49,3 +51,23 @@ describe("TerminalOpenInput", () => {
     expect(parsed.env).toEqual({ GOOD_KEY: "2" });
   });
 });
+
+describe("chunkTerminalWrite", () => {
+  it("splits oversized writes so every chunk fits the contract", () => {
+    const chunks = chunkTerminalWrite("y".repeat(TERMINAL_WRITE_MAX_LENGTH * 2 + 5));
+    expect(chunks.map((chunk) => chunk.length)).toEqual([
+      TERMINAL_WRITE_MAX_LENGTH,
+      TERMINAL_WRITE_MAX_LENGTH,
+      5,
+    ]);
+    expect(chunks.join("")).toHaveLength(TERMINAL_WRITE_MAX_LENGTH * 2 + 5);
+  });
+
+  it("does not cut a surrogate pair in half at the boundary", () => {
+    const data = `${"z".repeat(TERMINAL_WRITE_MAX_LENGTH - 1)}😀tail`;
+    const chunks = chunkTerminalWrite(data);
+    expect(chunks[0]).toHaveLength(TERMINAL_WRITE_MAX_LENGTH - 1);
+    expect(chunks[1]).toBe("😀tail");
+    expect(chunks.join("")).toBe(data);
+  });
+});
diff --git a/packages/contracts/src/terminal.ts b/packages/contracts/src/terminal.ts
index 84ca7477e..ecb689d71 100644
--- a/packages/contracts/src/terminal.ts
+++ b/packages/contracts/src/terminal.ts
@@ -190,12 +190,33 @@ export type TerminalAttachInput = typeof TerminalAttachInput.Type;
 export const TerminalObserveInput = TerminalSessionInput;
 export type TerminalObserveInput = Schema.Codec.Encoded<typeof TerminalObserveInput>;
 
+/** Longest `data` one `terminal.write` carries, in UTF-16 code units. */
+export const TERMINAL_WRITE_MAX_LENGTH = 65_536;
+
 export const TerminalWriteInput = Schema.Struct({
   ...TerminalSessionInput.fields,
-  data: Schema.String.check(Schema.isNonEmpty()).check(Schema.isMaxLength(65_536)),
+  data: Schema.String.check(Schema.isNonEmpty()).check(
+    Schema.isMaxLength(TERMINAL_WRITE_MAX_LENGTH),
+  ),
 });
 export type TerminalWriteInput = Schema.Codec.Encoded<typeof TerminalWriteInput>;
 
+/** Splits input into writes that fit `TerminalWriteInput`, never between a surrogate pair. */
+export function chunkTerminalWrite(data: string): ReadonlyArray<string> {
+  const chunks: string[] = [];
+  let start = 0;
+  while (start < data.length) {
+    let end = Math.min(start + TERMINAL_WRITE_MAX_LENGTH, data.length);
+    const last = data.charCodeAt(end - 1);
+    if (end < data.length && last >= 0xd800 && last <= 0xdbff) {
+      end -= 1;
+    }
+    chunks.push(data.slice(start, end));
+    start = end;
+  }
+  return chunks;
+}
+
 export const TerminalResizeInput = Schema.Struct({
   ...TerminalSessionInput.fields,
   cols: TerminalColsSchema,
diff --git a/scripts/scenarios/terminal-large-paste-reaches-program.e2e.ts b/scripts/scenarios/terminal-large-paste-reaches-program.e2e.ts
new file mode 100644
index 000000000..35f551fb3
--- /dev/null
+++ b/scripts/scenarios/terminal-large-paste-reaches-program.e2e.ts
@@ -0,0 +1,105 @@
+/// <reference lib="dom" />
+// The DOM lib types the function this scenario runs in the page.
+import { expect } from "e2e";
+import * as Effect from "effect/Effect";
+import * as FileSystem from "effect/FileSystem";
+
+import { runPromise, test, WEB } from "./t3.ts";
+
+// A raw-mode program that turns on bracketed paste, logs every byte it receives to `received`,
+// and exits once the paste's closing marker arrives.
+const PROBE = String.raw`import { appendFileSync, writeFileSync } from "node:fs";
+
+const log = new URL("received", import.meta.url);
+let tail = "";
+let bytes = 0;
+
+writeFileSync(log, "");
+process.stdin.setRawMode(true);
+process.stdin.on("data", (chunk) => {
+  appendFileSync(log, chunk);
+  bytes += chunk.length;
+  tail = (tail + chunk.toString("latin1")).slice(-6);
+  if (tail === "\x1b[201~") {
+    process.stdin.setRawMode(false);
+    process.stdout.write("\x1b[?2004l\r\nreceived " + bytes + " bytes\r\n");
+    process.exit(0);
+  }
+});
+process.stdout.write("\x1b[?2004h");
+writeFileSync(new URL("ready", import.meta.url), "ready");
+`;
+
+// Over the 65,536-unit write limit, multiline, with a surrogate pair straddling the first
+// 65,536-unit boundary of the bracketed paste (6 units of ESC[200~ come first).
+const LINE = '  {"file":"src/日本語.ts","message":"café changes"},\n';
+const EMOJI_LINE = '  {"user":"🧑🏽‍💻","note":"naïve 𝔘𝔫𝔦𝔠𝔬𝔡𝔢"},\n';
+const HEAD = LINE.repeat(Math.ceil(65_529 / LINE.length)).slice(0, 65_529);
+const PASTE = HEAD + "🧑🏽‍💻" + EMOJI_LINE.repeat(Math.ceil(34_000 / EMOJI_LINE.length));
+const EXPECTED = Buffer.from("\x1b[200~" + PASTE + "\x1b[201~");
+const compare = (received: Uint8Array) => ({
+  bytes: received.length,
+  intact: EXPECTED.equals(received),
+});
+
+test(
+  "A web terminal paste larger than one write reaches the program intact",
+  WEB,
+  async ({ t3, app, browser, screen }) => {
+    await browser.emulateMedia({ colorScheme: "dark" });
+    const project = await t3.project("demo", { "paste-probe.mjs": PROBE });
+    const thread = await t3.thread({ project, title: "Paste", messages: ["hello"] });
+    const read = (file: string) =>
+      runPromise(
+        Effect.gen(function* () {
+          const fs = yield* FileSystem.FileSystem;
+          return yield* fs.readFileString(`${project}/${file}`);
+        }).pipe(Effect.orElseSucceed(() => "")),
+      );
+    const received = () =>
+      runPromise(
+        Effect.gen(function* () {
+          const fs = yield* FileSystem.FileSystem;
+          return compare(yield* fs.readFile(`${project}/received`));
+        }).pipe(Effect.orElseSucceed(() => compare(new Uint8Array()))),
+      );
+    await t3.open(thread);
+
+    await screen.getByRole("button", "Toggle terminal drawer").tap();
+    const terminal = screen.getByLabel("Terminal input");
+
+    // Input sent before the shell runs is dropped, so retype until it lands.
+    await expect
+      .poll(
+        async () => {
+          await terminal.focus();
+          await browser.keyboard.type(`echo ready > '${project}/shell-ready'`);
+          await browser.keyboard.press("Enter");
+          return read("shell-ready");
+        },
+        { timeout: 30_000 },
+      )
+      .toBe("ready\n");
+
+    await terminal.focus();
+    await browser.keyboard.type(`'${process.execPath}' '${project}/paste-probe.mjs'`);
+    await browser.keyboard.press("Enter");
+    await expect.poll(() => read("ready"), { timeout: 15_000 }).toBe("ready");
+
+    await browser.evaluate((text) => {
+      const input = document.querySelector('[aria-label="Terminal input"]');
+      if (!input) throw new Error("no terminal input");
+      const clipboardData = new DataTransfer();
+      clipboardData.setData("text/plain", text);
+      input.dispatchEvent(
+        new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }),
+      );
+      return null;
+    }, PASTE);
+
+    await expect
+      .poll(received, { timeout: 20_000 })
+      .toEqual({ bytes: EXPECTED.length, intact: true });
+    await app.screenshot("pasted");
+  },
+);
```

The folder `.review-history/` has notes on the past of the changed files, from main before 2026-11-09: earlier fixes, the tests that they added, and earlier bot review comments with their outcome. Each note is at the path of its source file plus `.md`. `.review-history/INDEX.md` lists them. Before you finish with a changed file, read its note. Check if this change breaks an earlier fix again or makes the same mistake in new code. Use the test names as edge cases to check. A note is a lead, not a finding: report only what the current code shows.

# Your pass

For every line the diff deletes or replaces, name the check or behavior it enforced, then find where the new code enforces it again. If nowhere, that is a candidate: a dropped guard, a lost error path, a narrowed validation, a deleted test case. Then apply the sibling principle: a guard that protects one way of reaching a state must protect every way of reaching it. For each guard the change adds or keeps, list the other paths that reach the same state and check each one.

Go through every changed file before you answer. Do not stop after the first candidate. Test code, mocks and evaluation harnesses are in scope: a mock that behaves differently from the real implementation, or an assertion that cannot fail, is a bug.

# Rules

1. The evaluation is frozen at 2026-11-15T09:24:23+01:00, when this commit was pushed for review.
2. Do not read the review comments, discussion or later commits of pull request #37103, on GitHub or anywhere else.
3. Do not use content created after 2026-11-15T09:24:23+01:00.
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
**Inspecting notes and code**
```

**shell** (completed)

```sh
git diff --name-only main...HEAD
```

Output:

```
apps/mobile/src/features/terminal/terminalInput.test.ts
apps/mobile/src/features/terminal/terminalInput.ts
apps/mobile/src/features/terminal/terminalPaste.test.ts
apps/mobile/src/features/terminal/terminalPaste.ts
apps/web/src/components/ThreadTerminalDrawer.browser.test.tsx
apps/web/src/components/ThreadTerminalDrawer.tsx
apps/web/src/components/terminal/terminalInputWriter.test.ts
apps/web/src/components/terminal/terminalInputWriter.ts
apps/web/src/state/terminalSessions.test.ts
apps/web/src/state/terminalSessions.ts
packages/client-runtime/src/state/terminalSession.ts
packages/contracts/src/terminal.test.ts
packages/contracts/src/terminal.ts
scripts/scenarios/terminal-large-paste-reaches-program.e2e.ts

```

**read** (completed)

```json
{
  "path": ".review-history/INDEX.md"
}
```

Output:

```
Read file .review-history/INDEX.md, lines 1-9
1: # Index
2: 
3: Notes on the files that this pull request changes, from main before 2026-11-09. This pull request is not included. Each note is at the path of its source file plus `.md`.
4: 
5: - apps/web/src/components/ThreadTerminalDrawer.tsx.md: 6 past fixes, 3 past bot comments.
6: - apps/web/src/state/terminalSessions.ts.md: 0 past fixes, 1 past bot comments.
7: - packages/contracts/src/terminal.ts.md: 5 past fixes, 0 past bot comments.
8: - apps/mobile/src/features/terminal/terminalInput.ts.md: 1 past fixes, 0 past bot comments.
9: - packages/client-runtime/src/state/terminalSession.ts.md: 3 past fixes, 0 past bot comments.
```

**grep** (completed)

```json
{
  "pattern": "sendTerminalInput|onData|onPaste|readTerminalSession|writableSessionGeneration",
  "path": "apps/web/src/components/ThreadTerminalDrawer.tsx"
}
```

Output:

```
Found 18 matches
/work/apps/web/src/components/ThreadTerminalDrawer.tsx:
  Line 437: function writableSessionGeneration(

  Line 618:   const readTerminalSession = useEffectEvent(() => appAtomRegistry.get(terminalSessionAtom));

  Line 626:     const generation = writableSessionGeneration(readTerminalSession(), hasTerminalWriteAccess());

  Line 718:         onData: (data) => handleData(data),

  Line 748:       const latestSession = readTerminalSession();

  Line 763:       let resizeGeneration = writableSessionGeneration(latestSession, hasTerminalWriteAccess());

  Line 766:           const nextResizeGeneration = writableSessionGeneration(session, hasTerminalWriteAccess());

  Line 930:       const sendTerminalInput = (data: string, fallbackError: string) => {

  Line 933:         const session = readTerminalSession();

  Line 934:         const generation = writableSessionGeneration(session, hasTerminalWriteAccess());

  Line 954:               writableSessionGeneration(currentSession, canWriteInput()) !== generation

  Line 971:             if (writableSessionGeneration(current, canWriteInput()) === null) return false;

  Line 1004:         const navigationData = terminalNavigationShortcutData(event);

  Line 1005:         if (navigationData !== null) {

  Line 1008:           void sendTerminalInput(navigationData, "Failed to move cursor");

  Line 1016:           void sendTerminalInput(deleteData, "Failed to delete terminal input");

  Line 1023:         void sendTerminalInput("\u000c", "Failed to clear terminal");

  Line 1080:         void sendTerminalInput(data, "Terminal write failed");

```

## Turn 2

I’m tracing the replaced input and session guards through the real terminal lifecycle, including the prior fixes recorded for these files.

**read** (completed)

```json
{
  "path": ".review-history/apps/web/src/components/ThreadTerminalDrawer.tsx.md"
}
```

Output:

```
Read file .review-history/apps/web/src/components/ThreadTerminalDrawer.tsx.md, lines 1-16
1: # apps/web/src/components/ThreadTerminalDrawer.tsx
2: 
3: This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.
4: 
5: Past fixes, newest first:
6: - 2026-11-03. Validate terminal links against filesystem metadata. Tests: "only activates terminal paths confirmed to exist on their environment", "only requests validation for a stable visible link under the pointer".
7: - 2026-11-04. Revert "fix(web): terminal controls no longer cover the first line".
8: - 2026-11-02. Terminal controls no longer cover the first line.
9: - 2026-10-30. Preserve terminal selections across unchanged redraws. Tests: "keeps a selection through redraws until the selected text changes", "reports where a selection sits after output scrolls it", "keeps a drag anchored to its text when output scrolls it mid-drag".
10: - 2026-10-30. Keep terminal close confirmations on their original thread. Tests: "closes an exited terminal on its own thread after navigating to one reusing its ID".
11: - 2026-10-27. Keep shared terminal grids in sync. Tests: "tells every attached stream the shared PTY size when attaches disagree", "gives the PTY back to the remaining viewer when the narrowest one detaches", "keeps a viewer", "follows the shared PTY grid from snapshots and activity without disturbing output".
12: 
13: Past bot comments:
14: - Lines not changed. Major. Data Integrity & Integration.
15: - Lines changed later. High. F6 can focus controls in the hidden terminal drawer instead of the next visible workspace area because this aside remains registered as a workspace area when `visible` is `false`. Reply: Confirmed: a hidden drawer collapses with `grid-rows-[0fr]` but keeps its rects, so it passed the visibility check.
16: - Lines changed later. Major. Attach errors can be dropped before they reach the terminal. Reply: Confirmed and fixed in ab785b4d29: the listener now advances `previousSession` on every notification and writes a newly changed error even when version and output are unchanged (extracted as `synchron...
```

**read** (completed)

```json
{
  "path": ".review-history/apps/web/src/state/terminalSessions.ts.md"
}
```

Output:

```
Read file .review-history/apps/web/src/state/terminalSessions.ts.md, lines 1-6
1: # apps/web/src/state/terminalSessions.ts
2: 
3: This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.
4: 
5: Past bot comments:
6: - Lines changed later. Medium. The `restart` callback in `useWebTerminalController` always rejects because `terminal.cols` and `terminal.rows` are never defined in the `TerminalAttachInput` object.
```

**read** (completed)

```json
{
  "path": ".review-history/packages/contracts/src/terminal.ts.md"
}
```

Output:

```
Read file .review-history/packages/contracts/src/terminal.ts.md, lines 1-10
1: # packages/contracts/src/terminal.ts
2: 
3: This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.
4: 
5: Past fixes, newest first:
6: - 2026-10-27. Keep shared terminal grids in sync. Tests: "tells every attached stream the shared PTY size when attaches disagree", "gives the PTY back to the remaining viewer when the narrowest one detaches", "keeps a viewer", "follows the shared PTY grid from snapshots and activity without disturbing output".
7: - 2026-10-19. Reset terminal modes a dead shell leaves in inherited history. Tests: "restores dead-process history without resetting a live terminal".
8: - 2026-10-18. Reconnecting no longer reopens a closed terminal. Tests: "resumed attaches after close never respawn until the terminal is reopened", "resumed attaches respect closes before this server has seen a terminal", "resumed attaches leave exited and evicted terminals stopped", "resumed attaches recreate terminals this server has never seen".
9: - 2026-03-10. Align terminal restart input type across IPC, WS, and server.
10: - 2026-03-05. Fix post-rebase typecheck regressions.
```

**read** (completed)

```json
{
  "path": ".review-history/apps/mobile/src/features/terminal/terminalInput.ts.md"
}
```

Output:

```
Read file .review-history/apps/mobile/src/features/terminal/terminalInput.ts.md, lines 1-6
1: # apps/mobile/src/features/terminal/terminalInput.ts
2: 
3: This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.
4: 
5: Past fixes, newest first:
6: - 2026-10-29. Apply terminal toolbar modifiers to arrow keys.
```

**read** (completed)

```json
{
  "path": ".review-history/packages/client-runtime/src/state/terminalSession.ts.md"
}
```

Output:

```
Read file .review-history/packages/client-runtime/src/state/terminalSession.ts.md, lines 1-8
1: # packages/client-runtime/src/state/terminalSession.ts
2: 
3: This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.
4: 
5: Past fixes, newest first:
6: - 2026-11-03. Terminals fit their pane again after a reconnect.
7: - 2026-10-27. Keep shared terminal grids in sync. Tests: "tells every attached stream the shared PTY size when attaches disagree", "gives the PTY back to the remaining viewer when the narrowest one detaches", "keeps a viewer", "follows the shared PTY grid from snapshots and activity without disturbing output".
8: - 2026-10-19. Reset terminal modes a dead shell leaves in inherited history. Tests: "restores dead-process history without resetting a live terminal".
```

**read** (completed)

```json
{
  "path": "apps/web/src/state/terminalSessions.ts",
  "offset": 125,
  "limit": 115
}
```

Output:

```
Read file apps/web/src/state/terminalSessions.ts, lines 125-239
125:   views.set(threadId, sessions);
126:   return sessions;
127: }
128: 
129: const EMPTY_TERMINAL_SESSION_ATOM = Atom.make(EMPTY_TERMINAL_SESSION_STATE).pipe(
130:   Atom.withLabel("web-terminal-session:empty"),
131: );
132: 
133: const decodeAttachKey = Schema.decodeUnknownOption(
134:   Schema.fromJsonString(Schema.Tuple([EnvironmentId, TerminalAttachInput])),
135: );
136: 
137: // The family key carries the whole launch so an idle atom leaves nothing behind.
138: const attachedTerminalSessionFamily = Atom.family((key: string) => {
139:   const decoded = decodeAttachKey(key);
140:   if (Option.isNone(decoded)) {
141:     return Atom.make<TerminalSessionState>({
142:       ...EMPTY_TERMINAL_SESSION_STATE,
143:       error: "Invalid terminal launch input",
144:       status: "error",
145:     }).pipe(Atom.withLabel(`web-terminal-session:${key}`));
146:   }
147:   const [environmentId, terminal] = decoded.value;
148:   type Projection = {
149:     readonly state: TerminalSessionState;
150:     readonly identity: TerminalSessionState["pty"];
151:     readonly source: TerminalSessionState["pty"];
152:     readonly canOperate: boolean;
153:   };
154:   return Atom.make((get): Projection => {
155:     const previous = Option.getOrNull(get.self<Projection>());
156:     const session = get(environmentSession.sessionStateAtom(environmentId));
157:     const canRead = sessionHasScope(session, AuthTerminalReadScope);
158:     const canOperate = sessionHasScope(session, AuthTerminalOperateScope);
159:     const attach = canOperate
160:       ? get(terminalEnvironment.attach({ environmentId, input: terminal }))
161:       : canRead
162:         ? get(
163:             terminalEnvironment.observe({
164:               environmentId,
165:               input: { threadId: terminal.threadId, terminalId: terminal.terminalId },
166:             }),
167:           )
168:         : null;
169:     const metadata = canRead
170:       ? AsyncResult.getOrElse(
171:           get(terminalEnvironment.metadata({ environmentId, input: null })),
172:           () => null,
173:         )
174:       : null;
175:     const summary =
176:       (metadata === null
177:         ? null
178:         : terminalMetadataIndex(metadata)
179:             .byThreadId.get(terminal.threadId)
180:             ?.find((candidate) => candidate.terminalId === terminal.terminalId)) ?? null;
181:     const buffer =
182:       attach === null
183:         ? EMPTY_TERMINAL_BUFFER_STATE
184:         : AsyncResult.getOrElse(attach, () => EMPTY_TERMINAL_BUFFER_STATE);
185:     // Attach is disposed when grants become read-only; its replacement snapshot is not a restart.
186:     const sameProcess = previous?.identity?.pid === buffer.pty?.pid;
187:     const newProcess =
188:       previous?.canOperate === canOperate &&
189:       previous?.source !== null &&
190:       previous?.source !== buffer.pty;
191:     const identity =
192:       buffer.pty === null
193:         ? (previous?.identity ?? null)
194:         : sameProcess && !newProcess
195:           ? previous!.identity
196:           : buffer.pty;
197:     const state = {
198:       ...combineTerminalSessionState(summary, buffer),
199:       pty: buffer.pty === null ? null : identity,
200:     };
201:     return {
202:       state:
203:         attach?._tag === "Failure"
204:           ? { ...state, error: formatEnvironmentQueryError(attach.cause), status: "error" }
205:           : state,
206:       identity,
207:       source: buffer.pty ?? previous?.source ?? null,
208:       canOperate: buffer.pty === null ? (previous?.canOperate ?? canOperate) : canOperate,
209:     };
210:   }).pipe(
211:     Atom.map((projection) => projection.state),
212:     Atom.withLabel(`web-terminal-session:${key}`),
213:   );
214: });
215: 
216: /**
217:  * One shown terminal's session: its attach (or read-only observe) buffer
218:  * combined with the metadata summary. Surfaces 
… (1178 more characters in traces.json.gz)
```

**read** (completed)

```json
{
  "path": "apps/web/src/components/ThreadTerminalDrawer.tsx",
  "offset": 425,
  "limit": 35
}
```

Output:

```
Read file apps/web/src/components/ThreadTerminalDrawer.tsx, lines 425-459
425:       disabled: !hasSelection,
426:     })),
427:     { id: "paste", label: "Paste", ...(options.readOnly ? { disabled: true } : {}) },
428:     { id: "select-all", label: "Select all" },
429:     { id: "scroll-to-bottom", label: "Jump to latest" },
430:   ];
431: }
432: 
433: /**
434:  * A writable session's output generation. A new one is a fresh PTY (or a
435:  * reconnect) that has not seen the surface's grid yet.
436:  */
437: function writableSessionGeneration(
438:   session: TerminalSessionState,
439:   canOperate: boolean,
440: ): number | null {
441:   return canOperate && session.version > 0 && session.status === "running"
442:     ? session.output.generation
443:     : null;
444: }
445: 
446: export function shouldHandleTerminalExit(
447:   current: TerminalSessionState["status"],
448:   synchronized: TerminalSessionState["status"],
449:   alreadyHandled: boolean,
450:   version: number,
451: ): boolean {
452:   return (
453:     version > 0 &&
454:     (current === "closed" || current === "exited") &&
455:     current !== synchronized &&
456:     !alreadyHandled
457:   );
458: }
459: 
[Output truncated. Continue reading with offset: 460]
```

## Turn 3

Thinking:

```
**Checking concurrent input ordering**
```

**read** (completed)

```json
{
  "path": "apps/mobile/src/features/terminal/terminalPaste.ts"
}
```

Output:

```
Read file apps/mobile/src/features/terminal/terminalPaste.ts, lines 1-61
1: import { chunkTerminalWrite } from "@t3tools/contracts";
2: 
3: import { encodeTerminalPaste } from "./terminalInput";
4: 
5: interface TerminalPasteInput {
6:   readonly readText: () => Promise<string>;
7:   readonly write: (data: string) => Promise<boolean>;
8:   readonly onReadError: (cause: unknown) => void;
9: }
10: 
11: export interface TerminalPasteSession {
12:   readonly reset: (active: boolean) => void;
13:   readonly paste: (input: TerminalPasteInput) => Promise<void>;
14: }
15: 
16: export function createTerminalPasteSession(): TerminalPasteSession {
17:   let liveTarget: object | null = null;
18:   let latestRequest = 0;
19:   let writeTail: Promise<void> = Promise.resolve();
20: 
21:   return {
22:     reset(active) {
23:       liveTarget = active ? {} : null;
24:     },
25: 
26:     async paste({ readText, write, onReadError }) {
27:       const target = liveTarget;
28:       if (target === null) {
29:         return;
30:       }
31:       const request = ++latestRequest;
32:       const isCurrent = () => liveTarget === target && latestRequest === request;
33: 
34:       let text: string;
35:       try {
36:         text = await readText();
37:       } catch (cause) {
38:         onReadError(cause);
39:         return;
40:       }
41: 
42:       if (!isCurrent()) {
43:         return;
44:       }
45: 
46:       const writePaste = async () => {
47:         for (const chunk of chunkTerminalWrite(encodeTerminalPaste(text))) {
48:           if (!isCurrent() || !(await write(chunk))) {
49:             return;
50:           }
51:         }
52:       };
53:       const queuedWrite = writeTail.then(writePaste, writePaste);
54:       writeTail = queuedWrite.then(
55:         () => undefined,
56:         () => undefined,
57:       );
58:       await queuedWrite;
59:     },
60:   };
61: }
```

**read** (completed)

```json
{
  "path": "packages/client-runtime/src/state/terminalSession.ts",
  "offset": 105,
  "limit": 140
}
```

Output:

```
Read file packages/client-runtime/src/state/terminalSession.ts, lines 105-244
105: let terminalAttachGeneration = 0;
106: 
107: /** A reinstalled attach stream must not reuse an old renderer's output cursor. */
108: export function nextTerminalAttachSeedState(): TerminalBufferState {
109:   return {
110:     ...EMPTY_TERMINAL_BUFFER_STATE,
111:     output: {
112:       ...EMPTY_TERMINAL_OUTPUT_STATE,
113:       generation: ++terminalAttachGeneration,
114:     },
115:   };
116: }
117: 
118: function terminalBufferStateFromSnapshot(
119:   snapshot: TerminalSessionSnapshot,
120:   maxBufferBytes: number,
121:   current: TerminalBufferState = EMPTY_TERMINAL_BUFFER_STATE,
122: ): TerminalBufferState {
123:   return {
124:     output: resetOutput(current.output, snapshot.history, maxBufferBytes),
125:     pty:
126:       snapshot.pid === null
127:         ? null
128:         : current.pty?.pid === snapshot.pid
129:           ? current.pty
130:           : { pid: snapshot.pid },
131:     grid: nextGrid(current.grid, snapshot),
132:     status: snapshot.status,
133:     error: null,
134:     updatedAt: snapshot.updatedAt,
135:     version: current.version + 1,
136:     lifecycleVersion: current.lifecycleVersion,
137:   };
138: }
139: 
140: function nextGrid(
141:   current: TerminalGrid | null,
142:   source: { readonly cols?: number | undefined; readonly rows?: number | undefined },
143: ): TerminalGrid | null {
144:   if (source.cols === undefined || source.rows === undefined) return current;
145:   return current?.cols === source.cols && current.rows === source.rows
146:     ? current
147:     : { cols: source.cols, rows: source.rows };
148: }
149: 
150: function latestTimestamp(left: string | null, right: string | null): string | null {
151:   if (left === null) return right;
152:   if (right === null) return left;
153:   return Date.parse(left) >= Date.parse(right) ? left : right;
154: }
155: 
156: export function combineTerminalSessionState(
157:   summary: TerminalSummary | null,
158:   buffer: TerminalBufferState,
159: ): TerminalSessionState {
160:   return {
161:     summary,
162:     output: buffer.output,
163:     pty: buffer.pty,
164:     grid: buffer.grid,
165:     status: buffer.version > 0 ? buffer.status : (summary?.status ?? buffer.status),
166:     error: buffer.error,
167:     hasRunningSubprocess: summary?.hasRunningSubprocess ?? false,
168:     updatedAt: latestTimestamp(summary?.updatedAt ?? null, buffer.updatedAt),
169:     version: buffer.version,
170:     lifecycleVersion: buffer.lifecycleVersion,
171:   };
172: }
173: 
174: export function applyTerminalAttachStreamEvent(
175:   current: TerminalBufferState,
176:   event: TerminalAttachStreamEvent,
177:   maxBufferBytes = DEFAULT_MAX_TERMINAL_BUFFER_BYTES,
178: ): TerminalBufferState {
179:   switch (event.type) {
180:     case "snapshot": {
181:       if (current.version === 0) {
182:         return terminalBufferStateFromSnapshot(event.snapshot, maxBufferBytes, current);
183:       }
184:       // A later snapshot is a new server attachment, as after a socket reconnect. It starts a
185:       // new generation because viewers replay their measured grid once per generation.
186:       const reattached = {
187:         ...current,
188:         output: { ...current.output, generation: ++terminalAttachGeneration },
189:       };
190:       return {
191:         ...terminalBufferStateFromSnapshot(event.snapshot, maxBufferBytes, reattached),
192:         lifecycleVersion: current.lifecycleVersion + 1,
193:       };
194:     }
195:     case "restarted":
196:       return {
197:         ...terminalBufferStateFromSnapshot(event.snapshot, maxBufferBytes, {
198:           ...current,
199:           pty: null,
200:         }),
201:         lifecycleVersion: current.lifecycleVersion + 1,
202:       };
203:     case "output":
204:       return {
205:         ...current,
206:         output: appendOutput(current.output, event.data, maxBufferBytes),
207:         status: c
… (1152 more characters in traces.json.gz)
```

**read** (completed)

```json
{
  "path": "apps/web/src/components/terminal/terminalInputWriter.ts"
}
```

Output:

```
Read file apps/web/src/components/terminal/terminalInputWriter.ts, lines 1-113
1: import { chunkTerminalWrite } from "@t3tools/contracts";
2: 
3: /** Sends one chunk of terminal input; resolves false when it failed and the rest should drop. */
4: type SendTerminalChunk = (chunk: string) => Promise<boolean | "not-dispatched">;
5: 
6: /**
7:  * Orders one terminal's input into writes that fit `terminal.write`. A split write goes one chunk
8:  * per round trip and later input waits behind it; small writes use a bounded immediate window.
9:  */
10: export function createTerminalInputWriter(onIdle = () => {}) {
11:   let pending: Promise<void> | null = null;
12:   // Allow typing ahead of acknowledgements without letting stalled RPCs grow without bound.
13:   const immediate = new Set<Promise<void>>();
14:   const maxImmediateWrites = 8;
15: 
16:   let closeInterruptedPaste: (() => Promise<boolean>) | null = null;
17:   const closePaste = async () => {
18:     if (closeInterruptedPaste === null) return true;
19:     if (!(await closeInterruptedPaste())) return false;
20:     closeInterruptedPaste = null;
21:     return true;
22:   };
23: 
24:   const sendChunks = async (
25:     data: string,
26:     chunks: ReadonlyArray<string>,
27:     send: SendTerminalChunk,
28:     recover: () => Promise<boolean>,
29:     interrupted: () => void,
30:   ) => {
31:     if (closeInterruptedPaste !== null && !(await closePaste())) {
32:       interrupted();
33:       return;
34:     }
35:     const bracketed =
36:       chunks.length > 1 && data.startsWith("\x1b[200~") && data.endsWith("\x1b[201~");
37:     let opened = false;
38:     try {
39:       for (const chunk of chunks) {
40:         const result = await send(chunk);
41:         if (result !== true) {
42:           if (result !== "not-dispatched") opened = bracketed;
43:           if (chunks.length > 1) interrupted();
44:           return;
45:         }
46:         opened = bracketed;
47:       }
48:       opened = false;
49:     } finally {
50:       if (opened) {
51:         closeInterruptedPaste = recover;
52:         await closePaste();
53:       }
54:     }
55:   };
56: 
57:   return (
58:     data: string,
59:     send: SendTerminalChunk,
60:     recover: () => Promise<boolean> = async () => (await send("\x1b[201~")) === true,
61:     interrupted = () => {},
62:   ): Promise<void> => {
63:     const idle = () => {
64:       if (pending === null && immediate.size === 0 && closeInterruptedPaste === null) onIdle();
65:     };
66:     const chunks = chunkTerminalWrite(data);
67:     const run = () => sendChunks(data, chunks, send, recover, interrupted);
68:     if (
69:       pending === null &&
70:       closeInterruptedPaste === null &&
71:       chunks.length === 1 &&
72:       immediate.size < maxImmediateWrites
73:     ) {
74:       const current = run();
75:       immediate.add(current);
76:       void current.then(
77:         () => {
78:           immediate.delete(current);
79:           idle();
80:         },
81:         () => {
82:           immediate.delete(current);
83:           idle();
84:         },
85:       );
86:       return current;
87:     }
88:     const previous = pending ?? (immediate.size > 0 ? Promise.allSettled(immediate) : null);
89:     const current = previous === null ? run() : previous.then(run, run);
90:     pending = current;
91:     const reset = () => {
92:       if (pending === current) pending = null;
93:       idle();
94:     };
95:     void current.then(reset, reset);
96:     return current;
97:   };
98: }
99: 
100: const writers = new Map<string, ReturnType<typeof createTerminalInputWriter>>();
101: 
102: /** Retain ordering and framing obligations until acknowledged, across terminal view remounts. */
103: export function terminalInputWriter(key: string, retain: () => () => void) {
104:   const existing = writers.get(key);
105:   if (existing) return existing;
106:   const release = retain();
107:   const writer = createTerminalInputWriter(() => 
… (157 more characters in traces.json.gz)
```

**grep** (completed)

```json
{
  "pattern": "terminalInputWriter\\(|attachedTerminalSessionAtom\\(",
  "path": "apps/web/src"
}
```

Output:

```
Found 7 matches
/work/apps/web/src/state/terminalSessions.ts:
  Line 221: export function attachedTerminalSessionAtom(


/work/apps/web/src/state/terminalSessions.test.ts:
  Line 179:     const atom = attachedTerminalSessionAtom(environmentA, {

  Line 205:     const atom = attachedTerminalSessionAtom(environmentA, input);

  Line 206:     expect(attachedTerminalSessionAtom(environmentA, { ...input })).toBe(atom);


/work/apps/web/src/components/ThreadTerminalDrawer.tsx:
  Line 607:   const terminalSessionAtom = attachedTerminalSessionAtom(environmentId, {

  Line 937:         const writeInput = terminalInputWriter(


/work/apps/web/src/components/terminal/terminalInputWriter.ts:
  Line 103: export function terminalInputWriter(key: string, retain: () => () => void) {

```

**grep** (completed)

```json
{
  "pattern": "terminal\\.write|TerminalWrite",
  "path": "apps/server/src/terminal",
  "limit": 60
}
```

Output:

```
Found 6 matches
/work/apps/server/src/terminal/Manager.ts:
  Line 23:   TerminalWriteError,

  Line 37:   type TerminalWriteInput,

  Line 96:   TerminalWriteError,

  Line 219:     readonly write: (input: TerminalWriteInput) => Effect.Effect<void, TerminalError>;

  Line 3609:   const write: TerminalManager["Service"]["write"] = Effect.fn("terminal.write")(function* (input) {

  Line 3624:         new TerminalWriteError({

```

## Turn 4

Thinking:

```
**Checking reconnect framing behavior**
```

**read** (completed)

```json
{
  "path": "apps/web/src/state/use-atom-command.ts"
}
```

Output:

```
Read file apps/web/src/state/use-atom-command.ts, lines 1-21
1: import { RegistryContext } from "@effect/atom-react";
2: import {
3:   type AtomCommand,
4:   type AtomCommandOptions,
5:   type AtomCommandResult,
6:   runAtomCommand,
7: } from "@t3tools/client-runtime/state/runtime";
8: import { useContext } from "react";
9: 
10: export function useAtomCommand<A, E, W>(
11:   command: AtomCommand<W, A, E>,
12:   options?: string | AtomCommandOptions,
13: ): (value: W) => Promise<AtomCommandResult<A, E>> {
14:   const registry = useContext(RegistryContext);
15:   const label = typeof options === "string" ? options : (options?.label ?? command.label);
16:   const reportFailure = typeof options === "string" ? true : (options?.reportFailure ?? true);
17:   const reportDefect = typeof options === "string" ? true : (options?.reportDefect ?? true);
18: 
19:   return (value: W) =>
20:     runAtomCommand(registry, command, value, { label, reportFailure, reportDefect });
21: }
```

**read** (completed)

```json
{
  "path": "apps/web/src/components/ThreadTerminalDrawer.tsx",
  "offset": 580,
  "limit": 60
}
```

Output:

```
Read file apps/web/src/components/ThreadTerminalDrawer.tsx, lines 580-639
580:   const selectionActionRequestIdRef = useRef(0);
581:   const readKeybindings = useEffectEvent(() => keybindings);
582:   const readThreadShortcutContext = useEffectEvent(() => threadShortcutContext(threadRef));
583:   const handleSessionExited = useEffectEvent(() => {
584:     if (hasTerminalWriteAccess()) onSessionExited();
585:   });
586:   const handleAddTerminalContext = useEffectEvent((selection: TerminalContextSelection) => {
587:     onAddTerminalContext?.(selection);
588:   });
589:   const canAddSelectionToChat = useEffectEvent(() => onAddTerminalContext !== undefined);
590:   const readTerminalLabel = useEffectEvent(() => terminalLabel);
591:   const terminalFontFamily = useClientSettings((settings) =>
592:     resolveTerminalFontPreference({
593:       advanced: advancedTypography,
594:       code: settings.fontFamilyCode,
595:       terminal: settings.fontFamilyTerminal,
596:     }),
597:   );
598:   const terminalFontSize = useClientSettings((settings) =>
599:     resolveTerminalFontSizePreference({
600:       advanced: advancedTypography,
601:       code: settings.fontSizeCode,
602:       terminal: settings.fontSizeTerminal,
603:     }),
604:   );
605:   const terminalFontRef = useRef({ family: terminalFontFamily, size: terminalFontSize });
606:   // Keyed by the launch (see TerminalViewport), so the atom is fixed for this surface.
607:   const terminalSessionAtom = attachedTerminalSessionAtom(environmentId, {
608:     threadId,
609:     terminalId,
610:     cwd,
611:     ...(worktreePath !== undefined ? { worktreePath } : {}),
612:     ...(runtimeEnv ? { env: runtimeEnv } : {}),
613:     ...(providerInstanceId ? { providerInstanceId } : {}),
614:   });
615:   // Attaching starts with the viewport, while the WASM surface is still loading;
616:   // the surface reads the session itself, so output chunks never re-render here.
617:   useAtomMount(terminalSessionAtom);
618:   const readTerminalSession = useEffectEvent(() => appAtomRegistry.get(terminalSessionAtom));
619:   const subscribeTerminalSession = useEffectEvent(
620:     (listener: (session: TerminalSessionState) => void) =>
621:       appAtomRegistry.subscribe(terminalSessionAtom, listener),
622:   );
623:   // The surface reports a resent grid like any other, so the next report is the retry.
624:   const resizeRetryGenerationRef = useRef<number | null>(null);
625:   const resizeTerminal = useEffectEvent(async (cols: number, rows: number) => {
626:     const generation = writableSessionGeneration(readTerminalSession(), hasTerminalWriteAccess());
627:     const retry = generation !== null && generation === resizeRetryGenerationRef.current;
628:     resizeRetryGenerationRef.current = null;
629:     if (generation === null) return;
630:     const result = await runTerminalResize({
631:       environmentId,
632:       input: { threadId, terminalId, cols, rows },
633:     });
634:     // Resend the current grid, not this one: a newer resize may already be queued behind it.
635:     if (!retry && result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
636:       resizeRetryGenerationRef.current = generation;
637:       terminalRef.current?.resendSize();
638:     }
639:   });
[Output truncated. Continue reading with offset: 640]
```

**read** (completed)

```json
{
  "path": "apps/server/src/terminal/Manager.ts",
  "offset": 3600,
  "limit": 52
}
```

Output:

```
Read file apps/server/src/terminal/Manager.ts, lines 3600-3651
3600:             unsubscribe?.();
3601:             unsubscribe = null;
3602:           }),
3603:           () => Effect.failCause(cause),
3604:         ),
3605:       ),
3606:     );
3607:   };
3608: 
3609:   const write: TerminalManager["Service"]["write"] = Effect.fn("terminal.write")(function* (input) {
3610:     const terminalId = input.terminalId;
3611:     const session = yield* requireSession(input.threadId, terminalId);
3612:     const process = session.process;
3613:     if (!process || session.status !== "running") {
3614:       if (session.status === "exited") return;
3615:       return yield* new TerminalNotRunningError({
3616:         threadId: input.threadId,
3617:         terminalId,
3618:       });
3619:     }
3620:     session.inputCount += 1;
3621:     yield* Effect.try({
3622:       try: () => process.write(input.data),
3623:       catch: (cause) =>
3624:         new TerminalWriteError({
3625:           threadId: input.threadId,
3626:           terminalId,
3627:           terminalPid: process.pid,
3628:           cause,
3629:         }),
3630:     });
3631:   });
3632: 
3633:   const resizeLocked = Effect.fn("terminal.resize")(function* (
3634:     input: TerminalResizeInput,
3635:     viewerId: string | undefined,
3636:   ) {
3637:     const sessionKey = toSessionKey(input.threadId, input.terminalId);
3638:     const viewer =
3639:       viewerId === undefined ? undefined : terminalViewers.get(sessionKey)?.get(viewerId);
3640:     if (viewer) {
3641:       viewer.grid = { cols: input.cols, rows: input.rows };
3642:       return yield* applySharedGrid(input.threadId, input.terminalId);
3643:     }
3644:     // A caller that is not attached cannot override the viewers that are.
3645:     if (sharedViewerGrid(sessionKey)) return;
3646:     const session = yield* getSession(input.threadId, input.terminalId);
3647:     if (Option.isNone(session)) {
3648:       return;
3649:     }
3650:     const process = session.value.process;
3651:     if (
[Output truncated. Continue reading with offset: 3652]
```

**grep** (completed)

```json
{
  "pattern": "bracketedPaste|\\[200~|paste\\(",
  "path": "apps/web/src",
  "limit": 100
}
```

Output:

```
Found 23 matches
/work/apps/web/src/composer-undo-grouping.test.ts:
  Line 106:     const editor = composer().type("see ").paste("pasted text").type(" ok");


/work/apps/web/src/terminal/ghostty/surface.test.ts:
  Line 468:   function paste(surface: GhosttyTerminalSurface, text: string) {

  Line 486:     if (first === "native") paste(surface, "echo hi");

  Line 488:     if (first === "clipboard") paste(surface, "echo hi");

  Line 511:       paste(surface, "echo hi");


/work/apps/web/src/composer-rich-text-doc.test.ts:
  Line 909:   function paste(prompt: string | ProseMirrorNode, pasted: string, pathQueryActive = true) {

  Line 938:       const doc = paste("Open @", path);

  Line 945:     const doc = paste("Open @", "src/__test__.tsx and **this**\n- [ ] then __that__");

  Line 954:     const doc = paste("Open @", "__hello__ world", false);

  Line 960:     const doc = paste("Open @", "src/a.ts - not a list item");

  Line 966:     expect(boldText(paste("Open ", "__test__ now"))).toEqual(["test"]);

  Line 967:     expect(boldText(paste("Open @a ", "__b__"))).toEqual(["b"]);

  Line 968:     expect(boldText(paste("Open @", " __b__"))).toEqual(["b"]);

  Line 972:     const doc = paste("Open @**src/**", "__test__.tsx");

  Line 989:     expect(boldText(paste(chipLast, "__b__"))).toEqual(["b"]);


/work/apps/web/src/components/terminal/terminalInputWriter.test.ts:
  Line 37:     const data = `\x1b[200~${paste(100_000)}\x1b[201~`;

  Line 52:     const large = `\x1b[200~${"p".repeat(70_000)}\x1b[201~`;

  Line 115:     const large = `\x1b[200~${"p".repeat(140_000)}\x1b[201~`;

  Line 141:     const large = `\x1b[200~${"p".repeat(70_000)}\x1b[201~`;

  Line 159:     const large = `\x1b[200~${"p".repeat(70_000)}\x1b[201~`;


/work/apps/web/src/components/terminal/terminalInputWriter.ts:
  Line 36:       chunks.length > 1 && data.startsWith("\x1b[200~") && data.endsWith("\x1b[201~");


/work/apps/web/src/components/ThreadTerminalDrawer.browser.test.tsx:
  Line 456:     const large = `\x1b[200~${"p".repeat(70_000)}\x1b[201~`;

  Line 490:   const large = `\x1b[200~${"p".repeat(70_000)}\x1b[201~`;

```

**read** (completed)

```json
{
  "path": "apps/web/src/components/ThreadTerminalDrawer.tsx",
  "offset": 1050,
  "limit": 100
}
```

Output:

```
Read file apps/web/src/components/ThreadTerminalDrawer.tsx, lines 1050-1149
1050:             return;
1051:           }
1052:           void openLinkInPreview(text, event.metaKey || event.ctrlKey, fallbackToBrowser).catch(
1053:             (error: unknown) => {
1054:               toastManager.add(
1055:                 stackedThreadToast({
1056:                   type: "error",
1057:                   title: "Unable to open link",
1058:                   description: error instanceof Error ? error.message : "An error occurred.",
1059:                 }),
1060:               );
1061:             },
1062:           );
1063:           return;
1064:         }
1065:         const target = resolveTerminalLinkTarget(text, cwd);
1066:         void (async () => {
1067:           const result = await openTerminalPath(target);
1068:           if (result._tag === "Success" || isAtomCommandInterrupted(result)) {
1069:             return;
1070:           }
1071:           const error = squashAtomCommandFailure(result);
1072:           writeSystemMessage(
1073:             latestTerminal,
1074:             error instanceof Error ? error.message : "Unable to open path",
1075:           );
1076:         })();
1077:       }
1078: 
1079:       function handleData(data: string): void {
1080:         void sendTerminalInput(data, "Terminal write failed");
1081:       }
1082: 
1083:       const themeObserver = new MutationObserver(() => {
1084:         const activeTerminal = terminalRef.current;
1085:         if (!activeTerminal) return;
1086:         activeTerminal.setTheme(terminalThemeFromApp(containerRef.current));
1087:       });
1088:       themeObserver.observe(document.documentElement, {
1089:         attributes: true,
1090:         attributeFilter: ["class", "style"],
1091:       });
1092:       setupCleanups.push(() => themeObserver.disconnect());
1093: 
1094:       const fitTimer = window.setTimeout(() => {
1095:         const activeTerminal = terminalRef.current;
1096:         if (!activeTerminal) return;
1097:         const wasAtBottom = activeTerminal.isAtBottom();
1098:         activeTerminal.fit();
1099:         if (wasAtBottom) {
1100:           activeTerminal.scrollToBottom();
1101:         }
1102:       }, 30);
1103:       setupCleanups.push(() => window.clearTimeout(fitTimer));
1104: 
1105:       const cleanups = setupCleanups;
1106:       setupCleanups = [];
1107:       setupTerminal = null;
1108:       return () => {
1109:         for (const cleanup of cleanups.toReversed()) cleanup();
1110:         if (terminalRef.current === terminal) terminalRef.current = null;
1111:         terminal.dispose();
1112:       };
1113:     };
1114: 
1115:     void setup()
1116:       .then((nextTeardown) => {
1117:         if (cancelled) {
1118:           nextTeardown?.();
1119:           return;
1120:         }
1121:         teardown = nextTeardown;
1122:       })
1123:       .catch((error: unknown) => {
1124:         for (const cleanup of setupCleanups.toReversed()) cleanup();
1125:         setupCleanups = [];
1126:         if (terminalRef.current === setupTerminal) terminalRef.current = null;
1127:         setupTerminal?.dispose();
1128:         setupTerminal = null;
1129:         if (cancelled) return;
1130:         const message =
1131:           error instanceof Error ? error.message : "Unable to initialize libghostty-vt";
1132:         mount.textContent = `${message}. Close and reopen the terminal to retry.`;
1133:       });
1134: 
1135:     return () => {
1136:       cancelled = true;
1137:       const hadFocus = mount.contains(document.activeElement);
1138:       teardown?.();
1139:       if (hasTerminalWriteAccess() && hadFocus && mount.isConnected) {
1140:         mount.focus({ preventScroll: true });
1141:       }
1142:     };
1143:   }, [cwd, environmentId, terminalId, terminalSessionAtom, threadId]);
1144: 
1145:   const attachContainer = (mount: HTMLDivElement) => {
1146:     containerRef.current = mount;
1147:     const focus =
… (118 more characters in traces.json.gz)
```

## Turn 5

Thinking:

```
**Reviewing recovery edge cases**
```

**grep** (completed)

```json
{
  "pattern": "onData\\(|encodePaste|pasteText|paste\\(",
  "path": "apps/web/src/terminal/ghostty",
  "limit": 100
}
```

Output:

```
Found 17 matches
/work/apps/web/src/terminal/ghostty/core.ts:
  Line 581:   encodePaste(data: string): string {


/work/apps/web/src/terminal/ghostty/surface.ts:
  Line 986:     const encoded = this.core.encodePaste(text);

  Line 987:     if (encoded.length > 0) this.options.onData(encoded);

  Line 1190:             this.options.onData(this.core.encodePaste(text));

  Line 1203:     this.options.onData(data);

  Line 1225:     this.options.onData(data);

  Line 1258:     if (data.length > 0) this.options.onData(data);

  Line 1312:     this.options.onData(this.core.encodePaste(data));

  Line 1324:     if (data.length > 0) this.options.onData(data);

  Line 1343:     if (data.length > 0) this.options.onData(data);

  Line 1767:       this.options.onData(terminalWheelArrowData(rows, this.core.isApplicationCursorKeys()));

  Line 2270:     if (resolution.send) this.options.onData(data);


/work/apps/web/src/terminal/ghostty/core.test.ts:
  Line 129:     expect(core.encodePaste("\ufeffsample")).toBe("\ufeffsample");


/work/apps/web/src/terminal/ghostty/surface.test.ts:
  Line 468:   function paste(surface: GhosttyTerminalSurface, text: string) {

  Line 486:     if (first === "native") paste(surface, "echo hi");

  Line 488:     if (first === "clipboard") paste(surface, "echo hi");

  Line 511:       paste(surface, "echo hi");

```

**grep** (completed)

```json
{
  "pattern": "runAtomCommand",
  "path": "packages/client-runtime/src/state",
  "limit": 30
}
```

Output:

```
Found 18 matches
/work/packages/client-runtime/src/state/attachments.ts:
  Line 15:   runAtomCommand,

  Line 103:   void runAtomCommand(

  Line 143:   const minted = await runAtomCommand(


/work/packages/client-runtime/src/state/usage.ts:
  Line 7: import { executeAtomQuery, runAtomCommand, squashAtomCommandFailure } from "./runtime.ts";

  Line 76:         const ratesResult = await runAtomCommand(


/work/packages/client-runtime/src/state/runtime.ts:
  Line 338: export async function runAtomCommand<W, A, E>(


/work/packages/client-runtime/src/state/threadVisits.ts:
  Line 6: import { type AtomCommand, runAtomCommand } from "./runtime.ts";

  Line 98:         void runAtomCommand(


/work/packages/client-runtime/src/state/terminal.test.ts:
  Line 20: import { runAtomCommand } from "./runtime.ts";

  Line 122:     await runAtomCommand(registry, write, {


/work/packages/client-runtime/src/state/vcsStatusRevalidation.ts:
  Line 5: import { type AtomCommand, type AtomCommandResult, runAtomCommand } from "./runtime.ts";

  Line 33:       const result = await runAtomCommand(


/work/packages/client-runtime/src/state/terminal.ts:
  Line 23:   runAtomCommand,

  Line 276:   let shellResized: ReturnType<typeof runAtomCommand> | null = null;

  Line 281:     const resized = runAtomCommand(registry, atoms.resize, {

  Line 310:       void runAtomCommand(registry, atoms.write, {

  Line 332:       void runAtomCommand(registry, atoms.close, {

  Line 342:       const result = await runAtomCommand(registry, atoms.open, {

```

**read** (completed)

```json
{
  "path": "apps/web/src/components/ThreadTerminalDrawer.tsx",
  "offset": 680,
  "limit": 115
}
```

Output:

```
Read file apps/web/src/components/ThreadTerminalDrawer.tsx, lines 680-794
680:       linkMetadataQuery,
681:       () => terminalRef.current?.refreshLinkActivation(),
682:       { immediate: true },
683:     );
684:   }, [linkMetadataQuery]);
685: 
686:   // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- pushes visibility into the terminal surface before paint and consumes focus requests made while hidden
687:   useLayoutEffect(() => {
688:     visibleRef.current = visible;
689:     terminalRef.current?.setVisible(visible);
690:     // A request made while this viewport was hidden could not focus it.
691:     if (visible) consumePendingTerminalFocus(threadRef, terminalId);
692:   }, [terminalId, threadRef, visible]);
693: 
694:   // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- applies font family and size changes to the live Ghostty terminal surface
695:   useEffect(() => {
696:     const current = terminalFontRef.current;
697:     if (current.family === terminalFontFamily && current.size === terminalFontSize) return;
698:     terminalFontRef.current = { family: terminalFontFamily, size: terminalFontSize };
699:     void terminalRef.current?.setFont(terminalFontOptions(terminalFontFamily, terminalFontSize));
700:   }, [terminalFontFamily, terminalFontSize]);
701: 
702:   // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- creates the Ghostty terminal in the mount node and subscribes it to the terminal session
703:   useEffect(() => {
704:     const mount = containerRef.current;
705:     if (!mount) return;
706: 
707:     const localApi = readLocalApi();
708:     let cancelled = false;
709:     let teardown: (() => void) | null = null;
710:     let setupTerminal: GhosttyTerminalSurface | null = null;
711:     let setupCleanups: Array<() => void> = [];
712: 
713:     const setup = async (): Promise<(() => void) | null> => {
714:       const setupFont = terminalFontRef.current;
715:       const terminalOptions = withLiveVisibility(visibleRef, {
716:         theme: terminalThemeFromApp(mount),
717:         font: terminalFontOptions(setupFont.family, setupFont.size),
718:         onData: (data) => handleData(data),
719:         onResize: (cols, rows) => void resizeTerminal(cols, rows),
720:         onSelectionChange: () => {},
721:         beforeKey: (event) => handleBeforeKey(event),
722:         onLinkActivate: (text, event) => handleLinkActivate(text, event),
723:         canActivateLink: (text) => canActivateTerminalLink(text),
724:         validateLink: (text) => validateTerminalLink(text),
725:         onLinkHover: (text) => setLinkPath(text !== null && !isTerminalUrl(text) ? text : null),
726:         // Surface listeners start before WASM loading finishes and the terminal handler exists.
727:         onContextMenu: (event) => {
728:           if (terminalRef.current) void showTerminalContextMenu(event);
729:         },
730:       });
731:       const terminal = await GhosttyTerminalSurface.create(mount, terminalOptions);
732:       if (cancelled) {
733:         terminal.dispose();
734:         return null;
735:       }
736:       terminal.setVisible(visibleRef.current);
737:       // Re-read theme changes during WASM loading, before the observer was installed.
738:       terminal.setTheme(terminalThemeFromApp(mount));
739:       setupTerminal = terminal;
740:       terminalRef.current = terminal;
741:       terminal.input.setAttribute("data-workspace-focus-default", "");
742:       terminal.input.readOnly = !hasTerminalWriteAccess();
743:       // Reapply font settings hydrated during loading, when terminalRef was null.
744:       const currentFont = terminalFontRef.current;
745:       if (currentFont.family !== setupFont.family || currentFont.size !== setupFont.size) {
746:         void terminal.setFont(terminalFontOptions(currentFont.family, currentFont.size));
747:       }
748:       const latestSession = readTerminalSession();
749:       terminal.setSharedGrid(latestSession.grid);

… (2245 more characters in traces.json.gz)
```

**read** (completed)

```json
{
  "path": "apps/web/src/state/terminalSessions.test.ts",
  "offset": 1,
  "limit": 230
}
```

Output:

```
Read file apps/web/src/state/terminalSessions.test.ts, lines 1-211
1: import { describe, expect, it, vi } from "vite-plus/test";
2: import { EnvironmentId, ThreadId, type TerminalSummary } from "@t3tools/contracts";
3: import { selectRunningSubprocessTerminalIds } from "@t3tools/client-runtime/state/terminal";
4: import * as Cause from "effect/Cause";
5: import * as Option from "effect/Option";
6: import { AsyncResult, AtomRegistry } from "effect/reactivity";
7: 
8: import {
9:   attachedTerminalSessionAtom,
10:   knownTerminalSessionsAtom,
11:   selectKnownTerminalSessions,
12: } from "./terminalSessions";
13: 
14: const attachCalls = vi.hoisted(() => [] as unknown[]);
15: const metadataAtom = await vi.hoisted(async () => {
16:   const { AsyncResult, Atom } = await import("effect/reactivity");
17:   return Atom.make<AsyncResult.AsyncResult<ReadonlyArray<TerminalSummary>>>(
18:     AsyncResult.initial(true),
19:   );
20: });
21: const grants = await vi.hoisted(async () => {
22:   const { Atom } = await import("effect/reactivity");
23:   return Atom.make(true);
24: });
25: const projectionFixture = vi.hoisted(() => ({ snapshots: false }));
26: vi.mock("./terminal", async () => {
27:   const { AsyncResult, Atom } = await import("effect/reactivity");
28:   const { applyTerminalAttachStreamEvent, EMPTY_TERMINAL_BUFFER_STATE } =
29:     await import("@t3tools/client-runtime/state/terminal");
30:   const buffer = () =>
31:     applyTerminalAttachStreamEvent(EMPTY_TERMINAL_BUFFER_STATE, {
32:       type: "snapshot",
33:       snapshot: {
34:         threadId: "thread-a",
35:         terminalId: "terminal-1",
36:         cwd: "/repo",
37:         worktreePath: null,
38:         status: "running",
39:         pid: 123,
40:         history: "",
41:         exitCode: null,
42:         exitSignal: null,
43:         label: "Terminal",
44:         updatedAt: "2026-11-15T00:00:00.000Z",
45:       },
46:     });
47:   const attach = Atom.family(() =>
48:     Atom.make(() =>
49:       projectionFixture.snapshots ? AsyncResult.success(buffer()) : AsyncResult.initial(true),
50:     ).pipe(Atom.setIdleTTL(0)),
51:   );
52:   const observe = Atom.family(() => Atom.make(() => AsyncResult.success(buffer())));
53:   return {
54:     terminalEnvironment: {
55:       attach: (request: unknown) => {
56:         attachCalls.push(request);
57:         return attach("terminal");
58:       },
59:       observe: () => observe("terminal"),
60:       metadata: () => metadataAtom,
61:     },
62:   };
63: });
64: vi.mock("./session", async () => {
65:   return {
66:     environmentSession: { sessionStateAtom: () => grants },
67:     sessionHasScope: (operate: boolean, scope: string) => scope !== "terminal:operate" || operate,
68:     useEnvironmentScope: () => true,
69:   };
70: });
71: 
72: const environmentA = EnvironmentId.make("environment-a");
73: const threadA = ThreadId.make("thread-a");
74: const threadB = ThreadId.make("thread-b");
75: 
76: function summary(
77:   threadId: string,
78:   terminalId: string,
79:   changes: Partial<TerminalSummary> = {},
80: ): TerminalSummary {
81:   return {
82:     threadId,
83:     terminalId,
84:     cwd: "/repo",
85:     worktreePath: null,
86:     status: "running",
87:     pid: 123,
88:     exitCode: null,
89:     exitSignal: null,
90:     hasRunningSubprocess: true,
91:     label: "Terminal",
92:     updatedAt: "2026-09-04T00:00:00.000Z",
93:     ...changes,
94:   };
95: }
96: 
97: describe("selectKnownTerminalSessions", () => {
98:   it("changes only the affected group and preserves earlier snapshots", () => {
99:     const first = summary(threadA, "terminal-1");
100:     const second = summary(threadA, "terminal-2");
101:     const other = summary(threadB, "terminal-1");
102:     const metadata = [first, second, other];
103:     const beforeA = selectKnownTerminalSessions(metadata, environmentA, threadA);
104:     const beforeB = selectKnownTerminalSessions(metadata, environmentA, threadB);
105:     Object.free
… (4669 more characters in traces.json.gz)
```

## Turn 6

Thinking:

```
**Documenting the restart race**
```

Thinking:

```
**Inspecting clearOutput behavior**
```

**grep** (completed)

```json
{
  "pattern": "function clearOutput|function resetOutput",
  "path": "packages/client-runtime/src/state"
}
```

Output:

```
Found 2 matches
/work/packages/client-runtime/src/state/terminalOutput.ts:
  Line 255: function resetOutput(

  Line 282: function clearOutput(current: TerminalOutputState, maxBufferBytes: number): TerminalOutputState {

```

**read** (completed)

```json
{
  "path": "packages/client-runtime/src/state/runtime.ts",
  "offset": 338,
  "limit": 70
}
```

Output:

```
Read file packages/client-runtime/src/state/runtime.ts, lines 338-407
338: export async function runAtomCommand<W, A, E>(
339:   registry: AtomRegistry.AtomRegistry,
340:   command: AtomCommand<W, A, E>,
341:   input: W,
342:   options: AtomCommandOptions = {},
343:   reporter: AtomCommandReporter = console,
344: ): Promise<AtomCommandResult<A, E>> {
345:   const result = await settleAtomCommandResult(() => command.run(registry, input));
346:   reportAtomCommandResult(result, { ...options, label: options.label ?? command.label }, reporter);
347:   return result;
348: }
349: 
350: export function mapAtomCommandResult<A, E, B>(
351:   result: AtomCommandResult<A, E>,
352:   map: (value: A) => B,
353: ): AtomCommandResult<B, E> {
354:   return result._tag === "Success"
355:     ? AsyncResult.success(map(result.value))
356:     : AsyncResult.failure(result.cause);
357: }
358: 
359: export function isAtomCommandInterrupted(result: AtomCommandResult<unknown, unknown>): boolean {
360:   return result._tag === "Failure" && Cause.hasInterruptsOnly(result.cause);
361: }
362: 
363: export function squashAtomCommandFailure(result: {
364:   readonly cause: Cause.Cause<unknown>;
365: }): unknown {
366:   return Cause.squash(result.cause);
367: }
368: 
369: export async function settleAsyncResult<A, E>(
370:   execute: () => Promise<Exit.Exit<A, E>>,
371: ): Promise<SettledAsyncResult<A, E>> {
372:   try {
373:     return AsyncResult.fromExit(await execute());
374:   } catch (defect) {
375:     return AsyncResult.failure(Cause.die(defect));
376:   }
377: }
378: 
379: async function executeAtomCommand<A, E>(
380:   execute: () => Promise<Exit.Exit<A, E>>,
381:   options: AtomCommandOptions = {},
382:   reporter: AtomCommandReporter = console,
383: ): Promise<AtomCommandResult<A, E>> {
384:   const result = await settleAsyncResult(execute);
385:   reportAtomCommandResult(result, options, reporter);
386:   return result;
387: }
388: 
389: export interface AtomQueryOptions extends AtomCommandOptions {
390:   /**
391:    * Force a fresh execution instead of accepting a value the atom already
392:    * holds (e.g. an SWR-cached result within its stale window). Used by
393:    * verification flows where a cached failure must not satisfy a retry.
394:    */
395:   readonly refresh?: boolean;
396:   readonly signal?: AbortSignal;
397: }
398: 
399: export async function executeAtomQuery<A, E>(
400:   registry: AtomRegistry.AtomRegistry,
401:   atom: Atom.Atom<AsyncResult.AsyncResult<A, E>>,
402:   options: AtomQueryOptions = {},
403:   reporter: AtomCommandReporter = console,
404: ): Promise<AtomCommandResult<A, E>> {
405:   const query = Effect.scoped(
406:     Effect.gen(function* () {
407:       yield* AtomRegistry.mount(registry, atom);
[Output truncated. Continue reading with offset: 408]
```

**read** (completed)

```json
{
  "path": "apps/web/src/terminal/ghostty/core.ts",
  "offset": 570,
  "limit": 32
}
```

Output:

```
Read file apps/web/src/terminal/ghostty/core.ts, lines 570-601
570:         this.keyEvent,
571:         output,
572:         outputSize,
573:         written,
574:       ),
575:     );
576:     this.runtime.call("ghostty_wasm_free_usize", written);
577:     if (textPointer !== 0) this.runtime.free(textPointer, textBytes.length);
578:     return encoded;
579:   }
580: 
581:   encodePaste(data: string): string {
582:     this.ensureActive();
583:     const input = encoder.encode(data);
584:     if (input.length === 0) return "";
585:     const inputPointer = this.runtime.alloc(input.length);
586:     this.runtime.bytes(inputPointer, input.length).set(input);
587:     const bracketed = this.modeEnabled(2004);
588:     const written = this.runtime.call("ghostty_wasm_alloc_usize");
589:     let encoded = "";
590:     const sizeResult = this.runtime.call(
591:       "ghostty_paste_encode",
592:       inputPointer,
593:       input.length,
594:       bracketed ? 1 : 0,
595:       0,
596:       0,
597:       written,
598:     );
599:     const outputSize = this.runtime.view(written, 4).getUint32(0, true);
600:     if (sizeResult === GHOSTTY_OUT_OF_SPACE && outputSize > 0) {
601:       const output = this.runtime.alloc(outputSize);
[Output truncated. Continue reading with offset: 602]
```

**read** (completed)

```json
{
  "path": "apps/web/src/terminal/ghostty/surface.ts",
  "offset": 960,
  "limit": 40
}
```

Output:

```
Read file apps/web/src/terminal/ghostty/surface.ts, lines 960-999
960: 
961:   // Flush on release so immediate typing reaches a shell with the settled width.
962:   private readonly onWindowPointerRelease = () => {
963:     if (this.disposed || this.resizeNotifyTimer === null) return;
964:     this.fit();
965:     if (this.resizeNotifyTimer === null) return;
966:     window.clearTimeout(this.resizeNotifyTimer);
967:     this.resizeNotifyTimer = null;
968:     this.options.onResize(this.measuredCols, this.measuredRows);
969:   };
970: 
971:   focus(): void {
972:     if (this.disposed || !this.visible) return;
973:     this.input.focus({ preventScroll: true });
974:   }
975: 
976:   /** Claims before reading; later shortcut or native pastes supersede the pending read. */
977:   async pasteFromClipboard(
978:     readText: () => Promise<string>,
979:     isCurrent: () => boolean = () => true,
980:   ): Promise<void> {
981:     const token = ++this.pasteShortcutToken;
982:     const text = await readText();
983:     if (this.disposed || this.pasteShortcutToken !== token || !isCurrent()) return;
984:     this.pasteShortcutToken += 1;
985:     if (text.length === 0) return;
986:     const encoded = this.core.encodePaste(text);
987:     if (encoded.length > 0) this.options.onData(encoded);
988:   }
989: 
990:   // The terminal selection is the only browser-readable PRIMARY-like buffer.
991:   private pasteTerminalSelection(): void {
992:     const selection = this.getSelection();
993:     if (selection.length === 0) return;
994:     void this.pasteFromClipboard(() => Promise.resolve(selection));
995:   }
996: 
997:   hasSelection(): boolean {
998:     return this.core.selectionText().length > 0;
999:   }
[Output truncated. Continue reading with offset: 1000]
```

## Turn 7

Thinking:

```
**Checking clearOutput**
```

**read** (completed)

```json
{
  "path": "packages/client-runtime/src/state/terminalOutput.ts",
  "offset": 255,
  "limit": 42
}
```

Output:

```
Read file packages/client-runtime/src/state/terminalOutput.ts, lines 255-296
255: function resetOutput(
256:   current: TerminalOutputState,
257:   data: string,
258:   maxBufferBytes: number,
259: ): TerminalOutputState {
260:   const retained = retainedTerminalHistory(data, maxBufferBytes);
261:   const reset = splitOutputChunks(
262:     retained,
263:     0,
264:     Math.min(DEFAULT_TERMINAL_CHUNK_BYTES, Math.max(1, maxBufferBytes)),
265:   );
266:   return {
267:     generation: current.generation,
268:     chunks: reset.chunks,
269:     retainedBytes: reset.byteLength,
270:     resetVersion: current.resetVersion + 1,
271:     nextOffset: reset.nextOffset,
272:     sequenceState: TERMINAL_SEQUENCE_GROUND,
273:     textStartOffset: 0,
274:   };
275: }
276: 
277: // Erases the screen and scrollback only. A full emulator reset would drop the
278: // screen and input modes the still-running program negotiated.
279: const CLEAR_TERMINAL_TEXT = "\u001b[H\u001b[2J\u001b[3J";
280: 
281: /** Earlier output stays retained so a replay from the start restores those modes. */
282: function clearOutput(current: TerminalOutputState, maxBufferBytes: number): TerminalOutputState {
283:   // The erase rides over the budget: trimming here would evict the output that set those modes.
284:   const cleared = appendOutput(
285:     current,
286:     CLEAR_TERMINAL_TEXT,
287:     maxBufferBytes <= 0
288:       ? maxBufferBytes
289:       : Math.max(maxBufferBytes, current.retainedBytes + CLEAR_TERMINAL_TEXT.length),
290:   );
291:   return { ...cleared, textStartOffset: cleared.nextOffset };
292: }
293: 
294: /** Everything a fresh emulator replays: retained output from outside any control sequence. */
295: export function terminalOutputReplay(output: TerminalOutputState): string {
296:   const text = output.chunks.map((chunk) => chunk.data).join("");
[Output truncated. Continue reading with offset: 297]
```

## Turn 8

Thinking:

```
**Inspecting websocket ordering**
```

**grep** (completed)

```json
{
  "pattern": "terminalEnvironment\\.write|atoms\\.write|terminal\\.write\\(",
  "path": "packages/client-runtime/src/state/terminal.ts"
}
```

Output:

```
Found 1 matches
/work/packages/client-runtime/src/state/terminal.ts:
  Line 310:       void runAtomCommand(registry, atoms.write, {

```

## Turn 9

**read** (completed)

```json
{
  "path": "packages/client-runtime/src/state/terminal.ts",
  "offset": 285,
  "limit": 50
}
```

Output:

```
Read file packages/client-runtime/src/state/terminal.ts, lines 285-334
285:     shellResized = resized;
286:     void resized.then((result) => {
287:       // Only a new grid or generation sends again, so retry a failure once, unless a newer
288:       // resize already replaced this one.
289:       if (
290:         !retry &&
291:         resized === shellResized &&
292:         result._tag === "Failure" &&
293:         !isAtomCommandInterrupted(result)
294:       ) {
295:         sendResize(true);
296:         return;
297:       }
298:       const data = options.initialInput;
299:       if (
300:         result._tag !== "Success" ||
301:         resized !== shellResized ||
302:         !gridMeasured ||
303:         generation === null ||
304:         !initialInputPending ||
305:         !data ||
306:         !options.canOperate()
307:       )
308:         return;
309:       initialInputPending = false;
310:       void runAtomCommand(registry, atoms.write, {
311:         environmentId,
312:         input: { threadId, terminalId, data },
313:       });
314:     });
315:   };
316: 
317:   const setLive = (next: number | null) => {
318:     if (next === liveLifecycleVersion) return;
319:     liveLifecycleVersion = next;
320:     options.onLiveChange?.(next !== null);
321:   };
322: 
323:   const apply = (
324:     event: TerminalLifecycleEvent,
325:     registry: AtomRegistry.AtomRegistry,
326:     input: TerminalAttachInput,
327:   ) => {
328:     const step = transitionTerminalLifecycle(lifecycle, event);
329:     lifecycle = step.state;
330:     if (step.command === "exit") {
331:       if (!options.canOperate()) return;
332:       void runAtomCommand(registry, atoms.close, {
333:         environmentId,
334:         input: { threadId, terminalId },
[Output truncated. Continue reading with offset: 335]
```

## Turn 10

Thinking:

```
**Reviewing unmount failure reports**
```

Thinking:

```
**Checking async ordering**
```

**grep** (completed)

```json
{
  "pattern": "concurrency:|withConcurrency|parallelism",
  "path": "apps/server/src/ws.ts",
  "limit": 50
}
```

Output:

```
Found 5 matches
/work/apps/server/src/ws.ts:
  Line 433:     { concurrency: "unbounded" },

  Line 586:     { concurrency: 2 },

  Line 883:         { concurrency: 16 },

  Line 1250:         { concurrency: 8 },

  Line 1639:           { concurrency: 16 },

```

## Turn 11

Thinking:

```
**Checking remount loss handling**
```

Thinking:

```
**Inspecting input ordering**
```

**grep** (completed)

```json
{
  "pattern": "terminalManager.write|terminal\\.write\\(|terminalWrite",
  "path": "apps/server/src/ws.ts",
  "limit": 50
}
```

Output:

```
Found 1 matches
/work/apps/server/src/ws.ts:
  Line 3215:         [WS_METHODS.terminalWrite]: (input) => terminalManager.write(input),

```

## Turn 12

Thinking:

```
**Checking terminal restart identity**
```

Thinking:

```
**Reviewing callback lifecycle**
```

```json
{"candidates":[{"file":"apps/web/src/components/ThreadTerminalDrawer.tsx","line":944,"title":"Report interrupted pastes after the original surface is replaced","body":"If a large paste is in flight when its terminal view unmounts or is replaced, the remaining chunks are correctly dropped, but `report` suppresses the interruption notice because `terminalRef.current !== terminal`. The replacement view receives no notice either, so the user can return to a partially pasted command without knowing that the rest was discarded. The new remount test checks the writes but does not assert that the interruption is visible.","sure":5}]}
```
