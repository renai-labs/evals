# Session 6: verify

Model: anthropic/claude-opus-5-5 (high). Time: 1.8 min. Tokens: 20 input, 251617 cached, 9793 output.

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

[0] apps/web/src/components/terminal/terminalInputWriter.ts:41 Lost final acknowledgement sends an extra paste terminator
If the final chunk reaches the PTY but its acknowledgement is lost, it already contains the closing bracket, yet the failure branch sets `opened` and sends another `ESC[201~`. A raw-mode program receives that extra sequence as subsequent input; a shell or TUI may interpret it after the paste has already completed. The existing lost-acknowledgement test covers only the opening chunk, not the final chunk.

[1] apps/web/src/components/terminal/terminalInputWriter.ts:42 A lost final-chunk acknowledgement can inject an extra closing marker
If the final chunk of a split bracketed paste reaches the PTY, including its closing marker, but its RPC acknowledgement is lost, the false result sets opened and triggers recovery. Recovery sends a second closing marker even though the original paste is already closed. A raw-mode program receives extra bytes, and an interactive application can interpret the stray escape sequence as input. The current lost-acknowledgement test covers only the opening chunk.

[2] apps/web/src/components/terminal/terminalInputWriter.ts:42 First chunk that definitely never reached the server still arms recovery and later sends a stray ESC[201~
Any `false` result from `send` for a bracketed split sets `opened = true`. That includes failures where the RPC never left the client, such as `EnvironmentRpcUnavailableError` while the socket is down but the session state still says running, and typed server rejections. Recovery then writes a lone `\x1b[201~` to the PTY as soon as the session is writable again (a reconnect snapshot with the same pid keeps `pty`, so `current.pty === session.pty`). The program never received `ESC[200~`, so it gets an unmatched end-of-paste sequence as input. Readline and zsh can echo or misinterpret it, and raw-mode programs get garbage bytes. The code does not distinguish a lost acknowledgement (which the test covers) from a definite non-delivery.

[3] apps/web/src/components/terminal/terminalInputWriter.ts:88 A brief typing burst makes subsequent keys wait one round trip each
Once eight small writes are outstanding, every subsequent keystroke is chained to `pending` and dispatched only after the preceding queued keystroke is acknowledged. The pipeline does not refill until the entire queue drains. For example, typing 32 characters over a 200 ms remote connection can leave the last 24 characters taking roughly 4.8 seconds to arrive, even after the initial eight acknowledgements return. The test explicitly expects this serial dispatch.

[4] apps/web/src/components/terminal/terminalInputWriter.ts:88 Queued keystrokes remain serialized after a paste
If a user types while a large paste is awaiting acknowledgements, every keystroke is appended to the pending promise chain. Once the paste completes, those single-character writes are dispatched one at a time rather than through the eight-write immediate window. On a high-latency remote connection, a short burst can take many round trips to appear, and continued typing keeps the queue growing.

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
I'm reading through the sendChunks function, checking how the bracketed paste flag gets set when a chunk send returns something other than true.

I'm weighing the case where the final chunk's send fails: if it never reached the PTY, the paste is still open and a closing sequence is needed, but if it did arrive, that closing sequence is an extra stray. The code sends the close either way, which seems a deliberate choice under ambiguity, and I'm checking whether that tradeoff holds up against the lost-ack test for the opening chunk.

I'm checking whether a stray closing sequence is harmful when the paste was never actually open, since the code arms recovery even after a definite send failure. If the send fails outright, recovery still runs and writes the closing sequence to the PTY, so I'm weighing whether readline or zsh would swallow that cleanly or show garbage.

I'm weighing whether the deliberate close after an ambiguous final-chunk failure is a real defect or just an inherent tradeoff. A definite non-delivery like an unavailable RPC still arms recovery, which looks like the gap, since a typed error could be told apart from a lost acknowledgement. The final-chunk case can't be resolved the same way, because if that chunk never arrived the paste is genuinely still open.

I'm weighing whether a stray ESC[201~ does any harm outside paste mode, since readline may not bind that sequence and could ring a bell or show garbage. The final-chunk lost-ack case is rare, since it needs a connection drop between the server write and its response.

I'm weighing whether to treat the final-chunk close as a deliberate conservative choice, since leaving the paste open risks stuck bracketed-paste mode, which seems worse than a stray closing sequence.

I'm checking whether a definite non-delivery, like a dropped socket, can still return false and arm recovery, since the not-dispatched case suggests the author already separated those. I'm looking at the drawer's precheck and the RPC error paths to see whether a connection that looks running can still fail outright.

I'm checking the burst case next: once eight sends are outstanding, the ninth gets chained onto the pending queue, and every later write chains onto that too, so input goes out one round trip at a time. At a high round-trip time, typing faster than one keystroke per round trip would keep the queue growing.

I'm testing whether the serial dispatch on later writes is a regression or intended. The test expects each queued write to go out only after the previous one settles, so that looks deliberate, and I'm noting the latency cost for keystrokes when round trips are slow.

I'm checking whether serial dispatch hurts typing in practice: the window only fills when about eight writes are in flight at once, which needs a burst like held-key repeat on a slow connection rather than normal typing.

I'm checking the queued-input test next, which seems to confirm that later keystrokes are held behind the paste chunks one round trip at a time. I'm verifying whether the assertion really forbids the next chunk from going out before the previous one settles.

I'm deciding that both serial-dispatch cases are intended, since the test asserts that the next write waits for the previous one to settle. The paste-time case and the typing-burst case share the same root, where the queue never returns to immediate dispatch while it has work. I'll now turn to the drawer and the RPC error paths to check whether a dropped connection can still return false.


```

**grep** (completed)

```json
{
  "pattern": "isAtomCommandInterrupted|EnvironmentRpcUnavailable",
  "path": "apps/web/src",
  "limit": 30
}
```

Output:

```
Found 30 matches
/work/apps/web/src/components/CommandPalette.tsx:
  Line 42:   isAtomCommandInterrupted,

  Line 1986:       if (!isAtomCommandInterrupted(createResult)) {

  Line 2148:         if (!isAtomCommandInterrupted(lookupResult)) {

  Line 2240:       if (!isAtomCommandInterrupted(startResult)) {


/work/apps/web/src/components/threadTitleRegenerationToast.ts:
  Line 4:   isAtomCommandInterrupted,

  Line 14:     if (isAtomCommandInterrupted(result)) return null;


/work/apps/web/src/browser/useOpenLink.ts:
  Line 3:   isAtomCommandInterrupted,

  Line 43:       if (isAtomCommandInterrupted(result)) return;


/work/apps/web/src/components/onboarding/WelcomePage.tsx:
  Line 15:   isAtomCommandInterrupted,

  Line 518:       if (!isAtomCommandInterrupted(result)) {

  Line 1091:         if (!isAtomCommandInterrupted(result)) {

  Line 1574:             if (!isAtomCommandInterrupted(result)) {

  Line 1607:         } else if (!isAtomCommandInterrupted(threadImportResult)) {


/work/apps/web/src/components/settings/ProviderSetupSection.tsx:
  Line 2:   isAtomCommandInterrupted,

  Line 170:       if (!isAtomCommandInterrupted(result)) {


/work/apps/web/src/components/pullRequest/useThreadLinkedPullRequest.ts:
  Line 10:   isAtomCommandInterrupted,

  Line 87:       if (isAtomCommandInterrupted(result)) return;


/work/apps/web/src/components/settings/AddEnvironmentDialog.tsx:
  Line 14:   isAtomCommandInterrupted,

  Line 176:       if (session === savedBackendSessionRef.current && !isAtomCommandInterrupted(result)) {

  Line 239:       if (!isAtomCommandInterrupted(result)) {

  Line 448:       if (!isAtomCommandInterrupted(result)) {


/work/apps/web/src/components/settings/ProviderAuthenticationSection.tsx:
  Line 2:   isAtomCommandInterrupted,

  Line 119:       else if (!isAtomCommandInterrupted(result)) {

  Line 386:                           if (!isAtomCommandInterrupted(result))


/work/apps/web/src/components/settings/DiagnosticsSettings.tsx:
  Line 17:   isAtomCommandInterrupted,

  Line 786:       if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {

  Line 860:       if (!isAtomCommandInterrupted(result)) {


/work/apps/web/src/components/settings/useProjectScriptSettings.ts:
  Line 4:   isAtomCommandInterrupted,

  Line 39:   if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {


/work/apps/web/src/components/settings/ResourceTelemetryDiagnostics.tsx:
  Line 35:   isAtomCommandInterrupted,


(Results are truncated: showing first 30 results. Consider using a more specific path or pattern.)
```

**read** (completed)

```json
{
  "path": "apps/web/src/components/ThreadTerminalDrawer.tsx",
  "offset": 560,
  "limit": 80
}
```

Output:

```
Read file apps/web/src/components/ThreadTerminalDrawer.tsx, lines 560-639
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
… (267 more characters in traces.json.gz)
```

## Turn 2

Thinking:

```
I'm checking the writer's send loop: each chunk's result decides whether the bracketed-paste state stays open, and a non-true result ends the loop early. The tricky case is a final chunk whose acknowledgement was lost, where the writer marks the paste as open even though the chunk may have reached the other side.

I'm weighing whether closing the paste with an extra terminator is a defect: if the final chunk's acknowledgement was lost, it may or may not have arrived, so the code deliberately assumes it might have and still closes the paste, which is the intended tradeoff.

I'm checking whether a lost acknowledgement on the final chunk is a real defect or the intended tradeoff, since closing the paste might send a stray terminator if the chunk had actually arrived. Even so, leaving the program stuck in paste mode looks worse, so the design choice seems deliberate. Still, a definite non-delivery shouldn't arm the recovery path the same way.

I'm now checking the second candidate: a definite non-delivery, such as an unavailable RPC, still arms the recovery path. If the session's terminal has not changed, the writer would send a stray end marker to a program that never received the paste start, and I need to see how readline would treat that.

I'm now looking at whether a failure before the send is distinguishable from a lost acknowledgement, which would decide if the recovery path should fire for a definite non-delivery. I want to check what errors the write command can produce and whether the drawer can tell them apart.


```

**read** (completed)

```json
{
  "path": "apps/web/src/components/ThreadTerminalDrawer.tsx",
  "offset": 900,
  "limit": 90
}
```

Output:

```
Read file apps/web/src/components/ThreadTerminalDrawer.tsx, lines 900-989
900:         switch (clicked) {
901:           case "add-to-chat":
902:             if (selectionAction && canAddSelectionToChat()) {
903:               addSelectionToChat(selectionAction.clipboardText);
904:             }
905:             return;
906:           case "copy":
907:             if (selectionAction) await copySelection(selectionAction.clipboardText, requestId);
908:             return;
909:           case "paste":
910:             await pasteFromClipboard(requestId);
911:             return;
912:           case "select-all":
913:             terminalRef.current?.selectAll();
914:             focusIfCurrent(requestId);
915:             return;
916:           case "scroll-to-bottom":
917:             terminalRef.current?.scrollToBottom();
918:             focusIfCurrent(requestId);
919:             return;
920:         }
921:       };
922: 
923:       const readInputSession = () => appAtomRegistry.get(terminalSessionAtom);
924:       const canWriteInput = () => readEnvironmentScope(environmentId, AuthTerminalOperateScope);
925:       const writeInputChunk = (data: string) =>
926:         retainedTerminalWrite.current({
927:           environmentId,
928:           input: { threadId, terminalId, data },
929:         });
930:       const sendTerminalInput = (data: string, fallbackError: string) => {
931:         // The server rejects input until the shell runs, and each rejection would print an error.
932:         // Input belongs to the shell and surface it was typed into; a restart drops what is left.
933:         const session = readTerminalSession();
934:         const generation = writableSessionGeneration(session, hasTerminalWriteAccess());
935:         const lifecycleVersion = session.lifecycleVersion;
936:         if (generation === null) return;
937:         const writeInput = terminalInputWriter(
938:           JSON.stringify([environmentId, threadId, terminalId]),
939:           () => appAtomRegistry.mount(terminalSessionAtom),
940:         );
941:         let reported = false;
942:         const report = (message: string) => {
943:           if (reported || terminalRef.current !== terminal) return;
944:           reported = true;
945:           writeSystemMessage(terminal, message);
946:         };
947:         return writeInput(
948:           data,
949:           async (chunk) => {
950:             const currentSession = readInputSession();
951:             if (
952:               terminalRef.current !== terminal ||
953:               currentSession.lifecycleVersion !== lifecycleVersion ||
954:               writableSessionGeneration(currentSession, canWriteInput()) !== generation
955:             ) {
956:               return "not-dispatched";
957:             }
958:             const result = await writeInputChunk(chunk);
959:             if (result._tag === "Success") return true;
960:             if (terminalRef.current === terminal && !isAtomCommandInterrupted(result)) {
961:               const error = squashAtomCommandFailure(result);
962:               report(error instanceof Error ? error.message : fallbackError);
963:             }
964:             return false;
965:           },
966:           async () => {
967:             const current = readInputSession();
968:             if (session.pty === null) return true;
969:             if (current.pty === null) return false;
970:             if (current.pty !== session.pty) return true;
971:             if (writableSessionGeneration(current, canWriteInput()) === null) return false;
972:             const result = await writeInputChunk("\x1b[201~");
973:             if (result._tag === "Success") return true;
974:             if (!isAtomCommandInterrupted(result)) {
975:               const error = squashAtomCommandFailure(result);
976:               report(error instanceof Error ? error.message : "Failed to close interrupted paste");
977:             }
978:             return 
… (549 more characters in traces.json.gz)
```

**grep** (completed)

```json
{
  "pattern": "export (const|function) (isAtomCommandInterrupted|createEnvironmentRpcCommand)",
  "path": "apps/web/src"
}
```

Output:

```
No matches found
```

## Turn 3

Thinking:

```
I'm weighing a second candidate: a definite non-delivery, where the server rejects the call with a typed error, perhaps because the terminal session isn't running. If the client still thinks the session is alive and the server rejects it, that points to some kind of error. I also need to figure out whether the client queues the request or fails right away when the socket is down, so I'm checking how the environment handles RPC-unavailable cases.


```

**grep** (completed)

```json
{
  "pattern": "EnvironmentRpcUnavailable",
  "limit": 20,
  "include": "*.ts"
}
```

Output:

```
Found 20 matches
/work/packages/client-runtime/src/rpc/client.ts:
  Line 24: export class EnvironmentRpcUnavailableError extends Schema.TaggedError<EnvironmentRpcUnavailableError>()(

  Line 25:   "EnvironmentRpcUnavailableError",

  Line 153:             new EnvironmentRpcUnavailableError({

  Line 239:   | EnvironmentRpcUnavailableError

  Line 544:         new EnvironmentRpcUnavailableError({


/work/packages/client-runtime/src/operations/commands.test.ts:
  Line 456:       expect((yield* Fiber.join(sendFiber))._tag).toBe("EnvironmentRpcUnavailableError");


/work/packages/client-runtime/src/operations/commands.ts:
  Line 43:   EnvironmentRpcUnavailableError,

  Line 316:           new EnvironmentRpcUnavailableError({


/work/packages/client-runtime/src/state/vcs.ts:
  Line 209:               Effect.catchTags({ EnvironmentRpcUnavailableError: () => Effect.never }),


/work/packages/client-runtime/src/state/usage.ts:
  Line 5: import { EnvironmentRpcUnavailableError } from "../rpc/client.ts";

  Line 10: const isEnvironmentRpcUnavailable = Schema.is(EnvironmentRpcUnavailableError);

  Line 84:           isEnvironmentRpcUnavailable(squashAtomCommandFailure(ratesResult));


/work/packages/client-runtime/src/state/threadFamilies.ts:
  Line 16: import { EnvironmentRpcUnavailableError, request } from "../rpc/client.ts";

  Line 101:         return yield* new EnvironmentRpcUnavailableError({


/work/packages/client-runtime/src/state/runtime.ts:
  Line 30:   EnvironmentRpcUnavailableError,

  Line 39: const isEnvironmentRpcUnavailable = Schema.is(EnvironmentRpcUnavailableError);

  Line 52:       Effect.catchIf(isEnvironmentRpcUnavailable, (error) =>

  Line 731:         | EnvironmentRpcUnavailableError

  Line 759:           | EnvironmentRpcUnavailableError,

  Line 804:                 new EnvironmentRpcUnavailableError({


(Results are truncated: showing first 20 results. Consider using a more specific path or pattern.)
```

## Turn 4

**read** (completed)

```json
{
  "path": "packages/client-runtime/src/rpc/client.ts",
  "offset": 130,
  "limit": 40
}
```

Output:

```
Read file packages/client-runtime/src/rpc/client.ts, lines 130-169
130: 
131: export type EnvironmentRpcFailure<TTag extends EnvironmentUnaryRpcTag> =
132:   RpcMethod<TTag> extends (input: any, options?: any) => Effect.Effect<any, infer E, any>
133:     ? E
134:     : never;
135: 
136: export type EnvironmentRpcStreamValue<TTag extends EnvironmentStreamRpcTag> =
137:   RpcMethod<TTag> extends (input: any, options?: any) => Stream.Stream<infer A, any, any>
138:     ? A
139:     : never;
140: 
141: export type EnvironmentRpcStreamFailure<TTag extends EnvironmentStreamRpcTag> =
142:   RpcMethod<TTag> extends (input: any, options?: any) => Stream.Stream<any, infer E, any>
143:     ? E
144:     : never;
145: 
146: export const currentSession = Effect.fn("EnvironmentRpc.currentSession")(function* () {
147:   const supervisor = yield* EnvironmentSupervisor.EnvironmentSupervisor;
148:   return yield* SubscriptionRef.get(supervisor.session).pipe(
149:     Effect.flatMap(
150:       Option.match({
151:         onNone: () =>
152:           Effect.fail(
153:             new EnvironmentRpcUnavailableError({
154:               environmentId: supervisor.target.environmentId,
155:               message: `${supervisor.target.label} is not connected.`,
156:             }),
157:           ),
158:         onSome: Effect.succeed,
159:       }),
160:     ),
161:   );
162: });
163: 
164: export const getInitialServerConfig = Effect.fn("EnvironmentRpc.getInitialServerConfig")(
165:   function* () {
166:     const session = yield* currentSession();
167:     return yield* session.initialConfig;
168:   },
169: );
[Output truncated. Continue reading with offset: 170]
```

**read** (completed)

```json
{
  "path": "packages/client-runtime/src/rpc/client.ts",
  "offset": 520,
  "limit": 40
}
```

Output:

```
Read file packages/client-runtime/src/rpc/client.ts, lines 520-559
520:           ),
521:           Effect.map((config) =>
522:             config.environment.capabilities.vcsBranchStatus === true
523:               ? stream
524:               : session.client[WS_METHODS.subscribeVcsStatus]({
525:                   ...input,
526:                   includeRemote: false,
527:                 }).pipe(
528:                   Stream.filter((event) => event._tag !== "remoteUpdated"),
529:                   Stream.map(({ local }) => ({ refName: local.refName, isRepo: local.isRepo })),
530:                 ),
531:           ),
532:         ),
533:       ),
534:   );
535: 
536: export const refreshVcsBranch = Effect.fn("EnvironmentRpc.refreshVcsBranch")(function* (
537:   input: EnvironmentRpcInput<typeof WS_METHODS.vcsRefreshBranch>,
538: ) {
539:   const supervisor = yield* EnvironmentSupervisor.EnvironmentSupervisor;
540:   const session = yield* currentSession();
541:   const config = yield* session.initialConfig.pipe(
542:     Effect.mapError(
543:       (error) =>
544:         new EnvironmentRpcUnavailableError({
545:           environmentId: supervisor.target.environmentId,
546:           message: error.message,
547:         }),
548:     ),
549:   );
550:   if (config.environment.capabilities.vcsBranchStatus === true) {
551:     return yield* requestInSession(session, WS_METHODS.vcsRefreshBranch, input);
552:   }
553:   // Older hosts retain their existing status stream without adding per-row wake scans.
554: });
555: 
556: export const request = <TTag extends Exclude<EnvironmentUnaryRpcTag, ClientGuardedRpcTag>>(
557:   tag: TTag,
558:   input: EnvironmentRpcInput<TTag>,
559: ) => requestGuarded(tag, input);
[Output truncated. Continue reading with offset: 560]
```

## Turn 5

Thinking:

```
I'm checking what happens when the connection is down: the call should fail right away with RpcUnavailable, so nothing gets delivered. I'm also wondering whether the terminal session atom still reports "running" while the socket is gone, since the attach stream would fail and restart but the status may not update. If that's true, the next input after reconnecting should reuse the same PTY, as long as the snapshot keeps the same pid.

I'm checking whether the first chunk gets dispatched at all when the socket is down but the session still says running. If it does, the RpcUnavailable failure means it was definitely not delivered, and the current design treats it the same as a lost acknowledgement. That could leave a stray bracketed-paste end marker reaching the program.

Bracketed-paste garbage like "201~" showing up in the shell is a real failure, not just a theoretical one. I'm now checking whether the session state actually flips to non-writable when the socket drops, since that decides whether the first chunk gets sent at all.


```

**grep** (completed)

```json
{
  "pattern": "function writableSessionGeneration",
  "path": "apps/web/src",
  "literal": true
}
```

Output:

```
Found 1 matches
/work/apps/web/src/components/ThreadTerminalDrawer.tsx:
  Line 437: function writableSessionGeneration(

```

## Turn 6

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

## Turn 7

Thinking:

```
I'm checking whether the reconnect snapshot changes the generation counter. Resetting output likely bumps it, but that only affects send, not recovery, which checks PTY identity and writability. So after reconnecting to the same pid, the paste-end sequence still goes out. I'm also wondering whether the attach atom drops to Failure or Initial during the disconnect, or keeps its previous value through getOrElse, and the session status probably stays "running" throughout.

I'm weighing whether a server-side rejection like a closed or unknown terminal could be the definite trigger, though a closed session would change the pty later anyway. Candidate 2 still looks like a real mechanism, since send returns false even for connection failures that never dispatched. Whether the session status stays "running" during a disconnect is the open question I still need to check.

I'm checking whether the AsyncResult falls back to its previous success value on Failure, since a Failure on the attach stream would set the status to "error" and make it unwritable, while a silent retry would leave it "running" and still writable. I can't tell which happens yet. I'm also weighing the final-chunk case, where a lost acknowledgement could mean an extra terminator, against the risk of leaving paste mode stuck.

I'm ruling out the final-chunk lost-acknowledgement case as deliberate: the closing marker can't be reliably delivered or withheld either way, and stuck paste mode is worse than an extra terminator. Now I'm looking at the performance candidates, where eight immediate writes outstanding sends the next single-character write into the pending queue.

I'm looking at the serialization of writes after the first eight are in flight: each new keystroke chains onto the pending promise and waits for the previous round trip. That means typing keeps the queue growing while every key waits its turn. The test explicitly expects this one-at-a-time dispatch, so it's intentional, but whether it becomes a hot-path latency problem is what I'm still checking.

I'm treating the serialized dispatch as deliberate, since the test asserts that each write after the window waits for the previous one. The throughput limit on a high-latency link is a real cost, but it's a known trade-off rather than an unintended defect, so I'm ruling this candidate out too.

I'm treating the keystrokes queued behind the paste as the same deliberate serialization: the test expects "b" and then "c" to dispatch one after another, so I'm ruling this out too, since a refill-the-window fix would only change a behavior the test already pins down.


```

I checked all five candidates against `apps/web/src/components/terminal/terminalInputWriter.ts` and the drawer's `send`/recovery callbacks in `ThreadTerminalDrawer.tsx`. One is plausible and four are refuted.

- **Candidate 2 (plausible):** When a write fails before it is dispatched, the writer can still send a stray `ESC[201~`.
  - The drawer's send callback returns `"not-dispatched"` only when its own local checks fail. Every RPC failure returns `false`.
  - That includes `EnvironmentRpcUnavailableError`, which `currentSession()` raises immediately when the socket is down.
  - The writer treats `false` as "the opening chunk may have arrived" and arms recovery.
  - On a reconnect with the same PID the session keeps its `pty` object, so recovery passes its checks and writes `\x1b[201~` to a program that never got `ESC[200~`.
  - What I couldn't settle from the code: whether the session still reads as writable while the socket is down. If the attach failure flips its status to `error`, the drawer's local checks skip the write and nothing stray is sent.
- **Candidates 0 and 1 (refuted, same defect):** If the last chunk's acknowledgement is lost, the writer can't know whether the paste was closed. Either choice has a failure mode. The PR deliberately treats "failed" as "maybe delivered" and closes the paste, and a test asserts that for the opening chunk. Not closing would leave the program stuck in paste mode, which is worse.
- **Candidates 3 and 4 (refuted):** Once eight small writes are outstanding, or a split paste is in flight, later input does go out one round trip at a time. Tests assert this exact behaviour, so it's deliberate. It's also a latency complaint, not a correctness defect.

```json
{"verdicts": [{"candidate": 0, "verdict": "refuted", "same_as": null, "reason": "After a lost final-chunk acknowledgement, whether the paste closed is genuinely unknown; the writer deliberately treats any false as possibly delivered and closes framing (test 'closes an opening chunk whose acknowledgement was lost without retrying payload'). Not closing would risk leaving the program stuck in paste mode; this is a deliberate trade-off, not a defect."}, {"candidate": 1, "verdict": "refuted", "same_as": 0, "reason": "Same lost-final-ack extra terminator as candidate 0; deliberate close-on-uncertainty design."}, {"candidate": 2, "verdict": "plausible", "file": "apps/web/src/components/terminal/terminalInputWriter.ts", "line": 42, "title": "A first chunk that was never dispatched still arms recovery and later sends a lone ESC[201~", "body": "The drawer's send callback returns \"not-dispatched\" only for its local checks; every RPC failure becomes `return false;`, including EnvironmentRpcUnavailableError, which `currentSession()` raises immediately when the socket is down, so nothing reached the PTY. The writer then runs `if (result !== \"not-dispatched\") opened = bracketed;` and the finally block sets `closeInterruptedPaste = recover`. On a reconnect with the same PID, `terminalBufferStateFromSnapshot` keeps `current.pty`, so recovery passes `if (current.pty !== session.pty) return true;` and writes `writeInputChunk(\"\\x1b[201~\")`. The program gets an end-of-paste marker with no matching ESC[200~, which shows up as garbage input in readline, zsh or raw-mode programs. To confirm: show that the terminal session still reads as running/writable while the environment is disconnected, or that terminal.write has a typed server rejection that is certain not to have written.", "reason": "Mechanism is real, but whether the session stays writable while the socket is down depends on runtime attach/reconnect behaviour."}, {"candidate": 3, "verdict": "refuted", "same_as": null, "reason": "Deliberate and test-asserted: 'bounds outstanding small writes and queues a later paste in dispatch order' expects `expect(sent).toHaveLength(index + 1)` for each write after the 8-write window. It is also a latency/performance concern, not a correctness defect."}, {"candidate": 4, "verdict": "refuted", "same_as": null, "reason": "Deliberate: the test 'sends one chunk per round trip and holds later input behind a split write' expects queued 'b' then 'c' to go out one at a time after the paste. This is a latency concern; ordering behind the paste is the intended behaviour."}]}
```
