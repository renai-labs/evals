// Brains: the brain host (host.ts) the runner reaches over opencode's own HTTP API.
//
//   runner ── HTTP (Basic opencode:<password>) ──▶ host.ts (opencode 2.4.4) ── POST /chat/completions ──▶ scripted model
//
// Each brain gets its own home, data, config and temporary folders, the scripted model as its only provider, and no
// other environment variables, so no personal config, MCP servers, skills or tokens load.

import { randomBytes } from "node:crypto"
import { mkdir, mkdtemp, rm } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { testTls, tlsFolder, trustingFetch, type Tls } from "./tls.js"

export const root = import.meta.dir
export const scratch = path.join(os.tmpdir(), "evals", "brains-hands")
export const opencodeVersion = "2.4.4"

export type Brain = {
  url: string
  /** The value of the Authorization header. */
  auth: string
  /** The working directory that sessions start in, as a path on the brain's machine. */
  work: string
  /** A URL on this machine as the brain reaches it: a brain in a container sees 127.0.0.1 as host.docker.internal. */
  reach: (url: string) => string
  /** The brain's memory and CPU now, for #5. */
  footprint: () => Promise<Footprint>
  /** The brain's home folder, where W4 plants a credentials file. Undefined for a Durable Object, which has none. */
  home?: string
  /** The brain's password, a secret W4 looks for. */
  password: string
  /** Fault controls. Each keeps the brain's address, so the runner's links still reach it after `start`. */
  control: BrainControl
  /** Runs a shell command on the brain's machine, to check a session that used the brain's own tools. */
  exec?: (command: string, cwd: string) => Promise<{ code: number; output: string }>
  stop: () => Promise<void>
}

/** `isolateHeapMiB`: for a Durable Object, the isolate's JavaScript heap, the number its 128 MB limit applies to. */
export type Footprint = { rssMiB: number; cpuPercent: number; isolateHeapMiB?: number }

/** A Durable Object's isolate memory limit in production. Local workerd does not enforce it, so rows compare with it. */
export const doIsolateLimitMiB = 128 / 1.048576

/** The used JavaScript heap of the isolate behind a DevTools inspector port, through Runtime.getHeapUsage. */
const isolateHeapMiB = async (inspectorPort: number) => {
  const targets = (await (await fetch(`http://127.0.0.1:${inspectorPort}/json`)).json()) as Array<{ webSocketDebuggerUrl?: string }>
  const target = targets.find((item) => item.webSocketDebuggerUrl)?.webSocketDebuggerUrl
  if (!target) return undefined
  return new Promise<number | undefined>((resolve) => {
    const socket = new WebSocket(target)
    const timer = setTimeout(() => (socket.close(), resolve(undefined)), 3_000)
    socket.onopen = () => socket.send(JSON.stringify({ id: 1, method: "Runtime.getHeapUsage" }))
    socket.onmessage = (message) => {
      const reply = JSON.parse(String(message.data)) as { id?: number; result?: { usedSize: number } }
      if (reply.id !== 1) return
      clearTimeout(timer)
      socket.close()
      resolve(reply.result ? reply.result.usedSize / 1048576 : undefined)
    }
    socket.onerror = () => (clearTimeout(timer), resolve(undefined))
  })
}

/**
 * The size of an ECS task, for the brain's and the hand's containers: 1 vCPU and 2 GB, a common small Fargate size.
 * Swap is off, as on Fargate, so a task that needs more memory is killed instead of slowed.
 */
export const ecsTask = { cpus: 1, memoryMiB: 2048 }
export const ecsTaskArgs = ["--cpus", String(ecsTask.cpus), "--memory", `${ecsTask.memoryMiB}m`, "--memory-swap", `${ecsTask.memoryMiB}m`]

export type BrainControl = {
  /** F2: kill -9 the brain process. Its state stays. */
  crash: () => Promise<void>
  /** F3: stop the brain cleanly. Its state stays. */
  halt: () => Promise<void>
  /** Start the brain again after crash, halt or lose, and wait until it answers. */
  start: () => Promise<void>
  /** F4: the brain's machine is gone. Undefined where that cannot happen (the Mac). */
  lose?: () => Promise<void>
}

/** Waits until `url` answers an unauthenticated session create with 401: the brain's opencode is up. */
const waitReady = async (url: string, tls: Tls | undefined, seconds: number, stopped?: () => boolean) => {
  for (let attempt = 0; attempt < seconds * 10; attempt++) {
    const status = await trustingFetch(tls)(`${url}/bh/sessions`, { method: "POST" }).then((response) => response.status).catch(() => 0)
    if (status === 401) return
    if (stopped?.()) throw new Error("the brain stopped before it was ready")
    await Bun.sleep(100)
  }
  throw new Error(`the brain at ${url} did not answer within ${seconds} s`)
}

/** Memory and CPU of a local process and its children. */
const processFootprint = async (pid: number): Promise<Footprint> => {
  const tree = (await Bun.$`ps -A -o pid=,ppid=,rss=,%cpu=`.text()).trim().split("\n").map((line) => line.trim().split(/\s+/).map(Number) as [number, number, number, number])
  const ids = new Set([pid])
  for (let grew = true; grew; ) {
    grew = false
    for (const [child, parent] of tree) if (ids.has(parent) && !ids.has(child)) (ids.add(child), (grew = true))
  }
  const rows = tree.filter(([id]) => ids.has(id))
  return { rssMiB: rows.reduce((sum, row) => sum + row[2], 0) / 1024, cpuPercent: rows.reduce((sum, row) => sum + row[3], 0) }
}

/** Memory and CPU of a container. */
export const containerFootprint = async (container: string): Promise<Footprint> => {
  const [memory, cpu] = (await Bun.$`docker stats --no-stream --format ${"{{.MemUsage}}|{{.CPUPerc}}"} ${container}`.text()).trim().split("|")
  const [, amount, unit] = memory!.match(/^([\d.]+)\s*([KMG]i?B)/)!
  const mib = Number(amount) * ({ KiB: 1 / 1024, KB: 1 / 1024, MiB: 1, MB: 1, GiB: 1024, GB: 1024 } as Record<string, number>)[unit!]!
  return { rssMiB: mib, cpuPercent: Number(cpu!.replace("%", "")) }
}

/**
 * The opencode config for a brain: the scripted model, every tool allowed, no title calls, no updates. `probes` is
 * the probes folder as a path on the brain's machine.
 */
export const brainConfig = (modelUrl: string, options: { mcp: boolean; probes: string; apiKey?: string; live?: LiveModel }) => ({
  $schema: "https://opencode.ai/config.json",
  autoupdate: false,
  share: "disabled",
  model: "scripted/scripted-0",
  permission: { "*": "allow" },
  // The probes of metric #7: one stdio MCP server and one skill. A session on a hand starts its stdio MCP servers on
  // the hand (opencode core/src/mcp/stdio.ts), so every hand carries the probe server and names its folder in
  // BH_PROBES.
  // W1 runs without it, so its first token measures the harness alone.
  ...(options.mcp && { mcp: { probe: { type: "local", command: ["sh", "-c", 'exec bun "$BH_PROBES/mcp.ts"'] } } }),
  skills: [`${options.probes}/skills`],
  provider: {
    ...(options.live && { [options.live.providerID]: options.live.provider }),
    scripted: {
      npm: "@ai-sdk/openai-compatible",
      name: "Scripted model",
      options: { baseURL: modelUrl, apiKey: options.apiKey ?? "scripted" },
      models: Object.fromEntries(
        ["scripted-0", "scripted-500"].map((id) => [id, { name: id, tool_call: true, limit: { context: 200_000, output: 8_000 } }]),
      ),
    },
  },
})

/**
 * The URL a program prints as `{"url": ...}` when it is ready. Other lines, such as opencode's logs, are skipped, and
 * stdout is read to the end, so later writes cannot block the program.
 */
export const readyUrl = async (stdout: ReadableStream<Uint8Array<ArrayBuffer>>, stopped: () => Promise<string>) => {
  const reader = stdout.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ""
  while (true) {
    const chunk = await reader.read()
    if (chunk.done) throw new Error(await stopped())
    buffer += chunk.value
    const line = buffer.split("\n").find((line) => line.startsWith('{"url":'))
    if (line) {
      void (async () => {
        while (!(await reader.read()).done);
      })()
      return (JSON.parse(line) as { url: string }).url
    }
  }
}

/** The brain host's environment, the same on every machine. */
const hostEnv = (input: { modelUrl: string; mcp: boolean; tls?: Tls; plant?: Plant; live?: LiveModel; password: string; probes: string; database: string; caPath: string }) => ({
  LANG: "en_US.UTF-8",
  PORT: "0",
  BRAIN_PASSWORD: input.password,
  BRAIN_CONFIG: JSON.stringify(brainConfig(input.modelUrl, { mcp: input.mcp, probes: input.probes, apiKey: input.plant?.config, live: input.live })),
  ...(input.plant && { BH_FAKE_CLOUD_KEY: input.plant.env }),
  BRAIN_DATABASE: input.database,
  BH_PROBES: input.probes,
  NODE_EXTRA_CA_CERTS: input.caPath,
  ...(input.tls && { BRAIN_TLS_CERT: input.tls.cert, BRAIN_TLS_KEY: input.tls.key }),
  OPENCODE_DISABLE_CLAUDE_CODE: "1",
  OPENCODE_DISABLE_FREE_MODELS: "1",
})

/** Fake secrets W4 plants in the brain: an environment variable, the model's API key in the config, and a file. */
export type Plant = { env: string; config: string; file: string }

/**
 * A live model for the fault tests: a provider entry whose API key is `{env:GATEWAY_API_KEY}`, so the key itself only
 * travels in the brain's environment, never in a config file.
 */
export type LiveModel = { providerID: string; provider: Record<string, unknown> }

/** `extraEnv` adds variables to the brain, such as GATEWAY_API_KEY for the live model. */
export type StartBrain = { modelUrl: string; mcp: boolean; tls?: Tls; plant?: Plant; extraEnv?: Record<string, string>; live?: LiveModel }

const plantedFile = ".config/bh-fake/credentials"

/** Starts the brain host on this machine: the Mac brain. `tls` makes it serve HTTPS. It always trusts the test CA. */
export const startMacBrain = async (input: StartBrain): Promise<Brain> => {
  const caPath = (await testTls()).caPath
  await mkdir(scratch, { recursive: true })
  const folder = await mkdtemp(`${scratch}/brain-`)
  const home = `${folder}/home`
  const work = `${folder}/work`
  await Promise.all([mkdir(home, { recursive: true }), mkdir(work, { recursive: true }), mkdir(`${folder}/tmp`, { recursive: true })])
  if (input.plant) await Bun.write(`${home}/${plantedFile}`, `aws_secret_access_key = ${input.plant.file}\n`)
  const password = randomBytes(32).toString("base64url")
  const port = freePort()
  const env = {
    PATH: process.env.PATH!,
    HOME: home,
    TMPDIR: `${folder}/tmp`,
    XDG_CONFIG_HOME: `${home}/.config`,
    XDG_DATA_HOME: `${home}/.local/share`,
    XDG_STATE_HOME: `${home}/.local/state`,
    XDG_CACHE_HOME: `${home}/.cache`,
    SHELL: "/bin/zsh",
    // opencode reads PWD before the real working directory.
    PWD: work,
    ...hostEnv({ ...input, password, probes: `${root}/probes`, database: `${folder}/opencode.db`, caPath }),
    PORT: String(port),
    ...(input.extraEnv ?? {}),
  }
  let server: ReturnType<typeof Bun.spawn> | undefined
  const launch = async () => {
    const child = Bun.spawn(["bun", `${root}/host.ts`], { cwd: work, env, stdout: "pipe", stderr: process.env.BRAIN_STDERR ? "inherit" : "ignore" })
    server = child
    await readyUrl(child.stdout as ReadableStream<Uint8Array<ArrayBuffer>>, async () => `the brain host stopped before it was ready (exit ${await child.exited})`)
  }
  const kill = async (signal: NodeJS.Signals) => {
    if (!server) return
    server.kill(signal)
    await server.exited
    server = undefined
  }
  const stop = async () => {
    await kill("SIGKILL")
    await rm(folder, { recursive: true, force: true })
  }
  try {
    await launch()
    const url = `${input.tls ? "https" : "http"}://127.0.0.1:${port}`
    return {
      url,
      auth: `Basic ${btoa(`opencode:${password}`)}`,
      work,
      reach: (url) => url,
      footprint: () => (server ? processFootprint(server.pid) : Promise.resolve({ rssMiB: 0, cpuPercent: 0 })),
      home,
      password,
      control: { crash: () => kill("SIGKILL"), halt: () => kill("SIGTERM"), start: launch },
      exec: async (command, cwd) => {
        const child = Bun.spawn(["sh", "-c", command], { cwd, stdout: "pipe", stderr: "pipe", env: { PATH: process.env.PATH!, HOME: home } })
        const [stdout, stderr] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()])
        return { code: await child.exited, output: stdout + stderr }
      },
      stop,
    }
  } catch (error) {
    await stop()
    throw error
  }
}

/** The brain image, tagged with a hash of its inputs and built when that tag is missing. */
const brainImage = async () => {
  const evals = path.dirname(root)
  // Only what the brain runs, so editing the runner or the report does not rebuild it.
  const inputs = ["package.json", "bun.lock", ...["host.ts", "driver.ts", "docker/brain.Dockerfile", "probes/mcp.ts", "probes/skills/probe/SKILL.md"].map((file) => `brains-and-hands/${file}`)]
  const hash = new Bun.CryptoHasher("sha256")
  for (const input of inputs) hash.update(input).update(await Bun.file(`${evals}/${input}`).arrayBuffer())
  const tag = `brains-hands-brain:${hash.digest("hex").slice(0, 12)}`
  if ((await Bun.$`docker image inspect ${tag}`.quiet().nothrow()).exitCode !== 0)
    await Bun.$`docker build --quiet --label experiment=brains-hands -f brains-and-hands/docker/brain.Dockerfile -t ${tag} .`.cwd(evals).quiet()
  return tag
}

/**
 * The ECS brain: the brain host in a Docker container, many sessions in one container. Its working directory, /work,
 * exists only in the container. The 20 s Fargate start is not added: it only applies when a new task must start.
 */
export const startEcsBrain = async (input: StartBrain): Promise<Brain> => {
  const password = randomBytes(32).toString("base64url")
  const reach = (url: string) => url.replace("//127.0.0.1:", "//host.docker.internal:").replace("//localhost:", "//host.docker.internal:")
  const env = {
    ...hostEnv({ ...input, modelUrl: reach(input.modelUrl), password, probes: "/opt/bh/brains-and-hands/probes", database: "/home/bun/opencode.db", caPath: "/opt/ca.pem" }),
    PORT: "4200",
    BRAIN_HOST: "0.0.0.0",
    ...(input.extraEnv ?? {}),
  }
  const port = freePort()
  const image = await brainImage()
  const caPath = (await testTls()).caPath
  let container = ""
  // A new container: an empty machine. The fixed host port keeps the brain's address across restarts.
  const run = async () => {
    const child = Bun.spawn(
      ["docker", "run", "--detach", "--label", "experiment=brains-hands", ...ecsTaskArgs, ...Object.keys(env).flatMap((name) => ["--env", name]), "--volume", `${caPath}:/opt/ca.pem:ro`, "--publish", `127.0.0.1:${port}:4200`, image],
      { env: { ...process.env, ...env }, stdout: "pipe", stderr: "pipe" },
    )
    container = (await new Response(child.stdout).text()).trim()
    if ((await child.exited) !== 0) throw new Error(`docker run failed: ${await new Response(child.stderr).text()}`)
  }
  const url = `${input.tls ? "https" : "http"}://127.0.0.1:${port}`
  let lost = false
  const stop = async () => {
    if (container) await Bun.$`docker rm --force ${container}`.quiet().nothrow()
  }
  try {
    await run()
    await waitReady(url, input.tls, 30)
    if (input.plant) {
      const write = Bun.spawn(["docker", "exec", "--interactive", container, "sh", "-c", `mkdir -p ~/.config/bh-fake && cat > ~/${plantedFile}`], { stdin: "pipe" })
      write.stdin.write(`aws_secret_access_key = ${input.plant.file}\n`)
      await write.stdin.end()
      if ((await write.exited) !== 0) throw new Error("could not plant the credentials file in the brain container")
    }
    return {
      url,
      auth: `Basic ${btoa(`opencode:${password}`)}`,
      work: "/work",
      reach,
      footprint: () => containerFootprint(container),
      home: "/home/bun",
      password,
      control: {
        // The container's disk survives a process crash and a clean stop: the same container starts again.
        crash: async () => void (await Bun.$`docker kill --signal KILL ${container}`.quiet().nothrow()),
        halt: async () => void (await Bun.$`docker stop --time 10 ${container}`.quiet().nothrow()),
        start: async () => {
          if (lost) {
            lost = false
            await run()
          } else await Bun.$`docker start ${container}`.quiet()
          await waitReady(url, input.tls, 30)
        },
        lose: async () => {
          await Bun.$`docker rm --force ${container}`.quiet().nothrow()
          lost = true
        },
      },
      exec: async (command, cwd) => {
        const result = await Bun.$`docker exec --workdir ${cwd} ${container} sh -c ${command}`.quiet().nothrow()
        return { code: result.exitCode, output: result.stdout.toString() + result.stderr.toString() }
      },
      stop,
    }
  } catch (error) {
    await stop()
    throw error
  }
}

/** Every process under `pid`, deepest first, so a kill reaches workerd under wrangler. */
const descendants = async (pid: number) => {
  const tree = (await Bun.$`ps -A -o pid=,ppid=`.text()).trim().split("\n").map((line) => line.trim().split(/\s+/).map(Number) as [number, number])
  const found: number[] = []
  const walk = (parent: number) => {
    for (const [child, of] of tree) if (of === parent) (walk(child), found.push(child))
  }
  walk(pid)
  return found
}

const freePort = () => {
  const server = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data: () => {} } })
  const port = server.port
  server.stop(true)
  return port
}

/**
 * A Durable Object brain: `wrangler dev` with the Worker in do/worker.ts, on opencode's workerd profile. West and east
 * differ only in their link delays. `persistTo` keeps the Durable Object's storage, so a restart with the same folder
 * finds the same sessions (F4).
 */
export const startDoBrain = async (input: StartBrain & { persistTo?: string }): Promise<Brain> => {
  await mkdir(scratch, { recursive: true })
  const folder = await mkdtemp(`${scratch}/do-`)
  const password = randomBytes(32).toString("base64url")
  // A Durable Object has no filesystem: the skill folder does not exist there, and stdio MCP servers start on the hand.
  const config = brainConfig(input.modelUrl, { mcp: input.mcp, probes: "/brains-hands-probes-not-on-a-durable-object", apiKey: input.plant?.config, live: input.live })
  await Bun.write(
    `${folder}/wrangler.jsonc`,
    JSON.stringify({
      name: "brains-hands-brain",
      main: `${root}/do/worker.ts`,
      compatibility_date: "2026-11-01",
      compatibility_flags: ["nodejs_compat"],
      durable_objects: { bindings: [{ name: "BRAIN", class_name: "Brain" }] },
      migrations: [{ tag: "v1", new_sqlite_classes: ["Brain"] }],
      vars: { BRAIN_PASSWORD: password, BRAIN_CONFIG: JSON.stringify(config), ...(input.plant && { BH_FAKE_CLOUD_KEY: input.plant.env }) },
    }),
  )
  const port = freePort()
  const inspectorPort = freePort()
  const tls = input.tls ? await testTls() : undefined
  const tlsArgs = tls ? ["--local-protocol", "https", "--https-key-path", `${tlsFolder}/server.key`, "--https-cert-path", `${tlsFolder}/server.pem`] : []
  const persistTo = input.persistTo ?? `${folder}/state`
  // Secrets that must not be written to a file, such as the model gateway's key, go in as --var arguments.
  const secretVars = Object.entries(input.extraEnv ?? {}).flatMap(([name, value]) => ["--var", `${name}:${value}`])
  let wrangler: ReturnType<typeof Bun.spawn> | undefined
  const url = `${tls ? "https" : "http"}://127.0.0.1:${port}`
  const launch = async () => {
    const child = Bun.spawn(
      [`${path.dirname(root)}/node_modules/.bin/wrangler`, "dev", "--config", `${folder}/wrangler.jsonc`, "--ip", "127.0.0.1", "--port", String(port), "--inspector-port", String(inspectorPort), "--persist-to", persistTo, "--show-interactive-dev-session=false", ...tlsArgs, ...secretVars],
      {
        cwd: folder,
        env: { PATH: process.env.PATH!, HOME: folder, WRANGLER_SEND_METRICS: "false", CI: "1", XDG_CONFIG_HOME: `${folder}/.config` },
        stdout: process.env.BRAIN_STDERR ? "inherit" : "ignore",
        stderr: process.env.BRAIN_STDERR ? "inherit" : "ignore",
      },
    )
    wrangler = child
    await waitReady(url, tls, 60, () => child.exitCode !== null)
  }
  const kill = async (signal: NodeJS.Signals) => {
    if (!wrangler) return
    const pids = await descendants(wrangler.pid)
    if (signal === "SIGKILL") for (const pid of pids) process.kill(pid, "SIGKILL")
    wrangler.kill(signal)
    await wrangler.exited
    // A clean stop gives workerd a moment to finish, then nothing of it may remain.
    for (const pid of pids) {
      try {
        process.kill(pid, "SIGKILL")
      } catch {}
    }
    wrangler = undefined
  }
  const stop = async () => {
    await kill("SIGKILL")
    await rm(folder, { recursive: true, force: true })
  }
  try {
    await launch()
    return {
      url,
      auth: `Basic ${btoa(`opencode:${password}`)}`,
      work: "/",
      reach: (url) => url,
      footprint: async () => {
        if (!wrangler) return { rssMiB: 0, cpuPercent: 0 }
        const [tree, heap] = await Promise.all([processFootprint(wrangler.pid), isolateHeapMiB(inspectorPort).catch(() => undefined)])
        return { ...tree, ...(heap !== undefined && { isolateHeapMiB: heap }) }
      },
      password,
      control: {
        crash: () => kill("SIGKILL"),
        halt: () => kill("SIGINT"),
        start: launch,
        // A Durable Object's machine going away is a restart with its saved storage.
        lose: () => kill("SIGKILL"),
      },
      stop,
    }
  } catch (error) {
    await stop()
    throw error
  }
}
