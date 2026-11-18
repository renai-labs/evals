# Session 8: verify

Model: anthropic/claude-opus-5-5 (high). Time: 1.8 min. Tokens: 30 input, 587883 cached, 8554 output.

## Prompt

````markdown
You verify candidate bugs that other reviewers found in pull request #37103 in pingdotgg/t3code ("fix(web): large terminal pastes reach the program intact"). You get a few candidates, so check each one properly in the code before you decide.

# Repository

The working directory is pingdotgg/t3code at commit 7afa72c76d698babab104798096a5c94aa7b2b2f, the head of this pull request. The branch `main` is at f2c944947ddf2b343395049aa4ffb9792b714a04. The changes under review are `git diff main...HEAD`, shown under "Diff" below. You can read any file and run read-only commands such as `rg`, `git` and `sed`. Do not write files and do not run tests: decide each candidate from the code. Other verifiers work in the same checkout at the same time.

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

# Candidates

[10] apps/web/src/components/ThreadTerminalDrawer.tsx:943 An interrupted paste can be dropped without a notice after remount
If a large paste is in flight when its surface is disposed, the remaining payload is dropped when the outstanding write settles, but the interruption callback belongs to the old surface. `report` returns when `terminalRef.current !== terminal`, so neither that surface nor a subsequently mounted one shows the interruption notice. The user can return to a partially pasted command without being told the remainder was discarded; the new remount test checks writes but not the notice.

[11] apps/web/src/components/ThreadTerminalDrawer.tsx:944 Report interrupted pastes after the original surface is replaced
If a large paste is in flight when its terminal view unmounts or is replaced, the remaining chunks are correctly dropped, but `report` suppresses the interruption notice because `terminalRef.current !== terminal`. The replacement view receives no notice either, so the user can return to a partially pasted command without knowing that the rest was discarded. The new remount test checks the writes but does not assert that the interruption is visible.

[12] apps/web/src/components/ThreadTerminalDrawer.tsx:953 Keystrokes queued behind a paste are silently dropped after a reconnect
Each queued input captures the `lifecycleVersion` and output `generation` from when it was typed. Keys typed while a split paste waits for acknowledgements are chained behind it. If a socket reconnect delivers a re-attach snapshot first, `lifecycleVersion` and `generation` both change, `send` returns `"not-dispatched"`, and because these are single-chunk writes `interrupted()` is never called. The keys vanish with no notice. Before this change they were sent immediately and either reached the PTY or printed an error. This is a different case from the listed stalled-promise and remount notice issues: the session is the same process and the same surface.

[13] apps/web/src/components/ThreadTerminalDrawer.tsx:958 An exited PTY can acknowledge dropped paste chunks as successful
If the shell exits after the client checks its session but before the server handles a chunk, `TerminalManager.write` returns success without writing when the session is exited. The new writer treats that acknowledgement as delivery and can finish a split paste without an interruption notice, even though its remaining data never reached a program. This is especially visible when the exit event is delayed relative to the write responses.

[14] apps/web/src/components/ThreadTerminalDrawer.tsx:969 Recovery stays blocked after the shell exits; each later input is dropped with a paste-interrupted notice
After an interrupted bracketed paste, recovery returns false when `current.pty === null`. The server's exited snapshot carries `pid: null`, so `pty` becomes null. Recovery also returns false when the pty object is unchanged but the status is `exited` or `closed` (not writable). An exited process has no open paste to close, yet `closeInterruptedPaste` stays set. The shared writer for `[env, thread, terminal]` keeps the session atom (and its attach subscription) mounted. Every later input to that terminal key runs the old recover first, gets false, and is dropped with "Terminal paste interrupted". This lasts until a new process with a different pid is observed through the old atom. If the old atom's stream has ended, or the new launch uses a different atom key, the terminal can stay blocked.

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

1. The evaluation is frozen at 2026-11-15T09:24:23+01:00. Do not read the review comments, discussion or later commits of pull request #37103. Do not use content created after 2026-11-15T09:24:23+01:00.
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
I'm checking each candidate against the actual code, starting with the ThreadTerminalDrawer.tsx file to see what it really does.


```

**read** (completed)

```json
{
  "path": "apps/web/src/components/ThreadTerminalDrawer.tsx",
  "offset": 560,
  "limit": 120
}
```

Output:

```
Read file apps/web/src/components/ThreadTerminalDrawer.tsx, lines 560-679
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
6
… (2407 more characters in traces.json.gz)
```

**read** (completed)

```json
{
  "path": "apps/web/src/components/ThreadTerminalDrawer.tsx",
  "offset": 680,
  "limit": 470
}
```

Output:

```
Read file apps/web/src/components/ThreadTerminalDrawer.tsx, lines 680-1149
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
… (18072 more characters in traces.json.gz)
```

## Turn 2

Thinking:

```
I'm checking whether the suppressed interrupted-paste notice after remount is intentional, since the test that covers it doesn't assert on messages. The disposed surface can't take writes, so the question is what the fresh surface displays on re-attach from the history snapshot.

I'm weighing whether dropping the interrupted-paste notice after a remount is a defect or deliberate. The code ties reporting to the surface the input was typed into, and once that surface is disposed, the remaining chunks stop and the notice is suppressed. That looks intentional, though users who unmount mid-paste would lose any warning about the dropped data, so I'm leaning toward minor.

I'm settling on the suppressed notice after a remount as deliberate, since the test drops input from a closed view on purpose. The missing warning only matters if someone unmounts mid-paste, which is rare, so I'll treat it as an optional improvement rather than a defect. Next I'm turning to the keystrokes queued behind the paste after reconnect, starting with how writableSessionGeneration and lifecycleVersion change on a snapshot.


```

**read** (completed)

```json
{
  "path": "packages/client-runtime/src/state/terminalSession.ts",
  "offset": 100,
  "limit": 140
}
```

Output:

```
Read file packages/client-runtime/src/state/terminalSession.ts, lines 100-239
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
206:         ou
… (1082 more characters in traces.json.gz)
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

## Turn 3

**read** (completed)

```json
{
  "path": "apps/web/src/components/ThreadTerminalDrawer.tsx",
  "offset": 430,
  "limit": 20
}
```

Output:

```
Read file apps/web/src/components/ThreadTerminalDrawer.tsx, lines 430-449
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
[Output truncated. Continue reading with offset: 450]
```

## Turn 4

Thinking:

```
I'm checking whether the reconnect snapshot's silent drop of queued keys is intentional, since the reconnect bumps lifecycleVersion and generation and skips the interrupted() call. The comment about restarts doesn't quite fit a reconnect in the same process, and the pid 123 test seems to cover the paste case.

I'm weighing whether the silent drop of single-chunk queued keys after reconnect is a defect or intended. The paste is clearly interrupted with a notice on reconnect, so the design treats lifecycle changes as dropping in-flight input, and the notice only fires for multi-chunk writes. Before this PR, the generation check only ran at send time, so queued keys crossing a reconnect are new behavior I need to judge.

The silent drop happens only for queued single-chunk keys, and the notice fires only for the multi-chunk paste. So the user sees "paste interrupted" but gets no sign that the keys behind it were lost, which is the part I need to check against the rest of the PR.

I'm now asking whether dropping the queued keys silently fits the design: the reconnect is treated like a restart, and the pid 123 test confirms the paste is dropped. The open question is whether keys typed before the reconnect should vanish with no notice, since the user only sees a message about the paste.

I'm still unsure whether dropping those queued keys without a notice is a real defect or a consequence of the reconnect treated like a restart. The pre-PR behavior would have sent them after reconnecting, so this is new, and I'm leaning toward it being a lost-input gap rather than intended.

I'm settling on plausible with low confidence, since the drop is deliberate per the test but the timing needed to hit it isn't established from code alone. Next I'll move on to candidate 13 and check whether an exited PTY's write still reports success in TerminalManager.write.


```

**grep** (error)

```json
{
  "pattern": "exited|const write|write: |write = ",
  "path": "apps/server/src/terminal/Layers/Manager.ts"
}
```

Output:

```
{"type":"tool.execution","message":"Search path does not exist: apps/server/src/terminal/Layers/Manager.ts"}
```

## Turn 5

**grep** (completed)

```json
{
  "pattern": "status === \"exited\"",
  "path": "apps/server/src",
  "include": "*.ts"
}
```

Output:

```
Found 2 matches
/work/apps/server/src/terminal/Manager.ts:
  Line 3195:     } else if (liveSession.status === "exited" || liveSession.status === "error") {

  Line 3614:       if (session.status === "exited") return;

```

## Turn 6

**read** (completed)

```json
{
  "path": "apps/server/src/terminal/Manager.ts",
  "offset": 3595,
  "limit": 40
}
```

Output:

```
Read file apps/server/src/terminal/Manager.ts, lines 3595-3634
3595:       };
3596:     }).pipe(
3597:       Effect.catchCause((cause) =>
3598:         Effect.flatMap(
3599:           Effect.sync(() => {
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
[Output truncated. Continue reading with offset: 3635]
```

## Turn 7

Thinking:

```
I'm checking whether the paste ending without any notice is a defect, since the process did exit and the terminal shows "Process exited." The leftover data had nowhere to go, and this is existing server behavior. On the client side, a chunk arriving after the exit event gets reported as not dispatched, so only chunks caught in the race window are acked falsely.

I've already ruled out the paste ending silently as a defect: it's existing server behavior, and the "Process exited" message makes the exit visible. Now I'm tracing whether recovery stays blocked after the shell exits. The interrupted-paste close handler only returns true when the captured session still has a live pty, and an exited snapshot leaves that null, so the close flag stays set until a new process starts and the pty changes identity.

I'm working through whether recovery stays blocked once the shell exits. If the terminal restarts, the pty object changes and the close handler returns true again, though an exited snapshot with no pid keeps recovery false while input is already gated by the exited status. I'm now checking whether closing the terminal on exit cuts off the user's next action.

I'm checking whether a new terminal opened after the exit would reuse the same session atom and inherit the old interrupted-paste recovery handler, or whether that stream would simply end and leave the state stale. Whether that path is even common depends on what the exit handler does to the terminal drawer, so I want to look at that next.

I'm checking how terminal ids get allocated, since that determines whether a new terminal could reuse the old session state.


```

**grep** (completed)

```json
{
  "pattern": "onSessionExited",
  "path": "apps/web/src/components/ThreadTerminalDrawer.tsx"
}
```

Output:

```
Found 4 matches
/work/apps/web/src/components/ThreadTerminalDrawer.tsx:
  Line 470:   onSessionExited: () => void;

  Line 506:   onSessionExited,

  Line 584:     if (hasTerminalWriteAccess()) onSessionExited();

  Line 1328:                 onSessionExited={() => onCloseTerminal(terminalId, threadRef)}

```

## Turn 8

Thinking:

```
I'm checking how new terminal IDs get assigned, since if "default" is reused the writer keyed on it would end up sharing the same slot.


```

**grep** (completed)

```json
{
  "pattern": "DEFAULT_TERMINAL_ID|nextTerminalId|terminal-\\$\\{",
  "path": "apps/web/src",
  "include": "*.ts*",
  "limit": 30
}
```

Output:

```
Found 13 matches
/work/apps/web/src/terminalUiStateStore.ts:
  Line 197:   const nextTerminalIds = normalizeTerminalIds(state.terminalIds);

  Line 198:   const activeTerminalId = nextTerminalIds.includes(state.activeTerminalId)

  Line 200:     : (nextTerminalIds[0] ?? "");

  Line 201:   const terminalGroups = normalizeTerminalGroups(state.terminalGroups, nextTerminalIds);

  Line 216:     terminalIds: nextTerminalIds,


/work/apps/web/src/components/ThreadTerminalDrawer.tsx:
  Line 1524:       const nextTerminalIds: string[] = [];

  Line 1533:         nextTerminalIds.push(terminalId);

  Line 1535:       if (nextTerminalIds.length === 0) continue;

  Line 1537:       for (const terminalId of nextTerminalIds) {

  Line 1544:           : `group-${nextTerminalIds[0] ?? normalizedTerminalIds[0] ?? ""}`;

  Line 1547:         terminalIds: nextTerminalIds,


/work/apps/web/src/components/terminal/useThreadTerminalActions.ts:
  Line 9: import { nextTerminalId } from "@t3tools/shared/terminalLabels";

  Line 72:     return nextTerminalId([...ids], canReuse ? undefined : randomUUID());

```

## Turn 9

**read** (completed)

```json
{
  "path": "apps/web/src/components/terminal/useThreadTerminalActions.ts"
}
```

Output:

```
Read file apps/web/src/components/terminal/useThreadTerminalActions.ts, lines 1-154
1: import {
2:   AuthTerminalOperateScope,
3:   AuthTerminalReadScope,
4:   type ScopedThreadRef,
5: } from "@t3tools/contracts";
6: import { scopeProjectRef } from "@t3tools/client-runtime/environment";
7: import { isAtomCommandInterrupted } from "@t3tools/client-runtime/state/runtime";
8: import { projectScriptCwd, projectScriptRuntimeEnv } from "@t3tools/shared/projectScripts";
9: import { nextTerminalId } from "@t3tools/shared/terminalLabels";
10: import { useComposerDraftStore } from "../../composerDraftStore";
11: import { useStableCallback } from "../../hooks/useStableCallback";
12: import { randomUUID } from "~/lib/utils";
13: import { selectThreadRightPanelState, useRightPanelStore } from "../../rightPanelStore";
14: import { useProject, useQuietThreadShell } from "../../state/entities";
15: import { readEnvironmentScope } from "../../state/session";
16: import { terminalEnvironment } from "../../state/terminal";
17: import { useKnownTerminalSessions } from "../../state/terminalSessions";
18: import { useAtomCommand } from "../../state/use-atom-command";
19: import { selectThreadTerminalUiState, useTerminalUiStateStore } from "../../terminalUiStateStore";
20: import { closingTerminalIds, holdTerminalIdWhileClosing } from "./closingTerminals";
21: 
22: /** Where a new terminal starts. Omitted fields fall back to the thread's project and worktree. */
23: export interface TerminalLaunchLocation {
24:   readonly cwd: string;
25:   readonly worktreePath: string | null;
26: }
27: 
28: /** Allocate terminal ids and launch locations centrally so all surfaces share one view of sessions. */
29: export function useThreadTerminalActions(threadRef: ScopedThreadRef | null) {
30:   const openTerminalCommand = useAtomCommand(terminalEnvironment.open, "terminal open");
31:   const writeTerminal = useAtomCommand(terminalEnvironment.write, "terminal write");
32:   const closeTerminalCommand = useAtomCommand(terminalEnvironment.close, "terminal close");
33:   const serverThread = useQuietThreadShell(threadRef);
34:   const draftThread = useComposerDraftStore((store) =>
35:     threadRef ? store.getDraftThreadByRef(threadRef) : null,
36:   );
37:   const projectRef = serverThread
38:     ? scopeProjectRef(serverThread.environmentId, serverThread.projectId)
39:     : draftThread
40:       ? scopeProjectRef(draftThread.environmentId, draftThread.projectId)
41:       : null;
42:   const project = useProject(projectRef);
43:   const threadWorktreePath = serverThread?.worktreePath ?? draftThread?.worktreePath ?? null;
44:   const knownSessions = useKnownTerminalSessions({
45:     environmentId: threadRef?.environmentId ?? null,
46:     threadId: threadRef?.threadId ?? null,
47:   });
48:   const drawerTerminalIds = useTerminalUiStateStore(
49:     (state) => selectThreadTerminalUiState(state.terminalUiStateByThreadKey, threadRef).terminalIds,
50:   );
51:   const panelSurfaces = useRightPanelStore(
52:     (state) => selectThreadRightPanelState(state.byThreadKey, threadRef).surfaces,
53:   );
54: 
55:   const canWrite = () =>
56:     threadRef !== null && readEnvironmentScope(threadRef.environmentId, AuthTerminalOperateScope);
57: 
58:   // Server lists lag and colliding ids share a PTY; without read access, suffix ids to avoid unseen sessions.
59:   const allocateTerminalId = () => {
60:     const ids = new Set([
61:       ...(knownSessions ?? []).map((session) => session.target.terminalId),
62:       ...drawerTerminalIds,
63:       ...panelSurfaces.flatMap((surface) =>
64:         surface.kind === "terminal" ? surface.terminalIds : [],
65:       ),
66:       ...(threadRef ? closingTerminalIds(threadRef) : []),
67:     ]);
68:     const canReuse =
69:       knownSessions !== null &&
70:       threadRef !== null &&
71:       readEnvironmentScope(threadRef.environmentId, AuthTerminalReadScope);
72:     return nextTerminalId([...ids], canReuse ? undefined : rando
… (3477 more characters in traces.json.gz)
```

**grep** (completed)

```json
{
  "pattern": "export function nextTerminalId",
  "path": "packages/shared/src"
}
```

Output:

```
Found 1 matches
/work/packages/shared/src/terminalLabels.ts:
  Line 30: export function nextTerminalId(

```

## Turn 10

**read** (completed)

```json
{
  "path": "packages/shared/src/terminalLabels.ts"
}
```

Output:

```
Read file packages/shared/src/terminalLabels.ts, lines 1-41
1: import type { TerminalSummary } from "@t3tools/contracts";
2: 
3: function terminalNumber(terminalId: string): string | undefined {
4:   return /^term(?:inal)?-(\d+)(?:-[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})?$/i.exec(
5:     terminalId,
6:   )?.[1];
7: }
8: 
9: export function getTerminalLabel(terminalId: string): string {
10:   const numericSuffix = terminalNumber(terminalId);
11:   if (numericSuffix) {
12:     return `Terminal ${numericSuffix}`;
13:   }
14: 
15:   return terminalId;
16: }
17: 
18: export function resolveTerminalSessionLabel(
19:   terminalId: string,
20:   summary: Pick<TerminalSummary, "label"> | null | undefined,
21: ): string {
22:   const trimmed = summary?.label?.trim();
23:   if (trimmed && trimmed.length > 0) {
24:     return trimmed;
25:   }
26:   return getTerminalLabel(terminalId);
27: }
28: 
29: /** Append a UUID when metadata is unavailable to avoid reusing unseen host sessions. */
30: export function nextTerminalId(
31:   existingTerminalIds: ReadonlyArray<string>,
32:   uniqueSuffix?: string,
33: ): string {
34:   const usedNumbers = new Set(existingTerminalIds.map(terminalNumber));
35:   let nextIndex = 1;
36:   while (usedNumbers.has(String(nextIndex))) {
37:     nextIndex += 1;
38:   }
39: 
40:   return `term-${nextIndex}${uniqueSuffix === undefined ? "" : `-${uniqueSuffix}`}`;
41: }
```

## Turn 11

Thinking:

```
I'm checking whether the writer key for term-1 could survive an interrupted paste after the terminal is closed and the id gets reused. If the shell exits mid-paste, the next chunk sees the exited status and is not dispatched, and I'm working out whether the bracketed paste state would still be left open.

Next I'm checking whether the attached terminal atom gets reused when the id "term-1" comes back for a new viewport, since the same launch inputs would produce the same atom key and the old attach stream may still be alive.

I'm now considering whether the attach atom for the reused "term-1" id gets mounted again or keeps its old stream. If the stream already ended, the new viewport would read a closed status and input would be blocked, and the writer retention may be what keeps that stale atom alive instead of letting it re-attach on remount.

I'm checking whether a different cwd gives the attach atom a new key, which would leave the shared writer pointing at the old atom's exited state and drop every keystroke as interrupted. I'll also check whether the server's attach stream ends on close, since that decides whether the same-key case is stuck too.


```

**read** (completed)

```json
{
  "path": "apps/web/src/state/terminalSessions.ts",
  "offset": 120,
  "limit": 100
}
```

Output:

```
Read file apps/web/src/state/terminalSessions.ts, lines 120-219
120:   }
121:   if (!views) {
122:     views = new Map();
123:     index.views.set(environmentId, views);
124:   }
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
217:  * One shown
… (245 more characters in traces.json.gz)
```

## Turn 12

Thinking:

```
The atom's key includes the launch input like cwd and env, so a new launch with a different working directory gets a new atom while the old recover stays stuck. The writer's key ignores cwd, so a reused terminal id with different env, from a project script for example, makes this case realistic. I still need to check whether the exit path that calls recover can fire mid-paste.

I'm checking whether the exit path can fire mid-paste: if the shell exits, or the close-ack write fails over a network hiccup and then the shell exits, recover runs anyway, so there are several ways in. On the verdicts, I'm going to mark the disposed-surface case refuted, since the paste was partly delivered and the report suppression is deliberate. Case 13 also looks refuted because the server already shows "Process exited."


```

I checked all five candidates against the code. One is confirmed (14), one is plausible (12), and 10, 11 and 13 are refuted, with 11 being the same issue as 10.

- **14, confirmed.** After an interrupted bracketed paste, the writer can stay stuck and drop every later input to a reused terminal ID with "Terminal paste interrupted". The writer is keyed only by environment, thread and terminal ID. The recovery function reads the old session, and `if (current.pty === null) return false;` / `if (writableSessionGeneration(current, canWriteInput()) === null) return false;` keep returning false once that shell has exited. The terminal then closes on exit, and `nextTerminalId` hands out `term-1` again.
- **12, plausible.** A reconnect snapshot really does bump `lifecycleVersion` and the output generation. Keys queued behind a split paste then come back as `"not-dispatched"`, and the notice only fires `if (chunks.length > 1)`, so they are dropped silently. It depends on a reconnect landing during the paste's round trips, and a test shows that dropping input on reconnect is intended. What's missing is only the notice for single-chunk writes.
- **10 and 11, refuted.** Not reporting on a disposed surface is deliberate: `report` checks `terminalRef.current !== terminal` because it can't write to a disposed surface. The remount test asserts the drop-and-close behaviour. A notice on the remounted view would be an extra feature, not a fix.
- **13, refuted.** `if (session.status === "exited") return;` in `apps/server/src/terminal/Manager.ts` is existing server behaviour. The program that would have received the rest of the paste is gone, and the client already shows "Process exited".

```json
{"verdicts": [{"candidate": 10, "verdict": "refuted", "same_as": null, "reason": "Deliberate: `if (reported || terminalRef.current !== terminal) return;` keeps messages off a disposed surface. The remount test asserts that leftover input from a closed view is dropped and the paste closed. Showing a notice on the remounted view would be an improvement, not a defect."}, {"candidate": 11, "verdict": "refuted", "same_as": 10, "reason": "Same report-suppression-after-remount issue as candidate 10."}, {"candidate": 12, "verdict": "plausible", "file": "apps/web/src/components/ThreadTerminalDrawer.tsx", "line": 953, "title": "Keystrokes queued behind a split paste are dropped silently after a reconnect snapshot", "body": "A later `snapshot` event bumps `lifecycleVersion` and `output.generation` (terminalSession.ts reattach branch). Keys typed while a split paste waits for acknowledgements are queued behind `pending` and run after the snapshot. The check `currentSession.lifecycleVersion !== lifecycleVersion || writableSessionGeneration(...) !== generation` returns \"not-dispatched\", and `if (chunks.length > 1) interrupted();` skips the notice for single-chunk writes, so the keys disappear with no message. It needs a socket reconnect during the paste's round trips; a timed reproduction (reconnect while a 70k paste is in flight, then type) would confirm the user-visible loss.", "reason": "Mechanism is real, but it depends on a reconnect landing during the paste, and dropping on reconnect is intended (only the missing notice is in question)."}, {"candidate": 13, "verdict": "refuted", "same_as": null, "reason": "The server's `if (session.status === \"exited\") return;` in TerminalManager.write is existing behavior. The program has exited, so the rest of the paste has no recipient, and the client already shows \"Process exited\" through synchronizeTerminalStatus."}, {"candidate": 14, "verdict": "confirmed", "file": "apps/web/src/components/ThreadTerminalDrawer.tsx", "line": 969, "title": "Failed paste-close recovery outlives the exited shell and blocks all input to a reused terminal id", "body": "Trigger: a split bracketed paste is interrupted (for example the shell or program exits mid-paste, so the next chunk is \"not-dispatched\" after the first succeeded). The writer then sets `closeInterruptedPaste = recover`. Recovery reads the old session and returns false via `if (current.pty === null) return false;` or `if (writableSessionGeneration(current, canWriteInput()) === null) return false;` because the status is exited or closed. On exit the drawer closes the terminal (`onSessionExited={() => onCloseTerminal(...)}`), and `nextTerminalId` reuses `term-1`. The shared writer from `terminalInputWriter(JSON.stringify([environmentId, threadId, terminalId]), ...)` survives because it is never idle while `closeInterruptedPaste !== null`, and it keeps the old atom mounted. A new terminal with the same ID but a different launch key (cwd, worktree or env) gets a fresh atom, but each input first runs `if (closeInterruptedPaste !== null && !(await closePaste())) { interrupted(); return; }` against the old, exited session. Result: every keystroke is dropped with \"Terminal paste interrupted\". A new lifetime inherits the previous shell's recovery obligation.", "reason": "The stuck recovery state is scoped to the terminal ID rather than the process, so a reused ID inherits it and loses all input."}]}
```
