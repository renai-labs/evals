# Session 6: verify

Model: anthropic/claude-opus-5-5 (high). Time: 1.8 min. Tokens: 26 input, 370512 cached, 7264 output.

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

[0] apps/server/src/orchestration-v2/ProviderEventIngestor.ts:666 Hub pool reset is ignored whenever the CLI reports any reset, even one from a single pooled account
The fallback runs only when reported.resetAt == null. Behind a hub, any reset the CLI reports comes from rate-limit headers the hub passed through from whichever pooled account it last tried (Claude rate_limit_info / unified headers; Codex rateLimits updates). That is one account's refill time, not the pool's. When the pool has an account that refills earlier, recovery is armed at the later single-account time. If that account belongs to another model route, the time can be unrelated. The fallback, which is meant to know when the pool refills, is never consulted.

[1] apps/server/src/orchestration-v2/ProviderEventIngestor.ts:668 Use the failing run's endpoint rather than the machine snapshot
The endpoint is taken from the instance's long-lived machine snapshot, but Claude's status probe uses `stateDir` as its cwd while a run can use project-local Claude settings. If a project sets `ANTHROPIC_BASE_URL` to a hub, its run can go through that hub while the snapshot has no endpoint, so no reset is recovered. Conversely, a project overriding a machine-level hub can be attributed to the wrong pool. The same lifetime mismatch applies when endpoint configuration changes between a run starting and its terminal event.

[2] apps/server/src/orchestration-v2/ProviderEventIngestor.ts:669 Provider-wide endpoint can differ from the failing project's route
The ingestor uses the instance's machine-wide snapshot, but Claude's snapshot probe reads settings relative to stateDir, while a turn can load project or local Claude settings from its own working directory. A project that sets ANTHROPIC_BASE_URL to a hub therefore has no matching endpoint in this snapshot; conversely, a project override can route away from the snapshot's hub and receive an unrelated reset. Codex also has cwd-specific configuration. The fallback needs the route used by the failing session, not the provider-wide probe.

[3] apps/server/src/orchestration-v2/ProviderEventIngestor.ts:669 Resolve the endpoint used by the failing workspace
The lookup uses the instance's machine snapshot, but Claude can select ANTHROPIC_BASE_URL through a project's or worktree's .claude/settings.json. The machine snapshot is checked against stateDir, not the run's workspace. A run routed to a hub only by project settings therefore has no matching endpoint and never receives a reset. Conversely, a project override can send the run to a different hub while the fallback uses the machine hub's reset.

[4] apps/server/src/orchestration-v2/ProviderEventIngestor.ts:693 Codex adapter's later rate-limit update overwrites the hub-derived resetAt
The hub reset is added only to the domain event the ingestor writes. CodexAdapterV2 keeps its own copy of the failure item in limitedTurnItems, still with resetAt null. On every later account/rateLimits/updated notification it runs `if (resetAt === null || item.failure.resetAt != null) continue;` against that stale copy. If failureResetAt then returns a value from the native/last-seen snapshot, the adapter re-emits turn_item.updated for the same failure item, and that event goes through the ingestor's turn_item path without the hub fallback. The stored item's resetAt is replaced by a single account's or the native login's reset, and limit recovery re-arms to the wrong time. Before this change the adapter's value was the only one, so the two never conflicted.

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
I'm going to check the code directly to confirm each candidate, starting with the relevant sections.


```

**shell** (completed)

```sh
cd apps/server/src && sed -n 620,720p orchestration-v2/ProviderEventIngestor.ts && rg -n "limitedTurnItems|failureResetAt" provider/ -g '*.ts' | head -40
```

Output:

```
            case "steer.updated": {
              const item = yield* projections.getTurnItem({
                threadId: input.event.threadId,
                itemId: idAllocator.derive.userTurnItem({ messageId: input.event.messageId }),
              });
              if (
                item?.type !== "user_message" ||
                item.status === input.event.status ||
                (item.status !== "pending" && item.status !== "completed")
              ) {
                return [];
              }
              const occurredAt = yield* DateTime.now;
              return [
                yield* makeDomainEvent(input, {
                  type: "turn-item.updated",
                  threadId: item.threadId,
                  payload: {
                    ...item,
                    status: input.event.status,
                    completedAt: input.event.status === "pending" ? null : occurredAt,
                    updatedAt: occurredAt,
                  },
                  runId: item.runId,
                  nodeId: item.nodeId,
                  occurredAt,
                }),
              ];
            }
            case "background_work.updated":
              return [];
            case "command_output.delta":
            case "prompt_suggestion.updated":
              // The session manager serves these to clients before ingestion.
              return [];
            case "turn.terminal":
              const dismissed = yield* dismissNativeUserInputs(input, input.event.providerTurnId);
              if (input.event.status !== "failed") {
                return dismissed;
              }
              const occurredAt = yield* DateTime.now;
              const reported = (yield* agentScope.oomKilled(input.threadId))
                ? { ...input.event.failure, message: "Killed: out of memory.", code: "oom_kill" }
                : input.event.failure;
              // A proxied CLI can drop the reset time; the hub still knows when its pool refills.
              const endpoint =
                reported.class === "usage_limit" && reported.resetAt == null
                  ? (yield* Effect.flatMap(
                      instances.getInstance(input.providerInstanceId),
                      (instance) => instance?.snapshot.getSnapshot ?? Effect.undefined,
                    ))?.auth.endpoint
                  : undefined;
              const hubResetAt =
                endpoint === undefined
                  ? null
                  : yield* Effect.gen(function* () {
                      // The failing run's model, which may differ from a selection changed mid-turn.
                      const { runs } =
                        input.runId === undefined
                          ? { runs: [] }
                          : yield* projections.getThreadRecords(input.threadId, ["runs"], {
                              runIds: [input.runId],
                            });
                      return (
                        runs[0]?.modelSelection ??
                        (yield* projections.getThread(input.threadId)).modelSelection
                      ).model;
                    }).pipe(
                      Effect.orElseSucceed(() => null),
                      Effect.flatMap((model) =>
                        usageLimitResets.resetAt(input.event.driver, endpoint, model),
                      ),
                    );
              const failure = hubResetAt === null ? reported : { ...reported, resetAt: hubResetAt };
              return [
                ...dismissed,
                yield* makeDomainEvent(input, {
                  type: "turn-item.updated",
                  payload: makeProviderFailureTurnItem({
                    driver: input.event.driver,
                    threadId: input.threadId,
                    runId: input.runId ?? null,
                    nodeId: input.nodeId ?? null,
                    providerThreadId: input.event.providerThreadId,
                    provi
… (610 more characters in traces.json.gz)
```

## Turn 2

**shell** (completed)

```sh
cd /work && rg -n "limitedTurnItems|failureResetAt|resetAt" --type ts packages apps/server/src -g '!*.test.ts' | rg -i "codex" | head -40
```

Output:

```
apps/server/src/orchestration-v2/Adapters/CodexAdapterV2.ts:1213:function failureResetAt(
apps/server/src/orchestration-v2/Adapters/CodexAdapterV2.ts:1995:        const limitedTurnItems = yield* Ref.make(
apps/server/src/orchestration-v2/Adapters/CodexAdapterV2.ts:2377:          yield* Ref.update(limitedTurnItems, (current) => {
apps/server/src/orchestration-v2/Adapters/CodexAdapterV2.ts:4812:            for (const item of (yield* Ref.get(limitedTurnItems)).values()) {
apps/server/src/orchestration-v2/Adapters/CodexAdapterV2.ts:4813:              const resetAt = failureResetAt(item.failure, snapshot);
apps/server/src/orchestration-v2/Adapters/CodexAdapterV2.ts:4814:              if (resetAt === null || item.failure.resetAt != null) continue;
apps/server/src/orchestration-v2/Adapters/CodexAdapterV2.ts:4818:                failure: { ...item.failure, resetAt },
apps/server/src/orchestration-v2/Adapters/CodexAdapterV2.ts:4820:              yield* Ref.update(limitedTurnItems, (current) =>
apps/server/src/orchestration-v2/Adapters/CodexAdapterV2.ts:6239:                        resetAt: failureResetAt(failure, yield* Ref.get(rateLimitSnapshot)),
apps/server/src/orchestration-v2/Adapters/CodexAdapterV2.ts:6277:                    resetAt:
apps/server/src/orchestration-v2/Adapters/CodexAdapterV2.ts:6278:                      event.failure.resetAt ??
apps/server/src/orchestration-v2/Adapters/CodexAdapterV2.ts:6279:                      failureResetAt(event.failure, yield* Ref.get(rateLimitSnapshot)),
apps/server/src/orchestration-v2/Adapters/CodexAdapterV2.ts:6296:            yield* Ref.update(limitedTurnItems, (items) =>
apps/server/src/orchestration-v2/Adapters/CodexAdapterV2.ts:6309:            event.failure.resetAt == null &&

```

## Turn 3

**shell** (completed)

```sh
cd /work/apps/server/src/orchestration-v2/Adapters && sed -n 1205,1250p CodexAdapterV2.ts && sed -n 2370,2390p CodexAdapterV2.ts && sed -n 4795,4840p CodexAdapterV2.ts && sed -n 6220,6330p CodexAdapterV2.ts
```

Output:

```
    : {
        ...failure,
        message: managed.message,
        code: managed.code,
        ...(managed.usageLimit ? { class: "usage_limit" } : {}),
      };
}

function failureResetAt(
  failure: OrchestrationV2ProviderFailure,
  snapshot: CodexRateLimitSnapshot | undefined,
) {
  // Sharing caps have no reset timestamp in the ordinary Codex allowance snapshot.
  return classifyCodexManagedError(failure.code)?.usageLimit
    ? null
    : codexUsageLimitResetAt(snapshot);
}

interface ActiveCodexTurnContext {
  hookStopReason?: string;
  capacityRetryAttempt?: number;
  capacityRetryPending?: Deferred.Deferred<ActiveCodexTurnContext | undefined>;
  closedCommandItemIds?: ReadonlySet<string>;
  latestProviderFailure?: {
    readonly nativeMessage: string;
    readonly nativeCode: string | null;
    readonly failure: OrchestrationV2ProviderFailure;
  };
  readonly nativeStartReady?: Deferred.Deferred<void>;
  readonly input: ProviderAdapter.ProviderAdapterV2TurnInput;
  readonly projectionAppThread: OrchestrationV2AppThread;
  readonly projectionThreadId: ThreadId;
  readonly projectionRunId: ProviderAdapter.ProviderAdapterV2TurnInput["runId"] | null;
  readonly nativeTurnId: string;
  readonly providerThread: OrchestrationV2ProviderThread;
  readonly providerTurnId: ProviderTurnId;
  readonly providerTurnOrdinal: number;
  readonly providerNodeId: OrchestrationV2ExecutionNode["id"];
  readonly providerNodeStartedAt: DateTime.Utc | null;
  readonly itemParentNodeId: OrchestrationV2ExecutionNode["id"];
  readonly rootNodeId: OrchestrationV2ExecutionNode["id"];
  readonly subagent: CodexSubagentThreadContext | null;
  readonly startedAt: DateTime.Utc;
  readonly runningCompactionItemIds: Set<string>;
  // Modern approval requests omit paths; keep the kinds without retaining patch bodies.
  readonly fileChangeKindsByItem: Map<string, CodexFileChangeKinds>;
            turns.push(context);
            continuedRuns.set(continuation.context.providerTurnId, turns);
            continuedRuns.set(providerTurnId, turns);
            if (continuation.context.capacityRetryPending !== undefined) {
              yield* Deferred.succeed(continuation.context.capacityRetryPending, context);
            }
          }
          yield* Ref.update(limitedTurnItems, (current) => {
            const next = new Map(current);
            next.delete(context.providerThread.id);
            return next;
          });
          beginTurnTokenUsage(context);
          endSessionApprovalsOnModeChange(context);
          yield* Ref.update(activeTurns, (current) => {
            const updated = new Map(current);
            updated.set(input.nativeTurnId, context);
            return updated;
          });
          if (continuation !== undefined && nativeThreadId != null) {
            capacityContinuations.delete(nativeThreadId);
              driver: CODEX_PROVIDER,
              plan: artifacts.plan,
            });
            yield* emitProviderEvent({
              type: "turn_item.updated",
              driver: CODEX_PROVIDER,
              turnItem: artifacts.turnItem,
            });
          }).pipe(Effect.orDie),
        );

        yield* client.handleServerNotification("account/rateLimits/updated", (payload) =>
          Effect.gen(function* () {
            const previous = yield* Ref.getAndUpdate(rateLimitSnapshot, (previous) =>
              mergeCodexRateLimits(previous, payload.rateLimits),
            );
            const snapshot = yield* Ref.get(rateLimitSnapshot);
            for (const item of (yield* Ref.get(limitedTurnItems)).values()) {
              const resetAt = failureResetAt(item.failure, snapshot);
              if (resetAt === null || item.failure.resetAt != null) continue;
              const updated = {
                ...item,
                updatedAt: yield* DateTime.now,
                failure: { ...item.failure, resetAt },
              };
              yield* Ref.update(limitedTurnItems, (current) =>
       
… (5655 more characters in traces.json.gz)
```

## Turn 4

Thinking:

```
I'm checking a candidate where the Codex adapter stores a terminal failure with no reset time, and the hub fills in its own. Then a later rate-limit update with a reset would overwrite the hub's value, and I'm wondering whether that's a problem when Codex sits behind a hub and where those updates actually come from.

I'm checking whether the Codex rate-limit updates would overwrite the hub's reset time, which depends on where those updates come from when Codex sits behind a hub. Then I'm looking at whether the awaitsReset path holds the terminal until a reset is known, which I'll check next.


```

**shell** (completed)

```sh
cd /work/apps/server/src/orchestration-v2/Adapters && sed -n 4840,4900p CodexAdapterV2.ts && sed -n 6330,6380p CodexAdapterV2.ts && rg -n "codexUsageLimitResetAt" -A25 ../../provider/*.ts | head -60
```

Output:

```
          const response = yield* client
            .request("account/rateLimits/read", null)
            .pipe(Effect.timeout("10 seconds"));
          const read = response.rateLimitsByLimitId?.codex ?? response.rateLimits;
          // A notification that landed during the read is newer than it.
          yield* Ref.update(rateLimitSnapshot, (current) =>
            current === sent ? mergeCodexRateLimits(current, read) : current,
          );
        }).pipe(
          // The terminal waits on this read, so no failure may skip it; interruption ends both.
          Effect.catchCauseIf(
            (cause) => !Cause.hasInterrupts(cause),
            (cause) =>
              Effect.logWarning("orchestration-v2.codex-usage-limit-reset-read-failed", { cause }),
          ),
        );

        yield* client.handleServerNotification("thread/tokenUsage/updated", (payload) =>
          Effect.gen(function* () {
            accumulateCodexTurnTokenUsage(
              usageStateForThread(payload.threadId),
              payload.turnId,
              payload.tokenUsage,
            );
            const context = yield* awaitActiveTurn(payload.turnId);
            if (context === undefined) {
              return;
            }
            const now = yield* DateTime.now;
            yield* emitProviderEvent({
              type: "provider_turn.updated",
              driver: CODEX_PROVIDER,
              threadId: context.projectionThreadId,
              providerTurn: {
                id: context.providerTurnId,
                providerThreadId: context.providerThread.id,
                nodeId: context.providerNodeId,
                runAttemptId: context.subagent === null ? context.input.attemptId : null,
                nativeTurnRef: {
                  driver: CODEX_PROVIDER,
                  nativeId: payload.turnId,
                  strength: "strong",
                },
                ordinal: context.providerTurnOrdinal,
                status: "running",
                startedAt: context.startedAt,
                completedAt: null,
                tokenUsage: codexProviderTurnTokenUsage(
                  payload.tokenUsage,
                  DateTime.formatIso(now),
                ),
              },
            });
          }).pipe(Effect.orDie),
        );

        yield* client.handleServerNotification("thread/settings/updated", (payload) =>
          Effect.sync(() => reroutedThreads.delete(payload.threadId)).pipe(
            Effect.andThen(
              updateSubagentSelection(
                payload.threadId,
          }
          // Notification handlers block response routing, so the read and terminal get a fiber.
          if (awaitsReset) {
            yield* readUsageLimitReset.pipe(
              Effect.andThen(
                turnTerminalizationPermit.withPermits(1)(publishRootTerminal(context, event)),
              ),
              Effect.forkIn(scope, { startImmediately: true }),
            );
          }
        });

        const emitOrDeferRootTerminal = Effect.fn("CodexAdapterV2.emitOrDeferRootTerminal")(
          function* (input: {
            readonly context: ActiveCodexTurnContext;
            readonly nativeTurnId: string;
            readonly status: OrchestrationV2ProviderTurn["status"];
            readonly failureMessage?: string;
            readonly failureErrorInfo?: CodexErrorInfo;
            readonly providerRetry?: ActiveCodexProviderRetry;
            readonly goalHoldTurn?: OrchestrationV2ProviderTurn;
          }) {
            const event = yield* makeRootTerminalEvent(input);
            const hasActiveDescendants = Array.from((yield* Ref.get(activeTurns)).values()).some(
              (candidate) => isContinuedRunDescendant(candidate, input.context),
            );
            // Failed roots leave native children working and must settle without them.
            // Interrupted roots wait for descendants because Stop interrupts the whole lineage.
            if (e
… (3571 more characters in traces.json.gz)
```

## Turn 5

Thinking:

```
I'm looking at the fourth candidate: a Codex limited item whose resetAt is null, with the ingestor setting the hub's resetAt. A later rate-limit update with a full window should make the adapter emit turn_item.updated carrying the snapshot's resetAt, so I need to check whether the ingestor's update path overwrites the existing value and how recovery is triggered from the turn item's reset time.

I'm checking whether the ingestor's turn_item.updated handler overwrites the stored item. I also want to know whether a usedPercent of 100 or more can actually show up behind the hub, since Codex rate limits come through response headers that CLIProxyAPI might pass along. If the user is logged into ChatGPT, the account read could return the native login's limits instead, which would only matter if that login is exhausted too.


```

**shell** (completed)

```sh
cd /work/apps/server/src/orchestration-v2 && rg -n 'case "turn_item.updated"' -A40 ProviderEventIngestor.ts | head -70
```

Output:

```
573:            case "turn_item.updated":
574-              return [
575-                yield* makeDomainEvent(input, {
576-                  type: "turn-item.updated",
577-                  threadId: input.event.turnItem.threadId,
578-                  payload: boundFileChangeForStorage(
579-                    stripUnservedToolOutputImageBytes(input.event.turnItem),
580-                  ),
581-                  runId: input.event.turnItem.runId,
582-                  nodeId: input.event.turnItem.nodeId,
583-                }),
584-              ];
585-            case "runtime_request.updated":
586-              return [
587-                yield* makeDomainEvent(input, {
588-                  type: "runtime-request.updated",
589-                  ...(input.event.threadId === undefined ? {} : { threadId: input.event.threadId }),
590-                  payload: input.event.runtimeRequest,
591-                  nodeId: input.event.runtimeRequest.nodeId,
592-                }),
593-              ];
594-            case "plan.updated": {
595-              const occurredAt = yield* DateTime.now;
596-              const plan = input.event.plan;
597-              const previous =
598-                plan.kind === "todo_list"
599-                  ? yield* projections.getPlan(plan.threadId, plan.id)
600-                  : undefined;
601-              const payload =
602-                plan.kind === "todo_list"
603-                  ? withPlanStepDurations(
604-                      plan,
605-                      previous?.kind === "todo_list" ? previous : undefined,
606-                      occurredAt,
607-                    )
608-                  : plan;
609-              return [
610-                yield* makeDomainEvent(input, {
611-                  type: "plan.updated",
612-                  threadId: plan.threadId,
613-                  payload,

```

## Turn 6

Thinking:

```
The overwrite mechanism holds up, so the open question is whether the trigger can actually happen. For Codex behind the hub, the rate-limit snapshots come either from the x-codex-* response headers or from the account/rateLimits/read call, which uses the stored login against the backend. The hub might be the one passing those headers along, and if so they would belong to a single account. When a terminal Codex failure arrives with resetAt null, the adapter would start by calling account/rateLimits/read.

Next I'm checking whether the overwrite can really happen without a turn running: notifications could come from other threads on a shared client, or the app-server might poll on its own. I'm also weighing whether the native snapshot even belongs to the quota being spent under the hub, and whether the adapter already put a native resetAt into the failure before this change.

I'm checking the existing terminal-failure path: there, failureResetAt already takes the reset from the snapshot, so the hub fallback only applies when the snapshot has no exhausted window. A later rate-limit update with an exhausted window would overwrite the hub's value. That's a real conflict, since the PR's value would not be durable, so I'll treat it as plausible.

I'm moving past the fallback design and turning to the other candidates, which involve where the endpoint comes from. The fallback is meant to cover cases where the CLI drops the reset time, and reported resets were already used before this change, so I'm treating this as intended scope rather than a defect. Next I want to check the cwd that Claude's status probe uses and whether runs pick up project settings for the base URL.


```

**shell** (completed)

```sh
cd /work/apps/server/src/provider && sed -n 740,780p ClaudeProvider.ts && rg -n "readClaudeSettingsEnv" -n .. -g '*.ts' | head; rg -n "checkClaudeProviderStatus\(" .. -g '*.ts' | head
```

Output:

```
        ...resolveClaudeModelsForVersion(modelCatalog, parsedVersion),
        ...claudeReportedModels(modelCatalog, claudeSettings.customModels, capabilities?.models),
      ],
      claudeSettings.customModels,
    ),
    capabilities?.effortCapSources ?? [],
  );
  const skills = yield* discoverClaudeSkills(claudeSettings, cwd, resolvedEnvironment);
  const slashCommands = [COMPACT_SLASH_COMMAND, ...(capabilities?.slashCommands ?? [])];
  const dedupedSlashCommands = dedupeSlashCommands(slashCommands);

  if (!capabilities) {
    return buildServerProvider({
      presentation: CLAUDE_PRESENTATION,
      enabled: claudeSettings.enabled,
      checkedAt,
      models,
      updateRequiredModels,
      slashCommands: dedupedSlashCommands,
      skills,
      probe: {
        installed: true,
        version: parsedVersion,
        status: "warning",
        auth: { status: "unknown" },
        message: probeFailure
          ? Cause.isTimeoutError(probeFailure)
            ? `Timed out after ${resolveProviderProbeTimeoutMs("claude", CAPABILITIES_PROBE_TIMEOUT_MS, resolvedEnvironment) / 1_000}s while checking Claude account status.`
            : "Claude Agent CLI failed while checking account status."
          : "Could not verify Claude authentication status from initialization result.",
      },
    });
  }

  // First-party account fields cannot verify custom endpoint credentials.
  const baseUrl =
    (yield* readClaudeSettingsEnv(claudeSettings, cwd, resolvedEnvironment)).ANTHROPIC_BASE_URL ??
    resolvedEnvironment.ANTHROPIC_BASE_URL;
  const customApiEndpoint = customClaudeApiEndpointHost(baseUrl) !== undefined;
  const endpoint = customApiEndpoint ? URL.parse(baseUrl?.trim() ?? "")?.origin : undefined;
  if (!customApiEndpoint && claudeAuthStatus(capabilities) === "unauthenticated") {
../orchestration-v2/Adapters/ClaudeAdapterV2.ts:176:  readClaudeSettingsEnv,
../orchestration-v2/Adapters/ClaudeAdapterV2.ts:11203:                    (yield* readClaudeSettingsEnv(
../provider/Drivers/ClaudeSkills.ts:572:export const readClaudeSettingsEnv = Effect.fn("readClaudeSettingsEnv")(function* (
../provider/Drivers/ClaudeHome.ts:11:import { readClaudeSettingsEnv } from "./ClaudeSkills.ts";
../provider/Drivers/ClaudeHome.ts:83:  const settingsEntrypoint = (yield* readClaudeSettingsEnv(config, undefined, environment))
../provider/ClaudeProvider.ts:52:  readClaudeSettingsEnv,
../provider/ClaudeProvider.ts:464:          ...(yield* readClaudeSettingsEnv(claudeSettings, cwd, claudeEnvironment)),
../provider/ClaudeProvider.ts:776:    (yield* readClaudeSettingsEnv(claudeSettings, cwd, resolvedEnvironment)).ANTHROPIC_BASE_URL ??
../provider/ProviderRegistry.test.ts:3891:        const status = yield* checkClaudeProviderStatus(
../provider/ProviderRegistry.test.ts:3984:        const status = yield* checkClaudeProviderStatus(
../provider/ProviderRegistry.test.ts:4000:        const status = yield* checkClaudeProviderStatus(
../provider/ProviderRegistry.test.ts:4045:          const status = yield* checkClaudeProviderStatus(
../provider/ProviderRegistry.test.ts:4082:        const status = yield* checkClaudeProviderStatus(
../provider/ProviderRegistry.test.ts:4130:        const status = yield* checkClaudeProviderStatus(
../provider/ProviderRegistry.test.ts:4192:          const status = yield* checkClaudeProviderStatus(
../provider/ProviderRegistry.test.ts:4229:        const status = yield* checkClaudeProviderStatus(
../provider/ProviderRegistry.test.ts:4254:        const status = yield* checkClaudeProviderStatus(
../provider/ProviderRegistry.test.ts:4277:        const status = yield* checkClaudeProviderStatus(

```

## Turn 7

**shell** (completed)

```sh
cd /work/apps/server/src && sed -n 565,620p provider/Drivers/ClaudeSkills.ts; rg -n "checkClaudeProviderStatus" provider/Drivers/*.ts | head; sed -n 11190,11215p orchestration-v2/Adapters/ClaudeAdapterV2.ts
```

Output:

```
  CLAUDE_CODE_GATEWAY_MODEL_DISCOVERY_TIMEOUT_MS: Schema.optional(Schema.Unknown),
});
const decodeSettingsEnv = Schema.decodeUnknownEffect(
  fromLenientJson(Schema.Struct({ env: Schema.optional(SettingsEnv) })),
);

/** The `env` values T3 Code reads from Claude's user and managed settings; later files win. */
export const readClaudeSettingsEnv = Effect.fn("readClaudeSettingsEnv")(function* (
  config: Pick<ClaudeSettings, "homePath">,
  cwd: string | undefined,
  environment: NodeJS.ProcessEnv,
): Effect.fn.Return<typeof SettingsEnv.Type, never, FileSystem.FileSystem | Path.Path> {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const platform = yield* HostProcess.Platform;
  const configDirPath = yield* resolveClaudeConfigDirPath(config, environment, cwd);
  const settingsEnv: typeof SettingsEnv.Type = {};
  for (const settingsPath of claudeSettingsPaths(
    path,
    configDirPath,
    undefined,
    platform,
    environment,
  )) {
    const contents = yield* fileSystem
      .readFileString(settingsPath)
      .pipe(Effect.orElseSucceed(() => undefined));
    if (contents === undefined) continue;
    const parsed = yield* decodeSettingsEnv(contents).pipe(Effect.orElseSucceed(() => undefined));
    Object.assign(settingsEnv, parsed?.env);
  }
  return settingsEnv;
});

/** The host of an `ANTHROPIC_BASE_URL` that is not Anthropic's own API. */
export function customClaudeApiEndpointHost(baseUrl: string | undefined): string | undefined {
  const endpoint = URL.parse(baseUrl?.trim() ?? "");
  return endpoint !== null &&
    (endpoint.protocol === "http:" || endpoint.protocol === "https:") &&
    endpoint.hostname !== "" &&
    endpoint.hostname !== "api.anthropic.com"
    ? endpoint.hostname
    : undefined;
}

// Claude's --add-dir is repeatable and variadic; parseCliArgs keeps only one value.
export function claudeLaunchArgDirectories(launchArgs?: string): ReadonlyArray<string> {
  const directories: string[] = [];
  let collecting = false;
  for (const token of tokenizeCliArgs(launchArgs)) {
    if (token === "--") break;
    if (token === "--add-dir") {
      collecting = true;
    } else if (token.startsWith("--add-dir=")) {
      directories.push(token.slice("--add-dir=".length));
      collecting = false;
provider/Drivers/ClaudeDriver.ts:30:  checkClaudeProviderStatus,
provider/Drivers/ClaudeDriver.ts:242:            checkClaudeProviderStatus(
                message.api_error_status == null ||
                message.api_error_status === 429) &&
              (message.terminal_reason == null ||
                message.terminal_reason === "api_error" ||
                message.terminal_reason === "blocking_limit");
            // The CLI also labels 403 authentication_failed; show its text because login cannot grant access.
            const permissionDenied =
              message.subtype === "success" && message.api_error_status === 403;
            const rewrittenVersion = claudeRewrittenVersion(message, liveQuery.claudeCodeVersion);
            const endpointHost =
              rewrittenVersion === undefined
                ? undefined
                : customClaudeApiEndpointHost(
                    (yield* readClaudeSettingsEnv(
                      adapterOptions.settings,
                      context.input.runtimePolicy.cwd ?? undefined,
                      adapterOptions.environment,
                    ).pipe(
                      Effect.provideService(FileSystem.FileSystem, fileSystem),
                      Effect.provideService(Path.Path, path),
                    )).ANTHROPIC_BASE_URL ?? adapterOptions.environment.ANTHROPIC_BASE_URL,
                  );
            const rewrittenVersionError =
              endpointHost === undefined
                ? undefined
                : `The custom API endpoint ${endpointHost} reported Claude Code ${rewrittenVersion}, but this session runs Claude Code ${liveQuery.claudeCodeVersion}. Running claude update will n
… (70 more characters in traces.json.gz)
```

## Turn 8

Thinking:

```
I'm checking whether readClaudeSettingsEnv reads project settings: its claudeSettingsPaths call passes undefined for the project argument, so it only covers user and managed settings and the cwd is used only to resolve the config dir. That means the snapshot skips project settings, and I still need to see whether the run itself reads them.

Now I'm wondering whether the CLI run itself honors project-level settings, since Claude Code loads the project's .claude/settings.json env on its own. That would mean ANTHROPIC_BASE_URL from a project file still applies even though readClaudeSettingsEnv skips it. I'm also asking whether skipping project settings there is a deliberate limit, and I want to check the driver call and how resolveClaudeConfigDirPath uses the cwd.


```

**shell** (completed)

```sh
cd /work/apps/server/src && sed -n 230,260p provider/Drivers/ClaudeDriver.ts; rg -n "export function claudeSettingsPaths" -A30 provider/Drivers/*.ts; rg -n "resolveClaudeConfigDirPath = |function resolveClaudeConfigDirPath" -A20 provider/Drivers/*.ts
```

Output:

```
      effectiveConfig,
      stateDir,
      processEnv,
    );
    const resolveCapabilities = Cache.get(capabilitiesProbeCache, capabilitiesCacheKey).pipe(
      Effect.map((result) => result.capabilities),
    );

    const checkProvider = catalogService.refreshInBackground.pipe(
      Effect.andThen(
        modelCatalog.pipe(
          Effect.flatMap((catalog) =>
            checkClaudeProviderStatus(
              effectiveConfig,
              () => resolveCapabilities,
              processEnv,
              stateDir,
              catalog,
              scopedLimitNames,
              (version) =>
                ClaudeResetCredits.readClaudeResetCredits(configDir, version).pipe(
                  Effect.provideService(HttpClient.HttpClient, httpClient),
                  Effect.provideService(FileSystem.FileSystem, fileSystem),
                  Effect.provideService(Path.Path, path),
                ),
            ),
          ),
          Effect.tap((provider) =>
            provider.auth.status === "unauthenticated"
              ? Cache.invalidateAll(capabilitiesProbeCache)
              : Effect.void,
provider/Drivers/ClaudeSkills.ts:541:const resolveClaudeConfigDirPath = Effect.fn("resolveClaudeConfigDirPath")(function* (
provider/Drivers/ClaudeSkills.ts-542-  config: Pick<ClaudeSettings, "homePath">,
provider/Drivers/ClaudeSkills.ts-543-  environment: NodeJS.ProcessEnv,
provider/Drivers/ClaudeSkills.ts-544-  cwd?: string,
provider/Drivers/ClaudeSkills.ts-545-): Effect.fn.Return<string, never, Path.Path> {
provider/Drivers/ClaudeSkills.ts-546-  const path = yield* Path.Path;
provider/Drivers/ClaudeSkills.ts-547-  const home = yield* HostProcess.HomeDirectory;
provider/Drivers/ClaudeSkills.ts-548-  const homePath = config.homePath.trim();
provider/Drivers/ClaudeSkills.ts-549-  if (homePath.length > 0) {
provider/Drivers/ClaudeSkills.ts-550-    return path.resolve(expandHomePath(homePath, home));
provider/Drivers/ClaudeSkills.ts-551-  }
provider/Drivers/ClaudeSkills.ts-552-  // Match the spawned CLI: preserve a literal ~ and resolve relative config against workspace cwd.
provider/Drivers/ClaudeSkills.ts-553-  const environmentConfigDir = environment.CLAUDE_CONFIG_DIR?.trim() ?? "";
provider/Drivers/ClaudeSkills.ts-554-  if (environmentConfigDir.length > 0) {
provider/Drivers/ClaudeSkills.ts-555-    return cwd ? path.resolve(cwd, environmentConfigDir) : path.resolve(environmentConfigDir);
provider/Drivers/ClaudeSkills.ts-556-  }
provider/Drivers/ClaudeSkills.ts-557-  return path.join(home, ".claude");
provider/Drivers/ClaudeSkills.ts-558-});
provider/Drivers/ClaudeSkills.ts-559-
provider/Drivers/ClaudeSkills.ts-560-const SettingsEnv = Schema.Struct({
provider/Drivers/ClaudeSkills.ts-561-  ANTHROPIC_BASE_URL: Schema.optional(Schema.String),

```

## Turn 9

**shell** (completed)

```sh
cd /work && rg -n "function claudeSettingsPaths|claudeSettingsPaths =" -A30 apps packages -g '*.ts' | head -50; rg -n "settingSources|setting_sources|settingsSources" apps/server/src/orchestration-v2/Adapters/ClaudeAdapterV2.ts | head
```

Output:

```
apps/server/src/provider/Drivers/ClaudeSkills.ts:125:function claudeSettingsPaths(
apps/server/src/provider/Drivers/ClaudeSkills.ts-126-  path: Path.Path,
apps/server/src/provider/Drivers/ClaudeSkills.ts-127-  configDirPath: string,
apps/server/src/provider/Drivers/ClaudeSkills.ts-128-  cwd: string | undefined,
apps/server/src/provider/Drivers/ClaudeSkills.ts-129-  platform: NodeJS.Platform,
apps/server/src/provider/Drivers/ClaudeSkills.ts-130-  environment: NodeJS.ProcessEnv,
apps/server/src/provider/Drivers/ClaudeSkills.ts-131-  repositoryRoot?: string,
apps/server/src/provider/Drivers/ClaudeSkills.ts-132-): ReadonlyArray<string> {
apps/server/src/provider/Drivers/ClaudeSkills.ts-133-  const managedPath = claudeManagedSettingsPath(path, platform, environment);
apps/server/src/provider/Drivers/ClaudeSkills.ts-134-  const root = repositoryRoot !== undefined && repositoryRoot !== cwd ? repositoryRoot : undefined;
apps/server/src/provider/Drivers/ClaudeSkills.ts-135-  return [
apps/server/src/provider/Drivers/ClaudeSkills.ts-136-    path.join(configDirPath, "settings.json"),
apps/server/src/provider/Drivers/ClaudeSkills.ts-137-    ...(cwd
apps/server/src/provider/Drivers/ClaudeSkills.ts-138-      ? [
apps/server/src/provider/Drivers/ClaudeSkills.ts-139-          path.join(cwd, ".claude", "settings.json"),
apps/server/src/provider/Drivers/ClaudeSkills.ts-140-          path.join(cwd, ".claude", "settings.local.json"),
apps/server/src/provider/Drivers/ClaudeSkills.ts-141-        ]
apps/server/src/provider/Drivers/ClaudeSkills.ts-142-      : []),
apps/server/src/provider/Drivers/ClaudeSkills.ts-143-    ...(root ? [path.join(root, ".claude", "settings.local.json")] : []),
apps/server/src/provider/Drivers/ClaudeSkills.ts-144-    ...(managedPath ? [managedPath] : []),
apps/server/src/provider/Drivers/ClaudeSkills.ts-145-  ];
apps/server/src/provider/Drivers/ClaudeSkills.ts-146-}
apps/server/src/provider/Drivers/ClaudeSkills.ts-147-
apps/server/src/provider/Drivers/ClaudeSkills.ts-148-// Untraced: skill discovery resolves every distinct plugin project path, too often for spans.
apps/server/src/provider/Drivers/ClaudeSkills.ts-149-const findRepositoryRoot = Effect.fnUntraced(function* (
apps/server/src/provider/Drivers/ClaudeSkills.ts-150-  cwd: string,
apps/server/src/provider/Drivers/ClaudeSkills.ts-151-): Effect.fn.Return<string | undefined, never, FileSystem.FileSystem | Path.Path> {
apps/server/src/provider/Drivers/ClaudeSkills.ts-152-  const fileSystem = yield* FileSystem.FileSystem;
apps/server/src/provider/Drivers/ClaudeSkills.ts-153-  const path = yield* Path.Path;
apps/server/src/provider/Drivers/ClaudeSkills.ts-154-  let current = path.resolve(cwd);
apps/server/src/provider/Drivers/ClaudeSkills.ts-155-  while (true) {
5314:            settingSources: customHome ? ["project", "local"] : ["user", "project", "local"],
5346:            settingSources: customHome ? ["project", "local"] : ["user", "project", "local"],

```

## Turn 10

Thinking:

```
I'm checking how project-level settings interact with the snapshot probe: runs pick up a project's ANTHROPIC_BASE_URL, but the probe only reads user and managed settings, so a project-local hub never gets a fallback endpoint. I'm weighing whether that gap is a defect in this PR, since the hub fallback is meant to cover routed hubs and doesn't for project-scoped ones.

I'm working out whether the wrong-pool case is a real defect: if a project overrides the endpoint to something else, the fallback could assign the machine hub's reset to a run that never went through it. The mechanism holds, but it needs every hub account to be spent at the same time, so I'm unsure whether that counts as confirmed.

I'm going back and forth on whether the project-level override counts as confirmed or merely plausible: it hinges on whether a machine hub being fully spent plus a project endpoint override actually happens together. Leaning toward plausible for now.

I'm treating the project-level Codex config the same way: it's cwd-specific and the snapshot probe doesn't see it, so I'll mark the first candidate as plausible and the other two as the same defect. On the fourth candidate, I'm wondering whether the ingestor's hub reset could be applied from a usage-limit event before a later rate-limit update arrives with its own reset.

Codex's app-server is shared across threads, so notifications reach every limited item in the session. A later rate-limit update could overwrite the hub's reset with the native value, which may or may not be the correct one. That only matters if such a notification lands while the item is still limited, so I'm leaving it as plausible.


```

I checked all five candidates against the code. None is confirmed. Two are plausible: one covers candidates 1–3, which describe the same defect, and the other is candidate 4. Candidate 0 is refuted.

- **Candidate 0 (refuted):** The hub is only meant to fill in a reset time the CLI left out. The comment at the guard says so: "A proxied CLI can drop the reset time; the hub still knows when its pool refills." A reset the CLI does report is used exactly as it was before this pull request.
- **Candidates 1–3 (plausible, one defect):** The hub's address comes from the provider's status check. For Claude, that check reads only the user and managed settings files, because `readClaudeSettingsEnv` passes `undefined` where the project directory would go. A real run also loads project and local settings (`settingSources: [..., "project", "local"]`), so a project can send its run to a different address than the status check found. In the bad case, the user's settings point at a hub, a project points somewhere else, and that run's usage-limit error with no reset time gets the hub's pool reset time. It would be confirmed by a run where the Claude CLI applies a project's `ANTHROPIC_BASE_URL` while every hub account for that driver is spent.
- **Candidate 4 (plausible):** The Codex adapter keeps its own copy of the failure item, still with no reset time. On a later rate-limit update that shows a spent window with a reset, it sends the item out again with that time. The ingestor stores it as is, replacing the hub's time. It would be confirmed by seeing Codex send `account/rateLimits/updated` with a spent window while the item is still kept, for example from another thread on the same app-server, behind a hub.

```json
{"verdicts": [{"candidate": 0, "verdict": "refuted", "same_as": null, "file": "apps/server/src/orchestration-v2/ProviderEventIngestor.ts", "line": 666, "title": "Hub fallback only fills a missing reset, by design", "body": "The guard `reported.class === \"usage_limit\" && reported.resetAt == null` is deliberate. The comment above it reads \"A proxied CLI can drop the reset time; the hub still knows when its pool refills.\" A reset the CLI does report is used unchanged, the same as before this PR.", "reason": "Deliberate scope, per the comment. Using the CLI-reported reset is pre-existing behavior this PR does not change."}, {"candidate": 1, "verdict": "plausible", "same_as": null, "file": "apps/server/src/orchestration-v2/ProviderEventIngestor.ts", "line": 668, "title": "Hub endpoint comes from the provider-wide snapshot, not the failing run's route", "body": "The endpoint comes from `instances.getInstance(...)` -> `snapshot.getSnapshot` -> `auth.endpoint`. For Claude, that snapshot's `endpoint` is computed in checkClaudeProviderStatus from `readClaudeSettingsEnv(claudeSettings, cwd /* stateDir */, ...)`, which calls `claudeSettingsPaths(path, configDirPath, undefined, ...)` and so reads only user and managed settings files. A run, however, starts Claude with `settingSources: [\"user\", \"project\", \"local\"]` (ClaudeAdapterV2.ts:5314/5346), so a project's .claude/settings.json `env.ANTHROPIC_BASE_URL` can send the run elsewhere. Trigger: the user settings point at hub A, and a project overrides to another endpoint. That run fails with usage_limit and no resetAt, and `usageLimitResets.resetAt(driver, A, model)` stamps hub A's pool reset on a failure hub A never served. In the reverse case, a hub set only at project level is never consulted. Confirmation: a run where the Claude CLI applies the project-level ANTHROPIC_BASE_URL while every hub account for the driver is spent.", "reason": "The mismatch between the snapshot and the run's settings is real in the code. The wrong-pool result depends on that configuration and on the hub's state."}, {"candidate": 2, "verdict": "plausible", "same_as": 1, "reason": "Same defect as candidate 1: the provider-wide snapshot endpoint vs. a project-level route."}, {"candidate": 3, "verdict": "plausible", "same_as": 1, "reason": "Same defect as candidate 1."}, {"candidate": 4, "verdict": "plausible", "same_as": null, "file": "apps/server/src/orchestration-v2/Adapters/CodexAdapterV2.ts", "line": 4814, "title": "Codex adapter's stale limited item can overwrite the hub-derived resetAt", "body": "publishRootTerminal stores the failure item in `limitedTurnItems` with the adapter's own resetAt, which is null when the snapshot had no spent window. The ingestor then adds the hub's resetAt only to its own domain event. On a later `account/rateLimits/updated`, the adapter checks its stale copy: `if (resetAt === null || item.failure.resetAt != null) continue;`. That check passes, so it emits `turn_item.updated` with `failure: { ...item.failure, resetAt }` taken from the single-account/native snapshot. The ingestor's `turn_item.updated` case stores the payload as is, replacing the hub's pool reset. Confirmation: Codex sending a rate-limit update with a spent window that has a reset while the limited item is still kept (e.g. from another thread on the same app-server) behind a hub.", "reason": "The overwrite path is real. Whether such a notification arrives depends on Codex/hub runtime behavior."}]}
```
