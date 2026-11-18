# Session 8: verify

Model: anthropic/claude-opus-5-5 (high). Time: 1.3 min. Tokens: 22 input, 244360 cached, 5993 output.

## Prompt

````markdown
You verify candidate bugs that other reviewers found in pull request #36238 in pingdotgg/t3code ("fix(server): proxied usage limits take their reset time from the CLIProxyAPI hub"). You get a few candidates, so check each one properly in the code before you decide.

# Repository

The working directory is pingdotgg/t3code at commit e42fc7e05932775d9ed8ac82cb20657dd40d33db, the head of this pull request. The branch `main` is at f313d0a6cb843551fb60e57a454a71e71a3a8c04. The changes under review are `git diff main...HEAD`, shown under "Diff" below. You can read any file and run read-only commands such as `rg`, `git` and `sed`. Do not write files and do not run tests: decide each candidate from the code. Other verifiers work in the same checkout at the same time.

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

# Candidates

[10] apps/server/src/provider/CodexProvider.ts:121 Codex routed to a hub via OPENAI_BASE_URL in its environment gets no endpoint
codexCustomEndpoint derives the endpoint only from config/read (openai_base_url or model_providers[...].base_url). Codex also honours the OPENAI_BASE_URL environment variable for its built-in openai provider; CodexManagedRuntime.ts deletes it precisely because it redirects traffic. A Codex instance whose instance environment sets OPENAI_BASE_URL=http://hub:8317/v1, the same way the reproduction points Claude at the hub with ANTHROPIC_BASE_URL, has openai_base_url unset in config/read. codexRouteBaseUrl returns null, so the route is treated as native, endpoint is undefined and auth.endpoint is never published. When the pool runs out, the ingestor skips the hub fallback and stores resetAt null. Recovery and snooze stay unarmed for the most common way of pointing Codex at a CLIProxyAPI hub.

[11] apps/server/src/provider/CodexProvider.ts:774 Match the endpoint used by the failing workspace, not the machine probe
This endpoint comes from the machine-wide app-server config/read probe, which deliberately excludes the server launch project's config. Codex can use project-specific routing in the actual run, so a workspace can route through a hub while this snapshot has no endpoint, or route through a different hub than the snapshot reports. In the first case no reset is recovered; in the second an unrelated pool can provide the reset. The fallback needs the route effective for the failing run.

[12] apps/server/src/provider/CodexProvider.ts:774 Codex endpoint is lost when config/read times out or account/read requires OpenAI auth
endpoint is set only when the optional config/read succeeds within CODEX_CONFIG_PROBE_TIMEOUT_MS and the discovery deadline; otherwise config is undefined and so is the endpoint. The probe also returns early with no config read at all when `!accountResponse.account && accountResponse.requiresOpenaiAuth`. That happens for a built-in openai provider redirected via openai_base_url to a hub with no stored ChatGPT login. In either case the Codex snapshot has no auth.endpoint, and a hub 429 is stored with resetAt null until a later probe succeeds.

[13] apps/server/src/usage/UsageLimitSources.ts:228 Do not let the monthly extra-spend window invalidate a session reset
Claude usage conversion adds monthly_spend when extra usage or an enterprise spend budget is enabled, but that window has no resetsAt. If its budget is at 100% and the subscription's five-hour window is also exhausted with a valid reset, both enter spent and the missing monthly reset makes this function return null. Exhausted extra spending is not evidence that the subscription window has no known reset, so the reported session-limit failure cannot arm recovery.

[14] apps/server/src/usage/UsageLimitSources.ts:228 A full monthly spend window hides a known rolling reset
Claude hub snapshots can contain a `monthly_spend` window at 100% with no `resetsAt`, alongside an exhausted five-hour or weekly window with a valid future reset. The spend window is included in `spent`, so its missing reset makes the entire pool return null. Monthly spend is the extra-usage budget and is produced without a reset by `claudeUsageResponseToLimits`; its exhaustion does not prevent the regular rolling allowance from refilling.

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

1. The evaluation is frozen at 2026-11-13T16:52:22+00:00. Do not read the review comments, discussion or later commits of pull request #36238. Do not use content created after 2026-11-13T16:52:22+00:00.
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
I'm going to check the code to confirm each candidate, starting with the probe in CodexProvider.ts.


```

**grep** (completed)

```json
{
  "pattern": "requiresOpenaiAuth|config/read|readConfig|CODEX_CONFIG_PROBE_TIMEOUT_MS|OPENAI_BASE_URL|endpoint",
  "path": "apps/server/src/provider/CodexProvider.ts"
}
```

Output:

```
Found 12 matches
/work/apps/server/src/provider/CodexProvider.ts:
  Line 120: /** The origin of the custom endpoint Codex sends model requests to, if it uses one. */

  Line 134:   account.requiresOpenaiAuth && account.account?.type !== "apiKey" && routesToNativeOpenai(config);

  Line 138: const CODEX_CONFIG_PROBE_TIMEOUT_MS = 3_000;

  Line 156:   readonly endpoint?: string | undefined;

  Line 162:   /** Undefined when `config/read` failed, so T3 cannot know Codex's default program. */

  Line 720:   if (!accountResponse.account && accountResponse.requiresOpenaiAuth) {

  Line 744:         client.request("config/read", { includeLayers: false }),

  Line 746:         CODEX_CONFIG_PROBE_TIMEOUT_MS,

  Line 774:     endpoint: config ? codexCustomEndpoint(config) : undefined,

  Line 913:   if (account.requiresOpenaiAuth) {

  Line 1093:       auth: snapshot.endpoint

  Line 1094:         ? { ...accountStatus.auth, endpoint: snapshot.endpoint }

```

**grep** (completed)

```json
{
  "pattern": "OPENAI_BASE_URL",
  "path": "apps/server/src"
}
```

Output:

```
Found 3 matches
/work/apps/server/src/provider/CodexManagedRuntime.test.ts:
  Line 104:           OPENAI_BASE_URL: "https://user-proxy.test",

  Line 140:           assert.isUndefined(effective.environment.OPENAI_BASE_URL);


/work/apps/server/src/provider/CodexManagedRuntime.ts:
  Line 124:     delete environment.OPENAI_BASE_URL;

```

## Turn 2

**read** (completed)

```json
{
  "path": "apps/server/src/provider/CodexProvider.ts",
  "offset": 690,
  "limit": 100
}
```

Output:

```
Read file apps/server/src/provider/CodexProvider.ts, lines 690-789
690:             snapshot: response.rateLimits,
691:             rateLimitsByLimitId: response.rateLimitsByLimitId,
692:             resetCredits: response.rateLimitResetCredits,
693:             accountId: response.accountId,
694:           }
695:         : { failure: "Codex did not answer the usage request." },
696:     ),
697:     Effect.catch((error) =>
698:       Effect.logDebug("Codex rate-limit read failed.", { cause: error }).pipe(
699:         Effect.as<CodexRateLimitsProbe>({ failure: codexRateLimitsFailureMessage(error) }),
700:       ),
701:     ),
702:   );
703: 
704: const probeCodexAppServerProvider = Effect.fn("probeCodexAppServerProvider")(function* (input: {
705:   readonly probeTimeoutMs: number;
706:   readonly binaryPath: string;
707:   readonly homePath?: string;
708:   readonly launchArgs?: string;
709:   readonly cwd: string;
710:   readonly environment?: NodeJS.ProcessEnv;
711:   readonly skipNativeUsage?: boolean;
712: }) {
713:   const spawnedAtMs = DateTime.toEpochMillis(yield* DateTime.now);
714:   const { client, initialize } = yield* withCodexAppServerClient(input);
715: 
716:   const versionMatch = initialize.userAgent.match(/\/([^\s]+)/);
717:   const version = versionMatch ? versionMatch[1] : undefined;
718: 
719:   const accountResponse = yield* client.request("account/read", {});
720:   if (!accountResponse.account && accountResponse.requiresOpenaiAuth) {
721:     return {
722:       account: accountResponse,
723:       version,
724:       models: [],
725:       skills: [],
726:     } satisfies CodexAppServerProviderSnapshot;
727:   }
728: 
729:   // Optional discovery must finish before the outer timeout can discard the account result.
730:   const deadlineMs = spawnedAtMs + input.probeTimeoutMs - CODEX_DISCOVERY_MARGIN_MS;
731:   const [skillsResponse, models, { config, nativeUsage, rateLimits }] = yield* Effect.all(
732:     [
733:       withCodexDiscoveryDeadline(client.request("skills/list", { cwds: [input.cwd] }), deadlineMs),
734:       accountResponse.account?.type === "chatgpt"
735:         ? requestCodexChatGptModels({
736:             client,
737:             codexHome: initialize.codexHome,
738:             spawnedAtMs,
739:             deadlineMs,
740:           })
741:         : withCodexDiscoveryDeadline(requestAllCodexModels(client), deadlineMs),
742:       // The shared catalog must exclude config from the server's launch project.
743:       withCodexDiscoveryDeadline(
744:         client.request("config/read", { includeLayers: false }),
745:         deadlineMs,
746:         CODEX_CONFIG_PROBE_TIMEOUT_MS,
747:       ).pipe(
748:         Effect.catch(() => Effect.logDebug("Codex config read failed.").pipe(Effect.as(undefined))),
749:         Effect.flatMap((config) => {
750:           // Only a confirmed native route may probe or publish the login's quota.
751:           const nativeUsage =
752:             !input.skipNativeUsage &&
753:             config !== undefined &&
754:             codexRoutesSpendNativeQuota(accountResponse, config.config);
755:           const readUsage: Effect.Effect<CodexRateLimitsProbe | undefined> = nativeUsage
756:             ? readCodexRateLimits(client, deadlineMs)
757:             : Effect.undefined;
758:           return readUsage.pipe(
759:             Effect.map((rateLimits) => ({
760:               config: config?.config,
761:               nativeUsage,
762:               rateLimits,
763:             })),
764:           );
765:         }),
766:       ),
767:     ],
768:     { concurrency: "unbounded" },
769:   );
770: 
771:   const cyberAccess = Option.getOrUndefined(decodeCodexCyberAccessConfig(config));
772:   return {
773:     account: accountResponse,
774:     endpoint: config ? codexCustomEndpoint(config) : undefined,
775:     nativeUsage,
776:     ...(rateLimits ? { rateLimits } : {}),
777:     version,
778:     models,
779:     serviceTier: config?.service_tier ??
… (702 more characters in traces.json.gz)
```

**read** (completed)

```json
{
  "path": "apps/server/src/provider/CodexManagedRuntime.ts",
  "offset": 95,
  "limit": 50
}
```

Output:

```
Read file apps/server/src/provider/CodexManagedRuntime.ts, lines 95-138
95:       Effect.provideService(FileSystem.FileSystem, fs),
96:       Effect.provideService(Path.Path, path),
97:       Effect.mapError(
98:         (cause) =>
99:           new ProviderSetupError({
100:             instanceId: options.instanceId,
101:             operation: "runtime",
102:             detail: cause.message,
103:           }),
104:       ),
105:     );
106:     yield* fs.makeDirectory(homePath, { recursive: true }).pipe(
107:       Effect.mapError(
108:         () =>
109:           new ProviderSetupError({
110:             instanceId: options.instanceId,
111:             operation: "runtime",
112:             detail: "Could not prepare the managed Codex runtime.",
113:           }),
114:       ),
115:     );
116:     // Ambient CLI overrides cannot redirect a T3-owned token to a different provider.
117:     const environment: NodeJS.ProcessEnv = {
118:       ...options.environment,
119:       CODEX_HOME: homePath,
120:     };
121:     delete environment.ACCESS_TOKEN;
122:     delete environment.T3CODE_CODEX_LAUNCH_ARGS;
123:     delete environment.OPENAI_API_KEY;
124:     delete environment.OPENAI_BASE_URL;
125:     return {
126:       config: decodeSettings({
127:         enabled: options.enabled,
128:         setupMode: "managed",
129:         binaryPath: executable.executablePath,
130:         homePath,
131:         launchArgs: managedCodexLaunchArgs(invocation.command, authArgs),
132:       }),
133:       environment,
134:       revision: profileKey,
135:     } satisfies CodexEffectiveRuntime;
136:   });
137:   return { auth, resolve, installation, homePath, homeLayout };
138: });
```

## Turn 3

Thinking:

```
I'm trying to recall whether Codex still honors the OPENAI_BASE_URL environment variable. It was honored for the built-in openai provider in the past, but I think newer versions deprecated it in favor of an openai_base_url config setting.

I'm checking whether Codex still reads the OPENAI_BASE_URL env var, since newer versions seem to have moved that setting into a config option. Reading the config probably won't show the env var, and I'm wondering whether the PR's routing logic, which already treated a null base URL as native, is actually a defect or just inherited behavior.

Next I'm checking whether the project-level config could override the model provider, since Codex does layer `.codex/config.toml` for trusted projects. The `config/read` call doesn't pass a cwd, so it only sees user config, which makes this look like a limitation rather than a clear defect. Last, I'm wondering whether an `openai_base_url` pointing at the hub changes the `requiresOpenaiAuth` early return.

I'm checking whether `requires_openai_auth` stays true for the built-in OpenAI provider even when a custom base URL is set, which would trigger the early return before any endpoint is reported. I'm also wondering how the status line at around 913 handles that case, and whether an API key supplied through the environment would show up as an account at all.


```

**read** (completed)

```json
{
  "path": "apps/server/src/provider/CodexProvider.ts",
  "offset": 895,
  "limit": 50
}
```

Output:

```
Read file apps/server/src/provider/CodexProvider.ts, lines 895-944
895:     account.account,
896:     rateLimits && "snapshot" in rateLimits ? rateLimits.snapshot.planType : undefined,
897:   );
898:   const authEmail = codexAccountEmail(account.account);
899:   const workspaceId =
900:     rateLimits && "accountId" in rateLimits ? rateLimits.accountId?.trim() : undefined;
901:   const auth = {
902:     status: account.account ? ("authenticated" as const) : ("unknown" as const),
903:     ...(account.account?.type ? { type: account.account?.type } : {}),
904:     ...(authLabel ? { label: authLabel } : {}),
905:     ...(authEmail ? { email: authEmail } : {}),
906:     ...(workspaceId ? { workspaceId } : {}),
907:   } satisfies ServerProvider["auth"];
908: 
909:   if (account.account) {
910:     return { status: "ready", auth };
911:   }
912: 
913:   if (account.requiresOpenaiAuth) {
914:     return {
915:       status: "error",
916:       auth: { status: "unauthenticated" },
917:       message: codexHome
918:         ? `Codex CLI is not authenticated. Run \`codex login\` with CODEX_HOME set to ${quotePath(codexHome)} and try again.`
919:         : "Codex CLI is not authenticated. Run `codex login` and try again.",
920:     };
921:   }
922: 
923:   return { status: "ready", auth };
924: }
925: 
926: export const checkCodexProviderStatus = Effect.fn("checkCodexProviderStatus")(function* (
927:   codexSettings: CodexSettings,
928:   probe: (input: {
929:     readonly probeTimeoutMs: number;
930:     readonly binaryPath: string;
931:     readonly homePath?: string;
932:     readonly launchArgs?: string;
933:     readonly cwd: string;
934:     readonly environment?: NodeJS.ProcessEnv;
935:     readonly skipNativeUsage?: boolean;
936:   }) => Effect.Effect<
937:     CodexAppServerProviderSnapshot,
938:     CodexErrors.CodexAppServerError,
939:     ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem | Path.Path | Scope.Scope
940:   > = probeCodexAppServerProvider,
941:   environment?: NodeJS.ProcessEnv,
942:   managedAuth?: ServerProvider["auth"],
943: ): Effect.fn.Return<
944:   ServerProviderDraft,
[Output truncated. Continue reading with offset: 945]
```

**read** (completed)

```json
{
  "path": "apps/server/src/provider/CodexProvider.ts",
  "offset": 1040,
  "limit": 80
}
```

Output:

```
Read file apps/server/src/provider/CodexProvider.ts, lines 1040-1106
1040:     ? { status: "ready" as const, auth: managedAuth, message: undefined }
1041:     : accountProbeStatus(
1042:         snapshot,
1043:         codexSettings.homePath
1044:           ? expandHomePath(codexSettings.homePath, yield* HostProcess.HomeDirectory)
1045:           : undefined,
1046:       );
1047:   // Sign-in guidance still applies when Codex itself says it needs an OpenAI login.
1048:   const usageLimits =
1049:     !snapshot.nativeUsage && !accountStatus.message
1050:       ? makeUnavailableUsageLimits({ checkedAt, reason: "unsupported" })
1051:       : snapshot.rateLimits === undefined || "failure" in snapshot.rateLimits
1052:         ? makeUnavailableUsageLimits({
1053:             checkedAt,
1054:             reason: "probeFailed",
1055:             ...(accountStatus.message ? { message: accountStatus.message } : {}),
1056:             ...(snapshot.rateLimits ? { message: snapshot.rateLimits.failure } : {}),
1057:           })
1058:         : codexRateLimitsToLimits({
1059:             snapshot: snapshot.rateLimits.snapshot,
1060:             rateLimitsByLimitId: snapshot.rateLimits.rateLimitsByLimitId,
1061:             resetCredits: snapshot.rateLimits.resetCredits,
1062:             checkedAt,
1063:           });
1064: 
1065:   return buildServerProvider({
1066:     presentation: CODEX_PRESENTATION,
1067:     enabled: codexSettings.enabled,
1068:     checkedAt,
1069:     models: pipe(
1070:       appendCustomCodexModels(snapshot.models ?? [], codexSettings.customModels),
1071:       applyPreferredCodexDefaultModel,
1072:       (models) => applyConfiguredCodexServiceTier(models, snapshot.serviceTier),
1073:       (models) => applyConfiguredCodexCyberAccess(models, snapshot),
1074:     ),
1075:     skills: snapshot.skills,
1076:     slashCommands: [
1077:       COMPACT_SLASH_COMMAND,
1078:       {
1079:         name: "goal",
1080:         description: "Set a goal Codex keeps working toward until it is done",
1081:         input: { hint: "Objective, or pause, resume, clear" },
1082:       },
1083:       {
1084:         name: "feedback",
1085:         description: "Send this thread and Codex logs to OpenAI",
1086:         input: { hint: "Describe the issue (optional)" },
1087:       },
1088:     ],
1089:     probe: {
1090:       installed: true,
1091:       version: snapshot.version ?? null,
1092:       status: snapshot.models === undefined ? "warning" : accountStatus.status,
1093:       auth: snapshot.endpoint
1094:         ? { ...accountStatus.auth, endpoint: snapshot.endpoint }
1095:         : accountStatus.auth,
1096:       ...(accountStatus.message
1097:         ? { message: accountStatus.message }
1098:         : snapshot.models === undefined
1099:           ? { message: "Codex did not return its model catalog in time." }
1100:           : {}),
1101:       ...(managedAuth ? {} : { usageLimits }),
1102:     },
1103:   });
1104: });
1105: 
1106: export { makePendingCodexProvider };
```

## Turn 4

Thinking:

```
I'm checking how a requiresOpenaiAuth provider behaves with no account, where status shows an error saying it isn't authenticated. I'm wondering whether Codex turns would run at all without a login, and whether an OPENAI_API_KEY in the environment would make account/read return an apiKey account. I'm also considering whether pointing openai_base_url at a hub that takes API keys would get around the auth requirement.

I'm weighing whether a hub using API keys could sidestep the auth requirement, and whether an OPENAI_API_KEY in the environment would show up in account/read. The timeout case looks like a plausible edge for the config/read probe, since a 3s timeout would just mean no endpoint. I'm less sure about the auth part, since the instance already reports unauthenticated.

I'm thinking the timeout case is a real failure mode for the config/read probe, since a 3-second timeout would leave the endpoint unknown. I'm less sure the auth path matters here, because the instance already reports unauthenticated and an environment API key would likely make account/read return an apiKey account. I'll keep the verdict as plausible and move on to checking the monthly_spend window in claudeUsageResponseToLimits.


```

**grep** (completed)

```json
{
  "pattern": "monthly_spend",
  "path": "apps/server/src"
}
```

Output:

```
Found 3 matches
/work/apps/server/src/usage/cliproxyApi.test.ts:
  Line 412:         ["monthly_spend", expect.closeTo(9.262, 10)],


/work/apps/server/src/provider/claudeUsageLimits.ts:
  Line 219:       id: "monthly_spend",


/work/apps/server/src/provider/claudeUsageLimits.test.ts:
  Line 132:     id: "monthly_spend",

```

## Turn 5

**read** (completed)

```json
{
  "path": "apps/server/src/provider/claudeUsageLimits.ts",
  "offset": 150,
  "limit": 110
}
```

Output:

```
Read file apps/server/src/provider/claudeUsageLimits.ts, lines 150-237
150: }
151: 
152: function makeWindow(
153:   id: keyof typeof WINDOWS & string,
154:   usedPercent: number,
155:   resetsAt: string | undefined,
156: ): ServerProviderUsageWindow {
157:   const window = WINDOWS[id]!;
158:   return {
159:     id,
160:     ...window,
161:     usedPercent: clampPercent(usedPercent),
162:     ...(resetsAt ? { resetsAt } : {}),
163:   };
164: }
165: 
166: /** Stream utilization is 0-1. Drop unnamed overage buckets until probed to avoid unreconcilable rows. */
167: export function claudeRateLimitEventToUpdate(
168:   info: SDKRateLimitInfo,
169:   names: ClaudeScopedLimitNames,
170: ): ProviderUsageLimitsUpdate | undefined {
171:   const type: string | undefined = info.rateLimitType;
172:   if (!type || typeof info.utilization !== "number") {
173:     return undefined;
174:   }
175:   const usedPercent = info.utilization * 100;
176:   const resetsAt = isoFromEpochSeconds(info.resetsAt);
177:   if (type in WINDOWS) {
178:     return { windows: [makeWindow(type, usedPercent, resetsAt)] };
179:   }
180:   if (type === OVERAGE_INCLUDED_EVENT_TYPE && names.overageIncluded) {
181:     return { windows: [scopedWindow(names.overageIncluded, usedPercent, resetsAt)] };
182:   }
183:   return undefined;
184: }
185: 
186: /** get_usage percentages are already 0-100. */
187: export function claudeUsageResponseToLimits(input: {
188:   readonly response: Pick<SDKControlGetUsageResponse, "rate_limits_available" | "rate_limits">;
189:   readonly checkedAt: string;
190: }): { readonly limits: ServerProviderUsageLimits; readonly names: ClaudeScopedLimitNames } {
191:   const { response, checkedAt } = input;
192:   if (!response.rate_limits_available || !response.rate_limits) {
193:     return {
194:       limits: makeUnavailableUsageLimits({
195:         checkedAt,
196:         reason: response.rate_limits_available ? "probeFailed" : "unsupported",
197:       }),
198:       names: { overageIncluded: undefined },
199:     };
200:   }
201:   const windows: ServerProviderUsageWindow[] = [];
202:   for (const id of Object.keys(WINDOWS)) {
203:     const window = response.rate_limits[id as "five_hour" | "seven_day"];
204:     if (!window || typeof window.utilization !== "number") continue;
205:     windows.push(makeWindow(id, window.utilization, isoFromString(window.resets_at)));
206:   }
207:   // The CLI's overage allowlist currently has one model; events refer to its first entry.
208:   let overageIncluded: string | undefined;
209:   for (const entry of readModelScoped(response.rate_limits)) {
210:     if (typeof entry.utilization !== "number") continue;
211:     windows.push(
212:       scopedWindow(entry.display_name, entry.utilization, isoFromString(entry.resets_at)),
213:     );
214:     overageIncluded ??= entry.display_name;
215:   }
216:   const spendPercent = readSpendPercent(response.rate_limits);
217:   if (spendPercent !== undefined) {
218:     windows.push({
219:       id: "monthly_spend",
220:       kind: "monthly",
221:       label: "Monthly spend",
222:       usedPercent: spendPercent,
223:     });
224:   }
225:   return {
226:     limits: makeUsageLimits({ checkedAt, windows }),
227:     names: { overageIncluded },
228:   };
229: }
230: 
231: export const recordClaudeUsageResponse = (
232:   namesRef: Ref.Ref<ClaudeScopedLimitNames>,
233:   input: Parameters<typeof claudeUsageResponseToLimits>[0],
234: ): Effect.Effect<ServerProviderUsageLimits> => {
235:   const { limits, names } = claudeUsageResponseToLimits(input);
236:   return Ref.set(namesRef, names).pipe(Effect.as(limits));
237: };
```

**grep** (completed)

```json
{
  "pattern": "claudeUsageResponseToLimits|usedPercent",
  "path": "apps/server/src/usage/cliproxyApi.ts"
}
```

Output:

```
Found 3 matches
/work/apps/server/src/usage/cliproxyApi.ts:
  Line 25: import { claudeUsageResponseToLimits } from "../provider/claudeUsageLimits.ts";

  Line 252:             usedPercent: window.used_percent,

  Line 335:           usageLimits: claudeUsageResponseToLimits({

```

## Turn 6

Thinking:

```
I'm confirming the monthly_spend window behaves correctly here: when it has no resetsAt and spend and the five-hour window both hit 100%, the reset value comes out as NaN and gets returned as null, and the window-limits check correctly treats it as not a seven-day window. The account stays blocked until the five-hour reset, so that's the answer I'd expect to give, though I'm still weighing something else.

I'm checking whether the account only gets blocked once both extra usage and the five-hour session are exhausted, in which case the reset should be the five-hour reset, so returning null looks wrong. The test treating a spent window without a reset as unknown seems meant for other cases, and I'm questioning whether applying it to monthly spend is a mistake. Next I need to check whether readSpendPercent can actually reach 100.


```

**grep** (completed)

```json
{
  "pattern": "function readSpendPercent",
  "path": "apps/server/src/provider/claudeUsageLimits.ts",
  "-A": 25
}
```

Output:

```
Found 1 matches
/work/apps/server/src/provider/claudeUsageLimits.ts:
  Line 96: function readSpendPercent(rateLimits: NonNullable<SDKControlGetUsageResponse["rate_limits"]>) {

```

## Turn 7

**read** (completed)

```json
{
  "path": "apps/server/src/provider/claudeUsageLimits.ts",
  "offset": 96,
  "limit": 30
}
```

Output:

```
Read file apps/server/src/provider/claudeUsageLimits.ts, lines 96-125
96: function readSpendPercent(rateLimits: NonNullable<SDKControlGetUsageResponse["rate_limits"]>) {
97:   const spend = Option.getOrUndefined(
98:     decodeSpendBudget((rateLimits as { readonly spend?: unknown }).spend),
99:   );
100:   // Minor-unit ratios require matching currency and scale; spend.percent is rounded.
101:   if (
102:     spend?.enabled &&
103:     spend.used.currency.trim().length > 0 &&
104:     spend.used.currency.trim() === spend.limit.currency.trim() &&
105:     spend.used.exponent === spend.limit.exponent
106:   ) {
107:     const percent = percentFromAmounts(spend.used.amount_minor, spend.limit.amount_minor);
108:     if (percent !== undefined) return percent;
109:   }
110: 
111:   const extra = rateLimits.extra_usage;
112:   if (extra?.is_enabled !== true) return undefined;
113:   const percent = percentFromAmounts(extra.used_credits, extra.monthly_limit) ?? extra.utilization;
114:   return typeof percent === "number" && Number.isFinite(percent) && percent >= 0
115:     ? clampPercent(percent)
116:     : undefined;
117: }
118: 
119: /**
120:  * `model_scoped` shipped in the CLI after the SDK typings we pin, so it is
121:  * read structurally until the `.d.ts` catches up.
122:  */
123: interface ModelScopedWindow {
124:   readonly display_name: string;
125:   readonly utilization: number | null;
[Output truncated. Continue reading with offset: 126]
```

## Turn 8

Thinking:

```
I'm checking whether the codebase still expects Codex to honor OPENAI_BASE_URL, since a managed-runtime comment suggests it does. I'm also wondering whether config/read reflects that environment variable.

I'm weighing candidates 11 and 12 as plausible too, and I'm wondering whether the turn's config could pick up a project-level `.codex/config.toml` for a trusted directory. I'm also noting that Codex may still honor `OPENAI_BASE_URL` even though it's deprecated, which keeps the trigger plausible despite the codebase dropping its handling.


```

I checked all five candidates against the code. One defect is confirmed; candidate 14 is the same defect as 13. The three Codex candidates are plausible, but whether they trigger depends on how the Codex CLI behaves, which the code alone can't show.

- **13 — confirmed.** A Claude hub account can carry a `monthly_spend` window from `claudeUsageResponseToLimits`, and that window never has a `resetsAt`.
  - `readSpendPercent` can return 100, and `windowLimitsModel` lets every window through unless its id starts with `seven_day_`. So a full monthly spend budget counts as a spent window.
  - Its missing reset becomes `NaN`. Then `if (resets.some((reset) => !Number.isFinite(reset))) return null;` throws away a known five-hour reset, and the usage-limit failure is stored with `resetAt` null.
- **14 — same as 13.** Same trigger, same line, same fix.
- **10 — plausible.** For the built-in openai provider with no `openai_base_url` in config, `codexRouteBaseUrl` returns `null`, so the route counts as native and no endpoint is published. `CodexManagedRuntime.ts` deletes `OPENAI_BASE_URL` with a comment that it can redirect traffic, so the repo itself assumes Codex honours it. What the code can't show is whether the current Codex CLI still reads that variable and leaves it out of `config/read`.
- **11 — plausible.** The probe calls `config/read` with `{ includeLayers: false }` and its comment says it skips the launch project's config. Real runs may load a trusted project's own `.codex/config.toml`. Confirming this needs evidence that Codex lets a project config override `model_provider` or `openai_base_url` for app-server turns.
- **12 — plausible.** Both mechanisms are real: the early return when `!accountResponse.account && accountResponse.requiresOpenaiAuth`, and the endpoint being dropped when `config/read` times out after 3 seconds. But the early-return case already marks the instance unauthenticated, and the timeout depends on probe timing. Confirming it needs a usable hub-routed Codex instance where `account/read` reports no account with `requiresOpenaiAuth`, or a slow `config/read` happening in practice.

```json
{"verdicts": [{"candidate": 10, "verdict": "plausible", "file": "apps/server/src/provider/CodexProvider.ts", "line": 121, "title": "Codex routed to a hub via OPENAI_BASE_URL env publishes no endpoint", "body": "codexRouteBaseUrl only reads config/read: `if (providerId === \"openai\") return routing.openai_base_url || null;`. With openai_base_url unset but OPENAI_BASE_URL=http://hub:8317/v1 in the instance environment, it returns null, so routesToNativeOpenai treats the route as native and codexCustomEndpoint returns undefined. No auth.endpoint is published, so the ingestor never asks the hub and stores resetAt null. CodexManagedRuntime deletes OPENAI_BASE_URL because it redirects traffic, so the repo assumes Codex honours it. Whether the current Codex CLI still does, and leaves it out of config/read, is outside the code.", "reason": "Mechanism is in the code; the trigger depends on Codex CLI env handling, which the code cannot show"}, {"candidate": 11, "verdict": "plausible", "file": "apps/server/src/provider/CodexProvider.ts", "line": 774, "title": "Endpoint comes from machine-wide config/read, not the failing workspace's routing", "body": "The probe reads `client.request(\"config/read\", { includeLayers: false })` and its comment says it excludes the launch project's config. If a trusted project's .codex/config.toml sets a different model_provider or base_url, the run's real hub can differ from auth.endpoint. Then the fallback either finds no hub or reads an unrelated hub's pool. Confirming this needs evidence that Codex applies project-level routing overrides to app-server turns.", "reason": "Depends on Codex project-config layering, which the code cannot establish"}, {"candidate": 12, "verdict": "plausible", "file": "apps/server/src/provider/CodexProvider.ts", "line": 774, "title": "Codex endpoint missing when config/read times out or account/read returns early", "body": "`endpoint: config ? codexCustomEndpoint(config) : undefined` leaves the endpoint undefined when config/read fails or exceeds CODEX_CONFIG_PROBE_TIMEOUT_MS. The early return `if (!accountResponse.account && accountResponse.requiresOpenaiAuth)` skips config/read entirely. In the early-return case the instance is already reported as unauthenticated (line 913), and the timeout depends on probe timing. Confirming this needs a usable hub-routed Codex instance that hits either path.", "reason": "Mechanism is real; whether it triggers depends on timing and on Codex auth behaviour"}, {"candidate": 13, "verdict": "confirmed", "file": "apps/server/src/usage/UsageLimitSources.ts", "line": 228, "title": "A full monthly_spend window with no reset makes the hub pool reset null", "body": "claudeUsageResponseToLimits adds `{ id: \"monthly_spend\", kind: \"monthly\", label: \"Monthly spend\", usedPercent: spendPercent }` with no resetsAt, and readSpendPercent can return 100. windowLimitsModel returns true for any id without the seven_day_ prefix, so this window joins `spent` next to an exhausted five_hour window that has a valid future reset. Date.parse(\"\") is NaN, and `if (resets.some((reset) => !Number.isFinite(reset))) return null;` discards the known five-hour reset. The usage_limit failure is stored with resetAt null and recovery is not armed.", "reason": "The extra-spend window has no reset, and its NaN drops the account's real refill time"}, {"candidate": 14, "verdict": "confirmed", "same_as": 13, "file": "apps/server/src/usage/UsageLimitSources.ts", "line": 228, "title": "Full monthly spend window hides a known rolling reset", "body": "Same defect as candidate 13.", "reason": "Duplicate of 13"}]}
```
