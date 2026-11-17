# Session 15: verify

Model: anthropic/claude-opus-5-5 (high). Time: 1.0 min. Tokens: 22 input, 359305 cached, 4929 output.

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

[45] apps/server/src/cli/up.ts:245 Route flags still prompt for a restart
On a terminal, `t3 up --lan` or `t3 up --no-lan` prompts for confirmation when the setting changes. `interactive` depends only on `--yes` and TTY state, not on whether a route flag was supplied. This contradicts the documented noninteractive behavior of route flags and can block automation that has a TTY.

[46] apps/server/src/cli/up.ts:245 Route flags still prompt for a restart
With a TTY and an installed service, `t3 up --lan` or `t3 up --no-lan` prompts for restart confirmation whenever the route changes. The documented contract says any route flag asks nothing, so scripts run under a terminal can block awaiting input. The flow tests use non-TTY streams and do not exercise this branch.

[47] apps/server/src/cli/up.ts:256 A skipped service restart is reported as successful
`BootService.restart` can return `skipped`, for example when the installed unit points at a different base directory. This branch prints `Restarted the T3 Code service` for every outcome other than `queued`, even though no restart occurred and the requested route settings were not applied.

[48] apps/server/src/cli/up.ts:257 A skipped restart is reported as successful
`BootService.restart` can return `skipped` when the unit is absent or belongs to a different base directory. This branch prints `Restarted the T3 Code service` for every outcome other than `queued`, so a concurrent uninstall or a unit belonging to another home produces a false success and leaves the changed setting unapplied.

[49] apps/server/src/cli/up.ts:268 Next steps describe requested routes even when they cannot apply
If `service.env` sets `T3CODE_HOST`, the server ignores `T3CODE_LAN`, but the final instructions still use the requested `routes`. For example, `t3 up --no-lan` with `T3CODE_HOST=0.0.0.0` warns about the host and then says no other device can reach the machine, although the explicit host still exposes it. The same requested-route output is used after a declined restart or failed background setup.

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
  "offset": 150,
  "limit": 130
}
```

Output:

```
Read file apps/server/src/cli/up.ts, lines 150-279
150:   readonly yes: boolean;
151:   readonly headless: boolean;
152: }) {
153:   const { baseDir } = yield* ServerConfig.ServerConfig;
154:   const service = yield* BootService.BootService;
155:   const before = yield* readSetup();
156:   if (before.connect === null && Option.getOrElse(flags.connect, () => false)) {
157:     return yield* new CliError.UserError({
158:       cause: "connect",
159:       userMessage: "T3 Connect is unavailable in this build.",
160:     });
161:   }
162: 
163:   const current = { connect: before.connect === true, lan: before.lan };
164:   const plan = planRoutes({ ...before, installed: before.service.installed }, flags);
165:   const interactive = !flags.yes && interactiveTerminal();
166:   let routes = plan.routes;
167:   if (plan.ask.length > 0 && interactive) {
168:     if (before.service.installed) yield* Console.log(`Current setup\n${formatSetup(before)}\n`);
169:     const picked = yield* Prompt.run(
170:       Prompt.MultiSelect({
171:         message: "How can your other devices reach this machine?",
172:         choices: plan.ask.map((route) => ({
173:           ...CHOICES[route],
174:           value: route,
175:           selected: plan.routes[route],
176:         })),
177:       }),
178:     ).pipe(Effect.catchTags({ QuitError: () => Effect.succeed(null) }));
179:     if (picked === null) return yield* Console.log("Nothing changed.");
180:     routes = { connect: picked.includes("connect"), lan: picked.includes("lan") };
181:   } else if (plan.ask.length > 0 && !flags.yes && !before.service.installed) {
182:     return yield* new CliError.UserError({
183:       cause: "routes",
184:       userMessage: `Choose how your other devices reach this machine: ${
185:         before.connect === null ? "t3 up --lan" : "t3 up --connect, t3 up --lan, or both"
186:       }. --yes takes the default.`,
187:     });
188:   }
189:   if (!before.service.installed && !routes.connect && !routes.lan) {
190:     return yield* Console.log(formatNextSteps(routes));
191:   }
192: 
193:   if (routes.connect && !current.connect) {
194:     yield* Console.log("T3 Connect");
195:     const linked = yield* linkEnvironmentForConnect({
196:       headless: flags.headless,
197:       installRelayClient: true,
198:     });
199:     if (linked === null) return;
200:     yield* Console.log(`✓ Signed in${linked.identity ? ` as ${linked.identity}` : ""}\n`);
201:   }
202:   if (!routes.connect && current.connect) {
203:     yield* disconnectCloud({ clearAuthorization: false });
204:   }
205:   yield* CliService.writeServiceEnv(baseDir, { T3CODE_LAN: String(routes.lan) });
206:   if (before.host !== undefined) {
207:     yield* Console.warn(
208:       `service.env sets T3CODE_HOST=${before.host}, which decides where T3 Code listens. Remove it to use the local network choice.`,
209:     );
210:   }
211: 
212:   const printServeCommand = Effect.fn(function* (reason: string) {
213:     const serve = yield* resolveCliCommand("serve");
214:     yield* Console.log(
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
235:             BootServicePrerequisiteError: (error) => Effect.succeed({ failed: er
… (1909 more characters in traces.json.gz)
```

**grep** (completed)

```json
{
  "pattern": "skipped|queued|restarted",
  "path": "apps/server/src/cloud/bootService.ts"
}
```

Output:

```
Found 8 matches
/work/apps/server/src/cloud/bootService.ts:
  Line 500:      * another home's service is left alone, which resolves `skipped`. From

  Line 501:      * inside the service the restart can only be `queued` with the service

  Line 504:     readonly restart: Effect.Effect<"restarted" | "queued" | "skipped", BootServiceError>;

  Line 877:     if (Option.isNone(unit)) return "skipped" as const;

  Line 883:       return "skipped" as const;

  Line 886:     // finish before the queued stop tears it down.

  Line 889:       return "queued" as const;

  Line 896:     return "restarted" as const;

```

## Turn 2

**read** (completed)

```json
{
  "path": "apps/server/src/cloud/bootService.ts",
  "offset": 490,
  "limit": 20
}
```

Output:

```
Read file apps/server/src/cloud/bootService.ts, lines 490-509
490: 
491: export class BootService extends Context.Service<
492:   BootService,
493:   {
494:     readonly install: (options?: {
495:       readonly allowDowngrade?: boolean;
496:       readonly start?: boolean;
497:     }) => Effect.Effect<BootServicePlan, BootServiceError>;
498:     /**
499:      * Only when the unit serves this base dir: the unit name is per user, so
500:      * another home's service is left alone, which resolves `skipped`. From
501:      * inside the service the restart can only be `queued` with the service
502:      * manager, since the stop ends this process.
503:      */
504:     readonly restart: Effect.Effect<"restarted" | "queued" | "skipped", BootServiceError>;
505:     /**
506:      * Runs the operation with this home's service stopped; other homes are left alone.
507:      * Restores a previously enabled or loaded service even if stopping failed.
508:      * The operation's failure takes precedence over a restart failure.
509:      */
[Output truncated. Continue reading with offset: 510]
```

**read** (completed)

```json
{
  "path": "apps/server/src/cloud/bootService.ts",
  "offset": 865,
  "limit": 35
}
```

Output:

```
Read file apps/server/src/cloud/bootService.ts, lines 865-899
865:         cause._tag === "PlatformError" ? new BootServiceInstallError({ cause }) : cause,
866:       ),
867:       Effect.tapError(() =>
868:         installed && start ? runSteps(manager.restart).pipe(Effect.ignore) : Effect.void,
869:       ),
870:     );
871:     return plan;
872:   });
873: 
874:   const restart: BootService["Service"]["restart"] = Effect.gen(function* () {
875:     const manager = yield* requireManager;
876:     const unit = yield* fs.readFileString(unitPath).pipe(Effect.option);
877:     if (Option.isNone(unit)) return "skipped" as const;
878:     const installedBaseDir = bootServiceBaseDirOf(unit.value);
879:     if (
880:       installedBaseDir === undefined ||
881:       path.resolve(installedBaseDir) !== path.resolve(input.baseDir)
882:     ) {
883:       return "skipped" as const;
884:     }
885:     // Writes no state, and the launcher lets an update transition in flight
886:     // finish before the queued stop tears it down.
887:     if (runningInsideService && manager.handoff !== undefined) {
888:       yield* runSteps(manager.handoff);
889:       return "queued" as const;
890:     }
891:     yield* runSteps(manager.stop);
892:     yield* runSteps(manager.activate).pipe(
893:       Effect.tapError(() => runSteps(manager.restart).pipe(Effect.ignore)),
894:     );
895:     yield* fs.remove(restartPendingPath, { force: true });
896:     return "restarted" as const;
897:   }).pipe(
898:     Effect.mapError((cause) =>
899:       cause._tag === "PlatformError" ? new BootServiceInstallError({ cause }) : cause,
[Output truncated. Continue reading with offset: 900]
```

## Turn 3

**grep** (completed)

```json
{
  "pattern": "installed:|const status|installedBaseDir|bootServiceBaseDirOf",
  "path": "apps/server/src/cloud/bootService.ts"
}
```

Output:

```
Found 15 matches
/work/apps/server/src/cloud/bootService.ts:
  Line 65: export function bootServiceBaseDirOf(contents: string): string | undefined {

  Line 482:   readonly installed: boolean;

  Line 485:   readonly installedBaseDir?: string;

  Line 878:     const installedBaseDir = bootServiceBaseDirOf(unit.value);

  Line 880:       installedBaseDir === undefined ||

  Line 881:       path.resolve(installedBaseDir) !== path.resolve(input.baseDir)

  Line 911:     const installedBaseDir = bootServiceBaseDirOf(unit.value);

  Line 913:       installedBaseDir === undefined ||

  Line 914:       path.resolve(installedBaseDir) !== path.resolve(input.baseDir)

  Line 969:   const status: BootService["Service"]["status"] = Effect.gen(function* () {

  Line 971:       return { supported: false, installed: false, current: false, unitPath, logPath };

  Line 974:       return { supported: true, installed: false, current: false, unitPath, logPath };

  Line 986:     const installedBaseDir = bootServiceBaseDirOf(unit);

  Line 996:       installed: true,

  Line 998:       ...(installedBaseDir === undefined ? {} : { installedBaseDir }),

```

## Turn 4

**read** (completed)

```json
{
  "path": "apps/server/src/cloud/bootService.ts",
  "offset": 965,
  "limit": 45
}
```

Output:

```
Read file apps/server/src/cloud/bootService.ts, lines 965-1009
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
[Output truncated. Continue reading with offset: 1010]
```

## Turn 5

**read** (completed)

```json
{
  "path": "apps/server/src/cli/service.ts",
  "offset": 88,
  "limit": 35
}
```

Output:

```
Read file apps/server/src/cli/service.ts, lines 88-122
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
[Output truncated. Continue reading with offset: 123]
```

## Turn 6

**grep** (completed)

```json
{
  "pattern": "statePath =|unitPath =|restartPendingPath =",
  "path": "apps/server/src/cloud/bootService.ts"
}
```

Output:

```
Found 5 matches
/work/apps/server/src/cloud/bootService.ts:
  Line 216:   const unitPath = input.path.join(

  Line 294:   const unitPath = input.path.join(

  Line 573:   const unitPath = detectedManager?.unitPath ?? "";

  Line 575:   const statePath = path.join(input.baseDir, "runtime", SERVICE_STATE_FILE);

  Line 576:   const restartPendingPath = path.join(input.baseDir, "runtime", SERVICE_RESTART_PENDING_FILE);

```

## Turn 7

**read** (completed)

```json
{
  "path": "apps/server/src/cloud/bootService.ts",
  "offset": 800,
  "limit": 70
}
```

Output:

```
Read file apps/server/src/cloud/bootService.ts, lines 800-869
800:         "install",
801:         "--base-dir",
802:         // systemd expands $VAR in arguments (not in the executable path).
803:         input.baseDir.replaceAll("$", () => "$$"),
804:         ...(options?.allowDowngrade === true ? ["--allow-downgrade"] : []),
805:       ]);
806:       return { ...plan, handedOff: true };
807:     }
808:     if (installed && start) {
809:       yield* runSteps(manager.stop);
810:     }
811: 
812:     yield* Effect.gen(function* () {
813:       if (installed) {
814:         const previousStateText = yield* fs.readFileString(statePath).pipe(Effect.option);
815:         if (Option.isSome(previousStateText)) {
816:           if (serviceStateHasPendingUpdate(previousStateText.value)) {
817:             return yield* new BootServiceUpdatePendingError();
818:           }
819:           // Read the final version after stopping the launcher; a remote update may finish after the status check.
820:           const installedVersion = serviceStateActiveVersion(previousStateText.value);
821:           if (
822:             installedVersion !== undefined &&
823:             options?.allowDowngrade !== true &&
824:             compareExactServiceVersions(input.cliVersion, installedVersion) < 0
825:           ) {
826:             return yield* new BootServiceDowngradeRefusedError({
827:               installedVersion,
828:               targetVersion: input.cliVersion,
829:             });
830:           }
831:         }
832:       }
833:       yield* fs
834:         .makeDirectory(path.dirname(unitPath), { recursive: true })
835:         .pipe(Effect.mapError((cause) => new BootServiceInstallError({ cause })));
836:       // Files can match the new version even when activation fails; keep that install retryable.
837:       yield* fs.writeFileString(restartPendingPath, `${input.cliVersion}\n`, { mode: 0o600 });
838:       yield* writeDurably(
839:         statePath,
840:         // @effect-diagnostics-next-line preferSchemaOverJson:off - fixed launcher-owned document.
841:         `${JSON.stringify(
842:           {
843:             protocol: SERVICE_LAUNCHER_PROTOCOL,
844:             activeVersion: input.cliVersion,
845:           } satisfies ServiceState,
846:           null,
847:           2,
848:         )}\n`,
849:       );
850:       if (!start && installed) {
851:         // A concurrent remote update can overwrite launcher state; detect it before repointing the unit.
852:         const written = yield* fs.readFileString(statePath);
853:         if (serviceStateActiveVersion(written) !== input.cliVersion) {
854:           return yield* new BootServiceUpdatePendingError();
855:         }
856:       }
857:       yield* writeDurably(unitPath, manager.render(plan));
858: 
859:       if (start) {
860:         yield* runSteps(manager.activate);
861:         yield* fs.remove(restartPendingPath, { force: true });
862:       }
863:     }).pipe(
864:       Effect.mapError((cause) =>
865:         cause._tag === "PlatformError" ? new BootServiceInstallError({ cause }) : cause,
866:       ),
867:       Effect.tapError(() =>
868:         installed && start ? runSteps(manager.restart).pipe(Effect.ignore) : Effect.void,
869:       ),
[Output truncated. Continue reading with offset: 870]
```

## Turn 8

I checked each candidate against `apps/server/src/cli/up.ts` and `apps/server/src/cloud/bootService.ts`. The result is two real defects and two refuted candidates. The other one (48) is a duplicate of 47.

- **45 and 46 (route flags still prompt for a restart): refuted.** The "asks nothing" promise belongs to the route question: `planRoutes` returns `ask: []` whenever a route flag is given. The restart prompt is a separate confirmation, because a restart stops running agent turns. Skipping every prompt is the job of `--yes`, which is described as "Ask nothing." That flag also turns off the restart prompt (`interactive = !flags.yes && interactiveTerminal()`). Scripts that have a terminal can pass `--yes`. Candidate 46 describes the same thing.
- **47 and 48 (a skipped restart is reported as a success): confirmed.** `BootService.restart` can return `"skipped"`. It does this when the unit file is missing, or when the unit serves a different T3 home, and its own doc comment says so. `up.ts` treats every result except `"queued"` as success and prints "Restarted the T3 Code service." It sets `started` correctly, but the message is still wrong. One way to reach it: an older CLI runs on a home that has a newer version recorded, while the per-user unit points at another home. That takes the "newer version" branch, the restart returns `"skipped"`, and the CLI reports a restart that never happened. Candidate 48 is the same defect.
- **49 (next steps ignore `T3CODE_HOST`): confirmed.** When `service.env` sets `T3CODE_HOST`, the server ignores the local-network setting. The closing next steps still come from the requested routes. With `T3CODE_HOST=0.0.0.0`, running `t3 up --no-lan` without T3 Connect ends with "No other device can reach this machine," even though the machine still listens on every interface. The reverse case is wrong too: `--lan` with `T3CODE_HOST=127.0.0.1` tells the user to pair from another device that cannot reach it. The `T3CODE_HOST` warning printed earlier doesn't fix the incorrect claim about who can reach the machine.

```json
{"verdicts": [{"candidate": 45, "verdict": "refuted", "same_as": null, "reason": "The 'asks nothing' contract covers the route question only: planRoutes returns `ask: []` when any route flag is set. The restart confirmation is a separate safeguard because a restart stops running agent turns. `--yes` (\"Ask nothing.\") turns it off via `const interactive = !flags.yes && interactiveTerminal();`, so automation can pass --yes. This is deliberate design, not a defect."}, {"candidate": 46, "verdict": "refuted", "same_as": 45, "reason": "Same claim as 45. The restart confirmation is deliberately skipped only by --yes or a non-TTY, through `!interactive ||` at up.ts:246."}, {"candidate": 47, "verdict": "confirmed", "file": "apps/server/src/cli/up.ts", "line": 257, "title": "A skipped service restart is reported as \"Restarted the T3 Code service\"", "body": "BootService.restart is typed `\"restarted\" | \"queued\" | \"skipped\"`. It returns \"skipped\" when the unit file is missing (`if (Option.isNone(unit)) return \"skipped\"`) or serves another base dir (`path.resolve(installedBaseDir) !== path.resolve(input.baseDir)`). The unit path is per user, but the service state is per home. Trigger: the home has a newer activeVersion in its runtime state, so up.ts takes `newer ? ({ changed: false } as const)` and skips reconcile. Meanwhile the unit points at another home, or it was removed after the status check. When the route changes, needsRestart is true, restart returns \"skipped\", and up.ts prints `outcome === \"queued\" ? \"Restart queued...\" : \"Restarted the T3 Code service.\"`. The user is told the service restarted and the new T3CODE_LAN setting is live, but nothing was restarted and the change is not applied. The code even computes `started = outcome === \"restarted\"`, so it knows the difference but still prints success.", "reason": "The message branch treats \"skipped\" as success."}, {"candidate": 48, "verdict": "confirmed", "same_as": 47, "reason": "Same defect: the restart message ignores the \"skipped\" result."}, {"candidate": 49, "verdict": "confirmed", "file": "apps/server/src/cli/up.ts", "line": 269, "title": "Final next steps ignore T3CODE_HOST and misstate who can reach the machine", "body": "When service.env sets T3CODE_HOST, resolveServerConfig uses that host and ignores T3CODE_LAN (`Option.isNone(explicitHost) && mode === \"web\" && ...`). up.ts still writes T3CODE_LAN and ends with `formatNextSteps(routes)`, built from the requested routes. Trigger: T3CODE_HOST=0.0.0.0 in service.env, then `t3 up --no-lan` with T3 Connect off. Output: \"No other device can reach this machine. Run `t3` to use T3 Code here.\" But the server still listens on all interfaces. The reverse also happens: `--lan` with T3CODE_HOST=127.0.0.1 tells the user to pair from another device on the network, which cannot reach it. The earlier warning says T3CODE_HOST decides where T3 Code listens, but the final reachability claim is still false and misleading about exposure.", "reason": "Next steps come from requested routes, not from the effective host setting."}]}
```
