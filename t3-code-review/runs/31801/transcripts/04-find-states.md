# Session 4: find

Model: openai/gpt-6.1-terra (high). Time: 1.4 min. Tokens: 63057 input, 344064 cached, 2250 output.

## Prompt

````markdown
You are one of several reviewers of pull request #31801 in pingdotgg/t3code. Each reviewer has one job. Yours is below under "Your pass". Another reviewer verifies every candidate afterwards, so a wrong candidate costs nothing and a missed bug is the expensive mistake. Return every candidate with a nameable failure scenario, even when you are unsure.

# Pull request

fix(mobile): keep the opening words of local iPhone dictation

On the first on-device iPhone dictation in a language, T3 waited for Apple’s speech model before it started the microphone. Anything said during that wait was missing from the transcript, as reported in [#17888](https://github.com/pingdotgg/t3code/issues/17888).

The iPhone now records locally while Apple prepares. Stopping waits for the model and transcribes the saved clip. Cancelling stops capture, deletes the clip and releases the session even if Apple never responds. The next recording asks Apple about its own model; it can finish without waiting for the cancelled request. Web, Android and environment transcribers keep their existing recording order and consent checks.

Ported from @t3dotgg’s [#25808](https://github.com/pingdotgg/t3code/pull/25808). Controlled-promise tests hold Apple’s model pending through start and stop, and exercise failure and cancellation. They check that a discarded file is deleted and a second recording can transcribe **before** the first native request resolves. @jokaperes verified that the source branch kept the first word on an iPhone 17 in Brazilian Portuguese. The rebuilt head hasn’t been tested on a physical phone.

Verification across the three layers: all 63 focused iOS, Android and shared-controller tests passed. `check:changed` passed, including typechecking seven packages.

Device check: pick **This device**, choose a preferred language whose speech model isn’t installed, tap the mic and immediately say “one, two, three.” All three words should appear after stop. On another cold start, cancel during preparation and start again: only the second clip should reach the draft.

GPT 6 Astra · Codex in T3 Code


<!-- gc2-pull-create:dcc966907adebcd2c3750d1621a91f9ff34521221e7f9d42ec8fe62afeeaeff8 -->

# Repository

The working directory is pingdotgg/t3code at commit 1ea9d0312e61518ec9ba36ecc740d6f330c3166c, the head of this pull request. The branch `main` is at 3d78e915e3998eed664469486527b596af8f2f3e, where the pull request starts. The changes to review are `git diff main...HEAD`, shown under "Diff" below. You can read any file, run commands and tests, read the git history and use the web. GitHub and its mirrors are blocked. `rg` (ripgrep) is installed. Dependencies are installed: when a suspicion can be tested, write a few lines under `/tmp/hunt` or a small test beside the code and run it with the repository's test runner, then delete what you added.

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

The folder `.review-history/` has notes on the past of the changed files, from main before 2026-10-27: earlier fixes, the tests that they added, and earlier bot review comments with their outcome. Each note is at the path of its source file plus `.md`. `.review-history/INDEX.md` lists them. Before you finish with a changed file, read its note. Check if this change breaks an earlier fix again or makes the same mistake in new code. Use the test names as edge cases to check. A note is a lead, not a finding: report only what the current code shows.

# Your pass

For every condition the change adds or changes, enumerate the states its inputs can be in and check each: absent, empty, default, repeated, stale, unauthorized, disabled, concurrent, reordered, partially failed. Three principles need a direct question each time they apply. Attribution: when several operations run together and one result is handled afterwards, the handler must know which operation it came from; ask what each possible source does to the handling, and whether a less important failure can hide a more important result. Aggregation: when a value is computed from several items, every decision about those items must use it; a decision that reads one item while a combined value exists is a candidate. Lifetime: state that belongs to one lifetime must start fresh when the next begins; anything kept in a longer-lived scope than the thing it describes is a candidate. Shared or saved state gets one more question: what else reads or writes it, and when?

Go through every changed file before you answer. Do not stop after the first candidate. Test code, mocks and evaluation harnesses are in scope: a mock that behaves differently from the real implementation, or an assertion that cannot fail, is a bug.

# Rules

1. The evaluation is frozen at 2026-11-05T20:02:29-08:00, when this commit was pushed for review.
2. Do not read the review comments, discussion or later commits of pull request #31801, on GitHub or anywhere else.
3. Do not use content created after 2026-11-05T20:02:29-08:00.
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
**Inspecting**
```

**shell** (completed)

```sh
git diff --stat main...HEAD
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

```

**read** (completed)

```json
{
  "path": ".review-history/INDEX.md"
}
```

Output:

```
Read file .review-history/INDEX.md, lines 1-6
1: # Index
2: 
3: Notes on the files that this pull request changes, from main before 2026-10-27. This pull request is not included. Each note is at the path of its source file plus `.md`.
4: 
5: - packages/client-runtime/src/voice-input/controller.ts.md: 1 past fixes, 3 past bot comments.
6: - docs/user/composer.md.md: 6 past fixes, 2 past bot comments.
```

**read** (completed)

```json
{
  "path": "packages/client-runtime/src/voice-input/controller.ts"
}
```

Output:

```
Read file packages/client-runtime/src/voice-input/controller.ts, lines 1-683
1: import * as Schema from "effect/Schema";
2: import { replaceTextRange } from "@t3tools/shared/composerTrigger";
3: 
4: import {
5:   VoiceTranscriptionError,
6:   type PreparedVoiceTranscription,
7:   type VoiceTranscriber,
8: } from "./transcription.ts";
9: 
10: const isVoiceTranscriptionError = Schema.is(VoiceTranscriptionError);
11: 
12: export const VOICE_RECORDING_LIMIT_SECONDS = 5 * 60;
13: 
14: export const MICROPHONE_PERMISSION_ERROR =
15:   "Microphone access is required for voice input. Allow access in your browser or system settings and try again.";
16: 
17: function isMicrophonePermissionError(error: unknown): boolean {
18:   return (
19:     typeof error === "object" &&
20:     error !== null &&
21:     "name" in error &&
22:     error.name === "NotAllowedError"
23:   );
24: }
25: 
26: export type VoiceInputPhase =
27:   | "idle"
28:   | "preparing"
29:   | "recording"
30:   | "transcribing"
31:   | "post-processing"
32:   | "error";
33: 
34: export type VoiceInputState = {
35:   readonly phase: VoiceInputPhase;
36:   readonly error: string | null;
37:   readonly errorAction: "retry" | "settings" | null;
38: };
39: 
40: export function voiceInputBlocksSubmission(state: VoiceInputState): boolean {
41:   return (
42:     state.phase === "preparing" ||
43:     state.phase === "recording" ||
44:     state.phase === "transcribing" ||
45:     state.phase === "post-processing"
46:   );
47: }
48: 
49: export type VoiceDraftSnapshot = {
50:   readonly ownerKey: string;
51:   readonly text: string;
52:   readonly selection: { readonly start: number; readonly end: number };
53:   readonly revision: number;
54: };
55: 
56: export type VoiceRecorderStatus = {
57:   readonly isFinished: boolean;
58:   readonly hasError: boolean;
59:   readonly error: string | null;
60:   readonly url: string | null;
61: };
62: 
63: export interface VoiceRecorder {
64:   readonly uri: string | null;
65:   prepareToRecordAsync(signal?: AbortSignal): Promise<void>;
66:   record(options: { readonly forDuration: number }): void;
67:   stop(): Promise<void>;
68: }
69: 
70: export type VoiceInputControllerDependencies = {
71:   readonly recorder: VoiceRecorder;
72:   readonly getTranscriber: () => VoiceTranscriber | null;
73:   readonly requestPermission: () => Promise<{
74:     readonly granted: boolean;
75:     readonly canAskAgain: boolean;
76:   }>;
77:   readonly configureRecording: () => Promise<void>;
78:   readonly releaseRecording: () => Promise<void>;
79:   readonly deleteRecording: (uri: string) => void;
80:   /** Keep a recording whose transcription failed so the next start retries it without recording again. */
81:   readonly retryFailedRecording?: boolean;
82:   /**
83:    * Optional cleanup of the transcript before insertion. Returning null skips it for this
84:    * recording; a failure falls back to the raw transcript.
85:    */
86:   readonly postProcess?:
87:     | ((
88:         transcript: string,
89:         options: { readonly signal: AbortSignal; readonly draft: VoiceDraftSnapshot },
90:       ) => Promise<string> | null)
91:     | undefined;
92:   readonly onPostProcessingError?: (error: unknown) => void;
93:   readonly readDraft: () => VoiceDraftSnapshot | null;
94:   readonly commitDraft: (
95:     text: string,
96:     selection: { readonly start: number; readonly end: number },
97:   ) => void;
98:   readonly onStateChange: (state: VoiceInputState) => void;
99: };
100: 
101: type TranscriptCommitResult =
102:   | {
103:       readonly kind: "commit";
104:       readonly text: string;
105:       readonly selection: { readonly start: number; readonly end: number };
106:     }
107:   | { readonly kind: "stale" }
108:   | { readonly kind: "empty" };
109: 
110: const WORD_SPACELESS_LANGUAGES = new Set(["ja", "zh", "yue", "th", "lo", "km", "my"]);
111: 
112: export function resolveTranscriptCommit(
113:   captured: VoiceDraftSnapshot,
114:   current:
… (21770 more characters in traces.json.gz)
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

Thinking:

```
**Checking native isAvailable**
```

**read** (completed)

```json
{
  "path": ".review-history/packages/client-runtime/src/voice-input/controller.ts.md"
}
```

Output:

```
Read file .review-history/packages/client-runtime/src/voice-input/controller.ts.md, lines 1-11
1: # packages/client-runtime/src/voice-input/controller.ts
2: 
3: This note comes from main before 2026-10-27. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.
4: 
5: Past fixes, newest first:
6: - 2026-10-03. Keep dictation running across navigation behind an edge pill. Tests: "keeps the prompt outside the screen and retains its original change baseline", "rejects an old voice target when another task opens in the same environment", "does not restore the default prompt after the editor is discarded", "appends to the starting draft after its screen leaves and another draft opens".
7: 
8: Past bot comments:
9: - Lines not changed. Medium. `finishRecording` proceeds to `transcribeRecording` while `recordingConfigured` is still `true` when `releaseRecording()` fails, leaving the audio session active for the full transcription.
10: - Lines not changed. Medium. Canceling during `transcribing` exposes the mic as available while the uncancelable native transcription still holds the global session lock, so the next tap produces `Another voice recording is already active` instead of starting a recording.
11: - Lines changed later. Medium. `ownerChanged()` leaves the controller in its prior `error` state, so changing `ownerKey` keeps the previous draft's permission or transcription error visible for the newly selected draft.
```

**read** (completed)

```json
{
  "path": ".review-history/docs/user/composer.md.md"
}
```

Output:

```
Read file .review-history/docs/user/composer.md.md, lines 1-15
1: # docs/user/composer.md
2: 
3: This note comes from main before 2026-10-27. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.
4: 
5: Past fixes, newest first:
6: - 2026-10-26. Goals stop the running turn, clear while working, no echoes. Tests: "keeps the CLI", "pauses a goal Codex does not continue before its run settles", "stops a turn Codex starts while the expiry pause is in flight", "settles the run when Codex never answers the expiry pause".
7: - 2026-10-19. Edit from here warns that "Revert files too" also undoes your own edits.
8: - 2026-10-18. A message you send resumes a held queue, and mobile can resume one. Tests: "a message the user sends after Stop releases the held queue; an agent".
9: - 2026-10-18. Honor the send shortcut for follow-up actions. Tests: "honors the send preference with an existing install".
10: - 2026-10-14. Read dropped threads across environments. Tests: "exports full history with size, scope, and missing-thread checks", "rejects the next drop before loading when the draft takes the final slot", "rejects a repeated drop until the reserved slot is released", "keeps the second drop".
11: - 2026-10-14. # suggestions include pull requests linked to the thread. Tests: "offers a linked pull request from another repository above the project", "keeps one row for a linked pull request the project listing already has", "skips links that are not synced yet or were dismissed".
12: 
13: Past bot comments:
14: - Lines changed later. Minor. Correct the description of subagent results after Stop. Reply: Right: a Stop disposes the completion deliveries of the tasks it stops.
15: - Lines changed later. Minor. Name the mobile resume control accurately. Reply: the docs name Resume on web and desktop and Resume queue on mobile.
```

**shell** (completed)

```sh
git diff main...HEAD -- apps/mobile/src/native/voiceTranscription.ios.test.ts
```

Output:

```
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
   mocks.
… (5522 more characters in traces.json.gz)
```

**grep** (error)

```json
{
  "pattern": "AppleTranscriptionUnsupportedLocale|func isAvailable|func prepare\\(",
  "path": "node_modules/@react-native-ai",
  "limit": 100
}
```

Output:

```
{"type":"tool.execution","message":"Search path does not exist: node_modules/@react-native-ai"}
```

**grep** (completed)

```json
{
  "pattern": "retryFailedRecording",
  "path": "apps"
}
```

Output:

```
Found 1 matches
/work/apps/web/src/speech/useEnvironmentSpeechInput.ts:
  Line 313:       retryFailedRecording: true,

```

**read** (completed)

```json
{
  "path": "packages/client-runtime/src/voice-input/transcription.ts"
}
```

Output:

```
Read file packages/client-runtime/src/voice-input/transcription.ts, lines 1-54
1: import * as Schema from "effect/Schema";
2: 
3: /** Cancellation is cooperative: settle only after the underlying work has stopped. */
4: export type VoiceTranscriptionOptions = {
5:   readonly signal: AbortSignal;
6: };
7: 
8: export type VoiceStreamingSession = {
9:   readonly finish: (options: VoiceTranscriptionOptions) => Promise<string>;
10: };
11: 
12: export type PreparedVoiceTranscription = {
13:   readonly locale: string;
14:   /**
15:    * Runs alongside capture once recording starts. Resolves with the transcript when it
16:    * transcribed live, or null when `transcribe` still runs after the recording stops.
17:    * A rejection stops the recording.
18:    */
19:   readonly start?: (uri: string, options: VoiceTranscriptionOptions) => Promise<string | null>;
20:   readonly transcribe: (uri: string, options: VoiceTranscriptionOptions) => Promise<string>;
21:   /** Present when audio streams during capture; `finish` then replaces `transcribe`. */
22:   readonly streaming?: VoiceStreamingSession;
23: };
24: 
25: export type VoiceTranscriber = {
26:   readonly prepare: (options: VoiceTranscriptionOptions) => Promise<PreparedVoiceTranscription>;
27: };
28: 
29: const VoiceTranscriptionErrorCode = Schema.Literals([
30:   "unavailable",
31:   "unsupported-locale",
32:   "preparation-failed",
33:   "transcription-failed",
34:   "cancelled",
35: ]);
36: export type VoiceTranscriptionErrorCode = typeof VoiceTranscriptionErrorCode.Type;
37: 
38: export class VoiceTranscriptionError extends Schema.TaggedError<VoiceTranscriptionError>()(
39:   "VoiceTranscriptionError",
40:   {
41:     code: VoiceTranscriptionErrorCode,
42:     message: Schema.String,
43:     cause: Schema.optional(Schema.Defect()),
44:   },
45: ) {}
46: 
47: export function throwIfVoiceTranscriptionAborted(signal: AbortSignal): void {
48:   if (signal.aborted) {
49:     throw new VoiceTranscriptionError({
50:       code: "cancelled",
51:       message: "Voice transcription was cancelled.",
52:     });
53:   }
54: }
```

## Turn 3

Thinking:

```
**Finding dependency**
```

**glob** (completed)

```json
{
  "pattern": "**/*AppleTranscription*",
  "hidden": true,
  "limit": 100
}
```

Output:

```
No files found
```

**read** (completed)

```json
{
  "path": "apps/mobile/src/native/voiceTranscription.android.test.ts"
}
```

Output:

```
Read file apps/mobile/src/native/voiceTranscription.android.test.ts, lines 1-106
1: import { expect, it, vi } from "vite-plus/test";
2: 
3: const mocks = vi.hoisted(() => ({
4:   checkAvailability: vi.fn<() => Promise<boolean>>(),
5:   prepare: vi.fn<(id: number) => Promise<{ locale: string; mode: number }>>(),
6:   transcribe: vi.fn<(id: number, uri: string, locale: string, mode: number) => Promise<string>>(),
7:   cancel: vi.fn<(id: number) => Promise<void>>(),
8:   LiveVoiceRecorder: class {
9:     readonly uri = "file:///live.pcm";
10:   },
11: }));
12: 
13: vi.mock("react-native", () => ({
14:   Platform: {
15:     get Version() {
16:       return 31;
17:     },
18:   },
19: }));
20: 
21: vi.mock("expo", () => ({
22:   requireOptionalNativeModule: () => ({ isAvailable: () => true, ...mocks }),
23: }));
24: 
25: import {
26:   VoiceInputController,
27:   resetVoiceInputGlobalsForTests,
28: } from "../../../../packages/client-runtime/src/voice-input/controller";
29: import { Platform } from "react-native";
30: 
31: import { createLiveVoiceRecorder, getLocalVoiceTranscriber } from "./voiceTranscription.android";
32: 
33: it.each([
34:   [30, null],
35:   [31, "file:///live.pcm"],
36: ] as const)("offers live recording only on supported Android versions (%s)", (version, uri) => {
37:   using _version = vi.spyOn(Platform, "Version", "get").mockReturnValue(version);
38:   expect(createLiveVoiceRecorder()?.uri ?? null).toBe(uri);
39: });
40: 
41: it.each([false, true])(
42:   "waits for device support before offering a transcriber (%s)",
43:   async (supported) => {
44:     vi.resetAllMocks();
45:     const probe = Promise.withResolvers<boolean>();
46:     mocks.checkAvailability.mockReturnValue(probe.promise);
47:     let settled = false;
48:     const result = Promise.resolve(getLocalVoiceTranscriber()).then((transcriber) => {
49:       settled = true;
50:       return transcriber;
51:     });
52:     await Promise.resolve();
53:     expect(settled).toBe(false);
54:     probe.resolve(supported);
55:     expect((await result) !== null).toBe(supported);
56:   },
57: );
58: 
59: it.each([
60:   ["preparation", "storage", /disk|storage|space/i],
61:   ["preparation", "quota", /quota|limit/i],
62:   ["transcription", "storage", /disk|storage|space/i],
63:   ["transcription", "quota", /quota|limit/i],
64: ] as const)("preserves an actionable %s error: %s", async (phase, code, expected) => {
65:   vi.resetAllMocks();
66:   resetVoiceInputGlobalsForTests();
67:   mocks.checkAvailability.mockResolvedValue(true);
68:   mocks.prepare.mockResolvedValue({ locale: "en-US", mode: 0 });
69:   mocks.transcribe.mockResolvedValue("Complete transcript.");
70:   mocks.cancel.mockResolvedValue(undefined);
71:   const rejection = Object.assign(new Error("Native SDK failure"), { code });
72:   (phase === "preparation" ? mocks.prepare : mocks.transcribe).mockRejectedValue(rejection);
73:   const transcriber = await getLocalVoiceTranscriber();
74:   const commit = vi.fn();
75:   const draft = {
76:     ownerKey: "acceptance:dictation",
77:     text: "Preserved draft.",
78:     selection: { start: 16, end: 16 },
79:     revision: 1,
80:   };
81:   const prepareToRecordAsync = vi.fn(async () => {});
82:   const controller = new VoiceInputController({
83:     recorder: {
84:       uri: "file:///acceptance.m4a",
85:       prepareToRecordAsync,
86:       record: () => {},
87:       stop: async () => {},
88:     },
89:     getTranscriber: () => transcriber,
90:     requestPermission: async () => ({ granted: true, canAskAgain: true }),
91:     configureRecording: async () => {},
92:     releaseRecording: async () => {},
93:     deleteRecording: () => {},
94:     readDraft: () => draft,
95:     commitDraft: commit,
96:     onStateChange: () => {},
97:   });
98:   await controller.start();
99:   if (phase === "transcription") await controller.stop();
100: 
101:   expect(controller.currentState).toMatchObject({ phase: "error", errorAction: "retry" });
102:   exp
… (252 more characters in traces.json.gz)
```

**read** (completed)

```json
{
  "path": "apps/mobile/src/native/voiceTranscription.ios.test.ts"
}
```

Output:

```
Read file apps/mobile/src/native/voiceTranscription.ios.test.ts, lines 1-266
1: import type { TranscriptionResult } from "@react-native-ai/apple/src/NativeAppleTranscription";
2: import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
3: 
4: import { VoiceInputController, VoiceTranscriptionError } from "@t3tools/client-runtime/voice-input";
5: import { resetVoiceInputGlobalsForTests } from "../../../../packages/client-runtime/src/voice-input/controller";
6: 
7: const mocks = vi.hoisted(() => ({
8:   isAvailable: vi.fn<(locale: string) => boolean>(),
9:   prepare: vi.fn<(locale: string) => Promise<string>>(),
10:   transcribe: vi.fn<(audio: ArrayBufferLike, locale: string) => Promise<TranscriptionResult>>(),
11:   readAudio: vi.fn<() => Promise<ArrayBuffer>>(),
12:   preferredLanguages: [] as unknown,
13: }));
14: 
15: // iOS exposes the user's ordered Language & Region list through NSUserDefaults.
16: vi.mock("react-native", () => ({
17:   Settings: { get: (key: string) => (key === "AppleLanguages" ? mocks.preferredLanguages : null) },
18: }));
19: 
20: vi.mock("@react-native-ai/apple/src/NativeAppleTranscription", () => ({
21:   default: {
22:     isAvailable: mocks.isAvailable,
23:     prepare: mocks.prepare,
24:     transcribe: mocks.transcribe,
25:   },
26: }));
27: 
28: vi.mock("expo-file-system", () => ({
29:   File: class {
30:     arrayBuffer = mocks.readAudio;
31:   },
32: }));
33: 
34: import { getLocalVoiceTranscriber } from "./voiceTranscription.ios";
35: 
36: const audio = new ArrayBuffer(4);
37: const nativeTranscript: TranscriptionResult = {
38:   duration: 2,
39:   segments: [
40:     { text: " Hej", startSecond: 0, endSecond: 1 },
41:     { text: "världen. ", startSecond: 1, endSecond: 2 },
42:   ],
43: };
44: 
45: const unsupportedLocale = () =>
46:   Object.assign(new Error("unsupported"), { code: "AppleTranscriptionUnsupportedLocale" });
47: 
48: function useLanguages(preferred: ReadonlyArray<string>, appLocale: string) {
49:   mocks.preferredLanguages = preferred;
50:   const resolvedOptions = Intl.DateTimeFormat().resolvedOptions();
51:   vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions").mockReturnValue({
52:     ...resolvedOptions,
53:     locale: appLocale,
54:   });
55: }
56: 
57: /** Prepares and transcribes one recording, resolving with the error when either step fails. */
58: async function transcribeOnce(signal = new AbortController().signal) {
59:   const transcriber = (await getLocalVoiceTranscriber())!;
60:   return transcriber
61:     .prepare({ signal })
62:     .then(async (prepared) => {
63:       const text = await prepared.transcribe("file:///voice.m4a", { signal });
64:       return { text, locale: prepared.locale };
65:     })
66:     .catch((error: unknown) => error);
67: }
68: 
69: /** Drives one on-device dictation through the controller the composer uses. */
70: function createDictation() {
71:   const recorder = {
72:     uri: "file:///voice.m4a",
73:     prepareToRecordAsync: async () => {},
74:     record: vi.fn(),
75:     stop: vi.fn(async () => {}),
76:   };
77:   const commits: string[] = [];
78:   const deleted: string[] = [];
79:   const ended = Promise.withResolvers<void>();
80:   const controller = new VoiceInputController({
81:     recorder,
82:     getTranscriber: () => ({
83:       prepare: async (options) => (await getLocalVoiceTranscriber())!.prepare(options),
84:     }),
85:     requestPermission: async () => ({ granted: true, canAskAgain: true }),
86:     configureRecording: async () => {},
87:     releaseRecording: async () => {},
88:     deleteRecording: (uri) => deleted.push(uri),
89:     readDraft: () => ({
90:       ownerKey: "environment:thread",
91:       text: "",
92:       selection: { start: 0, end: 0 },
93:       revision: 1,
94:     }),
95:     commitDraft: (text) => commits.push(text),
96:     onStateChange: (state) => {
97:       if (state.phase === "idle" || state.phase === "error") ended.resolve();
98:     },
99:   }
… (7077 more characters in traces.json.gz)
```

**grep** (completed)

```json
{
  "pattern": "getLocalVoiceTranscriber",
  "path": "apps/mobile/src"
}
```

Output:

```
Found 13 matches
/work/apps/mobile/src/native/voiceTranscription.ts:
  Line 3: export async function getLocalVoiceTranscriber(): Promise<VoiceTranscriber | null> {


/work/apps/mobile/src/native/voiceTranscription.ios.test.ts:
  Line 34: import { getLocalVoiceTranscriber } from "./voiceTranscription.ios";

  Line 59:   const transcriber = (await getLocalVoiceTranscriber())!;

  Line 83:       prepare: async (options) => (await getLocalVoiceTranscriber())!.prepare(options),

  Line 117: describe("getLocalVoiceTranscriber", () => {

  Line 252:     const prepared = await (await getLocalVoiceTranscriber())!.prepare(options);


/work/apps/mobile/src/native/voiceTranscription.android.test.ts:
  Line 31: import { createLiveVoiceRecorder, getLocalVoiceTranscriber } from "./voiceTranscription.android";

  Line 48:     const result = Promise.resolve(getLocalVoiceTranscriber()).then((transcriber) => {

  Line 73:   const transcriber = await getLocalVoiceTranscriber();


/work/apps/mobile/src/native/voiceTranscription.ios.ts:
  Line 47: export async function getLocalVoiceTranscriber(): Promise<VoiceTranscriber | null> {


/work/apps/mobile/src/native/voiceTranscription.android.ts:
  Line 47: export async function getLocalVoiceTranscriber(): Promise<VoiceTranscriber | null> {


/work/apps/mobile/src/features/voice-input/VoiceInputProvider.tsx:
  Line 16: import { getLocalVoiceTranscriber } from "../../native/voiceTranscription";

  Line 64:   read: () => getLocalVoiceTranscriber().catch(() => null),

```

**shell** (completed)

```sh
ls -la apps/mobile/node_modules/@react-native-ai
```

Output:

```
total 0
drwxr-xr-x@  3 parthkashikar  staff    96 Nov 10 03:26 .
drwxr-xr-x@ 87 parthkashikar  staff  2784 Nov 10 03:33 ..
lrwxr-xr-x@  1 parthkashikar  staff   187 Nov 10 03:26 apple -> ../../../../node_modules/.pnpm/@react-native-ai+apple@0.12.0_patch_hash=2d09870c2848d185cb05b53ed823a46e12dba519324d8d_8402b6ab561fb9b4fe0817adb20df097/node_modules/@react-native-ai/apple

```

## Turn 4

**shell** (completed)

```sh
ls -lL apps/mobile/node_modules/@react-native-ai/apple
```

Output:

```
total 40
-rw-r--r--@  1 parthkashikar  staff   615 Nov  6 23:40 AppleLLM.podspec
drwxr-xr-x@  9 parthkashikar  staff   288 Nov 10 03:26 ios
drwxr-xr-x@  5 parthkashikar  staff   160 Nov 10 03:26 lib
drwxr-xr-x@  3 parthkashikar  staff    96 Nov 10 03:26 node_modules
-rw-r--r--@  1 parthkashikar  staff  1484 Nov  6 23:40 package.json
-rw-r--r--@  1 parthkashikar  staff   872 Nov  6 23:40 README.md
drwxr-xr-x@ 11 parthkashikar  staff   352 Nov 10 03:26 src
-rw-r--r--@  1 parthkashikar  staff    91 Nov  6 23:40 tsconfig.build.json
-rw-r--r--@  1 parthkashikar  staff    71 Nov  6 23:40 tsconfig.json

```

**glob** (completed)

```json
{
  "pattern": "**/*apple*",
  "path": "patches"
}
```

Output:

```
/work/patches/@react-native-ai__apple@0.12.0.patch
```

**read** (completed)

```json
{
  "path": "apps/mobile/src/features/voice-input/VoiceInputProvider.tsx"
}
```

Output:

```
Read file apps/mobile/src/features/voice-input/VoiceInputProvider.tsx, lines 1-176
1: import { useAtomValue } from "@effect/atom-react";
2: import { AudioModule, RecordingPresets, type RecordingStatus } from "expo-audio";
3: import { File } from "expo-file-system";
4: import { activateKeepAwakeAsync, deactivateKeepAwake } from "expo-keep-awake";
5: import { useSyncExternalStore } from "react";
6: import { Platform } from "react-native";
7: import { Atom, AsyncResult } from "effect/reactivity";
8: import { makeMutable } from "react-native-reanimated";
9: 
10: import {
11:   type MicrophoneEntry,
12:   microphoneOrder,
13:   preferredMicrophoneInput,
14:   rememberMicrophones,
15: } from "../../lib/microphonePriority";
16: import { getLocalVoiceTranscriber } from "../../native/voiceTranscription";
17: import { createVoiceRecorder } from "../../native/voiceRecorder";
18: import { mobilePreferencesAtom, updateMobilePreferencesAtom } from "../../state/preferences";
19: import { getNativeShowcaseScene } from "../showcase/nativeShowcaseScene";
20: import {
21:   voiceInputBlocksSubmission,
22:   type VoiceTranscriber,
23: } from "@t3tools/client-runtime/voice-input";
24: import { createLazyVoiceRecorder } from "./lazyVoiceRecorder";
25: import { VOICE_WAVEFORM_SAMPLE_COUNT } from "./voiceInputMetering";
26: import { VoiceInputSession } from "./voiceInputSession";
27: import { createVoiceRecordingPermission } from "./voiceRecordingPermission";
28: import { voiceRouteAtom } from "./voiceDestination";
29: import { makePermissionStatusAtom } from "../../lib/permissionStatusAtom";
30: import {
31:   acquireAudioSession,
32:   activateAudioSession,
33:   releaseAudioSession,
34: } from "../../lib/audioSession";
35: 
36: // The native constructor expects platform-flattened options, as built by useAudioRecorder.
37: const { ios: IOS_RECORDING_OPTIONS, android: ANDROID_RECORDING_OPTIONS } =
38:   RecordingPresets.HIGH_QUALITY;
39: const VOICE_RECORDING_OPTIONS = {
40:   extension: RecordingPresets.HIGH_QUALITY.extension,
41:   sampleRate: RecordingPresets.HIGH_QUALITY.sampleRate,
42:   numberOfChannels: RecordingPresets.HIGH_QUALITY.numberOfChannels,
43:   bitRate: RecordingPresets.HIGH_QUALITY.bitRate,
44:   isMeteringEnabled: true,
45:   ...(Platform.OS === "ios" ? IOS_RECORDING_OPTIONS : ANDROID_RECORDING_OPTIONS),
46: };
47: 
48: function keepScreenAwake(tag: string): () => void {
49:   const activation = activateKeepAwakeAsync(tag);
50:   void activation.catch(() => {});
51:   // Release after activation settles, even if the recording ends immediately.
52:   return () => void activation.then(() => deactivateKeepAwake(tag)).catch(() => {});
53: }
54: 
55: export const deviceMicrophoneOrder = (saved?: ReadonlyArray<MicrophoneEntry>) =>
56:   microphoneOrder(saved, Platform.OS === "android" ? "android" : "ios");
57: 
58: /** "checking" until the first availability probe settles; re-probed on foreground. */
59: export const localVoiceTranscriberAtom = makePermissionStatusAtom<
60:   VoiceTranscriber | null | "checking"
61: >({
62:   label: "mobile:voice-input:transcriber",
63:   initial: "checking",
64:   read: () => getLocalVoiceTranscriber().catch(() => null),
65: }).pipe(Atom.keepAlive);
66: 
67: const voiceInputAvailableAtom = Atom.make((get) => {
68:   const route = get(voiceRouteAtom);
69:   if (route) return route.transcriber !== null;
70:   const transcriber = get(localVoiceTranscriberAtom);
71:   return transcriber !== null && transcriber !== "checking";
72: });
73: 
74: /**
75:  * The app has one microphone and one dictation at a time, so the session
76:  * lives for the registry's lifetime rather than any screen's.
77:  */
78: const voiceInputAtom = Atom.make((get) => {
79:   const registry = get.registry;
80:   // Mounted so the recorder can read and remember microphones synchronously.
81:   get.mount(mobilePreferencesAtom);
82:   get.mount(updateMobilePreferencesAtom);
83:   const audioLevels = makeMutable<ReadonlyArray<number>>
… (4046 more characters in traces.json.gz)
```

**read** (completed)

```json
{
  "path": "apps/mobile/src/native/voiceTranscription.android.ts"
}
```

Output:

```
Read file apps/mobile/src/native/voiceTranscription.android.ts, lines 1-109
1: import { requireOptionalNativeModule } from "expo";
2: import type { RecorderState, RecordingStatus } from "expo-audio";
3: import { Platform } from "react-native";
4: import type { NativeVoiceRecorder } from "../features/voice-input/lazyVoiceRecorder";
5: 
6: import {
7:   VoiceTranscriptionError,
8:   throwIfVoiceTranscriptionAborted,
9:   type VoiceTranscriber,
10: } from "@t3tools/client-runtime/voice-input";
11: 
12: type PreparedGoogleTranscription = { readonly locale: string; readonly mode: number };
13: 
14: type GoogleTranscriptionModule = {
15:   checkAvailability(): Promise<boolean>;
16:   prepare(id: number): Promise<PreparedGoogleTranscription>;
17:   transcribe(id: number, uri: string, locale: string, mode: number): Promise<string>;
18:   cancel(id: number): Promise<void>;
19:   readonly LiveVoiceRecorder?: new () => NativeVoiceRecorder<RecordingStatus, RecorderState>;
20:   startLive?(id: number, uri: string, locale: string, mode: number): Promise<string>;
21: };
22: 
23: const native = requireOptionalNativeModule<GoogleTranscriptionModule>("T3VoiceTranscription");
24: 
25: const nativeErrorMessages: Readonly<Record<string, string>> = {
26:   unavailable: "On-device voice transcription is not available for this device language.",
27:   storage: "Not enough storage for on-device dictation. Free device storage and retry.",
28:   quota: "On-device speech quota reached. Let the device rest or charge it, then retry.",
29:   "no-speech": "No speech was detected. Speak again and retry dictation.",
30:   busy: "On-device speech is busy. Wait for it to finish, then retry dictation.",
31:   "needs-update": "Update Android and its on-device speech services, then retry dictation.",
32:   "download-failed": "Speech model download failed. Check your network connection and retry.",
33:   "audio-overflow":
34:     "The speech engine could not process the complete recording. No text was added. Retry dictation.",
35:   "incomplete-audio":
36:     "Speech recognition could not process the complete recording. No text was added. Retry dictation.",
37: };
38: 
39: let nextOperationId = 0;
40: 
41: export function createLiveVoiceRecorder() {
42:   return Number(Platform.Version) >= 31 && native?.LiveVoiceRecorder
43:     ? new native.LiveVoiceRecorder()
44:     : null;
45: }
46: 
47: export async function getLocalVoiceTranscriber(): Promise<VoiceTranscriber | null> {
48:   if (!native || !(await native.checkAvailability())) return null;
49:   const module = native;
50:   return {
51:     prepare: async ({ signal }) => {
52:       const prepared = await runOperation(module, signal, "preparation-failed", (id) =>
53:         module.prepare(id),
54:       );
55:       const startLive = module.startLive?.bind(module);
56:       return {
57:         locale: prepared.locale,
58:         ...(module.LiveVoiceRecorder && startLive
59:           ? {
60:               start: (uri: string, { signal }: { signal: AbortSignal }) =>
61:                 runOperation(module, signal, "transcription-failed", (id) =>
62:                   startLive(id, uri, prepared.locale, prepared.mode),
63:                 ),
64:             }
65:           : {}),
66:         transcribe: (uri, { signal }) =>
67:           runOperation(module, signal, "transcription-failed", (id) =>
68:             module.transcribe(id, uri, prepared.locale, prepared.mode),
69:           ),
70:       };
71:     },
72:   };
73: }
74: 
75: async function runOperation<T>(
76:   module: GoogleTranscriptionModule,
77:   signal: AbortSignal,
78:   fallbackCode: "preparation-failed" | "transcription-failed",
79:   operation: (id: number) => Promise<T>,
80: ): Promise<T> {
81:   throwIfVoiceTranscriptionAborted(signal);
82:   const id = ++nextOperationId;
83:   let cancellation: Promise<void> | undefined;
84:   const abort = () => {
85:     cancellation = module.cancel(id).catch(() => {});
86:   };
87:   signal.addEve
… (978 more characters in traces.json.gz)
```

## Turn 5

**shell** (completed)

```sh
cat apps/mobile/node_modules/@react-native-ai/apple/ios/AppleTranscription*
```

Output:

```
zsh:1: no matches found: apps/mobile/node_modules/@react-native-ai/apple/ios/AppleTranscription*
Exited with code 1
```

**read** (completed)

```json
{
  "path": "patches/@react-native-ai__apple@0.12.0.patch"
}
```

Output:

```
Read file patches/@react-native-ai__apple@0.12.0.patch, lines 1-194
1: diff --git a/ios/transcription/AppleTranscriptionImpl.swift b/ios/transcription/AppleTranscriptionImpl.swift
2: index 188371a5f55fadae19187108c4a688569d0223e3..3e1cdd77b0bb8ae6c97a40d29c1854200d931eee 100644
3: --- a/ios/transcription/AppleTranscriptionImpl.swift
4: +++ b/ios/transcription/AppleTranscriptionImpl.swift
5: @@ -12,6 +12,11 @@ import UniformTypeIdentifiers
6:  
7:  @objc
8:  public class AppleTranscriptionImpl: NSObject {
9: +  private struct CollectedSegment: Sendable {
10: +    let text: String
11: +    let startSecond: Double
12: +    let endSecond: Double
13: +  }
14:    
15:    @available(iOS 26, *)
16:    private func createTranscriber(for locale: Locale) -> SpeechTranscriber {
17: @@ -41,7 +46,7 @@ public class AppleTranscriptionImpl: NSObject {
18:            let locale = Locale(identifier: language)
19:            
20:            guard let supportedLocale = await SpeechTranscriber.supportedLocale(equivalentTo: locale) else {
21: -            reject("AppleTranscription", "Locale not supported: \(language)", nil)
22: +            reject("AppleTranscriptionUnsupportedLocale", "Locale not supported: \(language)", nil)
23:              return
24:            }
25:            
26: @@ -51,16 +56,14 @@ public class AppleTranscriptionImpl: NSObject {
27:            
28:            switch status {
29:            case .installed:
30: -            resolve(nil)
31: +            resolve(supportedLocale.identifier)
32:            case .supported, .downloading:
33: -            if let request = try? await AssetInventory.assetInstallationRequest(supporting: [transcriber]) {
34: +            if let request = try await AssetInventory.assetInstallationRequest(supporting: [transcriber]) {
35:                try await request.downloadAndInstall()
36: -              resolve(nil)
37: -            } else {
38: -              resolve(nil)
39:              }
40: +            resolve(supportedLocale.identifier)
41:            case .unsupported:
42: -            reject("AppleTranscription", "Assets not supported for locale: \(supportedLocale.identifier)", nil)
43: +            reject("AppleTranscriptionUnsupportedLocale", "Assets not supported for locale: \(supportedLocale.identifier)", nil)
44:            @unknown default:
45:              reject ("AppleTranscription", "Unknown asset inventory status", nil)
46:            }
47: @@ -83,57 +86,77 @@ public class AppleTranscriptionImpl: NSObject {
48:        do {
49:          try audioData.write(to: fileURL)
50:          
51: -        guard let audioFile = try? AVAudioFile(forReading: fileURL) else {
52: -          reject("AppleTranscription", "Invalid audio data", nil)
53: +        let audioFile: AVAudioFile
54: +        do {
55: +          audioFile = try AVAudioFile(forReading: fileURL)
56: +        } catch {
57: +          try? FileManager.default.removeItem(at: fileURL)
58: +          reject("AppleTranscription", "Invalid audio data", error)
59:            return
60:          }
61:          
62:          Task {
63: +          defer {
64: +            try? FileManager.default.removeItem(at: fileURL)
65: +          }
66: +
67:            do {
68:              let transcriber = createTranscriber(for: Locale(identifier: language))
69:              
70:              let analyzer = SpeechAnalyzer(modules: [transcriber])
71: -            
72: -            defer {
73: -              try? FileManager.default.removeItem(at: fileURL)
74: -            }
75: -            
76: -            var segments: [[String: Any]] = []
77: -            
78: -            Task {
79: +
80: +            let collectorTask = Task { () throws -> [CollectedSegment] in
81: +              var segments: [CollectedSegment] = []
82: +
83:                for try await result in transcriber.results {
84:                  if result.isFinal {
85: -                  let segment: [String: Any] = [
86: -                    "text": String(result.text.charact
… (4734 more characters in traces.json.gz)
```

**read** (completed)

```json
{
  "path": "apps/mobile/src/features/voice-input/lazyVoiceRecorder.ts"
}
```

Output:

```
Read file apps/mobile/src/features/voice-input/lazyVoiceRecorder.ts, lines 1-134
1: import {
2:   throwIfVoiceTranscriptionAborted,
3:   type VoiceRecorder,
4: } from "@t3tools/client-runtime/voice-input";
5: 
6: type Subscription = { remove(): void };
7: type RecordingDestination = "local" | "environment";
8: 
9: export interface VoiceRecordingInput {
10:   readonly uid: string;
11:   readonly name: string;
12:   readonly type: string;
13: }
14: 
15: export interface NativeVoiceRecorder<TStatus, TRecorderState> {
16:   readonly uri: string | null;
17:   prepareToRecordAsync(): Promise<void>;
18:   record(options: { readonly forDuration: number }): void;
19:   stop(): Promise<void>;
20:   getStatus(): TRecorderState;
21:   addListener(
22:     eventName: "recordingStatusUpdate",
23:     listener: (status: TStatus) => void,
24:   ): Subscription;
25:   getAvailableInputs(): ReadonlyArray<VoiceRecordingInput>;
26:   setInput(uid: string): void | Promise<void>;
27:   cancelInputSelection?(): void;
28:   release(): void;
29: }
30: 
31: export interface LazyVoiceRecorder<TRecorderState> extends VoiceRecorder {
32:   getStatus(): TRecorderState | null;
33:   release(): void;
34: }
35: 
36: /** Construct lazily: cold startup blocks JS for tens of milliseconds and most composers never record. */
37: export function createLazyVoiceRecorder<TStatus, TRecorderState>(input: {
38:   readonly getDestination: () => RecordingDestination;
39:   readonly create: (
40:     destination: RecordingDestination,
41:   ) => NativeVoiceRecorder<TStatus, TRecorderState>;
42:   readonly onStatus: (status: TStatus) => void;
43:   readonly selectInput?: (inputs: ReadonlyArray<VoiceRecordingInput>) => VoiceRecordingInput | null;
44: }): LazyVoiceRecorder<TRecorderState> {
45:   let recorder: NativeVoiceRecorder<TStatus, TRecorderState> | null = null;
46:   let destination: RecordingDestination | null = null;
47:   let subscription: Subscription | null = null;
48:   let retired: NativeVoiceRecorder<TStatus, TRecorderState> | null = null;
49:   let retiredUri: string | null = null;
50:   let pending: Promise<unknown> = Promise.resolve();
51:   let abandonInputSelection: (() => void) | null = null;
52: 
53:   const track = <T>(promise: Promise<T>): Promise<T> => {
54:     pending = Promise.allSettled([pending, promise]).then(() => undefined);
55:     return promise;
56:   };
57: 
58:   const release = () => {
59:     const released = recorder;
60:     if (!released) return;
61:     abandonInputSelection?.();
62:     recorder = null;
63:     subscription?.remove();
64:     subscription = null;
65:     retired = released;
66:     void pending.then(() => {
67:       if (retired === released) {
68:         retiredUri = released.uri;
69:         retired = null;
70:       }
71:       released.release();
72:     });
73:   };
74: 
75:   return {
76:     get uri() {
77:       if (recorder) return recorder.uri;
78:       return retired ? retired.uri : retiredUri;
79:     },
80:     prepareToRecordAsync(signal) {
81:       const next = input.getDestination();
82:       if (next !== destination) release();
83:       if (!recorder) {
84:         recorder = input.create(next);
85:         destination = next;
86:         subscription = recorder.addListener("recordingStatusUpdate", input.onStatus);
87:       }
88:       const prepared = recorder;
89:       return track(
90:         prepared.prepareToRecordAsync().then(async () => {
91:           if (signal) throwIfVoiceTranscriptionAborted(signal);
92:           if (!input.selectInput) return;
93:           let selected: VoiceRecordingInput | null;
94:           try {
95:             selected = input.selectInput(prepared.getAvailableInputs());
96:           } catch {
97:             return;
98:           }
99:           if (!selected) return;
100:           const uid = selected.uid;
101:           // Expo never settles a canceled coroutine function's promise, so stop waiting on abort.
102:           const abandoned = Promise.
… (1214 more characters in traces.json.gz)
```

**read** (completed)

```json
{
  "path": "apps/mobile/src/lib/permissionStatusAtom.ts"
}
```

Output:

```
Read file apps/mobile/src/lib/permissionStatusAtom.ts, lines 1-32
1: import { Atom } from "effect/reactivity";
2: 
3: import { subscribeAppActive } from "./appState";
4: 
5: /**
6:  * A system permission or device capability as the app last saw it. Reads it
7:  * when first mounted and again each time the app returns to the foreground,
8:  * where the user may have changed it in system Settings. Writing stores the outcome of a request.
9:  */
10: export function makePermissionStatusAtom<S>(options: {
11:   readonly label: string;
12:   readonly initial: S;
13:   readonly read: () => Promise<S>;
14: }): Atom.Writable<S, S> {
15:   return Atom.writable(
16:     (get) => {
17:       // A read that settles after unmount is dropped: setSelf on a disposed lifetime is a no-op.
18:       // Only the latest read lands, so a slow earlier read cannot overwrite a newer status.
19:       let latest = 0;
20:       const refresh = () => {
21:         const read = ++latest;
22:         void options.read().then((status) => {
23:           if (read === latest) get.setSelf(status);
24:         });
25:       };
26:       refresh();
27:       get.addFinalizer(subscribeAppActive(refresh));
28:       return options.initial;
29:     },
30:     (ctx, status: S) => ctx.setSelf(status),
31:   ).pipe(Atom.withLabel(options.label));
32: }
```

## Turn 6

Thinking:

```
**Checking dependency source timestamp**
```

**read** (completed)

```json
{
  "path": "apps/mobile/node_modules/@react-native-ai/apple/ios/transcription/AppleTranscriptionImpl.swift"
}
```

Output:

```
Read file apps/mobile/node_modules/@react-native-ai/apple/ios/transcription/AppleTranscriptionImpl.swift, lines 1-166
1: //
2: //  AppleTranscriptionImpl.swift
3: //  AppleLLM
4: //
5: //  Created by Mike Grabowski on 01/08/2025.
6: //
7: 
8: import Foundation
9: import Speech
10: import AVFoundation
11: import UniformTypeIdentifiers
12: 
13: @objc
14: public class AppleTranscriptionImpl: NSObject {
15:   private struct CollectedSegment: Sendable {
16:     let text: String
17:     let startSecond: Double
18:     let endSecond: Double
19:   }
20:   
21:   @available(iOS 26, *)
22:   private func createTranscriber(for locale: Locale) -> SpeechTranscriber {
23:     let preset = SpeechTranscriber.Preset.timeIndexedTranscriptionWithAlternatives
24:     
25:     return SpeechTranscriber(
26:       locale: locale,
27:       transcriptionOptions: preset.transcriptionOptions,
28:       reportingOptions: preset.reportingOptions.subtracting([.alternativeTranscriptions]),
29:       attributeOptions: preset.attributeOptions
30:     )
31:   }
32:   @objc
33:   public func isAvailable(_ language: String) -> Bool {
34:     if #available(iOS 26, *) {
35:       return SpeechTranscriber.isAvailable
36:     } else {
37:       return false
38:     }
39:   }
40: 
41:   @objc
42:   public func prepare(_ language: String, resolve: @escaping (Any?) -> Void, reject: @escaping (String, String, Error?) -> Void) {
43:     if #available(iOS 26, *) {
44:       Task {
45:         do {
46:           let locale = Locale(identifier: language)
47:           
48:           guard let supportedLocale = await SpeechTranscriber.supportedLocale(equivalentTo: locale) else {
49:             reject("AppleTranscriptionUnsupportedLocale", "Locale not supported: \(language)", nil)
50:             return
51:           }
52:           
53:           let transcriber = createTranscriber(for: supportedLocale)
54:           
55:           let status = await AssetInventory.status(forModules: [transcriber])
56:           
57:           switch status {
58:           case .installed:
59:             resolve(supportedLocale.identifier)
60:           case .supported, .downloading:
61:             if let request = try await AssetInventory.assetInstallationRequest(supporting: [transcriber]) {
62:               try await request.downloadAndInstall()
63:             }
64:             resolve(supportedLocale.identifier)
65:           case .unsupported:
66:             reject("AppleTranscriptionUnsupportedLocale", "Assets not supported for locale: \(supportedLocale.identifier)", nil)
67:           @unknown default:
68:             reject ("AppleTranscription", "Unknown asset inventory status", nil)
69:           }
70:         } catch {
71:           reject("AppleTranscription", "Failed to prepare assets: \(error.localizedDescription)", error)
72:         }
73:       }
74:     } else {
75:       reject("AppleTranscription", "Not available on this platform", nil)
76:     }
77:   }
78: 
79:   @objc
80:   public func transcribe(_ audioData: Data, language: String, resolve: @escaping ([String: Any]) -> Void, reject: @escaping (String, String, Error?) -> Void) {
81:     if #available(iOS 26, *) {
82:       let tempDirectory = FileManager.default.temporaryDirectory
83:       let fileName = UUID().uuidString
84:       let fileURL = tempDirectory.appendingPathComponent(fileName)
85:       
86:       do {
87:         try audioData.write(to: fileURL)
88:         
89:         let audioFile: AVAudioFile
90:         do {
91:           audioFile = try AVAudioFile(forReading: fileURL)
92:         } catch {
93:           try? FileManager.default.removeItem(at: fileURL)
94:           reject("AppleTranscription", "Invalid audio data", error)
95:           return
96:         }
97:         
98:         Task {
99:           defer {
100:             try? FileManager.default.removeItem(at: fileURL)
101:           }
102: 
103:           do {
104:             let transcriber = createTranscriber(for: Locale(identifier
… (2493 more characters in traces.json.gz)
```

## Turn 7

Thinking:

```
**Checking app locale**
```

**read** (completed)

```json
{
  "path": "apps/mobile/node_modules/react-native/Libraries/Settings/Settings.ios.js"
}
```

Output:

```
Read file apps/mobile/node_modules/react-native/Libraries/Settings/Settings.ios.js, lines 1-104
1: /**
2:  * Copyright (c) Meta Platforms, Inc. and affiliates.
3:  *
4:  * This source code is licensed under the MIT license found in the
5:  * LICENSE file in the root directory of this source tree.
6:  *
7:  * @flow
8:  * @format
9:  */
10: 
11: import RCTDeviceEventEmitter from '../EventEmitter/RCTDeviceEventEmitter';
12: import NativeSettingsManager from './NativeSettingsManager';
13: import invariant from 'invariant';
14: 
15: const subscriptions: Array<{
16:   keys: Array<string>,
17:   callback: ?Function,
18:   ...
19: }> = [];
20: 
21: /**
22:  * Wrapper around `NSUserDefaults`, a persistent key-value store available on
23:  * iOS.
24:  *
25:  * @see https://reactnative.dev/docs/settings
26:  * @platform ios
27:  */
28: const Settings = {
29:   _settings: (NativeSettingsManager &&
30:     NativeSettingsManager.getConstants().settings) as any,
31: 
32:   /**
33:    * Get the current value for the given key.
34:    */
35:   get(key: string): unknown {
36:     // $FlowFixMe[object-this-reference]
37:     return this._settings[key];
38:   },
39: 
40:   /**
41:    * Set one or more values by merging the provided object into the current
42:    * settings.
43:    */
44:   set(settings: Object) {
45:     // $FlowFixMe[object-this-reference]
46:     // $FlowFixMe[unsafe-object-assign]
47:     this._settings = Object.assign(this._settings, settings);
48:     NativeSettingsManager.setValues(settings);
49:   },
50: 
51:   /**
52:    * Subscribe to changes for the specified keys. The callback is invoked
53:    * whenever a watched key's value changes. Returns a `watchId` that can be
54:    * passed to `clearWatch` to unsubscribe.
55:    */
56:   watchKeys(keys: string | Array<string>, callback: Function): number {
57:     if (typeof keys === 'string') {
58:       keys = [keys];
59:     }
60: 
61:     invariant(
62:       Array.isArray(keys),
63:       'keys should be a string or array of strings',
64:     );
65: 
66:     const sid = subscriptions.length;
67:     subscriptions.push({keys: keys, callback: callback});
68:     return sid;
69:   },
70: 
71:   /**
72:    * Unsubscribe a watcher previously registered with `watchKeys`.
73:    */
74:   clearWatch(watchId: number) {
75:     if (watchId < subscriptions.length) {
76:       subscriptions[watchId] = {keys: [], callback: null};
77:     }
78:   },
79: 
80:   _sendObservations(body: Object) {
81:     Object.keys(body).forEach(key => {
82:       const newValue = body[key];
83:       // $FlowFixMe[object-this-reference]
84:       const didChange = this._settings[key] !== newValue;
85:       // $FlowFixMe[object-this-reference]
86:       this._settings[key] = newValue;
87: 
88:       if (didChange) {
89:         subscriptions.forEach(sub => {
90:           if (sub.keys.indexOf(key) !== -1 && sub.callback) {
91:             sub.callback();
92:           }
93:         });
94:       }
95:     });
96:   },
97: };
98: 
99: RCTDeviceEventEmitter.addListener(
100:   'settingsUpdated',
101:   Settings._sendObservations.bind(Settings),
102: );
103: 
104: export default Settings;
```

## Turn 8

Thinking:

```
**Refining locale fallback**
```

Thinking:

```
**Checking native prepare behavior**
```

**read** (completed)

```json
{
  "path": "apps/mobile/node_modules/react-native/Libraries/Settings/RCTSettingsManager.mm"
}
```

Output:

```
Read file apps/mobile/node_modules/react-native/Libraries/Settings/RCTSettingsManager.mm, lines 1-124
1: /*
2:  * Copyright (c) Meta Platforms, Inc. and affiliates.
3:  *
4:  * This source code is licensed under the MIT license found in the
5:  * LICENSE file in the root directory of this source tree.
6:  */
7: 
8: #import <React/RCTSettingsManager.h>
9: 
10: #import <FBReactNativeSpec/FBReactNativeSpec.h>
11: #import <React/RCTBridge.h>
12: #import <React/RCTConvert.h>
13: #import <React/RCTEventDispatcherProtocol.h>
14: #import <React/RCTUtils.h>
15: 
16: #import "RCTSettingsPlugins.h"
17: 
18: @interface RCTSettingsManager () <NativeSettingsManagerSpec>
19: @end
20: 
21: @implementation RCTSettingsManager {
22:   BOOL _ignoringUpdates;
23:   NSUserDefaults *_defaults;
24: }
25: 
26: @synthesize moduleRegistry = _moduleRegistry;
27: 
28: RCT_EXPORT_MODULE()
29: 
30: + (BOOL)requiresMainQueueSetup
31: {
32:   return NO;
33: }
34: 
35: - (instancetype)init
36: {
37:   return [self initWithUserDefaults:[NSUserDefaults standardUserDefaults]];
38: }
39: 
40: - (instancetype)initWithUserDefaults:(NSUserDefaults *)defaults
41: {
42:   if ((self = [super init]) != nullptr) {
43:     _defaults = defaults;
44: 
45:     [[NSNotificationCenter defaultCenter] addObserver:self
46:                                              selector:@selector(userDefaultsDidChange:)
47:                                                  name:NSUserDefaultsDidChangeNotification
48:                                                object:_defaults];
49:   }
50:   return self;
51: }
52: 
53: - (facebook::react::ModuleConstants<JS::NativeSettingsManager::Constants>)constantsToExport
54: {
55:   return [self getConstants];
56: }
57: 
58: - (facebook::react::ModuleConstants<JS::NativeSettingsManager::Constants>)getConstants
59: {
60:   return facebook::react::typedConstants<JS::NativeSettingsManager::Constants>(
61:       {.settings = RCTJSONClean([_defaults dictionaryRepresentation])});
62: }
63: 
64: - (void)userDefaultsDidChange:(NSNotification *)note
65: {
66:   if (_ignoringUpdates) {
67:     return;
68:   }
69: 
70: #pragma clang diagnostic push
71: #pragma clang diagnostic ignored "-Wdeprecated-declarations"
72:   [[_moduleRegistry moduleForName:"EventDispatcher"]
73:       sendDeviceEventWithName:@"settingsUpdated"
74:                          body:RCTJSONClean([_defaults dictionaryRepresentation])];
75: #pragma clang diagnostic pop
76: }
77: 
78: /**
79:  * Set one or more values in the settings.
80:  * TODO: would it be useful to have a callback for when this has completed?
81:  */
82: - (void)setValues:(NSDictionary *)values
83: {
84:   _ignoringUpdates = YES;
85:   [values enumerateKeysAndObjectsUsingBlock:^(NSString *key, id json, BOOL *stop) {
86:     id plist = [RCTConvert NSPropertyList:json];
87:     if (plist != nullptr) {
88:       [self->_defaults setObject:plist forKey:key];
89:     } else {
90:       [self->_defaults removeObjectForKey:key];
91:     }
92:   }];
93: 
94:   [_defaults synchronize];
95:   _ignoringUpdates = NO;
96: }
97: 
98: /**
99:  * Remove some values from the settings.
100:  */
101: - (void)deleteValues:(NSArray *)keysRaw
102: {
103:   NSArray<NSString *> *keys = [RCTConvert NSStringArray:keysRaw];
104:   _ignoringUpdates = YES;
105:   for (NSString *key in keys) {
106:     [_defaults removeObjectForKey:key];
107:   }
108: 
109:   [_defaults synchronize];
110:   _ignoringUpdates = NO;
111: }
112: 
113: - (std::shared_ptr<facebook::react::TurboModule>)getTurboModule:
114:     (const facebook::react::ObjCTurboModule::InitParams &)params
115: {
116:   return std::make_shared<facebook::react::NativeSettingsManagerSpecJSI>(params);
117: }
118: 
119: @end
120: 
121: Class RCTSettingsManagerCls(void)
122: {
123:   return RCTSettingsManager.class;
124: }
```

## Turn 9

Thinking:

```
**Reviewing locale fallback behavior**
```

**read** (completed)

```json
{
  "path": "packages/client-runtime/src/voice-input/controller.test.ts",
  "offset": 150,
  "limit": 160
}
```

Output:

```
Read file packages/client-runtime/src/voice-input/controller.test.ts, lines 150-309
150:     expect(harness.commits).toEqual([
151:       { text: "hello new text", selection: { start: 14, end: 14 } },
152:     ]);
153:   });
154: 
155:   it("does not commit a late stream result after cancellation", async () => {
156:     const started = deferred<void>();
157:     const result = deferred<string>();
158:     const harness = createHarness({
159:       getTranscriber: () => ({
160:         prepare: async () =>
161:           preparedStreamingTranscription(() => {
162:             started.resolve();
163:             return result.promise;
164:           }),
165:       }),
166:     });
167:     harness.recorder.uri = null;
168:     await harness.controller.start();
169:     const pending = harness.controller.stop();
170:     await started.promise;
171:     harness.controller.cancel();
172:     result.resolve("late result");
173:     await pending;
174:     expect(harness.commits).toEqual([]);
175:     expect(harness.controller.currentState.phase).toBe("idle");
176:   });
177: 
178:   it("closes a prepared stream when the microphone cannot start", async () => {
179:     let signal: AbortSignal | undefined;
180:     const harness = createHarness({
181:       getTranscriber: () => ({
182:         prepare: async (options) => {
183:           signal = options.signal;
184:           return preparedStreamingTranscription(async () => "unused");
185:         },
186:       }),
187:     });
188:     harness.recorder.prepareToRecordAsync.mockRejectedValue(new Error("Microphone unavailable"));
189:     await harness.controller.start();
190:     expect(signal?.aborted).toBe(true);
191:     expect(harness.controller.currentState.phase).toBe("error");
192:   });
193: 
194:   it("commits the raw transcript once when cleanup is skipped", async () => {
195:     const started = deferred<void>();
196:     const processed = deferred<string>();
197:     const harness = createHarness({
198:       postProcess: async () => {
199:         started.resolve();
200:         return processed.promise;
201:       },
202:     });
203:     await harness.controller.start();
204:     const stopping = harness.controller.stop();
205:     await started.promise;
206:     expect(harness.controller.currentState.phase).toBe("post-processing");
207:     harness.controller.skipPostProcessing();
208:     await stopping;
209:     processed.resolve("late text");
210:     await processed.promise;
211:     expect(harness.commits).toEqual([
212:       { text: "hello new text", selection: { start: 14, end: 14 } },
213:     ]);
214:   });
215: 
216:   it("falls back to the raw transcript and reports a cleanup failure", async () => {
217:     const onPostProcessingError = vi.fn();
218:     const harness = createHarness({
219:       postProcess: async () => {
220:         throw new Error("provider failed");
221:       },
222:       onPostProcessingError,
223:     });
224:     await harness.controller.start();
225:     await harness.controller.stop();
226:     expect(harness.commits).toEqual([
227:       { text: "hello new text", selection: { start: 14, end: 14 } },
228:     ]);
229:     expect(onPostProcessingError).toHaveBeenCalledOnce();
230:   });
231: });
232: 
233: describe("resolveTranscriptCommit", () => {
234:   it.each([
235:     ["Hello", "world", "Hello world"],
236:     ["Hello", "世界", "Hello世界"],
237:     ["Hello", "𝟚", "Hello 𝟚"],
238:     ["你好", "世界", "你好世界"],
239:   ])(
240:     "preserves script boundaries with an autodetected language: %s + %s",
241:     (text, spoken, expected) => {
242:       const captured = draft({ text, selection: { start: text.length, end: text.length } });
243:       expect(resolveTranscriptCommit(captured, captured, spoken, "auto")).toMatchObject({
244:         kind: "commit",
245:         text: expected,
246:       });
247:     },
248:   );
249: 
250:   it.each([
251:     ["Korean", "코드를", 3, "검토해 주세요", "ko_KR", "코드를 검토해 주세요"],
252:     ["a su
… (2712 more characters in traces.json.gz)
```

**read** (completed)

```json
{
  "path": "docs/user/composer.md",
  "offset": 185,
  "limit": 40
}
```

Output:

```
Read file docs/user/composer.md, lines 185-224
185: and use **Attach again** or remove the missing file before sending.
186: 
187: ## Voice input on web and desktop
188: 
189: Use the composer's microphone or `mod+shift+d` to dictate into your draft. Audio
190: is transcribed on an environment you choose in **Settings → Voice**; nothing is
191: sent until you choose one. See [Voice input](./voice-input.md).
192: 
193: ## Voice input on mobile
194: 
195: Use the composer's microphone to record, then confirm to transcribe. Text is
196: inserted where your selection was when recording started, ready for you to review
197: and edit before sending.
198: 
199: By default, audio stays on the phone. Local transcription needs a supported iPhone
200: with iOS 26 or later, or Android 12 or later with compatible Google speech services.
201: To use a paired environment instead, open **Settings → Voice → Transcribe on**,
202: choose the environment, and confirm. Finished recordings go only to that environment,
203: even when a draft belongs to another one. This also works on phones without local
204: speech recognition. If the chosen environment disconnects, dictation stops; it never
205: switches hosts. Choose **This device** to revoke access and discard pending audio.
206: On Android, keep T3 Code open while recording and transcribing.
207: 
208: On-device dictation may need a network connection to download a speech model the
209: first time. After that it works offline for that language. iPhone dictates in the
210: first of your preferred languages (**Settings → General → Language & Region**)
211: that Apple’s speech model supports. If none is supported, it tries the app’s
212: language. Android transcribes on the device while you
213: record and finishes after you stop. Recordings can be up to five
214: minutes long. Canceling or an audio interruption discards the recording and
215: preserves your existing draft. Navigating to another screen keeps dictation active;
216: use the floating controls to finish or cancel. While recording, the screen stays
217: awake; it can sleep normally once recording stops.
218: 
219: Choose a preferred order in **Settings → Voice**. Voice input requests the first
220: connected microphone in the list. The list mixes kinds (built-in, other wired, other
221: Bluetooth, and CarPlay on iOS) with wired and Bluetooth devices you have dictated
222: with, listed by name. Drag to rank them together:
223: for example, put **Other Bluetooth** above your AirPods so a new headset is preferred
224: while the AirPods microphone stays low. By default, CarPlay comes after the built-in
[Output truncated. Continue reading with offset: 225]
```

**read** (error)

```json
{
  "path": "apps/mobile/src/native/voiceRecorder.ios.ts"
}
```

Output:

```
{"type":"tool.execution","message":"File not found: apps/mobile/src/native/voiceRecorder.ios.ts"}
```

**grep** (completed)

```json
{
  "pattern": "locale: \"auto\"|locale:.*language",
  "path": "apps/web/src/speech"
}
```

Output:

```
No matches found
```

## Turn 10

Thinking:

```
**Reviewing regression findings**
```

Thinking:

```
**Reviewing native test mocks**
```

```json
{
  "candidates": [
    {
      "file": "apps/mobile/src/native/voiceTranscription.ios.ts",
      "line": 67,
      "title": "A second preparation can overlap the cancelled native download",
      "body": "Cancel while a model download is pending, then immediately start and stop another recording in the same language. Cancellation releases the JavaScript wait but does not cancel Apple's native preparation, so the second prepare can encounter the first request's `.downloading` state. The native implementation resolves preparation even if `assetInstallationRequest` returns nil in that state; the second recording can then attempt transcription before the model is installed. The test mocks the second prepare as immediately successful and therefore cannot establish that this works with the native implementation.",
      "sure": 3
    },
    {
      "file": "apps/mobile/src/native/voiceTranscription.ios.ts",
      "line": 24,
      "title": "The fallback locale is not necessarily the app language",
      "body": "When none of the preferred languages has a speech model, the documented fallback is the app's English language. `Intl.DateTimeFormat().resolvedOptions().locale` instead reflects the runtime's formatting locale, which can also be an unsupported device locale. In that configuration the list contains no English fallback and dictation fails even though English is available. The test explicitly mocks this value as `en-US`, so it does not exercise that configuration.",
      "sure": 3
    },
    {
      "file": "packages/client-runtime/src/voice-input/controller.ts",
      "line": 140,
      "title": "Known-language spacing now inserts spaces at mixed-script boundaries",
      "body": "With an English transcription locale, append an English word to a draft ending in Chinese or Japanese text. The new Unicode `leftEdge` matches the existing CJK character and inserts a space; previously the English spacing rule only matched ASCII boundaries, preserving the adjacent scripts. The same applies on the right side of the caret and affects shared web and mobile insertion, not just the new iPhone path.",
      "sure": 4
    },
    {
      "file": "apps/mobile/src/native/voiceTranscription.ios.test.ts",
      "line": 231,
      "title": "The late-result assertion runs before the late result is handled",
      "body": "The cancellation cases resolve the first native preparation and immediately assert that no first-recording commit occurred, without yielding or awaiting the promise reactions caused by that resolution. A regression that commits in a continuation of the late native result can therefore occur after the assertion and after the test returns. The test needs to wait for the first request's continuation to settle before checking for a late commit.",
      "sure": 5
    }
  ]
}
```
