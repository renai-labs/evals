# Session 1: find

Model: openai/gpt-6.1-terra (high). Time: 1.2 min. Tokens: 160264 input, 212480 cached, 2081 output.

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

Read every hunk of the diff. Then read the whole enclosing function of each hunk, not only the changed lines. For every line ask: what input, state, timing or platform makes this line wrong? Look for inverted or incomplete conditions, off-by-one, a missing await, a falsy value treated as absent, the wrong variable after a copy-paste, an error swallowed where it should propagate, a value read before it is set. Two principles apply everywhere: anything shown to a user or stored as a result must be computed from what happened, not from what was requested; and a stand-in for real code (a mock, stub or fixture) must behave like the thing it replaces in every way a test depends on.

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
**Preparing to inspect**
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

**read** (completed)

```json
{
  "path": "apps/web/src/state/terminalSessions.ts"
}
```

Output:

```
Read file apps/web/src/state/terminalSessions.ts, lines 1-271
1: import { useAtomValue } from "@effect/atom-react";
2: import {
3:   combineTerminalSessionState,
4:   EMPTY_TERMINAL_BUFFER_STATE,
5:   EMPTY_TERMINAL_SESSION_STATE,
6:   selectRunningSubprocessTerminalIds,
7:   type KnownTerminalSession,
8:   type TerminalSessionState,
9: } from "@t3tools/client-runtime/state/terminal";
10: import {
11:   EnvironmentId,
12:   ThreadId,
13:   AuthTerminalReadScope,
14:   AuthTerminalOperateScope,
15:   TerminalAttachInput,
16:   type TerminalSummary,
17: } from "@t3tools/contracts";
18: 
19: import * as Option from "effect/Option";
20: import * as Schema from "effect/Schema";
21: import { AsyncResult, Atom } from "effect/reactivity";
22: 
23: import { formatEnvironmentQueryError } from "./query";
24: import { terminalEnvironment } from "./terminal";
25: import { environmentSession, sessionHasScope, useEnvironmentScope } from "./session";
26: 
27: const EMPTY_KNOWN_TERMINAL_SESSIONS = Object.freeze<ReadonlyArray<KnownTerminalSession>>([]);
28: 
29: interface TerminalMetadataIndex {
30:   readonly all: ReadonlyArray<TerminalSummary>;
31:   readonly byThreadId: ReadonlyMap<string, ReadonlyArray<TerminalSummary>>;
32:   readonly views: Map<EnvironmentId, Map<ThreadId | null, ReadonlyArray<KnownTerminalSession>>>;
33: }
34: 
35: const metadataIndexes = new WeakMap<ReadonlyArray<TerminalSummary>, TerminalMetadataIndex>();
36: const sessionsBySummary = new WeakMap<TerminalSummary, Map<EnvironmentId, KnownTerminalSession>>();
37: // Reuse held groups without retaining old members when their anchor survives in newer snapshots.
38: const groupsByAnchor = new WeakMap<
39:   TerminalSummary,
40:   Map<
41:     EnvironmentId,
42:     {
43:       readonly all?: WeakRef<ReadonlyArray<KnownTerminalSession>>;
44:       readonly thread?: WeakRef<ReadonlyArray<KnownTerminalSession>>;
45:     }
46:   >
47: >();
48: 
49: function knownSession(
50:   summary: TerminalSummary,
51:   environmentId: EnvironmentId,
52: ): KnownTerminalSession {
53:   let byEnvironment = sessionsBySummary.get(summary);
54:   const previous = byEnvironment?.get(environmentId);
55:   if (previous) return previous;
56:   const session = {
57:     target: {
58:       environmentId,
59:       threadId: ThreadId.make(summary.threadId),
60:       terminalId: summary.terminalId,
61:     },
62:     state: combineTerminalSessionState(summary, EMPTY_TERMINAL_BUFFER_STATE),
63:   };
64:   if (!byEnvironment) {
65:     byEnvironment = new Map();
66:     sessionsBySummary.set(summary, byEnvironment);
67:   }
68:   byEnvironment.set(environmentId, session);
69:   return session;
70: }
71: 
72: function terminalMetadataIndex(metadata: ReadonlyArray<TerminalSummary>): TerminalMetadataIndex {
73:   let index = metadataIndexes.get(metadata);
74:   if (!index) {
75:     const compare = new Intl.Collator(undefined, { numeric: true }).compare;
76:     const all = metadata.toSorted((left, right) => compare(left.terminalId, right.terminalId));
77:     const byThreadId = new Map<string, TerminalSummary[]>();
78:     for (const summary of all) {
79:       const group = byThreadId.get(summary.threadId);
80:       if (group) group.push(summary);
81:       else byThreadId.set(summary.threadId, [summary]);
82:     }
83:     index = { all, byThreadId, views: new Map() };
84:     metadataIndexes.set(metadata, index);
85:   }
86:   return index;
87: }
88: 
89: export function selectKnownTerminalSessions(
90:   metadata: ReadonlyArray<TerminalSummary> | null,
91:   environmentId: EnvironmentId | null,
92:   threadId: ThreadId | null,
93: ): ReadonlyArray<KnownTerminalSession> {
94:   if (environmentId === null || metadata === null || metadata.length === 0) {
95:     return EMPTY_KNOWN_TERMINAL_SESSIONS;
96:   }
97:   const index = terminalMetadataIndex(metadata);
98:   let views = index.views.get(environmentId);
99:   const cached = views?.get(threadId);
100:   if (cached) return cached;
101:   const summa
… (7436 more characters in traces.json.gz)
```

**read** (completed)

```json
{
  "path": "packages/client-runtime/src/state/terminalSession.ts"
}
```

Output:

```
Read file packages/client-runtime/src/state/terminalSession.ts, lines 1-265
1: import type {
2:   EnvironmentId,
3:   TerminalAttachStreamEvent,
4:   TerminalMetadataStreamEvent,
5:   TerminalSessionSnapshot,
6:   TerminalSummary,
7:   ThreadId,
8: } from "@t3tools/contracts";
9: import { DEFAULT_MAX_TERMINAL_BUFFER_BYTES } from "@t3tools/contracts";
10: import {
11:   appendOutput,
12:   clearOutput,
13:   EMPTY_TERMINAL_OUTPUT_STATE,
14:   resetOutput,
15:   type TerminalOutputState,
16: } from "./terminalOutput.ts";
17: 
18: export {
19:   INITIAL_TERMINAL_OUTPUT_CURSOR,
20:   readTerminalOutputUpdate,
21:   terminalOutputReplay,
22:   terminalOutputText,
23:   type TerminalOutputCursor,
24:   type TerminalOutputState,
25:   type TerminalOutputUpdate,
26: } from "./terminalOutput.ts";
27: export { DEFAULT_MAX_TERMINAL_BUFFER_BYTES } from "@t3tools/contracts";
28: 
29: /** The PTY grid every renderer of a shared terminal draws. */
30: export interface TerminalGrid {
31:   readonly cols: number;
32:   readonly rows: number;
33: }
34: 
35: export interface TerminalSessionState {
36:   readonly summary: TerminalSummary | null;
37:   readonly output: TerminalOutputState;
38:   /** Snapshot identity survives a same-PID reconnect; a restart always replaces it. */
39:   readonly pty: { readonly pid: number } | null;
40:   /** Null when the server predates shared terminal geometry. */
41:   readonly grid: TerminalGrid | null;
42:   readonly status: TerminalSessionSnapshot["status"] | "closed";
43:   readonly error: string | null;
44:   readonly hasRunningSubprocess: boolean;
45:   readonly updatedAt: string | null;
46:   readonly version: number;
47:   readonly lifecycleVersion: number;
48: }
49: 
50: export interface TerminalBufferState {
51:   readonly output: TerminalOutputState;
52:   /** Snapshot identity survives a same-PID reconnect; a restart always replaces it. */
53:   readonly pty: { readonly pid: number } | null;
54:   readonly grid: TerminalGrid | null;
55:   readonly status: TerminalSessionSnapshot["status"] | "closed";
56:   readonly error: string | null;
57:   readonly updatedAt: string | null;
58:   readonly version: number;
59:   readonly lifecycleVersion: number;
60: }
61: 
62: export interface KnownTerminalSessionTarget {
63:   readonly environmentId: EnvironmentId;
64:   readonly threadId: ThreadId;
65:   readonly terminalId: string;
66: }
67: 
68: export interface KnownTerminalSession {
69:   readonly target: KnownTerminalSessionTarget;
70:   readonly state: TerminalSessionState;
71: }
72: 
73: export function selectRunningSubprocessTerminalIds(
74:   sessions: ReadonlyArray<KnownTerminalSession>,
75: ): ReadonlyArray<string> {
76:   return sessions
77:     .filter((session) => session.state.hasRunningSubprocess)
78:     .map((session) => session.target.terminalId);
79: }
80: 
81: export const EMPTY_TERMINAL_BUFFER_STATE = Object.freeze<TerminalBufferState>({
82:   output: EMPTY_TERMINAL_OUTPUT_STATE,
83:   pty: null,
84:   grid: null,
85:   status: "closed",
86:   error: null,
87:   updatedAt: null,
88:   version: 0,
89:   lifecycleVersion: 0,
90: });
91: 
92: export const EMPTY_TERMINAL_SESSION_STATE = Object.freeze<TerminalSessionState>({
93:   summary: null,
94:   output: EMPTY_TERMINAL_OUTPUT_STATE,
95:   pty: null,
96:   grid: null,
97:   status: "closed",
98:   error: null,
99:   hasRunningSubprocess: false,
100:   updatedAt: null,
101:   version: 0,
102:   lifecycleVersion: 0,
103: });
104: 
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
120:   maxBufferByte
… (5224 more characters in traces.json.gz)
```

## Turn 2

Thinking:

```
**Gathering notes and files**
```

**shell** (completed)

```sh
cat .review-history/apps/web/src/components/ThreadTerminalDrawer.tsx.md .review-history/apps/web/src/state/terminalSessions.ts.md .review-history/packages/contracts/src/terminal.ts.md .review-history/apps/mobile/src/features/terminal/terminalInput.ts.md .review-history/packages/client-runtime/src/state/terminalSession.ts.md
```

Output:

```
# apps/web/src/components/ThreadTerminalDrawer.tsx

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-11-03. Validate terminal links against filesystem metadata. Tests: "only activates terminal paths confirmed to exist on their environment", "only requests validation for a stable visible link under the pointer".
- 2026-11-04. Revert "fix(web): terminal controls no longer cover the first line".
- 2026-11-02. Terminal controls no longer cover the first line.
- 2026-10-30. Preserve terminal selections across unchanged redraws. Tests: "keeps a selection through redraws until the selected text changes", "reports where a selection sits after output scrolls it", "keeps a drag anchored to its text when output scrolls it mid-drag".
- 2026-10-30. Keep terminal close confirmations on their original thread. Tests: "closes an exited terminal on its own thread after navigating to one reusing its ID".
- 2026-10-27. Keep shared terminal grids in sync. Tests: "tells every attached stream the shared PTY size when attaches disagree", "gives the PTY back to the remaining viewer when the narrowest one detaches", "keeps a viewer", "follows the shared PTY grid from snapshots and activity without disturbing output".

Past bot comments:
- Lines not changed. Major. Data Integrity & Integration.
- Lines changed later. High. F6 can focus controls in the hidden terminal drawer instead of the next visible workspace area because this aside remains registered as a workspace area when `visible` is `false`. Reply: Confirmed: a hidden drawer collapses with `grid-rows-[0fr]` but keeps its rects, so it passed the visibility check.
- Lines changed later. Major. Attach errors can be dropped before they reach the terminal. Reply: Confirmed and fixed in ab785b4d29: the listener now advances `previousSession` on every notification and writes a newly changed error even when version and output are unchanged (extracted as `synchron...
# apps/web/src/state/terminalSessions.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past bot comments:
- Lines changed later. Medium. The `restart` callback in `useWebTerminalController` always rejects because `terminal.cols` and `terminal.rows` are never defined in the `TerminalAttachInput` object.
# packages/contracts/src/terminal.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-10-27. Keep shared terminal grids in sync. Tests: "tells every attached stream the shared PTY size when attaches disagree", "gives the PTY back to the remaining viewer when the narrowest one detaches", "keeps a viewer", "follows the shared PTY grid from snapshots and activity without disturbing output".
- 2026-10-19. Reset terminal modes a dead shell leaves in inherited history. Tests: "restores dead-process history without resetting a live terminal".
- 2026-10-18. Reconnecting no longer reopens a closed terminal. Tests: "resumed attaches after close never respawn until the terminal is reopened", "resumed attaches respect closes before this server has seen a terminal", "resumed attaches leave exited and evicted terminals stopped", "resumed attaches recreate terminals this server has never seen".
- 2026-03-10. Align terminal restart input type across IPC, WS, and server.
- 2026-03-05. Fix post-rebase typecheck regressions.
# apps/mobile/src/features/terminal/terminalInput.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-10-29. Apply terminal toolbar modifiers to arrow keys.
# packages/client-runtime/src/state/terminalSession.ts

This note comes from 
… (684 more characters in traces.json.gz)
```

**read** (completed)

```json
{
  "path": "apps/web/src/components/ThreadTerminalDrawer.tsx",
  "offset": 500,
  "limit": 670
}
```

Output:

```
Read file apps/web/src/components/ThreadTerminalDrawer.tsx, lines 500-1169
500:   terminalId,
501:   terminalLabel,
502:   cwd,
503:   worktreePath,
504:   runtimeEnv,
505:   providerInstanceId,
506:   onSessionExited,
507:   onAddTerminalContext,
508:   autoFocus = false,
509:   visible,
510:   keybindings,
511: }: TerminalViewportProps) {
512:   const containerRef = useRef<HTMLDivElement>(null);
513:   const autoFocusedRef = useRef(false);
514:   const terminalRef = useRef<GhosttyTerminalSurface | null>(null);
515:   const visibleRef = useRef(visible);
516:   const environmentId = threadRef.environmentId;
517:   const canOperateTerminal = useEnvironmentScope(environmentId, AuthTerminalOperateScope);
518:   const hasTerminalWriteAccess = useEffectEvent(() =>
519:     readEnvironmentScope(environmentId, AuthTerminalOperateScope),
520:   );
521:   const canOpenHostEditor = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
522:   const canReadFilesystem = useEnvironmentScope(environmentId, AuthFilesystemReadScope);
523:   const [linkPath, setLinkPath] = useState<string | null>(null);
524:   const metadataThreadRef = useContext(FileMetadataThreadContext);
525:   const linkMetadataQuery =
526:     linkPath !== null && canOpenHostEditor && canReadFilesystem
527:       ? getFileMetadataQueryAtom(
528:           environmentId,
529:           resolveTerminalLinkTarget(linkPath, cwd),
530:           cwd,
531:           metadataThreadRef,
532:         )
533:       : null;
534:   const canActivateTerminalLink = useEffectEvent((text: string) => {
535:     if (isTerminalUrl(text)) return true;
536:     if (!readEnvironmentScope(environmentId, AuthOrchestrationOperateScope)) return false;
537:     if (text !== linkPath || !linkMetadataQuery) return false;
538:     const metadata = AsyncResult.getOrElse(appAtomRegistry.get(linkMetadataQuery), () => null);
539:     return metadata?.kind === "file" || metadata?.kind === "directory";
540:   });
541:   const validateTerminalLink = useEffectEvent(async (text: string) => {
542:     if (isTerminalUrl(text)) return true;
543:     if (
544:       !readEnvironmentScope(environmentId, AuthOrchestrationOperateScope) ||
545:       !readEnvironmentScope(environmentId, AuthFilesystemReadScope)
546:     )
547:       return false;
548:     const query = getFileMetadataQueryAtom(
549:       environmentId,
550:       resolveTerminalLinkTarget(text, cwd),
551:       cwd,
552:       metadataThreadRef,
553:     );
554:     if (!query) return false;
555:     const result = await executeAtomQuery(appAtomRegistry, query, { reportFailure: false });
556:     return (
557:       result._tag === "Success" &&
558:       (result.value?.kind === "file" || result.value?.kind === "directory")
559:     );
560:   });
561:   const serverConfig = useAtomValue(serverEnvironment.configValueAtom(environmentId));
562:   const openInPreferredEditor = useOpenInPreferredEditor(
563:     environmentId,
564:     serverConfig?.availableEditors ?? [],
565:     worktreePath ?? cwd,
566:   );
567:   const openTerminalPath = useEffectEvent((target: string) => openInPreferredEditor(target));
568:   const openPreview = useAtomCommand(previewEnvironment.open, {
569:     reportFailure: false,
570:   });
571:   const runTerminalWrite = useAtomCommand(terminalEnvironment.write, {
572:     reportFailure: false,
573:   });
574:   // Recovery keeps the original registry-bound command after this viewport unmounts.
575:   const retainedTerminalWrite = useRef(runTerminalWrite);
576:   const runTerminalResize = useAtomCommand(terminalEnvironment.resize, {
577:     reportFailure: false,
578:   });
579:   const hasHandledExitRef = useRef(false);
580:   const selectionActionRequestIdRef = useRef(0);
581:   const readKeybindings = useEffectEvent(() => keybindings);
582:   const readThreadShortcutContext = useEffectEvent(() => threadShortcutContext(threadRef));
583:   const handleSessionExited = useEffectEvent(() => {
584:     if (hasTerminalW
… (27918 more characters in traces.json.gz)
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
  "path": "apps/mobile/src/features/terminal/terminalInput.ts"
}
```

Output:

```
Read file apps/mobile/src/features/terminal/terminalInput.ts, lines 1-70
1: import type { ExecutionEnvironmentPlatformOs } from "@t3tools/contracts";
2: 
3: export type PendingModifier = "ctrl" | "meta";
4: export type HostPlatform = "mac" | "linux" | "windows" | "unknown";
5: 
6: export type ModifiedTerminalInput =
7:   | { readonly kind: "write"; readonly data: string }
8:   | { readonly kind: "paste" };
9: 
10: const UNSAFE_PASTE_BYTES = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;
11: 
12: function applyCtrlModifier(input: string): string {
13:   const firstCharacter = input[0];
14:   if (!firstCharacter) {
15:     return input;
16:   }
17: 
18:   const lowerCharacter = firstCharacter.toLowerCase();
19:   if (lowerCharacter >= "a" && lowerCharacter <= "z") {
20:     return String.fromCharCode(lowerCharacter.charCodeAt(0) - 96);
21:   }
22: 
23:   if (firstCharacter === "@") return "\u0000";
24:   if (firstCharacter === "[") return "\u001b";
25:   if (firstCharacter === "\\") return "\u001c";
26:   if (firstCharacter === "]") return "\u001d";
27:   if (firstCharacter === "^") return "\u001e";
28:   if (firstCharacter === "_") return "\u001f";
29:   if (firstCharacter === "?") return "\u007f";
30: 
31:   return input;
32: }
33: 
34: /** Use the device clipboard for host paste chords; forwarding Ctrl+V to PowerShell pastes the host clipboard. */
35: export function resolveModifiedTerminalInput(input: {
36:   readonly data: string;
37:   readonly modifier: PendingModifier;
38:   readonly hostPlatform: HostPlatform;
39: }): ModifiedTerminalInput {
40:   const pasteModifier: PendingModifier = input.hostPlatform === "mac" ? "meta" : "ctrl";
41:   if (input.modifier === pasteModifier && input.data.toLowerCase() === "v") {
42:     return { kind: "paste" };
43:   }
44: 
45:   if (
46:     input.data.length === 3 &&
47:     input.data.startsWith("\u001b[") &&
48:     /[ABCD]/.test(input.data.charAt(2))
49:   ) {
50:     return { kind: "write", data: `\u001b[1;${input.modifier === "ctrl" ? 5 : 3}${input.data[2]}` };
51:   }
52: 
53:   return {
54:     kind: "write",
55:     data: input.modifier === "ctrl" ? applyCtrlModifier(input.data) : `\u001b${input.data}`,
56:   };
57: }
58: 
59: /** No DECSET 2004 state, so omit bracket markers. Strip unsafe controls and use CR; raw-mode TUIs read LF as Ctrl+J. */
60: export function encodeTerminalPaste(text: string): string {
61:   return text.replace(UNSAFE_PASTE_BYTES, " ").replace(/\r\n|\n/g, "\r");
62: }
63: 
64: /** Returns null for unknown OSes so callers can try weaker signals. */
65: export function hostPlatformFromOs(os: ExecutionEnvironmentPlatformOs | null): HostPlatform | null {
66:   if (os === "darwin") return "mac";
67:   if (os === "linux") return "linux";
68:   if (os === "windows") return "windows";
69:   return null;
70: }
```

**read** (completed)

```json
{
  "path": "apps/mobile/src/features/terminal/terminalPaste.test.ts"
}
```

Output:

```
Read file apps/mobile/src/features/terminal/terminalPaste.test.ts, lines 1-82
1: import { describe, expect, it } from "vite-plus/test";
2: 
3: import { TERMINAL_WRITE_MAX_LENGTH } from "@t3tools/contracts";
4: import { createTerminalPasteSession } from "./terminalPaste";
5: 
6: function deferred<T>() {
7:   let resolve!: (value: T) => void;
8:   const promise = new Promise<T>((resolvePromise) => {
9:     resolve = resolvePromise;
10:   });
11:   return { promise, resolve };
12: }
13: 
14: describe("terminal paste session", () => {
15:   it("drops a clipboard read when the pty restarts in place", async () => {
16:     const session = createTerminalPasteSession();
17:     session.reset(true);
18:     const clipboardRead = deferred<string>();
19:     const writes: string[] = [];
20: 
21:     const paste = session.paste({
22:       readText: () => clipboardRead.promise,
23:       write: async (data) => {
24:         writes.push(data);
25:         return true;
26:       },
27:       onReadError: () => undefined,
28:     });
29: 
30:     session.reset(true);
31:     clipboardRead.resolve("stale");
32:     await paste;
33: 
34:     expect(writes).toEqual([]);
35:   });
36: 
37:   it("never overlaps writes from rapid paste requests", async () => {
38:     const session = createTerminalPasteSession();
39:     session.reset(true);
40: 
41:     const firstWrite = deferred<boolean>();
42:     const firstWriteStarted = deferred<void>();
43:     const writes: string[] = [];
44:     let activeWrites = 0;
45:     let maximumActiveWrites = 0;
46:     const write = async (data: string) => {
47:       writes.push(data);
48:       activeWrites += 1;
49:       maximumActiveWrites = Math.max(maximumActiveWrites, activeWrites);
50:       if (writes.length === 1) {
51:         firstWriteStarted.resolve();
52:         await firstWrite.promise;
53:       }
54:       activeWrites -= 1;
55:       return true;
56:     };
57: 
58:     const olderPaste = session.paste({
59:       readText: async () => "a".repeat(TERMINAL_WRITE_MAX_LENGTH + 1),
60:       write,
61:       onReadError: () => undefined,
62:     });
63:     await firstWriteStarted.promise;
64: 
65:     const newerPaste = session.paste({
66:       readText: async () => "newer",
67:       write,
68:       onReadError: () => undefined,
69:     });
70:     await Promise.resolve();
71: 
72:     expect(writes.map((chunk) => chunk.length)).toEqual([TERMINAL_WRITE_MAX_LENGTH]);
73:     expect(maximumActiveWrites).toBe(1);
74: 
75:     firstWrite.resolve(true);
76:     await Promise.all([olderPaste, newerPaste]);
77: 
78:     expect(writes.map((chunk) => chunk.length)).toEqual([TERMINAL_WRITE_MAX_LENGTH, 5]);
79:     expect(writes[1]).toBe("newer");
80:     expect(maximumActiveWrites).toBe(1);
81:   });
82: });
```

**read** (completed)

```json
{
  "path": "packages/contracts/src/terminal.ts"
}
```

Output:

```
Read file packages/contracts/src/terminal.ts, lines 1-525
1: import * as Schema from "effect/Schema";
2: import { TrimmedNonEmptyString } from "./baseSchemas.ts";
3: import { ProviderInstanceId } from "./providerInstance.ts";
4: 
5: export const DEFAULT_TERMINAL_ID = "term-1";
6: export const DEFAULT_MAX_TERMINAL_BUFFER_BYTES = 512 * 1024;
7: 
8: const historyEncoder = new TextEncoder();
9: // A BOM at a retained chunk boundary is terminal data, not an encoding marker.
10: const historyDecoder = new TextDecoder("utf-8", { ignoreBOM: true });
11: 
12: // libghostty-vt's parser states, merged where the same input takes them back to ground.
13: export const TERMINAL_SEQUENCE_GROUND = 0;
14: const SEQUENCE_ESCAPE = 1;
15: const SEQUENCE_ESCAPE_INTERMEDIATE = 2;
16: const SEQUENCE_CSI = 3;
17: const SEQUENCE_DCS = 4;
18: const SEQUENCE_SOS_PM_APC = 5;
19: const SEQUENCE_OSC = 6;
20: 
21: // Bits above the low three hold a high surrogate until its other half arrives.
22: function nextTerminalSequenceState(state: number, unit: number): number {
23:   if (unit === 0x1b) return SEQUENCE_ESCAPE;
24:   if (state === TERMINAL_SEQUENCE_GROUND || unit === 0x18 || unit === 0x1a) {
25:     return TERMINAL_SEQUENCE_GROUND;
26:   }
27:   let mode = state & 7;
28:   if (unit < 0x80) {
29:     switch (mode) {
30:       case SEQUENCE_ESCAPE:
31:         if (unit < 0x20 || unit === 0x7f) return mode;
32:         if (unit < 0x30) return SEQUENCE_ESCAPE_INTERMEDIATE;
33:         if (unit === 0x5b) return SEQUENCE_CSI;
34:         if (unit === 0x5d) return SEQUENCE_OSC;
35:         if (unit === 0x50) return SEQUENCE_DCS;
36:         return unit === 0x58 || unit === 0x5e || unit === 0x5f
37:           ? SEQUENCE_SOS_PM_APC
38:           : TERMINAL_SEQUENCE_GROUND;
39:       case SEQUENCE_ESCAPE_INTERMEDIATE:
40:         return unit >= 0x30 && unit !== 0x7f ? TERMINAL_SEQUENCE_GROUND : mode;
41:       case SEQUENCE_CSI:
42:         return unit >= 0x40 && unit !== 0x7f ? TERMINAL_SEQUENCE_GROUND : mode;
43:       case SEQUENCE_OSC:
44:         return unit === 0x07 ? TERMINAL_SEQUENCE_GROUND : mode;
45:       default:
46:         return mode;
47:     }
48:   }
49:   if (mode === SEQUENCE_OSC) return mode;
50:   if (unit >= 0xd800 && unit <= 0xdbff) return mode | (unit << 3);
51:   let codePoint = unit;
52:   if (unit >= 0xdc00 && unit <= 0xdfff) {
53:     if (state < 8) return mode;
54:     codePoint = 0x10000 + (((state >> 3) - 0xd800) << 10) + (unit - 0xdc00);
55:   }
56:   // Outside ground and OSC the parser reads UTF-8 bytes one at a time, so a continuation
57:   // byte in 0x80-0x9F acts as a C1 control: most end the sequence, five start another.
58:   for (let shift = codePoint > 0xffff ? 12 : codePoint > 0x7ff ? 6 : 0; shift >= 0; shift -= 6) {
59:     const byte = 0x80 | ((codePoint >> shift) & 0x3f);
60:     if (byte >= 0xa0) continue;
61:     if (byte === 0x9d) return SEQUENCE_OSC;
62:     if (byte === 0x90) mode = SEQUENCE_DCS;
63:     else if (byte === 0x9b) mode = SEQUENCE_CSI;
64:     else if (byte === 0x98 || byte >= 0x9e) mode = SEQUENCE_SOS_PM_APC;
65:     else return TERMINAL_SEQUENCE_GROUND;
66:   }
67:   return mode;
68: }
69: 
70: /** The parser state after `text.slice(start, end)`, for a terminal that entered it in `state`. */
71: export function terminalSequenceStateAfter(
72:   state: number,
73:   text: string,
74:   start = 0,
75:   end = text.length,
76: ): number {
77:   if (end <= start) return state;
78:   // ESC enters the escape state from every state, so only what follows the last one matters.
79:   const escape = text.lastIndexOf("\u001b", end - 1);
80:   if (escape >= start) {
81:     state = SEQUENCE_ESCAPE;
82:     start = escape + 1;
83:   }
84:   for (let index = start; index < end && state !== TERMINAL_SEQUENCE_GROUND; index += 1) {
85:     state = nextTerminalSequenceState(state, text.charCodeAt(index));
86:   }
87:   return state;
88: }
89: 
90: /** Where in `text` a terminal that entered it in `state` is first b
… (16563 more characters in traces.json.gz)
```

## Turn 3

Thinking:

```
**Checking split-marker recovery**
```

Thinking:

```
**Checking writable lifecycle**
```

**grep** (completed)

```json
{
  "pattern": "function writableSessionGeneration",
  "path": "apps/web/src"
}
```

Output:

```
Found 1 matches
/work/apps/web/src/components/ThreadTerminalDrawer.tsx:
  Line 437: function writableSessionGeneration(

```

**grep** (completed)

```json
{
  "pattern": "function useAtomCommand",
  "path": "apps/web/src/state"
}
```

Output:

```
Found 1 matches
/work/apps/web/src/state/use-atom-command.ts:
  Line 10: export function useAtomCommand<A, E, W>(

```

**grep** (completed)

```json
{
  "pattern": "onData|paste\\(",
  "path": "apps/web/src/components/terminal",
  "include": "*.ts",
  "limit": 80
}
```

Output:

```
Found 1 matches
/work/apps/web/src/components/terminal/terminalInputWriter.test.ts:
  Line 37:     const data = `\x1b[200~${paste(100_000)}\x1b[201~`;

```

**read** (completed)

```json
{
  "path": "apps/web/src/components/terminal/terminalInputWriter.test.ts"
}
```

Output:

```
Read file apps/web/src/components/terminal/terminalInputWriter.test.ts, lines 1-178
1: import { TerminalWriteInput } from "@t3tools/contracts";
2: import * as Schema from "effect/Schema";
3: import { describe, expect, it, vi } from "vite-plus/test";
4: 
5: import { createTerminalInputWriter } from "./terminalInputWriter";
6: 
7: const isWriteInput = Schema.is(TerminalWriteInput);
8: const fitsWrite = (data: string) => isWriteInput({ threadId: "t", terminalId: "default", data });
9: 
10: /** A `send` whose calls stay pending until the test settles them. */
11: function heldSend() {
12:   const sent: Array<{ readonly chunk: string; readonly settle: (ok: boolean) => void }> = [];
13:   const waiters: Array<{ readonly count: number; readonly resolve: () => void }> = [];
14:   return {
15:     sent,
16:     chunks: () => sent.map(({ chunk }) => chunk),
17:     /** Resolves once `count` chunks have been sent. */
18:     sends: (count: number) =>
19:       new Promise<void>((resolve) => {
20:         if (sent.length >= count) resolve();
21:         else waiters.push({ count, resolve });
22:       }),
23:     send: (chunk: string) =>
24:       new Promise<boolean>((settle) => {
25:         sent.push({ chunk, settle });
26:         for (const waiter of waiters) if (sent.length >= waiter.count) waiter.resolve();
27:       }),
28:   };
29: }
30: 
31: describe("createTerminalInputWriter", () => {
32:   const line = '  {"file":"src/日本語.ts","message":"Review 🧑🏽‍💻 café changes"},\n';
33:   const paste = (length: number) =>
34:     line.repeat(Math.ceil(length / line.length)).slice(0, length - 1) + "\n";
35: 
36:   it("delivers a bracketed paste over the limit as writes the server accepts", async () => {
37:     const data = `\x1b[200~${paste(100_000)}\x1b[201~`;
38:     const sent: string[] = [];
39:     await createTerminalInputWriter()(data, async (chunk) => {
40:       sent.push(chunk);
41:       return true;
42:     });
43: 
44:     expect(sent).toHaveLength(2);
45:     expect(sent.every(fitsWrite)).toBe(true);
46:     expect(sent.join("")).toBe(data);
47:   });
48: 
49:   it("sends one chunk per round trip and holds later input behind a split write", async () => {
50:     const write = createTerminalInputWriter();
51:     const { sent, chunks, sends, send } = heldSend();
52:     const large = `\x1b[200~${"p".repeat(70_000)}\x1b[201~`;
53:     const [first, second] = [large.slice(0, 65_536), large.slice(65_536)];
54: 
55:     void write("a", send);
56:     const pasted = write(large, send);
57:     void write("b", send);
58:     void write("c", send);
59:     expect(chunks()).toEqual(["a"]);
60:     sent[0]!.settle(true);
61:     await sends(2);
62:     expect(chunks()).toEqual(["a", first]);
63: 
64:     sent[1]!.settle(true);
65:     await sends(3);
66:     expect(chunks()).toEqual(["a", first, second]);
67:     sent[2]!.settle(true);
68:     await pasted;
69:     await sends(4);
70:     expect(chunks()).toEqual(["a", first, second, "b"]);
71:     sent[3]!.settle(true);
72:     await sends(5);
73:     expect(chunks()).toEqual(["a", first, second, "b", "c"]);
74:   });
75: 
76:   it("bounds outstanding small writes and queues a later paste in dispatch order", async () => {
77:     const write = createTerminalInputWriter();
78:     const { sent, chunks, sends, send } = heldSend();
79:     const inputs = Array.from({ length: 32 }, (_, index) => `key-${index}`);
80:     const smallWrites = inputs.map((data) => write(data, send));
81:     expect(chunks()).toEqual(inputs.slice(0, 8));
82: 
83:     const large = "p".repeat(70_000);
84:     const pasted = write(large, send);
85:     const after = write("after", send);
86:     expect(sent).toHaveLength(8);
87: 
88:     // Finishing newer sends first must not let queued input overtake the oldest write.
89:     for (let index = 7; index > 0; index--) sent[index]!.settle(true);
90:     await Promise.all(smallWrites.slice(1, 8));
91:     expect(sent).toHaveLength(8);
92:     sent[0]!.settle(true
… (3421 more characters in traces.json.gz)
```

**read** (completed)

```json
{
  "path": "apps/web/src/state/terminalSessions.test.ts"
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

**read** (completed)

```json
{
  "path": "packages/contracts/src/terminal.test.ts"
}
```

Output:

```
Read file packages/contracts/src/terminal.test.ts, lines 1-73
1: import * as Schema from "effect/Schema";
2: import { describe, expect, it } from "vite-plus/test";
3: 
4: import {
5:   chunkTerminalWrite,
6:   DEFAULT_TERMINAL_ID,
7:   TERMINAL_WRITE_MAX_LENGTH,
8:   TerminalError,
9:   TerminalOpenInput,
10:   TerminalProviderEnvironmentError,
11: } from "./terminal.ts";
12: import { ProviderInstanceId } from "./providerInstance.ts";
13: 
14: const encodeTerminalError = Schema.encodeUnknownSync(TerminalError);
15: const decodeTerminalError = Schema.decodeUnknownSync(TerminalError);
16: 
17: function decodeSync<S extends Schema.Top>(schema: S, input: unknown): Schema.Schema.Type<S> {
18:   return Schema.decodeUnknownSync(schema as never)(input) as Schema.Schema.Type<S>;
19: }
20: 
21: describe("TerminalProviderEnvironmentError", () => {
22:   it("round-trips its required cause without exposing it in the message", () => {
23:     const cause = { operation: "read-secret", detail: "secret backend unavailable" };
24:     const error = new TerminalProviderEnvironmentError({
25:       providerInstanceId: ProviderInstanceId.make("codex_work"),
26:       cause,
27:     });
28:     const encoded = encodeTerminalError(error);
29:     const decoded = decodeTerminalError(encoded);
30: 
31:     expect(decoded).toMatchObject({
32:       _tag: "TerminalProviderEnvironmentError",
33:       providerInstanceId: "codex_work",
34:       cause,
35:     });
36:     expect(decoded.message).toBe(
37:       "Could not prepare the terminal environment for provider instance: codex_work",
38:     );
39:     expect(decoded.message).not.toContain("secret backend unavailable");
40:   });
41: });
42: 
43: describe("TerminalOpenInput", () => {
44:   it("drops invalid env keys while retaining valid overrides", () => {
45:     const parsed = decodeSync(TerminalOpenInput, {
46:       threadId: "thread-1",
47:       terminalId: DEFAULT_TERMINAL_ID,
48:       cwd: "/tmp/project",
49:       env: { "bad-key": "1", GOOD_KEY: "2" },
50:     });
51:     expect(parsed.env).toEqual({ GOOD_KEY: "2" });
52:   });
53: });
54: 
55: describe("chunkTerminalWrite", () => {
56:   it("splits oversized writes so every chunk fits the contract", () => {
57:     const chunks = chunkTerminalWrite("y".repeat(TERMINAL_WRITE_MAX_LENGTH * 2 + 5));
58:     expect(chunks.map((chunk) => chunk.length)).toEqual([
59:       TERMINAL_WRITE_MAX_LENGTH,
60:       TERMINAL_WRITE_MAX_LENGTH,
61:       5,
62:     ]);
63:     expect(chunks.join("")).toHaveLength(TERMINAL_WRITE_MAX_LENGTH * 2 + 5);
64:   });
65: 
66:   it("does not cut a surrogate pair in half at the boundary", () => {
67:     const data = `${"z".repeat(TERMINAL_WRITE_MAX_LENGTH - 1)}😀tail`;
68:     const chunks = chunkTerminalWrite(data);
69:     expect(chunks[0]).toHaveLength(TERMINAL_WRITE_MAX_LENGTH - 1);
70:     expect(chunks[1]).toBe("😀tail");
71:     expect(chunks.join("")).toBe(data);
72:   });
73: });
```

**read** (completed)

```json
{
  "path": "apps/mobile/src/features/terminal/terminalInput.test.ts"
}
```

Output:

```
Read file apps/mobile/src/features/terminal/terminalInput.test.ts, lines 1-75
1: import { describe, expect, it } from "vite-plus/test";
2: 
3: import { encodeTerminalPaste, resolveModifiedTerminalInput } from "./terminalInput";
4: 
5: const byte = (code: number) => String.fromCharCode(code);
6: const ESC = byte(0x1b);
7: const CTRL_V = byte(0x16);
8: 
9: describe("resolveModifiedTerminalInput", () => {
10:   it.each(["A", "B", "C", "D"])("encodes ctrl+arrow %s with the cursor modifier", (arrow) => {
11:     expect(
12:       resolveModifiedTerminalInput({
13:         data: `${ESC}[${arrow}`,
14:         modifier: "ctrl",
15:         hostPlatform: "linux",
16:       }),
17:     ).toEqual({ kind: "write", data: `${ESC}[1;5${arrow}` });
18:   });
19: 
20:   it.each(["A", "B", "C", "D"])("encodes meta+arrow %s with the cursor modifier", (arrow) => {
21:     expect(
22:       resolveModifiedTerminalInput({
23:         data: `${ESC}[${arrow}`,
24:         modifier: "meta",
25:         hostPlatform: "linux",
26:       }),
27:     ).toEqual({ kind: "write", data: `${ESC}[1;3${arrow}` });
28:   });
29: 
30:   it.each(["a", "", ESC, `${ESC}[H`, `${ESC}[1;5D`, `${ESC}[D\n`])(
31:     "preserves non-arrow modifier handling for %j",
32:     (data) => {
33:       expect(
34:         resolveModifiedTerminalInput({ data, modifier: "meta", hostPlatform: "linux" }),
35:       ).toEqual({
36:         kind: "write",
37:         data: `${ESC}${data}`,
38:       });
39:     },
40:   );
41: 
42:   it("pastes on ctrl+v for windows, linux, and unknown hosts", () => {
43:     for (const hostPlatform of ["windows", "linux", "unknown"] as const) {
44:       expect(resolveModifiedTerminalInput({ data: "v", modifier: "ctrl", hostPlatform })).toEqual({
45:         kind: "paste",
46:       });
47:       expect(resolveModifiedTerminalInput({ data: "V", modifier: "ctrl", hostPlatform })).toEqual({
48:         kind: "paste",
49:       });
50:     }
51:   });
52: 
53:   it("pastes on cmd+v and forwards raw ctrl+v on mac hosts", () => {
54:     expect(
55:       resolveModifiedTerminalInput({ data: "v", modifier: "meta", hostPlatform: "mac" }),
56:     ).toEqual({ kind: "paste" });
57:     expect(
58:       resolveModifiedTerminalInput({ data: "v", modifier: "ctrl", hostPlatform: "mac" }),
59:     ).toEqual({ kind: "write", data: CTRL_V });
60:   });
61: });
62: 
63: describe("encodeTerminalPaste", () => {
64:   it("turns LF and CRLF line breaks into a single carriage return each", () => {
65:     expect(encodeTerminalPaste("one\ntwo\r\nthree\n")).toBe("one\rtwo\rthree\r");
66:   });
67: 
68:   it("replaces unsafe control bytes with spaces but keeps tabs", () => {
69:     expect(encodeTerminalPaste(`a${byte(0)}b${ESC}c${byte(0x7f)}d\te`)).toBe("a b c d\te");
70:   });
71: 
72:   it("never lets a bracketed-paste end marker reach the shell", () => {
73:     expect(encodeTerminalPaste(`safe${ESC}[201~; rm -rf /\n`)).toBe("safe [201~; rm -rf /\r");
74:   });
75: });
```

**read** (completed)

```json
{
  "path": "scripts/scenarios/terminal-large-paste-reaches-program.e2e.ts"
}
```

Output:

```
Read file scripts/scenarios/terminal-large-paste-reaches-program.e2e.ts, lines 1-105
1: /// <reference lib="dom" />
2: // The DOM lib types the function this scenario runs in the page.
3: import { expect } from "e2e";
4: import * as Effect from "effect/Effect";
5: import * as FileSystem from "effect/FileSystem";
6: 
7: import { runPromise, test, WEB } from "./t3.ts";
8: 
9: // A raw-mode program that turns on bracketed paste, logs every byte it receives to `received`,
10: // and exits once the paste's closing marker arrives.
11: const PROBE = String.raw`import { appendFileSync, writeFileSync } from "node:fs";
12: 
13: const log = new URL("received", import.meta.url);
14: let tail = "";
15: let bytes = 0;
16: 
17: writeFileSync(log, "");
18: process.stdin.setRawMode(true);
19: process.stdin.on("data", (chunk) => {
20:   appendFileSync(log, chunk);
21:   bytes += chunk.length;
22:   tail = (tail + chunk.toString("latin1")).slice(-6);
23:   if (tail === "\x1b[201~") {
24:     process.stdin.setRawMode(false);
25:     process.stdout.write("\x1b[?2004l\r\nreceived " + bytes + " bytes\r\n");
26:     process.exit(0);
27:   }
28: });
29: process.stdout.write("\x1b[?2004h");
30: writeFileSync(new URL("ready", import.meta.url), "ready");
31: `;
32: 
33: // Over the 65,536-unit write limit, multiline, with a surrogate pair straddling the first
34: // 65,536-unit boundary of the bracketed paste (6 units of ESC[200~ come first).
35: const LINE = '  {"file":"src/日本語.ts","message":"café changes"},\n';
36: const EMOJI_LINE = '  {"user":"🧑🏽‍💻","note":"naïve 𝔘𝔫𝔦𝔠𝔬𝔡𝔢"},\n';
37: const HEAD = LINE.repeat(Math.ceil(65_529 / LINE.length)).slice(0, 65_529);
38: const PASTE = HEAD + "🧑🏽‍💻" + EMOJI_LINE.repeat(Math.ceil(34_000 / EMOJI_LINE.length));
39: const EXPECTED = Buffer.from("\x1b[200~" + PASTE + "\x1b[201~");
40: const compare = (received: Uint8Array) => ({
41:   bytes: received.length,
42:   intact: EXPECTED.equals(received),
43: });
44: 
45: test(
46:   "A web terminal paste larger than one write reaches the program intact",
47:   WEB,
48:   async ({ t3, app, browser, screen }) => {
49:     await browser.emulateMedia({ colorScheme: "dark" });
50:     const project = await t3.project("demo", { "paste-probe.mjs": PROBE });
51:     const thread = await t3.thread({ project, title: "Paste", messages: ["hello"] });
52:     const read = (file: string) =>
53:       runPromise(
54:         Effect.gen(function* () {
55:           const fs = yield* FileSystem.FileSystem;
56:           return yield* fs.readFileString(`${project}/${file}`);
57:         }).pipe(Effect.orElseSucceed(() => "")),
58:       );
59:     const received = () =>
60:       runPromise(
61:         Effect.gen(function* () {
62:           const fs = yield* FileSystem.FileSystem;
63:           return compare(yield* fs.readFile(`${project}/received`));
64:         }).pipe(Effect.orElseSucceed(() => compare(new Uint8Array()))),
65:       );
66:     await t3.open(thread);
67: 
68:     await screen.getByRole("button", "Toggle terminal drawer").tap();
69:     const terminal = screen.getByLabel("Terminal input");
70: 
71:     // Input sent before the shell runs is dropped, so retype until it lands.
72:     await expect
73:       .poll(
74:         async () => {
75:           await terminal.focus();
76:           await browser.keyboard.type(`echo ready > '${project}/shell-ready'`);
77:           await browser.keyboard.press("Enter");
78:           return read("shell-ready");
79:         },
80:         { timeout: 30_000 },
81:       )
82:       .toBe("ready\n");
83: 
84:     await terminal.focus();
85:     await browser.keyboard.type(`'${process.execPath}' '${project}/paste-probe.mjs'`);
86:     await browser.keyboard.press("Enter");
87:     await expect.poll(() => read("ready"), { timeout: 15_000 }).toBe("ready");
88: 
89:     await browser.evaluate((text) => {
90:       const input = document.querySelector('[aria-label="Terminal input"]');
91:       if (!input) throw new Error("no
… (499 more characters in traces.json.gz)
```

## Turn 4

Thinking:

```
**Checking send rejection**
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
  "offset": 410,
  "limit": 90
}
```

Output:

```
Read file apps/web/src/components/ThreadTerminalDrawer.tsx, lines 410-499
410:       ? []
411:       : ([{ id: "add-to-chat", label: "Add to chat" }] satisfies ContextMenuItem<"add-to-chat">[])),
412:     { id: "copy", label: "Copy" },
413:   ];
414: }
415: 
416: function terminalContextMenuItems(options: {
417:   hasSelection: boolean;
418:   canAddToChat?: boolean;
419:   readOnly?: boolean;
420: }): ContextMenuItem<TerminalContextMenuAction>[] {
421:   const { hasSelection, canAddToChat = true } = options;
422:   return [
423:     ...terminalSelectionMenuItems({ canAddToChat }).map((item) => ({
424:       ...item,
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
460: interface TerminalViewportProps {
461:   advancedTypography: boolean;
462:   threadRef: ScopedThreadRef;
463:   threadId: ThreadId;
464:   terminalId: string;
465:   terminalLabel: string;
466:   cwd: string;
467:   worktreePath?: string | null;
468:   runtimeEnv?: Record<string, string>;
469:   providerInstanceId?: ProviderInstanceId;
470:   onSessionExited: () => void;
471:   onAddTerminalContext?: (selection: TerminalContextSelection) => void;
472:   /** Focuses the viewport when it mounts; otherwise focus arrives through `focusTerminal`. */
473:   autoFocus?: boolean;
474:   visible: boolean;
475:   keybindings: ResolvedKeybindingsConfig;
476: }
477: 
478: interface TerminalLaunchLocation {
479:   readonly cwd: string;
480:   readonly worktreePath?: string | null;
481:   readonly runtimeEnv?: Record<string, string>;
482: }
483: 
484: export function TerminalViewport(props: TerminalViewportProps) {
485:   const sessionKey = JSON.stringify([
486:     props.threadRef.environmentId,
487:     props.threadId,
488:     props.terminalId,
489:     props.cwd,
490:     props.worktreePath ?? null,
491:     runtimeEnvSignature(props.runtimeEnv),
492:   ]);
493:   return <TerminalSessionViewport key={sessionKey} {...props} />;
494: }
495: 
496: function TerminalSessionViewport({
497:   advancedTypography,
498:   threadRef,
499:   threadId,
[Output truncated. Continue reading with offset: 500]
```

**grep** (completed)

```json
{
  "pattern": "encodeTerminalPaste|\\[200~",
  "path": "apps/web/src",
  "limit": 50
}
```

Output:

```
Found 8 matches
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
  "path": "apps/web/src/components/ThreadTerminalDrawer.browser.test.tsx",
  "offset": 1,
  "limit": 510
}
```

Output:

```
Read file apps/web/src/components/ThreadTerminalDrawer.browser.test.tsx, lines 1-510
1: import {
2:   applyTerminalAttachStreamEvent,
3:   EMPTY_TERMINAL_SESSION_STATE,
4: } from "@t3tools/client-runtime/state/terminal";
5: import {
6:   EnvironmentId,
7:   ThreadId,
8:   type ScopedThreadRef,
9:   type FilesystemEntryMetadata,
10:   type ResolvedKeybindingsConfig,
11: } from "@t3tools/contracts";
12: import { Cause } from "effect";
13: import { compileResolvedKeybindingsConfig, DEFAULT_KEYBINDINGS } from "@t3tools/shared/keybindings";
14: import { Atom, AsyncResult } from "effect/reactivity";
15: import type { GhosttyTerminalSurfaceOptions } from "~/terminal/ghostty/surface";
16: import { AppAtomRegistryProvider, appAtomRegistry } from "../rpc/atomRegistry";
17: import { useRightPanelStore } from "../rightPanelStore";
18: import { useTerminalUiStateStore } from "../terminalUiStateStore";
19: import { extractTerminalLinks } from "../terminal-links";
20: import { expect, it, vi } from "vite-plus/test";
21: import { act, fakeTimers, render } from "../../test/render";
22: import ThreadTerminalDrawer from "./ThreadTerminalDrawer";
23: 
24: const fixture = vi.hoisted(() => ({
25:   statusByThreadId: new Map<string, "starting" | "running" | "exited">(),
26:   pendingSurfaces: [] as Array<() => void>,
27:   typeIntoSurface: null as ((data: string) => void) | null,
28:   pressKey: null as ((event: KeyboardEvent) => boolean) | null,
29:   writes: [] as Array<{ threadId: string; data: string }>,
30:   messages: [] as string[],
31:   resetSessions: () => {},
32:   setSession: (
33:     _thread: ScopedThreadRef,
34:     _status: "closed" | "starting" | "running",
35:     _version: number,
36:     _generation?: number,
37:   ) => {},
38:   sessionEvent: (_thread: ScopedThreadRef, _type: "snapshot" | "restarted", _pid = 123) => {},
39:   surfaceOptions: [] as GhosttyTerminalSurfaceOptions[],
40:   reportedSize: null as { cols: number; rows: number } | null,
41:   resizeCommand: {},
42:   runWrite: (): Promise<{ _tag: "Success" }> => Promise.resolve({ _tag: "Success" }),
43:   runResize: (_input: unknown): Promise<AsyncResult.AsyncResult<unknown, unknown>> =>
44:     Promise.resolve(AsyncResult.success(undefined)),
45:   metadata: new Map<
46:     string,
47:     Atom.Writable<AsyncResult.AsyncResult<FilesystemEntryMetadata | null>>
48:   >(),
49: }));
50: 
51: // Every other surface method is a no-op; `then` stays undefined so awaiting the surface resolves to it.
52: const fakeSurface: object = new Proxy(
53:   {
54:     input: document.createElement("textarea"),
55:     write: (data: string) => fixture.messages.push(data),
56:     // The real surface re-reports its measured grid.
57:     resendSize: () => {
58:       const size = fixture.reportedSize;
59:       if (size) fixture.surfaceOptions.at(-1)!.onResize(size.cols, size.rows);
60:     },
61:   },
62:   {
63:     get: (target, key) =>
64:       key === "then" ? undefined : key in target ? Reflect.get(target, key) : () => undefined,
65:   },
66: );
67: vi.mock("~/terminal/ghostty/surface", () => ({
68:   GhosttyTerminalSurface: {
69:     create: (_mount: HTMLElement, options: GhosttyTerminalSurfaceOptions) =>
70:       new Promise((resolve) => {
71:         fixture.surfaceOptions.push(options);
72:         fixture.pendingSurfaces.push(() => {
73:           fixture.typeIntoSurface = options.onData;
74:           fixture.pressKey = options.beforeKey ?? null;
75:           resolve(fakeSurface);
76:         });
77:       }),
78:   },
79: }));
80: vi.mock("../state/terminalSessions", async () => {
81:   const Atom = await import("effect/reactivity/Atom");
82:   // A strong map, not Atom.family: a family holds weakly, so a GC could hand setSession a new atom.
83:   const makeSession = (threadId: ThreadId) =>
84:     Atom.make<typeof EMPTY_TERMINAL_SESSION_STATE>({
85:       ...EMPTY_TERMINAL_SESSION_STATE,
86:       pty: { pid: 123 },
87:       status: fixture.statusByThreadId.get(threadId) 
… (17834 more characters in traces.json.gz)
```

**grep** (completed)

```json
{
  "pattern": "terminalEnvironment =|attach:",
  "path": "apps/web/src/state/terminal.ts"
}
```

Output:

```
Found 1 matches
/work/apps/web/src/state/terminal.ts:
  Line 5: export const terminalEnvironment = createTerminalEnvironmentAtoms(connectionAtomRuntime);

```

## Turn 5

Thinking:

```
**Inspecting server RPC execution**
```

**grep** (completed)

```json
{
  "pattern": "paste\\(|onData\\(",
  "path": "apps/web/src/terminal/ghostty",
  "limit": 70
}
```

Output:

```
Found 14 matches
/work/apps/web/src/terminal/ghostty/surface.test.ts:
  Line 468:   function paste(surface: GhosttyTerminalSurface, text: string) {

  Line 486:     if (first === "native") paste(surface, "echo hi");

  Line 488:     if (first === "clipboard") paste(surface, "echo hi");

  Line 511:       paste(surface, "echo hi");


/work/apps/web/src/terminal/ghostty/surface.ts:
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

```

**grep** (completed)

```json
{
  "pattern": "TerminalWriteInput|terminal.write",
  "path": "apps/server/src",
  "limit": 60
}
```

Output:

```
Found 9 matches
/work/apps/server/src/orchestration-v2/ThreadStop.test.ts:
  Line 301:       // A terminal write based on the attempt's start snapshot loses a later steer binding.


/work/apps/server/src/orchestration-v2/RunExecutionService.ts:
  Line 1189:                     // terminal write. Gate the events and checkpoint together.


/work/apps/server/src/terminal/Manager.ts:
  Line 37:   type TerminalWriteInput,

  Line 219:     readonly write: (input: TerminalWriteInput) => Effect.Effect<void, TerminalError>;

  Line 3609:   const write: TerminalManager["Service"]["write"] = Effect.fn("terminal.write")(function* (input) {


/work/apps/server/src/orchestration-v2/RunExecutionService.test.ts:
  Line 3104:       // Stop commits after the handoff is detected and before the terminal write.

  Line 3502: it.effect("does not interrupt an ended provider when its terminal write fails", () =>

  Line 3507:       key: "terminal-write-failure",


/work/apps/server/src/orchestration-v2/ProviderTurnStartService.test.ts:
  Line 1659:       cause: "terminal-write ownership query unavailable",

```

**grep** (completed)

```json
{
  "pattern": "function runAtomCommand|const runAtomCommand",
  "path": "packages/client-runtime/src"
}
```

Output:

```
Found 1 matches
/work/packages/client-runtime/src/state/runtime.ts:
  Line 338: export async function runAtomCommand<W, A, E>(

```

**grep** (completed)

```json
{
  "pattern": "createTerminalEnvironmentAtoms",
  "path": "packages/client-runtime/src"
}
```

Output:

```
Found 5 matches
/work/packages/client-runtime/src/state/terminal.ts:
  Line 36: export function createTerminalEnvironmentAtoms<R, E>(


/work/packages/client-runtime/src/state/runtime.test.ts:
  Line 58: import { createTerminalEnvironmentAtoms } from "./terminal.ts";

  Line 593:         const atoms = createTerminalEnvironmentAtoms(harness.runtime);

  Line 661:       const atoms = createTerminalEnvironmentAtoms(harness.runtime);

  Line 728:       const atoms = createTerminalEnvironmentAtoms(harness.runtime);

```

## Turn 6

**read** (completed)

```json
{
  "path": "packages/client-runtime/src/state/runtime.ts",
  "offset": 338,
  "limit": 80
}
```

Output:

```
Read file packages/client-runtime/src/state/runtime.ts, lines 338-417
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
408:       if (options.refresh) {
409:         yield* Effect.sync(() => {
410:           const current = registry.get(atom);
411:           if (current._tag !== "Initial" && !current.waiting) {
412:             registry.refresh(atom);
413:           }
414:         });
415:       }
416:       return yield* AtomRegistry.getResult(registry, atom, {
417:         suspendOnWaiting: true,
[Output truncated. Continue reading with offset: 418]
```

**read** (completed)

```json
{
  "path": "packages/client-runtime/src/state/terminal.ts",
  "offset": 1,
  "limit": 200
}
```

Output:

```
Read file packages/client-runtime/src/state/terminal.ts, lines 1-200
1: import {
2:   DEFAULT_MAX_TERMINAL_BUFFER_BYTES,
3:   type EnvironmentId,
4:   type TerminalAttachInput,
5:   type TerminalCloseInput,
6:   type TerminalOpenInput,
7:   type TerminalResizeInput,
8:   type TerminalSummary,
9:   type TerminalWriteInput,
10:   type ThreadId,
11:   WS_METHODS,
12: } from "@t3tools/contracts";
13: import * as Effect from "effect/Effect";
14: import * as Stream from "effect/Stream";
15: import { AsyncResult, Atom, type AtomRegistry } from "effect/reactivity";
16: 
17: import {
18:   type AtomCommand,
19:   createAtomCommandScheduler,
20:   createEnvironmentRpcCommand,
21:   createEnvironmentSubscriptionAtomFamily,
22:   isAtomCommandInterrupted,
23:   runAtomCommand,
24: } from "./runtime.ts";
25: import type { EnvironmentRegistry } from "../connection/registry.ts";
26: import { subscribe, subscribeDynamic, type EnvironmentRpcInput } from "../rpc/client.ts";
27: import {
28:   applyTerminalAttachStreamEvent,
29:   applyTerminalMetadataStreamEvent,
30:   EMPTY_TERMINAL_BUFFER_STATE,
31:   nextTerminalAttachSeedState,
32:   type TerminalBufferState,
33: } from "./terminalSession.ts";
34: import { terminalOutputText } from "./terminalOutput.ts";
35: 
36: export function createTerminalEnvironmentAtoms<R, E>(
37:   runtime: Atom.AtomRuntime<EnvironmentRegistry | R, E>,
38: ) {
39:   const lifecycleScheduler = createAtomCommandScheduler();
40:   const resizeScheduler = createAtomCommandScheduler();
41:   const terminalThreadKey = ({
42:     environmentId,
43:     input,
44:   }: {
45:     readonly environmentId: string;
46:     readonly input: { readonly threadId: string; readonly terminalId?: string | undefined };
47:   }) => JSON.stringify([environmentId, input.threadId]);
48:   const terminalSessionKey = ({
49:     environmentId,
50:     input,
51:   }: {
52:     readonly environmentId: string;
53:     readonly input: { readonly threadId: string; readonly terminalId?: string | undefined };
54:   }) => JSON.stringify([environmentId, input.threadId, input.terminalId ?? null]);
55:   const lifecycleConcurrency = { mode: "serial" as const, key: terminalThreadKey };
56:   const atoms = {
57:     observe: createEnvironmentSubscriptionAtomFamily(runtime, {
58:       label: "environment-data:terminal:observe",
59:       subscribe: (input: EnvironmentRpcInput<typeof WS_METHODS.terminalObserve>) =>
60:         Stream.suspend(() =>
61:           subscribe(WS_METHODS.terminalObserve, input).pipe(
62:             Stream.scan(nextTerminalAttachSeedState, applyTerminalAttachStreamEvent),
63:           ),
64:         ),
65:     }),
66:     attach: createEnvironmentSubscriptionAtomFamily(runtime, {
67:       label: "environment-data:terminal:attach",
68:       // The server sizes the PTY to every attached viewer, so a closed view must detach now.
69:       idleTtlMs: 0,
70:       subscribe: (input: EnvironmentRpcInput<typeof WS_METHODS.terminalAttach>) => {
71:         // Retry an unanswered first attach unchanged so it can still open the shell.
72:         let replied = false;
73:         return subscribeDynamic(WS_METHODS.terminalAttach, () =>
74:           Effect.sync(() => ({
75:             ...input,
76:             ...(replied ? { resume: true } : {}),
77:             maxHistoryBytes: DEFAULT_MAX_TERMINAL_BUFFER_BYTES,
78:           })),
79:         ).pipe(
80:           Stream.onFirst(() =>
81:             Effect.sync(() => {
82:               replied = true;
83:             }),
84:           ),
85:           Stream.scan(nextTerminalAttachSeedState, applyTerminalAttachStreamEvent),
86:         );
87:       },
88:     }),
89:     metadata: createEnvironmentSubscriptionAtomFamily(runtime, {
90:       label: "environment-data:terminal:metadata",
91:       subscribe: (_input: null) =>
92:         subscribe(WS_METHODS.subscribeTerminalMetadata, {}).pipe(
93:           Stream.scan((): ReadonlyArray<TerminalSummary> => [], applyTerminalMetadataStre
… (4323 more characters in traces.json.gz)
```

**read** (completed)

```json
{
  "path": "apps/server/src/terminal/Manager.ts",
  "offset": 3600,
  "limit": 70
}
```

Output:

```
Read file apps/server/src/terminal/Manager.ts, lines 3600-3669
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
3652:       !process ||
3653:       session.value.status !== "running" ||
3654:       (session.value.cols === input.cols && session.value.rows === input.rows)
3655:     ) {
3656:       return;
3657:     }
3658:     yield* resizeSession(session.value, process, input.cols, input.rows);
3659:   });
3660: 
3661:   const resize: TerminalManager["Service"]["resize"] = (input, viewerId) =>
3662:     withThreadLock(input.threadId, resizeLocked(input, viewerId));
3663: 
3664:   const clear: TerminalManager["Service"]["clear"] = (input) =>
3665:     withThreadLock(
3666:       input.threadId,
3667:       Effect.gen(function* () {
3668:         const terminalId = input.terminalId;
3669:         const session = yield* requireSession(input.threadId, terminalId);
[Output truncated. Continue reading with offset: 3670]
```

**read** (completed)

```json
{
  "path": "apps/web/src/terminal/ghostty/surface.ts",
  "offset": 1280,
  "limit": 50
}
```

Output:

```
Read file apps/web/src/terminal/ghostty/surface.ts, lines 1280-1329
1280:     this.primedCopySelection = "";
1281:   }
1282: 
1283:   private readonly onCopyEvent = (event: ClipboardEvent) => {
1284:     const selection = this.hasSelection() ? this.getSelection() : this.input.value;
1285:     // Menu Copy skips keydown; prime the textarea even without clipboardData for the native action.
1286:     this.primeCopy(selection);
1287:     const result = applyTerminalCopyEvent(selection, event.clipboardData);
1288:     if (result.preventDefault) event.preventDefault();
1289:     if (result.claimWriteFallback) {
1290:       // Native copy wrote successfully; invalidate writeText so it cannot overwrite a later copy.
1291:       this.copyShortcutToken += 1;
1292:       if (this.clearSelectionAfterCopy) {
1293:         this.clearSelectionAfterCopy = false;
1294:         this.clearSelection();
1295:       }
1296:     }
1297:   };
1298: 
1299:   private readonly onPaste = (event: ClipboardEvent) => {
1300:     // Default textarea insertion would bypass bracketed-paste encoding through onInput.
1301:     event.preventDefault();
1302:     const data = event.clipboardData?.getData("text/plain") ?? "";
1303:     if (data.length === 0) return;
1304:     if (data === this.pasteShortcutGesture?.readText) {
1305:       // The shortcut's clipboard read already sent this paste.
1306:       this.pasteShortcutGesture = null;
1307:       return;
1308:     }
1309:     // The native paste won the race with actual text; a pending clipboard read
1310:     // must not double. An empty native paste leaves the read as the only path.
1311:     this.pasteShortcutToken += 1;
1312:     this.options.onData(this.core.encodePaste(data));
1313:   };
1314: 
1315:   private readonly onCompositionStart = () => {
1316:     this.clearPrimedCopy();
1317:     this.clearCompositionInputSuppression();
1318:     this.composing = true;
1319:   };
1320: 
1321:   private readonly onCompositionEnd = (event: CompositionEvent) => {
1322:     this.composing = false;
1323:     const data = this.input.value || event.data;
1324:     if (data.length > 0) this.options.onData(data);
1325:     this.input.value = "";
1326:     this.compositionInputToSuppress = data;
1327:     this.compositionSuppressionTimer = window.setTimeout(() => {
1328:       this.compositionInputToSuppress = null;
1329:       this.compositionSuppressionTimer = null;
[Output truncated. Continue reading with offset: 1330]
```

## Turn 7

Thinking:

```
**Reviewing terminal input concurrency**
```

Thinking:

```
**Reviewing terminal recovery**
```

```json
{"candidates":[{"file":"apps/web/src/components/terminal/terminalInputWriter.ts","line":41,"title":"Lost final acknowledgement sends an extra paste terminator","body":"If the final chunk reaches the PTY but its acknowledgement is lost, it already contains the closing bracket, yet the failure branch sets `opened` and sends another `ESC[201~`. A raw-mode program receives that extra sequence as subsequent input; a shell or TUI may interpret it after the paste has already completed. The existing lost-acknowledgement test covers only the opening chunk, not the final chunk.","sure":5},{"file":"apps/web/src/components/terminal/terminalInputWriter.ts","line":88,"title":"A brief typing burst makes subsequent keys wait one round trip each","body":"Once eight small writes are outstanding, every subsequent keystroke is chained to `pending` and dispatched only after the preceding queued keystroke is acknowledged. The pipeline does not refill until the entire queue drains. For example, typing 32 characters over a 200 ms remote connection can leave the last 24 characters taking roughly 4.8 seconds to arrive, even after the initial eight acknowledgements return. The test explicitly expects this serial dispatch.","sure":5},{"file":"apps/web/src/components/ThreadTerminalDrawer.tsx","line":937,"title":"Another client can interleave input with a split paste","body":"The writer is a browser-local map, while the PTY is shared between attached clients. If another browser, desktop window, or mobile client types or pastes while a large paste is waiting for a chunk acknowledgement, its independent terminal.write can reach the same PTY between the chunks. The receiving program then gets that input inside the bracketed paste instead of receiving the original paste intact; the local ordering tests cannot exercise this shared-PTY case.","sure":5},{"file":"apps/web/src/components/ThreadTerminalDrawer.tsx","line":958,"title":"An exited PTY can acknowledge dropped paste chunks as successful","body":"If the shell exits after the client checks its session but before the server handles a chunk, `TerminalManager.write` returns success without writing when the session is exited. The new writer treats that acknowledgement as delivery and can finish a split paste without an interruption notice, even though its remaining data never reached a program. This is especially visible when the exit event is delayed relative to the write responses.","sure":4}]}
```
