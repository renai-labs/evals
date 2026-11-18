// apps/server/src/cli/config.lanInherited.test.ts
import * as NodeOS from "node:os";

import { expect, it } from "@effect/vitest";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";

import * as NetService from "@t3tools/shared/Net";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as HostProcess from "@t3tools/shared/HostProcess";
import packageJson from "../../package.json" with { type: "json" };
import { ServiceLauncherHostProcess } from "../cloud/serviceLauncherClient.ts";
import {
  SERVICE_LAUNCHER_CONTEXT_ENV,
  SERVICE_LAUNCHER_PROTOCOL,
} from "../cloud/serviceProtocol.ts";
import { resolveServerConfig } from "./config.ts";

it.layer(NodeServices.layer)("cli config resolution", (it) => {
  it.effect("a server started inside a LAN-enabled service does not inherit its LAN opt-in", () =>
    Effect.gen(function* () {
      const { join } = yield* Path.Path;
      const baseDir = join(NodeOS.tmpdir(), "t3-cli-config-lan-inherited");
      const resolved = yield* resolveServerConfig(
        {
          mode: Option.some("web" as const),
          port: Option.some(3773),
          host: Option.none<string>(),
          baseDir: Option.some(baseDir),
          cwd: Option.none<string>(),
          devUrl: Option.none<URL>(),
          noBrowser: Option.none<boolean>(),
          bootstrapFd: Option.none<number>(),
          autoBootstrapProjectFromCwd: Option.none<boolean>(),
          logWebSocketEvents: Option.none<boolean>(),
          tailscaleServeEnabled: Option.none<boolean>(),
          tailscaleServePort: Option.none<number>(),
          lan: Option.none<boolean>(),
        },
        Option.none(),
      ).pipe(
        // `t3 up --lan` wrote T3CODE_LAN=true to service.env; the launcher put it
        // in the service's environment, and an agent's `t3 serve` inherited it.
        Effect.provide(
          Layer.mergeAll(
            ConfigProvider.layer(ConfigProvider.fromEnv({ env: { T3CODE_LAN: "true" } })),
            NetService.layer,
          ),
        ),
        Effect.provideService(HostProcess.Environment, {
          [SERVICE_LAUNCHER_CONTEXT_ENV]: JSON.stringify({
            protocol: SERVICE_LAUNCHER_PROTOCOL,
            childVersion: packageJson.version,
          }),
        }),
        // No IPC channel: the launcher context belongs to an ancestor.
        Effect.provideService(ServiceLauncherHostProcess, {
          connected: false,
          send: () => false,
          on: () => undefined,
          off: () => undefined,
        }),
      );

      expect({ host: resolved.host, privateNetworkOnly: resolved.privateNetworkOnly }).toEqual({
        host: undefined,
        privateNetworkOnly: undefined,
      });
    }),
  );
});

