# Session 5: sweep

Model: anthropic/claude-opus-5-5 (high). Time: 5.8 min. Tokens: 64 input, 2130304 cached, 30747 output.

## Prompt

````markdown
You are the last reviewer of pull request #31801 in pingdotgg/t3code. Other reviewers already went through the change; their candidates are listed below. Your job is the gaps: find the defects that are not on that list. Another reviewer verifies every candidate afterwards, so a wrong candidate costs nothing and a missed bug is the expensive mistake. Return every candidate with a nameable failure scenario, even when you are unsure.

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

# Already reported

[0] apps/mobile/src/native/voiceTranscription.ios.test.ts:231 Wait for the cancelled native request before checking for a late commit
In the cancellation cases, the test resolves the first native preparation and immediately checks `dictation.commits`. Promise continuations run in later microtasks, so a regression that transcribes and commits after that resolution can still pass this assertion. The test needs to await the late continuation or another observable completion before asserting that the discarded clip never reaches the draft.

[1] apps/mobile/src/native/voiceTranscription.ios.test.ts:224 The second preparation mock does not model an in-progress model download
The retry test makes the second `prepare` resolve immediately while the first request for the same language remains pending. The real native implementation consults the shared Apple asset inventory and may encounter `.downloading`, then await an installation request or resolve if no request is returned. Consequently this mock cannot establish what happens when the second recording stops during the first download, including whether transcription starts before the model is installed or waits for that download.

[2] apps/mobile/src/native/voiceTranscription.ios.test.ts:231 Wait for the cancelled native request before asserting no late commit
The cancellation cases resolve the first native preparation request and immediately assert that no text was committed. Promise continuations run after those synchronous assertions, so an implementation that incorrectly commits the cancelled clip when preparation eventually resolves can still pass this test. Await the relevant continuation or another deterministic completion signal before checking the draft.

[3] packages/client-runtime/src/voice-input/controller.ts:142 Avoid inserting a space before dictated punctuation in newly supported locales
For a non-English space-separated locale, dictating punctuation at the end of an existing word now inserts a space before it: for example, a French draft `Bonjour` and transcript `.` become `Bonjour .`. Previously non-English locales did not take this spacing path, so the same insertion produced `Bonjour.`. The new boundary check examines the existing text but not whether the replacement begins with punctuation.

[4] apps/mobile/src/native/voiceTranscription.ios.ts:115 A second preparation can report ready while the first download is still running
If a user cancels while the first speech-model download is pending and immediately records again, the new request is independent at the JavaScript level, but it still targets the same native AssetInventory. The bundled AppleTranscription implementation handles `.downloading` by requesting an installation and resolving even if `assetInstallationRequest` returns nil; it does not verify that the assets are installed before resolving. In that case the second clip can reach native transcription before its model is ready and fail. The new test mocks the second `prepare` as immediately successful and `transcribe` as always successful, so it cannot detect this native behavior.

[5] apps/mobile/src/native/voiceTranscription.ios.ts:67 A second preparation can overlap the cancelled native download
Cancel while a model download is pending, then immediately start and stop another recording in the same language. Cancellation releases the JavaScript wait but does not cancel Apple's native preparation, so the second prepare can encounter the first request's `.downloading` state. The native implementation resolves preparation even if `assetInstallationRequest` returns nil in that state; the second recording can then attempt transcription before the model is installed. The test mocks the second prepare as immediately successful and therefore cannot establish that this works with the native implementation.

[6] apps/mobile/src/native/voiceTranscription.ios.ts:24 The fallback locale is not necessarily the app language
When none of the preferred languages has a speech model, the documented fallback is the app's English language. `Intl.DateTimeFormat().resolvedOptions().locale` instead reflects the runtime's formatting locale, which can also be an unsupported device locale. In that configuration the list contains no English fallback and dictation fails even though English is available. The test explicitly mocks this value as `en-US`, so it does not exercise that configuration.

[7] packages/client-runtime/src/voice-input/controller.ts:140 Known-language spacing now inserts spaces at mixed-script boundaries
With an English transcription locale, append an English word to a draft ending in Chinese or Japanese text. The new Unicode `leftEdge` matches the existing CJK character and inserts a space; previously the English spacing rule only matched ASCII boundaries, preserving the adjacent scripts. The same applies on the right side of the caret and affects shared web and mobile insertion, not just the new iPhone path.

[8] apps/mobile/src/native/voiceTranscription.ios.test.ts:231 The late-result assertion runs before the late result is handled
The cancellation cases resolve the first native preparation and immediately assert that no first-recording commit occurred, without yielding or awaiting the promise reactions caused by that resolution. A regression that commits in a continuation of the late native result can therefore occur after the assertion and after the test returns. The test needs to wait for the first request's continuation to settle before checking for a late commit.

# Your pass

Read the diff and the whole enclosing function of each hunk yourself. Do not re-report, re-derive or re-confirm anything on the list above; a candidate is new only when its trigger or its wrong result differs from every listed one. Use these ways of looking, and spend your time where the list is thin:

- Read every hunk of the diff. Then read the whole enclosing function of each hunk, not only the changed lines. For every line ask: what input, state, timing or platform makes this line wrong? Look for inverted or incomplete conditions, off-by-one, a missing await, a falsy value treated as absent, the wrong variable after a copy-paste, an error swallowed where it should propagate, a value read before it is set. Two principles apply everywhere: anything shown to a user or stored as a result must be computed from what happened, not from what was requested; and a stand-in for real code (a mock, stub or fixture) must behave like the thing it replaces in every way a test depends on.
- For every line the diff deletes or replaces, name the check or behavior it enforced, then find where the new code enforces it again. If nowhere, that is a candidate: a dropped guard, a lost error path, a narrowed validation, a deleted test case. Then apply the sibling principle: a guard that protects one way of reaching a state must protect every way of reaching it. For each guard the change adds or keeps, list the other paths that reach the same state and check each one.
- For every function the diff changes or adds, `rg` its name and list every caller and every callee. Read each caller: does the new precondition, return shape, error or ordering break it? Read each callee: does the change call something that cannot handle this input? Apply the specificity principle: a check must be as specific as the action it guards. When the code checks a general property and then performs a specific operation, enumerate every target that passes the check and confirm each supports that operation. Also look for code that is written and tested but reached by nothing in production.
- For every condition the change adds or changes, enumerate the states its inputs can be in and check each: absent, empty, default, repeated, stale, unauthorized, disabled, concurrent, reordered, partially failed. Three principles need a direct question each time they apply. Attribution: when several operations run together and one result is handled afterwards, the handler must know which operation it came from; ask what each possible source does to the handling, and whether a less important failure can hide a more important result. Aggregation: when a value is computed from several items, every decision about those items must use it; a decision that reads one item while a combined value exists is a candidate. Lifetime: state that belongs to one lifetime must start fresh when the next begins; anything kept in a longer-lived scope than the thing it describes is a candidate. Shared or saved state gets one more question: what else reads or writes it, and when?

Go through every changed file before you answer. Test code, mocks and evaluation harnesses are in scope.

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
wc -l packages/client-runtime/src/voice-input/controller.ts; rg -n "start\?|\.start\(|liveTranscription|transcription\.start|streaming" packages/client-runtime/src/voice-input/controller.ts
```

Output:

```
     683 packages/client-runtime/src/voice-input/controller.ts
239:  private liveTranscription: Promise<{ text: string | null } | { error: unknown }> | null = null;
343:      if (this.transcription.start && this.recordingUri) {
344:        const start = this.transcription.start;
346:        this.liveTranscription = runTranscriptionOperation(() =>
495:        (!transcription.streaming && !recordingUri) ||
507:        const live = this.liveTranscription ? await this.liveTranscription : null;
512:            transcription.streaming
513:              ? transcription.streaming.finish({ signal })
520:            !this.liveTranscription &&
521:            !transcription.streaming &&
622:    await this.liveTranscription;
623:    this.liveTranscription = null;

```

## Turn 2

**read** (completed)

```json
{
  "path": "packages/client-runtime/src/voice-input/controller.ts",
  "offset": 230,
  "limit": 454
}
```

Output:

```
Read file packages/client-runtime/src/voice-input/controller.ts, lines 230-683
230: 
231: const IDLE_STATE: VoiceInputState = { phase: "idle", error: null, errorAction: null };
232: 
233: export class VoiceInputController {
234:   private readonly dependencies: VoiceInputControllerDependencies;
235:   private state: VoiceInputState = IDLE_STATE;
236:   private operationToken = 0;
237:   private sessionToken: VoiceInputSession | null = null;
238:   private transcription: PreparedVoiceTranscription | null = null;
239:   private liveTranscription: Promise<{ text: string | null } | { error: unknown }> | null = null;
240:   private transcriptionAbortController: AbortController | null = null;
241:   private postProcessingAbortController: AbortController | null = null;
242:   private skipPostProcessingRequested = false;
243:   private capturedDraft: VoiceDraftSnapshot | null = null;
244:   private recordingUri: string | null = null;
245:   private readonly ownedRecordingUris = new Set<string>();
246:   private recordingConfigured = false;
247:   private finishing = false;
248:   private retryRecording: {
249:     uri: string;
250:     ownerKey: string;
251:     transcription: PreparedVoiceTranscription;
252:   } | null = null;
253: 
254:   constructor(dependencies: VoiceInputControllerDependencies) {
255:     this.dependencies = dependencies;
256:   }
257: 
258:   get currentState(): VoiceInputState {
259:     return this.state;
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
3
… (13486 more characters in traces.json.gz)
```

## Turn 3

**read** (completed)

```json
{
  "path": "packages/client-runtime/src/voice-input/controller.ts",
  "limit": 230
}
```

Output:

```
Read file packages/client-runtime/src/voice-input/controller.ts, lines 1-230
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
… (4422 more characters in traces.json.gz)
```

## Turn 4

**grep** (completed)

```json
{
  "pattern": "retryFailedRecording|getLocalVoiceTranscriber|\\.locale\\b",
  "path": "apps/mobile/src"
}
```

Output:

```
Found 20 matches
/work/apps/mobile/src/native/voiceTranscription.ts:
  Line 3: export async function getLocalVoiceTranscriber(): Promise<VoiceTranscriber | null> {


/work/apps/mobile/src/native/voiceTranscription.ios.test.ts:
  Line 34: import { getLocalVoiceTranscriber } from "./voiceTranscription.ios";

  Line 59:   const transcriber = (await getLocalVoiceTranscriber())!;

  Line 64:       return { text, locale: prepared.locale };

  Line 83:       prepare: async (options) => (await getLocalVoiceTranscriber())!.prepare(options),

  Line 117: describe("getLocalVoiceTranscriber", () => {

  Line 252:     const prepared = await (await getLocalVoiceTranscriber())!.prepare(options);


/work/apps/mobile/src/native/voiceTranscription.ios.ts:
  Line 24:   return [...new Set([...preferred, Intl.DateTimeFormat().resolvedOptions().locale])];

  Line 47: export async function getLocalVoiceTranscriber(): Promise<VoiceTranscriber | null> {


/work/apps/mobile/src/native/voiceTranscription.android.test.ts:
  Line 31: import { createLiveVoiceRecorder, getLocalVoiceTranscriber } from "./voiceTranscription.android";

  Line 48:     const result = Promise.resolve(getLocalVoiceTranscriber()).then((transcriber) => {

  Line 73:   const transcriber = await getLocalVoiceTranscriber();


/work/apps/mobile/src/native/voiceTranscription.android.ts:
  Line 47: export async function getLocalVoiceTranscriber(): Promise<VoiceTranscriber | null> {

  Line 57:         locale: prepared.locale,

  Line 62:                   startLive(id, uri, prepared.locale, prepared.mode),

  Line 68:             module.transcribe(id, uri, prepared.locale, prepared.mode),


/work/apps/mobile/src/features/threads/McpAppWebView.tsx:
  Line 300:         locale: Intl.DateTimeFormat().resolvedOptions().locale,


/work/apps/mobile/src/features/voice-input/VoiceInputProvider.tsx:
  Line 16: import { getLocalVoiceTranscriber } from "../../native/voiceTranscription";

  Line 64:   read: () => getLocalVoiceTranscriber().catch(() => null),


/work/apps/mobile/src/features/settings/SettingsVoiceModelsRouteScreen.tsx:
  Line 33:   const language = new Intl.DateTimeFormat().resolvedOptions().locale.split("-")[0]!.toLowerCase();

```

## Turn 5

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
  "path": "apps/mobile/src/features/settings/SettingsVoiceModelsRouteScreen.tsx"
}
```

Output:

```
Read file apps/mobile/src/features/settings/SettingsVoiceModelsRouteScreen.tsx, lines 1-102
1: import { useAtomValue } from "@effect/atom-react";
2: import type { StaticScreenProps } from "@react-navigation/native";
3: import type { EnvironmentId } from "@t3tools/contracts";
4: import { AsyncResult } from "effect/reactivity";
5: import { useState } from "react";
6: import { FlatList, Platform, View } from "react-native";
7: 
8: import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
9: import { AppText as Text } from "../../components/ui/AppText";
10: import { EmptyState } from "../../components/ui/EmptyState";
11: import { cn } from "../../lib/cn";
12: import { useEnvironments } from "../../state/environments";
13: import { voiceSpeechBenchmarksAtom } from "../voice-input/voiceDestination";
14: import { PullRequestSearchSheet } from "../pull-requests/PullRequestSearchSheet";
15: import { useVoiceModels, VoiceModelRow } from "./VoiceModelSection";
16: 
17: export function SettingsVoiceModelsRouteScreen({
18:   route,
19: }: StaticScreenProps<{ readonly environmentId: EnvironmentId }>) {
20:   const { environments } = useEnvironments();
21:   const label =
22:     environments.find((environment) => environment.environmentId === route.params.environmentId)
23:       ?.label ?? "This environment";
24:   const voice = useVoiceModels(route.params.environmentId, label);
25:   const benchmarks = new Map(
26:     (
27:       AsyncResult.getOrElse(
28:         useAtomValue(voiceSpeechBenchmarksAtom(route.params.environmentId)),
29:         () => null,
30:       )?.models ?? []
31:     ).map((model) => [model.id, model.benchmark]),
32:   );
33:   const language = new Intl.DateTimeFormat().resolvedOptions().locale.split("-")[0]!.toLowerCase();
34:   const [query, setQuery] = useState("");
35:   const needle = query.trim().toLowerCase();
36:   // Catalog order, not state order: re-sorting when a download finishes would move rows under a tap.
37:   const models = voice.models
38:     .map((model) => {
39:       const benchmark = benchmarks.get(model.id);
40:       return benchmark ? { ...model, benchmark } : model;
41:     })
42:     .filter((model) =>
43:       `${model.name} ${model.description} ${model.languages.join(" ")}`
44:         .toLowerCase()
45:         .includes(needle),
46:     );
47:   return (
48:     <PullRequestSearchSheet
49:       title="Transcription models"
50:       placeholder="Search models or languages"
51:       closeAccessibilityLabel="Close transcription models"
52:       clearAccessibilityLabel="Clear model search"
53:       query={query}
54:       onQueryChange={setQuery}
55:     >
56:       {({ paddingBottom }) => (
57:         <FlatList
58:           data={models}
59:           keyExtractor={(model) => model.id}
60:           className="flex-1"
61:           contentInsetAdjustmentBehavior="automatic"
62:           automaticallyAdjustKeyboardInsets={Platform.OS === "ios"}
63:           keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
64:           keyboardShouldPersistTaps="handled"
65:           showsVerticalScrollIndicator={false}
66:           contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 16, paddingBottom }}
67:           ListHeaderComponent={
68:             voice.canManage ? undefined : (
69:               <Text className="pb-3 text-xs text-foreground-muted">
70:                 This connection can’t change settings on {label}.
71:               </Text>
72:             )
73:           }
74:           renderItem={({ item, index }) => (
75:             <View
76:               className={cn(
77:                 "overflow-hidden",
78:                 index === 0 && "rounded-t-2xl",
79:                 index === models.length - 1 && "rounded-b-2xl",
80:               )}
81:             >
82:               <VoiceModelRow model={item} voice={voice} separated={index > 0} language={language} />
83:             </View>
84:           )}
85:           L
… (569 more characters in traces.json.gz)
```

## Turn 6

**grep** (completed)

```json
{
  "pattern": "retryFailedRecording|locale",
  "path": "apps/mobile/src/features/voice-input"
}
```

Output:

```
Found 7 matches
/work/apps/mobile/src/features/voice-input/lazyVoiceRecorder.test.ts:
  Line 136:           prepare: async () => ({ locale: "en-US", transcribe: async () => "text" }),


/work/apps/mobile/src/features/voice-input/environmentTranscriber.ts:
  Line 29:       const locale = await input.prepare(signal);

  Line 32:         locale,


/work/apps/mobile/src/features/voice-input/voiceInputSession.test.ts:
  Line 57:     locale: "en-US",

  Line 216:           locale: "en-US",

  Line 234:       preparation.resolve({ locale: "en-US", transcribe: async () => "spoken text" });

  Line 350:     preparation.resolve({ locale: "en-US", transcribe: async () => "old transcript" });

```

**grep** (completed)

```json
{
  "pattern": "retryFailedRecording|locale:",
  "path": "apps/web/src"
}
```

Output:

```
Found 7 matches
/work/apps/web/src/timestampFormat.ts:
  Line 56: function resolveWeekStartsOn(locale: string | undefined): WeekdayIndex | undefined {

  Line 101: // Deliberately not the host locale: the tooltip's ordinal suffix and


/work/apps/web/src/speech/browserPcmCapture.browser.test.ts:
  Line 12:     async () => ({ locale: "en", transcribe: async () => "" }),


/work/apps/web/src/speech/useEnvironmentSpeechInput.browser.test.tsx:
  Line 149:             locale: "en",


/work/apps/web/src/speech/useEnvironmentSpeechInput.ts:
  Line 313:       retryFailedRecording: true,


/work/apps/web/src/components/settings/SettingsPanels.tsx:
  Line 131:   locale: "System default",


/work/apps/web/src/components/chat/McpAppFrame.tsx:
  Line 239:         locale: navigator.language,

```

**grep** (completed)

```json
{
  "pattern": "locale",
  "path": "packages/client-runtime/src/voice-input"
}
```

Output:

```
Found 10 matches
/work/packages/client-runtime/src/voice-input/transcription.ts:
  Line 13:   readonly locale: string;

  Line 31:   "unsupported-locale",


/work/packages/client-runtime/src/voice-input/controller.ts:
  Line 116:   locale: string,

  Line 133:   const language = locale.split(/[-_]/)[0]!.toLowerCase();

  Line 216:   if (errorCode(error) === "unsupported-locale") {

  Line 574:         transcription.locale,


/work/packages/client-runtime/src/voice-input/controller.test.ts:
  Line 38:   return { locale: "en-US", transcribe };

  Line 259:     (_case, text, caret, spoken, locale, expected) => {

  Line 261:       expect(resolveTranscriptCommit(captured, captured, spoken, locale)).toMatchObject({

  Line 547:         prepare: async () => ({ locale: "en-US", start, transcribe }),

```

## Turn 7

**read** (completed)

```json
{
  "path": "apps/mobile/src/features/voice-input/environmentTranscriber.ts"
}
```

Output:

```
Read file apps/mobile/src/features/voice-input/environmentTranscriber.ts, lines 1-62
1: import {
2:   VoiceTranscriptionError,
3:   VOICE_RECORDING_LIMIT_SECONDS,
4:   throwIfVoiceTranscriptionAborted,
5:   type VoiceTranscriber,
6: } from "@t3tools/client-runtime/voice-input";
7: 
8: const pcmBytesPerSecond = 16_000 * 2;
9: const maxPcmBytes = pcmBytesPerSecond * VOICE_RECORDING_LIMIT_SECONDS;
10: 
11: export function createEnvironmentTranscriber(input: {
12:   readonly canSend: () => boolean;
13:   readonly prepare: (signal: AbortSignal) => Promise<string>;
14:   readonly decode: (uri: string) => Promise<Uint8Array>;
15:   readonly upload: (pcm: Uint8Array, signal: AbortSignal) => Promise<string>;
16: }): VoiceTranscriber {
17:   function check(signal: AbortSignal) {
18:     throwIfVoiceTranscriptionAborted(signal);
19:     if (!input.canSend()) {
20:       throw new VoiceTranscriptionError({
21:         code: "cancelled",
22:         message: "Your transcription choice changed.",
23:       });
24:     }
25:   }
26:   return {
27:     async prepare({ signal }) {
28:       check(signal);
29:       const locale = await input.prepare(signal);
30:       check(signal);
31:       return {
32:         locale,
33:         async transcribe(uri, { signal }) {
34:           check(signal);
35:           const decoded = await input.decode(uri);
36:           check(signal);
37:           if (
38:             !decoded.length ||
39:             decoded.length % 2 ||
40:             decoded.length > maxPcmBytes + pcmBytesPerSecond
41:           ) {
42:             throw new VoiceTranscriptionError({
43:               code: "transcription-failed",
44:               message: "This recording couldn’t be read. Try recording again.",
45:             });
46:           }
47:           // A timed native stop can include a final encoder packet beyond the recording limit.
48:           const bytes = decoded.subarray(0, maxPcmBytes);
49:           const samples =
50:             bytes.byteOffset % 2 === 0
51:               ? new Int16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 2)
52:               : new Int16Array(Uint8Array.from(bytes).buffer);
53:           const pcm = new Float32Array(samples.length);
54:           for (let i = 0; i < samples.length; i++) pcm[i] = samples[i]! / 32768;
55:           const text = await input.upload(new Uint8Array(pcm.buffer), signal);
56:           check(signal);
57:           return text;
58:         },
59:       };
60:     },
61:   };
62: }
```

**grep** (completed)

```json
{
  "pattern": "locale",
  "path": "apps/web/src/speech"
}
```

Output:

```
Found 5 matches
/work/apps/web/src/speech/browserPcmCapture.browser.test.ts:
  Line 12:     async () => ({ locale: "en", transcribe: async () => "" }),


/work/apps/web/src/speech/useEnvironmentSpeechInput.browser.test.tsx:
  Line 149:             locale: "en",


/work/apps/web/src/speech/browserVoiceInput.ts:
  Line 42:     const locale =

  Line 73:       return { locale, transcribe: transcribeRecording };

  Line 77:       locale,

```

**grep** (completed)

```json
{
  "pattern": "createEnvironmentTranscriber|prepare: async|prepare:\\s",
  "path": "apps",
  "include": "*.ts*"
}
```

Output:

```
Found 39 matches
/work/apps/desktop/src/electron/WindowsForegroundFocusThread.ts:
  Line 19:   readonly prepare: (target: WindowsForegroundFocusTarget) => Promise<boolean>;

  Line 37:   prepare: async () => false,

  Line 136:     prepare: (target) => request("prepare", target),


/work/apps/desktop/src/electron/ElectronWindow.test.ts:
  Line 96:       prepare: windowsForegroundPrepareMock,


/work/apps/mobile/src/connection/platform.ts:
  Line 231:           prepare: Effect.fn("ClientCapabilities.SshEnvironmentGateway.prepare")(() =>


/work/apps/mobile/src/native/voiceTranscription.ios.test.ts:
  Line 9:   prepare: vi.fn<(locale: string) => Promise<string>>(),

  Line 23:     prepare: mocks.prepare,

  Line 83:       prepare: async (options) => (await getLocalVoiceTranscriber())!.prepare(options),


/work/apps/mobile/src/native/voiceTranscription.android.test.ts:
  Line 5:   prepare: vi.fn<(id: number) => Promise<{ locale: string; mode: number }>>(),


/work/apps/mobile/src/native/voiceTranscription.android.ts:
  Line 51:     prepare: async ({ signal }) => {


/work/apps/web/src/connection/platform.ts:
  Line 388:       prepare: Effect.fn("web.connectionPlatform.ssh.prepare")(function* (input) {


/work/apps/mobile/src/native/voiceTranscription.ios.ts:
  Line 51:   return { prepare: (options) => prepareVoiceTranscription(locales, options) };


/work/apps/web/src/composer-rich-text-doc.ts:
  Line 1232: export function splitOrLiftListItem(editor: Editor, prepare: Command): boolean {


/work/apps/web/src/speech/useEnvironmentSpeechInput.browser.test.tsx:
  Line 145:         prepare: async () => {


/work/apps/web/src/speech/browserPcmCapture.ts:
  Line 20:   prepare: (options: VoiceTranscriptionOptions) => Promise<PreparedBrowserTranscription>,

  Line 171:       prepare: async (options: VoiceTranscriptionOptions) => {


/work/apps/mobile/src/state/threadOutboxDelivery.permissions.test.ts:
  Line 26:   prepare: vi.fn(),


/work/apps/mobile/src/features/voice-input/environmentTranscriber.test.ts:
  Line 3: import { createEnvironmentTranscriber } from "./environmentTranscriber";

  Line 9:   const transcriber = createEnvironmentTranscriber({

  Line 11:     prepare: async () => "en",

  Line 29:   const transcriber = createEnvironmentTranscriber({

  Line 31:     prepare: async () => "en",

  Line 57:   const recording = await createEnvironmentTranscriber({

  Line 59:     prepare: async () => "en",


/work/apps/mobile/src/features/voice-input/lazyVoiceRecorder.test.ts:
  Line 136:           prepare: async () => ({ locale: "en-US", transcribe: async () => "text" }),


/work/apps/mobile/src/features/voice-input/environmentTranscriber.ts:
  Line 11: export function createEnvironmentTranscriber(input: {

  Line 13:   readonly prepare: (signal: AbortSignal) => Promise<string>;


/work/apps/mobile/src/features/voice-input/voiceDestination.ts:
  Line 26: import { createEnvironmentTranscriber } from "./environmentTranscriber";

  Line 96:   return createEnvironmentTranscriber({

  Line 98:     prepare: async (signal) => {


/work/apps/web/src/components/settings/AcpRegistrySearchStep.browser.test.tsx:
  Line 14:   prepare: vi.fn(),


/work/apps/web/src/components/settings/AcpRegistrySearchStep.tsx:
  Line 101:     prepare: async (


/work/apps/server/src/pullRequest/PullRequestReviewGuideService.test.ts:
  Line 261:   readonly prepare: (

  Line 399:           prepare: (repositories, workspace) =>


/work/apps/server/src/htmlRender/HtmlRender.ts:
  Line 123:     readonly prepare: (html: string) => Effect.Effect<string, HtmlRenderPrepareError>;


/work/apps/mobile/src/features/cloud/cloudAccountService.ts:
  Line 95:   prepare: async ({ source, accountId, isCurrent }) => {


/work/apps/server/src/triage/TriageService.ts:
  Line 34:     readonly prepare: (

  Line 188:   const prepare: TriageService["Service"]["prepare"] = Effect.fn("TriageService.prepare")(


/work/apps/server/src/provider/AcpRegistryProbe.test.ts:
  Line 327:       pre
… (42 more characters in traces.json.gz)
```

## Turn 8

**read** (completed)

```json
{
  "path": "apps/mobile/src/features/voice-input/voiceDestination.ts",
  "offset": 80,
  "limit": 50
}
```

Output:

```
Read file apps/mobile/src/features/voice-input/voiceDestination.ts, lines 80-129
80:           Effect.provideService(FetchHttpClient.Fetch, async (url, options) => {
81:             if (signal?.aborted || !canSend())
82:               throw new VoiceTranscriptionError({
83:                 code: "cancelled",
84:                 message: "Your transcription choice changed.",
85:               });
86:             return expoFetch(url, { ...options, redirect: "error" });
87:           }),
88:           Effect.provide(context),
89:         ),
90:       ),
91:     ),
92:     { signal },
93:   );
94: }
95: function environmentTranscriber(prepared: PreparedConnection, canSend: () => boolean) {
96:   return createEnvironmentTranscriber({
97:     canSend,
98:     prepare: async (signal) => {
99:       const status = await runSpeech(getEnvironmentSpeechStatus(prepared), signal, canSend);
100:       if (!status.supported)
101:         throw new VoiceTranscriptionError({ code: "unavailable", message: status.reason });
102:       if (status.state === "missing-model")
103:         throw new VoiceTranscriptionError({
104:           code: "unavailable",
105:           message:
106:             "Install a transcription model for this environment in Settings → Voice, then try again.",
107:         });
108:       return status.languages
109:         ? effectiveSpeechLanguage(
110:             {
111:               languages: status.languages,
112:               supportsLanguageDetection: status.supportsLanguageDetection ?? false,
113:             },
114:             "auto",
115:           )
116:         : "auto";
117:     },
118:     decode: (uri) => {
119:       if (!native?.decodeRecording)
120:         throw new VoiceTranscriptionError({
121:           code: "unavailable",
122:           message: "Update T3 Code to transcribe on an environment.",
123:         });
124:       return native.decodeRecording(uri);
125:     },
126:     upload: async (pcm, signal) =>
127:       (
128:         await runSpeech(
129:           transcribeEnvironmentPcm(prepared, pcm, DEFAULT_SPEECH_TRANSCRIPTION_OPTIONS, canSend),
[Output truncated. Continue reading with offset: 130]
```

**read** (completed)

```json
{
  "path": "apps/web/src/speech/browserVoiceInput.ts"
}
```

Output:

```
Read file apps/web/src/speech/browserVoiceInput.ts, lines 1-89
1: import { effectiveSpeechLanguage } from "@t3tools/shared/speech";
2: import {
3:   getEnvironmentSpeechStatus,
4:   getEnvironmentSpeechStreamUrl,
5:   openSpeechStream,
6:   throwIfVoiceTranscriptionAborted,
7:   transcribeEnvironmentPcm,
8:   VoiceTranscriptionError,
9:   type VoiceTranscriptionOptions,
10: } from "@t3tools/client-runtime/voice-input";
11: import type { PreparedConnection } from "@t3tools/client-runtime/connection";
12: import type { SpeechTranscriptionOptions, SpeechStreamText } from "@t3tools/contracts";
13: 
14: import { runtime } from "../lib/runtime";
15: import { createBrowserPcmCapture } from "./browserPcmCapture";
16: 
17: export function createBrowserVoiceInputPlatform(input: {
18:   readonly prepared: PreparedConnection;
19:   readonly hasAudioConsent: () => boolean;
20:   readonly getTranscriptionOptions: () => SpeechTranscriptionOptions;
21:   readonly getMicrophoneId: () => string;
22:   readonly onLevel: (level: number) => void;
23:   readonly onDurationLimit: () => void;
24:   readonly onText: (text: SpeechStreamText) => void;
25:   readonly onError: (message: string) => void;
26: }) {
27:   return createBrowserPcmCapture(input, async (options) => {
28:     const recordingOptions = input.getTranscriptionOptions();
29:     const status = await runtime.runPromise(getEnvironmentSpeechStatus(input.prepared), options);
30:     throwIfVoiceTranscriptionAborted(options.signal);
31:     if (!status.supported)
32:       throw new VoiceTranscriptionError({ code: "unavailable", message: status.reason });
33:     const language = status.languages
34:       ? effectiveSpeechLanguage(
35:           {
36:             languages: status.languages,
37:             supportsLanguageDetection: status.supportsLanguageDetection ?? false,
38:           },
39:           recordingOptions.speechLanguage,
40:         )
41:       : "auto";
42:     const locale =
43:       !status.supportsStreaming &&
44:       status.supportsTranslation &&
45:       recordingOptions.speechTranslateToEnglish
46:         ? "en"
47:         : language;
48:     const transcribeRecording = async (
49:       uri: string,
50:       { signal: transcriptionSignal }: VoiceTranscriptionOptions,
51:     ) => {
52:       try {
53:         const response = await fetch(uri, { signal: transcriptionSignal });
54:         const pcm = new Uint8Array(await response.arrayBuffer());
55:         const result = await runtime.runPromise(
56:           transcribeEnvironmentPcm(input.prepared, pcm, recordingOptions, input.hasAudioConsent),
57:           {
58:             signal: transcriptionSignal,
59:           },
60:         );
61:         throwIfVoiceTranscriptionAborted(transcriptionSignal);
62:         return result.text;
63:       } catch (cause) {
64:         throwIfVoiceTranscriptionAborted(transcriptionSignal);
65:         throw new VoiceTranscriptionError({
66:           code: "transcription-failed",
67:           message: "Voice transcription on this environment failed.",
68:           cause,
69:         });
70:       }
71:     };
72:     if (!status.supportsStreaming && !status.supportsBufferedStreaming) {
73:       return { locale, transcribe: transcribeRecording };
74:     }
75:     const url = await runtime.runPromise(getEnvironmentSpeechStreamUrl(input.prepared), options);
76:     return {
77:       locale,
78:       transcribe: transcribeRecording,
79:       streaming: openSpeechStream({
80:         url,
81:         canSend: input.hasAudioConsent,
82:         options: recordingOptions,
83:         signal: options.signal,
84:         onText: input.onText,
85:         onError: (error) => input.onError(error.message),
86:       }),
87:     };
88:   });
89: }
```

## Turn 9

**shell** (completed)

```sh
d=$(node -e "console.log(require('path').dirname(require.resolve('@react-native-ai/apple/package.json')))" 2>/dev/null || true); echo $d; cd apps/mobile; d=$(node -e "console.log(require('path').dirname(require.resolve('@react-native-ai/apple/package.json')))"); echo $d; rg -n -i "transcri" $d/ios -l | head; 
```

Output:

```

~/Documents/evals/code-review/.cache/checkouts/31801/node_modules/.pnpm/@react-native-ai+apple@0.12.0_patch_hash=2d09870c2848d185cb05b53ed823a46e12dba519324d8d_8402b6ab561fb9b4fe0817adb20df097/node_modules/@react-native-ai/apple
~/Documents/evals/code-review/.cache/checkouts/31801/node_modules/.pnpm/@react-native-ai+apple@0.12.0_patch_hash=2d09870c2848d185cb05b53ed823a46e12dba519324d8d_8402b6ab561fb9b4fe0817adb20df097/node_modules/@react-native-ai/apple/ios/AppleLLMImpl.swift
~/Documents/evals/code-review/.cache/checkouts/31801/node_modules/.pnpm/@react-native-ai+apple@0.12.0_patch_hash=2d09870c2848d185cb05b53ed823a46e12dba519324d8d_8402b6ab561fb9b4fe0817adb20df097/node_modules/@react-native-ai/apple/ios/transcription/AppleTranscription.mm
~/Documents/evals/code-review/.cache/checkouts/31801/node_modules/.pnpm/@react-native-ai+apple@0.12.0_patch_hash=2d09870c2848d185cb05b53ed823a46e12dba519324d8d_8402b6ab561fb9b4fe0817adb20df097/node_modules/@react-native-ai/apple/ios/transcription/AppleTranscriptionImpl.swift

```

## Turn 10

**shell** (completed)

```sh
cd apps/mobile; d=$(node -e "console.log(require('path').dirname(require.resolve('@react-native-ai/apple/package.json')))"); cat $d/ios/transcription/AppleTranscriptionImpl.swift; cat $d/ios/transcription/AppleTranscription.mm | head -80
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
        
… (4421 more characters in traces.json.gz)
```

## Turn 11

**grep** (completed)

```json
{
  "pattern": "preparing|transcribing",
  "path": "apps/mobile/src/features/voice-input"
}
```

Output:

```
Found 8 matches
/work/apps/mobile/src/features/voice-input/voiceInputPresentation.ts:
  Line 35:     case "preparing":

  Line 55:     case "transcribing":


/work/apps/mobile/src/features/voice-input/voiceInputSession.ts:
  Line 226:   return phase === "preparing" || phase === "recording";


/work/apps/mobile/src/features/voice-input/lazyVoiceRecorder.test.ts:
  Line 12:   // Like expo-audio on Android, preparing again requires a stop in between.


/work/apps/mobile/src/features/voice-input/voiceInputSession.test.ts:
  Line 195:   it.each(["preparing", "recording", "transcribing"] as const)(

  Line 214:       if (phase !== "preparing") {

  Line 224:       if (phase === "transcribing") {


/work/apps/mobile/src/features/voice-input/voiceRecordingPermission.ts:
  Line 15:       // Android's permission activity backgrounds the app; resume before preparing Google's model.

```

## Turn 12

**read** (completed)

```json
{
  "path": "apps/mobile/src/features/voice-input/voiceInputPresentation.ts"
}
```

Output:

```
Read file apps/mobile/src/features/voice-input/voiceInputPresentation.ts, lines 1-66
1: import type { VoiceInputState } from "@t3tools/client-runtime/voice-input";
2: 
3: export type VoiceComposerPresentation = {
4:   readonly leadingAction: "cancel" | null;
5:   readonly trailingAction: "mic" | "confirm";
6:   readonly showsSend: boolean;
7:   readonly statusKind: "active" | "error" | null;
8:   readonly statusLabel: string | null;
9:   readonly confirmationEnabled: boolean;
10: };
11: 
12: export function resolveVoiceComposerPresentation(
13:   state: VoiceInputState,
14:   elapsedSeconds: number,
15: ): VoiceComposerPresentation {
16:   switch (state.phase) {
17:     case "idle":
18:       return {
19:         leadingAction: null,
20:         trailingAction: "mic",
21:         showsSend: true,
22:         statusKind: null,
23:         statusLabel: null,
24:         confirmationEnabled: false,
25:       };
26:     case "error":
27:       return {
28:         leadingAction: null,
29:         trailingAction: "mic",
30:         showsSend: true,
31:         statusKind: "error",
32:         statusLabel: state.error,
33:         confirmationEnabled: false,
34:       };
35:     case "preparing":
36:       return {
37:         leadingAction: "cancel",
38:         trailingAction: "confirm",
39:         showsSend: false,
40:         statusKind: "active",
41:         statusLabel: "Preparing",
42:         confirmationEnabled: false,
43:       };
44:     case "recording": {
45:       const seconds = Math.max(0, Math.floor(elapsedSeconds));
46:       return {
47:         leadingAction: "cancel",
48:         trailingAction: "confirm",
49:         showsSend: false,
50:         statusKind: "active",
51:         statusLabel: `Recording ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`,
52:         confirmationEnabled: true,
53:       };
54:     }
55:     case "transcribing":
56:     case "post-processing":
57:       return {
58:         leadingAction: "cancel",
59:         trailingAction: "confirm",
60:         showsSend: false,
61:         statusKind: "active",
62:         statusLabel: "Transcribing",
63:         confirmationEnabled: false,
64:       };
65:   }
66: }
```

**read** (completed)

```json
{
  "path": "apps/mobile/src/features/voice-input/voiceInputSession.ts",
  "offset": 150,
  "limit": 90
}
```

Output:

```
Read file apps/mobile/src/features/voice-input/voiceInputSession.ts, lines 150-227
150:     this.stopRecordingActivity();
151:     this.unsubscribe?.();
152:     this.unsubscribe = null;
153:     this.listeners.clear();
154:   }
155: 
156:   private handleStateChange(state: VoiceInputState): void {
157:     if (!voiceInputBlocksSubmission(state)) {
158:       this.unsubscribe?.();
159:       this.unsubscribe = null;
160:     }
161:     const previousPhase = this.snapshot.state.phase;
162:     let elapsedSeconds = this.snapshot.elapsedSeconds;
163:     if (state.phase !== previousPhase) {
164:       if (previousPhase === "recording") this.stopRecordingActivity();
165:       if (capturesAudio(state.phase)) {
166:         if (this.audioLevels.some((level) => level !== 0)) this.setAudioLevels(SILENT_LEVELS);
167:         elapsedSeconds = 0;
168:       }
169:     }
170:     this.publish({
171:       ...this.snapshot,
172:       state,
173:       ownerKey: this.ownerKey,
174:       label: this.label,
175:       elapsedSeconds,
176:     });
177:     if (state.phase === "recording" && previousPhase !== "recording") {
178:       this.startRecordingActivity();
179:     }
180:   }
181: 
182:   private startRecordingActivity(): void {
183:     this.releaseKeepAwake = this.dependencies.keepAwake();
184:     this.sampleRecording();
185:     this.meteringInterval = setInterval(() => this.sampleRecording(), VOICE_METERING_INTERVAL_MS);
186:   }
187: 
188:   private stopRecordingActivity(): void {
189:     if (this.meteringInterval !== null) clearInterval(this.meteringInterval);
190:     this.meteringInterval = null;
191:     this.releaseKeepAwake?.();
192:     this.releaseKeepAwake = null;
193:   }
194: 
195:   private sampleRecording(): void {
196:     if (this.controller.currentState.phase !== "recording") return;
197:     const sample = this.dependencies.sampleRecording();
198:     if (!sample) return;
199: 
200:     const level = normalizeVoiceInputDecibels(sample.metering);
201:     if (level !== 0 || this.audioLevels.some((sample) => sample !== 0)) {
202:       this.setAudioLevels([...this.audioLevels.slice(1), level]);
203:     }
204: 
205:     const elapsedSeconds = Math.min(
206:       VOICE_RECORDING_LIMIT_SECONDS,
207:       Math.max(0, Math.floor(sample.durationMillis / 1_000)),
208:     );
209:     if (elapsedSeconds !== this.snapshot.elapsedSeconds) {
210:       this.publish({ ...this.snapshot, elapsedSeconds });
211:     }
212:   }
213: 
214:   private setAudioLevels(levels: ReadonlyArray<number>): void {
215:     this.audioLevels = levels;
216:     this.dependencies.publishAudioLevels(levels);
217:   }
218: 
219:   private publish(snapshot: VoiceInputSnapshot): void {
220:     this.snapshot = snapshot;
221:     for (const listener of this.listeners) listener();
222:   }
223: }
224: 
225: function capturesAudio(phase: VoiceInputPhase): boolean {
226:   return phase === "preparing" || phase === "recording";
227: }
```

## Turn 13

**read** (completed)

```json
{
  "path": "apps/mobile/src/native/voiceTranscription.ios.test.ts",
  "offset": 100,
  "limit": 20
}
```

Output:

```
Read file apps/mobile/src/native/voiceTranscription.ios.test.ts, lines 100-119
100:   return { controller, recorder, commits, deleted, ended: ended.promise };
101: }
102: 
103: beforeEach(() => {
104:   vi.resetAllMocks();
105:   resetVoiceInputGlobalsForTests();
106:   useLanguages([], "sv-SE");
107:   mocks.isAvailable.mockReturnValue(true);
108:   mocks.prepare.mockResolvedValue("sv-SE");
109:   mocks.readAudio.mockResolvedValue(audio);
110:   mocks.transcribe.mockResolvedValue(nativeTranscript);
111: });
112: 
113: afterEach(() => {
114:   vi.restoreAllMocks();
115: });
116: 
117: describe("getLocalVoiceTranscriber", () => {
118:   it.each([
119:     {
[Output truncated. Continue reading with offset: 120]
```

**read** (completed)

```json
{
  "path": "apps/mobile/src/native/voiceTranscription.ios.test.ts",
  "offset": 240
}
```

Output:

```
Read file apps/mobile/src/native/voiceTranscription.ios.test.ts, lines 240-266
240:     },
241:   );
242: 
243:   it("does not start native transcription after cancellation during a file read", async () => {
244:     const enteredRead = Promise.withResolvers<void>();
245:     const readResult = Promise.withResolvers<ArrayBuffer>();
246:     mocks.readAudio.mockImplementation(() => {
247:       enteredRead.resolve();
248:       return readResult.promise;
249:     });
250:     const controller = new AbortController();
251:     const options = { signal: controller.signal };
252:     const prepared = await (await getLocalVoiceTranscriber())!.prepare(options);
253:     const result = prepared
254:       .transcribe("file:///voice.m4a", options)
255:       .catch((error: unknown) => error);
256: 
257:     await enteredRead.promise;
258:     controller.abort();
259:     readResult.resolve(audio);
260: 
261:     const error = await result;
262:     expect(error).toBeInstanceOf(VoiceTranscriptionError);
263:     expect(error).toMatchObject({ code: "cancelled" });
264:     expect(mocks.transcribe).not.toHaveBeenCalled();
265:   });
266: });
```

## Turn 14

**shell** (completed)

```sh
cp src/native/voiceTranscription.ios.ts /tmp/ios.bak && sed -i '' '119s/.*/    \/\/ removed/' src/native/voiceTranscription.ios.ts && sed -n 113,122p src/native/voiceTranscription.ios.ts && timeout 120 npx vp test run src/native/voiceTranscription.ios.test.ts 2>&1 | tail -30; cp /tmp/ios.bak src/native/voiceTranscription.ios.ts; git status --short
```

Output:

```
async function prepareLocale(locale: string, signal: AbortSignal): Promise<string> {
  try {
    const supportedLocale = await AppleTranscription.prepare(locale);
    throwIfVoiceTranscriptionAborted(signal);
    return supportedLocale;
  } catch (error) {
    // removed
    if (getNativeErrorCode(error) === "AppleTranscriptionUnsupportedLocale") {
      throw new VoiceTranscriptionError({
        code: "unsupported-locale",
zsh:1: command not found: timeout
 D ../../.repos/alchemy-effect/packages/cloudflare-runtime/src/rolldown/test/fixtures/cloudflare-imports/node_modules/@fixtures/cloudflare-builtins/index.js
 D ../../.repos/alchemy-effect/packages/cloudflare-runtime/src/rolldown/test/fixtures/cloudflare-imports/node_modules/@fixtures/cloudflare-builtins/package.json
 D ../../.repos/alchemy-effect/packages/cloudflare-runtime/src/rolldown/test/fixtures/module-resolution/node_modules/@fixtures/legacy-main-fields-package/browser.js
 D ../../.repos/alchemy-effect/packages/cloudflare-runtime/src/rolldown/test/fixtures/module-resolution/node_modules/@fixtures/legacy-main-fields-package/main.js
 D ../../.repos/alchemy-effect/packages/cloudflare-runtime/src/rolldown/test/fixtures/module-resolution/node_modules/@fixtures/legacy-main-fields-package/module.js
 D ../../.repos/alchemy-effect/packages/cloudflare-runtime/src/rolldown/test/fixtures/module-resolution/node_modules/@fixtures/legacy-main-fields-package/package.json
 D ../../.repos/alchemy-effect/packages/cloudflare-runtime/src/rolldown/test/fixtures/module-resolution/node_modules/@fixtures/module-resolution-package/feature.js
 D ../../.repos/alchemy-effect/packages/cloudflare-runtime/src/rolldown/test/fixtures/module-resolution/node_modules/@fixtures/module-resolution-package/index.js
 D ../../.repos/alchemy-effect/packages/cloudflare-runtime/src/rolldown/test/fixtures/module-resolution/node_modules/@fixtures/module-resolution-package/package.json
?? ../../.review-history/

```

## Turn 15

**shell** (completed)

```sh
sed -i '' '119s/.*/    \/\/ removed/' src/native/voiceTranscription.ios.ts; npx vp test run src/native/voiceTranscription.ios.test.ts 2>&1 | tail -30; cp /tmp/ios.bak src/native/voiceTranscription.ios.ts; git diff --stat -- src
```

Output:

```
- Expected
+ Received

  [
    "ko-KR",
+   "ja-JP",
+   "en-US",
  ]

 ❯ src/native/voiceTranscription.ios.test.ts:182:72
    180|         code: failure === "cancellation" ? "cancelled" : "preparation-…
    181|       });
    182|       expect(mocks.prepare.mock.calls.map(([candidate]) => candidate))…
       |                                                                        ^
    183|     },
    184|   );

⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯[1/1]⎯


 Test Files  1 failed (1)
      Tests  1 failed | 11 passed (12)
   Start at  03:48:28
   Duration  966ms (transform 53%, import 32%, setup 12%, tests 3%)

npm notice
npm notice New minor version of npm available! 11.8.0 -> 11.21.2
npm notice Changelog: https://github.com/npm/cli/releases/tag/v11.21.2
npm notice To update run: npm install -g npm@11.21.2
npm notice

```

## Turn 16

**grep** (completed)

```json
{
  "pattern": "start[:(]|liveTranscription|\\.start\\b",
  "path": "apps/web/src/speech/browserPcmCapture.ts"
}
```

Output:

```
No matches found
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

## Turn 17

**shell** (completed)

```sh
rg -n -i "locale" apps/mobile/modules --glob '*.kt' | head -40; rg -n "effectiveSpeechLanguage" packages/shared/src -l
```

Output:

```
apps/mobile/modules/t3-voice-transcription/android/src/main/java/expo/modules/t3voicetranscription/T3VoiceTranscriptionModule.kt:10:import java.util.Locale
apps/mobile/modules/t3-voice-transcription/android/src/main/java/expo/modules/t3voicetranscription/T3VoiceTranscriptionModule.kt:40:          val locale = speechLocale(Resources.getSystem().configuration.locales[0])
apps/mobile/modules/t3-voice-transcription/android/src/main/java/expo/modules/t3voicetranscription/T3VoiceTranscriptionModule.kt:41:          isGoogleVoiceTranscriptionSupported { MlKitSpeechClient(context, locale, it) }
apps/mobile/modules/t3-voice-transcription/android/src/main/java/expo/modules/t3voicetranscription/T3VoiceTranscriptionModule.kt:55:        val locale = speechLocale(Resources.getSystem().configuration.locales[0])
apps/mobile/modules/t3-voice-transcription/android/src/main/java/expo/modules/t3voicetranscription/T3VoiceTranscriptionModule.kt:56:        val mode = prepareGoogleVoiceTranscription { MlKitSpeechClient(context, locale, it) }
apps/mobile/modules/t3-voice-transcription/android/src/main/java/expo/modules/t3voicetranscription/T3VoiceTranscriptionModule.kt:57:        mapOf("locale" to locale.toLanguageTag(), "mode" to mode)
apps/mobile/modules/t3-voice-transcription/android/src/main/java/expo/modules/t3voicetranscription/T3VoiceTranscriptionModule.kt:70:        MlKitSpeechClient(context, Locale.forLanguageTag(language), mode).use { it.transcribe(uri) }
apps/mobile/modules/t3-voice-transcription/android/src/main/java/expo/modules/t3voicetranscription/T3VoiceTranscriptionModule.kt:85:        MlKitSpeechClient(context, Locale.forLanguageTag(language), mode).use {
apps/mobile/modules/t3-voice-transcription/android/src/main/java/expo/modules/t3voicetranscription/GoogleVoiceTranscriber.kt:13:import java.util.Locale
apps/mobile/modules/t3-voice-transcription/android/src/main/java/expo/modules/t3voicetranscription/GoogleVoiceTranscriber.kt:27:internal fun speechLocale(systemLocale: Locale): Locale = systemLocale.stripExtensions()
apps/mobile/modules/t3-voice-transcription/android/src/main/java/expo/modules/t3voicetranscription/GoogleVoiceTranscriber.kt:131:internal class MlKitSpeechClient(context: Context, locale: Locale, mode: Int) : GoogleSpeechClient {
apps/mobile/modules/t3-voice-transcription/android/src/main/java/expo/modules/t3voicetranscription/GoogleVoiceTranscriber.kt:135:      this.locale = locale
apps/mobile/modules/t3-voice-transcription/android/src/test/java/expo/modules/t3voicetranscription/GoogleVoiceTranscriberTest.kt:7:import java.util.Locale
apps/mobile/modules/t3-voice-transcription/android/src/test/java/expo/modules/t3voicetranscription/GoogleVoiceTranscriberTest.kt:19:  fun dropsRegionalPreferenceExtensionsFromTheSpeechLocale() {
apps/mobile/modules/t3-voice-transcription/android/src/test/java/expo/modules/t3voicetranscription/GoogleVoiceTranscriberTest.kt:26:      assertEquals(expected, speechLocale(Locale.forLanguageTag(system)).toLanguageTag())
packages/shared/src/speech.ts

```

## Turn 18

**shell** (completed)

```sh
rg -n "effectiveSpeechLanguage" -A25 packages/shared/src/speech.ts | head -50; rg -n "\"bo\"|\"wuu\"|\"nan\"|\"lzh\"" packages apps/server/src --glob '*.ts' | head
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
28-export function resolveSpeechVocabulary(input: {
29-  readonly personal: SpeechCustomWords;
30-  readonly project: SpeechCustomWords;
31-  readonly hints?: ReadonlyArray<string>;
32-}): SpeechCustomWords {
33-  const known = new Set(
34-    [...input.project, ...input.personal].flatMap(({ term, aliases }) =>
35-      [term, ...aliases].map(vocabularyKey),
36-    ),
37-  );

```

## Turn 19

**shell** (completed)

```sh
rg -n "languages: \[" packages apps/server/src --glob '*.ts' | head -20
```

Output:

```
apps/server/src/speech/SpeechService.test.ts:58:    languages: ["en", "fr"],
apps/server/src/speech/SpeechService.test.ts:72:    languages: ["en", "fr"],
apps/server/src/speech/model.test.ts:54:    languages: ["en"],

```

## Turn 20

**shell** (completed)

```sh
rg -n "languages" apps/server/src/speech --glob '!*.test.ts' | head -30
```

Output:

```
apps/server/src/speech/catalog.json:15:      "languages": ["en"],
apps/server/src/speech/catalog.json:29:      "description": "Fast and accurate transcription in many European languages",
apps/server/src/speech/catalog.json:34:      "languages": [
apps/server/src/speech/catalog.json:111:      "languages": ["en", "de", "es", "fr"],
apps/server/src/speech/catalog.json:130:      "description": "Consistently strong in many languages, best for Greek and Polish",
apps/server/src/speech/catalog.json:135:      "languages": [
apps/server/src/speech/catalog.json:184:      "languages": [
apps/server/src/speech/catalog.json:386:      "languages": ["en", "fr", "es", "de", "ru", "zh", "ja", "it", "pt", "nl", "ar", "hi", "ko"],
apps/server/src/speech/catalog.json:414:      "description": "Best accuracy across 25 European languages",
apps/server/src/speech/catalog.json:419:      "languages": [
apps/server/src/speech/catalog.json:490:      "languages": [
apps/server/src/speech/catalog.json:561:      "languages": ["en"],
apps/server/src/speech/catalog.json:575:      "description": "Best for Chinese, Cantonese, and Asian languages with English",
apps/server/src/speech/catalog.json:580:      "languages": [
apps/server/src/speech/catalog.json:661:      "languages": [
apps/server/src/speech/catalog.json:739:      "description": "Most accurate small model for European languages",
apps/server/src/speech/catalog.json:744:      "languages": [
apps/server/src/speech/catalog.json:815:      "languages": ["en"],
apps/server/src/speech/catalog.json:834:      "languages": ["en", "ar"],
apps/server/src/speech/catalog.json:856:      "languages": ["zh", "en", "ja"],
apps/server/src/speech/catalog.json:879:      "languages": ["ru"],
apps/server/src/speech/catalog.json:898:      "languages": ["ru"],
apps/server/src/speech/catalog.json:917:      "languages": ["en"],
apps/server/src/speech/catalog.json:936:      "languages": ["en", "fr", "de", "es", "pt", "ja"],
apps/server/src/speech/catalog.json:962:      "languages": ["en"],
apps/server/src/speech/catalog.json:981:      "languages": ["en"],
apps/server/src/speech/catalog.json:1000:      "languages": ["en"],
apps/server/src/speech/catalog.json:1014:      "description": "Top accuracy across languages. Best on Apple Silicon or a GPU",
apps/server/src/speech/catalog.json:1019:      "languages": [
apps/server/src/speech/catalog.json:1100:      "languages": ["zh", "yue", "en", "ja", "ko"],

```

## Turn 21

**shell** (completed)

```sh
node -e 'const c=require("./apps/server/src/speech/catalog.json");const s=new Set();JSON.stringify(c,(k,v)=>{if(k==="languages")v.forEach(x=>s.add(x));return v});console.log([...s].sort().join(" "))'
```

Output:

```
af am ar as az ba be bg bn bo br bs ca cs cy da de el en es et eu fa fi fil fo fr ga gl gu ha haw he hi hr ht hu hy id is it ja jw ka kk km kn ko la lb ln lo lt lv mg mi mk ml mn mr ms mt my nb ne nl nn no oc pa pl ps pt ro ru sa sd si sk sl sn so sq sr su sv sw ta te tg th tk tl tr tt uk ur uz vi yi yo yue zh

```

## Turn 22

**shell** (completed)

```sh
rg -n "Promise\.withResolvers" apps/mobile/src packages/client-runtime/src --glob '!*.test.*' | head; rg -n "withResolvers" apps/mobile -g '!node_modules' -g '!*.test.*' | head
```

Output:

```
apps/mobile/src/native/voiceTranscription.ios.ts:75:    const cancelled = Promise.withResolvers<void>();
apps/mobile/src/features/voice-input/lazyVoiceRecorder.ts:102:          const abandoned = Promise.withResolvers<void>();
apps/mobile/src/features/threads/new-task-branch-checkout.ts:94:    const released = Promise.withResolvers<void>();
apps/mobile/src/features/voice-input/lazyVoiceRecorder.ts:102:          const abandoned = Promise.withResolvers<void>();
apps/mobile/src/native/voiceTranscription.ios.ts:75:    const cancelled = Promise.withResolvers<void>();
apps/mobile/src/features/threads/new-task-branch-checkout.ts:94:    const released = Promise.withResolvers<void>();

```

## Turn 23

**shell** (completed)

```sh
defaults read -g AppleLanguages; defaults read -g AppleLocale
```

Output:

```
(
    "en-US"
)
en_US

```

## Turn 24

**shell** (completed)

```sh
sw_vers; mkdir -p /tmp/hunt && cat > /tmp/hunt/s.swift <<'EOF'
import Speech
import Foundation
if #available(macOS 26, *) {
  let sem = DispatchSemaphore(value: 0)
  Task {
    for id in ["en-SE","en-DE","zh-Hans-US","zh-Hans-CN","en","sv-SE","ko-KR","ko","de-CH","gsw-CH","en-FR"] {
      let l = await SpeechTranscriber.supportedLocale(equivalentTo: Locale(identifier: id))
      print(id, "->", l?.identifier ?? "nil")
    }
    sem.signal()
  }
  sem.wait()
} else { print("old") }
EOF
cd /tmp/hunt && swiftc s.swift -o s 2>&1 | tail -5 && ./s
```

Output:

```
ProductName:		macOS
ProductVersion:		26.6.1
BuildVersion:		25G76
 6 |     for id in ["en-SE","en-DE","zh-Hans-US","zh-Hans-CN","en","sv-SE","ko-KR","ko","de-CH","gsw-CH","en-FR"] {
 7 |       let l = await SpeechTranscriber.supportedLocale(equivalentTo: Locale(identifier: id))
   |                     `- error: cannot find 'SpeechTranscriber' in scope
 8 |       print(id, "->", l?.identifier ?? "nil")
 9 |     }
zsh:16: no such file or directory: ./s
Exited with code 127
```

## Turn 25

**shell** (completed)

```sh
xcrun --show-sdk-version; xcrun --show-sdk-path; ls /Applications | grep -i xcode
```

Output:

```
15.5
/Applications/Xcode.app/Contents/Developer/Platforms/MacOSX.platform/Developer/SDKs/MacOSX.sdk
Xcode.app

```

## Turn 26

**shell** (completed)

```sh
rg -n "PreparedVoiceTranscription|\.start\?\.|start\?:" apps packages --glob '*.ts*' -g '!node_modules' | grep -v "\.repos" | head -30
```

Output:

```
packages/provider-core/src/server/ProviderAdapter.ts:506:  readonly requestRuntimeRestart?: boolean;
packages/provider-cursor/src/server/adapter.ts:505:          const line = diagnostic.range?.start?.line;
packages/provider-cursor/src/server/adapter.ts:506:          const character = diagnostic.range?.start?.character;
packages/client-runtime/src/voice-input/transcription.ts:12:export type PreparedVoiceTranscription = {
packages/client-runtime/src/voice-input/transcription.ts:19:  readonly start?: (uri: string, options: VoiceTranscriptionOptions) => Promise<string | null>;
packages/client-runtime/src/voice-input/transcription.ts:26:  readonly prepare: (options: VoiceTranscriptionOptions) => Promise<PreparedVoiceTranscription>;
packages/client-runtime/src/voice-input/controller.ts:6:  type PreparedVoiceTranscription,
packages/client-runtime/src/voice-input/controller.ts:238:  private transcription: PreparedVoiceTranscription | null = null;
packages/client-runtime/src/voice-input/controller.ts:251:    transcription: PreparedVoiceTranscription;
packages/client-runtime/src/voice-input/index.ts:30:  type PreparedVoiceTranscription,
packages/client-runtime/src/voice-input/controller.test.ts:14:  type PreparedVoiceTranscription,
packages/client-runtime/src/voice-input/controller.test.ts:36:  transcribe: PreparedVoiceTranscription["transcribe"] = async () => "new text",
packages/client-runtime/src/voice-input/controller.test.ts:37:): PreparedVoiceTranscription {
packages/client-runtime/src/voice-input/controller.test.ts:43:): PreparedVoiceTranscription {
packages/client-runtime/src/voice-input/controller.test.ts:93:      .fn<PreparedVoiceTranscription["transcribe"]>()
packages/client-runtime/src/voice-input/controller.test.ts:651:    const preparation = deferred<PreparedVoiceTranscription>();
packages/client-runtime/src/voice-input/controller.test.ts:690:    const preparation = deferred<PreparedVoiceTranscription>();
packages/client-runtime/src/voice-input/controller.test.ts:766:    const preparation = deferred<PreparedVoiceTranscription>();
packages/client-runtime/src/voice-input/controller.test.ts:837:    const preparation = deferred<PreparedVoiceTranscription>();
packages/shared/src/AgentScope.ts:12:    readonly survivesRestart?: boolean | undefined;
packages/shared/src/markdownListIndentation.ts:2:  readonly start?: {
apps/mobile/src/lib/threadActivity.ts:883:  onRestart?: (entryIndex: number, groupedLength: number) => void,
apps/server/src/cli/service.ts:90:  readonly start?: boolean;
apps/mobile/src/features/voice-input/voiceInputSession.test.ts:2:import type { PreparedVoiceTranscription } from "@t3tools/client-runtime/voice-input";
apps/mobile/src/features/voice-input/voiceInputSession.test.ts:56:  const prepare = vi.fn(async (): Promise<PreparedVoiceTranscription> => ({
apps/mobile/src/features/voice-input/voiceInputSession.test.ts:198:      const preparation = Promise.withResolvers<PreparedVoiceTranscription>();
apps/mobile/src/features/voice-input/voiceInputSession.test.ts:331:    const preparation = Promise.withResolvers<PreparedVoiceTranscription>();
apps/desktop/src/wsl/DesktopWslBackend.test.ts:24:  readonly start?: Effect.Effect<void>;
apps/server/src/orchestration-v2/ThreadFind.ts:112:    const startIndex = documents.findIndex((doc) => doc.entryId === input.start?.entryId);
apps/server/src/orchestration-v2/ThreadFind.ts:383:          rows.findIndex((row) => row.entryId === input.start?.entryId),

```

## Turn 27

**shell** (completed)

```sh
rg -n "VoiceInputController\(" apps packages -g '!node_modules' -g '!*.test.*' | grep -v .repos
```

Output:

```
apps/mobile/src/features/voice-input/voiceInputSession.ts:102:    this.controller = new VoiceInputController({
apps/mobile/src/features/voice-input/useVoiceInputController.ts:14:export function useVoiceInputController(input: {
apps/web/src/speech/useEnvironmentSpeechInput.ts:312:    controller = new VoiceInputController({
apps/mobile/src/features/threads/ThreadComposer.tsx:571:  const voiceInput = useVoiceInputController({
apps/mobile/src/features/settings/SettingsScheduledTasksRouteScreen.tsx:511:  const voiceInput = useVoiceInputController({

```

## Turn 28

**shell** (completed)

```sh
rg -n -i "locali|CFBundleDevelopmentRegion|locales" apps/mobile/app.config.* apps/mobile/app.json 2>/dev/null | head
```

Output:

```
(no output)
```

## Turn 29

I found five new candidates that aren't on the existing list. All are low-to-moderate confidence; I couldn't confirm any of them on a device. I read every changed file (the iOS transcriber, the shared voice controller and its tests, the Android test, the transcription types and the docs) along with every caller of the changed functions.

1. **Primary language skipped for a regional variant.** iPhone language lists often pair a language with the user's region, such as `["en-SE", "sv-SE"]`. If Apple's `supportedLocale(equivalentTo:)` doesn't map `en-SE` to a supported English model, the new loop moves on and dictates in Swedish. Before this change there was no second language to fall into. I couldn't check Apple's mapping: the macOS SDK on this machine (15.5) doesn't include `SpeechTranscriber`.
2. **Offline users lose an English model they already have.** With languages `["ko-KR", "en-US"]`, the Korean model not installed and no network, the Korean download fails. A failure that isn't "unsupported language" stops the loop, so dictation fails even though English is installed. Before, English was used and worked offline. A test treats "no fallback after a model failure" as intended, so this may be deliberate, but it is a user-visible regression.
3. **New spacing rule misses some languages that don't separate words.** Only `ja, zh, yue, th, lo, km, my` are treated as having no spaces between words. The server's speech catalog also offers Tibetan (`bo`), which doesn't use spaces between words. Dictating Tibetan at a caret after Tibetan text now inserts a space; before, non-English languages never got spaces added.
4. **Emoji spacing is inconsistent.** The new left-edge check counts combining marks (`\p{M}`), and the invisible variation selector (U+FE0F) at the end of emoji like "❤️" is one. In a non-English language, "Love ❤️" plus "Weitere" gets a space, while "Fix 🧪" plus "Weitere" doesn't.
5. **Retry is wrongly disabled when live transcription returns nothing.** The retry check in `controller.ts` is `!this.liveTranscription`. A `start` that returns `null` means "transcribe the file after stop", yet a failure in that file transcription is still treated as non-retryable. No production path hits this today because mobile doesn't enable retry, so this is a latent defect.

I also tested one suspicion and dropped it. Removing the abort check in `prepareLocale` makes the existing "does not fall back after cancellation" test fail, so that test does guard the behavior. The temporary edit was reverted.

```json
{"candidates": [{"file": "apps/mobile/src/native/voiceTranscription.ios.ts", "line": 102, "title": "An unsupported region variant of the primary language falls through to a secondary language", "body": "Trigger: AppleLanguages holds region-qualified tags such as [\"en-SE\", \"sv-SE\"] (English language, Sweden region). If Apple's supportedLocale(equivalentTo:) returns nil for en-SE (SpeechTranscriber has en-US/en-GB/... but no en-SE model), the native code rejects with AppleTranscriptionUnsupportedLocale. prepareLocales treats that as 'try the next language' and prepares sv-SE. Wrong result: an English speaker is silently transcribed with the Swedish model and the draft gets nonsense. The loop never tries a supported variant of the same language (en-US) before moving to a different language. The Intl fallback usually has the same region (en-SE), so it doesn't help. Before this PR there was no fallback chain, so the user got an error instead of a wrong-language transcript. Unverified: the local macOS SDK (15.5) lacks SpeechTranscriber, so Apple's equivalence mapping could not be checked.", "sure": 2}, {"file": "apps/mobile/src/native/voiceTranscription.ios.ts", "line": 106, "title": "A failed download of the first preferred language no longer falls back to an installed model", "body": "Trigger: preferred languages [\"ko-KR\", \"en-US\"], the Korean model not installed, the English model installed, and the device offline (or the download fails). prepareLocale(\"ko-KR\") rejects with preparation-failed (native code 'AppleTranscription', not UnsupportedLocale). prepareLocales rethrows any error other than unsupported-locale, so en-US is never tried. Wrong result: dictation fails, and the recording is discarded mid-capture, even though an installed language would work. On main the app/device locale (English) was used and worked offline. The docs still say on-device dictation works offline once a model is downloaded.", "sure": 2}, {"file": "packages/client-runtime/src/voice-input/controller.ts", "line": 110, "title": "Spacing is now applied to spaceless languages missing from WORD_SPACELESS_LANGUAGES (e.g. Tibetan)", "body": "Before, every non-English known locale got no automatic spacing. Now every language not in the hard-coded set {ja, zh, yue, th, lo, km, my} gets Unicode letter-based spacing. The server speech catalog (apps/server/src/speech/catalog.json) includes 'bo' (Tibetan), which doesn't separate words with spaces. With speechLanguage 'bo' on an environment transcriber, effectiveSpeechLanguage returns 'bo'. Dictating at a caret right after Tibetan text matches the \\p{L} left edge and inserts a stray space between Tibetan syllables. The same applies to any other spaceless language tag a transcriber may report, such as 'wuu' or 'nan' for Chinese varieties.", "sure": 2}, {"file": "packages/client-runtime/src/voice-input/controller.ts", "line": 140, "title": "A variation selector counts as a letter-like left edge, so spacing after emoji is inconsistent", "body": "The new known-language leftEdge regex accepts \\p{M}. U+FE0F (VARIATION SELECTOR-16), which ends many emoji such as '❤️' or '✔️', is a nonspacing mark (Mn). With a non-English locale, draft 'Love ❤️|' plus 'Weitere' commits 'Love ❤️ Weitere', while 'Fix 🧪|' plus 'Weitere' commits 'Fix 🧪Weitere'. The space depends on an invisible codepoint, not on the text a user sees. Before, English used an ASCII-only class (no space either way), and non-English locales got no spacing.", "sure": 1}, {"file": "packages/client-runtime/src/voice-input/controller.ts", "line": 520, "title": "Retry eligibility still keys on liveTranscription existing, though start may now return null and defer to file transcription", "body": "The PR changes start's contract: resolving with null means 'transcribe still runs after the recording stops', and the controller then calls transcription.transcribe(recordingUri). If that file-based transcribe fails, retry is set up only when `!this.liveTranscription`. A non-null liveTranscription (which resolved to {text: null}) suppresses retryFailedRecording, even though the failed step is exactly the file transcription that retry exists for. Any transcriber with a null-returning start (the new iOS shape) under retryFailedRecording: true would delete the recording instead of keeping it for retry. Today mobile doesn't pass retryFailedRecording and web transcribers have no start, so this is latent.", "sure": 1}]}
```
