# Session 10: merge

Model: anthropic/claude-opus-5-5 (high). Time: 0.7 min. Tokens: 8 input, 5857 cached, 4819 output.

## Prompt

````markdown
You prepare the final review of pull request #37103 in pingdotgg/t3code ("fix(web): large terminal pastes reach the program intact"). Several verifiers each checked a few candidates and confirmed the findings below. Because they worked separately, one defect can appear more than once, and one finding can describe more than one defect.

# Repository

The working directory is pingdotgg/t3code at commit 7afa72c76d698babab104798096a5c94aa7b2b2f, the head of this pull request. The branch `main` is at f2c944947ddf2b343395049aa4ffb9792b714a04. The changes under review are `git diff main...HEAD`, shown under "Diff" below. You can read any file and use `rg`. Do not edit files.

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

# Confirmed findings

[0] apps/web/src/components/terminal/terminalInputWriter.ts:42 A first chunk that was never dispatched still arms recovery and later sends a lone ESC[201~
The drawer's send callback returns "not-dispatched" only for its local checks; every RPC failure becomes `return false;`, including EnvironmentRpcUnavailableError, which `currentSession()` raises immediately when the socket is down, so nothing reached the PTY. The writer then runs `if (result !== "not-dispatched") opened = bracketed;` and the finally block sets `closeInterruptedPaste = recover`. On a reconnect with the same PID, `terminalBufferStateFromSnapshot` keeps `current.pty`, so recovery passes `if (current.pty !== session.pty) return true;` and writes `writeInputChunk("\x1b[201~")`. The program gets an end-of-paste marker with no matching ESC[200~, which shows up as garbage input in readline, zsh or raw-mode programs. To confirm: show that the terminal session still reads as running/writable while the environment is disconnected, or that terminal.write has a typed server rejection that is certain not to have written.

[1] apps/web/src/components/terminal/terminalInputWriter.ts:88 Saturating the 8-write window makes all later input serial until the backlog fully drains
Immediate dispatch requires `pending === null` (lines 68-73). When 8 single-chunk writes are outstanding, the ninth sets `pending = Promise.allSettled(immediate).then(run)` via `const previous = pending ?? (immediate.size > 0 ? Promise.allSettled(immediate) : null); const current = previous === null ? run() : previous.then(run, run); pending = current;`. Every later keystroke sees `pending !== null` and chains behind it, so writes go out one per round trip until the whole chain drains. Trigger: key repeat (about 30/s) or a short RPC stall on a 250 ms remote link saturates the window; sustained input then drains at about 4 writes/s and lag grows without bound. Before the PR every write was dispatched immediately.

[2] apps/web/src/components/terminal/terminalInputWriter.ts:89 A write that never settles blocks input to a replacement shell or remounted view
The writer is shared per [environmentId, threadId, terminalId], and later input chains with `previous.then(run, run)`. Lifecycle checks in `send` only run after the previous promise settles. If a split-paste chunk RPC never resolves, input for a restarted shell or remounted view waits behind it indefinitely. The server's write completes synchronously, so this needs a client RPC that stays pending, for example on a dropped socket. To confirm, check whether in-flight RPCs on a dead connection fail or stay pending.

[3] apps/web/src/components/terminal/terminalInputWriter.ts:104 Reused writer only retains the creating view's launch-keyed atom; a later view's recover can read an unmounted atom
`terminalInputWriter` returns an existing writer without calling `retain`. The writer key leaves out cwd, worktreePath and env, which the session atom family key includes. If a view with a different launch key reuses a busy writer, has its bracketed paste interrupted with failed recovery, and then unmounts, its `recover` calls `appAtomRegistry.get(terminalSessionAtom)` on an atom nothing keeps mounted. That get rebuilds the projection with `pty: null`, so `if (current.pty === null) return false;` and later input stays blocked. This needs a launch-key change while the writer is still busy plus a failed recovery, which I could not show is reachable in practice.

[4] apps/web/src/components/terminal/terminalInputWriter.ts:64 Blocked paste recovery keeps a closed viewport's attach (and its PTY viewer grid) alive
`terminalInputWriter` mounts the view's `terminalSessionAtom` (`() => appAtomRegistry.mount(terminalSessionAtom)`) and releases it only from `onIdle`, which requires `if (pending === null && immediate.size === 0 && closeInterruptedPaste === null) onIdle();`. The session atom depends on `terminalEnvironment.attach`, and on the server each attach is a viewer whose grid feeds `sharedViewerGrid` (the smallest grid across viewers). Trigger: a large bracketed paste where a later chunk fails and the closing `\x1b[201~` also fails (for example while offline), after which the user closes the terminal. The attach subscription stays alive until a later input recovers or the page reloads, and other devices stay limited to the closed viewport's size. Before the PR, unmount released the attach.

[5] apps/web/src/components/ThreadTerminalDrawer.tsx:953 Keystrokes queued behind a split paste are dropped silently after a reconnect snapshot
A later `snapshot` event bumps `lifecycleVersion` and `output.generation` (terminalSession.ts reattach branch). Keys typed while a split paste waits for acknowledgements are queued behind `pending` and run after the snapshot. The check `currentSession.lifecycleVersion !== lifecycleVersion || writableSessionGeneration(...) !== generation` returns "not-dispatched", and `if (chunks.length > 1) interrupted();` skips the notice for single-chunk writes, so the keys disappear with no message. It needs a socket reconnect during the paste's round trips; a timed reproduction (reconnect while a 70k paste is in flight, then type) would confirm the user-visible loss.

[6] apps/web/src/components/ThreadTerminalDrawer.tsx:969 Failed paste-close recovery outlives the exited shell and blocks all input to a reused terminal id
Trigger: a split bracketed paste is interrupted (for example the shell or program exits mid-paste, so the next chunk is "not-dispatched" after the first succeeded). The writer then sets `closeInterruptedPaste = recover`. Recovery reads the old session and returns false via `if (current.pty === null) return false;` or `if (writableSessionGeneration(current, canWriteInput()) === null) return false;` because the status is exited or closed. On exit the drawer closes the terminal (`onSessionExited={() => onCloseTerminal(...)}`), and `nextTerminalId` reuses `term-1`. The shared writer from `terminalInputWriter(JSON.stringify([environmentId, threadId, terminalId]), ...)` survives because it is never idle while `closeInterruptedPaste !== null`, and it keeps the old atom mounted. A new terminal with the same ID but a different launch key (cwd, worktree or env) gets a fresh atom, but each input first runs `if (closeInterruptedPaste !== null && !(await closePaste())) { interrupted(); return; }` against the old, exited session. Result: every keystroke is dropped with "Terminal paste interrupted". A new lifetime inherits the previous shell's recovery obligation.

[7] apps/web/src/state/terminalSessions.ts:187 Re-attach after a grant Failure/none gap or a registry entry switch replaces pty identity for the same process, so interrupted-paste close is skipped
Trigger 1: the session-state fetch fails during a reconnect. `sessionHasScope` returns false when `result._tag === "Failure"`, so neither attach nor observe is read, the attach atom (idleTtlMs: 0) is dropped, and `buffer.pty` is null, which keeps `canOperate: buffer.pty === null ? (previous?.canOperate ?? canOperate) : canOperate` at true. Trigger 2: `followStream` switchMaps to a new registry entry, which restarts `Stream.scan(nextTerminalAttachSeedState, ...)`. In both cases the re-attach snapshot for the same pid builds a fresh `{pid}` object (the seed has pty null), so `newProcess = previous?.canOperate === canOperate && previous?.source !== null && previous?.source !== buffer.pty` is true and the identity becomes `buffer.pty`. Recovery in ThreadTerminalDrawer then returns early at `if (current.pty !== session.pty) return true;`, never sends ESC[201~, and the still-running program stays in bracketed-paste mode, so the user's later typing is taken as paste content.

[8] scripts/scenarios/terminal-large-paste-reaches-program.e2e.ts:87 Scenario may paste before the browser terminal has applied bracketed-paste mode
The probe runs `process.stdout.write("\x1b[?2004h"); writeFileSync(new URL("ready", ...))`, and the scenario dispatches the paste as soon as `read("ready")` returns "ready". Nothing waits for the mode sequence to travel over the WebSocket and be processed by the Ghostty surface. A paste sent in that gap goes through without bracket markers: the probe never sees ESC[201~, and the exact-byte comparison fails.

# Task

Produce the review with exactly one finding per distinct defect. A defect is one root cause: one code change fixes it. The author reads every finding, so the same root cause must not appear twice.

- Findings with the same root cause become one finding, even when they describe different triggers, symptoms, files or lines. Read the code to decide: when one change fixes both, merge them. Keep the location where the fix belongs, and list each symptom and the other locations in the body.
- A finding that describes several defects with different fixes becomes one finding per defect.
- Keep every defect. Do not drop a finding because it looks minor or because you doubt it; the verifiers already decided that. Do not add defects that are not in the list.

# Rules

1. The evaluation is frozen at 2026-11-15T09:24:23+01:00. Do not read the review comments, discussion or later commits of pull request #37103. Do not use content created after 2026-11-15T09:24:23+01:00.
2. Your full trace is published.

# Output

End your answer with one JSON code block, and nothing after it. List in `sources` the indexes of the confirmed findings each one comes from; every index appears at least once:

```json
{"findings": [{"file": "path", "line": 123, "title": "one line", "body": "the trigger, the wrong result, and the quoted line", "sources": [0, 3]}]}
```

````

## Turn 1

Thinking:

```
I'm weighing whether the not-dispatched versus RPC-unavailable mix-up, the window saturation that serializes work, and the never-settling write that blocks the replacement shell are separate root causes or overlap. The first two look distinct, and I'm checking whether the third relates to the timeout or writer-key fix I'm considering.

I'm now checking whether the two writer-key problems share one root: the writer key leaves out launch identity while the recovery closure keeps the creating view's atom, so a single fix might cover both. The never-settling RPC blocking input stays a separate issue, since even with a corrected key a restarted shell would still hang and needs a timeout or an abandon-on-lifecycle-change fix instead. I'm also wondering whether the failed recovery that outlives an exited shell should simply drop its obligation when the session closes.

I'm checking whether the recovery-obligation problem for the exited shell and the one for the unmounted atom have a single fix, since a null pty returning false would explain both. Keying the writer by launch identity would cover both cases, while the offline-failure attach issue looks like its own thing.

I'm working out where the writer key fix should live, and I'm leaning toward keying the writer by session launch identity instead of only the atom. I'll check the line numbers in the diff to pin down the exact spot in ThreadTerminalDrawer.tsx where the key gets built.

I'm settling on the merge: the writer-key issues ([3] and [6]) look like one fix keyed on launch identity, while the never-settling RPC, the exited-shell obligation, the dropped keystrokes, and the missed-close case each need their own handling. I'll check the writer-key spot near line 938 in ThreadTerminalDrawer.tsx and then write up the eight findings.


```

I reviewed the 9 confirmed findings and ended up with 8 distinct defects. Findings [3] and [6] are the same problem, so I merged them. The other seven stay separate because each needs its own fix.

- **Merged: [3] and [6].** `terminalInputWriter` picks a writer by `[environmentId, threadId, terminalId]` only. That key leaves out the launch details (cwd, worktree, env) that the session atom key includes. So a writer and its stuck recovery step can outlive their session and block a different one. Adding the launch key to the writer key, or dropping the recovery step once its session no longer exists, fixes both.
- **Kept separate, even though they touch the same code:**
  - [2] is about an RPC that never settles. It also blocks input to a restarted shell that has the same key, so a different key wouldn't fix it.
  - [4] is about a session that is still running but where closing the bracket failed, for example while offline. The attach stays mounted after the view closes, which is a separate lifetime problem.
  - [0] sends a closing marker that shouldn't be sent. [7] skips a closing marker that is needed. Each needs its own fix.
  - [1], [5] and [8] each have their own cause.

```json
{"findings": [
{"file": "apps/web/src/components/terminal/terminalInputWriter.ts", "line": 42, "title": "A first chunk that never reached the PTY still arms paste recovery, which later sends a lone ESC[201~", "body": "The drawer's send callback returns \"not-dispatched\" only for its own local checks. Every RPC failure becomes `return false;`, including EnvironmentRpcUnavailableError, which `currentSession()` raises immediately while the socket is down. In that case nothing reached the PTY. The writer still runs `if (result !== \"not-dispatched\") opened = bracketed;`, and the finally block sets `closeInterruptedPaste = recover`. After a reconnect with the same PID, `terminalBufferStateFromSnapshot` keeps `current.pty`, so recovery gets past `if (current.pty !== session.pty) return true;` and sends `writeInputChunk(\"\\x1b[201~\")`. The program receives an end-of-paste marker without a matching ESC[200~, which shows up as garbage input in readline, zsh or raw-mode programs. Failures that are known to be undelivered (the RPC was never available) should be treated as \"not-dispatched\".", "sources": [0]},
{"file": "apps/web/src/components/terminal/terminalInputWriter.ts", "line": 88, "title": "Filling the 8-write window makes all later input go one write per round trip until the backlog drains", "body": "Immediate dispatch requires `pending === null`. With 8 single-chunk writes outstanding, the ninth runs `const previous = pending ?? (immediate.size > 0 ? Promise.allSettled(immediate) : null); const current = previous === null ? run() : previous.then(run, run); pending = current;`. Every later keystroke then sees `pending !== null` and chains behind it, so input goes out one write per round trip until the whole chain is drained. Key repeat (about 30/s) or a short RPC stall on a 250 ms remote link fills the window. Sustained input then drains at about 4 writes/s, and the lag grows without bound. Before this PR, every write was dispatched immediately.", "sources": [1]},
{"file": "apps/web/src/components/terminal/terminalInputWriter.ts", "line": 89, "title": "A write that never settles blocks input to a replacement shell or a remounted view", "body": "There is one writer per [environmentId, threadId, terminalId], and later input chains with `previous.then(run, run)`. The lifecycle checks in `send` run only after the previous promise settles. If a split-paste chunk RPC never resolves (for example, the client RPC stays pending on a dropped socket), input for a restarted shell or a remounted view waits behind it forever. Nothing bounds the wait, and a lifecycle change does not abandon the queue.", "sources": [2]},
{"file": "apps/web/src/components/ThreadTerminalDrawer.tsx", "line": 938, "title": "The writer key leaves out launch identity, so a failed recovery from one session blocks input to another", "body": "`terminalInputWriter(JSON.stringify([environmentId, threadId, terminalId]), () => appAtomRegistry.mount(terminalSessionAtom))` leaves out cwd, worktreePath and env, which the session atom family key includes. It returns an existing writer without calling `retain`, so the writer keeps only the first view's atom mounted, and its `recover` closure reads that view's session.\n\nSymptom 1: a split bracketed paste is interrupted, for example because the program exits mid-paste. Recovery then returns false through `if (current.pty === null) return false;` or `writableSessionGeneration(...) === null` against the exited session. The drawer closes the terminal, and `nextTerminalId` reuses `term-1`. The writer is never idle while `closeInterruptedPaste !== null`, so it survives. The new terminal, with the same id but a different launch key, gets a fresh atom, yet every input first runs `if (closeInterruptedPaste !== null && !(await closePaste())) { interrupted(); return; }` against the old session. Every keystroke is dropped with \"Terminal paste interrupted\".\n\nSymptom 2 (terminalInputWriter.ts:104): a view with a different launch key reuses a busy writer, its bracketed paste is interrupted, recovery fails, and the view unmounts. Its `recover` then calls `appAtomRegistry.get(terminalSessionAtom)` on an atom nothing keeps mounted. That rebuilds the projection with `pty: null`, recovery returns false, and later input stays blocked.\n\nOne fix covers both: key the writer by the full session identity, or drop the recovery obligation once its session no longer exists.", "sources": [3, 6]},
{"file": "apps/web/src/components/terminal/terminalInputWriter.ts", "line": 64, "title": "A blocked paste recovery keeps a closed viewport's attach, and its PTY viewer grid, alive", "body": "`terminalInputWriter` mounts the view's `terminalSessionAtom` and releases it only from `onIdle`. That needs `if (pending === null && immediate.size === 0 && closeInterruptedPaste === null) onIdle();`. The session atom depends on `terminalEnvironment.attach`, and on the server each attach is a viewer whose grid feeds `sharedViewerGrid`, the smallest grid across all viewers. Trigger: in a large bracketed paste, a later chunk fails and the closing `\\x1b[201~` also fails (for example while offline), then the user closes the terminal. The attach subscription stays alive until a later input recovers or the page reloads, and other devices stay limited to the closed viewport's size. Before this PR, unmounting released the attach.", "sources": [4]},
{"file": "apps/web/src/components/ThreadTerminalDrawer.tsx", "line": 953, "title": "Keystrokes queued behind a split paste are dropped without notice after a reconnect snapshot", "body": "A `snapshot` event after a reconnect bumps `lifecycleVersion` and `output.generation` (the reattach branch in terminalSession.ts). Keys typed while a split paste waits for acknowledgements are queued behind `pending` and run after the snapshot. The check `currentSession.lifecycleVersion !== lifecycleVersion || writableSessionGeneration(...) !== generation` returns \"not-dispatched\". In the writer, `if (chunks.length > 1) interrupted();` skips the notice for single-chunk writes, so the keys disappear with no message.", "sources": [5]},
{"file": "apps/web/src/state/terminalSessions.ts", "line": 187, "title": "Re-attaching to the same process can replace the pty identity, so the interrupted-paste close is skipped", "body": "Trigger 1: the session-state fetch fails during a reconnect. `sessionHasScope` returns false for a Failure, so neither attach nor observe is read, the attach atom (idleTtlMs: 0) is dropped, and `buffer.pty` is null. That leaves `canOperate: buffer.pty === null ? (previous?.canOperate ?? canOperate) : canOperate` at true. Trigger 2: `followStream` switches to a new registry entry, which restarts `Stream.scan(nextTerminalAttachSeedState, ...)`. In both cases the re-attach snapshot for the same pid builds a new `{pid}` object, because the seed has pty null. So `newProcess = previous?.canOperate === canOperate && previous?.source !== null && previous?.source !== buffer.pty` is true, and the identity becomes `buffer.pty`. Recovery in ThreadTerminalDrawer then returns early at `if (current.pty !== session.pty) return true;` and never sends ESC[201~. The program, still running, stays in bracketed-paste mode and treats the user's later typing as paste content.", "sources": [7]},
{"file": "scripts/scenarios/terminal-large-paste-reaches-program.e2e.ts", "line": 87, "title": "The scenario may paste before the browser terminal has turned on bracketed-paste mode", "body": "The probe runs `process.stdout.write(\"\\x1b[?2004h\"); writeFileSync(new URL(\"ready\", ...))`, and the scenario dispatches the paste as soon as `read(\"ready\")` returns \"ready\". Nothing waits for the mode sequence to travel over the WebSocket and be processed by the Ghostty surface. A paste sent in that gap goes through without bracket markers, the probe never sees ESC[201~, and the exact-byte comparison fails intermittently.", "sources": [8]}
]}
```
