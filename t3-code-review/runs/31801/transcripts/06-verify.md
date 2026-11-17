# Session 6: verify

Model: anthropic/claude-opus-5-5 (high). Time: 1.3 min. Tokens: 24 input, 284116 cached, 7213 output.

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

[0] apps/mobile/src/native/voiceTranscription.ios.test.ts:224 The second preparation mock does not model an in-progress model download
The retry test makes the second `prepare` resolve immediately while the first request for the same language remains pending. The real native implementation consults the shared Apple asset inventory and may encounter `.downloading`, then await an installation request or resolve if no request is returned. Consequently this mock cannot establish what happens when the second recording stops during the first download, including whether transcription starts before the model is installed or waits for that download.

[1] apps/mobile/src/native/voiceTranscription.ios.test.ts:231 Wait for the cancelled native request before checking for a late commit
In the cancellation cases, the test resolves the first native preparation and immediately checks `dictation.commits`. Promise continuations run in later microtasks, so a regression that transcribes and commits after that resolution can still pass this assertion. The test needs to await the late continuation or another observable completion before asserting that the discarded clip never reaches the draft.

[2] apps/mobile/src/native/voiceTranscription.ios.test.ts:231 Wait for the cancelled native request before asserting no late commit
The cancellation cases resolve the first native preparation request and immediately assert that no text was committed. Promise continuations run after those synchronous assertions, so an implementation that incorrectly commits the cancelled clip when preparation eventually resolves can still pass this test. Await the relevant continuation or another deterministic completion signal before checking the draft.

[3] apps/mobile/src/native/voiceTranscription.ios.test.ts:231 The late-result assertion runs before the late result is handled
The cancellation cases resolve the first native preparation and immediately assert that no first-recording commit occurred, without yielding or awaiting the promise reactions caused by that resolution. A regression that commits in a continuation of the late native result can therefore occur after the assertion and after the test returns. The test needs to wait for the first request's continuation to settle before checking for a late commit.

[4] apps/mobile/src/native/voiceTranscription.ios.ts:24 The fallback locale is not necessarily the app language
When none of the preferred languages has a speech model, the documented fallback is the app's English language. `Intl.DateTimeFormat().resolvedOptions().locale` instead reflects the runtime's formatting locale, which can also be an unsupported device locale. In that configuration the list contains no English fallback and dictation fails even though English is available. The test explicitly mocks this value as `en-US`, so it does not exercise that configuration.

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
  "path": "apps/mobile/src/native/voiceTranscription.ios.test.ts",
  "offset": 200,
  "limit": 45
}
```

Output:

```
Read file apps/mobile/src/native/voiceTranscription.ios.test.ts, lines 200-244
200:     expect(dictation.commits).toEqual(["Hej världen."]);
201:     expect(dictation.deleted).toEqual(["file:///voice.m4a"]);
202:   });
203: 
204:   it.each(["cancel", "cancel after stop", "model failure", "model failure after stop"] as const)(
205:     "discards early audio without a late commit after %s",
206:     async (ending) => {
207:       const nativePrepare = Promise.withResolvers<string>();
208:       mocks.prepare.mockReturnValue(nativePrepare.promise);
209:       const dictation = createDictation();
210:       await dictation.controller.start();
211: 
212:       let finishing: Promise<void> | undefined;
213:       const cancelled = ending === "cancel" || ending === "cancel after stop";
214:       if (ending.endsWith("after stop")) finishing = dictation.controller.stop();
215:       if (cancelled) {
216:         dictation.controller.cancel();
217:       } else {
218:         nativePrepare.reject(Object.assign(new Error("download failed"), { code: "Network" }));
219:       }
220:       await finishing;
221:       await dictation.ended;
222: 
223:       const next = createDictation();
224:       mocks.prepare.mockResolvedValue("sv-SE");
225:       await next.controller.start();
226:       expect(next.controller.currentState.phase).toBe("recording");
227:       expect(dictation.deleted).toEqual(["file:///voice.m4a"]);
228:       expect(mocks.transcribe).not.toHaveBeenCalled();
229:       await next.controller.stop();
230:       expect(next.commits).toEqual(["Hej världen."]);
231:       nativePrepare.resolve("sv-SE");
232: 
233:       expect(dictation.commits).toEqual([]);
234:       expect(dictation.recorder.stop).toHaveBeenCalled();
235:       expect(dictation.controller.currentState).toMatchObject(
236:         cancelled
237:           ? { phase: "idle" }
238:           : { phase: "error", error: "Voice transcription could not prepare this language." },
239:       );
240:     },
241:   );
242: 
243:   it("does not start native transcription after cancellation during a file read", async () => {
244:     const enteredRead = Promise.withResolvers<void>();
[Output truncated. Continue reading with offset: 245]
```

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

## Turn 2

**grep** (completed)

```json
{
  "pattern": "CFBundleLocalizations|CFBundleAllowMixedLocalizations|CFBundleDevelopmentRegion|locales:",
  "path": "apps/mobile"
}
```

Output:

```
Found 2 matches
/work/apps/mobile/src/native/voiceTranscription.ios.ts:
  Line 55:   locales: readonly string[],

  Line 99: async function prepareLocales(locales: readonly string[], signal: AbortSignal): Promise<string> {

```

## Turn 3

**shell** (completed)

```sh
ls apps/mobile; ls node_modules/@react-native-ai/apple/ios 2>/dev/null | head; find node_modules/@react-native-ai/apple -name "*Transcription*" -not -path "*/node_modules/*/node_modules/*" 2>/dev/null | head; grep -rn "AllowMixedLocalizations" node_modules/expo-template-bare-minimum node_modules/react-native/template 2>/dev/null | head
```

Output:

```
app.config.test.ts
app.config.ts
assets
assets.d.ts
babel.config.js
Brewfile
clerk-theme.json
deps
detekt.yml
eas.json
fingerprint.config.js
generated-uniwind-default-theme-variables.json
generated-uniwind-theme-names.json
generated-uniwind-themes.css
global.css
index.ts
metro.config.js
modules
node_modules
package.json
plugins
README.md
scripts
src
tsconfig.json
uniwind-types.d.ts
vite.config.ts

```

## Turn 4

**shell** (completed)

```sh
grep -n -i "locale\|infoPlist\|Localiz" apps/mobile/app.config.ts | head -30; ls apps/mobile/node_modules/@react-native-ai 2>/dev/null; ls node_modules/.pnpm 2>/dev/null | grep -i "react-native-ai\|hermes" | head
```

Output:

```
264:    infoPlist: {
apple
@react-native-ai+apple@0.12.0_patch_hash=2d09870c2848d185cb05b53ed823a46e12dba519324d8d_8402b6ab561fb9b4fe0817adb20df097
babel-plugin-syntax-hermes-parser@0.36.1
hermes-compiler@260318099.0.4
hermes-estree@0.36.1
hermes-parser@0.36.1

```

## Turn 5

**shell** (completed)

```sh
sed -n 255,300p apps/mobile/app.config.ts; ls apps/mobile/node_modules/@react-native-ai/apple/ios; grep -rln "prepare" apps/mobile/node_modules/@react-native-ai/apple/ios | head
```

Output:

```
    appleTeamId: "ARK85ZXQ4Z",
    associatedDomains: [
      `applinks:${variant.relyingParty}`,
      `webcredentials:${variant.relyingParty}`,
      `applinks:${HOSTED_APP_HOST}`,
    ],
    entitlements: {
      "keychain-access-groups": [`$(AppIdentifierPrefix)${variant.iosBundleIdentifier}`],
    },
    infoPlist: {
      UISupportedInterfaceOrientations: [
        "UIInterfaceOrientationPortrait",
        "UIInterfaceOrientationLandscapeLeft",
        "UIInterfaceOrientationLandscapeRight",
      ],
      NSAppTransportSecurity: {
        NSAllowsArbitraryLoads: true,
      },
      NSLocalNetworkUsageDescription:
        "Allow T3 Code to connect to T3 Code servers on your local network or tailnet.",
      NSPhotoLibraryAddUsageDescription: "Allow T3 Code to save images to your photo library.",
      // System picture in picture needs background audio to start and survive outside the app.
      UIBackgroundModes: ["audio"],
      ITSAppUsesNonExemptEncryption: false,
      // Capture builds disable multitasking because iPadOS otherwise ignores orientation requests.
      ...(process.env.T3_SHOWCASE_CAPTURE_BUILD === "1"
        ? {
            "UISupportedInterfaceOrientations~ipad": [
              "UIInterfaceOrientationPortrait",
              "UIInterfaceOrientationPortraitUpsideDown",
              "UIInterfaceOrientationLandscapeLeft",
              "UIInterfaceOrientationLandscapeRight",
            ],
          }
        : {}),
    },
  },
  android: {
    icon: variant.assets.appIcon,
    package: variant.androidPackage,
    ...(repoEnv.T3CODE_ANDROID_GOOGLE_SERVICES_FILE
      ? { googleServicesFile: repoEnv.T3CODE_ANDROID_GOOGLE_SERVICES_FILE }
      : {}),
    adaptiveIcon: {
      backgroundColor: variant.assets.androidAdaptiveBackgroundColor,
      ...(variant.assets.androidAdaptiveBackgroundImage
AppleLLM.mm
AppleLLMError.swift
AppleLLMImpl.swift
embeddings
speech
transcription
utils
apps/mobile/node_modules/@react-native-ai/apple/ios/embeddings/AppleEmbeddingsImpl.swift
apps/mobile/node_modules/@react-native-ai/apple/ios/embeddings/AppleEmbeddings.mm
apps/mobile/node_modules/@react-native-ai/apple/ios/transcription/AppleTranscription.mm
apps/mobile/node_modules/@react-native-ai/apple/ios/transcription/AppleTranscriptionImpl.swift

```

## Turn 6

**shell** (completed)

```sh
cat apps/mobile/node_modules/@react-native-ai/apple/ios/transcription/AppleTranscriptionImpl.swift
```

Output:

```
//
//  AppleTranscriptionImpl.swift
//  AppleLLM
//
//  Created by Mike Grabowski on 01/08/2025.
//

import Foundation
import Speech
import AVFoundation
import UniformTypeIdentifiers

@objc
public class AppleTranscriptionImpl: NSObject {
  private struct CollectedSegment: Sendable {
    let text: String
    let startSecond: Double
    let endSecond: Double
  }
  
  @available(iOS 26, *)
  private func createTranscriber(for locale: Locale) -> SpeechTranscriber {
    let preset = SpeechTranscriber.Preset.timeIndexedTranscriptionWithAlternatives
    
    return SpeechTranscriber(
      locale: locale,
      transcriptionOptions: preset.transcriptionOptions,
      reportingOptions: preset.reportingOptions.subtracting([.alternativeTranscriptions]),
      attributeOptions: preset.attributeOptions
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
        
… (1654 more characters in traces.json.gz)
```

## Turn 7

**shell** (completed)

```sh
grep -rl "CFBundleAllowMixedLocalizations" node_modules/.pnpm/*/node_modules/@expo/prebuild-config node_modules/.pnpm/*/node_modules/@expo/config-plugins node_modules/.pnpm/expo-template* 2>/dev/null | head; ls node_modules/.pnpm | grep -i "template\|prebuild-config" | head
```

Output:

```
zsh:1: no matches found: node_modules/.pnpm/expo-template*
@babel+plugin-transform-template-literals@7.29.7_@babel+core@7.29.7_supports-color@8.1.1_
@babel+template@7.29.7
@expo+prebuild-config@58.0.14_supports-color@8.1.1_typescript@6.0.3

```

## Turn 8

**shell** (completed)

```sh
grep -rn "AllowMixedLocalizations\|CFBundleLocalizations\|DevelopmentRegion" node_modules/.pnpm/@expo+prebuild-config@58.0.14_supports-color@8.1.1_typescript@6.0.3/node_modules/@expo/ node_modules/.pnpm/*config-plugins*/node_modules/@expo/config-plugins/build 2>/dev/null | head; grep -rn "locales" apps/mobile/app.config.ts apps/mobile/package.json | head
```

Output:

```
node_modules/.pnpm/@expo+config-plugins@58.0.9_supports-color@8.1.1_typescript@6.0.3/node_modules/@expo/config-plugins/build/plugins/withIosBaseMods.js.map:1:{"version":3,"sources":["plugins/withIosBaseMods.ts"],"sourcesContent":[null],"names":["getIosModFileProviders","withIosBaseMods","readFile","writeFile","promises","getEntitlementsPlistTemplate","getInfoPlistTemplate","CFBundleDevelopmentRegion","CFBundleExecutable","CFBundleIdentifier","CFBundleName","CFBundlePackageType","CFBundleInfoDictionaryVersion","CFBundleSignature","LSMinimumSystemVersion","LSRequiresIPhoneOS","NSAppTransportSecurity","NSAllowsArbitraryLoads","NSExceptionDomains","localhost","NSExceptionAllowsInsecureHTTPLoads","UILaunchStoryboardName","UIRequiredDeviceCapabilities","UIViewControllerBasedStatusBarAppearance","UIStatusBarStyle","CADisableMinimumFrameDurationOnPhone","defaultProviders","dangerous","provider","getFilePath","read","write","finalized","appDelegate","modRequest","projectRoot","Paths","getAppDelegateFilePath","filePath","getFileInfo","modResults","contents","expoPlist","isIntrospective","platformProjectRoot","projectName","supportingDirectory","path","join","resolve","introspect","plist","parse","error","build","sortObject","xcodeproj","getPBXProjectPath","project","xcode","parseSync","writeSync","infoPlist","config","getPbxproj","infoPlistBuildProperty","getInfoPlistPathFromPbxproj","infoPlistPath","fileExists","addWarningIOS","getInfoPlistPath","ios","assert","entitlements","ensureApplicationTargetEntitlementsFileConfigured","Entitlements","getEntitlementsPath","ignoreExistingNativeFiles","fs","existsSync","podfile","getPodfilePath","podfileProperties","results","JsonFile","readAsync","writeAsync","providers","props","withGeneratedBaseMods","platform"],"mappings":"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
… (4524 more characters in traces.json.gz)
```

## Turn 9

I checked each candidate against `voiceTranscription.ios.ts`, the test file and the native Swift code in `@react-native-ai/apple`. None of the five is a defect this PR introduces: four are about how thorough the tests are, and one depends on runtime behaviour that isn't worse than before.

- **[0] Refuted.** The second `prepare` mock not imitating a download in progress is a test-fixture choice. The JS layer only awaits whatever `AppleTranscription.prepare` returns. The native quirk is real: on `.downloading` it can resolve before the download finishes. But it was there before this PR, which didn't touch that native code.
- **[1] Refuted.** The no-late-commit check runs right after `nativePrepare.resolve(...)` without waiting, so it's a weak check. That's a question of test strictness, not a code defect. In the code itself, nothing can commit late: cancelling aborts the signal, and a late native result only sets `locale` (`.then((supported) => { locale = supported; })`).
- **[2] and [3]** describe the same issue as [1].
- **[4] Refuted.** The fallback is `Intl.DateTimeFormat().resolvedOptions().locale`, the same value the old `getDeviceLocale()` used as the only locale. Adding preferred languages in front of it can't make that fallback worse. Whether the runtime ever returns a non-English locale for this English-only app depends on Hermes and iOS, and the code can't settle that. If it does, that locale is usually one of the preferred languages already tried, so dictation would have failed the same way before the PR.

```json
{"verdicts": [{"candidate": 0, "verdict": "refuted", "same_as": null, "reason": "Test fixture choice, not a code defect. The JS layer only awaits AppleTranscription.prepare. The native `.downloading` → resolve-without-waiting quirk (`if let request = try await AssetInventory.assetInstallationRequest(...) { ... } resolve(...)`) is pre-existing vendored native code that this PR does not change."}, {"candidate": 1, "verdict": "refuted", "same_as": null, "reason": "About how strict a test assertion is (checking `dictation.commits` right after `nativePrepare.resolve`), not a production defect. In the code, cancellation aborts the signal, and a late prepare result only runs `.then((supported) => { locale = supported; })`, so nothing can commit late."}, {"candidate": 2, "verdict": "refuted", "same_as": 1, "reason": "Same test-strictness point as candidate 1."}, {"candidate": 3, "verdict": "refuted", "same_as": 1, "reason": "Same test-strictness point as candidate 1."}, {"candidate": 4, "verdict": "refuted", "same_as": null, "reason": "`Intl.DateTimeFormat().resolvedOptions().locale` is the same value the old `getDeviceLocale()` used as the only locale. The PR only adds preferred languages ahead of it, so the fallback is no worse than before. Whether the runtime returns a non-English locale for this English-only app depends on Hermes/iOS and can't be shown from the code. If it does, that locale is usually one of the preferred languages already tried."}]}
```
