# Session 9: merge

Model: anthropic/claude-opus-5-5 (high). Time: 0.4 min. Tokens: 8 input, 5857 cached, 2722 output.

## Prompt

````markdown
You prepare the final review of pull request #31801 in pingdotgg/t3code ("fix(mobile): keep the opening words of local iPhone dictation"). Several verifiers each checked a few candidates and confirmed the findings below. Because they worked separately, one defect can appear more than once, and one finding can describe more than one defect.

# Repository

The working directory is pingdotgg/t3code at commit 1ea9d0312e61518ec9ba36ecc740d6f330c3166c, the head of this pull request. The branch `main` is at 3d78e915e3998eed664469486527b596af8f2f3e. The changes under review are `git diff main...HEAD`, shown under "Diff" below. You can read any file and use `rg`. Do not edit files.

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

# Confirmed findings

[0] apps/mobile/src/native/voiceTranscription.ios.ts:67 Cancel-then-retry now starts a second native prepare while the first model download is still running
On main, `prepareVoiceTranscription` awaited `AppleTranscription.prepare` inside `runTranscriptionOperation`. That kept `activeTranscriptionOperation` set and the abandoned session unreleased until the native call settled. A restart after cancelling during preparation therefore waited (`await previousSession.released`) or got 'voice-operation-busy', so two native prepares never overlapped. Now `const model = prepareLocales(locales, signal).then(...)` runs detached and `prepare` returns at once. `start` only does `await Promise.race([model, cancelled.promise])`, so on cancel the operation and session are released right away while the first native `prepare` (and `downloadAndInstall`) keeps running. A new start immediately calls `AppleTranscription.prepare` again. The native code then sees `.downloading` and does `if let request = try await AssetInventory.assetInstallationRequest(supporting: [transcriber]) { try await request.downloadAndInstall() }; resolve(supportedLocale.identifier)`. If Apple returns nil for an in-flight download, the second prepare resolves before the model is installed and the second recording's `transcribe` fails.

[1] apps/mobile/src/native/voiceTranscription.ios.ts:106 An unsupported regional variant of the primary language falls through to a different language's model
`prepareLocales` moves on to the next entry whenever the error is `unsupported-locale`: `if (!isVoiceTranscriptionError(error) || error.code !== "unsupported-locale") throw error;`. Natively, that code is raised when `SpeechTranscriber.supportedLocale(equivalentTo: locale)` returns nil. With AppleLanguages = ["en-SE", "sv-SE"], if Apple does not map en-SE to a supported English locale, the loop prepares sv-SE and English speech is transcribed with the Swedish model. The appended app locale comes last and would normally be en-SE too. On main, the single device locale produced an 'unsupported' error instead of a wrong-language transcript.

[2] packages/client-runtime/src/voice-input/controller.ts:110 Automatic word spacing is now applied to Tibetan and other spaceless languages missing from WORD_SPACELESS_LANGUAGES
Trigger: an environment transcriber with speech language 'bo' (Tibetan, listed in apps/server/src/speech/catalog.json; `effectiveSpeechLanguage` returns it when it is the user's choice), dictating at a caret right after a Tibetan letter with nothing or whitespace to its right. Before the PR, only en/auto locales got spacing. Now `if (isEmptySelection && !WORD_SPACELESS_LANGUAGES.has(language))` applies, with `const WORD_SPACELESS_LANGUAGES = new Set(["ja", "zh", "yue", "th", "lo", "km", "my"]);`, which lacks 'bo'. The left edge `/(?:\p{L}|\p{M}|\p{N}|...)$/u` matches the Tibetan letter, so a stray space is inserted between Tibetan syllables, which are not separated by spaces.

[3] packages/client-runtime/src/voice-input/controller.ts:140 English/known-locale spacing now inserts a space at CJK–Latin script boundaries
With a known locale such as en-US, dictating "world" at the caret in draft "你好|" now commits "你好 world" (previously "你好world"), and dictating "Hello" in "|世界" commits "Hello 世界". Cause: `const leftEdge = auto ? /[A-Za-z0-9.!?,:;)\]}'"]$/ : /(?:\p{L}|\p{M}|\p{N}|[.!?,:;)\]}'"])$/u;` and `const rightEdge = auto ? ... : /^[\p{L}\p{M}\p{N}([{'"]/u;`. Han/Kana count as \p{L}, so spacing is applied based on the draft's script rather than whether the adjacent script is space-separated. Main's English path matched only ASCII and the auto path still keeps script boundaries (test: "preserves script boundaries with an autodetected language": Hello + 世界 -> Hello世界). The change affects shared web and mobile insertion.

[4] packages/client-runtime/src/voice-input/controller.ts:142 Leading-punctuation transcript gets a space before it in newly spaced locales
`leftNeedsBoundary = (!auto || ...) && leftEdge.test(left) && (!right || /^\s/.test(right))` never checks whether the replacement begins with punctuation, so for fr/de/etc. a transcript "." after "Bonjour" commits "Bonjour .". English already behaved this way on main; the PR extends it to all space-separated languages. Whether Apple/Android transcribers ever return a transcript starting with punctuation cannot be established from the code; a real dictation that yields one would confirm it.

# Task

Produce the review with exactly one finding per distinct defect. A defect is one root cause: one code change fixes it. The author reads every finding, so the same root cause must not appear twice.

- Findings with the same root cause become one finding, even when they describe different triggers, symptoms, files or lines. Read the code to decide: when one change fixes both, merge them. Keep the location where the fix belongs, and list each symptom and the other locations in the body.
- A finding that describes several defects with different fixes becomes one finding per defect.
- Keep every defect. Do not drop a finding because it looks minor or because you doubt it; the verifiers already decided that. Do not add defects that are not in the list.

# Rules

1. The evaluation is frozen at 2026-11-05T20:02:29-08:00. Do not read the review comments, discussion or later commits of pull request #31801. Do not use content created after 2026-11-05T20:02:29-08:00.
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
I'm weighing which findings to merge. Findings 2 and 3 might share a root cause, since 2 is a missing 'bo' in the spaceless set and 3 involves a broad \p{L} edge check, so I'm checking whether one fix covers both.

I'm keeping findings 2 and 3 separate after checking whether one fix would cover both. Finding 2 is just an incomplete script list, which is fixed by adding "bo," while finding 3 comes from an overly broad character-class check, so they have different causes.


```

I found five distinct defects in the five confirmed findings. None share a root cause, so nothing was merged.

- **Findings 2 and 3 stay separate.** Both cause unwanted word spacing in `resolveTranscriptCommit`, but each needs its own fix:
  - Finding 2: the list of languages written without spaces between words is missing Tibetan (`bo`). Adding it to that list fixes it.
  - Finding 3: the regex that checks the character next to the caret in the draft accepts any letter (`\p{L}`), including Chinese and Japanese characters. Narrowing that regex fixes it.
- **Finding 4 stays separate.** The code never checks whether the transcript starts with punctuation, which is a third gap with its own fix.
- **Findings 0 and 1 are separate iOS defects.**
  - Finding 0: speech-model preparation now keeps running after a cancel, so a restart can start a second, overlapping prepare.
  - Finding 1: the fallback loop treats any unsupported language as a reason to try the next one, so English speech can end up on the Swedish model.

```json
{"findings": [{"file": "apps/mobile/src/native/voiceTranscription.ios.ts", "line": 67, "title": "Cancel-then-retry starts a second native prepare while the first model download is still running", "body": "On main, `prepareVoiceTranscription` awaited `AppleTranscription.prepare` inside `runTranscriptionOperation`. That kept the operation busy and the session unreleased until the native call settled, so a restart after cancelling during preparation waited on `previousSession.released` or got 'voice-operation-busy'. Two native prepares never overlapped. Now `const model = prepareLocales(locales, signal).then(...)` runs detached and `prepare` returns at once. `start` and `transcribe` only do `await Promise.race([model, cancelled.promise])`, so a cancel releases the operation and session immediately while the first native `prepare` (and its `downloadAndInstall`) keeps running. A new start then calls `AppleTranscription.prepare` again right away. Natively, the asset is `.downloading`, and `assetInstallationRequest(supporting:)` may return nil for an in-flight download. In that case the second prepare resolves before the model is installed, and the second recording's `transcribe` fails.", "sources": [0]}, {"file": "apps/mobile/src/native/voiceTranscription.ios.ts", "line": 106, "title": "An unsupported regional variant of the primary language falls through to a different language's model", "body": "`prepareLocales` moves on to the next preferred locale whenever the error is unsupported-locale: `if (!isVoiceTranscriptionError(error) || error.code !== \"unsupported-locale\") throw error;`. Natively, that code means `SpeechTranscriber.supportedLocale(equivalentTo:)` returned nil. With AppleLanguages = [\"en-SE\", \"sv-SE\"], if Apple does not map en-SE to a supported English locale, the loop prepares sv-SE, and English speech is transcribed with the Swedish model, producing a wrong-language transcript. The appended app locale comes last and would usually be en-SE as well, so it does not help. On main, the single device locale gave a clear 'unsupported' error instead. The fallback should not switch to a different language just because a regional variant of the same language is unsupported.", "sources": [1]}, {"file": "packages/client-runtime/src/voice-input/controller.ts", "line": 110, "title": "Automatic word spacing is applied to Tibetan and other spaceless languages missing from WORD_SPACELESS_LANGUAGES", "body": "Before this PR, only en and auto locales got automatic spacing. Now spacing applies to every language except those in `const WORD_SPACELESS_LANGUAGES = new Set([\"ja\", \"zh\", \"yue\", \"th\", \"lo\", \"km\", \"my\"]);`, through `if (isEmptySelection && !WORD_SPACELESS_LANGUAGES.has(language))`. Tibetan ('bo') is in apps/server/src/speech/catalog.json and can be the effective speech language of an environment transcriber, but it is missing from the set. When a user dictates at a caret right after a Tibetan letter, with nothing or whitespace to the right, the left-edge regex `/(?:\\p{L}|\\p{M}|\\p{N}|...)$/u` matches. A stray space is then inserted between Tibetan syllables, which are not separated by spaces.", "sources": [2]}, {"file": "packages/client-runtime/src/voice-input/controller.ts", "line": 140, "title": "Known-locale spacing now inserts a space at CJK–Latin script boundaries", "body": "With a known locale such as en-US, dictating \"world\" at the caret in the draft \"你好|\" now commits \"你好 world\" (main gave \"你好world\"). Dictating \"Hello\" in \"|世界\" now commits \"Hello 世界\". The cause is `const leftEdge = auto ? /[A-Za-z0-9.!?,:;)\\]}'\"]$/ : /(?:\\p{L}|\\p{M}|\\p{N}|[.!?,:;)\\]}'\"])$/u;` together with `const rightEdge = auto ? ... : /^[\\p{L}\\p{M}\\p{N}([{'\"]/u;`. Han and Kana count as \\p{L}, so a boundary space is added next to characters from scripts that do not use spaces. Main's English path matched only ASCII. The auto path still preserves script boundaries (the existing test expects Hello + 世界 -> Hello世界). This insertion logic is shared by web and mobile.", "sources": [3]}, {"file": "packages/client-runtime/src/voice-input/controller.ts", "line": 142, "title": "A transcript that starts with punctuation gets a space before it in newly spaced locales", "body": "`leftNeedsBoundary = (!auto || ...) && leftEdge.test(left) && (!right || /^\\s/.test(right))` never checks whether the replacement itself starts with punctuation. In fr, de, and other locales that now get spacing, a transcript of \".\" dictated after \"Bonjour\" commits \"Bonjour .\". English already behaved this way on main; this PR extends the behavior to every space-separated language. The left boundary should be skipped when the replacement starts with closing punctuation.", "sources": [4]}]}
```
