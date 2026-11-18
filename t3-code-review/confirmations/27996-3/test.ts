// apps/server/src/cli/service.emptyEnv.test.ts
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
import { serviceCommand } from "./service.ts";

afterEach(() => vi.restoreAllMocks());

const newService = {
  supported: true,
  installed: false,
  current: false,
  unitPath: "/home/me/.config/systemd/user/t3code.service",
  logPath: "/home/me/.t3/userdata/logs/boot-service.log",
} as const;

it.layer(Layer.mergeAll(NodeServices.layer, NetService.layer))("service install", (it) => {
  it.effect.each(["T3CODE_HOST=\n", "T3CODE_LAN=\n"])(
    "keeps a new service off the local network when service.env has an empty %s",
    (env) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const baseDir = yield* fs.makeTempDirectoryScoped({ prefix: "t3-service-cli-test-" });
        yield* fs.writeFileString(`${baseDir}/service.env`, env);
        vi.spyOn(BootService, "layer").mockReturnValue(
          Layer.succeed(
            BootService.BootService,
            BootService.BootService.of({
              status: Effect.succeed(newService),
              withStopped: (operation) => operation,
              restart: Effect.succeed("skipped"),
              install: () =>
                Effect.succeed({
                  program: ["/test/t3/t3", "__service-launcher"],
                  baseDir: "/test/t3",
                  unitPath: newService.unitPath,
                  logPath: newService.logPath,
                }),
              uninstall: Effect.succeed(false),
            }),
          ),
        );

        yield* Command.runWith(serviceCommand, { version: packageJson.version })([
          "install",
          "--base-dir",
          baseDir,
        ]).pipe(
          Effect.provideService(HostProcess.Environment, {}),
          Effect.provide(
            Layer.mergeAll(
              ConfigProvider.layer(ConfigProvider.fromEnv({ env: {} })),
              Layer.fresh(TestConsole.layer),
            ),
          ),
        );

        // An empty value is unset for the server's ConfigProvider.fromEnv, so it
        // must not count as a choice: the new service still needs T3CODE_LAN=false.
        expect(yield* fs.readFileString(`${baseDir}/service.env`)).toContain("T3CODE_LAN=false\n");
      }),
  );
});

