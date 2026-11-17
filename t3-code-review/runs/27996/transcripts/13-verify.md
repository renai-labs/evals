# Session 13: verify

Model: anthropic/claude-opus-5-5 (high). Time: 1.0 min. Tokens: 18 input, 254809 cached, 5006 output.

## Prompt

````markdown
You verify candidate bugs that other reviewers found in pull request #27996 in pingdotgg/t3code ("feat(cli): t3 up asks how your other devices reach this machine"). You get a few candidates, so check each one properly in the code before you decide.

# Repository

The working directory is pingdotgg/t3code at commit 88d0f569d1b5c222586f282c0660ea40f877b248, the head of this pull request. The branch `main` is at 961026c6c98118a5017888a8cb6ed7078db140eb. The changes under review are `git diff main...HEAD`, shown under "Diff" below. You can read any file and run read-only commands such as `rg`, `git` and `sed`. Do not write files and do not run tests: decide each candidate from the code. Other verifiers work in the same checkout at the same time.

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

# Candidates

[35] apps/server/src/cli/up.ts:231 A newer but broken service is treated as ready
When a newer installed service is stopped, disabled, or otherwise needs repair, the `newer` branch unconditionally pretends reconciliation succeeded. If routes are unchanged, no restart or fallback is attempted, and the final output presents the routes as available. This reintroduces the previously guarded case of a newer but non-current service being unusable during onboarding.

[36] apps/server/src/cli/up.ts:231 A broken newer service is treated as ready
When an older CLI finds a newer installed service that is stopped, disabled, or otherwise not current, this branch skips reconciliation solely because its version is newer. If routes did not change, it also skips restart and prints normal setup instructions, although the service is unusable. The previous onboarding flow explicitly avoided reporting a broken newer service as ready.

[37] apps/server/src/cli/up.ts:231 A broken newer service bypasses both repair and fallback
If a newer installed service is stopped, disabled, or otherwise not current, this branch treats it as unchanged solely because its version is newer. When routes have not changed it neither restarts the service nor prints a manual `serve` fallback, yet proceeds to show the setup and next steps. `BootService.status` explicitly reports these problems through `current` and `problems`; the previous onboarding flow did not treat a newer broken service as ready.

[38] apps/server/src/cli/up.ts:233 t3 up updates, repairs or repoints the installed service and restarts it without asking
Whenever the installed service is not current, reconcileService() runs install({start:true}) with no confirmation, even in an interactive terminal and even when the only change is `--no-connect`. Not current covers an older pinned version when the CLI comes from `npx t3@latest`, a unit for another base dir, or a restart-pending marker. install stops and restarts the unit, which kills running agent turns, and it moves the service to the CLI's version. `t3 update` deliberately asks before restarting (see the docs), and the removed onboarding flow asked 'needs an update or repair. Update it now?'. This contradicts the PR's 'Turning T3 Connect off takes effect without a restart' and 'restarts the service only when needed'.

[39] apps/server/src/cli/up.ts:234 Background setup failures no longer get the manual-server fallback
Only prerequisite and unsupported errors are caught. An install, service-manager command, pending-update, or downgrade-race error now aborts setup without printing the `t3 serve` fallback, although the old onboarding recovery handled those errors. For example, a service-manager activation failure after Connect authorization leaves the user without the instruction needed to start the server manually.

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

1. The evaluation is frozen at 2026-10-30T23:14:33-07:00. Do not read the review comments, discussion or later commits of pull request #27996. Do not use content created after 2026-10-30T23:14:33-07:00.
2. Your full trace is published.

# Output

End your answer with one JSON code block, and nothing after it. Give every candidate index once:

```json
{"verdicts": [{"candidate": 0, "verdict": "confirmed", "file": "path", "line": 123, "title": "one line", "body": "the trigger, the wrong result, and the quoted line", "reason": "short"}, {"candidate": 1, "verdict": "refuted", "same_as": null, "reason": "short, with the quoted line or guard"}]}
```

````

## Turn 1

**read** (completed)

```json
{
  "path": "apps/server/src/cli/up.ts",
  "offset": 215,
  "limit": 60
}
```

Output:

```
Read file apps/server/src/cli/up.ts, lines 215-274
215:       `${reason} Run this and keep the terminal open:\n  ${serve}${routes.lan ? " --lan" : ""}\n`,
216:     );
217:   });
218:   const { installedVersion } = before.service;
219:   const newer =
220:     installedVersion !== undefined &&
221:     compareExactServiceVersions(installedVersion, packageJson.version) > 0;
222:   let started = false;
223:   if (!before.service.supported) {
224:     yield* printServeCommand("This machine cannot run T3 Code in the background.");
225:   } else {
226:     if (newer) {
227:       yield* Console.log(
228:         `A newer t3@${installedVersion} background service is installed, so it keeps that version.`,
229:       );
230:     }
231:     const result = newer
232:       ? ({ changed: false } as const)
233:       : yield* CliService.reconcileService().pipe(
234:           Effect.catchTags({
235:             BootServicePrerequisiteError: (error) => Effect.succeed({ failed: error.message }),
236:             BootServiceUnsupportedError: (error) => Effect.succeed({ failed: error.message }),
237:           }),
238:         );
239:     if ("failed" in result) {
240:       yield* printServeCommand(`Background setup did not finish: ${result.failed}`);
241:     } else if (result.changed) {
242:       yield* Console.log(CliService.formatServiceChange(result));
243:       started = true;
244:     } else if (needsRestart(current, routes)) {
245:       const restart =
246:         !interactive ||
247:         (yield* Prompt.run(
248:           Prompt.Confirm({
249:             message: "Restart T3 Code to apply this? Running agent turns stop.",
250:             initial: true,
251:           }),
252:         ).pipe(Effect.catchTags({ QuitError: () => Effect.succeed(false) })));
253:       if (!restart) {
254:         yield* Console.log("Run `t3 service restart` to apply it.");
255:       } else {
256:         const outcome = yield* service.restart;
257:         yield* Console.log(
258:           outcome === "queued"
259:             ? "Restart queued. This session runs inside the service and disconnects when it goes down."
260:             : "Restarted the T3 Code service.",
261:         );
262:         started = outcome === "restarted";
263:       }
264:     }
265:   }
266:   if (started && routes.connect && !current.connect) yield* waitForReachability();
267: 
268:   yield* Console.log(
269:     `\nThis machine\n${formatSetup(yield* readSetup())}\n\n${formatNextSteps(routes)}`,
270:   );
271: });
272: 
273: export const upCommand = Command.make("up", {
274:   ...projectLocationFlags,
[Output truncated. Continue reading with offset: 275]
```

**grep** (completed)

```json
{
  "pattern": "current|problems|installedVersion",
  "path": "apps/server/src/cloud/bootService.ts"
}
```

Output:

```
Found 29 matches
/work/apps/server/src/cloud/bootService.ts:
  Line 463:     installedVersion: Schema.String,

  Line 468:     return `Refusing to replace t3@${this.installedVersion} with older t3@${this.targetVersion}. Run the command again with --allow-downgrade to continue.`;

  Line 483:   readonly current: boolean;

  Line 484:   readonly installedVersion?: string;

  Line 486:   readonly problems?: ReadonlyArray<BootServiceProblem>;

  Line 665:   const readSystemdProblems = Effect.fn("cloud.boot_service.read_systemd_problems")(function* (

  Line 672:     const problems: BootServiceProblem[] = [];

  Line 673:     if (!succeeded(manager)) problems.push("user-manager-unavailable");

  Line 676:       problems.push(lingering === "no" ? "linger-disabled" : "linger-unavailable");

  Line 690:         problems.push("service-disabled");

  Line 692:       if (!succeeded(active)) problems.push("service-stopped");

  Line 694:     return problems;

  Line 698:     const problems = yield* readSystemdProblems(false);

  Line 699:     const unavailable = problems.find((problem) => problem !== "linger-disabled");

  Line 701:     if (!problems.includes("linger-disabled")) return;

  Line 820:           const installedVersion = serviceStateActiveVersion(previousStateText.value);

  Line 822:             installedVersion !== undefined &&

  Line 824:             compareExactServiceVersions(input.cliVersion, installedVersion) < 0

  Line 827:               installedVersion,

  Line 851:         // A concurrent remote update can overwrite launcher state; detect it before repointing the unit.

  Line 971:       return { supported: false, installed: false, current: false, unitPath, logPath };

  Line 974:       return { supported: true, installed: false, current: false, unitPath, logPath };

  Line 983:     const installedVersion = Option.isSome(stateText)

  Line 991:     const problems: BootServiceProblem[] =

  Line 993:     if (yield* fs.exists(restartPendingPath)) problems.push("restart-pending");

  Line 997:       ...(installedVersion === undefined ? {} : { installedVersion }),

  Line 999:       problems,

  Line 1000:       current:

  Line 1001:         problems.length === 0 &&

```

## Turn 2

**read** (completed)

```json
{
  "path": "apps/server/src/cloud/bootService.ts",
  "offset": 960,
  "limit": 60
}
```

Output:

```
Read file apps/server/src/cloud/bootService.ts, lines 960-1019
960:       return false;
961:     yield* runSteps(manager.deactivate);
962:     yield* fs
963:       .remove(unitPath)
964:       .pipe(Effect.mapError((cause) => new BootServiceInstallError({ cause })));
965:     yield* runSteps(manager.finalize);
966:     return true;
967:   }).pipe(Effect.withSpan("cloud.boot_service.uninstall"));
968: 
969:   const status: BootService["Service"]["status"] = Effect.gen(function* () {
970:     if (detectedManager === undefined) {
971:       return { supported: false, installed: false, current: false, unitPath, logPath };
972:     }
973:     if (!(yield* fs.exists(unitPath))) {
974:       return { supported: true, installed: false, current: false, unitPath, logPath };
975:     }
976:     const [unit, runtimeEntryExists, runtimeSentinel, stateText] = yield* Effect.all([
977:       fs.readFileString(unitPath),
978:       fs.exists(runtimePaths.entryPath),
979:       fs.readFileString(runtimePaths.sentinelPath).pipe(Effect.option),
980:       fs.readFileString(statePath).pipe(Effect.option),
981:     ]);
982:     const state = Option.isSome(stateText) ? parseServiceState(stateText.value) : undefined;
983:     const installedVersion = Option.isSome(stateText)
984:       ? serviceStateActiveVersion(stateText.value)
985:       : undefined;
986:     const installedBaseDir = bootServiceBaseDirOf(unit);
987:     const normalizeUnit = (contents: string) =>
988:       detectedManager.kind === "launchd"
989:         ? contents.replace(/(<key>PATH<\/key>\n\s*<string>)[^<]*(<\/string>)/, "$1$2")
990:         : contents;
991:     const problems: BootServiceProblem[] =
992:       detectedManager.kind === "systemd" ? [...(yield* readSystemdProblems(true))] : [];
993:     if (yield* fs.exists(restartPendingPath)) problems.push("restart-pending");
994:     return {
995:       supported: true,
996:       installed: true,
997:       ...(installedVersion === undefined ? {} : { installedVersion }),
998:       ...(installedBaseDir === undefined ? {} : { installedBaseDir }),
999:       problems,
1000:       current:
1001:         problems.length === 0 &&
1002:         normalizeUnit(unit) === normalizeUnit(detectedManager.render(plan)) &&
1003:         runtimeEntryExists &&
1004:         Option.isSome(runtimeSentinel) &&
1005:         runtimeSentinel.value.trim() === input.cliVersion &&
1006:         state?.activeVersion === input.cliVersion &&
1007:         state?.update?.status !== "pending",
1008:       unitPath,
1009:       logPath,
1010:     };
1011:   }).pipe(
1012:     Effect.mapError((cause) => new BootServiceInstallError({ cause })),
1013:     Effect.withSpan("cloud.boot_service.status"),
1014:   );
1015: 
1016:   return BootService.of({ install, restart, withStopped, uninstall, status });
1017: });
1018: 
1019: export const layer = (input: {
[Output truncated. Continue reading with offset: 1020]
```

## Turn 3

**read** (completed)

```json
{
  "path": "apps/server/src/cli/service.ts",
  "offset": 88,
  "limit": 40
}
```

Output:

```
Read file apps/server/src/cli/service.ts, lines 88-127
88: export const reconcileService = Effect.fn("cli.service.reconcile")(function* (options?: {
89:   readonly allowDowngrade?: boolean;
90:   readonly start?: boolean;
91: }) {
92:   const { baseDir } = yield* ServerConfig.ServerConfig;
93:   const service = yield* BootService.BootService;
94:   const status = yield* service.status;
95:   if (status.installed && status.current) {
96:     return { changed: false, status } satisfies ServiceReconcileResult;
97:   }
98:   if (!status.installed) {
99:     // A new service listens on this machine only, until `t3 up` opens the local network.
100:     const { entries } = yield* readServiceEnv(baseDir);
101:     if (entries.T3CODE_LAN === undefined && entries.T3CODE_HOST === undefined) {
102:       yield* writeServiceEnv(baseDir, { T3CODE_LAN: "false" });
103:     }
104:   }
105:   if (
106:     status.installedVersion !== undefined &&
107:     options?.allowDowngrade !== true &&
108:     compareExactServiceVersions(packageJson.version, status.installedVersion) < 0
109:   ) {
110:     return yield* new BootService.BootServiceDowngradeRefusedError({
111:       installedVersion: status.installedVersion,
112:       targetVersion: packageJson.version,
113:     });
114:   }
115:   const plan = yield* service.install(options);
116:   return {
117:     changed: true,
118:     previouslyInstalled: status.installed,
119:     plan,
120:   } satisfies ServiceReconcileResult;
121: });
122: 
123: export function formatServiceChange(
124:   result: Extract<ServiceReconcileResult, { readonly changed: true }>,
125: ): string {
126:   if (result.plan.handedOff === true) {
127:     return `Handed the T3 Code service switch to t3@${packageJson.version} to a separate systemd unit, since this session runs inside the service and disconnects when it restarts.\nResult: ${result.plan.logPath}`;
[Output truncated. Continue reading with offset: 128]
```

**grep** (completed)

```json
{
  "pattern": "restart|Restart|ask|--yes",
  "path": "docs/user/background-service.md"
}
```

Output:

```
Found 14 matches
/work/docs/user/background-service.md:
  Line 11: | Task                                  | Command                |

  Line 18: | Restart                               | `t3 service restart`   |

  Line 26: and the service to it. Restarting interrupts running agent turns, terminals,

  Line 27: and remote clients, so it asks first; answer no and the service keeps running

  Line 28: the old version until you run `t3 service restart`. Pass `--yes` from a

  Line 37: updates, so the installer and `t3 update` ask for confirmation before

  Line 41: downloaded versions after showing you the list and asking once. Your projects,

  Line 43: under T3 home. Pass `--yes` from a script.

  Line 76: Run `t3 service restart` after changing the file. Changes apply when the service

  Line 115: It shows the system settings it will change, asks before applying them, and

  Line 116: then asks for your sudo password. If the machine runs Tailscale or SSH, it

  Line 119: out-of-memory killer takes effect after `t3 service restart`. `t3 service status` reports whether

  Line 151: | `restart-pending`                       | A newer version is installed but the service still runs the previous one. Run `t3 service restart`.                            |

  Line 172: database size and the space it can reclaim, then asks which repairs to run;

```

## Turn 4

**read** (completed)

```json
{
  "path": "apps/server/src/cli/connect.ts",
  "offset": 505,
  "limit": 55
}
```

Output:

```
Read file apps/server/src/cli/connect.ts, lines 505-559
505:       "Signed out of T3 Connect locally.\nThe background service is managed separately with `t3 service`.",
506:     );
507:   }
508: });
509: 
510: export const runCloudCommand = Effect.fn("cloud.cli.run_cloud_command")(function* <A, E>(
511:   flags: { readonly baseDir: Option.Option<string> },
512:   run: Effect.Effect<
513:     A,
514:     E,
515:     | ServerSecretStore.ServerSecretStore
516:     | CliTokenManager.CloudCliTokenManager
517:     | RelayClient.RelayClient
518:     | EnvironmentAuth.EnvironmentAuth
519:     | BootService.BootService
520:     | Crypto.Crypto
521:     | FileSystem.FileSystem
522:     | Path.Path
523:     | HttpClient.HttpClient
524:     | Prompt.Environment
525:     | ServerConfig.ServerConfig
526:     | ServerEnvironment.ServerEnvironmentIdentity
527:   >,
528:   options?: {
529:     readonly quietLogs?: boolean;
530:   },
531: ) {
532:   const logLevel = yield* GlobalFlag.LogLevel;
533:   const config = yield* resolveCliAuthConfig(flags, logLevel, options);
534:   const minimumLogLevel = options?.quietLogs ? "Error" : config.logLevel;
535:   const layerRuntime = Layer.mergeAll(
536:     ServerSecretStore.layer,
537:     CliTokenManager.layer.pipe(
538:       Layer.provide(ServerSecretStore.layer),
539:       Layer.provide(ExternalLauncher.layer),
540:     ),
541:     RelayClient.layerCloudflared({ baseDir: config.baseDir }),
542:     EnvironmentAuth.layerRuntime,
543:     CliService.layer(config),
544:     RelayTracing.layerHeadlessRelayClient,
545:   ).pipe(
546:     Layer.provideMerge(FetchHttpClient.layer),
547:     Layer.provideMerge(ServerConfig.layer(config)),
548:     Layer.provide(Layer.succeed(References.MinimumLogLevel, minimumLogLevel)),
549:   );
550:   return yield* run.pipe(Effect.provide(layerRuntime));
551: });
552: 
553: const connectedAs = (identity: string | null): string => (identity ? ` as ${identity}` : "");
554: 
555: function formatRelayClientReady(version: string): string {
556:   return `✓ Relay client ready · cloudflared ${version}`;
557: }
558: 
559: const linkEnvironmentForConnect = Effect.fn("cloud.cli.link_environment")(function* (options: {
[Output truncated. Continue reading with offset: 560]
```

## Turn 5

**grep** (completed)

```json
{
  "pattern": "BootServiceUpdatePendingError\\(|BootServiceCommandError\\(",
  "path": "apps/server/src/cloud/bootService.ts"
}
```

Output:

```
Found 5 matches
/work/apps/server/src/cloud/bootService.ts:
  Line 625:       Effect.mapError((cause) => new BootServiceCommandError({ step, cause })),

  Line 629:           new BootServiceCommandError({

  Line 770:           ? new BootServiceCommandError({

  Line 817:             return yield* new BootServiceUpdatePendingError();

  Line 854:           return yield* new BootServiceUpdatePendingError();

```

## Turn 6

I checked all five candidates in `apps/server/src/cli/up.ts` and `apps/server/src/cli/service.ts`. Two are confirmed defects, two are duplicates of the first, and one is refuted.

**Confirmed: a broken newer service is reported as ready (35; 36 and 37 are the same defect).**
- `BootService.status` sets `current: false` whenever the service has a problem such as `service-stopped`. It also does so whenever the service runs a different version than this CLI. So a newer service is never "current", and its problems never reach `t3 up`.
- Line 231 skips repair purely on version: `const result = newer ? ({ changed: false } as const) : ...`.
- **Trigger:** an older CLI runs `t3 up` against a newer service that is stopped, with no route change (for example `t3 up --yes`).
- **Wrong result:** nothing is repaired or restarted, and no `t3 serve` fallback is printed. The summary still says "installed · t3@X" and tells the user to sign in on their phone.
- The old onboarding returned `"skipped"` here, so the user got the `t3 serve` instruction.

**Confirmed: `t3 up` updates and restarts a stale service without asking (38).**
- When the installed service is older, points at another base dir, or has a restart pending, line 233 calls `reconcileService()`. That reaches `service.install(options)`, which restarts the service with no prompt, even in an interactive terminal.
- This happens even for a run that only turns T3 Connect off (`--no-connect`).
- Running agent turns stop. The old onboarding asked "The installed T3 Code service needs an update or repair. Update it now?". The new code asks before a restart only in the `needsRestart` branch ("Restart T3 Code to apply this? Running agent turns stop.").

**Refuted: install and service-manager failures skip the `t3 serve` fallback (39).**
- These errors still reach the user as a failed command with their own message, so nothing is hidden or reported as working.
- The PR keeps the fallback for the case its regression test covered (prerequisite errors). Catching only two error types looks like a deliberate choice, and printing the extra hint would be an improvement rather than a fix.

```json
{"verdicts": [{"candidate": 35, "verdict": "confirmed", "file": "apps/server/src/cli/up.ts", "line": 231, "title": "A newer but broken (stopped/disabled) service is treated as ready with no repair or serve fallback", "body": "BootService.status sets `current` to false when `problems` is non-empty (e.g. service-stopped, service-disabled) or the version differs, so a newer service is never current and its problems are never looked at. In setUp, `const result = newer ? ({ changed: false } as const) : yield* CliService.reconcileService()...` skips reconciliation purely on version. Trigger: an older CLI runs `t3 up` (e.g. `t3 up --yes`, or interactive with routes unchanged) while a newer service is installed but stopped. needsRestart(current, routes) is false, so there is no restart and no printServeCommand fallback. The final output shows `installed · t3@<newer>` and next steps such as 'sign in to T3 Connect', although nothing is serving. The removed onboarding returned \"skipped\" for a newer service, which printed the `t3 serve` fallback instead of presenting it as ready.", "reason": "The newer-version shortcut ignores status.problems, and the routes are reported as usable while the service is down."}, {"candidate": 36, "verdict": "confirmed", "same_as": 35, "reason": "Same defect: the newer-version branch at line 231 treats a broken service as ready."}, {"candidate": 37, "verdict": "confirmed", "same_as": 35, "reason": "Same defect: the newer-version branch skips repair and the serve fallback."}, {"candidate": 38, "verdict": "confirmed", "file": "apps/server/src/cli/up.ts", "line": 233, "title": "t3 up silently reinstalls and restarts a non-current service, interrupting running agent turns", "body": "When the installed service is not current (older pinned version under `npx t3@latest up`, a unit for another base dir, or restart-pending), setUp calls `yield* CliService.reconcileService()`, which reaches `const plan = yield* service.install(options);` and restarts the unit with no confirmation, even when `interactive` is true and the run only changes T3 Connect (e.g. `t3 up --no-connect`). Running agent turns are killed and the service moves to the CLI's version. The same function asks before a restart only in the needsRestart branch ('Restart T3 Code to apply this? Running agent turns stop.'). The removed onboarding asked 'The installed T3 Code service needs an update or repair. Update it now?', and `t3 update` documents asking before restarting.", "reason": "An interactive update or repair that stops running turns happens without consent, unlike the old flow and the PR's own restart prompt."}, {"candidate": 39, "verdict": "refuted", "same_as": null, "reason": "Only BootServicePrerequisiteError and BootServiceUnsupportedError get the fallback; install, command, and update-pending errors propagate out of runCloudCommand as a failed command with their own message. The failure is reported honestly, nothing is presented as working, and the regression case (prerequisite errors) still prints the `t3 serve` fallback. Adding the hint for other errors is an improvement, not a defect."}]}
```
