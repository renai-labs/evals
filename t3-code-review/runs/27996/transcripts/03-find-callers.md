# Session 3: find

Model: openai/gpt-6.1-terra (high). Time: 2.4 min. Tokens: 68439 input, 552960 cached, 2415 output.

## Prompt

````markdown
You are one of several reviewers of pull request #27996 in pingdotgg/t3code. Each reviewer has one job. Yours is below under "Your pass". Another reviewer verifies every candidate afterwards, so a wrong candidate costs nothing and a missed bug is the expensive mistake. Return every candidate with a nameable failure scenario, even when you are unsure.

# Pull request

feat(cli): t3 up asks how your other devices reach this machine

## Problem

Setting up a machine for your other devices meant choosing between `t3 serve`, `t3 service install`, and `t3 connect`, then editing `service.env`. The commands overlap, and their names do not say what they do. `t3 serve` in a terminal answers only on this machine. The background service runs the same `serve`, but it listens on the whole local network with a pairing code as the only lock ([#24588](https://github.com/pingdotgg/t3code/pull/24588)), and nothing tells you.

## Change

- **`t3 up` asks one question:** how can your other devices reach this machine? You choose T3 Connect, the local network, or both. Then it runs T3 Code as the background service.
  - Scripts and agents use `--connect` / `--no-connect`, `--lan` / `--no-lan`, or `--yes`. With any route flag, it asks nothing, and the routes you do not name stay as they are.
  - With no terminal and nothing set up, it stops and prints the flags to pass.
- **`t3 status`** shows the service, T3 Connect, and the local network together.
- **`t3 connect` is now `t3 up --connect`.** Its subcommands stay as they are.
- **New `T3CODE_LAN` setting, and `--lan` for `t3 serve`.**
  - A new background service gets `T3CODE_LAN=false`, so it answers only on this machine until you choose the local network.
  - A service installed before this change keeps listening on the local network. `t3 status` shows it as "on, the old default".
- **Running `t3 up` again restarts the service only when needed.** A restart happens only when a setting the service reads at start changed: the local network, or a new T3 Connect link. Turning T3 Connect off takes effect without a restart.
- **No background service:** when the machine cannot run one (Windows, or a missing prerequisite such as linger), `t3 up` prints the matching `t3 serve` command.
- **Help, installer, and docs point to `t3 up`.** `t3 start` is hidden from help, since it is the same as `t3`. This covers the help for `t3`, `t3 serve`, and `t3 service install`, the installer's last line, the `t3 pair` loopback note, and the user docs.

Output from the flow test, with a fake service that is installed and has the local network off:

```
$ t3 up --lan
Restarted the T3 Code service.

This machine
  Background service  installed · t3@0.1.5
  Local network       on

On a device on this network, add this machine with a code from `t3 pair`.
Change this with `t3 up`. See it with `t3 status`.
```

Run again with `--lan`, the service does not restart.

### Surfaces

- **CLI:** the only surface that changes.
- **Desktop:** keeps its own **Network access** switch, which is already off by default.
- **Web and mobile:** unchanged. The hosted app still says `npx t3 connect`, which still works.
- **Agents:** there is no MCP tool for setup. An agent can run `t3 up` with flags in a terminal you approve.

### Tests

- A `planRoutes` table covers the defaults, rerunning, and route flags.
- A `t3 up` flow test with a fake service covers: no restart when nothing changed, a restart when the local network opens, a new service, and the old default kept.
- `t3 service install` writes `T3CODE_LAN=false` only for a new service. This test fails without the fix.
- New `T3CODE_LAN` rows in the config host test.

[#26757](https://github.com/pingdotgg/t3code/pull/26757) (Tailscale sign-in) will be rebased onto this PR, and it will add Tailscale as a third choice in `t3 up`.

Made by Claude Opus 5.5 in Claude Code, running in T3 Code.

🤖 Generated with [Claude Code](https://claude.com/claude-code)


# Repository

The working directory is pingdotgg/t3code at commit 88d0f569d1b5c222586f282c0660ea40f877b248, the head of this pull request. The branch `main` is at 961026c6c98118a5017888a8cb6ed7078db140eb, where the pull request starts. The changes to review are `git diff main...HEAD`, shown under "Diff" below. You can read any file, run commands and tests, read the git history and use the web. GitHub and its mirrors are blocked. `rg` (ripgrep) is installed. Dependencies are installed: when a suspicion can be tested, write a few lines under `/tmp/hunt` or a small test beside the code and run it with the repository's test runner, then delete what you added.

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

The folder `.review-history/` has notes on the past of the changed files, from main before 2026-10-27: earlier fixes, the tests that they added, and earlier bot review comments with their outcome. Each note is at the path of its source file plus `.md`. `.review-history/INDEX.md` lists them. Before you finish with a changed file, read its note. Check if this change breaks an earlier fix again or makes the same mistake in new code. Use the test names as edge cases to check. A note is a lead, not a finding: report only what the current code shows.

# Your pass

For every function the diff changes or adds, `rg` its name and list every caller and every callee. Read each caller: does the new precondition, return shape, error or ordering break it? Read each callee: does the change call something that cannot handle this input? Apply the specificity principle: a check must be as specific as the action it guards. When the code checks a general property and then performs a specific operation, enumerate every target that passes the check and confirm each supports that operation. Also look for code that is written and tested but reached by nothing in production.

Go through every changed file before you answer. Do not stop after the first candidate. Test code, mocks and evaluation harnesses are in scope: a mock that behaves differently from the real implementation, or an assertion that cannot fail, is a bug.

# Rules

1. The evaluation is frozen at 2026-10-30T23:14:33-07:00, when this commit was pushed for review.
2. Do not read the review comments, discussion or later commits of pull request #27996, on GitHub or anywhere else.
3. Do not use content created after 2026-10-30T23:14:33-07:00.
4. Your full trace is published and checked against these rules.

# Output

End your answer with one JSON code block, and nothing after it:

```json
{"candidates": [{"file": "path/from/repository/root", "line": 123, "title": "one line", "body": "the trigger, the wrong result, and the evidence you have", "sure": 3}]}
```

`sure` is 1 to 5. An empty list is a valid answer only after you went through every changed file.

````

## Turn 1

Thinking:

```
**Inspecting rapidly**
```

**shell** (completed)

```sh
git diff --name-only main...HEAD
```

Output:

```
apps/server/src/binCli.ts
apps/server/src/cli/config.test.ts
apps/server/src/cli/config.ts
apps/server/src/cli/connect.ts
apps/server/src/cli/pair.ts
apps/server/src/cli/server.ts
apps/server/src/cli/service.test.ts
apps/server/src/cli/service.ts
apps/server/src/cli/up.test.ts
apps/server/src/cli/up.ts
docs/user/background-service.md
docs/user/faq.md
docs/user/install.md
docs/user/remote-access.md
scripts/install.ps1
scripts/install.sh

```

## Turn 2

**shell** (completed)

```sh
for f in apps/server/src/binCli.ts apps/server/src/cli/{config.test.ts,config.ts,connect.ts,pair.ts,server.ts,service.test.ts,service.ts,up.test.ts,up.ts} docs/user/{background-service.md,faq.md,install.md,remote-access.md} scripts/{install.ps1,install.sh}; do if [ -f ".review-history/$f.md" ]; then printf '\n%s\n' "$f"; cat ".review-history/$f.md"; fi; done
```

Output:

```

apps/server/src/binCli.ts
# apps/server/src/binCli.ts

This note comes from main before 2026-10-27. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-10-19. ACP Registry loads on networks with slow IPv4 connects. Tests: "raises a default below the floor to 1000 ms", "keeps a larger configured timeout".
- 2026-10-15. A dropped HTTP/2 connection no longer crashes the server. Tests: "makes the global dispatcher negotiate HTTP/1.1 and keeps the env proxy agent".
- 2026-10-04. Reject accidental server launches. Tests: "rejects unknown command words without creating a home or project", "shows help without creating state", "refuses manual startup over a live server before creating directories", "keeps stale records and supervised startup out of the manual launch preflight".

Past bot comments:
- Lines changed later. High. `runCli()` always resets Node's auto-select-family attempt timeout to `1_000` ms, so a longer value configured with `--network-family-autoselection-attempt-timeout` or `NODE_OPTIONS` is silently ignored and slow IPv4 connections can still be abandoned. Reply: Valid.
- Lines changed later. Minor. Expose a safe registry failure reason. Reply: Out of scope for this PR.

apps/server/src/cli/config.ts
# apps/server/src/cli/config.ts

This note comes from main before 2026-10-27. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-10-18. Allow restarts when a stale runtime record matches the server pid.
- 2026-10-04. Reject accidental server launches. Tests: "rejects unknown command words without creating a home or project", "shows help without creating state", "refuses manual startup over a live server before creating directories", "keeps stale records and supervised startup out of the manual launch preflight".

Past bot comments:
- Lines changed later. Medium. Selecting an `OTEL_EXPORTER_OTLP_*_ENDPOINT` at line 259 drops the standard OTLP headers and protocol settings, so authenticated collectors receive no credentials and protobuf-only collectors receive `http/json` payloads instead of the specification's default `http/protobuf`. Reply: an OTEL-configured signal now takes OTEL_EXPORTER_OTLP_{SIGNAL}_HEADERS/PROTOCOL, then the generic ones, with http/protobuf as the default the specification names.
- Lines changed later. Major. Honor standard OTLP export settings for OTEL endpoints. Reply: per-signal headers and protocol win over the generic ones.

apps/server/src/cli/connect.ts
# apps/server/src/cli/connect.ts

This note comes from main before 2026-10-27. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-10-22. No more em dashes in product copy.
- 2026-10-19. `t3 update` and `t3 service restart` run from inside T3 no longer leave the service stopped. Tests: "reports pending onboarding until the handed-off service is ready", "restart from inside the service says the restart is only queued", "install reports a handed-off switch as pending", "hands the whole install to systemd without changing the running service".
- 2026-10-18. Warn when connect unlink leaves the relay record. Tests: "warns to deregister when unlink has no stored CLI authorization", "points a failed relay unlink at retry and account deregistration".
- 2026-10-14. A deregistered T3 Connect host shows it was removed and offers a relink. Tests: "drops only a revoked link, keeping the sign-in and preferences", "marks a link the relay rejects as revoked without dropping or replacing it", "does not mark a link that was replaced while its rejection was in flight", "clears the revoked mark when the environment is linked again".
- 2026-09-04. Diagnose incomplete headless server setup. Tests: "explains an incomplete nightly installation and keeps repair on its installed version", "suggests the newer 
… (14553 more characters in traces.json.gz)
```

## Turn 3

Thinking:

```
**Checking default connect behavior**
```

I’m tracing the new setup flow against the actual service and cloud lifecycle, including reruns after interrupted or deferred changes.

**shell** (completed)

```sh
rg -n 'readCliDesiredCloudLink|readCliDesiredLinkMode|setCliDesiredCloudLink|linkEnvironmentForConnect|waitForReachability|reconcileService|readServiceEnv|writeServiceEnv|resolveServiceLauncherMode|service\.restart|hasCloudPublicConfig' apps/server/src/{cli,cloud} | head -180
```

Output:

```
apps/server/src/cloud/CliState.test.ts:47:      assert.isFalse(yield* CliState.readCliDesiredCloudLink);
apps/server/src/cloud/CliState.test.ts:48:      yield* CliState.setCliDesiredCloudLink(true);
apps/server/src/cloud/CliState.test.ts:49:      assert.isTrue(yield* CliState.readCliDesiredCloudLink);
apps/server/src/cloud/CliState.test.ts:56:      assert.isFalse(yield* CliState.readCliDesiredCloudLink);
apps/server/src/cloud/CliState.test.ts:77:      yield* CliState.setCliDesiredCloudLink(true);
apps/server/src/cloud/CliState.test.ts:90:      assert.isTrue(yield* CliState.readCliDesiredCloudLink);
apps/server/src/cloud/CliState.test.ts:98:      assert.equal(yield* CliState.readCliDesiredLinkMode, "managed");
apps/server/src/cloud/CliState.test.ts:100:      yield* CliState.setCliDesiredCloudLink(true, "publish_only");
apps/server/src/cloud/CliState.test.ts:101:      assert.isTrue(yield* CliState.readCliDesiredCloudLink);
apps/server/src/cloud/CliState.test.ts:102:      assert.equal(yield* CliState.readCliDesiredLinkMode, "publish_only");
apps/server/src/cloud/CliState.test.ts:104:      yield* CliState.setCliDesiredCloudLink(true, "managed");
apps/server/src/cloud/CliState.test.ts:105:      assert.equal(yield* CliState.readCliDesiredLinkMode, "managed");
apps/server/src/cloud/CliState.test.ts:108:      assert.isTrue(yield* CliState.readCliDesiredCloudLink);
apps/server/src/cloud/CliState.test.ts:109:      assert.equal(yield* CliState.readCliDesiredLinkMode, "managed");
apps/server/src/cloud/CliState.test.ts:111:      yield* CliState.setCliDesiredCloudLink(false);
apps/server/src/cloud/CliState.test.ts:112:      assert.equal(yield* CliState.readCliDesiredLinkMode, "managed");
apps/server/src/cloud/serviceLauncherClient.ts:133:export const resolveServiceLauncherMode = Effect.fn("cloud.service_launcher_client.resolve_mode")(
apps/server/src/cloud/publicConfig.ts:207:export const hasCloudPublicConfig = Boolean(
apps/server/src/cli/service.ts:66:export const readServiceEnv = Effect.fn("cli.service.read_env")(function* (baseDir: string) {
apps/server/src/cli/service.ts:76:export const writeServiceEnv = Effect.fn("cli.service.write_env")(function* (
apps/server/src/cli/service.ts:81:  const current = yield* readServiceEnv(baseDir);
apps/server/src/cli/service.ts:88:export const reconcileService = Effect.fn("cli.service.reconcile")(function* (options?: {
apps/server/src/cli/service.ts:100:    const { entries } = yield* readServiceEnv(baseDir);
apps/server/src/cli/service.ts:102:      yield* writeServiceEnv(baseDir, { T3CODE_LAN: "false" });
apps/server/src/cli/service.ts:210:        const result = yield* reconcileService({ allowDowngrade: flags.allowDowngrade });
apps/server/src/cli/service.ts:236:        const result = yield* reconcileService({ allowDowngrade: flags.allowDowngrade });
apps/server/src/cli/service.ts:259:        const outcome = yield* service.restart;
apps/server/src/cloud/CliState.ts:24:export const readCliDesiredCloudLink = Effect.gen(function* () {
apps/server/src/cloud/CliState.ts:29:export const readCliDesiredLinkMode = Effect.gen(function* () {
apps/server/src/cloud/CliState.ts:40:export const setCliDesiredCloudLink = Effect.fn("cloud.cli_state.set_desired")(function* (
apps/server/src/cli/config.ts:26:import { resolveServiceLauncherMode } from "../cloud/serviceLauncherClient.ts";
apps/server/src/cli/config.ts:432:      : yield* resolveServiceLauncherMode().pipe(
apps/server/src/cloud/bootService.ts:901:    Effect.withSpan("cloud.boot_service.restart"),
apps/server/src/cli/up.ts:14:import { hasCloudPublicConfig } from "../cloud/publicConfig.ts";
apps/server/src/cli/up.ts:22:  linkEnvironmentForConnect,
apps/server/src/cli/up.ts:24:  waitForReachability,
apps/server/src/cli/up.ts:46:  const { entries } = yield* CliService.readServiceEnv(baseDir);
apps/server/src/cli/up.ts:51:  const connect = hasCloudPublicConfig
apps/server/src/cli/up.ts:52:    ? (yield* CliState.readCliDesiredCloudLink) &&
apps/server/src/cli/up.
… (2582 more characters in traces.json.gz)
```

## Turn 4

**read** (completed)

```json
{
  "path": "apps/server/src/cloud/bootService.ts",
  "offset": 750,
  "limit": 165
}
```

Output:

```
Read file apps/server/src/cloud/bootService.ts, lines 750-914
750:                   cause,
751:                 }),
752:             ),
753:             Effect.flatMap((result) => {
754:               const reportedVersion = /\bv(\S+)\s*$/.exec(result.stdout)?.[1];
755:               return result.code === 0 && reportedVersion === input.cliVersion
756:                 ? Effect.void
757:                 : Effect.fail(
758:                     new PinnedRuntimeInstallError({
759:                       step: "verifying the pinned t3 runtime",
760:                       exitCode: Number(result.code),
761:                       stdoutLength: result.stdout.length,
762:                       stderrLength: result.stderr.length,
763:                     }),
764:                   );
765:             }),
766:           ),
767:     }).pipe(
768:       Effect.mapError((error) =>
769:         error._tag === "PinnedRuntimeInstallError"
770:           ? new BootServiceCommandError({
771:               step: error.step,
772:               exitCode: error.exitCode,
773:               stdoutLength: error.stdoutLength,
774:               stderrLength: error.stderrLength,
775:               cause: error,
776:             })
777:           : new BootServiceInstallError({ cause: error }),
778:       ),
779:     );
780:     const installed = yield* fs
781:       .exists(unitPath)
782:       .pipe(Effect.mapError((cause) => new BootServiceInstallError({ cause })));
783:     // With start=false, changing startup-only files is safe except during a remote update,
784:     // when the launcher also writes its state file.
785:     const start = options?.start !== false;
786:     if (installed && start && runningInsideService && manager.kind === "systemd") {
787:       // Stopping the unit from inside it kills this process before the start.
788:       // A transient unit runs the same install from outside, stop first, so it
789:       // still serialises with a remote update the launcher may be starting.
790:       yield* runStep("handing the install to a transient unit", "systemd-run", [
791:         "--user",
792:         "--collect",
793:         "--quiet",
794:         // Transient properties reach systemd literally, unlike unit-file specifiers.
795:         `--property=StandardOutput=append:${logPath}`,
796:         `--property=StandardError=append:${logPath}`,
797:         `--setenv=${BOOT_SERVICE_UNIT_ENV}=`,
798:         runtimePaths.entryPath,
799:         "service",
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
834: 
… (3795 more characters in traces.json.gz)
```

## Turn 5

Thinking:

```
**Checking service status**
```

**shell** (completed)

```sh
rg -n 'const status|current:|installed:|problems|requireManager|service.env|parseEnv' apps/server/src/cloud/{bootService.ts,serviceLauncher*}
```

Output:

```
apps/server/src/cloud/bootService.ts:482:  readonly installed: boolean;
apps/server/src/cloud/bootService.ts:483:  readonly current: boolean;
apps/server/src/cloud/bootService.ts:486:  readonly problems?: ReadonlyArray<BootServiceProblem>;
apps/server/src/cloud/bootService.ts:604:  const requireManager = Effect.suspend(() =>
apps/server/src/cloud/bootService.ts:665:  const readSystemdProblems = Effect.fn("cloud.boot_service.read_systemd_problems")(function* (
apps/server/src/cloud/bootService.ts:672:    const problems: BootServiceProblem[] = [];
apps/server/src/cloud/bootService.ts:673:    if (!succeeded(manager)) problems.push("user-manager-unavailable");
apps/server/src/cloud/bootService.ts:676:      problems.push(lingering === "no" ? "linger-disabled" : "linger-unavailable");
apps/server/src/cloud/bootService.ts:690:        problems.push("service-disabled");
apps/server/src/cloud/bootService.ts:692:      if (!succeeded(active)) problems.push("service-stopped");
apps/server/src/cloud/bootService.ts:694:    return problems;
apps/server/src/cloud/bootService.ts:698:    const problems = yield* readSystemdProblems(false);
apps/server/src/cloud/bootService.ts:699:    const unavailable = problems.find((problem) => problem !== "linger-disabled");
apps/server/src/cloud/bootService.ts:701:    if (!problems.includes("linger-disabled")) return;
apps/server/src/cloud/bootService.ts:719:    const manager = yield* requireManager;
apps/server/src/cloud/bootService.ts:875:    const manager = yield* requireManager;
apps/server/src/cloud/bootService.ts:954:    const manager = yield* requireManager;
apps/server/src/cloud/bootService.ts:969:  const status: BootService["Service"]["status"] = Effect.gen(function* () {
apps/server/src/cloud/bootService.ts:971:      return { supported: false, installed: false, current: false, unitPath, logPath };
apps/server/src/cloud/bootService.ts:974:      return { supported: true, installed: false, current: false, unitPath, logPath };
apps/server/src/cloud/bootService.ts:991:    const problems: BootServiceProblem[] =
apps/server/src/cloud/bootService.ts:993:    if (yield* fs.exists(restartPendingPath)) problems.push("restart-pending");
apps/server/src/cloud/bootService.ts:996:      installed: true,
apps/server/src/cloud/bootService.ts:999:      problems,
apps/server/src/cloud/bootService.ts:1000:      current:
apps/server/src/cloud/bootService.ts:1001:        problems.length === 0 &&

```

## Turn 6

**read** (completed)

```json
{
  "path": "apps/server/src/cli/connect.ts",
  "offset": 360,
  "limit": 240
}
```

Output:

```
Read file apps/server/src/cli/connect.ts, lines 360-599
360: }
361: 
362: /**
363:  * Waits for the server that `t3 connect` just started to prove other devices
364:  * can reach it, so a broken tunnel fails setup instead of looking green.
365:  */
366: export const waitForReachability = Effect.fn("cloud.cli.wait_for_reachability")(function* () {
367:   yield* Console.log("\nChecking that other devices can reach this machine...");
368:   const deadline =
369:     (yield* Clock.currentTimeMillis) + Duration.toMillis(CLOUD_CLI_REACHABILITY_WAIT);
370:   let last: EnvironmentConnectReachability | null = null;
371:   while (true) {
372:     last = (yield* checkLiveReachability()) ?? last;
373:     if (last?.status === "reachable") {
374:       yield* Console.log(
375:         `✓ Other devices can reach this machine · ${formatConnectReachable(last)}`,
376:       );
377:       return;
378:     }
379:     if ((yield* Clock.currentTimeMillis) >= deadline) break;
380:     yield* Effect.sleep(CLOUD_CLI_REACHABILITY_RETRY);
381:   }
382:   yield* Console.error(
383:     formatAlertBox(
384:       last === null
385:         ? "✕ Could not check T3 Connect\n  The T3 server on this machine did not answer.\n  Fix: run `t3 service status`, then `t3 connect status`."
386:         : formatReachabilityFailure(last),
387:     ),
388:   );
389:   yield* Effect.sync(() => {
390:     process.exitCode = 1;
391:   });
392: });
393: 
394: type RelayUnlinkResult =
395:   | { readonly status: "not-authenticated" }
396:   | { readonly status: "revoked" }
397:   | { readonly status: "not-linked" };
398: 
399: type CloudDisconnectOperation = "live-server-unlink" | "relay-environment-unlink";
400: 
401: const logCloudDisconnectFailure = (
402:   operation: CloudDisconnectOperation,
403:   clearAuthorization: boolean,
404:   cause: Cause.Cause<unknown>,
405: ) =>
406:   Effect.logWarning("T3 Connect disconnect operation failed.").pipe(
407:     Effect.annotateLogs({
408:       operation,
409:       clearAuthorization,
410:       cause: Cause.pretty(cause),
411:     }),
412:   );
413: 
414: const unlinkRelayEnvironment = Effect.fn("cloud.cli.unlink_relay_environment")(function* () {
415:   const tokens = yield* CliTokenManager.CloudCliTokenManager;
416:   const token = yield* tokens.getExisting;
417:   if (Option.isNone(token)) {
418:     return { status: "not-authenticated" } satisfies RelayUnlinkResult;
419:   }
420: 
421:   const environment = yield* ServerEnvironment.ServerEnvironmentIdentity;
422:   const environmentId = yield* environment.getEnvironmentId;
423:   const relayUrl = yield* relayUrlConfig;
424:   const httpClient = yield* HttpClient.HttpClient;
425:   const response = yield* HttpClientRequest.delete(
426:     `${relayUrl}/v1/client/environment-links/${encodeURIComponent(environmentId)}`,
427:   ).pipe(
428:     HttpClientRequest.bearerToken(token.value.accessToken),
429:     httpClient.execute,
430:     Effect.flatMap(filterRelayResponse),
431:     Effect.flatMap(HttpClientResponse.schemaBodyJson(RelayOkResponse)),
432:     withRelayClientTracing,
433:   );
434:   return response.ok
435:     ? ({ status: "revoked" } satisfies RelayUnlinkResult)
436:     : ({ status: "not-linked" } satisfies RelayUnlinkResult);
437: });
438: 
439: /**
440:  * Prints the local disconnect outcome, then whether the relay record was revoked.
441:  * A missing CLI login or a failed relay DELETE leaves that record registered, so
442:  * those outcomes warn to deregister it from the T3 Connect account page.
443:  */
444: const reportCloudDisconnectResults = Effect.fn("cloud.cli.report_disconnect_results")(
445:   function* (input: {
446:     readonly clearAuthorization: boolean;
447:     readonly liveResult: LiveCloudActionResult;
448:     readonly relayResult: Exit.Exit<RelayUnlinkResult, unknown>;
449:   }) {
450:     if (input.liveResult.status === "failed") {
451:       yield* logCloudDisconnectFailure(
452:         "live-server-unlink",
453:         input.clear
… (6196 more characters in traces.json.gz)
```

## Turn 7

Thinking:

```
**Reporting connection-state behavior**
```

**read** (completed)

```json
{
  "path": "apps/server/src/cli/invocation.ts"
}
```

Output:

```
Read file apps/server/src/cli/invocation.ts, lines 1-202
1: import * as Effect from "effect/Effect";
2: import * as FileSystem from "effect/FileSystem";
3: import * as Option from "effect/Option";
4: import * as Path from "effect/Path";
5: import * as Schema from "effect/Schema";
6: 
7: import type { ServerInstallation } from "@t3tools/contracts";
8: import * as HostProcess from "@t3tools/shared/HostProcess";
9: import { resolveCommandPath } from "@t3tools/shared/shell";
10: 
11: import packageJson from "../../package.json" with { type: "json" };
12: 
13: export type CliRunner = "npx" | "pnpm dlx" | "bunx";
14: 
15: /** Detection is best-effort; callers must fail closed to a plain `t3` command. */
16: function detectCliRunner(entryPath: string): CliRunner | null {
17:   const path = entryPath.replaceAll("\\", "/");
18:   if (path.includes("/_npx/")) {
19:     return "npx";
20:   }
21:   if (
22:     path.includes("/pnpm/dlx/") ||
23:     path.includes("/.pnpm/dlx/") ||
24:     path.includes("/pnpm-cache/dlx/")
25:   ) {
26:     return "pnpm dlx";
27:   }
28:   if (path.includes("/.bun/install/cache/") || path.includes("/bunx-")) {
29:     return "bunx";
30:   }
31:   return null;
32: }
33: 
34: const InstallManifest = Schema.Struct({
35:   name: Schema.String,
36:   version: Schema.String,
37:   bin: Schema.optionalKey(Schema.Struct({ t3: Schema.String })),
38: });
39: const decodeInstallManifest = Schema.decodeUnknownEffect(Schema.fromJsonString(InstallManifest));
40: 
41: /**
42:  * `T3CODE_NPM_LAUNCHER_PATH` is inherited by child shells, so accept it only for this package
43:  * version to avoid claiming another `t3` invocation is the npm install.
44:  */
45: export const resolveEntryPath = Effect.gen(function* () {
46:   const npmLauncher = (yield* HostProcess.Environment).T3CODE_NPM_LAUNCHER_PATH?.trim();
47:   if (npmLauncher) {
48:     const fs = yield* FileSystem.FileSystem;
49:     const path = yield* Path.Path;
50:     const manifest = yield* fs
51:       .readFileString(path.join(path.dirname(npmLauncher), "../package.json"))
52:       .pipe(Effect.flatMap(decodeInstallManifest), Effect.option);
53:     if (
54:       Option.isSome(manifest) &&
55:       manifest.value.name === "t3" &&
56:       manifest.value.version === packageJson.version
57:     ) {
58:       return npmLauncher;
59:     }
60:   }
61:   if (yield* HostProcess.IsExecutable) return yield* HostProcess.ExecutablePath;
62:   return (yield* HostProcess.Arguments)[1] ?? "";
63: });
64: 
65: export const resolveServerInstallation = Effect.gen(function* () {
66:   const fs = yield* FileSystem.FileSystem;
67:   const path = yield* Path.Path;
68:   const platform = yield* HostProcess.Platform;
69:   const entry = yield* fs.realPath(yield* resolveEntryPath);
70:   const match = /^(.*)\/lib\/node_modules\/t3\/(?:dist\/bin\.mjs|bin\/t3\.mjs)$/.exec(entry);
71:   if (!match) {
72:     const runner = detectCliRunner(entry);
73:     return runner === null
74:       ? null
75:       : ({ kind: runner === "pnpm dlx" ? "pnpm-dlx" : runner } satisfies ServerInstallation);
76:   }
77:   if (platform === "win32") return null;
78:   const prefix = match[1] || "/";
79:   if (
80:     prefix.includes("/node_modules/") ||
81:     /\/(?:Cellar|Caskroom)\//i.test(prefix) ||
82:     /\/mise\/installs\/(?!node\/)[^/]+\//.test(prefix)
83:   )
84:     return null;
85: 
86:   const packageRoot = path.join(prefix, "lib/node_modules/t3");
87:   const manifest = yield* fs
88:     .readFileString(path.join(packageRoot, "package.json"))
89:     .pipe(Effect.flatMap(decodeInstallManifest));
90:   if (manifest.name !== "t3" || !manifest.bin) return null;
91:   const bin = yield* fs.realPath(path.join(packageRoot, manifest.bin.t3));
92:   const globalBin = yield* fs.realPath(path.join(prefix, "bin/t3"));
93:   if (globalBin !== bin || bin !== entry) return null;
94:   return { kind: "npm-global", prefix } satisfies ServerInstallation;
95: }).pipe(Effect.orElseSucceed(() => null));
96: 
9
… (4802 more characters in traces.json.gz)
```

## Turn 8

Thinking:

```
**Inspecting launcher env precedence**
```

**shell** (completed)

```sh
rg -n 'parseEnv|SERVICE_ENV_FILE|serviceEnv' apps/server/src/cloud packages | head -80
```

Output:

```
apps/server/src/cloud/bootService.test.ts:18:  SERVICE_ENV_FILE,
apps/server/src/cloud/bootService.test.ts:471:        const envPath = path.join(baseDir, SERVICE_ENV_FILE);
apps/server/src/cloud/serviceProtocol.ts:6:export const SERVICE_ENV_FILE = "service.env";
packages/client-runtime/src/state/runtime.ts:486:function parseEnvironmentRpcKey<Input>(key: string): {
packages/client-runtime/src/state/runtime.ts:667:    const target = parseEnvironmentRpcKey<Input>(key);
packages/client-runtime/src/state/runtime.ts:814:    const target = parseEnvironmentRpcKey<Input>(key);

```

## Turn 9

**shell** (completed)

```sh
rg -n 'SERVICE_ENV_FILE|parseEnv\(' apps/server/src | head -100
```

Output:

```
apps/server/src/serviceLauncher.ts:24:  SERVICE_ENV_FILE,
apps/server/src/serviceLauncher.ts:100:    contents = await NodeFSP.readFile(NodePath.join(baseDir, SERVICE_ENV_FILE), "utf8");
apps/server/src/serviceLauncher.ts:105:  for (const [name, value] of Object.entries(NodeUtil.parseEnv(contents))) {
apps/server/src/serviceLauncher.test.ts:25:  SERVICE_ENV_FILE,
apps/server/src/serviceLauncher.test.ts:149:          path.join(root, SERVICE_ENV_FILE),
apps/server/src/serviceLauncher.test.ts:317:      const envPath = path.join(root, SERVICE_ENV_FILE);
apps/server/src/cli/service.ts:15:import { compareExactServiceVersions, SERVICE_ENV_FILE } from "../cloud/serviceProtocol.ts";
apps/server/src/cli/service.ts:68:  const path = (yield* Path.Path).join(baseDir, SERVICE_ENV_FILE);
apps/server/src/cli/service.ts:70:  const entries = Object.entries(NodeUtil.parseEnv(contents)).flatMap(([key, value]) =>
apps/server/src/cloud/bootService.test.ts:18:  SERVICE_ENV_FILE,
apps/server/src/cloud/bootService.test.ts:471:        const envPath = path.join(baseDir, SERVICE_ENV_FILE);
apps/server/src/cloud/serviceProtocol.ts:6:export const SERVICE_ENV_FILE = "service.env";

```

## Turn 10

**read** (completed)

```json
{
  "path": "apps/server/src/serviceLauncher.ts",
  "offset": 88,
  "limit": 40
}
```

Output:

```
Read file apps/server/src/serviceLauncher.ts, lines 88-127
88:   "T3CODE_HOME",
89:   "T3_BOOT_SERVICE_UNIT",
90:   SERVICE_LAUNCHER_CONTEXT_ENV,
91: ]);
92: 
93: export async function readServiceEnvironment(
94:   baseDir: string,
95:   inherited: NodeJS.ProcessEnv = process.env,
96: ): Promise<NodeJS.ProcessEnv> {
97:   const environment = { ...inherited };
98:   let contents: string;
99:   try {
100:     contents = await NodeFSP.readFile(NodePath.join(baseDir, SERVICE_ENV_FILE), "utf8");
101:   } catch (cause) {
102:     if (cause instanceof Error && "code" in cause && cause.code === "ENOENT") return environment;
103:     throw cause;
104:   }
105:   for (const [name, value] of Object.entries(NodeUtil.parseEnv(contents))) {
106:     if (
107:       /^[A-Za-z_][A-Za-z0-9_]*$/.test(name) &&
108:       !MANAGED_SERVICE_ENV_NAMES.has(name.toUpperCase())
109:     ) {
110:       environment[name] = value;
111:     }
112:   }
113:   return environment;
114: }
115: 
116: // Opened read-write: Windows refuses to flush a handle without write access.
117: async function syncFile(filePath: string): Promise<void> {
118:   const handle = await NodeFSP.open(filePath, "r+");
119:   try {
120:     await handle.sync();
121:   } finally {
122:     await handle.close();
123:   }
124: }
125: 
126: // Fsync makes renames durable; Windows returns EPERM and NTFS journals them itself.
127: async function syncDirectory(directory: string): Promise<void> {
[Output truncated. Continue reading with offset: 128]
```

## Turn 11

Thinking:

```
**Checking connect-state edge cases**
```

**shell** (completed)

```sh
rg -n 'revoked|dropRevokedCloudLink' apps/server/src/cloud/{CliState.ts,CloudLink.ts} apps/server/src/cli/connect.ts
```

Output:

```
apps/server/src/cli/connect.ts:146:  readonly revoked: boolean;
apps/server/src/cli/connect.ts:186:  const provisioned = status.revoked
apps/server/src/cli/connect.ts:195:    : status.revoked
apps/server/src/cli/connect.ts:396:  | { readonly status: "revoked" }
apps/server/src/cli/connect.ts:435:    ? ({ status: "revoked" } satisfies RelayUnlinkResult)
apps/server/src/cli/connect.ts:440: * Prints the local disconnect outcome, then whether the relay record was revoked.
apps/server/src/cli/connect.ts:476:        "The relay-side environment record was not revoked.\nDeregister it from the T3 Connect page of your T3 account, or run `t3 connect login` and retry.",
apps/server/src/cli/connect.ts:478:    } else if (input.relayResult.value.status === "revoked") {
apps/server/src/cli/connect.ts:582:  if (yield* CliState.dropRevokedCloudLink) {
apps/server/src/cli/connect.ts:662:          revoked,
apps/server/src/cli/connect.ts:685:          revoked: Option.isSome(cloudUserId) && Option.isSome(revoked),
apps/server/src/cloud/CloudLink.ts:413:  | { readonly status: "not_linked" | "superseded" | "revoked" }
apps/server/src/cloud/CloudLink.ts:1038:                Effect.map((marked) => (marked ? ("revoked" as const) : ("superseded" as const))),
apps/server/src/cloud/CloudLink.ts:1043:    if (registered === "revoked" || registered === "superseded") {
apps/server/src/cloud/CloudLink.ts:1273:      revoked,
apps/server/src/cloud/CloudLink.ts:1290:      linkRevoked: Option.isSome(cloudUserId) && Option.isSome(revoked),
apps/server/src/cloud/CliState.ts:55:export const dropRevokedCloudLink = Effect.gen(function* () {

```

## Turn 12

**read** (completed)

```json
{
  "path": "apps/server/src/cloud/CliState.ts",
  "offset": 1,
  "limit": 85
}
```

Output:

```
Read file apps/server/src/cloud/CliState.ts, lines 1-85
1: import * as Effect from "effect/Effect";
2: import * as Option from "effect/Option";
3: 
4: import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
5: import {
6:   CLOUD_ENDPOINT_CONFIRMED_ORIGIN,
7:   CLOUD_ENDPOINT_RUNTIME_CONFIG,
8:   CLOUD_LINK_REVOKED,
9:   CLOUD_LINKED_USER_ID,
10:   CLOUD_MINT_PUBLIC_KEY,
11:   PUBLISH_AGENT_ACTIVITY_SECRET,
12:   RELAY_ENVIRONMENT_CREDENTIAL_SECRET,
13:   RELAY_ISSUER_SECRET,
14:   RELAY_URL_SECRET,
15: } from "./config.ts";
16: 
17: export const CLOUD_CLI_DESIRED_LINK_SECRET = "cloud-cli-desired-link";
18: 
19: export type CliDesiredLinkMode = "managed" | "publish_only";
20: 
21: const MANAGED_BYTES = new TextEncoder().encode("managed");
22: const PUBLISH_ONLY_BYTES = new TextEncoder().encode("publish_only");
23: 
24: export const readCliDesiredCloudLink = Effect.gen(function* () {
25:   const secrets = yield* ServerSecretStore.ServerSecretStore;
26:   return Option.isSome(yield* secrets.get(CLOUD_CLI_DESIRED_LINK_SECRET));
27: });
28: 
29: export const readCliDesiredLinkMode = Effect.gen(function* () {
30:   const secrets = yield* ServerSecretStore.ServerSecretStore;
31:   const value = yield* secrets.get(CLOUD_CLI_DESIRED_LINK_SECRET);
32:   if (Option.isNone(value)) {
33:     return "managed" as CliDesiredLinkMode;
34:   }
35:   return new TextDecoder().decode(value.value) === "publish_only"
36:     ? ("publish_only" as CliDesiredLinkMode)
37:     : ("managed" as CliDesiredLinkMode);
38: });
39: 
40: export const setCliDesiredCloudLink = Effect.fn("cloud.cli_state.set_desired")(function* (
41:   desired: boolean,
42:   mode: CliDesiredLinkMode = "managed",
43: ) {
44:   const secrets = yield* ServerSecretStore.ServerSecretStore;
45:   if (desired) {
46:     yield* secrets.set(
47:       CLOUD_CLI_DESIRED_LINK_SECRET,
48:       mode === "publish_only" ? PUBLISH_ONLY_BYTES : MANAGED_BYTES,
49:     );
50:   } else {
51:     yield* secrets.remove(CLOUD_CLI_DESIRED_LINK_SECRET);
52:   }
53: });
54: 
55: export const dropRevokedCloudLink = Effect.gen(function* () {
56:   const secrets = yield* ServerSecretStore.ServerSecretStore;
57:   if (Option.isNone(yield* secrets.get(CLOUD_LINK_REVOKED))) {
58:     return false;
59:   }
60:   yield* Effect.all(
61:     [
62:       secrets.remove(CLOUD_LINKED_USER_ID),
63:       secrets.remove(RELAY_ENVIRONMENT_CREDENTIAL_SECRET),
64:       secrets.remove(CLOUD_MINT_PUBLIC_KEY),
65:       secrets.remove(CLOUD_ENDPOINT_RUNTIME_CONFIG),
66:       secrets.remove(CLOUD_ENDPOINT_CONFIRMED_ORIGIN),
67:     ],
68:     { concurrency: "unbounded" },
69:   );
70:   // Last, so a failed removal above leaves the mark for the next attempt.
71:   yield* secrets.remove(CLOUD_LINK_REVOKED);
72:   return true;
73: });
74: 
75: export const clearPersistedCloudLink = Effect.gen(function* () {
76:   const secrets = yield* ServerSecretStore.ServerSecretStore;
77:   yield* Effect.all(
78:     [
79:       secrets.remove(CLOUD_CLI_DESIRED_LINK_SECRET),
80:       secrets.remove(CLOUD_LINKED_USER_ID),
81:       secrets.remove(RELAY_URL_SECRET),
82:       secrets.remove(RELAY_ISSUER_SECRET),
83:       secrets.remove(RELAY_ENVIRONMENT_CREDENTIAL_SECRET),
84:       secrets.remove(CLOUD_MINT_PUBLIC_KEY),
85:       secrets.remove(CLOUD_ENDPOINT_RUNTIME_CONFIG),
[Output truncated. Continue reading with offset: 86]
```

## Turn 13

Thinking:

```
**Reviewing multiline parsing**
```

**read** (completed)

```json
{
  "path": "apps/server/src/cloud/bootService.ts",
  "offset": 969,
  "limit": 49
}
```

Output:

```
Read file apps/server/src/cloud/bootService.ts, lines 969-1017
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
[Output truncated. Continue reading with offset: 1018]
```

## Turn 14

Thinking:

```
**Locating service lines**
```

**shell** (completed)

```sh
nl -ba apps/server/src/cli/up.ts | sed -n '45,82p;163,270p'
```

Output:

```
    45	  const service = yield* (yield* BootService.BootService).status;
    46	  const { entries } = yield* CliService.readServiceEnv(baseDir);
    47	  // Parsed as the server parses it.
    48	  const lan = yield* Config.Boolean("T3CODE_LAN")
    49	    .pipe(Config.option)
    50	    .parse(ConfigProvider.fromEnv({ env: entries }));
    51	  const connect = hasCloudPublicConfig
    52	    ? (yield* CliState.readCliDesiredCloudLink) &&
    53	      (yield* CliState.readCliDesiredLinkMode) === "managed"
    54	    : null;
    55	  return {
    56	    service,
    57	    connect,
    58	    lan: Option.getOrElse(lan, () => service.installed),
    59	    lanFromOldDefault: Option.isNone(lan) && service.installed,
    60	    host: entries.T3CODE_HOST,
    61	  } satisfies Setup;
    62	});
    63	
    64	/**
    65	 * The routes `t3 up` starts from. With no route flag it asks about every
    66	 * route; any route flag means it asks nothing and keeps the routes not named.
    67	 * A machine with no service yet starts from T3 Connect.
    68	 */
    69	export const planRoutes = (
    70	  setup: { readonly installed: boolean; readonly connect: boolean | null; readonly lan: boolean },
    71	  flags: { readonly connect: Option.Option<boolean>; readonly lan: Option.Option<boolean> },
    72	) => {
    73	  const keep = {
    74	    connect: setup.connect === true || (!setup.installed && setup.connect !== null),
    75	    lan: setup.lan,
    76	  };
    77	  const ask = Option.isNone(flags.connect) && Option.isNone(flags.lan);
    78	  return {
    79	    routes: {
    80	      connect: Option.getOrElse(flags.connect, () => keep.connect),
    81	      lan: Option.getOrElse(flags.lan, () => keep.lan),
    82	    } satisfies Routes,
   163	  const current = { connect: before.connect === true, lan: before.lan };
   164	  const plan = planRoutes({ ...before, installed: before.service.installed }, flags);
   165	  const interactive = !flags.yes && interactiveTerminal();
   166	  let routes = plan.routes;
   167	  if (plan.ask.length > 0 && interactive) {
   168	    if (before.service.installed) yield* Console.log(`Current setup\n${formatSetup(before)}\n`);
   169	    const picked = yield* Prompt.run(
   170	      Prompt.MultiSelect({
   171	        message: "How can your other devices reach this machine?",
   172	        choices: plan.ask.map((route) => ({
   173	          ...CHOICES[route],
   174	          value: route,
   175	          selected: plan.routes[route],
   176	        })),
   177	      }),
   178	    ).pipe(Effect.catchTags({ QuitError: () => Effect.succeed(null) }));
   179	    if (picked === null) return yield* Console.log("Nothing changed.");
   180	    routes = { connect: picked.includes("connect"), lan: picked.includes("lan") };
   181	  } else if (plan.ask.length > 0 && !flags.yes && !before.service.installed) {
   182	    return yield* new CliError.UserError({
   183	      cause: "routes",
   184	      userMessage: `Choose how your other devices reach this machine: ${
   185	        before.connect === null ? "t3 up --lan" : "t3 up --connect, t3 up --lan, or both"
   186	      }. --yes takes the default.`,
   187	    });
   188	  }
   189	  if (!before.service.installed && !routes.connect && !routes.lan) {
   190	    return yield* Console.log(formatNextSteps(routes));
   191	  }
   192	
   193	  if (routes.connect && !current.connect) {
   194	    yield* Console.log("T3 Connect");
   195	    const linked = yield* linkEnvironmentForConnect({
   196	      headless: flags.headless,
   197	      installRelayClient: true,
   198	    });
   199	    if (linked === null) return;
   200	    yield* Console.log(`✓ Signed in${linked.identity ? ` as ${linked.identity}` : ""}\n`);
   201	  }
   202	  if (!routes.connect && current.connect) {
   203	    yield* disconnectCloud({ clearAuthorization: false });
   204	  }
   205	  yield* CliService.writeServiceEnv(baseDir, { T3CODE_LAN: String(routes.lan) });
   206	  if (before.hos
… (2964 more characters in traces.json.gz)
```

## Turn 15

Thinking:

```
**Checking service launch behavior**
```

Thinking:

```
**Reporting handoff race**
```

```json
{
  "candidates": [
    {
      "file": "apps/server/src/cli/up.ts",
      "line": 74,
      "title": "A LAN-only flag enables T3 Connect on a new machine",
      "body": "On a fresh machine with a cloud-enabled build, `t3 up --lan` sets the unnamed Connect route to true because no service is installed. It then installs the relay client and starts authorization instead of setting up LAN alone. The same happens with `--no-lan`. Route flags are supposed to leave unnamed routes as they are; the existing flow test misses this because its build has no cloud public config.",
      "sure": 5
    },
    {
      "file": "apps/server/src/cli/up.ts",
      "line": 245,
      "title": "Route flags still prompt for a restart",
      "body": "On a terminal, `t3 up --lan` or `t3 up --no-lan` prompts for confirmation when the setting changes. `interactive` depends only on `--yes` and TTY state, not on whether a route flag was supplied. This contradicts the documented noninteractive behavior of route flags and can block automation that has a TTY.",
      "sure": 5
    },
    {
      "file": "apps/server/src/cli/up.ts",
      "line": 205,
      "title": "A declined or failed restart is forgotten on the next run",
      "body": "The command saves the new LAN setting before asking to restart. If the user declines, or the restart fails, the running service retains the old setting but the next `t3 up` reads the saved value as its current state and sees no change to restart for. Status also reports the saved setting rather than what the running server uses, potentially saying LAN is off while it remains exposed.",
      "sure": 5
    },
    {
      "file": "apps/server/src/cli/up.ts",
      "line": 189,
      "title": "Cannot disable Connect when no background service is installed",
      "body": "On Windows, or after a manual-server setup on a machine without a service, `t3 up --no-connect` reaches this early return when LAN is also off. It never calls `disconnectCloud`, so the existing desired link and running tunnel remain enabled even though the output says no other device can reach the machine.",
      "sure": 5
    },
    {
      "file": "apps/server/src/cli/up.ts",
      "line": 193,
      "title": "The connect alias cannot repair a revoked link",
      "body": "If a managed Connect link has been revoked, its desired-link flag remains set. `t3 connect` now treats that flag as proof Connect is already on and skips `linkEnvironmentForConnect`, including its `dropRevokedCloudLink` repair. Previously `t3 connect` always ran that repair, so rerunning the advertised setup command now leaves the revoked machine unreachable.",
      "sure": 5
    },
    {
      "file": "apps/server/src/cli/up.ts",
      "line": 51,
      "title": "Publish-only links are reported off and cannot be disabled",
      "body": "A machine configured by the retained `t3 connect publish` subcommand has a desired cloud link in `publish_only` mode. `readSetup` classifies it as Connect off, so `t3 status` misreports it and `t3 up --no-connect` never invokes the disconnect path. The published environment remains registered despite the explicit off request.",
      "sure": 4
    },
    {
      "file": "apps/server/src/cli/up.ts",
      "line": 231,
      "title": "A broken newer service is treated as ready",
      "body": "When an older CLI finds a newer installed service that is stopped, disabled, or otherwise not current, this branch skips reconciliation solely because its version is newer. If routes did not change, it also skips restart and prints normal setup instructions, although the service is unusable. The previous onboarding flow explicitly avoided reporting a broken newer service as ready.",
      "sure": 5
    },
    {
      "file": "apps/server/src/cli/up.ts",
      "line": 215,
      "title": "The manual fallback loses the selected base directory",
      "body": "If background setup is unavailable and `t3 up --base-dir <dir>` was used, the printed `t3 serve` command omits `--base-dir`. Running it starts a server with the default state and credentials rather than the environment that was just linked or configured, so Connect and the expected projects can be missing.",
      "sure": 5
    }
  ]
}
```
