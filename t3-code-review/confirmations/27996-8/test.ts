// apps/server/src/cli/up.status.test.ts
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
import { statusCommand } from "./up.ts";

it.layer(Layer.mergeAll(NodeServices.layer, NetService.layer))("t3 status", (it) => {
  afterEach(() => vi.restoreAllMocks());

  it.effect("does not report the local network on when no service applies service.env", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const baseDir = yield* fs.makeTempDirectoryScoped({ prefix: "t3-status-test-" });
      // Left behind by `t3 up --lan` followed by `t3 service uninstall`.
      yield* fs.writeFileString(`${baseDir}/service.env`, "T3CODE_LAN=true\n");
      vi.spyOn(BootService, "layer").mockReturnValue(
        Layer.succeed(
          BootService.BootService,
          BootService.BootService.of({
            status: Effect.succeed({
              supported: true,
              installed: false,
              current: false,
              unitPath: "/home/me/.config/systemd/user/t3code.service",
              logPath: "/home/me/.t3/userdata/logs/boot-service.log",
            }),
            withStopped: (operation) => operation,
            restart: Effect.succeed("restarted" as const),
            install: () => Effect.die("unused"),
            uninstall: Effect.succeed(false),
          }),
        ),
      );

      const output = yield* Command.runWith(statusCommand, { version: packageJson.version })([
        "--base-dir",
        baseDir,
      ]).pipe(
        Effect.andThen(TestConsole.logLines),
        Effect.map((lines) => lines.join("\n")),
        Effect.provideService(HostProcess.Environment, {}),
        Effect.provide(
          Layer.mergeAll(
            ConfigProvider.layer(ConfigProvider.fromEnv({ env: {} })),
            Layer.fresh(TestConsole.layer),
          ),
        ),
      );
      expect(output).toContain("Background service  not installed");
      expect(output).not.toMatch(/Local network\s+on$/m);
    }),
  );
});

