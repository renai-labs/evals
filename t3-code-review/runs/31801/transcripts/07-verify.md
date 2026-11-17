# Session 7: verify

Model: anthropic/claude-opus-5-5 (high). Time: 1.3 min. Tokens: 28 input, 377592 cached, 6689 output.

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

[5] apps/mobile/src/native/voiceTranscription.ios.ts:67 A second preparation can overlap the cancelled native download
Cancel while a model download is pending, then immediately start and stop another recording in the same language. Cancellation releases the JavaScript wait but does not cancel Apple's native preparation, so the second prepare can encounter the first request's `.downloading` state. The native implementation resolves preparation even if `assetInstallationRequest` returns nil in that state; the second recording can then attempt transcription before the model is installed. The test mocks the second prepare as immediately successful and therefore cannot establish that this works with the native implementation.

[6] apps/mobile/src/native/voiceTranscription.ios.ts:102 An unsupported region variant of the primary language falls through to a secondary language
Trigger: AppleLanguages holds region-qualified tags such as ["en-SE", "sv-SE"] (English language, Sweden region). If Apple's supportedLocale(equivalentTo:) returns nil for en-SE (SpeechTranscriber has en-US/en-GB/... but no en-SE model), the native code rejects with AppleTranscriptionUnsupportedLocale. prepareLocales treats that as 'try the next language' and prepares sv-SE. Wrong result: an English speaker is silently transcribed with the Swedish model and the draft gets nonsense. The loop never tries a supported variant of the same language (en-US) before moving to a different language. The Intl fallback usually has the same region (en-SE), so it doesn't help. Before this PR there was no fallback chain, so the user got an error instead of a wrong-language transcript. Unverified: the local macOS SDK (15.5) lacks SpeechTranscriber, so Apple's equivalence mapping could not be checked.

[7] apps/mobile/src/native/voiceTranscription.ios.ts:106 A failed download of the first preferred language no longer falls back to an installed model
Trigger: preferred languages ["ko-KR", "en-US"], the Korean model not installed, the English model installed, and the device offline (or the download fails). prepareLocale("ko-KR") rejects with preparation-failed (native code 'AppleTranscription', not UnsupportedLocale). prepareLocales rethrows any error other than unsupported-locale, so en-US is never tried. Wrong result: dictation fails, and the recording is discarded mid-capture, even though an installed language would work. On main the app/device locale (English) was used and worked offline. The docs still say on-device dictation works offline once a model is downloaded.

[8] apps/mobile/src/native/voiceTranscription.ios.ts:115 A second preparation can report ready while the first download is still running
If a user cancels while the first speech-model download is pending and immediately records again, the new request is independent at the JavaScript level, but it still targets the same native AssetInventory. The bundled AppleTranscription implementation handles `.downloading` by requesting an installation and resolving even if `assetInstallationRequest` returns nil; it does not verify that the assets are installed before resolving. In that case the second clip can reach native transcription before its model is ready and fail. The new test mocks the second `prepare` as immediately successful and `transcribe` as always successful, so it cannot detect this native behavior.

[9] packages/client-runtime/src/voice-input/controller.ts:110 Spacing is now applied to spaceless languages missing from WORD_SPACELESS_LANGUAGES (e.g. Tibetan)
Before, every non-English known locale got no automatic spacing. Now every language not in the hard-coded set {ja, zh, yue, th, lo, km, my} gets Unicode letter-based spacing. The server speech catalog (apps/server/src/speech/catalog.json) includes 'bo' (Tibetan), which doesn't separate words with spaces. With speechLanguage 'bo' on an environment transcriber, effectiveSpeechLanguage returns 'bo'. Dictating at a caret right after Tibetan text matches the \p{L} left edge and inserts a stray space between Tibetan syllables. The same applies to any other spaceless language tag a transcriber may report, such as 'wuu' or 'nan' for Chinese varieties.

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
  "path": "apps/mobile/src/native/voiceTranscription.ios.ts"
}
```

Output:

```
Read file apps/mobile/src/native/voiceTranscription.ios.ts, lines 1-155
1: import * as Schema from "effect/Schema";
2: import AppleTranscription from "@react-native-ai/apple/src/NativeAppleTranscription";
3: import { File } from "expo-file-system";
4: import { Settings } from "react-native";
5: 
6: import {
7:   VoiceTranscriptionError,
8:   throwIfVoiceTranscriptionAborted,
9:   type PreparedVoiceTranscription,
10:   type VoiceTranscriber,
11:   type VoiceTranscriptionOptions,
12: } from "@t3tools/client-runtime/voice-input";
13: 
14: const isVoiceTranscriptionError = Schema.is(VoiceTranscriptionError);
15: 
16: /** The user's ordered Language & Region list, then the app locale; the app ships in English only. */
17: function getPreferredLocales(): string[] {
18:   const languages: unknown = Settings.get("AppleLanguages");
19:   const preferred = Array.isArray(languages)
20:     ? languages.filter(
21:         (language): language is string => typeof language === "string" && language.length > 0,
22:       )
23:     : [];
24:   return [...new Set([...preferred, Intl.DateTimeFormat().resolvedOptions().locale])];
25: }
26: 
27: function wrapError(
28:   code: "preparation-failed" | "transcription-failed",
29:   message: string,
30:   cause: unknown,
31: ): VoiceTranscriptionError {
32:   if (isVoiceTranscriptionError(cause)) {
33:     return cause;
34:   }
35: 
36:   return new VoiceTranscriptionError({ code, message, cause });
37: }
38: 
39: function getNativeErrorCode(error: unknown): string | undefined {
40:   if (typeof error !== "object" || error === null || !("code" in error)) {
41:     return undefined;
42:   }
43: 
44:   return typeof error.code === "string" ? error.code : undefined;
45: }
46: 
47: export async function getLocalVoiceTranscriber(): Promise<VoiceTranscriber | null> {
48:   const locales = getPreferredLocales();
49:   // Availability is a device and OS check; which languages have a model only `prepare` knows.
50:   if (!AppleTranscription.isAvailable(locales[0]!)) return null;
51:   return { prepare: (options) => prepareVoiceTranscription(locales, options) };
52: }
53: 
54: async function prepareVoiceTranscription(
55:   locales: readonly string[],
56:   { signal }: VoiceTranscriptionOptions,
57: ): Promise<PreparedVoiceTranscription> {
58:   throwIfVoiceTranscriptionAborted(signal);
59:   if (!AppleTranscription.isAvailable(locales[0]!)) {
60:     throw new VoiceTranscriptionError({
61:       code: "unavailable",
62:       message: "Voice transcription requires a supported device with iOS 26 or later.",
63:     });
64:   }
65: 
66:   let locale = locales[0]!;
67:   const model = prepareLocales(locales, signal).then((supported) => {
68:     locale = supported;
69:   });
70:   // Recorder setup can fail before either consumer observes the model.
71:   void model.catch(() => {});
72: 
73:   async function ready(signal: AbortSignal) {
74:     throwIfVoiceTranscriptionAborted(signal);
75:     const cancelled = Promise.withResolvers<void>();
76:     const cancel = () => cancelled.resolve();
77:     signal.addEventListener("abort", cancel, { once: true });
78:     try {
79:       await Promise.race([model, cancelled.promise]);
80:       throwIfVoiceTranscriptionAborted(signal);
81:       return locale;
82:     } finally {
83:       signal.removeEventListener("abort", cancel);
84:     }
85:   }
86:   return {
87:     get locale() {
88:       return locale;
89:     },
90:     start: async (_uri, { signal }) => {
91:       await ready(signal);
92:       return null;
93:     },
94:     transcribe: async (uri, options) =>
95:       transcribeVoiceRecording(uri, await ready(options.signal), options),
96:   };
97: }
98: 
99: async function prepareLocales(locales: readonly string[], signal: AbortSignal): Promise<string> {
100:   throwIfVoiceTranscriptionAborted(signal);
101:   let unsupported: VoiceTranscriptionError | undefined;
102:   for (const locale of locales) {
103:     try {
104:       return await prepareLocale(l
… (1826 more characters in traces.json.gz)
```

**shell** (completed)

```sh
git show main:apps/mobile/src/native/voiceTranscription.ios.ts | head -80; fd -t f -i "AppleTranscription" node_modules/@react-native-ai/apple 2>/dev/null | head; ls node_modules/@react-native-ai/apple 2>/dev/null
```

Output:

```
import * as Schema from "effect/Schema";
import AppleTranscription from "@react-native-ai/apple/src/NativeAppleTranscription";
import { File } from "expo-file-system";

import {
  VoiceTranscriptionError,
  throwIfVoiceTranscriptionAborted,
  type PreparedVoiceTranscription,
  type VoiceTranscriber,
  type VoiceTranscriptionOptions,
} from "@t3tools/client-runtime/voice-input";

const isVoiceTranscriptionError = Schema.is(VoiceTranscriptionError);

function getDeviceLocale(): string {
  return Intl.DateTimeFormat().resolvedOptions().locale;
}

function wrapError(
  code: "preparation-failed" | "transcription-failed",
  message: string,
  cause: unknown,
): VoiceTranscriptionError {
  if (isVoiceTranscriptionError(cause)) {
    return cause;
  }

  return new VoiceTranscriptionError({ code, message, cause });
}

function getNativeErrorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null || !("code" in error)) {
    return undefined;
  }

  return typeof error.code === "string" ? error.code : undefined;
}

export async function getLocalVoiceTranscriber(): Promise<VoiceTranscriber | null> {
  const locale = getDeviceLocale();
  if (!AppleTranscription.isAvailable(locale)) return null;
  return { prepare: (options) => prepareVoiceTranscription(locale, options) };
}

async function prepareVoiceTranscription(
  locale: string,
  { signal }: VoiceTranscriptionOptions,
): Promise<PreparedVoiceTranscription> {
  throwIfVoiceTranscriptionAborted(signal);
  if (!AppleTranscription.isAvailable(locale)) {
    throw new VoiceTranscriptionError({
      code: "unavailable",
      message: "Voice transcription requires a supported device with iOS 26 or later.",
    });
  }

  try {
    const supportedLocale = await AppleTranscription.prepare(locale);
    throwIfVoiceTranscriptionAborted(signal);
    return {
      locale: supportedLocale,
      transcribe: (uri, options) => transcribeVoiceRecording(uri, supportedLocale, options),
    };
  } catch (error) {
    throwIfVoiceTranscriptionAborted(signal);
    if (getNativeErrorCode(error) === "AppleTranscriptionUnsupportedLocale") {
      throw new VoiceTranscriptionError({
        code: "unsupported-locale",
        message: "Voice transcription does not support this device language.",
        cause: error,
      });
    }

    throw wrapError(
      "preparation-failed",
      "Voice transcription could not prepare this language.",
      error,
    );
  }
}
Exited with code 1
```

## Turn 2

**shell** (completed)

```sh
find . -path ./node_modules/.pnpm -prune -o -name "*AppleTranscription*" -print 2>/dev/null | grep -v "^./.repos" | head; find node_modules/.pnpm -maxdepth 1 -name "*react-native-ai+apple*" 2>/dev/null
```

Output:

```
node_modules/.pnpm/@react-native-ai+apple@0.12.0_patch_hash=2d09870c2848d185cb05b53ed823a46e12dba519324d8d_8402b6ab561fb9b4fe0817adb20df097

```

## Turn 3

**shell** (completed)

```sh
D=$(ls -d node_modules/.pnpm/@react-native-ai+apple@0.12.0_patch*/node_modules/@react-native-ai/apple); grep -rn "downloading\|assetInstallationRequest\|supportedLocale\|func prepare\|UnsupportedLocale" $D/ios | head -40
```

Output:

```
node_modules/.pnpm/@react-native-ai+apple@0.12.0_patch_hash=2d09870c2848d185cb05b53ed823a46e12dba519324d8d_8402b6ab561fb9b4fe0817adb20df097/node_modules/@react-native-ai/apple/ios/embeddings/AppleEmbeddingsImpl.swift:45:  public func prepare(_ language: String, resolve: @escaping (Any?) -> Void, reject: @escaping (String, String, Error?) -> Void) {
node_modules/.pnpm/@react-native-ai+apple@0.12.0_patch_hash=2d09870c2848d185cb05b53ed823a46e12dba519324d8d_8402b6ab561fb9b4fe0817adb20df097/node_modules/@react-native-ai/apple/ios/transcription/AppleTranscriptionImpl.swift:42:  public func prepare(_ language: String, resolve: @escaping (Any?) -> Void, reject: @escaping (String, String, Error?) -> Void) {
node_modules/.pnpm/@react-native-ai+apple@0.12.0_patch_hash=2d09870c2848d185cb05b53ed823a46e12dba519324d8d_8402b6ab561fb9b4fe0817adb20df097/node_modules/@react-native-ai/apple/ios/transcription/AppleTranscriptionImpl.swift:48:          guard let supportedLocale = await SpeechTranscriber.supportedLocale(equivalentTo: locale) else {
node_modules/.pnpm/@react-native-ai+apple@0.12.0_patch_hash=2d09870c2848d185cb05b53ed823a46e12dba519324d8d_8402b6ab561fb9b4fe0817adb20df097/node_modules/@react-native-ai/apple/ios/transcription/AppleTranscriptionImpl.swift:49:            reject("AppleTranscriptionUnsupportedLocale", "Locale not supported: \(language)", nil)
node_modules/.pnpm/@react-native-ai+apple@0.12.0_patch_hash=2d09870c2848d185cb05b53ed823a46e12dba519324d8d_8402b6ab561fb9b4fe0817adb20df097/node_modules/@react-native-ai/apple/ios/transcription/AppleTranscriptionImpl.swift:53:          let transcriber = createTranscriber(for: supportedLocale)
node_modules/.pnpm/@react-native-ai+apple@0.12.0_patch_hash=2d09870c2848d185cb05b53ed823a46e12dba519324d8d_8402b6ab561fb9b4fe0817adb20df097/node_modules/@react-native-ai/apple/ios/transcription/AppleTranscriptionImpl.swift:59:            resolve(supportedLocale.identifier)
node_modules/.pnpm/@react-native-ai+apple@0.12.0_patch_hash=2d09870c2848d185cb05b53ed823a46e12dba519324d8d_8402b6ab561fb9b4fe0817adb20df097/node_modules/@react-native-ai/apple/ios/transcription/AppleTranscriptionImpl.swift:60:          case .supported, .downloading:
node_modules/.pnpm/@react-native-ai+apple@0.12.0_patch_hash=2d09870c2848d185cb05b53ed823a46e12dba519324d8d_8402b6ab561fb9b4fe0817adb20df097/node_modules/@react-native-ai/apple/ios/transcription/AppleTranscriptionImpl.swift:61:            if let request = try await AssetInventory.assetInstallationRequest(supporting: [transcriber]) {
node_modules/.pnpm/@react-native-ai+apple@0.12.0_patch_hash=2d09870c2848d185cb05b53ed823a46e12dba519324d8d_8402b6ab561fb9b4fe0817adb20df097/node_modules/@react-native-ai/apple/ios/transcription/AppleTranscriptionImpl.swift:64:            resolve(supportedLocale.identifier)
node_modules/.pnpm/@react-native-ai+apple@0.12.0_patch_hash=2d09870c2848d185cb05b53ed823a46e12dba519324d8d_8402b6ab561fb9b4fe0817adb20df097/node_modules/@react-native-ai/apple/ios/transcription/AppleTranscriptionImpl.swift:66:            reject("AppleTranscriptionUnsupportedLocale", "Assets not supported for locale: \(supportedLocale.identifier)", nil)

```

## Turn 4

**shell** (completed)

```sh
git diff main...HEAD --stat; grep -n "prepare\|\.start(\|liveTranscription\|phase: \"preparing\"\|cancel()" packages/client-runtime/src/voice-input/controller.ts | head -60
```

Output:

```
 .../src/native/voiceTranscription.android.test.ts  |   4 +-
 .../src/native/voiceTranscription.ios.test.ts      | 200 ++++++++++++++++++++-
 apps/mobile/src/native/voiceTranscription.ios.ts   |  78 ++++++--
 docs/user/composer.md                              |   7 +-
 .../src/voice-input/controller.test.ts             |  23 +++
 .../client-runtime/src/voice-input/controller.ts   |  46 ++---
 .../src/voice-input/transcription.ts               |   7 +-
 7 files changed, 318 insertions(+), 47 deletions(-)
65:  prepareToRecordAsync(signal?: AbortSignal): Promise<void>;
221:    : "Could not prepare voice transcription.";
239:  private liveTranscription: Promise<{ text: string | null } | { error: unknown }> | null = null;
271:    this.setState({ phase: "preparing", error: null, errorAction: null });
321:          transcriber.prepare({ signal: abortController.signal }),
332:      await this.dependencies.recorder.prepareToRecordAsync(abortController.signal);
346:        this.liveTranscription = runTranscriptionOperation(() =>
384:  cancel(): void {
456:    this.cancel();
464:        this.cancel();
507:        const live = this.liveTranscription ? await this.liveTranscription : null;
520:            !this.liveTranscription &&
622:    await this.liveTranscription;
623:    this.liveTranscription = null;

```

## Turn 5

**read** (completed)

```json
{
  "path": "packages/client-runtime/src/voice-input/controller.ts",
  "offset": 260,
  "limit": 180
}
```

Output:

```
Read file packages/client-runtime/src/voice-input/controller.ts, lines 260-439
260:   }
261: 
262:   async start(): Promise<void> {
263:     if (this.state.phase !== "idle" && this.state.phase !== "error") return;
264:     const initiatingDraft = this.dependencies.readDraft();
265:     if (!initiatingDraft) {
266:       this.setError("This draft is no longer available.", "retry");
267:       return;
268:     }
269:     let sessionToken: VoiceInputSession | null = null;
270:     const operationToken = ++this.operationToken;
271:     this.setState({ phase: "preparing", error: null, errorAction: null });
272: 
273:     try {
274:       for (
275:         let previousSession = activeSession;
276:         previousSession?.abandoned;
277:         previousSession = activeSession
278:       ) {
279:         await previousSession.released;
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
351:             if (this.isCurrent(opera
… (3279 more characters in traces.json.gz)
```

## Turn 6

**shell** (completed)

```sh
grep -n "function runTranscriptionOperation\|invalidateOperation()\s*{\|private invalidateOperation\|abandoned\|released" -A6 packages/client-runtime/src/voice-input/controller.ts | head -90
```

Output:

```
167:  abandoned: boolean;
168:  readonly released: Promise<void>;
169-  readonly release: () => void;
170-};
171-
172-let activeSession: VoiceInputSession | null = null;
173-let activeTranscriptionOperation: Promise<unknown> | null = null;
174-
--
178:  const released = new Promise<void>((resolve) => {
179-    release = resolve;
180-  });
181:  const token = { abandoned: false, released, release };
182-  activeSession = token;
183-  return token;
184-}
185-
186-function releaseSession(token: VoiceInputSession | null): void {
187-  if (token && activeSession === token) {
--
193:async function runTranscriptionOperation<T>(operation: () => Promise<T>): Promise<T> {
194-  if (activeTranscriptionOperation) {
195-    throw new Error("voice-operation-busy");
196-  }
197-
198-  const promise = operation();
199-  activeTranscriptionOperation = promise;
--
276:        previousSession?.abandoned;
277-        previousSession = activeSession
278-      ) {
279:        await previousSession.released;
280-        if (!this.isCurrent(operationToken)) return;
281-      }
282-      sessionToken = acquireSession();
283-      if (!sessionToken) {
284-        this.setError("Another voice recording is already active.", "retry");
285-        return;
--
659:  private invalidateOperation(): void {
660-    this.operationToken += 1;
661:    if (this.sessionToken) this.sessionToken.abandoned = true;
662-    this.transcriptionAbortController?.abort();
663-    this.postProcessingAbortController?.abort();
664-  }
665-
666-  private isCurrent(operationToken: number): boolean {
667-    return operationToken === this.operationToken;

```

## Turn 7

**read** (completed)

```json
{
  "path": "packages/client-runtime/src/voice-input/controller.ts",
  "offset": 186,
  "limit": 30
}
```

Output:

```
Read file packages/client-runtime/src/voice-input/controller.ts, lines 186-215
186: function releaseSession(token: VoiceInputSession | null): void {
187:   if (token && activeSession === token) {
188:     activeSession = null;
189:     token.release();
190:   }
191: }
192: 
193: async function runTranscriptionOperation<T>(operation: () => Promise<T>): Promise<T> {
194:   if (activeTranscriptionOperation) {
195:     throw new Error("voice-operation-busy");
196:   }
197: 
198:   const promise = operation();
199:   activeTranscriptionOperation = promise;
200:   try {
201:     return await promise;
202:   } finally {
203:     if (activeTranscriptionOperation === promise) activeTranscriptionOperation = null;
204:   }
205: }
206: 
207: function errorCode(error: unknown): string | null {
208:   if (typeof error !== "object" || error === null || !("code" in error)) return null;
209:   return typeof error.code === "string" ? error.code : null;
210: }
211: 
212: function preparationErrorMessage(error: unknown): string {
213:   if (error instanceof Error && error.message === "voice-operation-busy") {
214:     return "Voice transcription is still finishing. Try again shortly.";
215:   }
[Output truncated. Continue reading with offset: 216]
```

## Turn 8

**shell** (completed)

```sh
D=$(ls -d node_modules/.pnpm/@react-native-ai+apple@0.12.0_patch*/node_modules/@react-native-ai/apple); sed -n 30,140p $D/ios/transcription/AppleTranscriptionImpl.swift
```

Output:

```
    )
  }
  @objc
  public func isAvailable(_ language: String) -> Bool {
    if #available(iOS 26, *) {
      return SpeechTranscriber.isAvailable
    } else {
      return false
    }
  }

  @objc
  public func prepare(_ language: String, resolve: @escaping (Any?) -> Void, reject: @escaping (String, String, Error?) -> Void) {
    if #available(iOS 26, *) {
      Task {
        do {
          let locale = Locale(identifier: language)
          
          guard let supportedLocale = await SpeechTranscriber.supportedLocale(equivalentTo: locale) else {
            reject("AppleTranscriptionUnsupportedLocale", "Locale not supported: \(language)", nil)
            return
          }
          
          let transcriber = createTranscriber(for: supportedLocale)
          
          let status = await AssetInventory.status(forModules: [transcriber])
          
          switch status {
          case .installed:
            resolve(supportedLocale.identifier)
          case .supported, .downloading:
            if let request = try await AssetInventory.assetInstallationRequest(supporting: [transcriber]) {
              try await request.downloadAndInstall()
            }
            resolve(supportedLocale.identifier)
          case .unsupported:
            reject("AppleTranscriptionUnsupportedLocale", "Assets not supported for locale: \(supportedLocale.identifier)", nil)
          @unknown default:
            reject ("AppleTranscription", "Unknown asset inventory status", nil)
          }
        } catch {
          reject("AppleTranscription", "Failed to prepare assets: \(error.localizedDescription)", error)
        }
      }
    } else {
      reject("AppleTranscription", "Not available on this platform", nil)
    }
  }

  @objc
  public func transcribe(_ audioData: Data, language: String, resolve: @escaping ([String: Any]) -> Void, reject: @escaping (String, String, Error?) -> Void) {
    if #available(iOS 26, *) {
      let tempDirectory = FileManager.default.temporaryDirectory
      let fileName = UUID().uuidString
      let fileURL = tempDirectory.appendingPathComponent(fileName)
      
      do {
        try audioData.write(to: fileURL)
        
        let audioFile: AVAudioFile
        do {
          audioFile = try AVAudioFile(forReading: fileURL)
        } catch {
          try? FileManager.default.removeItem(at: fileURL)
          reject("AppleTranscription", "Invalid audio data", error)
          return
        }
        
        Task {
          defer {
            try? FileManager.default.removeItem(at: fileURL)
          }

          do {
            let transcriber = createTranscriber(for: Locale(identifier: language))
            
            let analyzer = SpeechAnalyzer(modules: [transcriber])

            let collectorTask = Task { () throws -> [CollectedSegment] in
              var segments: [CollectedSegment] = []

              for try await result in transcriber.results {
                if result.isFinal {
                  segments.append(
                    CollectedSegment(
                      text: String(result.text.characters),
                      startSecond: CMTimeGetSeconds(result.range.start),
                      endSecond: CMTimeGetSeconds(CMTimeRangeGetEnd(result.range))
                    )
                  )
                }
              }

              return segments
            }

            do {
              let lastSampleTime = try await analyzer.analyzeSequence(from: audioFile)

              if let lastSampleTime {
                try await analyzer.finalizeAndFinish(through: lastSampleTime)
              } else {
                await analyzer.cancelAndFinishNow()
              }

              let segments: [[String: Any]] = try await collectorTask.value.map { segment in
                [
                  "text": segment.text,
                  "startSecond": segment.startSecond,
                  "endSecond": segment.endSecond
                ]

```

## Turn 9

**shell** (completed)

```sh
grep -n '"bo"\|"wuu"\|"nan"\|"dz"' apps/server/src/speech/catalog.json | head; rg -n "effectiveSpeechLanguage" --type ts -l | head; rg -n "resolveTranscriptCommit\(" --type ts | grep -v test | head
```

Output:

```
194:        "bo",
1163:        "bo",
1365:        "bo",
1591:        "bo",
2353:        "bo",
2574:        "bo",
2776:        "bo",
3016:        "bo",
packages/shared/src/speech.ts
apps/mobile/src/features/voice-input/voiceDestination.ts
apps/server/src/speech/SpeechService.ts
apps/server/src/speech/model.ts
apps/server/src/speech/SpeechService.test.ts
apps/server/src/speech/model.test.ts
apps/web/src/speech/browserVoiceInput.ts
apps/web/src/components/settings/SpeechLanguageSelect.tsx
packages/client-runtime/src/voice-input/controller.ts:112:export function resolveTranscriptCommit(
packages/client-runtime/src/voice-input/controller.ts:570:      const result = resolveTranscriptCommit(

```

## Turn 10

**shell** (completed)

```sh
grep -n "effectiveSpeechLanguage" -A15 packages/shared/src/speech.ts | head -40; grep -n "locale" packages/client-runtime/src/voice-input/controller.ts | sed -n 1,30p; sed -n 560,580p packages/client-runtime/src/voice-input/controller.ts
```

Output:

```
12:export function effectiveSpeechLanguage(
13-  model: { readonly languages: readonly string[]; readonly supportsLanguageDetection: boolean },
14-  intent: string,
15-): string {
16-  if (model.languages.length === 1) return model.languages[0]!;
17-  if (intent !== "auto" && model.languages.includes(intent)) return intent;
18-  if (model.supportsLanguageDetection) return "auto";
19-  return model.languages.find((language) => language === "en") ?? model.languages[0] ?? "auto";
20-}
21-
22-const vocabularyKey = (value: string) => value.trim().normalize("NFC").toLocaleLowerCase();
23-
24-/**
25- * Project spellings win over personal ones. Hint terms, such as the project name or the
26- * correction cue, come first so the 100-entry wire limit cannot drop them.
27- */
116:  locale: string,
133:  const language = locale.split(/[-_]/)[0]!.toLowerCase();
216:  if (errorCode(error) === "unsupported-locale") {
574:        transcription.locale,
            ),
          ]);
        } catch (error) {
          if (!this.skipPostProcessingRequested) {
            this.dependencies.onPostProcessingError?.(error);
          }
        }
        if (!this.isCurrent(operationToken)) return;
      }

      const result = resolveTranscriptCommit(
        capturedDraft,
        this.dependencies.readDraft(),
        transcript,
        transcription.locale,
      );
      if (result.kind === "stale") {
        this.setError(
          "The draft changed while voice input was running. The transcript was not added.",
          "retry",
        );

```

## Turn 11

I checked all five candidates against the code, including Apple's native transcription code bundled at `node_modules/.pnpm/@react-native-ai+apple@0.12.0_patch*/…/ios/transcription/AppleTranscriptionImpl.swift`.

- **#5 and #8 — plausible; #8 is the same defect as #5.** The overlap itself is real and new with this PR. Whether it actually breaks transcription depends on Apple's behaviour, which the code can't show.
- **#6 — plausible.** The fallback loop really does skip to a different language after an "unsupported" answer. Whether Apple calls a regional variant like `en-SE` unsupported can't be checked from here.
- **#7 — refuted.** Not falling back after a download failure is deliberate: a new test asserts it.
- **#9 — confirmed.** Tibetan (`bo`) is in the server's speech catalog but missing from the new list of languages written without spaces, so dictation now inserts stray spaces between Tibetan syllables.

```json
{"verdicts": [{"candidate": 5, "verdict": "plausible", "file": "apps/mobile/src/native/voiceTranscription.ios.ts", "line": 67, "title": "Cancel-then-retry now starts a second native prepare while the first model download is still running", "body": "On main, `prepareVoiceTranscription` awaited `AppleTranscription.prepare` inside `runTranscriptionOperation`. That kept `activeTranscriptionOperation` set and the abandoned session unreleased until the native call settled. A restart after cancelling during preparation therefore waited (`await previousSession.released`) or got 'voice-operation-busy', so two native prepares never overlapped. Now `const model = prepareLocales(locales, signal).then(...)` runs detached and `prepare` returns at once. `start` only does `await Promise.race([model, cancelled.promise])`, so on cancel the operation and session are released right away while the first native `prepare` (and `downloadAndInstall`) keeps running. A new start immediately calls `AppleTranscription.prepare` again. The native code then sees `.downloading` and does `if let request = try await AssetInventory.assetInstallationRequest(supporting: [transcriber]) { try await request.downloadAndInstall() }; resolve(supportedLocale.identifier)`. If Apple returns nil for an in-flight download, the second prepare resolves before the model is installed and the second recording's `transcribe` fails.", "reason": "The PR newly enables overlapping native prepares. Whether `assetInstallationRequest` returns nil while a download is in progress is Apple behaviour; a device test (cancel during the first download, then record again) would confirm it."}, {"candidate": 8, "verdict": "plausible", "same_as": 5, "reason": "Same defect as #5: a second native prepare overlaps the cancelled first download and may resolve before the assets are installed."}, {"candidate": 6, "verdict": "plausible", "file": "apps/mobile/src/native/voiceTranscription.ios.ts", "line": 106, "title": "An unsupported regional variant of the primary language falls through to a different language's model", "body": "`prepareLocales` moves on to the next entry whenever the error is `unsupported-locale`: `if (!isVoiceTranscriptionError(error) || error.code !== \"unsupported-locale\") throw error;`. Natively, that code is raised when `SpeechTranscriber.supportedLocale(equivalentTo: locale)` returns nil. With AppleLanguages = [\"en-SE\", \"sv-SE\"], if Apple does not map en-SE to a supported English locale, the loop prepares sv-SE and English speech is transcribed with the Swedish model. The appended app locale comes last and would normally be en-SE too. On main, the single device locale produced an 'unsupported' error instead of a wrong-language transcript.", "reason": "Depends on Apple's equivalence mapping for region variants such as en-SE, which the code can't show. Checking `supportedLocale(equivalentTo:)` on an iOS 26 device would confirm it."}, {"candidate": 7, "verdict": "refuted", "reason": "Deliberate. The PR adds `it.each([\"cancellation\", \"a model failure\"])(\"does not fall back to another language after %s\", ...)`, which asserts that a non-`unsupported-locale` preparation failure stops at the first language (`toEqual([\"ko-KR\"])`). The guard is `if (!isVoiceTranscriptionError(error) || error.code !== \"unsupported-locale\") throw error;`."}, {"candidate": 9, "verdict": "confirmed", "file": "packages/client-runtime/src/voice-input/controller.ts", "line": 110, "title": "Automatic word spacing is now applied to Tibetan and other spaceless languages missing from WORD_SPACELESS_LANGUAGES", "body": "Trigger: an environment transcriber with speech language 'bo' (Tibetan, listed in apps/server/src/speech/catalog.json; `effectiveSpeechLanguage` returns it when it is the user's choice), dictating at a caret right after a Tibetan letter with nothing or whitespace to its right. Before the PR, only en/auto locales got spacing. Now `if (isEmptySelection && !WORD_SPACELESS_LANGUAGES.has(language))` applies, with `const WORD_SPACELESS_LANGUAGES = new Set([\"ja\", \"zh\", \"yue\", \"th\", \"lo\", \"km\", \"my\"]);`, which lacks 'bo'. The left edge `/(?:\\p{L}|\\p{M}|\\p{N}|...)$/u` matches the Tibetan letter, so a stray space is inserted between Tibetan syllables, which are not separated by spaces.", "reason": "The new allow-by-default spacing reaches a catalog language that the hard-coded spaceless set misses."}]}
```
