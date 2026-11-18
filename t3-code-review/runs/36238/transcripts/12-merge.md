# Session 12: merge

Model: anthropic/claude-opus-5-5 (high). Time: 0.6 min. Tokens: 8 input, 790 cached, 4221 output.

## Prompt

````markdown
You prepare the final review of pull request #36238 in pingdotgg/t3code ("fix(server): proxied usage limits take their reset time from the CLIProxyAPI hub"). Several verifiers each checked a few candidates and confirmed the findings below. Because they worked separately, one defect can appear more than once, and one finding can describe more than one defect.

# Repository

The working directory is pingdotgg/t3code at commit e42fc7e05932775d9ed8ac82cb20657dd40d33db, the head of this pull request. The branch `main` is at f313d0a6cb843551fb60e57a454a71e71a3a8c04. The changes under review are `git diff main...HEAD`, shown under "Diff" below. You can read any file and use `rg`. Do not edit files.

# Diff

```diff
diff --git a/apps/server/src/orchestration-v2/ProviderEventIngestor.test.ts b/apps/server/src/orchestration-v2/ProviderEventIngestor.test.ts
index f69444d23..ebe5fba1e 100644
--- a/apps/server/src/orchestration-v2/ProviderEventIngestor.test.ts
+++ b/apps/server/src/orchestration-v2/ProviderEventIngestor.test.ts
@@ -49,8 +49,10 @@ import * as ProviderEventIngestor from "./ProviderEventIngestor.ts";
 import * as ProviderUsageAnalytics from "../telemetry/ProviderUsageAnalytics.ts";
 import * as ThreadCommandExecutor from "./ThreadCommandExecutor.ts";
 import * as ProviderInstanceRegistry from "../provider/ProviderInstanceRegistry.ts";
+import { UsageLimitResetFallback } from "../usage/UsageLimitSources.ts";
 import * as ProviderAdapter from "@t3tools/provider-core/server/ProviderAdapter";
 import type { ProviderInstance } from "@t3tools/provider-core/server/driver";
+import type { ServerProvider } from "@t3tools/contracts";
 import { makeProviderFailure } from "@t3tools/provider-core/server/failure";
 import {
   makeProviderEventRoutingState,
@@ -230,7 +232,7 @@ function threadCreatedEvent(
 
 const layer = it.layer(layerTest);
 
-it.effect("refreshes the failing instance snapshot after a committed usage_limit terminal", () =>
+it.effect("takes a hub's reset for an unreset usage_limit, then refreshes the snapshot", () =>
   Effect.gen(function* () {
     const refreshed = yield* Deferred.make<void>();
     const adapter = yield* ProviderAdapter.ProviderAdapterV2.pipe(
@@ -261,7 +263,9 @@ it.effect("refreshes the failing instance snapshot after a committed usage_limit
       },
       snapshot: {
         refreshUsage: Deferred.succeed(refreshed, undefined).pipe(Effect.asVoid),
-        getSnapshot: Effect.die("unused"),
+        getSnapshot: Effect.succeed({
+          auth: { status: "authenticated", endpoint: "http://hub.test:8317" },
+        } as ServerProvider),
         refresh: Effect.die("unused"),
         resolveMaintenance: () => Effect.die("unused"),
         applyUsageLimits: () => Effect.die("unused"),
@@ -269,6 +273,7 @@ it.effect("refreshes the failing instance snapshot after a committed usage_limit
       },
     };
     const lookups: ProviderInstanceId[] = [];
+    const hubLookups: Array<[string, string, string | null]> = [];
     const instances = Layer.mock(ProviderInstanceRegistry.ProviderInstanceRegistry)({
       getInstance: (id) =>
         Effect.sync(() => {
@@ -317,10 +322,29 @@ it.effect("refreshes the failing instance snapshot after a committed usage_limit
         });
         assert.equal(stored.length, 1);
         if (failureClass === "validation_error") assert.deepEqual(lookups, []);
+        else {
+          const event = stored[0]?.event;
+          assert.equal(
+            event?.type === "turn-item.updated" && event.payload.type === "error"
+              ? event.payload.failure.resetAt
+              : undefined,
+            "2026-11-13T18:00:00.000Z",
+          );
+        }
       }
-      assert.deepEqual(lookups, [instance.instanceId]);
+      assert.deepEqual(lookups, [instance.instanceId, instance.instanceId]);
+      assert.deepEqual(hubLookups, [["cursor", "http://hub.test:8317", "gpt-5.4"]]);
       yield* Deferred.await(refreshed);
-    }).pipe(Effect.provide(makeLayerTest(layerTestEventSink, instances)));
+    }).pipe(
+      Effect.provide(makeLayerTest(layerTestEventSink, instances)),
+      Effect.provideService(UsageLimitResetFallback, {
+        resetAt: (driver, endpoint, model) =>
+          Effect.sync(() => {
+            hubLookups.push([driver, endpoint, model]);
+            return "2026-11-13T18:00:00.000Z";
+          }),
+      }),
+    );
   }),
 );
 
diff --git a/apps/server/src/orchestration-v2/ProviderEventIngestor.ts b/apps/server/src/orchestration-v2/ProviderEventIngestor.ts
index 6fd6e7bc3..fddffcd6e 100644
--- a/apps/server/src/orchestration-v2/ProviderEventIngestor.ts
+++ b/apps/server/src/orchestration-v2/ProviderEventIngestor.ts
@@ -32,6 +32,7 @@ import {
 } from "../telemetry/ProviderUsageAnalytics.ts";
 import * as GitVcsDriver from "../vcs/GitVcsDriver.ts";
 import * as ProviderInstanceRegistry from "../provider/ProviderInstanceRegistry.ts";
+import { UsageLimitResetFallback } from "../usage/UsageLimitSources.ts";
 import * as EventSink from "./EventSink.ts";
 import * as ProjectionStore from "./ProjectionStore.ts";
 import * as IdAllocator from "@t3tools/provider-core/server/IdAllocator";
@@ -254,6 +255,7 @@ export const layer: Layer.Layer<
     const analytics = yield* ProviderTurnAnalytics;
     const agentScope = yield* AgentScope;
     const instances = yield* ProviderInstanceRegistry.ProviderInstanceRegistry;
+    const usageLimitResets = yield* UsageLimitResetFallback;
     const scope = yield* Effect.scope;
     const completedTurnAnalytics = new Set<string>();
 
@@ -656,9 +658,39 @@ export const layer: Layer.Layer<
                 return dismissed;
               }
               const occurredAt = yield* DateTime.now;
-              const failure = (yield* agentScope.oomKilled(input.threadId))
+              const reported = (yield* agentScope.oomKilled(input.threadId))
                 ? { ...input.event.failure, message: "Killed: out of memory.", code: "oom_kill" }
                 : input.event.failure;
+              // A proxied CLI can drop the reset time; the hub still knows when its pool refills.
+              const endpoint =
+                reported.class === "usage_limit" && reported.resetAt == null
+                  ? (yield* Effect.flatMap(
+                      instances.getInstance(input.providerInstanceId),
+                      (instance) => instance?.snapshot.getSnapshot ?? Effect.undefined,
+                    ))?.auth.endpoint
+                  : undefined;
+              const hubResetAt =
+                endpoint === undefined
+                  ? null
+                  : yield* Effect.gen(function* () {
+                      // The failing run's model, which may differ from a selection changed mid-turn.
+                      const { runs } =
+                        input.runId === undefined
+                          ? { runs: [] }
+                          : yield* projections.getThreadRecords(input.threadId, ["runs"], {
+                              runIds: [input.runId],
+                            });
+                      return (
+                        runs[0]?.modelSelection ??
+                        (yield* projections.getThread(input.threadId)).modelSelection
+                      ).model;
+                    }).pipe(
+                      Effect.orElseSucceed(() => null),
+                      Effect.flatMap((model) =>
+                        usageLimitResets.resetAt(input.event.driver, endpoint, model),
+                      ),
+                    );
+              const failure = hubResetAt === null ? reported : { ...reported, resetAt: hubResetAt };
               return [
                 ...dismissed,
                 yield* makeDomainEvent(input, {
diff --git a/apps/server/src/provider/ClaudeProvider.ts b/apps/server/src/provider/ClaudeProvider.ts
index f969544fa..18885f041 100644
--- a/apps/server/src/provider/ClaudeProvider.ts
+++ b/apps/server/src/provider/ClaudeProvider.ts
@@ -776,6 +776,7 @@ export const checkClaudeProviderStatus = Effect.fn("checkClaudeProviderStatus")(
     (yield* readClaudeSettingsEnv(claudeSettings, cwd, resolvedEnvironment)).ANTHROPIC_BASE_URL ??
     resolvedEnvironment.ANTHROPIC_BASE_URL;
   const customApiEndpoint = customClaudeApiEndpointHost(baseUrl) !== undefined;
+  const endpoint = customApiEndpoint ? URL.parse(baseUrl?.trim() ?? "")?.origin : undefined;
   if (!customApiEndpoint && claudeAuthStatus(capabilities) === "unauthenticated") {
     const path = yield* Path.Path;
     const configDir = (yield* makeClaudeEnvironment(claudeSettings, resolvedEnvironment))
@@ -804,7 +805,9 @@ export const checkClaudeProviderStatus = Effect.fn("checkClaudeProviderStatus")(
   // A proxy's ANTHROPIC_AUTH_TOKEN reads as an API key; the endpoint is what the token is for.
   const authMetadata =
     apiProviderAuthMetadata(capabilities.apiProvider) ??
-    (customApiEndpoint ? { type: "customEndpoint", label: "Custom API endpoint" } : undefined) ??
+    (customApiEndpoint
+      ? { type: "customEndpoint", label: "Custom API endpoint", ...(endpoint ? { endpoint } : {}) }
+      : undefined) ??
     claudeAuthMetadata({
       subscriptionType: capabilities.subscriptionType,
       authMethod: capabilities.tokenSource,
diff --git a/apps/server/src/provider/CodexProvider.test.ts b/apps/server/src/provider/CodexProvider.test.ts
index 7eadf550e..ad15bf089 100644
--- a/apps/server/src/provider/CodexProvider.test.ts
+++ b/apps/server/src/provider/CodexProvider.test.ts
@@ -2,6 +2,7 @@ import { assert, it } from "@effect/vitest";
 
 import {
   applyPreferredCodexDefaultModel,
+  codexCustomEndpoint,
   codexRoutesSpendNativeQuota,
   mapCodexModelCapabilities,
 } from "./CodexProvider.ts";
@@ -192,4 +193,12 @@ it("reports native quota only for an OpenAI login on a native route", () => {
       name,
     );
   }
+  // The custom endpoint is what a usage-limit hub is matched against.
+  assert.strictEqual(codexCustomEndpoint(hub), "https://hub.example.com");
+  assert.strictEqual(
+    codexCustomEndpoint({ openai_base_url: "http://127.0.0.1:8317/v1" }),
+    "http://127.0.0.1:8317",
+  );
+  assert.strictEqual(codexCustomEndpoint({ openai_base_url: "https://chatgpt.com/x" }), undefined);
+  assert.strictEqual(codexCustomEndpoint({}), undefined);
 });
diff --git a/apps/server/src/provider/CodexProvider.ts b/apps/server/src/provider/CodexProvider.ts
index f3bbf514a..df105d3ba 100644
--- a/apps/server/src/provider/CodexProvider.ts
+++ b/apps/server/src/provider/CodexProvider.ts
@@ -94,17 +94,21 @@ const CodexCyberAccessConfig = Schema.Struct({
 });
 const decodeCodexCyberAccessConfig = Schema.decodeUnknownOption(CodexCyberAccessConfig);
 
-function routesToNativeOpenai(config: unknown): boolean {
+// Null is Codex's auth-dependent OpenAI default; undefined is a route that cannot be read.
+function codexRouteBaseUrl(config: unknown): string | null | undefined {
   const decoded = decodeCodexRoutingConfig(config);
-  if (Option.isNone(decoded)) return false;
+  if (Option.isNone(decoded)) return undefined;
   const routing = decoded.value;
   const providerId = routing.model_provider ?? "openai";
+  if (providerId === "openai") return routing.openai_base_url || null;
   const provider = routing.model_providers?.[providerId];
-  if (providerId !== "openai" && !provider) return false;
-  const baseUrl =
-    providerId === "openai" ? routing.openai_base_url || undefined : provider?.base_url;
-  // A provider without an override uses Codex's auth-dependent OpenAI default.
-  if (baseUrl == null) return true;
+  return provider ? (provider.base_url ?? null) : undefined;
+}
+
+function routesToNativeOpenai(config: unknown): boolean {
+  const baseUrl = codexRouteBaseUrl(config);
+  if (baseUrl === undefined) return false;
+  if (baseUrl === null) return true;
   if (!URL.canParse(baseUrl)) return false;
   const url = new URL(baseUrl);
   return (
@@ -113,6 +117,15 @@ function routesToNativeOpenai(config: unknown): boolean {
   );
 }
 
+/** The origin of the custom endpoint Codex sends model requests to, if it uses one. */
+export function codexCustomEndpoint(config: unknown): string | undefined {
+  const baseUrl = codexRouteBaseUrl(config);
+  const url = baseUrl ? URL.parse(baseUrl) : null;
+  return url && /^https?:$/.test(url.protocol) && !routesToNativeOpenai(config)
+    ? url.origin
+    : undefined;
+}
+
 // A stored login does not mean this provider's traffic spends that login's quota.
 export const codexRoutesSpendNativeQuota = (
   account: CodexSchema.V2GetAccountResponse,
@@ -140,6 +153,7 @@ const CODEX_PRESENTATION = {
 
 export interface CodexAppServerProviderSnapshot {
   readonly account: CodexSchema.V2GetAccountResponse;
+  readonly endpoint?: string | undefined;
   readonly nativeUsage?: boolean;
   readonly rateLimits?: CodexRateLimitsProbe;
   readonly version: string | undefined;
@@ -757,6 +771,7 @@ const probeCodexAppServerProvider = Effect.fn("probeCodexAppServerProvider")(fun
   const cyberAccess = Option.getOrUndefined(decodeCodexCyberAccessConfig(config));
   return {
     account: accountResponse,
+    endpoint: config ? codexCustomEndpoint(config) : undefined,
     nativeUsage,
     ...(rateLimits ? { rateLimits } : {}),
     version,
@@ -1075,7 +1090,9 @@ export const checkCodexProviderStatus = Effect.fn("checkCodexProviderStatus")(fu
       installed: true,
       version: snapshot.version ?? null,
       status: snapshot.models === undefined ? "warning" : accountStatus.status,
-      auth: accountStatus.auth,
+      auth: snapshot.endpoint
+        ? { ...accountStatus.auth, endpoint: snapshot.endpoint }
+        : accountStatus.auth,
       ...(accountStatus.message
         ? { message: accountStatus.message }
         : snapshot.models === undefined
diff --git a/apps/server/src/provider/claudeUsageLimits.ts b/apps/server/src/provider/claudeUsageLimits.ts
index d0acf43bb..08da2812a 100644
--- a/apps/server/src/provider/claudeUsageLimits.ts
+++ b/apps/server/src/provider/claudeUsageLimits.ts
@@ -47,8 +47,20 @@ export const makeClaudeScopedLimitNames = Ref.make<ClaudeScopedLimitNames>({
   overageIncluded: undefined,
 });
 
+const SCOPED_WINDOW_PREFIX = "seven_day_";
+const scopeToken = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "_");
+
 function scopedWindowId(displayName: string): string {
-  return `seven_day_${displayName.toLowerCase().replace(/[^a-z0-9]+/g, "_")}`;
+  return `${SCOPED_WINDOW_PREFIX}${scopeToken(displayName)}`;
+}
+
+/** A model-scoped weekly allowance blocks only its own model; an unknown model is not blocked. */
+export function windowLimitsModel(
+  window: Pick<ServerProviderUsageWindow, "id">,
+  model: string | null,
+): boolean {
+  if (!window.id.startsWith(SCOPED_WINDOW_PREFIX)) return true;
+  return model !== null && scopeToken(model).includes(window.id.slice(SCOPED_WINDOW_PREFIX.length));
 }
 
 function scopedWindow(
diff --git a/apps/server/src/server.ts b/apps/server/src/server.ts
index dae95787a..9353fa2f5 100644
--- a/apps/server/src/server.ts
+++ b/apps/server/src/server.ts
@@ -574,6 +574,7 @@ const layerScheduledTaskWebhookOrigin = Layer.effect(
 );
 
 const layerOrchestrationV2Runtime = RuntimeLayer.layerProduction.pipe(
+  Layer.provide(UsageLimitSources.layerResetFallback),
   Layer.provide(layerScheduledTaskWebhookOrigin),
   Layer.provide(ProviderUsageAnalytics.layer),
   Layer.provide(layerCheckpointStore),
diff --git a/apps/server/src/usage/UsageLimitSources.test.ts b/apps/server/src/usage/UsageLimitSources.test.ts
index ae3e468d0..d7e73a1da 100644
--- a/apps/server/src/usage/UsageLimitSources.test.ts
+++ b/apps/server/src/usage/UsageLimitSources.test.ts
@@ -1,11 +1,21 @@
 import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
 import { expect, it } from "@effect/vitest";
-import { SecretProviderId, ServerConfigStreamEvent, UsageLimitSourceId } from "@t3tools/contracts";
+import {
+  ProviderDriverKind,
+  SecretProviderId,
+  ServerConfigStreamEvent,
+  UsageLimitSourceId,
+  type ServerProviderUsageWindow,
+  type UsageLimitSourceSnapshot,
+} from "@t3tools/contracts";
 import * as SecretResolver from "@t3tools/secret-provider-core/server/SecretResolver";
+import * as DateTime from "effect/DateTime";
 import * as Effect from "effect/Effect";
+import * as Fiber from "effect/Fiber";
 import * as Layer from "effect/Layer";
 import * as Schema from "effect/Schema";
 import * as Stream from "effect/Stream";
+import * as TestClock from "effect/testing/TestClock";
 import { HttpClient, HttpClientResponse } from "effect/http";
 
 import * as BackgroundPolicy from "../background/BackgroundPolicy.ts";
@@ -26,6 +36,14 @@ it.effect("keeps malformed source URLs encodable for config subscribers", () =>
       "hub.test:8317",
       "Usage limit source",
     ]);
+    // Only an http(s) hub URL names an endpoint an agent can be sent to.
+    expect(snapshots.map((source) => source.origin)).toEqual([
+      undefined,
+      undefined,
+      undefined,
+      "https://hub.test:8317",
+      undefined,
+    ]);
     expect(() =>
       encodeConfigEvent({
         version: 1,
@@ -155,3 +173,135 @@ it.effect("reads a management key from its secret provider", () => {
     ]),
   );
 });
+
+const NOW = Date.parse("2026-11-13T12:00:00.000Z");
+const at = (hours: number) => DateTime.formatIso(DateTime.makeUnsafe(NOW + hours * 3_600_000));
+const spent = (id: string, hours: number): ServerProviderUsageWindow => ({
+  id,
+  kind: "weekly",
+  label: id,
+  usedPercent: 100,
+  resetsAt: at(hours),
+});
+const hub = (
+  accounts: ReadonlyArray<{
+    driver?: string;
+    windows?: ReadonlyArray<ServerProviderUsageWindow>;
+    unavailable?: true;
+  }>,
+): UsageLimitSourceSnapshot => ({
+  id: UsageLimitSourceId.make("hub"),
+  kind: "cliproxy",
+  label: "hub",
+  checkedAt: at(0),
+  accounts: accounts.map((account, index) => ({
+    id: `account-${index}`,
+    driver: ProviderDriverKind.make(account.driver ?? "claudeAgent"),
+    usageLimits: {
+      checkedAt: at(0),
+      windows: account.windows ?? [],
+      ...(account.unavailable ? { unavailable: { reason: "probeFailed" as const } } : {}),
+    },
+  })),
+});
+
+it.each([
+  {
+    name: "earliest refill when every account is spent, each at its latest spent window",
+    accounts: [
+      { windows: [spent("five_hour", 1), spent("seven_day", 3)] },
+      { windows: [spent("five_hour", 2)] },
+      { driver: "codex", windows: [] },
+    ],
+    model: "claude-haiku-5-5",
+    expected: at(2),
+  },
+  {
+    name: "unknown while an account still has room",
+    accounts: [{ windows: [spent("five_hour", 1)] }, { windows: [] }],
+    model: "claude-haiku-5-5",
+    expected: null,
+  },
+  {
+    name: "unknown while an account could not be read",
+    accounts: [{ windows: [spent("five_hour", 1)] }, { unavailable: true as const }],
+    model: "claude-haiku-5-5",
+    expected: null,
+  },
+  {
+    name: "unknown when a spent window has no reset or already reset",
+    accounts: [{ windows: [{ ...spent("five_hour", 1), resetsAt: undefined }] }],
+    model: "claude-haiku-5-5",
+    expected: null,
+  },
+  {
+    name: "a model-scoped weekly window blocks only its own model",
+    accounts: [{ windows: [spent("seven_day_fable", 5)] }],
+    model: "claude-haiku-5-5",
+    expected: null,
+  },
+  {
+    name: "a model-scoped weekly window blocks its own model",
+    accounts: [{ windows: [spent("seven_day_fable", 5)] }],
+    model: "claude-fable-5-2",
+    expected: at(5),
+  },
+  {
+    name: "no account of the driver",
+    accounts: [{ driver: "codex", windows: [spent("five_hour", 1)] }],
+    model: "claude-haiku-5-5",
+    expected: null,
+  },
+])("hub pool reset: $name", ({ accounts, model, expected }) => {
+  expect(
+    UsageLimitSources.hubPoolResetAt(
+      [hub(accounts)],
+      ProviderDriverKind.make("claudeAgent"),
+      model,
+      NOW,
+    ),
+  ).toBe(expected);
+});
+
+it.effect("the reset fallback refreshes its hub, and a stalled hub cannot hold the failure", () =>
+  Effect.gen(function* () {
+    yield* TestClock.setTime(NOW);
+    const roomLeft = { ...hub([{ windows: [spent("five_hour", 2)] }]), origin: "http://hub.test" };
+    const cached = {
+      ...roomLeft,
+      accounts: roomLeft.accounts.map((account) => ({
+        ...account,
+        usageLimits: {
+          ...account.usageLimits,
+          windows: account.usageLimits.windows.map((window) => ({ ...window, usedPercent: 99 })),
+        },
+      })),
+    };
+    let current: ReadonlyArray<UsageLimitSourceSnapshot> = [cached];
+    let refresh: Effect.Effect<void> = Effect.sync(() => {
+      current = [roomLeft];
+    });
+    const lookup = UsageLimitSources.UsageLimitResetFallback.pipe(
+      Effect.flatMap((fallback) =>
+        fallback.resetAt(ProviderDriverKind.make("claudeAgent"), "http://hub.test", null),
+      ),
+      Effect.provide(
+        UsageLimitSources.layerResetFallback.pipe(
+          Layer.provide(
+            Layer.mock(UsageLimitSources.UsageLimitSources)({
+              current: Effect.sync(() => current),
+              refresh: Effect.suspend(() => refresh),
+            }),
+          ),
+        ),
+      ),
+    );
+    // The last poll saw room; the account was spent after it.
+    expect(yield* lookup).toBe(at(2));
+    current = [cached];
+    refresh = Effect.never;
+    const stalled = yield* Effect.forkChild(lookup);
+    yield* TestClock.adjust("5 seconds");
+    expect(yield* Fiber.join(stalled)).toBeNull();
+  }),
+);
diff --git a/apps/server/src/usage/UsageLimitSources.ts b/apps/server/src/usage/UsageLimitSources.ts
index 7d40b0fb9..c59193184 100644
--- a/apps/server/src/usage/UsageLimitSources.ts
+++ b/apps/server/src/usage/UsageLimitSources.ts
@@ -3,6 +3,7 @@ import {
   UsageLimitSourceError,
   type UsageLimitSourceConsumeResetCreditInput,
   type ProviderConsumeResetCreditResult,
+  type ProviderDriverKind,
   type ServerSettings,
   UsageLimitSourceConfig,
   settingsSecretLiteral,
@@ -26,6 +27,7 @@ import * as SecretResolver from "@t3tools/secret-provider-core/server/SecretReso
 import * as SecretResolverLayer from "../secrets/SecretResolver.ts";
 import { resolveSettingsSecrets } from "../secrets/settingsSecretValue.ts";
 import * as Settings from "../serverSettings.ts";
+import { windowLimitsModel } from "../provider/claudeUsageLimits.ts";
 import { makeCliproxyApi } from "./cliproxyApi.ts";
 
 export class UsageLimitSources extends Context.Service<
@@ -79,7 +81,14 @@ export const make = Effect.gen(function* () {
     config: UsageLimitSourceConfig,
   ) {
     const checkedAt = DateTime.formatIso(yield* DateTime.now);
-    const base = { id, kind: config.kind, label: sourceLabel(id, config), checkedAt } as const;
+    const url = URL.parse(config.url);
+    const base = {
+      id,
+      kind: config.kind,
+      label: sourceLabel(id, config),
+      ...(url && /^https?:$/.test(url.protocol) ? { origin: url.origin } : {}),
+      checkedAt,
+    } as const;
     const managementKey = yield* readManagementKey(config);
     if (managementKey.length === 0) {
       return { ...base, accounts: [], error: missingManagementKey(config) };
@@ -198,3 +207,64 @@ export const make = Effect.gen(function* () {
 export const layer = Layer.effect(UsageLimitSources, make).pipe(
   Layer.provide(SecretResolverLayer.layer),
 );
+
+/** A hub answers with a usage limit only when every account it routes the driver to is spent. */
+export function hubPoolResetAt(
+  sources: ReadonlyArray<UsageLimitSourceSnapshot>,
+  driver: ProviderDriverKind,
+  model: string | null,
+  now: number,
+): string | null {
+  let earliest: number | null = null;
+  for (const source of sources) {
+    for (const account of source.accounts) {
+      if (account.driver !== driver) continue;
+      // An unread account may be the one still blocked, so its refill is unknown.
+      if (account.usageLimits.unavailable) return null;
+      const spent = account.usageLimits.windows.filter(
+        (window) => window.usedPercent >= 100 && windowLimitsModel(window, model),
+      );
+      if (spent.length === 0) return null;
+      const resets = spent.map((window) => Date.parse(window.resetsAt ?? ""));
+      if (resets.some((reset) => !Number.isFinite(reset))) return null;
+      const recoversAt = Math.max(...resets);
+      if (recoversAt <= now) return null;
+      earliest = earliest === null ? recoversAt : Math.min(earliest, recoversAt);
+    }
+  }
+  return earliest === null ? null : DateTime.formatIso(DateTime.makeUnsafe(earliest));
+}
+
+export class UsageLimitResetFallback extends Context.Reference<{
+  readonly resetAt: (
+    driver: ProviderDriverKind,
+    endpoint: string,
+    model: string | null,
+  ) => Effect.Effect<string | null>;
+}>("t3/usage/UsageLimitResetFallback", {
+  defaultValue: () => ({ resetAt: () => Effect.succeed(null) }),
+}) {}
+
+export const layerResetFallback = Layer.effect(
+  UsageLimitResetFallback,
+  Effect.gen(function* () {
+    const sources = yield* UsageLimitSources;
+    return {
+      resetAt: Effect.fn("UsageLimitResetFallback.resetAt")(function* (driver, endpoint, model) {
+        // Only the hub at the instance's endpoint serves its turns.
+        const atEndpoint = Effect.map(sources.current, (current) =>
+          current.filter((source) => source.origin === endpoint),
+        );
+        if ((yield* atEndpoint).length === 0) return null;
+        // The pool usually ran out after the last poll, so the cached accounts still show room.
+        yield* sources.refresh.pipe(Effect.timeout("5 seconds"), Effect.ignore);
+        return hubPoolResetAt(
+          yield* atEndpoint,
+          driver,
+          model,
+          DateTime.toEpochMillis(yield* DateTime.now),
+        );
+      }),
+    };
+  }),
+);
diff --git a/packages/contracts/src/providerUsageLimits.ts b/packages/contracts/src/providerUsageLimits.ts
index 851de4c72..901b09663 100644
--- a/packages/contracts/src/providerUsageLimits.ts
+++ b/packages/contracts/src/providerUsageLimits.ts
@@ -84,6 +84,8 @@ export const UsageLimitSourceSnapshot = Schema.Struct({
   id: UsageLimitSourceId,
   kind: Schema.Literal("cliproxy"),
   label: TrimmedNonEmptyString,
+  /** Origin of the hub, which also serves the agents sent through it. */
+  origin: Schema.optional(TrimmedNonEmptyString),
   checkedAt: IsoDateTime,
   accounts: ForwardCompatibleArray(UsageLimitSourceAccount),
   error: Schema.optional(TrimmedNonEmptyString),
diff --git a/packages/contracts/src/server.ts b/packages/contracts/src/server.ts
index a983e7c08..e8bcda3a7 100644
--- a/packages/contracts/src/server.ts
+++ b/packages/contracts/src/server.ts
@@ -70,6 +70,8 @@ export const ServerProviderAuth = Schema.Struct({
   subscriptionSharing: Schema.optional(Schema.Boolean),
   profileId: Schema.optional(TrimmedNonEmptyString),
   workspaceId: Schema.optional(TrimmedNonEmptyString),
+  /** Origin of the custom endpoint the instance sends its requests to. */
+  endpoint: Schema.optional(TrimmedNonEmptyString),
 });
 export type ServerProviderAuth = typeof ServerProviderAuth.Type;
 
```

# Confirmed findings

[0] apps/server/src/orchestration-v2/ProviderEventIngestor.ts:668 Hub endpoint comes from the provider-wide snapshot, not the failing run's route
The endpoint comes from `instances.getInstance(...)` -> `snapshot.getSnapshot` -> `auth.endpoint`. For Claude, that snapshot's `endpoint` is computed in checkClaudeProviderStatus from `readClaudeSettingsEnv(claudeSettings, cwd /* stateDir */, ...)`, which calls `claudeSettingsPaths(path, configDirPath, undefined, ...)` and so reads only user and managed settings files. A run, however, starts Claude with `settingSources: ["user", "project", "local"]` (ClaudeAdapterV2.ts:5314/5346), so a project's .claude/settings.json `env.ANTHROPIC_BASE_URL` can send the run elsewhere. Trigger: the user settings point at hub A, and a project overrides to another endpoint. That run fails with usage_limit and no resetAt, and `usageLimitResets.resetAt(driver, A, model)` stamps hub A's pool reset on a failure hub A never served. In the reverse case, a hub set only at project level is never consulted. Confirmation: a run where the Claude CLI applies the project-level ANTHROPIC_BASE_URL while every hub account for the driver is spent.

[1] apps/server/src/orchestration-v2/Adapters/CodexAdapterV2.ts:4814 Codex adapter's stale limited item can overwrite the hub-derived resetAt
publishRootTerminal stores the failure item in `limitedTurnItems` with the adapter's own resetAt, which is null when the snapshot had no spent window. The ingestor then adds the hub's resetAt only to its own domain event. On a later `account/rateLimits/updated`, the adapter checks its stale copy: `if (resetAt === null || item.failure.resetAt != null) continue;`. That check passes, so it emits `turn_item.updated` with `failure: { ...item.failure, resetAt }` taken from the single-account/native snapshot. The ingestor's `turn_item.updated` case stores the payload as is, replacing the hub's pool reset. Confirmation: Codex sending a rate-limit update with a spent window that has a reset while the limited item is still kept (e.g. from another thread on the same app-server) behind a hub.

[2] apps/server/src/provider/ClaudeProvider.ts:779 Hub endpoint dropped when Claude capabilities probe fails
checkClaudeProviderStatus returns early when the capabilities probe fails or times out (`if (!capabilities) { return buildServerProvider({ ... auth: { status: "unknown" }, ... }) }`). ANTHROPIC_BASE_URL and `const endpoint = customApiEndpoint ? URL.parse(baseUrl?.trim() ?? "")?.origin : undefined;` are only computed after that return, although both come from settings and environment, not from the probe. While that snapshot is current, the ingestor's `(...)?.auth.endpoint` is undefined, so the hub fallback is skipped and a proxied usage_limit is stored with resetAt null. The mechanism is in the code. The trigger is a probe failure or timeout in a real environment. Seeing a proxied 429 stored without a reset after a probe timeout, with a hub at that origin, would confirm it.

[3] apps/server/src/provider/CodexProvider.ts:121 Codex routed to a hub via OPENAI_BASE_URL env publishes no endpoint
codexRouteBaseUrl only reads config/read: `if (providerId === "openai") return routing.openai_base_url || null;`. With openai_base_url unset but OPENAI_BASE_URL=http://hub:8317/v1 in the instance environment, it returns null, so routesToNativeOpenai treats the route as native and codexCustomEndpoint returns undefined. No auth.endpoint is published, so the ingestor never asks the hub and stores resetAt null. CodexManagedRuntime deletes OPENAI_BASE_URL because it redirects traffic, so the repo assumes Codex honours it. Whether the current Codex CLI still does, and leaves it out of config/read, is outside the code.

[4] apps/server/src/provider/CodexProvider.ts:774 Endpoint comes from machine-wide config/read, not the failing workspace's routing
The probe reads `client.request("config/read", { includeLayers: false })` and its comment says it excludes the launch project's config. If a trusted project's .codex/config.toml sets a different model_provider or base_url, the run's real hub can differ from auth.endpoint. Then the fallback either finds no hub or reads an unrelated hub's pool. Confirming this needs evidence that Codex applies project-level routing overrides to app-server turns.

[5] apps/server/src/provider/CodexProvider.ts:774 Codex endpoint missing when config/read times out or account/read returns early
`endpoint: config ? codexCustomEndpoint(config) : undefined` leaves the endpoint undefined when config/read fails or exceeds CODEX_CONFIG_PROBE_TIMEOUT_MS. The early return `if (!accountResponse.account && accountResponse.requiresOpenaiAuth)` skips config/read entirely. In the early-return case the instance is already reported as unauthenticated (line 913), and the timeout depends on probe timing. Confirming this needs a usable hub-routed Codex instance that hits either path.

[6] apps/server/src/usage/UsageLimitSources.ts:228 A full monthly_spend window with no reset makes the hub pool reset null
claudeUsageResponseToLimits adds `{ id: "monthly_spend", kind: "monthly", label: "Monthly spend", usedPercent: spendPercent }` with no resetsAt, and readSpendPercent can return 100. windowLimitsModel returns true for any id without the seven_day_ prefix, so this window joins `spent` next to an exhausted five_hour window that has a valid future reset. Date.parse("") is NaN, and `if (resets.some((reset) => !Number.isFinite(reset))) return null;` discards the known five-hour reset. The usage_limit failure is stored with resetAt null and recovery is not armed.

[7] apps/server/src/usage/UsageLimitSources.ts:256 Hub fallback matches sources by origin only, mixing path-prefixed hubs on one host
Trigger: two usage-limit sources configured as https://example.com/hub-a and https://example.com/hub-b (the management client keeps base paths: `base.pathname = base.pathname.replace(/(\/management\.html)?\/?$/i, "/")` in cliproxyApi.ts), with Codex/Claude pointed at https://example.com/hub-a/v1. Both snapshots store `{ origin: url.origin }` (line 89) and the provider endpoint is also reduced to an origin (`codexCustomEndpoint` returns `url.origin`; ClaudeProvider `URL.parse(...)?.origin`). The filter `current.filter((source) => source.origin === endpoint)` keeps both hubs, and hubPoolResetAt combines their accounts. An account with room in hub-b returns null, so recovery is suppressed; a spent hub-b account can supply an earlier reset, so the thread resumes or is snoozed at the wrong time.

[8] apps/server/src/usage/UsageLimitSources.ts:258 Reset fallback treats the empty, still-loading hub cache as 'no hub configured'
UsageLimitSources starts with `Ref.make<ReadonlyArray<UsageLimitSourceSnapshot>>([])` and runs its first load in the background (`yield* refresh.pipe(Effect.forkScoped)`). Newly added sources are also read in the background (`Stream.runForEach(() => refresh), Effect.forkScoped`). That read lists the hub's accounts, then calls once per account, at most 4 at a time, each with a 15s timeout, so it can take a while. If a proxied turn fails with usage_limit and no resetAt in that window, `if ((yield* atEndpoint).length === 0) return null;` returns without refreshing or waiting. ProviderEventIngestor computes hubResetAt only once and stores `failure = reported`, so the failure keeps no reset even after the hub loads and reports the spent pool. Confirming it needs a startup trace: a scheduled or queued turn hitting a spent pool before the first refresh publishes.

[9] apps/server/src/usage/UsageLimitSources.ts:260 An unrelated slow hub cancels the batch refresh, so the failing hub's fresh snapshot is never used
With two enabled usage-limit sources where the unrelated one is slow or unreachable (each management request may run up to 15s: `Effect.timeout("15 seconds")` in cliproxyApi.ts:428), the fallback's `yield* sources.refresh.pipe(Effect.timeout("5 seconds"), Effect.ignore);` cancels the whole refresh. `refresh` reads all sources with `Effect.forEach(entries, ..., { concurrency: 4 })` and only then runs `yield* publish(snapshots);` (UsageLimitSources.ts:124-129), so even the matching hub's prompt result is dropped. `hubPoolResetAt` then runs on the previous poll, which typically still shows room, and returns null. The usage_limit failure event is committed with no resetAt even though the matching hub reports a spent pool. The test mocks refresh as a single effect and does not cover multiple sources.

[10] apps/server/src/usage/UsageLimitSources.ts:260 Bursts of usage_limit failures each trigger a full hub re-read with no dedup, which can push accounts to probeFailed
Every proxied usage_limit terminal without a resetAt calls `sources.refresh`. Refreshes run one at a time (`refreshLock.withPermits(1)`) and are never deduplicated or skipped when the data is recent, so a burst of failing threads re-reads every account through the hub's api-call back to back. If the provider rate-limits these reads, `readAccount` records the account as unavailable (`Effect.orElseSucceed(() => ... makeUnavailableUsageLimits({ reason: "probeFailed" ...}))`) and `hubPoolResetAt` returns null (`if (account.usageLimits.unavailable) return null;`). Later failures then get no reset, and probe errors are published to the hub card. To confirm, show that api.anthropic.com/api/oauth/usage returns 429 when polled back to back like this.

# Task

Produce the review with exactly one finding per distinct defect. A defect is one root cause: one code change fixes it. The author reads every finding, so the same root cause must not appear twice.

- Findings with the same root cause become one finding, even when they describe different triggers, symptoms, files or lines. Read the code to decide: when one change fixes both, merge them. Keep the location where the fix belongs, and list each symptom and the other locations in the body.
- A finding that describes several defects with different fixes becomes one finding per defect.
- Keep every defect. Do not drop a finding because it looks minor or because you doubt it; the verifiers already decided that. Do not add defects that are not in the list.

# Rules

1. The evaluation is frozen at 2026-11-13T16:52:22+00:00. Do not read the review comments, discussion or later commits of pull request #36238. Do not use content created after 2026-11-13T16:52:22+00:00.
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
I'm weighing whether to merge two findings. The first is the Claude endpoint being read only from user-level settings, missing project overrides, with the fix in ClaudeProvider or the ingestor to use the run's endpoint. The second is the Codex endpoint read from machine-wide config instead of project config, which looks like the same underlying issue: an endpoint taken from a provider-wide snapshot rather than the run's route. I'm asking whether one change in the ingestor would address both.

I'm going through the rest of the list: the Codex snapshot issue looks like it shares the ingestor root cause, so I'd fold it into the Claude endpoint finding. The probe-failure and early-return items each touch a different provider file, so they stay separate. The remaining items (env var, stale adapter writes, spend reset, origin matching, cache at startup, and the slow hub) each have their own distinct fix.

I'm checking the remaining list for merges. The two endpoint findings, Claude and Codex, share the same ingestor root cause, so I'm leaving them combined, while the probe and early-return items need separate fixes in their own provider files. Line numbers look roughly right around the endpoint assignment, so I'm moving on to writing the output.


```

I ended up with 10 findings from the 11 confirmed ones. I merged one pair and kept everything else separate.

**Merged: [0] and [4].** Both come from one design choice in `ProviderEventIngestor.ts`. The hub endpoint is read from the instance-wide provider snapshot, not from the failing run's own route. For Claude, that snapshot reads only user and managed settings, but a run also loads project settings ([0]). For Codex, the snapshot reads machine-wide `config/read`, not a trusted project's `.codex/config.toml` ([4]). Recording the endpoint on the run, and reading it from there, fixes both.

**Kept separate, even though they look alike:**
- **[2] and [5]** both lose the endpoint when a probe fails. They need separate fixes in two files: in `ClaudeProvider.ts`, compute the endpoint before the early return. In `CodexProvider.ts`, handle a `config/read` timeout and the early return when `account/read` reports no login.
- **[3]** has its own fix: also read the `OPENAI_BASE_URL` environment variable when working out the Codex route.
- **[9] and [10]** both concern the fallback's call to `sources.refresh`. Refreshing only the matching hub fixes [9] but does nothing to stop back-to-back re-reads, which [10] needs.
- **[1], [6], [7] and [8]** each have a distinct root cause and fix.

```json
{"findings": [
{"file": "apps/server/src/orchestration-v2/ProviderEventIngestor.ts", "line": 668, "title": "Hub endpoint comes from the instance-wide provider snapshot, not the failing run's actual route", "body": "The ingestor resolves the hub via `instances.getInstance(...)` -> `snapshot.getSnapshot` -> `auth.endpoint`, which describes the provider's machine/user-level routing rather than where the failing run was sent. Claude: checkClaudeProviderStatus computes `endpoint` from `readClaudeSettingsEnv(claudeSettings, cwd /* stateDir */, ...)`, reading only user and managed settings, but runs start with `settingSources: [\"user\", \"project\", \"local\"]` (ClaudeAdapterV2.ts ~5314/5346), so a project `.claude/settings.json` `env.ANTHROPIC_BASE_URL` can route the run elsewhere. Codex (CodexProvider.ts:774): the endpoint is derived from `config/read` with `includeLayers: false`, which excludes the launch project's config, so a trusted project's `.codex/config.toml` model_provider/base_url can differ. Result: `usageLimitResets.resetAt(driver, A, model)` stamps hub A's pool reset on a failure hub A never served, or the run's real hub (set only at project level) is never consulted and resetAt stays null. The fix is to record and use the endpoint the run actually used.", "sources": [0, 4]},
{"file": "apps/server/src/orchestration-v2/Adapters/CodexAdapterV2.ts", "line": 4814, "title": "Codex adapter's stale limited item can overwrite the hub-derived resetAt", "body": "publishRootTerminal keeps the failure item in `limitedTurnItems` with the adapter's own resetAt (null when no spent window was known). The ingestor adds the hub's resetAt only to its own domain event. On a later `account/rateLimits/updated`, the adapter's check `if (resetAt === null || item.failure.resetAt != null) continue;` still sees null on its stale copy and emits `turn_item.updated` with `failure: { ...item.failure, resetAt }` from the single-account/native snapshot. The ingestor stores that payload as is, replacing the hub's pool reset with a wrong time.", "sources": [1]},
{"file": "apps/server/src/provider/ClaudeProvider.ts", "line": 779, "title": "Claude hub endpoint is dropped when the capabilities probe fails or times out", "body": "checkClaudeProviderStatus returns early with `auth: { status: \"unknown\" }` when `!capabilities`, before ANTHROPIC_BASE_URL and `const endpoint = customApiEndpoint ? URL.parse(baseUrl?.trim() ?? \"\")?.origin : undefined;` are computed, even though both come only from settings and environment. While that snapshot is current, the ingestor's `(...)?.auth.endpoint` is undefined, so the hub fallback is skipped and a proxied usage_limit is stored with resetAt null.", "sources": [2]},
{"file": "apps/server/src/provider/CodexProvider.ts", "line": 121, "title": "Codex routed to a hub via OPENAI_BASE_URL env publishes no endpoint", "body": "codexRouteBaseUrl reads only config/read: `if (providerId === \"openai\") return routing.openai_base_url || null;`. If openai_base_url is unset but the instance environment has OPENAI_BASE_URL=http://hub:8317/v1 (CodexManagedRuntime deletes that variable because it redirects traffic), the function returns null, routesToNativeOpenai treats the route as native, and codexCustomEndpoint returns undefined. No auth.endpoint is published, so the ingestor never asks the hub and stores resetAt null.", "sources": [3]},
{"file": "apps/server/src/provider/CodexProvider.ts", "line": 774, "title": "Codex endpoint missing when config/read fails or times out, or when account/read returns early", "body": "`endpoint: config ? codexCustomEndpoint(config) : undefined` leaves the endpoint undefined when config/read fails or exceeds CODEX_CONFIG_PROBE_TIMEOUT_MS. The early return `if (!accountResponse.account && accountResponse.requiresOpenaiAuth)` skips config/read entirely. A hub-routed instance then publishes no auth.endpoint, so its proxied usage_limit failures are stored without the hub's reset.", "sources": [5]},
{"file": "apps/server/src/usage/UsageLimitSources.ts", "line": 228, "title": "A full monthly_spend window with no reset makes the hub pool reset null", "body": "claudeUsageResponseToLimits adds `{ id: \"monthly_spend\", kind: \"monthly\", ..., usedPercent: spendPercent }` with no resetsAt, and readSpendPercent can return 100. windowLimitsModel returns true for any id without the seven_day_ prefix, so this window joins `spent` next to an exhausted five_hour window that has a valid future reset. Date.parse(\"\") is NaN, and `if (resets.some((reset) => !Number.isFinite(reset))) return null;` discards the known reset, so the usage_limit is stored with resetAt null and recovery is not armed.", "sources": [6]},
{"file": "apps/server/src/usage/UsageLimitSources.ts", "line": 256, "title": "Hub fallback matches sources by origin only, mixing path-prefixed hubs on one host", "body": "Sources at https://example.com/hub-a and https://example.com/hub-b (cliproxyApi.ts keeps base paths) both store `{ origin: url.origin }` (line 89), and provider endpoints are also reduced to an origin (codexCustomEndpoint returns `url.origin`; ClaudeProvider uses `URL.parse(...)?.origin`). `current.filter((source) => source.origin === endpoint)` keeps both hubs and hubPoolResetAt combines their accounts. An account with room in hub-b makes it return null, which suppresses recovery. A spent hub-b account can supply an earlier reset, so the thread resumes or is snoozed at the wrong time.", "sources": [7]},
{"file": "apps/server/src/usage/UsageLimitSources.ts", "line": 258, "title": "Reset fallback treats the empty, still-loading hub cache as 'no hub configured'", "body": "UsageLimitSources starts with `Ref.make([])` and runs its first load (and loads of newly added sources) in the background. Each load can take a long time: per-account calls, at most 4 at a time, 15s timeout each. A proxied usage_limit without a reset in that window hits `if ((yield* atEndpoint).length === 0) return null;`, which returns without refreshing or waiting. The ingestor computes hubResetAt only once, so the failure keeps no reset even after the hub loads and reports the spent pool.", "sources": [8]},
{"file": "apps/server/src/usage/UsageLimitSources.ts", "line": 260, "title": "An unrelated slow hub cancels the whole refresh, so the matching hub's fresh data is discarded", "body": "`yield* sources.refresh.pipe(Effect.timeout(\"5 seconds\"), Effect.ignore);` times out the refresh of every source. refresh reads all sources with `Effect.forEach(entries, ..., { concurrency: 4 })` and runs `publish(snapshots)` only after all of them finish (UsageLimitSources.ts:124-129). With a second slow or unreachable source (each request up to 15s), the matching hub's prompt result is dropped. hubPoolResetAt then runs on the previous poll, which usually still shows room, returns null, and the failure is committed without a resetAt. The test mocks refresh as a single effect and does not cover multiple sources.", "sources": [9]},
{"file": "apps/server/src/usage/UsageLimitSources.ts", "line": 260, "title": "Bursts of usage_limit failures each trigger a full hub re-read with no dedup or freshness check", "body": "Every proxied usage_limit terminal without a resetAt calls `sources.refresh`. Refreshes are serialized (`refreshLock.withPermits(1)`) but never deduplicated or skipped when the data is recent, so a burst of failing threads re-reads every account back to back. If the upstream rate-limits these reads, readAccount records `makeUnavailableUsageLimits({ reason: \"probeFailed\" })`, hubPoolResetAt returns null (`if (account.usageLimits.unavailable) return null;`), later failures get no reset, and probe errors are published to the hub card.", "sources": [10]}
]}
```
