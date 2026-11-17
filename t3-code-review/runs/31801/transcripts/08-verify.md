# Session 8: verify

Model: anthropic/claude-opus-5-5 (high). Time: 1.2 min. Tokens: 24 input, 336881 cached, 6313 output.

## Prompt

````markdown
You verify candidate bugs that other reviewers found in pull request #31801 in pingdotgg/t3code ("fix(mobile): keep the opening words of local iPhone dictation"). You get a few candidates, so check each one properly in the code before you decide.

# Repository

The working directory is pingdotgg/t3code at commit 1ea9d0312e61518ec9ba36ecc740d6f330c3166c, the head of this pull request. The branch `main` is at 3d78e915e3998eed664469486527b596af8f2f3e. The changes under review are `git diff main...HEAD`, shown under "Diff" below. You can read any file and run read-only commands such as `rg`, `git` and `sed`. Do not write files and do not run tests: decide each candidate from the code. Other verifiers work in the same checkout at the same time.

# Diff

```diff
diff --git a/apps/mobile/src/native/voiceTranscription.android.test.ts b/apps/mobile/src/native/voiceTranscription.android.test.ts
index e171cf9cb..e69998f8b 100644
--- a/apps/mobile/src/native/voiceTranscription.android.test.ts
+++ b/apps/mobile/src/native/voiceTranscription.android.test.ts
@@ -78,10 +78,11 @@ it.each([
     selection: { start: 16, end: 16 },
     revision: 1,
   };
+  const prepareToRecordAsync = vi.fn(async () => {});
   const controller = new VoiceInputController({
     recorder: {
       uri: "file:///acceptance.m4a",
-      prepareToRecordAsync: async () => {},
+      prepareToRecordAsync,
       record: () => {},
       stop: async () => {},
     },
@@ -101,4 +102,5 @@ it.each([
   expect(commit).not.toHaveBeenCalled();
   expect(draft.text).toBe("Preserved draft.");
   expect(controller.currentState.error).toMatch(expected);
+  expect(prepareToRecordAsync).toHaveBeenCalledTimes(phase === "preparation" ? 0 : 1);
 });
diff --git a/apps/mobile/src/native/voiceTranscription.ios.test.ts b/apps/mobile/src/native/voiceTranscription.ios.test.ts
index d83c371bc..e23711626 100644
--- a/apps/mobile/src/native/voiceTranscription.ios.test.ts
+++ b/apps/mobile/src/native/voiceTranscription.ios.test.ts
@@ -1,13 +1,20 @@
 import type { TranscriptionResult } from "@react-native-ai/apple/src/NativeAppleTranscription";
 import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
 
-import { VoiceTranscriptionError } from "@t3tools/client-runtime/voice-input";
+import { VoiceInputController, VoiceTranscriptionError } from "@t3tools/client-runtime/voice-input";
+import { resetVoiceInputGlobalsForTests } from "../../../../packages/client-runtime/src/voice-input/controller";
 
 const mocks = vi.hoisted(() => ({
   isAvailable: vi.fn<(locale: string) => boolean>(),
   prepare: vi.fn<(locale: string) => Promise<string>>(),
   transcribe: vi.fn<(audio: ArrayBufferLike, locale: string) => Promise<TranscriptionResult>>(),
   readAudio: vi.fn<() => Promise<ArrayBuffer>>(),
+  preferredLanguages: [] as unknown,
+}));
+
+// iOS exposes the user's ordered Language & Region list through NSUserDefaults.
+vi.mock("react-native", () => ({
+  Settings: { get: (key: string) => (key === "AppleLanguages" ? mocks.preferredLanguages : null) },
 }));
 
 vi.mock("@react-native-ai/apple/src/NativeAppleTranscription", () => ({
@@ -35,16 +42,68 @@ const nativeTranscript: TranscriptionResult = {
   ],
 };
 
-function deferred<T>() {
-  let resolve!: (value: T) => void;
-  const promise = new Promise<T>((next) => {
-    resolve = next;
+const unsupportedLocale = () =>
+  Object.assign(new Error("unsupported"), { code: "AppleTranscriptionUnsupportedLocale" });
+
+function useLanguages(preferred: ReadonlyArray<string>, appLocale: string) {
+  mocks.preferredLanguages = preferred;
+  const resolvedOptions = Intl.DateTimeFormat().resolvedOptions();
+  vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions").mockReturnValue({
+    ...resolvedOptions,
+    locale: appLocale,
+  });
+}
+
+/** Prepares and transcribes one recording, resolving with the error when either step fails. */
+async function transcribeOnce(signal = new AbortController().signal) {
+  const transcriber = (await getLocalVoiceTranscriber())!;
+  return transcriber
+    .prepare({ signal })
+    .then(async (prepared) => {
+      const text = await prepared.transcribe("file:///voice.m4a", { signal });
+      return { text, locale: prepared.locale };
+    })
+    .catch((error: unknown) => error);
+}
+
+/** Drives one on-device dictation through the controller the composer uses. */
+function createDictation() {
+  const recorder = {
+    uri: "file:///voice.m4a",
+    prepareToRecordAsync: async () => {},
+    record: vi.fn(),
+    stop: vi.fn(async () => {}),
+  };
+  const commits: string[] = [];
+  const deleted: string[] = [];
+  const ended = Promise.withResolvers<void>();
+  const controller = new VoiceInputController({
+    recorder,
+    getTranscriber: () => ({
+      prepare: async (options) => (await getLocalVoiceTranscriber())!.prepare(options),
+    }),
+    requestPermission: async () => ({ granted: true, canAskAgain: true }),
+    configureRecording: async () => {},
+    releaseRecording: async () => {},
+    deleteRecording: (uri) => deleted.push(uri),
+    readDraft: () => ({
+      ownerKey: "environment:thread",
+      text: "",
+      selection: { start: 0, end: 0 },
+      revision: 1,
+    }),
+    commitDraft: (text) => commits.push(text),
+    onStateChange: (state) => {
+      if (state.phase === "idle" || state.phase === "error") ended.resolve();
+    },
   });
-  return { promise, resolve };
+  return { controller, recorder, commits, deleted, ended: ended.promise };
 }
 
 beforeEach(() => {
   vi.resetAllMocks();
+  resetVoiceInputGlobalsForTests();
+  useLanguages([], "sv-SE");
   mocks.isAvailable.mockReturnValue(true);
   mocks.prepare.mockResolvedValue("sv-SE");
   mocks.readAudio.mockResolvedValue(audio);
@@ -56,9 +115,134 @@ afterEach(() => {
 });
 
 describe("getLocalVoiceTranscriber", () => {
+  it.each([
+    {
+      case: "a spoken language ahead of the English app locale",
+      preferred: ["ko-KR", "en-US"],
+      supported: ["ko-KR", "en-US"],
+      tried: ["ko-KR"],
+    },
+    {
+      case: "the next preferred language after an unsupported one",
+      preferred: ["gsw-CH", "de-CH", "en-US"],
+      supported: ["de-CH", "en-US"],
+      tried: ["gsw-CH", "de-CH"],
+    },
+    {
+      case: "the app locale when no preferred language is supported",
+      preferred: ["gsw-CH", "yi"],
+      supported: ["en-US"],
+      tried: ["gsw-CH", "yi", "en-US"],
+    },
+  ])("prepares $case", async ({ preferred, supported, tried }) => {
+    useLanguages(preferred, "en-US");
+    mocks.prepare.mockImplementation(async (candidate) => {
+      if (!supported.includes(candidate)) throw unsupportedLocale();
+      return candidate;
+    });
+
+    const locale = tried.at(-1)!;
+    expect(await transcribeOnce()).toEqual({ text: "Hej världen.", locale });
+    expect(mocks.prepare.mock.calls.map(([candidate]) => candidate)).toEqual(tried);
+    expect(mocks.transcribe).toHaveBeenCalledWith(audio, locale);
+  });
+
+  it("reports an unsupported language when neither preferred nor app locales are supported", async () => {
+    useLanguages(["gsw-CH"], "yi");
+    mocks.prepare.mockRejectedValue(unsupportedLocale());
+
+    expect(await transcribeOnce()).toMatchObject({ code: "unsupported-locale" });
+    expect(mocks.prepare.mock.calls.map(([candidate]) => candidate)).toEqual(["gsw-CH", "yi"]);
+  });
+
+  it.each(["cancellation", "a model failure"] as const)(
+    "does not fall back to another language after %s",
+    async (failure) => {
+      useLanguages(["ko-KR", "ja-JP"], "en-US");
+      const entered = Promise.withResolvers<void>();
+      const nativePrepare = Promise.withResolvers<string>();
+      mocks.prepare.mockImplementation(() => {
+        entered.resolve();
+        return nativePrepare.promise;
+      });
+      const controller = new AbortController();
+      const result = transcribeOnce(controller.signal);
+
+      await entered.promise;
+      if (failure === "cancellation") {
+        controller.abort();
+        nativePrepare.reject(unsupportedLocale());
+      } else {
+        nativePrepare.reject(Object.assign(new Error("download failed"), { code: "Network" }));
+      }
+
+      expect(await result).toMatchObject({
+        code: failure === "cancellation" ? "cancelled" : "preparation-failed",
+      });
+      expect(mocks.prepare.mock.calls.map(([candidate]) => candidate)).toEqual(["ko-KR"]);
+    },
+  );
+
+  it("records while Apple prepares its speech model and transcribes once it is ready", async () => {
+    const nativePrepare = Promise.withResolvers<string>();
+    mocks.prepare.mockReturnValue(nativePrepare.promise);
+    const dictation = createDictation();
+
+    await dictation.controller.start();
+    expect(dictation.recorder.record).toHaveBeenCalledOnce();
+    expect(dictation.controller.currentState.phase).toBe("recording");
+
+    const stopping = dictation.controller.stop();
+    nativePrepare.resolve("sv-SE");
+    await stopping;
+
+    expect(mocks.transcribe).toHaveBeenCalledOnce();
+    expect(dictation.commits).toEqual(["Hej världen."]);
+    expect(dictation.deleted).toEqual(["file:///voice.m4a"]);
+  });
+
+  it.each(["cancel", "cancel after stop", "model failure", "model failure after stop"] as const)(
+    "discards early audio without a late commit after %s",
+    async (ending) => {
+      const nativePrepare = Promise.withResolvers<string>();
+      mocks.prepare.mockReturnValue(nativePrepare.promise);
+      const dictation = createDictation();
+      await dictation.controller.start();
+
+      let finishing: Promise<void> | undefined;
+      const cancelled = ending === "cancel" || ending === "cancel after stop";
+      if (ending.endsWith("after stop")) finishing = dictation.controller.stop();
+      if (cancelled) {
+        dictation.controller.cancel();
+      } else {
+        nativePrepare.reject(Object.assign(new Error("download failed"), { code: "Network" }));
+      }
+      await finishing;
+      await dictation.ended;
+
+      const next = createDictation();
+      mocks.prepare.mockResolvedValue("sv-SE");
+      await next.controller.start();
+      expect(next.controller.currentState.phase).toBe("recording");
+      expect(dictation.deleted).toEqual(["file:///voice.m4a"]);
+      expect(mocks.transcribe).not.toHaveBeenCalled();
+      await next.controller.stop();
+      expect(next.commits).toEqual(["Hej världen."]);
+      nativePrepare.resolve("sv-SE");
+
+      expect(dictation.commits).toEqual([]);
+      expect(dictation.recorder.stop).toHaveBeenCalled();
+      expect(dictation.controller.currentState).toMatchObject(
+        cancelled
+          ? { phase: "idle" }
+          : { phase: "error", error: "Voice transcription could not prepare this language." },
+      );
+    },
+  );
+
   it("does not start native transcription after cancellation during a file read", async () => {
-    const enteredRead = deferred<void>();
-    const readResult = deferred<ArrayBuffer>();
+    const enteredRead = Promise.withResolvers<void>();
+    const readResult = Promise.withResolvers<ArrayBuffer>();
     mocks.readAudio.mockImplementation(() => {
       enteredRead.resolve();
       return readResult.promise;
diff --git a/apps/mobile/src/native/voiceTranscription.ios.ts b/apps/mobile/src/native/voiceTranscription.ios.ts
index 5fc6c9a0b..8f5822afb 100644
--- a/apps/mobile/src/native/voiceTranscription.ios.ts
+++ b/apps/mobile/src/native/voiceTranscription.ios.ts
@@ -1,6 +1,7 @@
 import * as Schema from "effect/Schema";
 import AppleTranscription from "@react-native-ai/apple/src/NativeAppleTranscription";
 import { File } from "expo-file-system";
+import { Settings } from "react-native";
 
 import {
   VoiceTranscriptionError,
@@ -12,8 +13,15 @@ import {
 
 const isVoiceTranscriptionError = Schema.is(VoiceTranscriptionError);
 
-function getDeviceLocale(): string {
-  return Intl.DateTimeFormat().resolvedOptions().locale;
+/** The user's ordered Language & Region list, then the app locale; the app ships in English only. */
+function getPreferredLocales(): string[] {
+  const languages: unknown = Settings.get("AppleLanguages");
+  const preferred = Array.isArray(languages)
+    ? languages.filter(
+        (language): language is string => typeof language === "string" && language.length > 0,
+      )
+    : [];
+  return [...new Set([...preferred, Intl.DateTimeFormat().resolvedOptions().locale])];
 }
 
 function wrapError(
@@ -37,36 +45,82 @@ function getNativeErrorCode(error: unknown): string | undefined {
 }
 
 export async function getLocalVoiceTranscriber(): Promise<VoiceTranscriber | null> {
-  const locale = getDeviceLocale();
-  if (!AppleTranscription.isAvailable(locale)) return null;
-  return { prepare: (options) => prepareVoiceTranscription(locale, options) };
+  const locales = getPreferredLocales();
+  // Availability is a device and OS check; which languages have a model only `prepare` knows.
+  if (!AppleTranscription.isAvailable(locales[0]!)) return null;
+  return { prepare: (options) => prepareVoiceTranscription(locales, options) };
 }
 
 async function prepareVoiceTranscription(
-  locale: string,
+  locales: readonly string[],
   { signal }: VoiceTranscriptionOptions,
 ): Promise<PreparedVoiceTranscription> {
   throwIfVoiceTranscriptionAborted(signal);
-  if (!AppleTranscription.isAvailable(locale)) {
+  if (!AppleTranscription.isAvailable(locales[0]!)) {
     throw new VoiceTranscriptionError({
       code: "unavailable",
       message: "Voice transcription requires a supported device with iOS 26 or later.",
     });
   }
 
+  let locale = locales[0]!;
+  const model = prepareLocales(locales, signal).then((supported) => {
+    locale = supported;
+  });
+  // Recorder setup can fail before either consumer observes the model.
+  void model.catch(() => {});
+
+  async function ready(signal: AbortSignal) {
+    throwIfVoiceTranscriptionAborted(signal);
+    const cancelled = Promise.withResolvers<void>();
+    const cancel = () => cancelled.resolve();
+    signal.addEventListener("abort", cancel, { once: true });
+    try {
+      await Promise.race([model, cancelled.promise]);
+      throwIfVoiceTranscriptionAborted(signal);
+      return locale;
+    } finally {
+      signal.removeEventListener("abort", cancel);
+    }
+  }
+  return {
+    get locale() {
+      return locale;
+    },
+    start: async (_uri, { signal }) => {
+      await ready(signal);
+      return null;
+    },
+    transcribe: async (uri, options) =>
+      transcribeVoiceRecording(uri, await ready(options.signal), options),
+  };
+}
+
+async function prepareLocales(locales: readonly string[], signal: AbortSignal): Promise<string> {
+  throwIfVoiceTranscriptionAborted(signal);
+  let unsupported: VoiceTranscriptionError | undefined;
+  for (const locale of locales) {
+    try {
+      return await prepareLocale(locale, signal);
+    } catch (error) {
+      if (!isVoiceTranscriptionError(error) || error.code !== "unsupported-locale") throw error;
+      unsupported = error;
+    }
+  }
+  throw unsupported!;
+}
+
+async function prepareLocale(locale: string, signal: AbortSignal): Promise<string> {
   try {
     const supportedLocale = await AppleTranscription.prepare(locale);
     throwIfVoiceTranscriptionAborted(signal);
-    return {
-      locale: supportedLocale,
-      transcribe: (uri, options) => transcribeVoiceRecording(uri, supportedLocale, options),
-    };
+    return supportedLocale;
   } catch (error) {
     throwIfVoiceTranscriptionAborted(signal);
     if (getNativeErrorCode(error) === "AppleTranscriptionUnsupportedLocale") {
       throw new VoiceTranscriptionError({
         code: "unsupported-locale",
-        message: "Voice transcription does not support this device language.",
+        message: "Voice transcription does not support any of your languages.",
         cause: error,
       });
     }
diff --git a/docs/user/composer.md b/docs/user/composer.md
index 84929ef86..13f451e2c 100644
--- a/docs/user/composer.md
+++ b/docs/user/composer.md
@@ -206,8 +206,11 @@ switches hosts. Choose **This device** to revoke access and discard pending audi
 On Android, keep T3 Code open while recording and transcribing.
 
 On-device dictation may need a network connection to download a speech model the
-first time. After that it works offline for that language. Android transcribes on
-the device while you record and finishes after you stop. Recordings can be up to five
+first time. After that it works offline for that language. iPhone dictates in the
+first of your preferred languages (**Settings → General → Language & Region**)
+that Apple’s speech model supports. If none is supported, it tries the app’s
+language. Android transcribes on the device while you
+record and finishes after you stop. Recordings can be up to five
 minutes long. Canceling or an audio interruption discards the recording and
 preserves your existing draft. Navigating to another screen keeps dictation active;
 use the floating controls to finish or cancel. While recording, the screen stays
diff --git a/packages/client-runtime/src/voice-input/controller.test.ts b/packages/client-runtime/src/voice-input/controller.test.ts
index b28c885ce..41e56933c 100644
--- a/packages/client-runtime/src/voice-input/controller.test.ts
+++ b/packages/client-runtime/src/voice-input/controller.test.ts
@@ -234,6 +234,7 @@ describe("resolveTranscriptCommit", () => {
   it.each([
     ["Hello", "world", "Hello world"],
     ["Hello", "世界", "Hello世界"],
+    ["Hello", "𝟚", "Hello 𝟚"],
     ["你好", "世界", "你好世界"],
   ])(
     "preserves script boundaries with an autodetected language: %s + %s",
@@ -246,6 +247,24 @@ describe("resolveTranscriptCommit", () => {
     },
   );
 
+  it.each([
+    ["Korean", "코드를", 3, "검토해 주세요", "ko_KR", "코드를 검토해 주세요"],
+    ["a supplementary letter", "𞤀", 2, "𞤦", "ff-Adlm", "𞤀 𞤦"],
+    ["a trailing combining mark", "नमस्ते", 6, "दुनिया", "hi-IN", "नमस्ते दुनिया"],
+    ["a non-ASCII word after the caret", "Änderungen", 0, "Weitere", "de_DE", "Weitere Änderungen"],
+    ["spaceless Japanese", "修正キャッシュ", 7, "テストも", "ja-JP", "修正キャッシュテストも"],
+    ["spaceless Thai", "โลก", 0, "สวัสดี", "th-TH", "สวัสดีโลก"],
+  ])(
+    "inserts at a caret with the recorded language's word spacing: %s",
+    (_case, text, caret, spoken, locale, expected) => {
+      const captured = draft({ text, selection: { start: caret, end: caret } });
+      expect(resolveTranscriptCommit(captured, captured, spoken, locale)).toMatchObject({
+        kind: "commit",
+        text: expected,
+      });
+    },
+  );
+
   it("replaces the recorded UTF-16 selection around emoji and composer tokens", () => {
     const text = "Fix 🧪 then $review please";
     const tokenStart = text.indexOf("$review");
@@ -290,7 +309,9 @@ describe("VoiceInputController", () => {
       code: "unavailable",
       message: "This device requires iOS 26 or later.",
     });
+    const configureRecording = vi.fn(async () => undefined);
     const unavailable = createHarness({
+      configureRecording,
       getTranscriber: () => ({
         prepare: async () => {
           throw reason;
@@ -299,6 +320,8 @@ describe("VoiceInputController", () => {
     });
     await unavailable.controller.start();
     expect(unavailable.controller.currentState.error).toBe(reason.message);
+    // Environment and web transcribers gate capture on consent checked during preparation.
+    expect(configureRecording).not.toHaveBeenCalled();
     expect(unavailable.recorder.record).not.toHaveBeenCalled();
 
     const denied = createHarness({
diff --git a/packages/client-runtime/src/voice-input/controller.ts b/packages/client-runtime/src/voice-input/controller.ts
index 92d743b5e..668705546 100644
--- a/packages/client-runtime/src/voice-input/controller.ts
+++ b/packages/client-runtime/src/voice-input/controller.ts
@@ -107,6 +107,8 @@ type TranscriptCommitResult =
   | { readonly kind: "stale" }
   | { readonly kind: "empty" };
 
+const WORD_SPACELESS_LANGUAGES = new Set(["ja", "zh", "yue", "th", "lo", "km", "my"]);
+
 export function resolveTranscriptCommit(
   captured: VoiceDraftSnapshot,
   current: VoiceDraftSnapshot | null,
@@ -128,23 +130,23 @@ export function resolveTranscriptCommit(
   }
 
   const isEmptySelection = captured.selection.start === captured.selection.end;
-  const normalizedLocale = locale.replaceAll("_", "-").toLowerCase();
-  const usesEnglishSpacing = normalizedLocale === "en" || normalizedLocale.startsWith("en-");
+  const language = locale.split(/[-_]/)[0]!.toLowerCase();
   let insertion = replacement;
-  const autoSpacing = normalizedLocale === "auto";
-  if (isEmptySelection && (usesEnglishSpacing || autoSpacing)) {
-    const left = captured.text[captured.selection.start - 1];
-    const right = captured.text[captured.selection.start];
+  if (isEmptySelection && !WORD_SPACELESS_LANGUAGES.has(language)) {
+    const auto = language === "auto";
+    const caret = captured.selection.start;
+    const left = captured.text.slice(Math.max(0, caret - 2), caret);
+    const right = captured.text.slice(caret, caret + 2);
+    const leftEdge = auto ? /[A-Za-z0-9.!?,:;)\]}'"]$/ : /(?:\p{L}|\p{M}|\p{N}|[.!?,:;)\]}'"])$/u;
+    const rightEdge = auto ? /^[A-Za-z0-9([{'"]/ : /^[\p{L}\p{M}\p{N}([{'"]/u;
     const leftNeedsBoundary =
-      (!autoSpacing || /^[\p{Script=Latin}\p{N}]/u.test(replacement)) &&
-      left !== undefined &&
-      /[A-Za-z0-9.!?,:;)\]}'"]/.test(left) &&
-      (right === undefined || /\s/.test(right));
+      (!auto || /^[\p{Script=Latin}\p{N}]/u.test(replacement)) &&
+      leftEdge.test(left) &&
+      (!right || /^\s/.test(right));
     const rightNeedsBoundary =
-      (!autoSpacing || /[\p{Script=Latin}\p{N}]$/u.test(replacement)) &&
-      right !== undefined &&
-      /[A-Za-z0-9([{'"]/.test(right) &&
-      (left === undefined || /\s/.test(left));
+      (!auto || /(?:\p{Script=Latin}|\p{N})$/u.test(replacement)) &&
+      rightEdge.test(right) &&
+      (!left || /\s$/.test(left));
     insertion = `${leftNeedsBoundary ? " " : ""}${replacement}${rightNeedsBoundary ? " " : ""}`;
   }
 
@@ -234,7 +236,7 @@ export class VoiceInputController {
   private operationToken = 0;
   private sessionToken: VoiceInputSession | null = null;
   private transcription: PreparedVoiceTranscription | null = null;
-  private liveTranscription: Promise<{ text: string } | { error: unknown }> | null = null;
+  private liveTranscription: Promise<{ text: string | null } | { error: unknown }> | null = null;
   private transcriptionAbortController: AbortController | null = null;
   private postProcessingAbortController: AbortController | null = null;
   private skipPostProcessingRequested = false;
@@ -502,17 +504,15 @@ export class VoiceInputController {
       const capturedDraft = this.capturedDraft;
       let transcript: string;
       try {
-        if (this.liveTranscription) {
-          const result = await this.liveTranscription;
-          if ("error" in result) throw result.error;
-          transcript = result.text;
-        } else {
-          transcript = await runTranscriptionOperation(() =>
+        const live = this.liveTranscription ? await this.liveTranscription : null;
+        if (live && "error" in live) throw live.error;
+        transcript =
+          live?.text ??
+          (await runTranscriptionOperation(() =>
             transcription.streaming
               ? transcription.streaming.finish({ signal })
               : transcription.transcribe(recordingUri!, { signal }),
-          );
-        }
+          ));
       } catch (error) {
         if (this.isCurrent(operationToken)) {
           if (
diff --git a/packages/client-runtime/src/voice-input/transcription.ts b/packages/client-runtime/src/voice-input/transcription.ts
index 7af1196c8..4c674ee9c 100644
--- a/packages/client-runtime/src/voice-input/transcription.ts
+++ b/packages/client-runtime/src/voice-input/transcription.ts
@@ -11,7 +11,12 @@ export type VoiceStreamingSession = {
 
 export type PreparedVoiceTranscription = {
   readonly locale: string;
-  readonly start?: (uri: string, options: VoiceTranscriptionOptions) => Promise<string>;
+  /**
+   * Runs alongside capture once recording starts. Resolves with the transcript when it
+   * transcribed live, or null when `transcribe` still runs after the recording stops.
+   * A rejection stops the recording.
+   */
+  readonly start?: (uri: string, options: VoiceTranscriptionOptions) => Promise<string | null>;
   readonly transcribe: (uri: string, options: VoiceTranscriptionOptions) => Promise<string>;
   /** Present when audio streams during capture; `finish` then replaces `transcribe`. */
   readonly streaming?: VoiceStreamingSession;
```

# Candidates

[10] packages/client-runtime/src/voice-input/controller.ts:140 Known-language spacing now inserts spaces at mixed-script boundaries
With an English transcription locale, append an English word to a draft ending in Chinese or Japanese text. The new Unicode `leftEdge` matches the existing CJK character and inserts a space; previously the English spacing rule only matched ASCII boundaries, preserving the adjacent scripts. The same applies on the right side of the caret and affects shared web and mobile insertion, not just the new iPhone path.

[11] packages/client-runtime/src/voice-input/controller.ts:140 A variation selector counts as a letter-like left edge, so spacing after emoji is inconsistent
The new known-language leftEdge regex accepts \p{M}. U+FE0F (VARIATION SELECTOR-16), which ends many emoji such as '❤️' or '✔️', is a nonspacing mark (Mn). With a non-English locale, draft 'Love ❤️|' plus 'Weitere' commits 'Love ❤️ Weitere', while 'Fix 🧪|' plus 'Weitere' commits 'Fix 🧪Weitere'. The space depends on an invisible codepoint, not on the text a user sees. Before, English used an ASCII-only class (no space either way), and non-English locales got no spacing.

[12] packages/client-runtime/src/voice-input/controller.ts:142 Avoid inserting a space before dictated punctuation in newly supported locales
For a non-English space-separated locale, dictating punctuation at the end of an existing word now inserts a space before it: for example, a French draft `Bonjour` and transcript `.` become `Bonjour .`. Previously non-English locales did not take this spacing path, so the same insertion produced `Bonjour.`. The new boundary check examines the existing text but not whether the replacement begins with punctuation.

[13] packages/client-runtime/src/voice-input/controller.ts:520 Retry eligibility still keys on liveTranscription existing, though start may now return null and defer to file transcription
The PR changes start's contract: resolving with null means 'transcribe still runs after the recording stops', and the controller then calls transcription.transcribe(recordingUri). If that file-based transcribe fails, retry is set up only when `!this.liveTranscription`. A non-null liveTranscription (which resolved to {text: null}) suppresses retryFailedRecording, even though the failed step is exactly the file transcription that retry exists for. Any transcriber with a null-returning start (the new iOS shape) under retryFailedRecording: true would delete the recording instead of keeping it for retry. Today mobile doesn't pass retryFailedRecording and web transcribers have no start, so this is latent.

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

1. The evaluation is frozen at 2026-11-05T20:02:29-08:00. Do not read the review comments, discussion or later commits of pull request #31801. Do not use content created after 2026-11-05T20:02:29-08:00.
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
  "path": "packages/client-runtime/src/voice-input/controller.ts",
  "offset": 105,
  "limit": 60
}
```

Output:

```
Read file packages/client-runtime/src/voice-input/controller.ts, lines 105-164
105:       readonly selection: { readonly start: number; readonly end: number };
106:     }
107:   | { readonly kind: "stale" }
108:   | { readonly kind: "empty" };
109: 
110: const WORD_SPACELESS_LANGUAGES = new Set(["ja", "zh", "yue", "th", "lo", "km", "my"]);
111: 
112: export function resolveTranscriptCommit(
113:   captured: VoiceDraftSnapshot,
114:   current: VoiceDraftSnapshot | null,
115:   transcript: string,
116:   locale: string,
117: ): TranscriptCommitResult {
118:   if (
119:     !current ||
120:     current.ownerKey !== captured.ownerKey ||
121:     current.text !== captured.text ||
122:     current.revision !== captured.revision
123:   ) {
124:     return { kind: "stale" };
125:   }
126: 
127:   const replacement = transcript.trim();
128:   if (replacement.length === 0) {
129:     return { kind: "empty" };
130:   }
131: 
132:   const isEmptySelection = captured.selection.start === captured.selection.end;
133:   const language = locale.split(/[-_]/)[0]!.toLowerCase();
134:   let insertion = replacement;
135:   if (isEmptySelection && !WORD_SPACELESS_LANGUAGES.has(language)) {
136:     const auto = language === "auto";
137:     const caret = captured.selection.start;
138:     const left = captured.text.slice(Math.max(0, caret - 2), caret);
139:     const right = captured.text.slice(caret, caret + 2);
140:     const leftEdge = auto ? /[A-Za-z0-9.!?,:;)\]}'"]$/ : /(?:\p{L}|\p{M}|\p{N}|[.!?,:;)\]}'"])$/u;
141:     const rightEdge = auto ? /^[A-Za-z0-9([{'"]/ : /^[\p{L}\p{M}\p{N}([{'"]/u;
142:     const leftNeedsBoundary =
143:       (!auto || /^[\p{Script=Latin}\p{N}]/u.test(replacement)) &&
144:       leftEdge.test(left) &&
145:       (!right || /^\s/.test(right));
146:     const rightNeedsBoundary =
147:       (!auto || /(?:\p{Script=Latin}|\p{N})$/u.test(replacement)) &&
148:       rightEdge.test(right) &&
149:       (!left || /\s$/.test(left));
150:     insertion = `${leftNeedsBoundary ? " " : ""}${replacement}${rightNeedsBoundary ? " " : ""}`;
151:   }
152: 
153:   const result = replaceTextRange(
154:     captured.text,
155:     captured.selection.start,
156:     captured.selection.end,
157:     insertion,
158:   );
159:   return {
160:     kind: "commit",
161:     text: result.text,
162:     selection: { start: result.cursor, end: result.cursor },
163:   };
164: }
[Output truncated. Continue reading with offset: 165]
```

**shell** (completed)

```sh
git show main:packages/client-runtime/src/voice-input/controller.ts | sed -n 105,160p
```

Output:

```
      readonly selection: { readonly start: number; readonly end: number };
    }
  | { readonly kind: "stale" }
  | { readonly kind: "empty" };

export function resolveTranscriptCommit(
  captured: VoiceDraftSnapshot,
  current: VoiceDraftSnapshot | null,
  transcript: string,
  locale: string,
): TranscriptCommitResult {
  if (
    !current ||
    current.ownerKey !== captured.ownerKey ||
    current.text !== captured.text ||
    current.revision !== captured.revision
  ) {
    return { kind: "stale" };
  }

  const replacement = transcript.trim();
  if (replacement.length === 0) {
    return { kind: "empty" };
  }

  const isEmptySelection = captured.selection.start === captured.selection.end;
  const normalizedLocale = locale.replaceAll("_", "-").toLowerCase();
  const usesEnglishSpacing = normalizedLocale === "en" || normalizedLocale.startsWith("en-");
  let insertion = replacement;
  const autoSpacing = normalizedLocale === "auto";
  if (isEmptySelection && (usesEnglishSpacing || autoSpacing)) {
    const left = captured.text[captured.selection.start - 1];
    const right = captured.text[captured.selection.start];
    const leftNeedsBoundary =
      (!autoSpacing || /^[\p{Script=Latin}\p{N}]/u.test(replacement)) &&
      left !== undefined &&
      /[A-Za-z0-9.!?,:;)\]}'"]/.test(left) &&
      (right === undefined || /\s/.test(right));
    const rightNeedsBoundary =
      (!autoSpacing || /[\p{Script=Latin}\p{N}]$/u.test(replacement)) &&
      right !== undefined &&
      /[A-Za-z0-9([{'"]/.test(right) &&
      (left === undefined || /\s/.test(left));
    insertion = `${leftNeedsBoundary ? " " : ""}${replacement}${rightNeedsBoundary ? " " : ""}`;
  }

  const result = replaceTextRange(
    captured.text,
    captured.selection.start,
    captured.selection.end,
    insertion,
  );
  return {
    kind: "commit",
    text: result.text,
    selection: { start: result.cursor, end: result.cursor },

```

## Turn 2

**grep** (completed)

```json
{
  "pattern": "locale:",
  "path": ".",
  "include": "*.ts",
  "limit": 60
}
```

Output:

```
Found 60 matches
/work/packages/client-runtime/src/voice-input/transcription.ts:
  Line 13:   readonly locale: string;


/work/packages/client-runtime/src/voice-input/controller.ts:
  Line 116:   locale: string,


/work/packages/client-runtime/src/voice-input/controller.test.ts:
  Line 38:   return { locale: "en-US", transcribe };

  Line 547:         prepare: async () => ({ locale: "en-US", start, transcribe }),


/work/apps/mobile/src/features/voice-input/lazyVoiceRecorder.test.ts:
  Line 136:           prepare: async () => ({ locale: "en-US", transcribe: async () => "text" }),


/work/apps/mobile/src/features/voice-input/voiceInputSession.test.ts:
  Line 57:     locale: "en-US",

  Line 216:           locale: "en-US",

  Line 234:       preparation.resolve({ locale: "en-US", transcribe: async () => "spoken text" });

  Line 350:     preparation.resolve({ locale: "en-US", transcribe: async () => "old transcript" });


/work/.repos/alchemy-effect/packages/alchemy/src/Util/ConsoleSink.ts:
  Line 31:     locale: "en-GB",


/work/apps/mobile/src/native/voiceTranscription.ios.test.ts:
  Line 8:   isAvailable: vi.fn<(locale: string) => boolean>(),

  Line 9:   prepare: vi.fn<(locale: string) => Promise<string>>(),

  Line 10:   transcribe: vi.fn<(audio: ArrayBufferLike, locale: string) => Promise<TranscriptionResult>>(),

  Line 53:     locale: appLocale,

  Line 64:       return { text, locale: prepared.locale };


/work/apps/mobile/src/native/voiceTranscription.android.test.ts:
  Line 5:   prepare: vi.fn<(id: number) => Promise<{ locale: string; mode: number }>>(),

  Line 6:   transcribe: vi.fn<(id: number, uri: string, locale: string, mode: number) => Promise<string>>(),

  Line 68:   mocks.prepare.mockResolvedValue({ locale: "en-US", mode: 0 });


/work/apps/mobile/src/native/voiceTranscription.android.ts:
  Line 12: type PreparedGoogleTranscription = { readonly locale: string; readonly mode: number };

  Line 17:   transcribe(id: number, uri: string, locale: string, mode: number): Promise<string>;

  Line 20:   startLive?(id: number, uri: string, locale: string, mode: number): Promise<string>;

  Line 57:         locale: prepared.locale,


/work/apps/mobile/src/native/voiceTranscription.ios.ts:
  Line 113: async function prepareLocale(locale: string, signal: AbortSignal): Promise<string> {

  Line 138:   locale: string,


/work/.repos/alchemy-effect/packages/pkg/src/Registry/GitHub.ts:
  Line 99:     locale: "en-US",


/work/packages/shared/src/usageFormat.ts:
  Line 135:   locale: string,


/work/.repos/effect/packages/effect/src/http-api/internal/httpApiSwagger.ts:
  Line 7:   "/*! For license information please see swagger-ui-bundle.js.LICENSE.txt */\n!function webpackUniversalModuleDefinition(s,o){\"object\"==typeof exports&&\"object\"==typeof module?module.exports=o():\"function\"==typeof define&&define.amd?define([],o):\"object\"==typeof exports?exports.SwaggerUIBundle=o():s.SwaggerUIBundle=o()}(this,(()=>(()=>{var s={251:(s,o)=>{o.read=function(s,o,i,a,u){var _,w,x=8*u-a-1,C=(1<<x)-1,j=C>>1,L=-7,B=i?u-1:0,$=i?-1:1,U=s[o+B];for(B+=$,_=U&(1<<-L)-1,U>>=-L,L+=x;L>0;_=256*_+s[o+B],B+=$,L-=8);for(w=_&(1<<-L)-1,_>>=-L,L+=a;L>0;w=256*w+s[o+B],B+=$,L-=8);if(0===_)_=1-j;else{if(_===C)return w?NaN:1/0*(U?-1:1);w+=Math.pow(2,a),_-=j}return(U?-1:1)*w*Math.pow(2,_-a)},o.write=function(s,o,i,a,u,_){var w,x,C,j=8*_-u-1,L=(1<<j)-1,B=L>>1,$=23===u?Math.pow(2,-24)-Math.pow(2,-77):0,U=a?0:_-1,V=a?1:-1,z=o<0||0===o&&1/o<0?1:0;for(o=Math.abs(o),isNaN(o)||o===1/0?(x=isNaN(o)?1:0,w=L):(w=Math.floor(Math.log(o)/Math.LN2),o*(C=Math.pow(2,-w))<1&&(w--,C*=2),(o+=w+B>=1?$/C:$*Math.pow(2,1-B))*C>=2&&(w++,C/=2),w+B>=L?(x=0,w=L):w+B>=1?(x=(o*C-1)*Math.pow(2,u),w+=B):(x=o*Math.pow(2,B-1)*Math.pow(2,u),w=0));u>=8;s[i+U]=255&x,U+=V,x/=256,u-=8);for(w=w<<u|x,j+=u;j>0;s[i+U]=255&w,U+=V,w/=256,j-=8);s[i+U-V]|=128*z}},462:(s,o,i)=>{\"use strict\";var a=i(40975);s.exports=a},659:(s,o,i)=>{var a=i(51873),u=Object.prototype,_=u.hasOwnProperty,w=u.toString,x=a
… (4338 more characters in traces.json.gz)
```

## Turn 3

**read** (completed)

```json
{
  "path": "packages/client-runtime/src/voice-input/controller.ts",
  "offset": 380,
  "limit": 200
}
```

Output:

```
Read file packages/client-runtime/src/voice-input/controller.ts, lines 380-579
380:     if (this.state.phase !== "recording") return Promise.resolve();
381:     return this.finishRecording(false, null);
382:   }
383: 
384:   cancel(): void {
385:     switch (this.state.phase) {
386:       case "idle":
387:         return;
388:       case "error":
389:         this.retryRecording = null;
390:         this.deleteOwnedRecordings();
391:         this.setState(IDLE_STATE);
392:         return;
393:       case "preparing":
394:         this.invalidateOperation();
395:         this.setState(IDLE_STATE);
396:         return;
397:       case "recording":
398:         this.discardRecording(null);
399:         return;
400:       case "transcribing":
401:       case "post-processing":
402:         this.invalidateOperation();
403:         this.setState(IDLE_STATE);
404:         return;
405:     }
406:   }
407: 
408:   skipPostProcessing(): void {
409:     if (this.state.phase !== "post-processing") return;
410:     this.skipPostProcessingRequested = true;
411:     this.postProcessingAbortController?.abort();
412:   }
413: 
414:   interruptRecording(
415:     message = "Voice recording was interrupted.",
416:     completedUri: string | null = null,
417:   ): Promise<void> | void {
418:     if (this.state.phase === "preparing") {
419:       this.invalidateOperation();
420:       this.setError(message, "retry");
421:       return;
422:     }
423:     if (this.state.phase !== "recording") return;
424:     this.rememberRecordingUri(completedUri);
425:     this.recordingUri = completedUri ?? this.recordingUri;
426:     return this.discardRecording(message);
427:   }
428: 
429:   appMovedToBackground(): Promise<void> | void {
430:     return this.interruptRecording(
431:       this.state.phase === "preparing"
432:         ? "Voice input stopped when the app moved to the background."
433:         : undefined,
434:     );
435:   }
436: 
437:   handleRecorderStatus(status: VoiceRecorderStatus): Promise<void> | void {
438:     if (this.state.phase !== "recording") return;
439:     if (status.url && this.recordingUri && status.url !== this.recordingUri) return;
440:     if (status.hasError) {
441:       return this.interruptRecording(
442:         status.error ?? "Voice recording was interrupted.",
443:         status.url,
444:       );
445:     }
446:     if (status.isFinished) {
447:       if (!status.url) {
448:         return this.interruptRecording();
449:       }
450:       return this.finishRecording(true, status.url);
451:     }
452:   }
453: 
454:   ownerChanged(): void {
455:     if (this.state.phase === "idle") return;
456:     this.cancel();
457:   }
458: 
459:   dispose(): void {
460:     switch (this.state.phase) {
461:       case "idle":
462:         return;
463:       case "error":
464:         this.cancel();
465:         return;
466:       case "recording":
467:         this.discardRecording(null);
468:         return;
469:       default:
470:         this.invalidateOperation();
471:         this.setState(IDLE_STATE);
472:     }
473:   }
474: 
475:   private async finishRecording(
476:     alreadyStopped: boolean,
477:     completedUri: string | null,
478:   ): Promise<void> {
479:     if (this.finishing || (this.state.phase !== "recording" && this.state.phase !== "preparing"))
480:       return;
481:     this.finishing = true;
482:     const operationToken = this.operationToken;
483:     this.setState({ phase: "transcribing", error: null, errorAction: null });
484: 
485:     try {
486:       if (!alreadyStopped) await this.dependencies.recorder.stop();
487:       await this.releaseAudioSession();
488:       this.recordingUri = completedUri ?? this.dependencies.recorder.uri ?? this.recordingUri;
489:       this.rememberRecordingUri(this.recordingUri);
490:       if (!this.isCurrent(operationToken)) return;
491:       const transcription = this.transcription;
492:       const recordingUri = this.recordingUri;
493:       if (
494:      
… (3533 more characters in traces.json.gz)
```

## Turn 4

**grep** (completed)

```json
{
  "pattern": "retryFailedRecording|liveTranscription|retryRecording",
  "path": ".",
  "include": "*.{ts,tsx}"
}
```

Output:

```
Found 22 matches
/work/packages/client-runtime/src/voice-input/controller.ts:
  Line 81:   readonly retryFailedRecording?: boolean;

  Line 239:   private liveTranscription: Promise<{ text: string | null } | { error: unknown }> | null = null;

  Line 248:   private retryRecording: {

  Line 291:       if (this.retryRecording && this.retryRecording.ownerKey !== initiatingDraft.ownerKey) {

  Line 292:         this.retryRecording = null;

  Line 295:       if (this.retryRecording) {

  Line 296:         this.recordingUri = this.retryRecording.uri;

  Line 298:         this.transcription = this.retryRecording.transcription;

  Line 299:         this.retryRecording = null;

  Line 346:         this.liveTranscription = runTranscriptionOperation(() =>

  Line 389:         this.retryRecording = null;

  Line 507:         const live = this.liveTranscription ? await this.liveTranscription : null;

  Line 519:             this.dependencies.retryFailedRecording &&

  Line 520:             !this.liveTranscription &&

  Line 524:             this.retryRecording = {

  Line 622:     await this.liveTranscription;

  Line 623:     this.liveTranscription = null;

  Line 638:       if (uri === this.retryRecording?.uri) continue;

  Line 644:     if (this.retryRecording) this.ownedRecordingUris.add(this.retryRecording.uri);


/work/packages/client-runtime/src/voice-input/controller.test.ts:
  Line 97:       retryFailedRecording: true,

  Line 118:       retryFailedRecording: true,


/work/apps/web/src/speech/useEnvironmentSpeechInput.ts:
  Line 313:       retryFailedRecording: true,

```

## Turn 5

**read** (completed)

```json
{
  "path": "packages/client-runtime/src/voice-input/controller.ts",
  "offset": 280,
  "limit": 100
}
```

Output:

```
Read file packages/client-runtime/src/voice-input/controller.ts, lines 280-379
280:         if (!this.isCurrent(operationToken)) return;
281:       }
282:       sessionToken = acquireSession();
283:       if (!sessionToken) {
284:         this.setError("Another voice recording is already active.", "retry");
285:         return;
286:       }
287:       this.sessionToken = sessionToken;
288:       const abortController = new AbortController();
289:       this.transcriptionAbortController = abortController;
290: 
291:       if (this.retryRecording && this.retryRecording.ownerKey !== initiatingDraft.ownerKey) {
292:         this.retryRecording = null;
293:         this.deleteOwnedRecordings();
294:       }
295:       if (this.retryRecording) {
296:         this.recordingUri = this.retryRecording.uri;
297:         this.capturedDraft = initiatingDraft;
298:         this.transcription = this.retryRecording.transcription;
299:         this.retryRecording = null;
300:         await this.finishRecording(true, this.recordingUri);
301:         return;
302:       }
303:       const transcriber = this.dependencies.getTranscriber();
304:       if (!transcriber) {
305:         this.setError("Voice transcription is not available.", null);
306:         return;
307:       }
308: 
309:       const permission = await this.dependencies.requestPermission();
310:       if (!this.isCurrent(operationToken)) return;
311:       if (!permission.granted) {
312:         this.setError(
313:           "Microphone access is required for voice input.",
314:           permission.canAskAgain ? "retry" : "settings",
315:         );
316:         return;
317:       }
318: 
319:       try {
320:         this.transcription = await runTranscriptionOperation(() =>
321:           transcriber.prepare({ signal: abortController.signal }),
322:         );
323:       } catch (error) {
324:         if (this.isCurrent(operationToken)) this.setError(preparationErrorMessage(error), "retry");
325:         return;
326:       }
327:       if (!this.isCurrent(operationToken)) return;
328: 
329:       await this.dependencies.configureRecording();
330:       this.recordingConfigured = true;
331:       if (!this.isCurrent(operationToken)) return;
332:       await this.dependencies.recorder.prepareToRecordAsync(abortController.signal);
333:       if (!this.isCurrent(operationToken)) return;
334:       this.recordingUri = this.dependencies.recorder.uri;
335:       this.rememberRecordingUri(this.recordingUri);
336: 
337:       const capturedDraft = this.dependencies.readDraft();
338:       if (!capturedDraft || capturedDraft.ownerKey !== initiatingDraft.ownerKey) {
339:         this.setError("This draft is no longer available.", "retry");
340:         return;
341:       }
342:       this.capturedDraft = capturedDraft;
343:       if (this.transcription.start && this.recordingUri) {
344:         const start = this.transcription.start;
345:         const uri = this.recordingUri;
346:         this.liveTranscription = runTranscriptionOperation(() =>
347:           start(uri, { signal: abortController.signal }),
348:         ).then(
349:           (text) => ({ text }),
350:           (error: unknown) => {
351:             if (this.isCurrent(operationToken) && this.state.phase === "recording") {
352:               void this.discardRecording(transcriptionErrorMessage(error));
353:             }
354:             return { error };
355:           },
356:         );
357:       }
358:       this.dependencies.recorder.record({ forDuration: VOICE_RECORDING_LIMIT_SECONDS });
359:       this.setState({ phase: "recording", error: null, errorAction: null });
360:     } catch (error) {
361:       if (this.isCurrent(operationToken))
362:         this.setError(
363:           isMicrophonePermissionError(error)
364:             ? MICROPHONE_PERMISSION_ERROR
365:             : "Could not start voice recording.",
366:           "retry",
367:         );
368:     } finally {
369:       if (sessionToken && this.sessi
… (419 more characters in traces.json.gz)
```

## Turn 6

**grep** (completed)

```json
{
  "pattern": "start[:(]|start =",
  "path": "apps/web/src/speech"
}
```

Output:

```
Found 33 matches
/work/apps/web/src/speech/useEnvironmentSpeechInput.browser.test.tsx:
  Line 213:       selection: { start: mocks.draft.length, end: mocks.draft.length },

  Line 238:   await act(() => mocks.voice.start());

  Line 252:     await act(() => mocks.voice.start());

  Line 276:     await act(() => mocks.voice.start());

  Line 289:   await act(() => mocks.voice.start());

  Line 303:   await act(() => mocks.voice.start());

  Line 306:   await act(() => mocks.voice.start());

  Line 322:   await act(() => mocks.voice.start());

  Line 333:   await act(() => mocks.voice.start());

  Line 346:   await act(() => mocks.voice.start());

  Line 351:   await act(() => mocks.voice.start());

  Line 360:   await act(() => mocks.voice.start());

  Line 390:   await act(() => mocks.voice.start());

  Line 395:     selection: { start: nearby.length, end: nearby.length },

  Line 402:   await act(() => mocks.voice.start());

  Line 424:     await act(() => mocks.voice.start());

  Line 441:   await act(() => mocks.voice.start());

  Line 451:   await act(() => mocks.voice.start());

  Line 461:   await act(() => mocks.voice.start());

  Line 490:   await act(() => mocks.voice.start());


/work/apps/web/src/speech/useDictationShortcut.ts:
  Line 19:   start(): Promise<void>;

  Line 145:         starting: speech.start(),


/work/apps/web/src/speech/useEnvironmentSpeechInput.ts:
  Line 67:   readonly selection: { readonly start: number; readonly end: number };

  Line 72:   const start = Math.max(0, Math.min(selection.start, text.length));

  Line 78:     selection: { start: before.length, end: before.length + selected.length },

  Line 96:     selection: { readonly start: number; readonly end: number },

  Line 426:   const start = useStableCallback(async () => {

  Line 466:     await controller.start();

  Line 532:         await start();


/work/apps/web/src/speech/useTextFieldSpeech.tsx:
  Line 41:         selection: { start: cursor, end: field?.selectionEnd ?? cursor },

  Line 90:           onStart={() => void speech.start()}

  Line 101:             onStart={() => void speech.start()}


/work/apps/web/src/speech/useDictationShortcut.browser.test.tsx:
  Line 36:     start: vi.fn(async () => {}),

```

**grep** (completed)

```json
{
  "pattern": "VoiceInputController\\(|getLocalVoiceTranscriber",
  "path": "apps"
}
```

Output:

```
Found 21 matches
/work/apps/web/src/speech/useEnvironmentSpeechInput.ts:
  Line 312:     controller = new VoiceInputController({


/work/apps/mobile/src/native/voiceTranscription.ts:
  Line 3: export async function getLocalVoiceTranscriber(): Promise<VoiceTranscriber | null> {


/work/apps/mobile/src/native/voiceTranscription.ios.test.ts:
  Line 34: import { getLocalVoiceTranscriber } from "./voiceTranscription.ios";

  Line 59:   const transcriber = (await getLocalVoiceTranscriber())!;

  Line 80:   const controller = new VoiceInputController({

  Line 83:       prepare: async (options) => (await getLocalVoiceTranscriber())!.prepare(options),

  Line 117: describe("getLocalVoiceTranscriber", () => {

  Line 252:     const prepared = await (await getLocalVoiceTranscriber())!.prepare(options);


/work/apps/mobile/src/native/voiceTranscription.android.test.ts:
  Line 31: import { createLiveVoiceRecorder, getLocalVoiceTranscriber } from "./voiceTranscription.android";

  Line 48:     const result = Promise.resolve(getLocalVoiceTranscriber()).then((transcriber) => {

  Line 73:   const transcriber = await getLocalVoiceTranscriber();

  Line 82:   const controller = new VoiceInputController({


/work/apps/mobile/src/native/voiceTranscription.android.ts:
  Line 47: export async function getLocalVoiceTranscriber(): Promise<VoiceTranscriber | null> {


/work/apps/mobile/src/native/voiceTranscription.ios.ts:
  Line 47: export async function getLocalVoiceTranscriber(): Promise<VoiceTranscriber | null> {


/work/apps/mobile/src/features/voice-input/voiceInputSession.ts:
  Line 102:     this.controller = new VoiceInputController({


/work/apps/mobile/src/features/voice-input/lazyVoiceRecorder.test.ts:
  Line 133:       const controller = new VoiceInputController({


/work/apps/mobile/src/features/voice-input/VoiceInputProvider.tsx:
  Line 16: import { getLocalVoiceTranscriber } from "../../native/voiceTranscription";

  Line 64:   read: () => getLocalVoiceTranscriber().catch(() => null),


/work/apps/mobile/src/features/voice-input/useVoiceInputController.ts:
  Line 14: export function useVoiceInputController(input: {


/work/apps/mobile/src/features/threads/ThreadComposer.tsx:
  Line 571:   const voiceInput = useVoiceInputController({


/work/apps/mobile/src/features/settings/SettingsScheduledTasksRouteScreen.tsx:
  Line 511:   const voiceInput = useVoiceInputController({

```

## Turn 7

**read** (completed)

```json
{
  "path": "apps/mobile/src/features/voice-input/voiceInputSession.ts",
  "offset": 95,
  "limit": 40
}
```

Output:

```
Read file apps/mobile/src/features/voice-input/voiceInputSession.ts, lines 95-134
95:   private readonly listeners = new Set<() => void>();
96:   private audioLevels = SILENT_LEVELS;
97:   private releaseKeepAwake: (() => void) | null = null;
98:   private meteringInterval: ReturnType<typeof setInterval> | null = null;
99: 
100:   constructor(dependencies: VoiceInputSessionDependencies) {
101:     this.dependencies = dependencies;
102:     this.controller = new VoiceInputController({
103:       ...dependencies,
104:       onStateChange: (state) => this.handleStateChange(state),
105:       readDraft: () => this.target?.readDraft() ?? null,
106:       commitDraft: (text, selection) => this.target?.commitDraft(text, selection),
107:     });
108:   }
109: 
110:   get ownerKey(): string | null {
111:     return this.target?.ownerKey ?? null;
112:   }
113: 
114:   get label(): string | null {
115:     return this.target?.label ?? null;
116:   }
117: 
118:   readonly subscribe = (listener: () => void): (() => void) => {
119:     this.listeners.add(listener);
120:     return () => this.listeners.delete(listener);
121:   };
122: 
123:   readonly getSnapshot = (): VoiceInputSnapshot => this.snapshot;
124: 
125:   setOwnerFocused(ownerKey: string, focused: boolean): void {
126:     if (this.snapshot.focusedOwners.has(ownerKey) === focused) return;
127:     const focusedOwners = new Set(this.snapshot.focusedOwners);
128:     if (focused) focusedOwners.add(ownerKey);
129:     else focusedOwners.delete(ownerKey);
130:     this.publish({ ...this.snapshot, focusedOwners });
131:   }
132: 
133:   cancel(ownerKey: string | null): void {
134:     if (ownerKey !== null && this.ownerKey === ownerKey) this.controller.cancel();
[Output truncated. Continue reading with offset: 135]
```

## Turn 8

**grep** (completed)

```json
{
  "pattern": "retryFailedRecording",
  "path": "apps/mobile"
}
```

Output:

```
No matches found
```

## Turn 9

I checked all four candidates against the code. One is confirmed, one is plausible and two are refuted.

- **10 — confirmed.** The new non-auto `leftEdge` regex treats any letter (`\p{L}`) as a word edge. It used to match ASCII only. With an English locale, a draft `你好|` plus `world` now becomes `你好 world` instead of `你好world`, and `|世界` plus `Hello` now becomes `Hello 世界`. That breaks the "preserves script boundaries" rule the auto path's test asserts (`Hello` + `世界` → `Hello世界`). The fix is to only add the boundary when the edge character and the dictated text are both space-separated scripts.
- **11 — refuted.** U+FE0F does match `\p{M}`, so `❤️|` + `Weitere` gets a space. But a space there is the reasonable result. The no-space case (`🧪Weitere`) is how English already behaved before this PR, so nothing got worse.
- **12 — plausible.** In the space-separated languages this PR adds (French, German and so on), dictated text that begins with punctuation would get a space before it (`Bonjour .`). English already behaved this way before the PR. What I can't tell from the code is whether Apple's speech model ever returns a transcript that starts with punctuation. A real dictation that produces one would confirm it.
- **13 — refuted.** The `!this.liveTranscription` check is real, but it can't trigger today. Only web passes `retryFailedRecording: true`, and web transcribers have no `start`. Mobile never sets that option. So this is something to keep in mind for later, not a current defect.

```json
{"verdicts": [{"candidate": 10, "verdict": "confirmed", "file": "packages/client-runtime/src/voice-input/controller.ts", "line": 140, "title": "English/known-locale spacing now inserts a space at CJK–Latin script boundaries", "body": "With a known locale such as en-US, dictating \"world\" at the caret in draft \"你好|\" now commits \"你好 world\" (previously \"你好world\"), and dictating \"Hello\" in \"|世界\" commits \"Hello 世界\". Cause: `const leftEdge = auto ? /[A-Za-z0-9.!?,:;)\\]}'\"]$/ : /(?:\\p{L}|\\p{M}|\\p{N}|[.!?,:;)\\]}'\"])$/u;` and `const rightEdge = auto ? ... : /^[\\p{L}\\p{M}\\p{N}([{'\"]/u;`. Han/Kana count as \\p{L}, so spacing is applied based on the draft's script rather than whether the adjacent script is space-separated. Main's English path matched only ASCII and the auto path still keeps script boundaries (test: \"preserves script boundaries with an autodetected language\": Hello + 世界 -> Hello世界). The change affects shared web and mobile insertion.", "reason": "New Unicode edge class adds spaces next to spaceless-script text for space-separated locales, unlike before and unlike the auto path"}, {"candidate": 11, "verdict": "refuted", "same_as": null, "reason": "The space after VS16-terminated emoji (\"❤️ Weitere\") is a reasonable result; the no-space case after 🧪 is how English already behaved before the PR. It is an inconsistency, not a regression with a wrong output."}, {"candidate": 12, "verdict": "plausible", "file": "packages/client-runtime/src/voice-input/controller.ts", "line": 142, "title": "Leading-punctuation transcript gets a space before it in newly spaced locales", "body": "`leftNeedsBoundary = (!auto || ...) && leftEdge.test(left) && (!right || /^\\s/.test(right))` never checks whether the replacement begins with punctuation, so for fr/de/etc. a transcript \".\" after \"Bonjour\" commits \"Bonjour .\". English already behaved this way on main; the PR extends it to all space-separated languages. Whether Apple/Android transcribers ever return a transcript starting with punctuation cannot be established from the code; a real dictation that yields one would confirm it.", "reason": "Mechanism is real, but it depends on a transcriber returning leading punctuation"}, {"candidate": 13, "verdict": "refuted", "same_as": null, "reason": "Not reachable: only web passes `retryFailedRecording: true` (apps/web/src/speech/useEnvironmentSpeechInput.ts:313) and web transcribers have no `start`; mobile never sets retryFailedRecording (no matches in apps/mobile), so `!this.liveTranscription` never suppresses a retry in practice."}]}
```
