# Session 17: merge

Model: anthropic/claude-opus-5-5 (high). Time: 0.8 min. Tokens: 8 input, 0 cached, 6035 output.

## Prompt

````markdown
You prepare the final review of pull request #27996 in pingdotgg/t3code ("feat(cli): t3 up asks how your other devices reach this machine"). Several verifiers each checked a few candidates and confirmed the findings below. Because they worked separately, one defect can appear more than once, and one finding can describe more than one defect.

# Repository

The working directory is pingdotgg/t3code at commit 88d0f569d1b5c222586f282c0660ea40f877b248, the head of this pull request. The branch `main` is at 961026c6c98118a5017888a8cb6ed7078db140eb. The changes under review are `git diff main...HEAD`, shown under "Diff" below. You can read any file and use `rg`. Do not edit files.

# Diff

```diff
diff --git a/apps/server/src/binCli.ts b/apps/server/src/binCli.ts
index b26b4fd9f..7c136ae53 100644
--- a/apps/server/src/binCli.ts
+++ b/apps/server/src/binCli.ts
@@ -13,7 +13,6 @@ import { authCommand } from "./cli/auth.ts";
 import { environmentCommand } from "./cli/environment.ts";
 import { appCommand } from "./cli/app.ts";
 import { browserCommand } from "./cli/browser.ts";
-import { connectCommand } from "./cli/connect.ts";
 import { pairCommand } from "./cli/pair.ts";
 import { hasCloudPublicConfig } from "./cloud/publicConfig.ts";
 import { extendConnectionAttemptTimeout, keepOutboundFetchOnHttp1 } from "./outboundHttp.ts";
@@ -31,6 +30,7 @@ import { servicePreflightCommand } from "./cli/servicePreflight.ts";
 import { themeCommand } from "./cli/theme.ts";
 import { traceCommand } from "./cli/trace.ts";
 import { triageCommand } from "./cli/triage.ts";
+import { connectCommand, statusCommand, upCommand } from "./cli/up.ts";
 
 const layerCliRuntime = Layer.mergeAll(NodeServices.layer, NetService.layer);
 
@@ -60,7 +60,9 @@ const connectUnavailableCommand = Command.make("connect", {
 
 export const makeCli = ({ cloudEnabled = hasCloudPublicConfig } = {}) =>
   Command.make("t3", { ...sharedServerCommandFlags }).pipe(
-    Command.withDescription("Run the T3 Code server."),
+    Command.withDescription(
+      "Run T3 Code in this terminal and open it in your browser. To use it from your other devices, run `t3 up`.",
+    ),
     Command.withHandler(runDefaultServerCommand),
     Command.withSubcommands([
       Command.make("help").pipe(
@@ -80,6 +82,8 @@ export const makeCli = ({ cloudEnabled = hasCloudPublicConfig } = {}) =>
       browserCommand,
       projectCommand,
       threadCommand,
+      upCommand,
+      statusCommand,
       serviceCommand,
       updateCommand,
       uninstallCommand,
diff --git a/apps/server/src/cli/config.test.ts b/apps/server/src/cli/config.test.ts
index c7f47c655..297b225b6 100644
--- a/apps/server/src/cli/config.test.ts
+++ b/apps/server/src/cli/config.test.ts
@@ -49,6 +49,7 @@ const minimalDesktopFlags = (baseDir: string) => ({
   logWebSocketEvents: Option.none<boolean>(),
   tailscaleServeEnabled: Option.none<boolean>(),
   tailscaleServePort: Option.none<number>(),
+  lan: Option.none<boolean>(),
 });
 
 const encodeDesktopBootstrap = Schema.encodeEffect(Schema.fromJsonString(DesktopBackendBootstrap));
@@ -231,6 +232,7 @@ it.layer(NodeServices.layer)("cli config resolution", (it) => {
         logWebSocketEvents: Option.none<boolean>(),
         tailscaleServeEnabled: Option.none<boolean>(),
         tailscaleServePort: Option.none<number>(),
+        lan: Option.none<boolean>(),
       };
       const layerConfig = ConfigProvider.layer(
         ConfigProvider.fromEnv({
@@ -275,6 +277,7 @@ it.layer(NodeServices.layer)("cli config resolution", (it) => {
         logWebSocketEvents: Option.none<boolean>(),
         tailscaleServeEnabled: Option.none<boolean>(),
         tailscaleServePort: Option.none<number>(),
+        lan: Option.none<boolean>(),
       };
       const layerConfig = ConfigProvider.layer(
         ConfigProvider.fromEnv({ env: { T3CODE_DEV_AUTH_TOKEN: secret } }),
@@ -330,6 +333,7 @@ it.layer(NodeServices.layer)("cli config resolution", (it) => {
           logWebSocketEvents: Option.some(false),
           tailscaleServeEnabled: Option.none(),
           tailscaleServePort: Option.none(),
+          lan: Option.none(),
         },
         Option.none(),
       ).pipe(
@@ -406,6 +410,7 @@ it.layer(NodeServices.layer)("cli config resolution", (it) => {
           logWebSocketEvents: Option.none(),
           tailscaleServeEnabled: Option.none(),
           tailscaleServePort: Option.none(),
+          lan: Option.none(),
         },
         Option.some("Debug"),
       ).pipe(
@@ -553,6 +558,7 @@ it.layer(NodeServices.layer)("cli config resolution", (it) => {
           logWebSocketEvents: Option.none(),
           tailscaleServeEnabled: Option.none(),
           tailscaleServePort: Option.none(),
+          lan: Option.none(),
         },
         Option.none(),
       ).pipe(
@@ -601,6 +607,7 @@ it.layer(NodeServices.layer)("cli config resolution", (it) => {
           logWebSocketEvents: Option.none(),
           tailscaleServeEnabled: Option.none(),
           tailscaleServePort: Option.none(),
+          lan: Option.none(),
         },
         Option.none(),
       ).pipe(
@@ -641,6 +648,7 @@ it.layer(NodeServices.layer)("cli config resolution", (it) => {
           logWebSocketEvents: Option.none(),
           tailscaleServeEnabled: Option.none(),
           tailscaleServePort: Option.none(),
+          lan: Option.none(),
         },
         Option.none(),
         {
@@ -703,6 +711,7 @@ it.layer(NodeServices.layer)("cli config resolution", (it) => {
           logWebSocketEvents: Option.none(),
           tailscaleServeEnabled: Option.none(),
           tailscaleServePort: Option.none(),
+          lan: Option.none(),
         },
         Option.none(),
       ).pipe(
@@ -742,6 +751,7 @@ it.layer(NodeServices.layer)("cli config resolution", (it) => {
     logWebSocketEvents: Option.none<boolean>(),
     tailscaleServeEnabled: Option.none<boolean>(),
     tailscaleServePort: Option.none<number>(),
+    lan: Option.none<boolean>(),
   });
 
   it.effect(
@@ -863,7 +873,7 @@ it.layer(NodeServices.layer)("cli config resolution", (it) => {
       }),
   );
 
-  it.effect("listens on private networks only under the service launcher with no host set", () =>
+  it.effect("listens on private networks per T3CODE_LAN, else under the service launcher", () =>
     Effect.gen(function* () {
       const { join } = yield* Path.Path;
       const baseDir = join(NodeOS.tmpdir(), "t3-cli-config-service-host");
@@ -893,6 +903,7 @@ it.layer(NodeServices.layer)("cli config resolution", (it) => {
           }),
         );
 
+      // A service installed before T3CODE_LAN existed.
       expect(yield* resolveHost({ connected: true })).toEqual({
         host: "0.0.0.0",
         privateNetworkOnly: true,
@@ -902,6 +913,14 @@ it.layer(NodeServices.layer)("cli config resolution", (it) => {
         host: "127.0.0.1",
         privateNetworkOnly: undefined,
       });
+      expect(yield* resolveHost({ connected: true, env: { T3CODE_LAN: "false" } })).toEqual({
+        host: undefined,
+        privateNetworkOnly: undefined,
+      });
+      expect(yield* resolveHost({ connected: false, env: { T3CODE_LAN: "true" } })).toEqual({
+        host: "0.0.0.0",
+        privateNetworkOnly: true,
+      });
       // Without the launcher's IPC channel the context was inherited, e.g. by
       // `t3 serve` started from an agent inside the service.
       expect(yield* resolveHost({ connected: false })).toEqual({
diff --git a/apps/server/src/cli/config.ts b/apps/server/src/cli/config.ts
index 720569b61..f86fde0f5 100644
--- a/apps/server/src/cli/config.ts
+++ b/apps/server/src/cli/config.ts
@@ -85,6 +85,12 @@ const tailscaleServePortFlag = Flag.Int("tailscale-serve-port").pipe(
   Flag.withDescription("HTTPS port for Tailscale Serve when --tailscale-serve is enabled."),
   Flag.optional,
 );
+const lanFlag = Flag.Boolean("lan").pipe(
+  Flag.withDescription(
+    "Accept connections from your local network and tailnet, not only this machine (equivalent to T3CODE_LAN).",
+  ),
+  Flag.optional,
+);
 
 export const traceFileConfig = Config.String("T3CODE_TRACE_FILE").pipe(
   Config.option,
@@ -165,6 +171,7 @@ const EnvServerConfig = Config.all({
     Config.option,
     Config.map(Option.getOrUndefined),
   ),
+  lan: Config.Boolean("T3CODE_LAN").pipe(Config.option, Config.map(Option.getOrUndefined)),
 });
 
 const DevAuthTokenConfig = Config.Redacted("T3CODE_DEV_AUTH_TOKEN").pipe(
@@ -200,6 +207,7 @@ export interface CliServerFlags {
   readonly logWebSocketEvents: Option.Option<boolean>;
   readonly tailscaleServeEnabled: Option.Option<boolean>;
   readonly tailscaleServePort: Option.Option<number>;
+  readonly lan: Option.Option<boolean>;
 }
 
 export interface CliAuthLocationFlags {
@@ -234,6 +242,7 @@ export const sharedServerCommandFlags = {
   logWebSocketEvents: logWebSocketEventsFlag,
   tailscaleServeEnabled: tailscaleServeFlag,
   tailscaleServePort: tailscaleServePortFlag,
+  lan: lanFlag,
 } as const;
 
 const resolveOptionPrecedence = <Value>(
@@ -277,6 +286,7 @@ export const resolveServerConfig = Effect.fn("config.resolveServerConfig")(funct
     logWebSocketEvents: flags.logWebSocketEvents ?? Option.none(),
     tailscaleServeEnabled: flags.tailscaleServeEnabled ?? Option.none(),
     tailscaleServePort: flags.tailscaleServePort ?? Option.none(),
+    lan: flags.lan ?? Option.none(),
   } satisfies CliServerFlags;
   const bootstrapFd = Option.getOrUndefined(normalizedFlags.bootstrapFd) ?? env.bootstrapFd;
   const bootstrapEnvelope =
@@ -410,16 +420,19 @@ export const resolveServerConfig = Effect.fn("config.resolveServerConfig")(funct
     Option.fromUndefinedOr(env.host),
     Option.fromUndefinedOr(bootstrap?.host),
   );
-  // A background service exists to be reached from other devices, so it
-  // listens on private networks unless `service.env` sets `T3CODE_HOST`.
-  // Clients then learn its LAN address and prefer it over T3 Connect.
+  // Private networks only, so clients learn a LAN address and prefer it over
+  // T3 Connect. `t3 service install` writes T3CODE_LAN=false for a new
+  // service; one installed before T3CODE_LAN existed keeps listening.
+  const lan = resolveOptionPrecedence(normalizedFlags.lan, Option.fromUndefinedOr(env.lan));
   const privateNetworkOnly =
     Option.isNone(explicitHost) &&
     mode === "web" &&
-    (yield* resolveServiceLauncherMode().pipe(
-      Effect.map((launcher) => launcher.managed),
-      Effect.orElseSucceed(() => false),
-    ));
+    (Option.isSome(lan)
+      ? lan.value
+      : yield* resolveServiceLauncherMode().pipe(
+          Effect.map((launcher) => launcher.managed),
+          Effect.orElseSucceed(() => false),
+        ));
   const host = Option.getOrElse(explicitHost, () =>
     privateNetworkOnly ? "0.0.0.0" : mode === "desktop" ? "127.0.0.1" : undefined,
   );
@@ -530,6 +543,7 @@ export const resolveCliAuthConfig = (
       logWebSocketEvents: Option.none(),
       tailscaleServeEnabled: Option.none(),
       tailscaleServePort: Option.none(),
+      lan: Option.none(),
     },
     cliLogLevel,
   );
diff --git a/apps/server/src/cli/connect.ts b/apps/server/src/cli/connect.ts
index 5e3962575..22dce6e8f 100644
--- a/apps/server/src/cli/connect.ts
+++ b/apps/server/src/cli/connect.ts
@@ -9,7 +9,6 @@ import {
   type RelayClientInstallProgressStage,
 } from "@t3tools/contracts";
 import { RelayOkResponse } from "@t3tools/contracts/relay";
-import * as HostProcess from "@t3tools/shared/HostProcess";
 import * as RelayClient from "@t3tools/shared/relayClient";
 import { withRelayClientTracing } from "@t3tools/shared/relayTracing";
 import * as Cause from "effect/Cause";
@@ -23,6 +22,7 @@ import * as Exit from "effect/Exit";
 import * as FileSystem from "effect/FileSystem";
 import * as Layer from "effect/Layer";
 import * as Option from "effect/Option";
+import * as Path from "effect/Path";
 import * as References from "effect/References";
 import * as Schema from "effect/Schema";
 import { Command, Flag, GlobalFlag, Prompt } from "effect/cli";
@@ -60,7 +60,7 @@ const jsonFlag = Flag.Boolean("json").pipe(
 
 const isCloudCliTokenManagerError = Schema.is(CliTokenManager.CloudCliTokenManagerError);
 
-const headlessFlag = Flag.Boolean("headless").pipe(
+export const headlessFlag = Flag.Boolean("headless").pipe(
   Flag.withDescription("Authorize without a local browser using the OAuth device flow."),
   Flag.withDefault(false),
 );
@@ -363,7 +363,7 @@ function formatAlertBox(text: string): string {
  * Waits for the server that `t3 connect` just started to prove other devices
  * can reach it, so a broken tunnel fails setup instead of looking green.
  */
-const waitForReachability = Effect.fn("cloud.cli.wait_for_reachability")(function* () {
+export const waitForReachability = Effect.fn("cloud.cli.wait_for_reachability")(function* () {
   yield* Console.log("\nChecking that other devices can reach this machine...");
   const deadline =
     (yield* Clock.currentTimeMillis) + Duration.toMillis(CLOUD_CLI_REACHABILITY_WAIT);
@@ -481,7 +481,7 @@ const reportCloudDisconnectResults = Effect.fn("cloud.cli.report_disconnect_resu
   },
 );
 
-const disconnectCloud = Effect.fn("cloud.cli.disconnect")(function* (options: {
+export const disconnectCloud = Effect.fn("cloud.cli.disconnect")(function* (options: {
   readonly clearAuthorization: boolean;
 }) {
   yield* CliState.setCliDesiredCloudLink(false);
@@ -507,7 +507,7 @@ const disconnectCloud = Effect.fn("cloud.cli.disconnect")(function* (options: {
   }
 });
 
-const runCloudCommand = Effect.fn("cloud.cli.run_cloud_command")(function* <A, E>(
+export const runCloudCommand = Effect.fn("cloud.cli.run_cloud_command")(function* <A, E>(
   flags: { readonly baseDir: Option.Option<string> },
   run: Effect.Effect<
     A,
@@ -519,6 +519,7 @@ const runCloudCommand = Effect.fn("cloud.cli.run_cloud_command")(function* <A, E
     | BootService.BootService
     | Crypto.Crypto
     | FileSystem.FileSystem
+    | Path.Path
     | HttpClient.HttpClient
     | Prompt.Environment
     | ServerConfig.ServerConfig
@@ -558,13 +559,15 @@ function formatRelayClientReady(version: string): string {
 const linkEnvironmentForConnect = Effect.fn("cloud.cli.link_environment")(function* (options: {
   readonly headless: boolean;
   readonly publishOnly?: boolean;
+  /** Install the relay client without asking, for a user who already chose T3 Connect. */
+  readonly installRelayClient?: boolean;
 }) {
   const publishOnly = options.publishOnly ?? false;
   if (!publishOnly) {
     const relayClient = yield* RelayClient.RelayClient;
     const installed = yield* acquireRelayClientForLink(
       relayClient,
-      confirmRelayClientInstall,
+      options.installRelayClient === true ? () => Effect.succeed(true) : confirmRelayClientInstall,
       reportRelayClientInstallProgress,
     );
     if (Option.isNone(installed)) {
@@ -587,6 +590,7 @@ const linkEnvironmentForConnect = Effect.fn("cloud.cli.link_environment")(functi
   }
   return { identity } as const;
 });
+export { linkEnvironmentForConnect };
 
 const connectLoginCommand = Command.make("login", {
   ...projectLocationFlags,
@@ -776,62 +780,12 @@ const connectLogoutCommand = Command.make("logout", {
   ),
 );
 
-const reportServiceOnboarding = Effect.fn("cli.connect.report_service_onboarding")(function* (
-  outcome: CliService.ServiceOnboardingOutcome,
-) {
-  if (outcome === "pending") {
-    yield* Console.log(
-      "\nBackground service restarting\n\nThe server establishes the T3 Connect link once it is back. Check the log above if it does not come back.",
-    );
-    return;
-  }
-  if (outcome === "ready") {
-    const platform = yield* HostProcess.Platform;
-    yield* Console.log(
-      platform === "darwin"
-        ? "\n✓ Background service ready\n\nT3 Code is set to run while you are logged in to this Mac. The server establishes the T3 Connect link on startup."
-        : "\n✓ Background service ready\n\nT3 Code is set to keep running after you log out. The server establishes the T3 Connect link on startup.",
-    );
-    return;
-  }
-  const serveCommand = yield* resolveCliCommand("serve");
-  yield* Console.log(
-    `\nNext\n  Start the server with \`${serveCommand}\` to make this machine reachable.\n  It checks that other devices can reach this machine when it starts.`,
-  );
-});
-
-export const connectCommand = Command.make("connect", {
-  ...projectLocationFlags,
-  headless: headlessFlag,
-}).pipe(
-  Command.withDescription("Set up T3 Connect for this machine."),
-  Command.withHandler((flags) =>
-    runCloudCommand(
-      flags,
-      Effect.gen(function* () {
-        yield* Console.log("T3 Connect\n");
-        const linked = yield* linkEnvironmentForConnect(flags);
-        if (!linked) {
-          return;
-        }
-        yield* Console.log(`✓ Authorized${connectedAs(linked.identity)}`);
-
-        const outcome = yield* CliService.recoverServiceOnboardingOffer(
-          CliService.offerServiceDuringOnboarding,
-        );
-        yield* reportServiceOnboarding(outcome);
-        if (outcome !== "skipped") {
-          yield* waitForReachability();
-        }
-      }),
-    ),
-  ),
-  Command.withSubcommands([
-    connectLoginCommand,
-    connectLinkCommand,
-    connectPublishCommand,
-    connectStatusCommand,
-    connectUnlinkCommand,
-    connectLogoutCommand,
-  ]),
-);
+// `t3 connect` itself is `t3 up --connect`, in up.ts.
+export const connectSubcommands = [
+  connectLoginCommand,
+  connectLinkCommand,
+  connectPublishCommand,
+  connectStatusCommand,
+  connectUnlinkCommand,
+  connectLogoutCommand,
+] as const;
diff --git a/apps/server/src/cli/pair.ts b/apps/server/src/cli/pair.ts
index abec0f6c5..92615b9c8 100644
--- a/apps/server/src/cli/pair.ts
+++ b/apps/server/src/cli/pair.ts
@@ -512,7 +512,7 @@ export const pairCommand = Command.make("pair", {
         pairingBaseUrl = resolveDirectPairingBaseUrl(target.state);
         if (isLoopbackHost(new URL(pairingBaseUrl).hostname)) {
           notes.push(
-            "This URL is only reachable from this machine. Re-run with --tailscale, or restart the server with a reachable --host.",
+            "This URL is only reachable from this machine. To reach it from your other devices, run `t3 up`, or re-run with --tailscale.",
           );
         } else if (target.state.privateNetworkOnly) {
           notes.push(
diff --git a/apps/server/src/cli/server.ts b/apps/server/src/cli/server.ts
index fee427cc7..d5150c670 100644
--- a/apps/server/src/cli/server.ts
+++ b/apps/server/src/cli/server.ts
@@ -69,13 +69,14 @@ export const runDefaultServerCommand = Effect.fn("server.runDefaultServerCommand
 });
 
 export const startCommand = Command.make("start", { ...sharedServerCommandFlags }).pipe(
-  Command.withDescription("Run the T3 Code server."),
+  Command.withDescription("Same as `t3`."),
+  Command.unlisted,
   Command.withHandler((flags) => runServerCommand(flags, { rejectRunningServer: true })),
 );
 
 export const serveCommand = Command.make("serve", { ...sharedServerCommandFlags }).pipe(
   Command.withDescription(
-    "Run the T3 Code server without opening a browser and print headless pairing details.",
+    "Run T3 Code in this terminal without opening a browser, and print pairing details. The background service runs this. To set up access from your other devices, run `t3 up`.",
   ),
   Command.withHandler((flags) =>
     runServerCommand(flags, {
diff --git a/apps/server/src/cli/service.test.ts b/apps/server/src/cli/service.test.ts
index e66f4bde7..435816595 100644
--- a/apps/server/src/cli/service.test.ts
+++ b/apps/server/src/cli/service.test.ts
@@ -6,18 +6,13 @@ import * as ConfigProvider from "effect/ConfigProvider";
 import * as Effect from "effect/Effect";
 import * as FileSystem from "effect/FileSystem";
 import * as Layer from "effect/Layer";
-import * as Terminal from "effect/Terminal";
 import * as TestConsole from "effect/testing/TestConsole";
 import { Command } from "effect/cli";
 import { afterEach, vi } from "vite-plus/test";
 
 import packageJson from "../../package.json" with { type: "json" };
 import * as BootService from "../cloud/bootService.ts";
-import {
-  offerServiceDuringOnboarding,
-  recoverServiceOnboardingOffer,
-  serviceCommand,
-} from "./service.ts";
+import { serviceCommand } from "./service.ts";
 
 afterEach(() => vi.restoreAllMocks());
 
@@ -90,6 +85,47 @@ it.layer(Layer.mergeAll(NodeServices.layer, NetService.layer))("service commands
       }),
   );
 
+  it.effect.each([
+    { label: "a new service", installed: false, env: "", expected: "T3CODE_LAN=false\n" },
+    // Services installed before T3CODE_LAN existed keep listening on the local network.
+    { label: "an older service", installed: true, env: "", expected: "" },
+    {
+      label: "a set host",
+      installed: false,
+      env: "T3CODE_HOST=::\n",
+      expected: "T3CODE_HOST=::\n",
+    },
+  ])("install keeps $label off the local network only when it is new", (input) =>
+    Effect.gen(function* () {
+      const fs = yield* FileSystem.FileSystem;
+      const baseDir = yield* fs.makeTempDirectoryScoped({ prefix: "t3-service-cli-test-" });
+      yield* fs.writeFileString(`${baseDir}/service.env`, input.env);
+      const { service } = makeTestService({
+        ...status,
+        installed: input.installed,
+        current: false,
+      });
+      vi.spyOn(BootService, "layer").mockReturnValue(
+        Layer.succeed(BootService.BootService, service),
+      );
+
+      yield* Command.runWith(serviceCommand, { version: packageJson.version })([
+        "install",
+        "--base-dir",
+        baseDir,
+      ]).pipe(
+        Effect.provideService(HostProcess.Environment, {}),
+        Effect.provide(
+          Layer.mergeAll(
+            ConfigProvider.layer(ConfigProvider.fromEnv({ env: {} })),
+            Layer.fresh(TestConsole.layer),
+          ),
+        ),
+      );
+      expect(yield* fs.readFileString(`${baseDir}/service.env`)).toBe(input.expected);
+    }),
+  );
+
   it.effect("protect refuses root before creating any T3 directories", () =>
     Effect.gen(function* () {
       const fs = yield* FileSystem.FileSystem;
@@ -159,89 +195,3 @@ it.layer(Layer.mergeAll(NodeServices.layer, NetService.layer))("service commands
       }),
   );
 });
-
-it.effect("leaves a newer service unchanged during onboarding without prompting", () =>
-  Effect.gen(function* () {
-    const { service, installOptions } = makeTestService(newerServiceStatus);
-    const terminal = Terminal.make({
-      columns: Effect.succeed(80),
-      rows: Effect.succeed(24),
-      readInput: Effect.die("Onboarding must not prompt to replace a newer service."),
-      readLine: Effect.die("Onboarding must not prompt to replace a newer service."),
-      display: () => Effect.die("Onboarding must not prompt to replace a newer service."),
-    });
-
-    const ready = yield* offerServiceDuringOnboarding.pipe(
-      Effect.provideService(BootService.BootService, service),
-      Effect.provideService(Terminal.Terminal, terminal),
-      Effect.provide(NodeServices.layer),
-    );
-
-    expect(ready).toBe("skipped");
-    expect(installOptions).toEqual([]);
-  }),
-);
-
-const withTerminal = (isTTY: { readonly stdin: boolean; readonly stdout: boolean }) =>
-  Effect.acquireRelease(
-    Effect.sync(() =>
-      (
-        [
-          [process.stdin, isTTY.stdin],
-          [process.stdout, isTTY.stdout],
-        ] as const
-      ).map(([stream, value]) => {
-        const descriptor = Object.getOwnPropertyDescriptor(stream, "isTTY");
-        Object.defineProperty(stream, "isTTY", { configurable: true, value });
-        return { stream, descriptor };
-      }),
-    ),
-    (saved) =>
-      Effect.sync(() => {
-        for (const { stream, descriptor } of saved) {
-          if (descriptor === undefined) Reflect.deleteProperty(stream, "isTTY");
-          else Object.defineProperty(stream, "isTTY", descriptor);
-        }
-      }),
-  );
-
-it.effect.each([
-  { label: "stdin and stdout are", stdin: false, stdout: false },
-  { label: "stdin is", stdin: false, stdout: true },
-  { label: "stdout is", stdin: true, stdout: false },
-])("skips the onboarding service prompt when $label not a terminal", (isTTY) =>
-  Effect.gen(function* () {
-    yield* withTerminal(isTTY);
-    const { service, installOptions } = makeTestService({
-      ...status,
-      installed: false,
-      current: false,
-    });
-    const terminal = Terminal.make({
-      columns: Effect.succeed(80),
-      rows: Effect.succeed(24),
-      readInput: Effect.die("Onboarding must not prompt without a terminal."),
-      readLine: Effect.die("Onboarding must not prompt without a terminal."),
-      display: () => Effect.die("Onboarding must not prompt without a terminal."),
-    });
-
-    const ready = yield* offerServiceDuringOnboarding.pipe(
-      Effect.provideService(BootService.BootService, service),
-      Effect.provideService(Terminal.Terminal, terminal),
-      Effect.provide(NodeServices.layer),
-    );
-
-    expect(ready).toBe("skipped");
-    expect(installOptions).toEqual([]);
-  }),
-);
-
-// regression: #9602 diagnose incomplete headless server setup
-it.effect("keeps the manual-server fallback when background prerequisites fail", () =>
-  Effect.gen(function* () {
-    const ready = yield* recoverServiceOnboardingOffer(
-      Effect.fail(new BootService.BootServicePrerequisiteError({ problem: "linger-disabled" })),
-    );
-    expect(ready).toBe("skipped");
-  }),
-);
diff --git a/apps/server/src/cli/service.ts b/apps/server/src/cli/service.ts
index 42fcc6a2b..d786ed090 100644
--- a/apps/server/src/cli/service.ts
+++ b/apps/server/src/cli/service.ts
@@ -1,17 +1,19 @@
+import * as NodeUtil from "node:util";
+
 import * as HostProcess from "@t3tools/shared/HostProcess";
 import * as Console from "effect/Console";
 import * as Effect from "effect/Effect";
+import * as FileSystem from "effect/FileSystem";
 import * as Layer from "effect/Layer";
 import * as Path from "effect/Path";
-import * as Terminal from "effect/Terminal";
 import { Command, Flag, GlobalFlag, Prompt } from "effect/cli";
 import { FetchHttpClient } from "effect/http";
 
 import packageJson from "../../package.json" with { type: "json" };
 import * as BootService from "../cloud/bootService.ts";
 import * as ServiceProtection from "../cloud/serviceProtection.ts";
-import { compareExactServiceVersions } from "../cloud/serviceProtocol.ts";
-import type * as ServerConfig from "../config.ts";
+import { compareExactServiceVersions, SERVICE_ENV_FILE } from "../cloud/serviceProtocol.ts";
+import * as ServerConfig from "../config.ts";
 import * as ProcessRunner from "../processRunner.ts";
 import { projectLocationFlags, resolveCliAuthConfig } from "./config.ts";
 import { resolveEntryPath } from "./invocation.ts";
@@ -34,15 +36,72 @@ export type ServiceReconcileResult =
       readonly plan: BootService.BootServicePlan;
     };
 
-const reconcileService = Effect.fn("cli.service.reconcile")(function* (options?: {
+const SERVICE_ENV_KEY = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/u;
+
+/**
+ * Sets or removes (`undefined`) entries in `service.env` text and keeps every
+ * other line, including comments, as the user wrote it.
+ */
+export const upsertServiceEnv = (
+  contents: string,
+  entries: Readonly<Record<string, string | undefined>>,
+): string => {
+  const written = new Set<string>();
+  const lines = contents.split("\n").flatMap((line) => {
+    const key = SERVICE_ENV_KEY.exec(line)?.[1];
+    if (key === undefined || !Object.hasOwn(entries, key)) return [line];
+    const value = entries[key];
+    if (value === undefined || written.has(key)) return [];
+    written.add(key);
+    return [`${key}=${value}`];
+  });
+  while (lines.at(-1) === "") lines.pop();
+  for (const [key, value] of Object.entries(entries)) {
+    if (value !== undefined && !written.has(key)) lines.push(`${key}=${value}`);
+  }
+  return lines.length === 0 ? "" : `${lines.join("\n")}\n`;
+};
+
+/** `service.env` under `baseDir`, parsed as the service launcher parses it. */
+export const readServiceEnv = Effect.fn("cli.service.read_env")(function* (baseDir: string) {
+  const fs = yield* FileSystem.FileSystem;
+  const path = (yield* Path.Path).join(baseDir, SERVICE_ENV_FILE);
+  const contents = (yield* fs.exists(path)) ? yield* fs.readFileString(path) : "";
+  const entries = Object.entries(NodeUtil.parseEnv(contents)).flatMap(([key, value]) =>
+    value === undefined ? [] : [[key, value] as const],
+  );
+  return { path, contents, entries: Object.fromEntries(entries) };
+});
+
+export const writeServiceEnv = Effect.fn("cli.service.write_env")(function* (
+  baseDir: string,
+  entries: Readonly<Record<string, string | undefined>>,
+) {
+  const fs = yield* FileSystem.FileSystem;
+  const current = yield* readServiceEnv(baseDir);
+  const next = upsertServiceEnv(current.contents, entries);
+  if (next === current.contents) return;
+  yield* fs.makeDirectory(baseDir, { recursive: true });
+  yield* fs.writeFileString(current.path, next);
+});
+
+export const reconcileService = Effect.fn("cli.service.reconcile")(function* (options?: {
   readonly allowDowngrade?: boolean;
   readonly start?: boolean;
 }) {
+  const { baseDir } = yield* ServerConfig.ServerConfig;
   const service = yield* BootService.BootService;
   const status = yield* service.status;
   if (status.installed && status.current) {
     return { changed: false, status } satisfies ServiceReconcileResult;
   }
+  if (!status.installed) {
+    // A new service listens on this machine only, until `t3 up` opens the local network.
+    const { entries } = yield* readServiceEnv(baseDir);
+    if (entries.T3CODE_LAN === undefined && entries.T3CODE_HOST === undefined) {
+      yield* writeServiceEnv(baseDir, { T3CODE_LAN: "false" });
+    }
+  }
   if (
     status.installedVersion !== undefined &&
     options?.allowDowngrade !== true &&
@@ -61,7 +120,7 @@ const reconcileService = Effect.fn("cli.service.reconcile")(function* (options?:
   } satisfies ServiceReconcileResult;
 });
 
-function formatServiceChange(
+export function formatServiceChange(
   result: Extract<ServiceReconcileResult, { readonly changed: true }>,
 ): string {
   if (result.plan.handedOff === true) {
@@ -129,7 +188,7 @@ const runServiceCommand = Effect.fn("cli.service.run")(function* <A, E, R>(
 ) {
   const logLevel = yield* GlobalFlag.LogLevel;
   const config = yield* resolveCliAuthConfig(flags, logLevel);
-  return yield* run.pipe(Effect.provide(layer(config)));
+  return yield* run.pipe(Effect.provide(Layer.merge(layer(config), ServerConfig.layer(config))));
 });
 
 const serviceReconcileFlags = {
@@ -141,7 +200,9 @@ const serviceReconcileFlags = {
 };
 
 const serviceInstallCommand = Command.make("install", serviceReconcileFlags).pipe(
-  Command.withDescription("Install T3 Code as a background service for this user."),
+  Command.withDescription(
+    "Install T3 Code as a background service for this user. `t3 up` also chooses how your other devices reach it.",
+  ),
   Command.withHandler((flags) =>
     runServiceCommand(
       flags,
@@ -154,6 +215,9 @@ const serviceInstallCommand = Command.make("install", serviceReconcileFlags).pip
           return;
         }
         yield* Console.log(formatServiceChange(result));
+        if (!result.previouslyInstalled) {
+          yield* Console.log("Run `t3 up` to choose how your other devices reach it.");
+        }
       }),
     ),
   ),
@@ -353,96 +417,6 @@ const serviceProtectCommand = Command.make("protect", {
   ),
 );
 
-export type ServiceOnboardingOutcome = "ready" | "pending" | "skipped";
-
-export const offerServiceDuringOnboarding = Effect.gen(function* () {
-  const service = yield* BootService.BootService;
-  const status = yield* service.status;
-  const { supported, installed, current } = status;
-  if (!supported) {
-    return "skipped" as const;
-  }
-  if (installed && current) {
-    yield* Console.log("T3 Code is already set up to run in the background on this machine.");
-    return "ready" as const;
-  }
-  for (const problem of status.problems ?? []) {
-    yield* Console.warn(`[${problem}] ${BootService.formatBootServiceProblem(problem)}`);
-  }
-  if (
-    installed &&
-    status.installedVersion !== undefined &&
-    compareExactServiceVersions(status.installedVersion, packageJson.version) > 0
-  ) {
-    yield* Console.log(
-      `A newer t3@${status.installedVersion} background service is installed. Leaving it unchanged.`,
-    );
-    return "skipped" as const;
-  }
-  // Both streams must be terminals: with stdout redirected the prompt is
-  // invisible and the command would hang waiting on it.
-  if (!(process.stdin.isTTY && process.stdout.isTTY)) {
-    yield* Console.log(
-      "Not a terminal, so background setup was skipped. Run `t3 service install` to set it up.",
-    );
-    return "skipped" as const;
-  }
-  const platform = yield* HostProcess.Platform;
-  const wanted = yield* Prompt.run(
-    Prompt.Confirm({
-      message: installed
-        ? "The installed T3 Code service needs an update or repair. Update it now?"
-        : platform === "darwin"
-          ? "Run T3 Code in the background whenever you log in to this Mac? " +
-            "It stays reachable through T3 Connect while you are logged in."
-          : "Run T3 Code in the background whenever this machine boots? " +
-            "It stays reachable through T3 Connect even after you log out.",
-      initial: true,
-    }),
-  );
-  if (!wanted) {
-    return "skipped" as const;
-  }
-  const result = yield* reconcileService();
-  if (result.changed) {
-    yield* Console.log(
-      result.plan.handedOff === true
-        ? formatServiceChange(result)
-        : `Background service ${result.previouslyInstalled ? "updated" : "installed"}. Logs: ${result.plan.logPath}`,
-    );
-  }
-  return result.changed && result.plan.handedOff === true
-    ? ("pending" as const)
-    : ("ready" as const);
-});
-
-const reportServiceSetupFailure = (error: BootService.BootServiceError) =>
-  Console.warn(`Background setup did not finish: ${error.message}`).pipe(
-    Effect.as("skipped" as const),
-  );
-
-export const recoverServiceOnboardingOffer = <R>(
-  offer: Effect.Effect<
-    ServiceOnboardingOutcome,
-    BootService.BootServiceError | Terminal.QuitError,
-    R
-  >,
-) =>
-  offer.pipe(
-    Effect.catchTags({
-      QuitError: () => Effect.succeed("skipped" as const),
-      BootServiceUnsupportedError: (error) =>
-        Console.log(`Skipping background setup: ${error.message}`).pipe(
-          Effect.as("skipped" as const),
-        ),
-      BootServiceCommandError: reportServiceSetupFailure,
-      BootServiceInstallError: reportServiceSetupFailure,
-      BootServicePrerequisiteError: reportServiceSetupFailure,
-      BootServiceUpdatePendingError: reportServiceSetupFailure,
-      BootServiceDowngradeRefusedError: reportServiceSetupFailure,
-    }),
-  );
-
 export const serviceCommand = Command.make("service").pipe(
   Command.withDescription("Manage the T3 Code background service."),
   Command.withSubcommands([
diff --git a/apps/server/src/cli/up.test.ts b/apps/server/src/cli/up.test.ts
new file mode 100644
index 000000000..7b62cdaa4
--- /dev/null
+++ b/apps/server/src/cli/up.test.ts
@@ -0,0 +1,159 @@
+import * as NodeServices from "@effect/platform-node/NodeServices";
+import { expect, it } from "@effect/vitest";
+import * as HostProcess from "@t3tools/shared/HostProcess";
+import * as NetService from "@t3tools/shared/Net";
+import * as ConfigProvider from "effect/ConfigProvider";
+import * as Effect from "effect/Effect";
+import * as FileSystem from "effect/FileSystem";
+import * as Layer from "effect/Layer";
+import * as Option from "effect/Option";
+import * as TestConsole from "effect/testing/TestConsole";
+import { Command } from "effect/cli";
+import { afterEach, vi } from "vite-plus/test";
+
+import packageJson from "../../package.json" with { type: "json" };
+import * as BootService from "../cloud/bootService.ts";
+import { upsertServiceEnv } from "./service.ts";
+import { planRoutes, upCommand } from "./up.ts";
+
+const none = Option.none<boolean>();
+
+it.each([
+  {
+    label: "a new machine starts from T3 Connect and asks",
+    setup: { installed: false, connect: false, lan: false },
+    flags: { connect: none, lan: none },
+    expected: { routes: { connect: true, lan: false }, ask: ["connect", "lan"] },
+  },
+  {
+    label: "a build without T3 Connect never offers it",
+    setup: { installed: false, connect: null, lan: false },
+    flags: { connect: none, lan: none },
+    expected: { routes: { connect: false, lan: false }, ask: ["lan"] },
+  },
+  {
+    label: "a rerun starts from the current setup",
+    setup: { installed: true, connect: false, lan: true },
+    flags: { connect: none, lan: none },
+    expected: { routes: { connect: false, lan: true }, ask: ["connect", "lan"] },
+  },
+  {
+    label: "a route flag asks nothing and keeps the other route",
+    setup: { installed: true, connect: true, lan: true },
+    flags: { connect: none, lan: Option.some(false) },
+    expected: { routes: { connect: true, lan: false }, ask: [] },
+  },
+])("$label", ({ setup, flags, expected }) => {
+  expect(planRoutes(setup, flags)).toEqual(expected);
+});
+
+const SERVICE = {
+  supported: true,
+  installed: true,
+  current: true,
+  unitPath: "/home/me/.config/systemd/user/t3code.service",
+  logPath: "/home/me/.t3/userdata/logs/boot-service.log",
+} as const;
+
+it.layer(Layer.mergeAll(NodeServices.layer, NetService.layer))("t3 up", (it) => {
+  afterEach(() => vi.restoreAllMocks());
+
+  it.effect.each([
+    {
+      label: "nothing changed",
+      installed: true,
+      env: "T3CODE_LAN=false\n",
+      args: ["--no-lan"],
+      installs: 0,
+      restarts: 0,
+      lan: "false",
+    },
+    {
+      label: "the local network opens",
+      installed: true,
+      env: "T3CODE_LAN=false\n",
+      args: ["--lan"],
+      installs: 0,
+      restarts: 1,
+      lan: "true",
+    },
+    {
+      label: "a new service starts with its settings",
+      installed: false,
+      env: "",
+      args: ["--lan"],
+      installs: 1,
+      restarts: 0,
+      lan: "true",
+    },
+    {
+      label: "the old default is kept",
+      installed: true,
+      env: "",
+      args: ["--yes"],
+      installs: 0,
+      restarts: 0,
+      lan: "true",
+    },
+  ])("restarts the service only when it must: $label", (input) =>
+    Effect.gen(function* () {
+      const fs = yield* FileSystem.FileSystem;
+      const baseDir = yield* fs.makeTempDirectoryScoped({ prefix: "t3-up-test-" });
+      yield* fs.writeFileString(`${baseDir}/service.env`, input.env);
+      let installs = 0;
+      let restarts = 0;
+      const status = { ...SERVICE, installed: input.installed, current: input.installed };
+      vi.spyOn(BootService, "layer").mockReturnValue(
+        Layer.succeed(
+          BootService.BootService,
+          BootService.BootService.of({
+            status: Effect.succeed(status),
+            withStopped: (operation) => operation,
+            restart: Effect.sync(() => {
+              restarts++;
+              return "restarted" as const;
+            }),
+            install: () =>
+              Effect.sync(() => {
+                installs++;
+                return {
+                  program: ["t3"],
+                  baseDir,
+                  unitPath: status.unitPath,
+                  logPath: status.logPath,
+                };
+              }),
+            uninstall: Effect.succeed(false),
+          }),
+        ),
+      );
+
+      yield* Command.runWith(upCommand, { version: packageJson.version })([
+        "--base-dir",
+        baseDir,
+        ...input.args,
+      ]).pipe(
+        Effect.provideService(HostProcess.Environment, {}),
+        Effect.provide(
+          Layer.mergeAll(
+            ConfigProvider.layer(ConfigProvider.fromEnv({ env: {} })),
+            Layer.fresh(TestConsole.layer),
+          ),
+        ),
+      );
+      expect({ installs, restarts }).toEqual({
+        installs: input.installs,
+        restarts: input.restarts,
+      });
+      expect(yield* fs.readFileString(`${baseDir}/service.env`)).toBe(`T3CODE_LAN=${input.lan}\n`);
+    }),
+  );
+});
+
+it("rewrites only the named service.env keys and keeps the user's lines", () => {
+  const before = ["# my settings", "T3CODE_PORT=4000", "export T3CODE_LAN=0", "T3CODE_LAN=1", ""];
+  expect(upsertServiceEnv(before.join("\n"), { T3CODE_LAN: "true", T3CODE_HOST: undefined })).toBe(
+    ["# my settings", "T3CODE_PORT=4000", "T3CODE_LAN=true", ""].join("\n"),
+  );
+  expect(upsertServiceEnv("", { T3CODE_LAN: "false" })).toBe("T3CODE_LAN=false\n");
+});
diff --git a/apps/server/src/cli/up.ts b/apps/server/src/cli/up.ts
new file mode 100644
index 000000000..4e07ca031
--- /dev/null
+++ b/apps/server/src/cli/up.ts
@@ -0,0 +1,330 @@
+import * as Config from "effect/Config";
+import * as ConfigProvider from "effect/ConfigProvider";
+import * as Console from "effect/Console";
+import * as Effect from "effect/Effect";
+import * as Layer from "effect/Layer";
+import * as Option from "effect/Option";
+import { Command, Flag, GlobalFlag, Prompt } from "effect/cli";
+import * as CliError from "effect/cli/CliError";
+
+import packageJson from "../../package.json" with { type: "json" };
+import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
+import * as BootService from "../cloud/bootService.ts";
+import * as CliState from "../cloud/CliState.ts";
+import { hasCloudPublicConfig } from "../cloud/publicConfig.ts";
+import { compareExactServiceVersions } from "../cloud/serviceProtocol.ts";
+import * as ServerConfig from "../config.ts";
+import { projectLocationFlags, resolveCliAuthConfig } from "./config.ts";
+import {
+  connectSubcommands,
+  disconnectCloud,
+  headlessFlag,
+  linkEnvironmentForConnect,
+  runCloudCommand,
+  waitForReachability,
+} from "./connect.ts";
+import { resolveCliCommand } from "./invocation.ts";
+import * as CliService from "./service.ts";
+
+type Route = "connect" | "lan";
+type Routes = Readonly<Record<Route, boolean>>;
+
+/** How other devices reach this machine now. */
+interface Setup {
+  readonly service: BootService.BootServiceStatus;
+  /** Null in builds without T3 Connect. */
+  readonly connect: boolean | null;
+  readonly lan: boolean;
+  /** An installed service with no T3CODE_LAN keeps the old default: on. */
+  readonly lanFromOldDefault: boolean;
+  readonly host: string | undefined;
+}
+
+const readSetup = Effect.fn("cli.up.read_setup")(function* () {
+  const { baseDir } = yield* ServerConfig.ServerConfig;
+  const service = yield* (yield* BootService.BootService).status;
+  const { entries } = yield* CliService.readServiceEnv(baseDir);
+  // Parsed as the server parses it.
+  const lan = yield* Config.Boolean("T3CODE_LAN")
+    .pipe(Config.option)
+    .parse(ConfigProvider.fromEnv({ env: entries }));
+  const connect = hasCloudPublicConfig
+    ? (yield* CliState.readCliDesiredCloudLink) &&
+      (yield* CliState.readCliDesiredLinkMode) === "managed"
+    : null;
+  return {
+    service,
+    connect,
+    lan: Option.getOrElse(lan, () => service.installed),
+    lanFromOldDefault: Option.isNone(lan) && service.installed,
+    host: entries.T3CODE_HOST,
+  } satisfies Setup;
+});
+
+/**
+ * The routes `t3 up` starts from. With no route flag it asks about every
+ * route; any route flag means it asks nothing and keeps the routes not named.
+ * A machine with no service yet starts from T3 Connect.
+ */
+export const planRoutes = (
+  setup: { readonly installed: boolean; readonly connect: boolean | null; readonly lan: boolean },
+  flags: { readonly connect: Option.Option<boolean>; readonly lan: Option.Option<boolean> },
+) => {
+  const keep = {
+    connect: setup.connect === true || (!setup.installed && setup.connect !== null),
+    lan: setup.lan,
+  };
+  const ask = Option.isNone(flags.connect) && Option.isNone(flags.lan);
+  return {
+    routes: {
+      connect: Option.getOrElse(flags.connect, () => keep.connect),
+      lan: Option.getOrElse(flags.lan, () => keep.lan),
+    } satisfies Routes,
+    ask: ask
+      ? (["connect", "lan"] as const).filter((r) => r !== "connect" || setup.connect !== null)
+      : [],
+  };
+};
+
+/** A running service reads T3CODE_LAN and its T3 Connect link only when it starts. */
+const needsRestart = (before: Routes, after: Routes) =>
+  after.lan !== before.lan || (after.connect && !before.connect);
+
+const CHOICES = {
+  connect: {
+    title: "T3 Connect",
+    description: "Sign in with your T3 account on each device. Works from anywhere.",
+  },
+  lan: {
+    title: "Local network",
+    description:
+      "Devices on your Wi-Fi, wired network, or tailnet connect directly. Anyone on them can reach the port, and a pairing code is the only lock.",
+  },
+} satisfies Record<Route, { readonly title: string; readonly description: string }>;
+
+const formatSetup = (setup: Setup) => {
+  const { service } = setup;
+  const rows: ReadonlyArray<readonly [string, string]> = [
+    [
+      "Background service",
+      !service.supported
+        ? "not available on this machine"
+        : service.installed
+          ? `installed · t3@${service.installedVersion ?? packageJson.version}`
+          : "not installed",
+    ],
+    ...(setup.connect === null ? [] : [["T3 Connect", setup.connect ? "on" : "off"] as const]),
+    [
+      "Local network",
+      setup.host !== undefined
+        ? `decided by T3CODE_HOST=${setup.host} in service.env`
+        : setup.lanFromOldDefault
+          ? "on, the old default. Turn it off with `t3 up --no-lan`."
+          : setup.lan
+            ? "on"
+            : "off",
+    ],
+  ];
+  return rows.map(([label, value]) => `  ${label.padEnd(20)}${value}`).join("\n");
+};
+
+const formatNextSteps = (routes: Routes) =>
+  [
+    ...(routes.connect
+      ? ["On your phone or another computer, sign in to T3 Connect with the same account."]
+      : []),
+    ...(routes.lan
+      ? ["On a device on this network, add this machine with a code from `t3 pair`."]
+      : []),
+    ...(routes.connect || routes.lan
+      ? []
+      : ["No other device can reach this machine. Run `t3` to use T3 Code here."]),
+    "Change this with `t3 up`. See it with `t3 status`.",
+  ].join("\n");
+
+const interactiveTerminal = () => Boolean(process.stdin.isTTY && process.stdout.isTTY);
+
+const setUp = Effect.fn("cli.up")(function* (flags: {
+  readonly connect: Option.Option<boolean>;
+  readonly lan: Option.Option<boolean>;
+  readonly yes: boolean;
+  readonly headless: boolean;
+}) {
+  const { baseDir } = yield* ServerConfig.ServerConfig;
+  const service = yield* BootService.BootService;
+  const before = yield* readSetup();
+  if (before.connect === null && Option.getOrElse(flags.connect, () => false)) {
+    return yield* new CliError.UserError({
+      cause: "connect",
+      userMessage: "T3 Connect is unavailable in this build.",
+    });
+  }
+
+  const current = { connect: before.connect === true, lan: before.lan };
+  const plan = planRoutes({ ...before, installed: before.service.installed }, flags);
+  const interactive = !flags.yes && interactiveTerminal();
+  let routes = plan.routes;
+  if (plan.ask.length > 0 && interactive) {
+    if (before.service.installed) yield* Console.log(`Current setup\n${formatSetup(before)}\n`);
+    const picked = yield* Prompt.run(
+      Prompt.MultiSelect({
+        message: "How can your other devices reach this machine?",
+        choices: plan.ask.map((route) => ({
+          ...CHOICES[route],
+          value: route,
+          selected: plan.routes[route],
+        })),
+      }),
+    ).pipe(Effect.catchTags({ QuitError: () => Effect.succeed(null) }));
+    if (picked === null) return yield* Console.log("Nothing changed.");
+    routes = { connect: picked.includes("connect"), lan: picked.includes("lan") };
+  } else if (plan.ask.length > 0 && !flags.yes && !before.service.installed) {
+    return yield* new CliError.UserError({
+      cause: "routes",
+      userMessage: `Choose how your other devices reach this machine: ${
+        before.connect === null ? "t3 up --lan" : "t3 up --connect, t3 up --lan, or both"
+      }. --yes takes the default.`,
+    });
+  }
+  if (!before.service.installed && !routes.connect && !routes.lan) {
+    return yield* Console.log(formatNextSteps(routes));
+  }
+
+  if (routes.connect && !current.connect) {
+    yield* Console.log("T3 Connect");
+    const linked = yield* linkEnvironmentForConnect({
+      headless: flags.headless,
+      installRelayClient: true,
+    });
+    if (linked === null) return;
+    yield* Console.log(`✓ Signed in${linked.identity ? ` as ${linked.identity}` : ""}\n`);
+  }
+  if (!routes.connect && current.connect) {
+    yield* disconnectCloud({ clearAuthorization: false });
+  }
+  yield* CliService.writeServiceEnv(baseDir, { T3CODE_LAN: String(routes.lan) });
+  if (before.host !== undefined) {
+    yield* Console.warn(
+      `service.env sets T3CODE_HOST=${before.host}, which decides where T3 Code listens. Remove it to use the local network choice.`,
+    );
+  }
+
+  const printServeCommand = Effect.fn(function* (reason: string) {
+    const serve = yield* resolveCliCommand("serve");
+    yield* Console.log(
+      `${reason} Run this and keep the terminal open:\n  ${serve}${routes.lan ? " --lan" : ""}\n`,
+    );
+  });
+  const { installedVersion } = before.service;
+  const newer =
+    installedVersion !== undefined &&
+    compareExactServiceVersions(installedVersion, packageJson.version) > 0;
+  let started = false;
+  if (!before.service.supported) {
+    yield* printServeCommand("This machine cannot run T3 Code in the background.");
+  } else {
+    if (newer) {
+      yield* Console.log(
+        `A newer t3@${installedVersion} background service is installed, so it keeps that version.`,
+      );
+    }
+    const result = newer
+      ? ({ changed: false } as const)
+      : yield* CliService.reconcileService().pipe(
+          Effect.catchTags({
+            BootServicePrerequisiteError: (error) => Effect.succeed({ failed: error.message }),
+            BootServiceUnsupportedError: (error) => Effect.succeed({ failed: error.message }),
+          }),
+        );
+    if ("failed" in result) {
+      yield* printServeCommand(`Background setup did not finish: ${result.failed}`);
+    } else if (result.changed) {
+      yield* Console.log(CliService.formatServiceChange(result));
+      started = true;
+    } else if (needsRestart(current, routes)) {
+      const restart =
+        !interactive ||
+        (yield* Prompt.run(
+          Prompt.Confirm({
+            message: "Restart T3 Code to apply this? Running agent turns stop.",
+            initial: true,
+          }),
+        ).pipe(Effect.catchTags({ QuitError: () => Effect.succeed(false) })));
+      if (!restart) {
+        yield* Console.log("Run `t3 service restart` to apply it.");
+      } else {
+        const outcome = yield* service.restart;
+        yield* Console.log(
+          outcome === "queued"
+            ? "Restart queued. This session runs inside the service and disconnects when it goes down."
+            : "Restarted the T3 Code service.",
+        );
+        started = outcome === "restarted";
+      }
+    }
+  }
+  if (started && routes.connect && !current.connect) yield* waitForReachability();
+
+  yield* Console.log(
+    `\nThis machine\n${formatSetup(yield* readSetup())}\n\n${formatNextSteps(routes)}`,
+  );
+});
+
+export const upCommand = Command.make("up", {
+  ...projectLocationFlags,
+  connect: Flag.Boolean("connect").pipe(
+    Flag.withDescription(
+      "Reach this machine through T3 Connect, signed in with your T3 account. --no-connect turns it off.",
+    ),
+    Flag.optional,
+  ),
+  lan: Flag.Boolean("lan").pipe(
+    Flag.withDescription(
+      "Let devices on your local network and tailnet connect directly with a pairing code. --no-lan turns it off.",
+    ),
+    Flag.optional,
+  ),
+  yes: Flag.Boolean("yes").pipe(
+    Flag.withDescription("Ask nothing. A new machine gets T3 Connect; otherwise keep what is set."),
+    Flag.withDefault(false),
+  ),
+  headless: headlessFlag,
+}).pipe(
+  Command.withDescription(
+    "Set up this machine so your other devices can use it, through T3 Connect or your local network. Runs T3 Code in the background.",
+  ),
+  Command.withHandler((flags) => runCloudCommand(flags, setUp(flags), { quietLogs: true })),
+);
+
+export const connectCommand = Command.make("connect", {
+  ...projectLocationFlags,
+  headless: headlessFlag,
+}).pipe(
+  Command.withDescription("Set up T3 Connect for this machine. Same as `t3 up --connect`."),
+  Command.withHandler((flags) =>
+    runCloudCommand(
+      flags,
+      setUp({ ...flags, connect: Option.some(true), lan: Option.none(), yes: false }),
+      { quietLogs: true },
+    ),
+  ),
+  Command.withSubcommands(connectSubcommands),
+);
+
+export const statusCommand = Command.make("status", projectLocationFlags).pipe(
+  Command.withDescription("Show how your other devices can reach this machine."),
+  Command.withHandler(
+    Effect.fn("cli.status")(function* (flags) {
+      const config = yield* resolveCliAuthConfig(flags, yield* GlobalFlag.LogLevel);
+      // Only what readSetup reads: no database, unlike the T3 Connect commands.
+      const setup = yield* readSetup().pipe(
+        Effect.provide(
+          Layer.merge(CliService.layer(config), ServerSecretStore.layer).pipe(
+            Layer.provideMerge(ServerConfig.layer(config)),
+          ),
+        ),
+      );
+      yield* Console.log(`This machine\n${formatSetup(setup)}\n\nChange this with \`t3 up\`.`);
+    }),
+  ),
+);
diff --git a/docs/user/background-service.md b/docs/user/background-service.md
index 566f7ab9d..c36527b2c 100644
--- a/docs/user/background-service.md
+++ b/docs/user/background-service.md
@@ -8,13 +8,15 @@ to keep a terminal open.
 Install the `t3` CLI first ([Install T3 Code](./install.md#command-line)), then
 run these commands on the machine that will host T3 Code:
 
-| Task                            | Command                |
-| ------------------------------- | ---------------------- |
-| Install and start               | `t3 service install`   |
-| Inspect status and log location | `t3 service status`    |
-| Move to a newer release         | `t3 update`            |
-| Restart                         | `t3 service restart`   |
-| Stop and remove from startup    | `t3 service uninstall` |
+| Task                                  | Command                |
+| ------------------------------------- | ---------------------- |
+| Set up access from your other devices | `t3 up`                |
+| See how your other devices reach it   | `t3 status`            |
+| Install and start                     | `t3 service install`   |
+| Inspect status and log location       | `t3 service status`    |
+| Move to a newer release               | `t3 update`            |
+| Restart                               | `t3 service restart`   |
+| Stop and remove from startup          | `t3 service uninstall` |
 
 Uninstalling the service leaves your projects, threads, and settings intact.
 Running `t3 service install` again repairs a service that `t3 service status`
@@ -42,13 +44,18 @@ under T3 home. Pass `--yes` from a script.
 
 ## Local network access
 
-The service listens on your local network and Tailscale addresses, so the
-desktop and mobile apps on the same network connect directly instead of through
-T3 Connect. The hosted web app at app.t3.codes stays on T3 Connect, because
-browsers block plain HTTP from an HTTPS page. The service does not answer on
-public addresses, and every device still needs to pair or sign in. To keep the service reachable from this machine only, set
-`T3CODE_HOST=127.0.0.1` in `service.env` (below). Any `T3CODE_HOST` value
-replaces this default.
+A new service answers only on this machine. Other devices reach it through
+T3 Connect, or directly once you choose the local network in `t3 up` (or run
+`t3 up --lan`, which sets `T3CODE_LAN=true` in `service.env`). It then listens on
+your local network and Tailscale addresses, so the desktop and mobile apps on
+the same network connect directly instead of through T3 Connect. It still does
+not answer on public addresses. Anyone on the same network can reach the port,
+so a pairing code is all that keeps them out. The hosted web app at app.t3.codes
+stays on T3 Connect, because browsers block plain HTTP from an HTTPS page.
+
+A service installed before `T3CODE_LAN` existed keeps listening on the local
+network. `t3 status` says so, and `t3 up --no-lan` turns it off. Any
+`T3CODE_HOST` value replaces this setting.
 
 ## Configure the service environment
 
@@ -91,7 +98,7 @@ enabled, or keep `t3 serve` running in a terminal. Minimize the desktop app rath
 than closing its last window, which stops its local server. Linking T3 Connect
 does not configure automatic startup at Windows sign-in.
 
-T3 Connect can offer service installation during setup, but the two are managed
+`t3 up` installs the service when you set up T3 Connect, but the two are managed
 separately. Signing out of T3 Connect does not stop or uninstall the service.
 
 ## Keep the server responsive when agents use all memory
diff --git a/docs/user/faq.md b/docs/user/faq.md
index 62a5e1a84..6f4a02e48 100644
--- a/docs/user/faq.md
+++ b/docs/user/faq.md
@@ -13,7 +13,7 @@ Bring your own: Claude Code, Codex, Cursor, Grok Build, OpenCode, Google Antigra
 We were inspired by the Codex desktop app, Conductor, Claude Desktop, and Cursor Glass, but none met our bar. What you get:
 
 - Bring your own sub. Claude, Codex, and whatever else you already have installed.
-- Best in class remote. Run `npx t3 connect` on any box and drive it from anywhere.
+- Best in class remote. Run `npx t3 up` on any box and drive it from anywhere.
 - Best in class mobile app.
 - Truly 100% open source. If we go the wrong direction, fork it.
 
@@ -37,7 +37,7 @@ T3 Code drives Claude through Anthropic's Agent SDK. I confirmed it's a real bug
 
 ## How do I use T3 Code remotely?
 
-Your agents run wherever T3 Code runs: your desktop, a server, a VPS. You connect to it from anywhere. I do this constantly. Less than 5% of my prompts run on my laptop. Run `npx t3 connect` on that machine and you get really good remote support. T3 Connect is the easy path. LAN pairing and Tailscale work too, and [app.t3.codes](https://app.t3.codes) is the web client. [Remote access](./remote-access.md)
+Your agents run wherever T3 Code runs: your desktop, a server, a VPS. You connect to it from anywhere. I do this constantly. Less than 5% of my prompts run on my laptop. Run `npx t3 up` on that machine and you get really good remote support. T3 Connect is the easy path. LAN pairing and Tailscale work too, and [app.t3.codes](https://app.t3.codes) is the web client. [Remote access](./remote-access.md)
 
 ## How do I use T3 Code on my phone?
 
diff --git a/docs/user/install.md b/docs/user/install.md
index 1e1693d0b..3f44f5b59 100644
--- a/docs/user/install.md
+++ b/docs/user/install.md
@@ -29,6 +29,7 @@ line to add. Set `T3CODE_CHANNEL=nightly` to install the nightly train, or
 | ------------------------------------------------ | ----------------------------------------------------------------------- |
 | Start the server and open the web app            | `t3`                                                                    |
 | Start the server without a browser               | `t3 serve`                                                              |
+| Use it from your other devices                   | `t3 up` ([details](./remote-access.md))                                 |
 | Keep it running in the background (macOS, Linux) | `t3 service install` ([details](./background-service.md))               |
 | Move to the newest release                       | `t3 update`                                                             |
 | Reclaim database space                           | `t3 doctor` ([details](./background-service.md#reclaim-database-space)) |
diff --git a/docs/user/remote-access.md b/docs/user/remote-access.md
index e78992b69..ad547ca6a 100644
--- a/docs/user/remote-access.md
+++ b/docs/user/remote-access.md
@@ -12,17 +12,20 @@ Sharing & access**, sign in, and enable **T3 Connect** for that environment.
 For a command-line host, run:
 
 ```bash
-t3 connect
+t3 up
 ```
 
-Follow the sign-in instructions. On Linux and macOS, setup offers a
-[background service](./background-service.md); if you decline it, start the
-server with `t3 serve`.
+It asks how your other devices reach the machine: T3 Connect, the local network,
+or both. Choose T3 Connect and follow the sign-in instructions. On Linux and
+macOS, it then runs T3 Code as a [background service](./background-service.md).
+`t3 connect` is the same as `t3 up --connect`. Run `t3 up` again to change your
+choice, and `t3 status` to see it.
 
-The background service is not available on Windows. Keep the desktop app running
-with its local environment enabled, or keep `t3 serve` running in a terminal.
-Closing the desktop app's last window stops its local server. Saving your
-sign-in alone does not start a server or make the machine reachable.
+The background service is not available on Windows, so there `t3 up` prints the
+`t3 serve` command to keep running in a terminal. You can also keep the desktop
+app running with its local environment enabled. Closing the desktop app's last
+window stops its local server. Saving your sign-in alone does not start a server
+or make the machine reachable.
 
 On your other device, sign in to the same T3 Connect account and choose the
 environment. On the app.t3.codes home page with no computer added yet, signing
@@ -56,13 +59,16 @@ On a desktop host, open **Settings → Sharing & access**, enable **Network acce
 then create a pairing link using an address the other device can reach. Changing
 network access restarts the desktop app. You can turn it off in the same place.
 
-For a command-line host, replace `<private-ip>` with the host's LAN or tailnet
-address:
+For a command-line host, choose the local network in `t3 up`, or run:
 
 ```bash
-t3 serve --host <private-ip>
+t3 up --lan
 ```
 
+For a server in a terminal, run `t3 serve --lan`. Either way, T3 Code then
+accepts connections from your local network and tailnet, so a pairing code is
+all that keeps other devices on them out.
+
 If a server is already running, generate a fresh link without restarting it:
 
 ```bash
@@ -105,8 +111,9 @@ machine's current LAN and Tailscale addresses and adds them as routes, so
 pairing once through T3 Connect is enough to use the LAN at home. When the
 machine's LAN address changes, for example after it joins another Wi-Fi network,
 the learned route follows it. The machine must allow network access for its LAN
-address to be learned. The [background service](./background-service.md#local-network-access)
-allows it on private networks by default. You can reorder a learned route, but not remove it; it
+address to be learned: **Network access** in the desktop app, or the
+[local network](./background-service.md#local-network-access) choice in `t3 up`.
+You can reorder a learned route, but not remove it; it
 goes away with the route it was learned through, or when the machine stops
 reporting that address.
 
diff --git a/scripts/install.ps1 b/scripts/install.ps1
index 60a70fefc..fe452674c 100644
--- a/scripts/install.ps1
+++ b/scripts/install.ps1
@@ -230,5 +230,5 @@ if ($interactive) { [Console]::Error.Write("`r$esc[2K") }
 if (($env:PATH -split ";") -notcontains $binDir) {
   Write-Host "  Add $binDir to your PATH, then run ${bold}t3$reset.`n"
 } else {
-  Write-Host "  Run ${bold}t3$reset to get started.`n"
+  Write-Host "  Run ${bold}t3$reset to use T3 Code here, or ${bold}t3 up$reset to use it from your other devices.`n"
 }
diff --git a/scripts/install.sh b/scripts/install.sh
index 8f6177935..4ea200589 100755
--- a/scripts/install.sh
+++ b/scripts/install.sh
@@ -238,6 +238,6 @@ grep -qxF "$launcher" "$launchers" 2>/dev/null || printf '%s\n' "$launcher" >> "
 if "$interactive"; then printf '\r\033[2K' >&2; fi
 printf '  %sInstalled T3 Code %s%s\n\n' "$green" "$version" "$reset" >&2
 case ":${PATH}:" in
-  *":${bin_dir}:"*) printf '  Run %st3%s to get started.\n\n' "$bold" "$reset" ;;
+  *":${bin_dir}:"*) printf '  Run %st3%s to use T3 Code here, or %st3 up%s to use it from your other devices.\n\n' "$bold" "$reset" "$bold" "$reset" ;;
   *) printf '  Add %s to your PATH, then run %st3%s.\n\n' "$bin_dir" "$bold" "$reset" ;;
 esac
```

# Confirmed findings

[0] apps/server/src/cli/config.ts:426 T3CODE_LAN=true in service.env is inherited by servers that agents start inside the service
After `t3 up --lan`, service.env contains T3CODE_LAN=true. The launcher merges service.env into the server's environment: serviceLauncher.ts readServiceEnvironment does `environment[name] = value` for every parsed key except PATH/T3CODE_HOME/T3_BOOT_SERVICE_UNIT/launcher context. Provider processes inherit that environment. Only terminal/Manager.ts strips T3CODE_*, and scripts/dev-runner.ts spreads the base env through. Before this PR, the default private-network listen needed `resolveServiceLauncherMode`, which deliberately ignores an inherited context: serviceLauncherClient.ts says `// IPC channels are not inherited; without one, launcher context belongs to an ancestor.` Now `const lan = resolveOptionPrecedence(normalizedFlags.lan, Option.fromUndefinedOr(env.lan));` with `Option.isSome(lan) ? lan.value : ...` skips that check. So `t3 serve` or a `vp run dev` backend (T3CODE_MODE=web) started by an agent in the service binds 0.0.0.0 on private networks, although only the service was opted in.

[1] apps/server/src/cli/service.ts:50 upsertServiceEnv rewrites T3CODE_LAN-looking lines inside quoted multiline values
upsertServiceEnv splits on "\n" and matches each line with SERVICE_ENV_KEY. It does not track quotes. node:util parseEnv (used by the launcher and by readServiceEnv) accepts multiline double-quoted values: on v25.6.0, parseEnv('A="x\nT3CODE_LAN=keep\ny"\nB=1') gives {A:'x\nT3CODE_LAN=keep\ny', B:'1'}. Running `t3 up --lan` on such a file runs `writeServiceEnv(baseDir, { T3CODE_LAN: "true" })`. That line becomes `T3CODE_LAN=true` (`return [`${key}=${value}`];`), which corrupts A's value. `written` then contains T3CODE_LAN, so no real top-level T3CODE_LAN is appended, and the setting is silently not applied.

[2] apps/server/src/cli/service.ts:98 A service installed for a different T3 home counts as installed, so T3CODE_LAN=false is never written
bootService.ts status returns `installed: true` whenever the single per-user unit file exists, whatever its installedBaseDir. restart and withStopped compare `path.resolve(installedBaseDir) !== path.resolve(input.baseDir)`, but reconcileService only checks `if (!status.installed) { ... writeServiceEnv(baseDir, { T3CODE_LAN: "false" }) }`. With the unit serving home A, `t3 service install --base-dir B` reports installed=true, current=false (the rendered unit differs), skips the write, and install() repoints the unit to B. B's server has no T3CODE_LAN, falls back to launcher-managed, and listens on 0.0.0.0. In up.ts readSetup, `lan: Option.getOrElse(lan, () => service.installed)` and `lanFromOldDefault` also call B 'on, the old default', and `t3 up` writes T3CODE_LAN=true for it by default.

[3] apps/server/src/cli/service.ts:101 Empty T3CODE_HOST= or T3CODE_LAN= in service.env skips the new-service T3CODE_LAN=false default, so the service listens on 0.0.0.0
Trigger: service.env contains `T3CODE_HOST=` (or `T3CODE_LAN=`) with an empty value, and the user runs `t3 service install` for a new service. readServiceEnv uses raw NodeUtil.parseEnv, so the entry is "" and `if (entries.T3CODE_LAN === undefined && entries.T3CODE_HOST === undefined)` is false, and T3CODE_LAN=false is not written. The launcher exports the empty value, and the server reads it with Config.String/Config.Boolean via ConfigProvider.fromEnv, which treats "" as missing (`return value === "" && !preserveEmptyStrings ? undefined : value`). So explicitHost and lan are both None, and privateNetworkOnly falls back to `resolveServiceLauncherMode().managed`, which is true. The new service binds 0.0.0.0, against the new default that a new service answers only on this machine. readSetup also reports 'decided by T3CODE_HOST= in service.env', and t3 up warns about a host that is not actually set.

[4] apps/server/src/cli/up.test.ts:80 up flow test depends on ambient T3 Connect env (hasCloudPublicConfig) and enters the Connect sign-in flow when it is set
hasCloudPublicConfig is computed at module load from process.env.T3CODE_RELAY_URL / T3CODE_CLERK_PUBLISHABLE_KEY / T3CODE_CLERK_CLI_OAUTH_CLIENT_ID. The test setup (managedServiceEnv.setup.ts) clears only T3CODE_HOME and the launcher variables, and up.ts does not take makeCli's cloudEnabled override. With those variables set, readSetup returns connect=false instead of null, and planRoutes gives `connect: setup.connect === true || (!setup.installed && setup.connect !== null)` = true for the 'a new service starts with its settings' case. setUp then calls linkEnvironmentForConnect, which installs cloudflared and starts OAuth, so the test fails or hangs. scripts/dev-runner.ts does `Object.assign(process.env, loadRepoEnv())`, so agents running inside a dev server configured with these values would likely inherit them. Confirm by running that case with the three variables exported.

[5] apps/server/src/cli/up.ts:51 `t3 connect` / `t3 up --connect` no longer recovers a revoked T3 Connect link
Trigger: the relay rejected the environment credential, so CloudLink.markLinkRevoked set CLOUD_LINK_REVOKED while the desired-link secret stays set to managed. readSetup computes `connect = (yield* CliState.readCliDesiredCloudLink) && (yield* CliState.readCliDesiredLinkMode) === "managed"`, which is true, so `current.connect` is true. In setUp, `if (routes.connect && !current.connect)` is false, so linkEnvironmentForConnect is skipped, and with it `if (yield* CliState.dropRevokedCloudLink)`. needsRestart(current, routes) is also false, so nothing restarts. The command prints Connect "on" while the link stays revoked and the machine stays unreachable. Before this PR, `t3 connect` always called linkEnvironmentForConnect, which cleared the revoked link so the next start relinked.

[6] apps/server/src/cli/up.ts:74 `t3 up --lan` (or --no-lan) on a new machine also enables T3 Connect
Trigger: a cloud-enabled build (hasCloudPublicConfig) with no installed service and no desired link, running `t3 up --lan` or `t3 up --no-lan`. planRoutes sets `keep.connect = setup.connect === true || (!setup.installed && setup.connect !== null)`, which is true, and `connect: Option.getOrElse(flags.connect, () => keep.connect)` makes routes.connect true even though only a LAN flag was given. setUp then runs `linkEnvironmentForConnect({ headless, installRelayClient: true })`: it downloads cloudflared without asking and starts OAuth. The intended result was LAN only. This contradicts the docstring ("any route flag means it asks nothing and keeps the routes not named") and the docs, which present `t3 up --lan` as the LAN-only command. up.test.ts misses it because it runs without cloud config (connect is null there).

[7] apps/server/src/cli/up.ts:74 `t3 up --lan` on a new machine also turns on T3 Connect
Trigger: a build with T3 Connect (hasCloudPublicConfig), no service installed, no Connect link, running `t3 up --lan` or `t3 up --no-lan`. planRoutes fills the unnamed route with `connect: setup.connect === true || (!setup.installed && setup.connect !== null)`, which is true. So `routes.connect` = `Option.getOrElse(flags.connect, () => keep.connect)` = true, and setUp runs `linkEnvironmentForConnect({ headless, installRelayClient: true })`. That downloads the relay client and starts sign-in, though the user asked for the local network only. The command's own error message offers `t3 up --connect, t3 up --lan, or both` as different choices, and the docs say `t3 up --lan` sets T3CODE_LAN=true. The flow test only covers --lan on a new machine in a test build with no T3 Connect, where connect is null.

[8] apps/server/src/cli/up.ts:91 Changing the LAN choice restarts the service even when T3CODE_HOST makes it irrelevant
Trigger: an installed service whose service.env sets T3CODE_HOST, then `t3 up --lan` or `--no-lan` that changes the value. `needsRestart = (before, after) => after.lan !== before.lan || ...` never looks at `before.host`. In config.ts, `privateNetworkOnly = Option.isNone(explicitHost) && ...` means T3CODE_HOST wins and T3CODE_LAN has no effect. Yet setUp prompts to restart with 'Running agent turns stop.', and without a terminal it calls `service.restart` without asking. Agent turns are interrupted for a change that cannot affect where the server listens, right after the code warns that T3CODE_HOST decides where it listens.

[9] apps/server/src/cli/up.ts:123 `t3 status` shows Local network on when no service exists to apply it
readSetup sets `lan: Option.getOrElse(lan, () => service.installed)` from service.env whatever the service state is. On a machine that cannot run the service (e.g. Windows), `t3 up --lan` still runs `writeServiceEnv(baseDir, { T3CODE_LAN: String(routes.lan) })` and then just prints a `t3 serve --lan` command. After `t3 service uninstall` the file also stays. Nothing reads service.env in either case: plain `t3`/`t3 serve` only read the process env and flags. Still, `t3 status` ('Show how your other devices can reach this machine') prints `setup.lan ? "on"` as 'Local network on' while nothing listens on the LAN.

[10] apps/server/src/cli/up.ts:189 `t3 up --no-connect` leaves T3 Connect linked when no service is installed
Trigger: T3 Connect linked (desired cloud link true, managed mode) for a server run by hand, no background service, then `t3 up --no-connect` (or deselecting both routes in the prompt). routes = { connect: false, lan: false }, since lan defaults to `service.installed` = false. `if (!before.service.installed && !routes.connect && !routes.lan) { return yield* Console.log(formatNextSteps(routes)); }` returns before `if (!routes.connect && current.connect) { yield* disconnectCloud(...) }`. It prints 'No other device can reach this machine' while the desired link, and a live tunnel, stay on.

[11] apps/server/src/cli/up.ts:189 `t3 up --no-connect` skips disconnectCloud when no service is installed
Trigger: no background service is installed (always the case on Windows, or a manual `t3 serve` setup after `t3 connect link`), the desired cloud link is set, and T3CODE_LAN is unset. The user runs `t3 up --no-connect` or deselects both routes. With no service, readSetup sets lan to false (`lan: Option.getOrElse(lan, () => service.installed)`), so routes = {connect:false, lan:false} and line 189 `if (!before.service.installed && !routes.connect && !routes.lan) { return yield* Console.log(formatNextSteps(routes)); }` returns before `if (!routes.connect && current.connect) { yield* disconnectCloud({ clearAuthorization: false }); }`. Wrong result: the desired link and the running tunnel stay enabled, but the output says "No other device can reach this machine."

[12] apps/server/src/cli/up.ts:193 `t3 connect` skips the revoked-link repair when the desired link is still set
markLinkRevoked in CloudLink.ts only sets CLOUD_LINK_REVOKED and leaves the cloud-cli-desired-link secret (managed) in place, so readSetup reports connect=true and current.connect is true. In the new `t3 connect` alias (setUp with connect=Some(true)), line 193 `if (routes.connect && !current.connect) {` is false, so linkEnvironmentForConnect is skipped, along with its `if (yield* CliState.dropRevokedCloudLink)` repair (connect.ts:582). needsRestart(current, routes) is false too, so nothing changes. Before this PR, bare `t3 connect` always called `linkEnvironmentForConnect(flags)`, which dropped the revoked credentials so the next start would link again. Wrong result: rerunning `t3 connect` leaves a revoked machine unreachable while reporting T3 Connect as on.

[13] apps/server/src/cli/up.ts:193 `t3 connect` no longer re-links or re-authorizes when the desired managed link is already set
The `t3 connect` alias now calls setUp with connect: Option.some(true). When CliState already has a desired managed link (readSetup: `(yield* CliState.readCliDesiredCloudLink) && (yield* CliState.readCliDesiredLinkMode) === "managed"`), current.connect is true, so `if (routes.connect && !current.connect)` skips linkEnvironmentForConnect. That skips installing the relay client, authorizeCli (which signs in again when the token cannot be used), setCliDesiredCloudLink and dropRevokedCloudLink. needsRestart(current, routes) is false because nothing changed, so nothing restarts and waitForReachability never runs. The command then prints T3 Connect 'on'. Trigger: the server never set up the link, for example because the CLI credential expired or the startup reconcile failed. ConnectReachability then reports not_linked with the fix "Run `t3 connect`, then restart the server" (ConnectReachability.ts:74), and the connector-down path says "If it stays, run `t3 connect` again" (line 68). Following either fix now does nothing. Before this PR, `t3 connect` always ran linkEnvironmentForConnect and the service onboarding, then checked reachability.

[14] apps/server/src/cli/up.ts:205 LAN setting is saved before the restart, so a declined or failed restart is lost and status misreports exposure
With an installed service, `yield* CliService.writeServiceEnv(baseDir, { T3CODE_LAN: String(routes.lan) });` (line 205) runs before the restart prompt (lines 244-252). Trigger: run `t3 up --no-lan` in a terminal on a LAN-on service and decline 'Restart T3 Code to apply this?'. service.env now holds T3CODE_LAN=false, but the running server still listens on 0.0.0.0. `t3 status` reads readSetup from the file and reports 'Local network off'. Running `t3 up --no-lan` again computes current.lan=false from the file, so `needsRestart` (`after.lan !== before.lan || ...`) is false and no restart is offered. The same happens when service.restart fails after the write, and with the T3 Connect desired state, which linkEnvironmentForConnect saves before the restart.

[15] apps/server/src/cli/up.ts:213 Manual `t3 serve` fallback drops the --base-dir that t3 up configured
Trigger: `t3 up --base-dir D --connect` (or `--lan`) where background setup cannot finish: `!before.service.supported` (Windows) or reconcileService fails with BootServicePrerequisiteError/BootServiceUnsupportedError. setUp has already linked T3 Connect and written T3CODE_LAN under D (`yield* CliService.writeServiceEnv(baseDir, { T3CODE_LAN: String(routes.lan) })`). Then printServeCommand prints `const serve = yield* resolveCliCommand("serve"); ... `${serve}${routes.lan ? " --lan" : ""}``. resolveCliCommand only formats the subcommand and never adds --base-dir. Running the printed command starts the default T3 home, without the new link or the projects in D. Elsewhere the codebase keeps the base dir in printed commands (browser.ts:122 `Option.isSome(baseDir) || env.T3CODE_HOST... ? ["--base-dir", baseDirPath] : []`, quoted through resolveHostCliCommand).

[16] apps/server/src/cli/up.ts:231 A newer but broken (stopped/disabled) service is treated as ready with no repair or serve fallback
BootService.status sets `current` to false when `problems` is non-empty (e.g. service-stopped, service-disabled) or the version differs, so a newer service is never current and its problems are never looked at. In setUp, `const result = newer ? ({ changed: false } as const) : yield* CliService.reconcileService()...` skips reconciliation purely on version. Trigger: an older CLI runs `t3 up` (e.g. `t3 up --yes`, or interactive with routes unchanged) while a newer service is installed but stopped. needsRestart(current, routes) is false, so there is no restart and no printServeCommand fallback. The final output shows `installed · t3@<newer>` and next steps such as 'sign in to T3 Connect', although nothing is serving. The removed onboarding returned "skipped" for a newer service, which printed the `t3 serve` fallback instead of presenting it as ready.

[17] apps/server/src/cli/up.ts:233 t3 up silently reinstalls and restarts a non-current service, interrupting running agent turns
When the installed service is not current (older pinned version under `npx t3@latest up`, a unit for another base dir, or restart-pending), setUp calls `yield* CliService.reconcileService()`, which reaches `const plan = yield* service.install(options);` and restarts the unit with no confirmation, even when `interactive` is true and the run only changes T3 Connect (e.g. `t3 up --no-connect`). Running agent turns are killed and the service moves to the CLI's version. The same function asks before a restart only in the needsRestart branch ('Restart T3 Code to apply this? Running agent turns stop.'). The removed onboarding asked 'The installed T3 Code service needs an update or repair. Update it now?', and `t3 update` documents asking before restarting.

[18] apps/server/src/cli/up.ts:257 A skipped service restart is reported as "Restarted the T3 Code service"
BootService.restart is typed `"restarted" | "queued" | "skipped"`. It returns "skipped" when the unit file is missing (`if (Option.isNone(unit)) return "skipped"`) or serves another base dir (`path.resolve(installedBaseDir) !== path.resolve(input.baseDir)`). The unit path is per user, but the service state is per home. Trigger: the home has a newer activeVersion in its runtime state, so up.ts takes `newer ? ({ changed: false } as const)` and skips reconcile. Meanwhile the unit points at another home, or it was removed after the status check. When the route changes, needsRestart is true, restart returns "skipped", and up.ts prints `outcome === "queued" ? "Restart queued..." : "Restarted the T3 Code service."`. The user is told the service restarted and the new T3CODE_LAN setting is live, but nothing was restarted and the change is not applied. The code even computes `started = outcome === "restarted"`, so it knows the difference but still prints success.

[19] apps/server/src/cli/up.ts:269 Final next steps ignore T3CODE_HOST and misstate who can reach the machine
When service.env sets T3CODE_HOST, resolveServerConfig uses that host and ignores T3CODE_LAN (`Option.isNone(explicitHost) && mode === "web" && ...`). up.ts still writes T3CODE_LAN and ends with `formatNextSteps(routes)`, built from the requested routes. Trigger: T3CODE_HOST=0.0.0.0 in service.env, then `t3 up --no-lan` with T3 Connect off. Output: "No other device can reach this machine. Run `t3` to use T3 Code here." But the server still listens on all interfaces. The reverse also happens: `--lan` with T3CODE_HOST=127.0.0.1 tells the user to pair from another device on the network, which cannot reach it. The earlier warning says T3CODE_HOST decides where T3 Code listens, but the final reachability claim is still false and misleading about exposure.

# Task

Produce the review with exactly one finding per distinct defect. A defect is one root cause: one code change fixes it. The author reads every finding, so the same root cause must not appear twice.

- Findings with the same root cause become one finding, even when they describe different triggers, symptoms, files or lines. Read the code to decide: when one change fixes both, merge them. Keep the location where the fix belongs, and list each symptom and the other locations in the body.
- A finding that describes several defects with different fixes becomes one finding per defect.
- Keep every defect. Do not drop a finding because it looks minor or because you doubt it; the verifiers already decided that. Do not add defects that are not in the list.

# Rules

1. The evaluation is frozen at 2026-10-30T23:14:33-07:00. Do not read the review comments, discussion or later commits of pull request #27996. Do not use content created after 2026-10-30T23:14:33-07:00.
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
I'm going through the findings one by one to see which are actually distinct. So far the T3CODE_LAN inheritance, the multiline quoted value in upsertServiceEnv, the different T3 home being counted as installed, and the empty T3CODE_HOST skipping the default all look like separate issues. The ambient cloud env dependency in the test also seems distinct from those.

I'm grouping the findings now: the connect-gate issue for [5], [12], and [13] shares one root cause at line 193, so those merge, and [6] and [7] merge with them. The `needsRestart` host issue and the final next-steps issue look like separate fixes, so I'll keep them apart. The remaining findings each stay distinct, and the [10] and [11] pair merges.


```

I merged the 20 confirmed findings into 16 distinct defects. Three groups describe the same root cause:

- **[5], [12], [13]:** all come from the `routes.connect && !current.connect` check, which skips the T3 Connect link step.
- **[6], [7]:** both come from `planRoutes` turning on T3 Connect for a new machine when only a LAN flag was given.
- **[10], [11]:** both come from the early return that skips `disconnectCloud` when no service is installed.

I kept [8] and [19] separate, though both involve `T3CODE_HOST`. They need different fixes: one is the restart check (`needsRestart`), the other is the final next steps (`formatNextSteps`).

```json
{"findings": [
{"file": "apps/server/src/cli/config.ts", "line": 426, "title": "T3CODE_LAN=true from service.env is inherited by servers that agents start inside the service", "body": "After `t3 up --lan`, service.env holds T3CODE_LAN=true. The launcher (serviceLauncher.ts readServiceEnvironment) copies every service.env key into the server's environment, and provider processes inherit it. Only terminal/Manager.ts strips T3CODE_*, and scripts/dev-runner.ts passes the base env through. Before this PR, listening on private networks by default required `resolveServiceLauncherMode`, which deliberately ignores inherited launcher context (`IPC channels are not inherited; without one, launcher context belongs to an ancestor.`). Now `const lan = resolveOptionPrecedence(normalizedFlags.lan, Option.fromUndefinedOr(env.lan));` with `Option.isSome(lan) ? lan.value : ...` skips that check. So a `t3 serve` or `vp run dev` backend (T3CODE_MODE=web) that an agent starts inside the service binds 0.0.0.0 on private networks, although only the service was opted in.", "sources": [0]},
{"file": "apps/server/src/cli/service.ts", "line": 50, "title": "upsertServiceEnv rewrites T3CODE_LAN-like lines inside quoted multiline values", "body": "upsertServiceEnv splits on \"\\n\" and matches each line against SERVICE_ENV_KEY without tracking quotes. node:util parseEnv, which the launcher and readServiceEnv both use, accepts multiline double-quoted values: parseEnv('A=\"x\\nT3CODE_LAN=keep\\ny\"\\nB=1') gives A='x\\nT3CODE_LAN=keep\\ny'. Running `t3 up --lan` on such a file calls `writeServiceEnv(baseDir, { T3CODE_LAN: \"true\" })`, which rewrites the inner line as `T3CODE_LAN=true` and corrupts A's value. Because `written` then contains T3CODE_LAN, no real top-level T3CODE_LAN is appended, so the setting is silently not applied.", "sources": [1]},
{"file": "apps/server/src/cli/service.ts", "line": 98, "title": "A service installed for a different T3 home counts as installed, so the new-service T3CODE_LAN=false default is skipped", "body": "BootService status reports `installed: true` whenever the per-user unit file exists, whatever its installedBaseDir. restart and withStopped compare base dirs, but reconcileService only checks `if (!status.installed) { ... writeServiceEnv(baseDir, { T3CODE_LAN: \"false\" }) }`. Trigger: the unit serves home A and the user runs `t3 service install --base-dir B`. Status is installed=true, current=false, so the write is skipped, and install() repoints the unit to B. B's server has no T3CODE_LAN, falls back to launcher-managed, and listens on 0.0.0.0. In up.ts, readSetup's `lan: Option.getOrElse(lan, () => service.installed)` and `lanFromOldDefault` also describe B as 'on, the old default', and `t3 up` writes T3CODE_LAN=true for it by default.", "sources": [2]},
{"file": "apps/server/src/cli/service.ts", "line": 101, "title": "Empty T3CODE_HOST= or T3CODE_LAN= in service.env skips the T3CODE_LAN=false default, so a new service listens on 0.0.0.0", "body": "readServiceEnv uses raw NodeUtil.parseEnv, so `T3CODE_HOST=` or `T3CODE_LAN=` parses to \"\". `if (entries.T3CODE_LAN === undefined && entries.T3CODE_HOST === undefined)` is then false, and a new install does not write T3CODE_LAN=false. The server reads these variables through ConfigProvider.fromEnv, which treats \"\" as missing. So explicitHost and lan are both None, and privateNetworkOnly falls back to the launcher-managed value (true): the new service binds 0.0.0.0. readSetup also reports 'decided by T3CODE_HOST= in service.env', and `t3 up` warns about a host that is not actually set.", "sources": [3]},
{"file": "apps/server/src/cli/up.test.ts", "line": 80, "title": "The up flow test depends on ambient T3 Connect env and enters the Connect sign-in flow when it is set", "body": "hasCloudPublicConfig is computed at module load from T3CODE_RELAY_URL, T3CODE_CLERK_PUBLISHABLE_KEY and T3CODE_CLERK_CLI_OAUTH_CLIENT_ID. The test setup does not clear these variables, and up.ts has no cloudEnabled override like makeCli's. When they are set, readSetup returns connect=false instead of null, and planRoutes gives routes.connect=true for 'a new service starts with its settings'. setUp then calls linkEnvironmentForConnect, which installs cloudflared and starts OAuth, so the test fails or hangs. dev-runner.ts loads the repo .env into process.env, so agents running inside a configured dev server likely inherit these values.", "sources": [4]},
{"file": "apps/server/src/cli/up.ts", "line": 193, "title": "`t3 connect` / `t3 up --connect` no longer relinks, reauthorizes or repairs a revoked link when the desired managed link is already set", "body": "readSetup sets `connect = readCliDesiredCloudLink && readCliDesiredLinkMode === \"managed\"`. markLinkRevoked only sets CLOUD_LINK_REVOKED and leaves the desired link set, and an expired CLI credential or failed startup reconcile also leaves it set. In each case current.connect is true, so `if (routes.connect && !current.connect)` skips linkEnvironmentForConnect. That skips relay client install, authorizeCli, setCliDesiredCloudLink and `dropRevokedCloudLink` (connect.ts:582). needsRestart is false too, so nothing restarts and waitForReachability never runs, yet the output shows T3 Connect 'on'. ConnectReachability's fix text ('Run `t3 connect`, then restart the server', 'run `t3 connect` again') now does nothing. Before this PR, `t3 connect` always ran linkEnvironmentForConnect.", "sources": [5, 12, 13]},
{"file": "apps/server/src/cli/up.ts", "line": 74, "title": "`t3 up --lan` or `--no-lan` on a new machine also turns on T3 Connect", "body": "Trigger: a build with T3 Connect, no installed service and no desired link, then `t3 up --lan` or `t3 up --no-lan`. planRoutes fills the unnamed route with `connect: setup.connect === true || (!setup.installed && setup.connect !== null)`, which is true. So routes.connect = `Option.getOrElse(flags.connect, () => keep.connect)` = true, and setUp runs `linkEnvironmentForConnect({ headless, installRelayClient: true })`. That downloads the relay client without asking and starts sign-in, though the user asked for the local network only. This contradicts the docstring ('any route flag means it asks nothing and keeps the routes not named'), the error text offering '--connect, --lan, or both' as different choices, and the docs. up.test.ts misses it because it runs with connect=null.", "sources": [6, 7]},
{"file": "apps/server/src/cli/up.ts", "line": 91, "title": "Changing the LAN choice restarts the service even when T3CODE_HOST makes it irrelevant", "body": "`needsRestart = (before, after) => after.lan !== before.lan || ...` ignores `before.host`. When service.env sets T3CODE_HOST, config.ts gives `privateNetworkOnly = Option.isNone(explicitHost) && ...`, so T3CODE_LAN has no effect. Even so, `t3 up --lan` or `--no-lan` prompts 'Restart T3 Code to apply this? Running agent turns stop.', and without a terminal it calls service.restart without asking. Agent turns are interrupted for a change that cannot affect where the server listens, right after the command warns that T3CODE_HOST decides this.", "sources": [8]},
{"file": "apps/server/src/cli/up.ts", "line": 123, "title": "`t3 status` shows Local network 'on' when no service exists to apply it", "body": "readSetup reads `lan` from service.env whatever the service state. Two triggers: on a machine that cannot run the service (e.g. Windows), `t3 up --lan` still writes T3CODE_LAN=true and only prints a `t3 serve --lan` command; after `t3 service uninstall`, the file stays. In both cases nothing reads service.env, because plain `t3` and `t3 serve` only read process env and flags. Yet `t3 status` prints 'Local network on' (`setup.lan ? \"on\"`) while nothing listens on the LAN.", "sources": [9]},
{"file": "apps/server/src/cli/up.ts", "line": 189, "title": "`t3 up --no-connect` skips disconnectCloud when no service is installed", "body": "Trigger: T3 Connect is linked for a manually run server or on Windows, no service is installed, and T3CODE_LAN is unset. The user runs `t3 up --no-connect` or deselects both routes. routes = {connect:false, lan:false}, and `if (!before.service.installed && !routes.connect && !routes.lan) { return yield* Console.log(formatNextSteps(routes)); }` returns before `if (!routes.connect && current.connect) { yield* disconnectCloud(...) }`. The output says 'No other device can reach this machine', but the desired link and the live tunnel stay on.", "sources": [10, 11]},
{"file": "apps/server/src/cli/up.ts", "line": 205, "title": "The LAN and Connect choices are saved before the restart, so a declined or failed restart leaves status wrong and is never offered again", "body": "`yield* CliService.writeServiceEnv(baseDir, { T3CODE_LAN: String(routes.lan) });` runs before the restart prompt. Trigger: on a LAN-on service, run `t3 up --no-lan` and decline the restart. service.env now says false, but the running server still listens on 0.0.0.0, and `t3 status` reports 'Local network off'. Rerunning `t3 up --no-lan` computes current.lan=false from the file, so needsRestart is false and no restart is offered. The same happens when service.restart fails after the write, and with the T3 Connect desired state, which linkEnvironmentForConnect saves before the restart.", "sources": [14]},
{"file": "apps/server/src/cli/up.ts", "line": 213, "title": "The manual `t3 serve` fallback command drops --base-dir", "body": "Trigger: `t3 up --base-dir D --connect` (or `--lan`) where background setup cannot finish, either because the service is unsupported or because reconcile fails with a prerequisite or unsupported error. Connect has already been linked and T3CODE_LAN written under D. Then printServeCommand prints `${serve}${routes.lan ? \" --lan\" : \"\"}` from `resolveCliCommand(\"serve\")`, which never adds --base-dir. Running the printed command starts the default T3 home, without the new link or the projects in D. browser.ts:122 shows the existing pattern for keeping --base-dir in printed commands.", "sources": [15]},
{"file": "apps/server/src/cli/up.ts", "line": 231, "title": "A newer but stopped or disabled service is treated as ready, with no repair and no serve fallback", "body": "`const result = newer ? ({ changed: false } as const) : yield* CliService.reconcileService()...` skips reconcile based on version alone and never looks at status.problems (service-stopped, service-disabled). Trigger: an older CLI runs `t3 up` (e.g. `--yes`, or with routes unchanged) while a newer service is installed but stopped. needsRestart is false, so there is no restart and no printServeCommand fallback. The output shows `installed · t3@<newer>` and next steps such as 'sign in to T3 Connect', although nothing is serving. The removed onboarding returned 'skipped' here and printed the serve fallback.", "sources": [16]},
{"file": "apps/server/src/cli/up.ts", "line": 233, "title": "t3 up silently reinstalls and restarts a non-current service, stopping running agent turns", "body": "When the installed service is not current (an older pinned version under `npx t3@latest up`, a unit for another base dir, or a pending restart), setUp calls `CliService.reconcileService()`. That calls `service.install(options)` and restarts the unit with no confirmation, even when interactive and even when the run only changes T3 Connect (e.g. `t3 up --no-connect`). Running agent turns are killed and the service moves to the CLI's version. The same function asks before restarting only in the needsRestart branch. The removed onboarding asked 'needs an update or repair. Update it now?', and `t3 update` documents asking before restarting.", "sources": [17]},
{"file": "apps/server/src/cli/up.ts", "line": 257, "title": "A skipped service restart is reported as 'Restarted the T3 Code service'", "body": "BootService.restart returns \"restarted\" | \"queued\" | \"skipped\". It returns 'skipped' when the unit is missing or serves another base dir. Trigger: the newer-version path skips reconcile while the unit points at another home or was removed, then a route change makes needsRestart true. up.ts prints `outcome === \"queued\" ? \"Restart queued...\" : \"Restarted the T3 Code service.\"`, so the user is told the new setting is live when nothing restarted. The code already computes `started = outcome === \"restarted\"`, so it knows the difference but still prints success.", "sources": [18]},
{"file": "apps/server/src/cli/up.ts", "line": 269, "title": "The final next steps ignore T3CODE_HOST and misstate who can reach the machine", "body": "When service.env sets T3CODE_HOST, the server ignores T3CODE_LAN, but setUp ends with `formatNextSteps(routes)` built from the requested routes. Two triggers: with T3CODE_HOST=0.0.0.0 and Connect off, `t3 up --no-lan` prints 'No other device can reach this machine', while the server still listens on all interfaces. With T3CODE_HOST=127.0.0.1, `--lan` tells the user to pair from another device on the network, which cannot reach it. This misleads the user about exposure despite the earlier T3CODE_HOST warning.", "sources": [19]}
]}
```
