# Session 11: verify

Model: anthropic/claude-opus-5-5 (high). Time: 0.8 min. Tokens: 14 input, 108340 cached, 4082 output.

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

[25] apps/server/src/usage/UsageLimitSources.ts:260 An unrelated slow hub prevents the failing hub from refreshing
sources.refresh reads every enabled source and publishes only after the whole batch completes. If the matching hub responds promptly but another configured hub takes longer than five seconds, the timeout interrupts the batch before either snapshot is published. The fallback then reads the old cache and can permanently store resetAt as null even though the failing hub reported a spent pool. The timeout test mocks refresh as a single source and does not exercise this behavior.

[26] apps/server/src/usage/UsageLimitSources.ts:260 Refresh the matching hub independently of unrelated sources
sources.refresh reads every configured hub and publishes only after the whole batch finishes. An unrelated hub that takes more than five seconds, or a matching hub with enough account reads to exceed that budget, causes this timeout to interrupt the batch before any fresh snapshot is published. The fallback then uses the old snapshot that still shows room, so the reported failure remains permanently without a reset even when the relevant hub answered promptly.

[27] apps/server/src/usage/UsageLimitSources.ts:260 Refresh the matching hub independently of other sources
The fallback refreshes every configured source and publishes only after all reads finish. If an unrelated hub stalls, or the combined account reads take more than five seconds, the timeout interrupts the entire refresh even when the matching hub answered promptly. The fallback then uses the old snapshot, which commonly still shows room, and permanently stores resetAt as null. The test mocks refresh as a single operation and does not exercise the real multi-source implementation.

[28] apps/server/src/usage/UsageLimitSources.ts:260 An unrelated slow hub prevents refreshing the failing hub
`sources.refresh` refreshes every enabled source and publishes only after all reads finish. If the matching hub responds promptly but another configured hub or one of its accounts stalls for more than five seconds, this timeout interrupts the whole refresh and the fallback uses the old snapshot of the matching hub. A newly exhausted pool then still produces a null reset. The mocked refresh test does not exercise the real all-sources aggregation.

[29] apps/server/src/usage/UsageLimitSources.ts:260 Every usage_limit failure triggers a full hub re-read with no rate limiting, so bursts drive accounts to 'unavailable'
Each proxied usage_limit terminal calls sources.refresh, which re-reads every account of every hub through the management api-call, hitting api.anthropic.com/api/oauth/usage and chatgpt.com usage endpoints. When a pool runs out, many threads usually fail at once, and each queues its own serialized full refresh with no deduplication or freshness check. The code notes that the OAuth usage endpoint 'can return 429'. Under that burst, readAccount falls back to makeUnavailableUsageLimits(probeFailed), which is published, and hubPoolResetAt returns null as soon as any account is unavailable. Later failures in the burst therefore get resetAt null, and the hub card shows probe errors. The refresh also bypasses the BackgroundPolicy gate that the periodic poll respects.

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
I'm going to look at how the refresh logic works in UsageLimitSources.ts.


```

**read** (completed)

```json
{
  "path": "apps/server/src/usage/UsageLimitSources.ts",
  "offset": 30,
  "limit": 180
}
```

Output:

```
Read file apps/server/src/usage/UsageLimitSources.ts, lines 30-209
30: import { windowLimitsModel } from "../provider/claudeUsageLimits.ts";
31: import { makeCliproxyApi } from "./cliproxyApi.ts";
32: 
33: export class UsageLimitSources extends Context.Service<
34:   UsageLimitSources,
35:   {
36:     readonly current: Effect.Effect<ReadonlyArray<UsageLimitSourceSnapshot>>;
37:     readonly streamChanges: Stream.Stream<ReadonlyArray<UsageLimitSourceSnapshot>>;
38:     readonly refresh: Effect.Effect<void>;
39:     readonly consumeResetCredit: (
40:       input: UsageLimitSourceConsumeResetCreditInput,
41:     ) => Effect.Effect<ProviderConsumeResetCreditResult, UsageLimitSourceError>;
42:   }
43: >()("t3/usage/UsageLimitSources") {}
44: 
45: function sourceLabel(id: string, config: UsageLimitSourceConfig): string {
46:   if (config.label) return config.label;
47:   const fallback = id.trim() || "Usage limit source";
48:   try {
49:     return new URL(config.url).host || fallback;
50:   } catch {
51:     return fallback;
52:   }
53: }
54: 
55: function missingManagementKey(config: UsageLimitSourceConfig): string {
56:   return typeof config.managementKey === "string"
57:     ? "No management key configured."
58:     : "Could not read the management key from its secret provider.";
59: }
60: 
61: /** @public */
62: export const make = Effect.gen(function* () {
63:   const api = yield* makeCliproxyApi;
64:   const settingsService = yield* Settings.ServerSettingsService;
65:   const secrets = yield* SecretResolver.SecretResolver;
66:   const backgroundPolicy = yield* BackgroundPolicy.BackgroundPolicy;
67:   const readManagementKey = Effect.fn("UsageLimitSources.readManagementKey")(function* (
68:     config: UsageLimitSourceConfig,
69:   ) {
70:     const resolved = yield* resolveSettingsSecrets(secrets, UsageLimitSourceConfig, config);
71:     return settingsSecretLiteral(resolved.managementKey);
72:   });
73:   const stateRef = yield* Ref.make<ReadonlyArray<UsageLimitSourceSnapshot>>([]);
74:   const changes = yield* Effect.acquireRelease(
75:     PubSub.unbounded<ReadonlyArray<UsageLimitSourceSnapshot>>(),
76:     PubSub.shutdown,
77:   );
78: 
79:   const readSource = Effect.fn("UsageLimitSources.readSource")(function* (
80:     id: UsageLimitSourceId,
81:     config: UsageLimitSourceConfig,
82:   ) {
83:     const checkedAt = DateTime.formatIso(yield* DateTime.now);
84:     const url = URL.parse(config.url);
85:     const base = {
86:       id,
87:       kind: config.kind,
88:       label: sourceLabel(id, config),
89:       ...(url && /^https?:$/.test(url.protocol) ? { origin: url.origin } : {}),
90:       checkedAt,
91:     } as const;
92:     const managementKey = yield* readManagementKey(config);
93:     if (managementKey.length === 0) {
94:       return { ...base, accounts: [], error: missingManagementKey(config) };
95:     }
96:     const accounts = yield* api
97:       .readAccounts({ url: config.url, managementKey })
98:       .pipe(Effect.result);
99:     if (accounts._tag === "Failure") {
100:       yield* Effect.logDebug("usage limit source read failed", { id, cause: accounts.failure });
101:       return { ...base, accounts: [], error: accounts.failure.detail };
102:     }
103:     return { ...base, accounts: accounts.success };
104:   });
105: 
106:   const publish = Effect.fn("UsageLimitSources.publish")(function* (
107:     next: ReadonlyArray<UsageLimitSourceSnapshot>,
108:   ) {
109:     const changed = yield* Ref.modify(stateRef, (previous) =>
110:       Equal.equals(previous, next) ? [false, previous] : [true, next],
111:     );
112:     if (changed) yield* PubSub.publish(changes, next);
113:   });
114: 
115:   // Serialize refreshes so slow old-settings reads cannot resurrect removed sources after newer refreshes.
116:   const refreshLock = yield* Semaphore.make(1);
117:   const refresh = Effect.gen(function* () {
118:     const settings = yield* settingsService.getSettings.pipe(
119:       Effect.orElseSucc
… (3775 more characters in traces.json.gz)
```

## Turn 2

Thinking:

```
I'm checking whether the four candidates are really one cause: an unrelated slow hub blocking the refresh. The refresh reads every source and only publishes at the end, and the timeout is 5 seconds. I also need to see how the refresh lock interacts with the fallback, since a periodic refresh in progress makes the fallback wait. The open question is whether a hub that's slow past 5 seconds is a confirmed trigger or just a plausible one.

I'm confirming the mechanism from the code at lines 124-129: one slow hub over 5 seconds would hold up the whole refresh. Next I want to know whether the API already has its own per-request timeout below 5 seconds, which would cap how long any single hub can stall things. Reads across many accounts could still add up, so I'll check that too.


```

**grep** (completed)

```json
{
  "pattern": "timeout|concurrency|429|forEach",
  "path": "apps/server/src/usage/cliproxyApi.ts"
}
```

Output:

```
Found 4 matches
/work/apps/server/src/usage/cliproxyApi.ts:
  Line 307:         // The OAuth usage endpoint can return 429 without a Claude Code user agent.

  Line 428:         Effect.timeout("15 seconds"),

  Line 496:     return yield* Effect.forEach(

  Line 502:       { concurrency: 4 },

```

## Turn 3

**read** (completed)

```json
{
  "path": "apps/server/src/usage/cliproxyApi.ts",
  "offset": 280,
  "limit": 240
}
```

Output:

```
Read file apps/server/src/usage/cliproxyApi.ts, lines 280-519
280:                   ? {
281:                       nextCreditId: next.id,
282:                       nextExpiresAt: DateTime.formatIso(DateTime.makeUnsafe(next.expires_at)),
283:                     }
284:                   : {}),
285:               },
286:             }
287:           : {}),
288:       },
289:     };
290:   }),
291: };
292: 
293: const GROK_CLI_VERSION = "1.0.77";
294: const ANTIGRAVITY_SUMMARY_URL =
295:   "https://daily-cloudcode-pa.googleapis.com/v1internal:retrieveUserQuotaSummary";
296: 
297: // Keyed by the auth-files `provider`; accounts of any other provider are skipped.
298: const HUB_PROVIDERS = new Map<string, HubProvider>([
299:   ["codex", CODEX_HUB],
300:   [
301:     "claude",
302:     {
303:       driver: ProviderDriverKind.make("claudeAgent"),
304:       header: () => ({
305:         Authorization: "Bearer $TOKEN$",
306:         "anthropic-beta": "oauth-2025-04-20",
307:         // The OAuth usage endpoint can return 429 without a Claude Code user agent.
308:         "User-Agent": "claude-code/2.1.273",
309:       }),
310:       read: Effect.fnUntraced(function* ({ account, call, checkedAt }) {
311:         const usage = yield* decodeClaudeUsage(
312:           yield* call("https://api.anthropic.com/api/oauth/usage"),
313:         );
314:         const model_scoped = (usage.limits ?? []).flatMap((limit) =>
315:           limit.kind === "weekly_scoped" && limit.scope?.model && typeof limit.percent === "number"
316:             ? [
317:                 {
318:                   display_name: limit.scope.model.display_name,
319:                   utilization: limit.percent,
320:                   resets_at: limit.resets_at ?? null,
321:                 },
322:               ]
323:             : [],
324:         );
325:         const rateLimits = {
326:           five_hour: usage.five_hour ?? null,
327:           seven_day: usage.seven_day ?? null,
328:           model_scoped,
329:           spend: usage.spend,
330:           extra_usage: usage.extra_usage ?? null,
331:         };
332:         return {
333:           ...listedIdentity(account),
334:           plan: "Claude Subscription",
335:           usageLimits: claudeUsageResponseToLimits({
336:             checkedAt,
337:             response: { rate_limits_available: true, rate_limits: rateLimits },
338:           }).limits,
339:         };
340:       }),
341:     },
342:   ],
343:   [
344:     "xai",
345:     {
346:       driver: ProviderDriverKind.make("grok"),
347:       header: () => ({
348:         Authorization: "Bearer $TOKEN$",
349:         "x-xai-token-auth": "xai-grok-cli",
350:         "x-grok-client-version": GROK_CLI_VERSION,
351:         "User-Agent": `grok-cli/${GROK_CLI_VERSION}`,
352:       }),
353:       read: Effect.fnUntraced(function* ({ account, call, checkedAt }) {
354:         const usage = yield* decodeGrokUsage(yield* call(GROK_USAGE_URL));
355:         return {
356:           ...listedIdentity(account),
357:           usageLimits: grokUsageResponseToLimits(usage, checkedAt),
358:         };
359:       }),
360:     },
361:   ],
362:   [
363:     "antigravity",
364:     {
365:       driver: ProviderDriverKind.make("antigravity"),
366:       header: (_account, platform, architecture) => ({
367:         Authorization: "Bearer $TOKEN$",
368:         "Content-Type": "application/json",
369:         "User-Agent": antigravityUserAgent(platform, architecture),
370:       }),
371:       read: Effect.fnUntraced(function* ({ account, call, checkedAt }) {
372:         const project = account.project_id?.trim();
373:         if (!project) {
374:           return yield* new UsageLimitSourceError({ detail: "No Antigravity project reported." });
375:         }
376:         const requestedAt = DateTime.toEpochMillis(yield* DateTime.now);
377:         const summary = yield* call(ANTIGRAVITY_SUMMARY_URL, { project });
378:         const windows = yield* antigravitySummar
… (6238 more characters in traces.json.gz)
```

## Turn 4

Thinking:

```
The per-request timeout is 15 seconds, so an unreachable hub that's simply offline could hold up the whole batch refresh for that long. A home hub going offline is a common case, and a laptop asleep over Tailscale would hang the full 15 seconds rather than failing fast, which makes that the realistic trigger for the wrong fallback result.

The fallback hands back the hub's reset time over the stale cache, and if that cache already shows room, it returns null. The design assumes a stalled hub just times out and the old cache stands, but here the matching hub's fresh result gets thrown away because a different hub was slow. That looks less like a robustness feature and more like a silent failure, and it can happen with two enabled sources where one runs past the 5-second budget.

I'm weighing whether the unrelated slow hub case is a deliberate tradeoff or a real gap. The stalled-hub test seems to cover only the matching hub stalling, so this looks unintended, and the trigger is a second enabled hub that doesn't respond within its 15-second timeout. I'm leaning toward calling it confirmed, and I'm now turning to a possible burst of usage-limit failures that could each trigger a full refresh.

I'm checking whether the burst of usage-limit failures could trigger a refresh each time. The refreshes are serialized behind a lock, so the later ones should mostly time out waiting and fall back to a cache that the first refresh already updated. I can't tell yet whether the endpoint actually rate-limits under that kind of burst.

I'm weighing whether the burst of usage-limit failures is a real problem. Each failure starts its own refresh, but the lock serializes them and the interrupted ones never publish, so the read volume is bounded by the 5-second budget. Whether that actually draws 429s from Anthropic's usage endpoint depends on external rate limiting I can't verify from the code, so I'm calling it plausible rather than confirmed.


```

Candidates 25 to 28 all describe one real defect, and I'm confirming it. Candidate 29 is plausible: the mechanism is in the code, but whether the burst actually causes 429s depends on how Anthropic's usage endpoint rate-limits.

**25 (and 26, 27, 28): confirmed.** A slow hub that has nothing to do with the failure stops the failing hub's fresh data from being used.
- `refresh` in `apps/server/src/usage/UsageLimitSources.ts` reads every enabled hub together (`Effect.forEach(entries, …, { concurrency: 4 })`, line 124). It saves the results with `yield* publish(snapshots)` (line 129) only after all of them finish.
- The new fallback caps that call with `sources.refresh.pipe(Effect.timeout("5 seconds"), Effect.ignore)`.
- A single hub request can take up to 15 seconds before it gives up (`Effect.timeout("15 seconds")`, `cliproxyApi.ts:428`). So one hub that is offline but not refusing connections makes the whole refresh outlast the 5-second cap.
- When that happens, the refresh is cancelled before anything is saved, even if the failing hub already answered. The fallback then works from the previous poll, which usually still shows room left, and returns `null`.
- The failure event is stored with no reset time, permanently. The existing test only mocks `refresh` as one operation, so it never covers this case.
- 26, 27 and 28 describe the same trigger, result and fix (refresh only the matching hub), so I marked them `same_as` 25.

**29: plausible.** Each proxied usage-limit failure with no reset time triggers a full re-read of every hub account. Nothing removes duplicate refreshes or skips a refresh when the data is recent.
- Refreshes run one at a time behind a lock (`refreshLock.withPermits(1)`), so a burst of failures keeps the hubs re-read back to back for as long as the burst lasts.
- If the provider rejects an account read, `readAccount` records it as unavailable (`Effect.orElseSucceed(() => … makeUnavailableUsageLimits({ reason: "probeFailed" … }))`). `hubPoolResetAt` then returns `null` (`if (account.usageLimits.unavailable) return null;`).
- The code's 429 comment is about requests without a Claude Code user agent, and that header is sent. To confirm, show that `api.anthropic.com/api/oauth/usage` returns 429 when polled back to back like this.
- The bypass of the background-activity gate is a design choice, not a separate defect.

```json
{"verdicts": [{"candidate": 25, "verdict": "confirmed", "file": "apps/server/src/usage/UsageLimitSources.ts", "line": 260, "title": "An unrelated slow hub cancels the batch refresh, so the failing hub's fresh snapshot is never used", "body": "With two enabled usage-limit sources where the unrelated one is slow or unreachable (each management request may run up to 15s: `Effect.timeout(\"15 seconds\")` in cliproxyApi.ts:428), the fallback's `yield* sources.refresh.pipe(Effect.timeout(\"5 seconds\"), Effect.ignore);` cancels the whole refresh. `refresh` reads all sources with `Effect.forEach(entries, ..., { concurrency: 4 })` and only then runs `yield* publish(snapshots);` (UsageLimitSources.ts:124-129), so even the matching hub's prompt result is dropped. `hubPoolResetAt` then runs on the previous poll, which typically still shows room, and returns null. The usage_limit failure event is committed with no resetAt even though the matching hub reports a spent pool. The test mocks refresh as a single effect and does not cover multiple sources.", "reason": "The batch-wide publish plus the 5s timeout makes an unrelated hub's latency drop the matching hub's fresh data."}, {"candidate": 26, "verdict": "confirmed", "same_as": 25, "reason": "Same defect: the batch refresh is cancelled by the 5s timeout before publish, so the stale snapshot gives a null reset."}, {"candidate": 27, "verdict": "confirmed", "same_as": 25, "reason": "Same defect as 25."}, {"candidate": 28, "verdict": "confirmed", "same_as": 25, "reason": "Same defect as 25."}, {"candidate": 29, "verdict": "plausible", "file": "apps/server/src/usage/UsageLimitSources.ts", "line": 260, "title": "Bursts of usage_limit failures each trigger a full hub re-read with no dedup, which can push accounts to probeFailed", "body": "Every proxied usage_limit terminal without a resetAt calls `sources.refresh`. Refreshes run one at a time (`refreshLock.withPermits(1)`) and are never deduplicated or skipped when the data is recent, so a burst of failing threads re-reads every account through the hub's api-call back to back. If the provider rate-limits these reads, `readAccount` records the account as unavailable (`Effect.orElseSucceed(() => ... makeUnavailableUsageLimits({ reason: \"probeFailed\" ...}))`) and `hubPoolResetAt` returns null (`if (account.usageLimits.unavailable) return null;`). Later failures then get no reset, and probe errors are published to the hub card. To confirm, show that api.anthropic.com/api/oauth/usage returns 429 when polled back to back like this.", "reason": "The repeated refreshes are real in the code, but whether they trigger 429s depends on the external endpoint's rate limits."}]}
```
