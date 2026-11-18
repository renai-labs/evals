# Session 10: verify

Model: anthropic/claude-opus-5-5 (high). Time: 0.9 min. Tokens: 14 input, 109244 cached, 4104 output.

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

[20] apps/server/src/usage/UsageLimitSources.ts:256 Exact-origin match misses the same hub reached by a different host name
source.origin === endpoint compares serialized origins. A hub configured in settings as http://localhost:8317 (or by LAN name or Tailscale hostname) while the agent's ANTHROPIC_BASE_URL or openai_base_url uses http://127.0.0.1:8317 (or the IP) is the same server but never matches. atEndpoint is empty, the fallback returns null without refreshing, and the failure is stored without a reset. Nothing normalizes loopback aliases or resolves names, and nothing in the UI tells the user the strings must match exactly.

[21] apps/server/src/usage/UsageLimitSources.ts:258 A failure during initial source loading skips the configured hub
UsageLimitSources starts with an empty stateRef and forks its initial refresh. If a proxied turn fails before that refresh publishes, atEndpoint is empty and this early return skips the on-demand refresh entirely. The failure is stored without a reset and is not revisited when the initial poll finishes.

[22] apps/server/src/usage/UsageLimitSources.ts:258 Do not treat an uninitialized cache as proof that no hub is configured
The source cache starts empty and its initial refresh runs in a fork. If a turn fails before that refresh publishes, including while a slow management request is in flight, this check returns null without consulting the configured sources or waiting for the refresh. The failure is then stored without a reset even if its configured hub subsequently reports the exhausted pool.

[23] apps/server/src/usage/UsageLimitSources.ts:258 Do not use the initial empty cache to rule out configured hubs
UsageLimitSources starts with an empty stateRef and forks its initial refresh. A turn that fails before that refresh publishes sees no matching source here and returns null without waiting for or initiating a refresh, even though the hub is configured. The resulting failure is never reconciled when the initial refresh finishes, so recovery and snoozing remain unarmed.

[24] apps/server/src/usage/UsageLimitSources.ts:258 Refresh configured hubs even before the first snapshot arrives
Immediately after startup, or while a newly added source is still being read, `sources.current` can be empty because the initial and settings-change refreshes run in background fibers. A turn that hits a usage limit during that interval returns null here without waiting for or initiating a refresh, so its failure is permanently stored without a reset despite a configured matching hub.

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
Let me take a look at the code first.


```

**read** (completed)

```json
{
  "path": "apps/server/src/usage/UsageLimitSources.ts",
  "limit": 210
}
```

Output:

```
Read file apps/server/src/usage/UsageLimitSources.ts, lines 1-210
1: import {
2:   DEFAULT_PROVIDER_HEALTH_REFRESH_INTERVAL,
3:   UsageLimitSourceError,
4:   type UsageLimitSourceConsumeResetCreditInput,
5:   type ProviderConsumeResetCreditResult,
6:   type ProviderDriverKind,
7:   type ServerSettings,
8:   UsageLimitSourceConfig,
9:   settingsSecretLiteral,
10:   type UsageLimitSourceId,
11:   type UsageLimitSourceSnapshot,
12: } from "@t3tools/contracts";
13: import { resolveServerBackgroundActivitySettings } from "@t3tools/shared/backgroundActivitySettings";
14: import * as Context from "effect/Context";
15: import * as DateTime from "effect/DateTime";
16: import * as Duration from "effect/Duration";
17: import * as Effect from "effect/Effect";
18: import * as Equal from "effect/Equal";
19: import * as Layer from "effect/Layer";
20: import * as PubSub from "effect/PubSub";
21: import * as Ref from "effect/Ref";
22: import * as Semaphore from "effect/Semaphore";
23: import * as Stream from "effect/Stream";
24: 
25: import * as BackgroundPolicy from "../background/BackgroundPolicy.ts";
26: import * as SecretResolver from "@t3tools/secret-provider-core/server/SecretResolver";
27: import * as SecretResolverLayer from "../secrets/SecretResolver.ts";
28: import { resolveSettingsSecrets } from "../secrets/settingsSecretValue.ts";
29: import * as Settings from "../serverSettings.ts";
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

… (5116 more characters in traces.json.gz)
```

## Turn 2

Thinking:

```
I'm checking whether this is a regression the PR introduced. Startup refresh and settings streams start with an empty cache, so the first refresh has to make HTTP calls, and until then `current` is an empty list. The fallback's early return skips refresh in that window, so a usage-limit failure shortly after server start, or after resuming a session, would get no reset.

I'm weighing how likely the trigger is: a turn would have to fail with a usage limit within the first second or so after startup, before the initial refresh finishes its HTTP call to the hub. Realistically that window is short, since provider turns take seconds, unless the hub is slow. The same gap opens when a new source is added and its state hasn't been refreshed yet, so the mechanism is real even if the timing makes it rare.

I'm checking whether the cliproxyApi readAccounts call could be slow enough to widen that window, since it may probe upstream providers for each account's quota. A turn that hits a 429 right after startup could still reach the hub before the first refresh publishes.


```

**grep** (completed)

```json
{
  "pattern": "readAccounts|timeout|Effect.forEach",
  "path": "apps/server/src/usage/cliproxyApi.ts"
}
```

Output:

```
Found 4 matches
/work/apps/server/src/usage/cliproxyApi.ts:
  Line 428:         Effect.timeout("15 seconds"),

  Line 486:   const readAccounts = Effect.fn("CliproxyApi.readAccounts")(function* (

  Line 496:     return yield* Effect.forEach(

  Line 564:   return { readAccounts, consume };

```

## Turn 3

**read** (completed)

```json
{
  "path": "apps/server/src/usage/cliproxyApi.ts",
  "offset": 400,
  "limit": 170
}
```

Output:

```
Read file apps/server/src/usage/cliproxyApi.ts, lines 400-565
400: export const makeCliproxyApi = Effect.gen(function* () {
401:   const client = yield* HttpClient.HttpClient;
402:   const digest = yield* Digest.Digest;
403:   const platform = yield* HostProcess.Platform;
404:   const architecture = yield* HostProcess.Architecture;
405: 
406:   const management = Effect.fn("CliproxyApi.management")(function* (
407:     hub: CliproxyHub,
408:     path: string,
409:     body?: unknown,
410:   ) {
411:     const url = yield* Effect.try({
412:       try: () => {
413:         const base = new URL(hub.url);
414:         // Users often paste the hub's web panel URL, which ends in management.html.
415:         base.pathname = base.pathname.replace(/(\/management\.html)?\/?$/i, "/");
416:         return new URL(`v0/management/${path}`, base).toString();
417:       },
418:       catch: () => new UsageLimitSourceError({ detail: "The hub URL is not valid." }),
419:     });
420:     const request = (
421:       body === undefined ? HttpClientRequest.get(url) : HttpClientRequest.post(url)
422:     ).pipe(HttpClientRequest.setHeader("Authorization", `Bearer ${hub.managementKey}`));
423:     const response = yield* client
424:       .execute(body === undefined ? request : request.pipe(HttpClientRequest.bodyJsonUnsafe(body)))
425:       .pipe(
426:         Effect.flatMap(HttpClientResponse.filterStatusOk),
427:         Effect.flatMap((response) => response.json),
428:         Effect.timeout("15 seconds"),
429:         Effect.mapError(
430:           (error) => new UsageLimitSourceError({ detail: describeManagementFailure(error) }),
431:         ),
432:       );
433:     return response;
434:   });
435: 
436:   const authFiles = Effect.fn("CliproxyApi.authFiles")(function* (hub: CliproxyHub) {
437:     const response = yield* management(hub, "auth-files");
438:     return (yield* decodeAuthFiles(response)).files;
439:   });
440: 
441:   const apiCall = Effect.fn("CliproxyApi.apiCall")(function* (
442:     hub: CliproxyHub,
443:     account: AuthFile,
444:     header: Record<string, string>,
445:     url: string,
446:     data?: unknown,
447:   ) {
448:     const raw = yield* management(hub, "api-call", {
449:       auth_index: account.auth_index,
450:       method: data === undefined ? "GET" : "POST",
451:       url,
452:       header,
453:       ...(data === undefined ? {} : { data: yield* encodeJson(data) }),
454:     });
455:     const response = yield* decodeApiResponse(raw);
456:     if (response.status_code < 200 || response.status_code >= 300) {
457:       return yield* new UsageLimitSourceError({
458:         detail: `The provider refused the hub request (HTTP ${response.status_code}).`,
459:       });
460:     }
461:     return response.body;
462:   });
463: 
464:   const readAccount = Effect.fn("CliproxyApi.readAccount")(function* (
465:     hub: CliproxyHub,
466:     account: AuthFile,
467:     provider: HubProvider,
468:   ) {
469:     const checkedAt = DateTime.formatIso(yield* DateTime.now);
470:     const call: HubCall = (url, data) =>
471:       apiCall(hub, account, provider.header(account, platform, architecture), url, data);
472:     const reading = yield* provider.read({ account, call, checkedAt }).pipe(
473:       Effect.provideService(Digest.Digest, digest),
474:       Effect.orElseSucceed(() => ({
475:         ...listedIdentity(account),
476:         usageLimits: makeUnavailableUsageLimits({
477:           checkedAt,
478:           reason: "probeFailed",
479:           message: "The hub could not read this account's usage.",
480:         }),
481:       })),
482:     );
483:     return { id: account.id, driver: provider.driver, ...reading };
484:   });
485: 
486:   const readAccounts = Effect.fn("CliproxyApi.readAccounts")(function* (
487:     hub: CliproxyHub,
488:   ): Effect.fn.Return<ReadonlyArray<UsageLimitSourceAccount>, UsageLimitSourceError> {
489:     const accounts = yield* authFiles(hub).pipe(
490:       Effect.
… (2989 more characters in traces.json.gz)
```

## Turn 4

Thinking:

```
I'm checking the startup refresh: it reads every account through the hub at up to 15s per probe, four at a time, so with many accounts it could take tens of seconds, and it holds refreshLock in series, so the window is real. If the hub is unreachable, the read errors but still publishes with an origin. I'm also confirming whether a stored failure ever resets; it doesn't, since hubResetAt is computed once at ingest.

Next I'm checking whether the early return matters on its own: even with it removed, a refresh during the initial pass would queue on the lock and could still miss the 5s timeout, so the fix isn't a guarantee. Still, a failure arriving mid-refresh on a fast hub returns null immediately instead of waiting. I'm also asking whether a realistic server-start-to-turn timeline is short enough to trigger this, since the initial refresh probably takes only a few seconds.

I'm weighing whether a turn could realistically fail before the startup refresh finishes, since that's the only way the early return matters. A user resuming a queued message or a scheduled task firing right at startup could plausibly hit it, so the timing is possible, though I can't confirm it from the code alone.

I'm weighing whether the timing actually lines up: the next point I'm working through is whether a real failure would hit the hub before the startup refresh finishes, since the empty-cache fallback can't tell "no hub" apart from "not loaded yet." Scheduled tasks or resumed turns firing at startup could plausibly land in that gap, so I'm treating it as plausible rather than confirmed, and moving on to whether the exact origin match between localhost and 127.0.0.1 is a defect or just a design limit.

I'm checking whether the hostname mismatch is a real defect: the match is exact on origin, so localhost and 127.0.0.1 wouldn't line up, though URL normalization already handles default ports and trailing paths. Normalizing loopback aliases isn't generally feasible, so this reads more as a design limitation than a bug.

I'm checking whether the exact origin match is a real defect: localhost and 127.0.0.1 won't match, though URL normalization already handles default ports and trailing paths. Normalizing loopback aliases isn't generally feasible, and if the hub doesn't match, the feature just falls back to the pre-change behavior, so this reads as an optional hardening rather than a bug.


```

I checked all five candidates against `apps/server/src/usage/UsageLimitSources.ts` and `cliproxyApi.ts`. Candidates 21–24 describe one real startup-window problem, which I rate plausible. Candidate 20 is refuted.

**Candidates 21–24: one problem, plausible.**
- **How it happens:** the hub cache starts empty, `Ref.make<ReadonlyArray<UsageLimitSourceSnapshot>>([])` (line 73). The first load runs in the background, `yield* refresh.pipe(Effect.forkScoped)` (line 187). A newly added source is also read in the background. That read is slow: it lists the hub's accounts, then makes a call per account, up to 4 at a time, and each call can take up to 15 seconds.
- **The faulty line:** while the cache is empty, `if ((yield* atEndpoint).length === 0) return null;` (line 258) can't tell "no hub at this endpoint" from "hub not loaded yet". It returns `null` without refreshing or waiting.
- **Result:** the ingestor computes `hubResetAt` once and stores `failure = reported`, so the failure keeps no reset time. Nothing goes back to it after the load finishes.
- **Introduced by this PR:** yes. The PR added both the cache-based shortcut and the one-time lookup.
- **Why plausible rather than confirmed:** a usage-limit failure has to arrive before the first hub load finishes, and that depends on timing. A startup trace would confirm it: a scheduled or queued turn hitting a spent hub pool while the first load is still running, with a slow or large hub.

**Candidate 20: refuted.** `source.origin === endpoint` matches by exact origin on purpose ("Only the hub at the instance's endpoint serves its turns."). Both sides are normalized with `URL.origin`, so case, default ports and paths already compare correctly. Treating `localhost` and `127.0.0.1`, or LAN and Tailscale names, as the same server would need DNS-style resolution, which is an optional improvement. When they don't match, the result is the same as before this PR: no reset time.

```json
{"verdicts": [{"candidate": 20, "verdict": "refuted", "same_as": null, "reason": "Exact origin matching is the deliberate design (\"Only the hub at the instance's endpoint serves its turns.\"), and both sides are URL.origin-normalized. Treating host aliases (localhost vs 127.0.0.1, LAN or Tailscale names) as one server would need name resolution, which is an optional improvement. A mismatch only gives the pre-PR result: no reset time."}, {"candidate": 21, "verdict": "plausible", "file": "apps/server/src/usage/UsageLimitSources.ts", "line": 258, "title": "Reset fallback treats the empty, still-loading hub cache as 'no hub configured'", "body": "UsageLimitSources starts with `Ref.make<ReadonlyArray<UsageLimitSourceSnapshot>>([])` and runs its first load in the background (`yield* refresh.pipe(Effect.forkScoped)`). Newly added sources are also read in the background (`Stream.runForEach(() => refresh), Effect.forkScoped`). That read lists the hub's accounts, then calls once per account, at most 4 at a time, each with a 15s timeout, so it can take a while. If a proxied turn fails with usage_limit and no resetAt in that window, `if ((yield* atEndpoint).length === 0) return null;` returns without refreshing or waiting. ProviderEventIngestor computes hubResetAt only once and stores `failure = reported`, so the failure keeps no reset even after the hub loads and reports the spent pool. Confirming it needs a startup trace: a scheduled or queued turn hitting a spent pool before the first refresh publishes.", "reason": "The mechanism is real and new in this PR. Whether a failure lands before the first refresh publishes depends on timing."}, {"candidate": 22, "verdict": "plausible", "same_as": 21, "reason": "Same defect: the empty cache before the first refresh triggers the early return at line 258."}, {"candidate": 23, "verdict": "plausible", "same_as": 21, "reason": "Same defect: the empty cache before the first refresh triggers the early return at line 258."}, {"candidate": 24, "verdict": "plausible", "same_as": 21, "reason": "Same defect: the empty cache before the startup or settings-change refresh triggers the early return at line 258."}]}
```
