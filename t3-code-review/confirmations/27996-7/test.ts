// apps/server/src/cli/up.hostRestart.test.ts
import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as NetService from "@t3tools/shared/Net";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as TestConsole from "effect/testing/TestConsole";
import { Command } from "effect/cli";
import { afterEach, vi } from "vite-plus/test";

import packageJson from "../../package.json" with { type: "json" };
import * as BootService from "../cloud/bootService.ts";
import { upCommand } from "./up.ts";

const SERVICE = {
  supported: true,
  installed: true,
  current: true,
  unitPath: "/home/me/.config/systemd/user/t3code.service",
  logPath: "/home/me/.t3/userdata/logs/boot-service.log",
} as const;

it.layer(Layer.mergeAll(NodeServices.layer, NetService.layer))("t3 up", (it) => {
  afterEach(() => vi.restoreAllMocks());

  it.effect("does not restart when T3CODE_HOST decides where the service listens", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const baseDir = yield* fs.makeTempDirectoryScoped({ prefix: "t3-up-test-" });
      yield* fs.writeFileString(`${baseDir}/service.env`, "T3CODE_HOST=127.0.0.1\nT3CODE_LAN=false\n");
      let restarts = 0;
      vi.spyOn(BootService, "layer").mockReturnValue(
        Layer.succeed(
          BootService.BootService,
          BootService.BootService.of({
            status: Effect.succeed(SERVICE),
            withStopped: (operation) => operation,
            restart: Effect.sync(() => {
              restarts++;
              return "restarted" as const;
            }),
            install: () => Effect.die("unexpected install"),
            uninstall: Effect.succeed(false),
          }),
        ),
      );

      yield* Command.runWith(upCommand, { version: packageJson.version })([
        "--base-dir",
        baseDir,
        "--lan",
      ]).pipe(
        Effect.provideService(HostProcess.Environment, {}),
        Effect.provide(
          Layer.mergeAll(
            ConfigProvider.layer(ConfigProvider.fromEnv({ env: {} })),
            Layer.fresh(TestConsole.layer),
          ),
        ),
      );
      // config.ts: privateNetworkOnly requires Option.isNone(explicitHost), so
      // T3CODE_LAN cannot change where the service listens and no restart is needed.
      expect(restarts).toBe(0);
    }),
  );
});

