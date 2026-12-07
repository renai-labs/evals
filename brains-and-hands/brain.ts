// Brains: the brain host (host.ts, or do/worker.ts for a Durable Object) the runner reaches over opencode's HTTP API.
//
//   runner ── HTTPS (Basic opencode:<password>) ──▶ brain (opencode 2.4.4) ── POST /chat/completions ──▶ model
//
//   mac      host.ts as a local process, 127.0.0.1
//   ec2      host.ts in a container on the EC2 box, https://brain.bh.agentfactorio.com (Docker over SSM, cloud.ts)
//   e2b      host.ts in an E2B sandbox, https://4200-<sandbox>.e2b.app
//   do       the deployed Worker, one Durable Object per session, <worker>/do/<name>
//   do-dev   the same Worker under `wrangler dev`, for the W6 heap curve only
//
// Each brain gets its own home, data and config, the given model as its only provider, and no other environment
// variables, so no personal config, MCP servers, skills or tokens load.

import { randomBytes } from "node:crypto"
import { mkdir, mkdtemp, rm } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { Sandbox } from "e2b"
import { dockerExec, e2bKey, e2bMaxConcurrent, e2bMetadata, e2bTemplates, e2bTimeoutMs, ec2, ec2Docker, ec2Url, readState } from "./cloud.js"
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
  /** A URL as the brain reaches it: the EC2 brain reaches hands and the model on the box's Docker network. */
  reach: (url: string) => string
  /** The brain's memory and CPU now, for #5. */
  footprint: () => Promise<Footprint>
  /** The brain's home folder, where W4 plants a credentials file. Undefined for a Durable Object, which has none. */
  home?: string
  /** The brain's password, a secret W4 looks for. */
  password: string
  /** Fault controls. Each keeps the brain's address, except `lose` on E2B (R1 starts a new brain there). */
  control: BrainControl
  /** Runs a shell command on the brain's machine, to check a session that used the brain's own tools. */
  exec?: (command: string, cwd: string) => Promise<{ code: number; output: string }>
  /** A Durable Object brain holds one session: `fresh` gives a new object with the same settings. */
  fresh?: () => Promise<Brain>
  /** Where the brain runs, from GET /bh/where. */
  where?: () => Promise<Record<string, unknown>>
  stop: () => Promise<void>
}

/** `isolateHeapMiB`: for a Durable Object under wrangler dev, the isolate's JavaScript heap, the number its 128 MB limit applies to. */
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
 * The size of a deployed task, for the EC2 brain's and hands' containers: 1 vCPU and 2 GB, a common small Fargate
 * size. Swap is off, as on Fargate, so a task that needs more memory is killed instead of slowed.
 */
export const taskSize = { cpus: 1, memoryMiB: 2048 }
export const taskArgs = (cpu: number) => ["--cpus", String(taskSize.cpus), "--cpuset-cpus", String(cpu), "--memory", `${taskSize.memoryMiB}m`, "--memory-swap", `${taskSize.memoryMiB}m`]

export type BrainControl = {
  /** Process crash: kill -9 the brain process (ctx.abort() for a Durable Object). Its state stays. */
  crash: () => Promise<void>
  /** Clean stop. Its state stays. */
  halt: () => Promise<void>
  /** Start the brain again after crash or halt, and wait until it answers. */
  start: () => Promise<void>
  /** The brain's machine is gone. Undefined where that cannot happen (the Mac). */
  lose?: () => Promise<void>
}

/** Waits until `url` answers an unauthenticated session create with 401: the brain's opencode is up. */
const waitReady = async (url: string, seconds: number, options: { tls?: Tls; stopped?: () => boolean } = {}) => {
  for (let attempt = 0; attempt < seconds * 5; attempt++) {
    const status = await trustingFetch(options.tls)(`${url}/bh/sessions`, { method: "POST" }).then((response) => response.status).catch(() => 0)
    if (status === 401) return
    if (options.stopped?.()) throw new Error("the brain stopped before it was ready")
    await Bun.sleep(200)
  }
  throw new Error(`the brain at ${url} did not answer within ${seconds} s`)
}

/** Memory and CPU of process `pid` and its children, from `ps -A -o pid=,ppid=,rss=,%cpu=` output. */
export const treeFootprint = (psOutput: string, pid: number): Footprint => {
  const tree = psOutput.trim().split("\n").map((line) => line.trim().split(/\s+/).map(Number) as [number, number, number, number])
  const ids = new Set([pid])
  for (let grew = true; grew; ) {
    grew = false
    for (const [child, parent] of tree) if (ids.has(parent) && !ids.has(child)) (ids.add(child), (grew = true))
  }
  const rows = tree.filter(([id]) => ids.has(id))
  return { rssMiB: rows.reduce((sum, row) => sum + row[2], 0) / 1024, cpuPercent: rows.reduce((sum, row) => sum + row[3], 0) }
}

const processFootprint = async (pid: number) => treeFootprint(await Bun.$`ps -A -o pid=,ppid=,rss=,%cpu=`.text(), pid)

/** Memory and CPU of a container (on the EC2 box when DOCKER_HOST points there). */
export const containerFootprint = async (container: string): Promise<Footprint> => {
  const [memory, cpu] = (await Bun.$`docker stats --no-stream --format ${"{{.MemUsage}}|{{.CPUPerc}}"} ${container}`.text()).trim().split("|")
  const [, amount, unit] = memory!.match(/^([\d.]+)\s*([KMG]i?B)/)!
  const mib = Number(amount) * ({ KiB: 1 / 1024, KB: 1 / 1024, MiB: 1, MB: 1, GiB: 1024, GB: 1024 } as Record<string, number>)[unit!]!
  return { rssMiB: mib, cpuPercent: Number(cpu!.replace("%", "")) }
}

/**
 * The opencode config for a brain: the scripted model, every tool allowed, no title calls, no updates. `probes` is
 * the probes folder as a path on the brain's machine. `extra` adds W5's MCP servers and references.
 */
export const brainConfig = (modelUrl: string, options: { mcp: boolean; probes: string; apiKey?: string; live?: LiveModel; extra?: BrainExtra }) => ({
  $schema: "https://opencode.ai/config.json",
  autoupdate: false,
  share: "disabled",
  model: "scripted/scripted-0",
  permission: { "*": "allow" },
  // The probes of metric #7: one stdio MCP server and one skill. A session on a hand starts its stdio MCP servers on
  // the hand (opencode core/src/mcp/stdio.ts), so every hand carries the probe server and names its folder in
  // BH_PROBES. W1 runs without it, so its first token measures the harness alone.
  ...((options.mcp || options.extra?.mcp) && {
    mcp: {
      ...(options.mcp && { probe: { type: "local", command: ["sh", "-c", 'exec bun "$BH_PROBES/mcp.ts"'] } }),
      ...options.extra?.mcp,
    },
  }),
  ...(options.extra?.references && { references: options.extra.references }),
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

/** W5's additions to the config: MCP servers by name, and git references. */
export type BrainExtra = { mcp?: Record<string, unknown>; references?: Record<string, unknown> }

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
const hostEnv = (input: StartBrain & { password: string; probes: string; database: string; caPath?: string }) => ({
  LANG: "en_US.UTF-8",
  PORT: "0",
  BRAIN_PASSWORD: input.password,
  BRAIN_CONFIG: JSON.stringify(brainConfig(input.modelUrl, { mcp: input.mcp, probes: input.probes, apiKey: input.plant?.config ?? input.modelKey, live: input.live, extra: input.extra })),
  ...(input.plant && { BH_FAKE_CLOUD_KEY: input.plant.env }),
  BRAIN_DATABASE: input.database,
  BH_PROBES: input.probes,
  ...(input.caPath && { NODE_EXTRA_CA_CERTS: input.caPath }),
  ...(input.tls && { BRAIN_TLS_CERT: input.tls.cert, BRAIN_TLS_KEY: input.tls.key }),
  OPENCODE_DISABLE_CLAUDE_CODE: "1",
  OPENCODE_DISABLE_FREE_MODELS: "1",
})

/** Fake secrets W4 plants in the brain: an environment variable, the model's API key in the config, and a file. */
export type Plant = { env: string; config: string; file: string }

/**
 * A live model: a provider entry whose API key is `{env:GATEWAY_API_KEY}`, so the key itself only travels in the
 * brain's environment (a Worker secret for a Durable Object), never in a config file.
 */
export type LiveModel = { providerID: string; provider: Record<string, unknown> }

/**
 * `modelUrl` is the scripted model as the runner reaches it; each brain maps it with `reach`. `modelKey` is the
 * scripted model's key. `extraEnv` adds variables to the brain, such as GATEWAY_API_KEY for the live model.
 */
export type StartBrain = { modelUrl: string; modelKey?: string; mcp: boolean; tls?: Tls; plant?: Plant; extraEnv?: Record<string, string>; live?: LiveModel; extra?: BrainExtra }

const plantedFile = ".config/bh-fake/credentials"

/** Starts the brain host on this machine: the Mac brain. `tls` makes it serve HTTPS. */
export const startMacBrain = async (input: StartBrain): Promise<Brain> => {
  await mkdir(scratch, { recursive: true })
  const folder = await mkdtemp(`${scratch}/brain-`)
  const home = `${folder}/home`
  const work = `${folder}/work`
  await Promise.all([mkdir(home, { recursive: true }), mkdir(work, { recursive: true }), mkdir(`${folder}/tmp`, { recursive: true })])
  if (input.plant) await Bun.write(`${home}/${plantedFile}`, `aws_secret_access_key = ${input.plant.file}\n`)
  const password = randomBytes(32).toString("base64url")
  const port = freePort()
  const caPath = input.tls ? (await testTls()).caPath : undefined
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
    const auth = `Basic ${btoa(`opencode:${password}`)}`
    return {
      url,
      auth,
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
      where: async () => (await trustingFetch(input.tls)(`${url}/bh/where`, { headers: { authorization: auth } })).json() as Promise<Record<string, unknown>>,
      stop,
    }
  } catch (error) {
    await stop()
    throw error
  }
}

/**
 * The brain image, tagged with a hash of its inputs and built when that tag is missing. With DOCKER_HOST on the EC2
 * box, it is built there, for x86.
 */
export const brainImage = async () => {
  const evals = path.dirname(root)
  // Only what the brain runs, so editing the runner or the report does not rebuild it.
  const inputs = ["package.json", "bun.lock", ...["host.ts", "driver.ts", "timing.ts", "model.ts", "copier.ts", "docker/brain.Dockerfile", "probes/mcp.ts", "probes/skills/probe/SKILL.md", "probes/skills/w5/SKILL.md", "probes/skills/w5/reference.md", "probes/skills/w5/scripts/probe.sh"].map((file) => `brains-and-hands/${file}`)]
  const hash = new Bun.CryptoHasher("sha256")
  for (const input of inputs) hash.update(input).update(await Bun.file(`${evals}/${input}`).arrayBuffer())
  const tag = `brains-hands-brain:${hash.digest("hex").slice(0, 12)}`
  if ((await Bun.$`docker image inspect ${tag}`.quiet().nothrow()).exitCode !== 0)
    await Bun.$`docker build --quiet --label experiment=brains-hands -f brains-and-hands/docker/brain.Dockerfile -t ${tag} .`.cwd(evals).quiet()
  return tag
}

/** Removes a container of ours by name, if it exists. Refuses a container without our label. */
export const removeOurContainer = async (name: string) => {
  const label = (await Bun.$`docker inspect --format ${"{{index .Config.Labels \"experiment\"}}"} ${name}`.quiet().nothrow()).stdout.toString().trim()
  if (!label) return
  if (label !== "brains-hands") throw new Error(`container ${name} is not ours (label ${label}); not removing it`)
  await Bun.$`docker rm --force ${name}`.quiet().nothrow()
}

/** EC2 hand and model URLs as a container on the box's Docker network reaches them. */
const onBoxNetwork = (url: string) => {
  const match = url.match(/^https:\/\/([\w-]+)\.bh\.agentfactorio\.com(\/.*)?$/)
  if (!match) return url
  // Each container listens on its own port inside the network: hands on 4100, the model and the log on theirs.
  const port = match[1] === ec2.model.name ? ec2.model.port : match[1] === ec2.log.name ? ec2.log.port : 4100
  return `http://${match[1]}:${port}${match[2] ?? ""}`
}

/**
 * The EC2 brain: host.ts in a container on the EC2 box, many sessions in one container, 1 vCPU / 2 GB pinned to its
 * own core. `slot` picks the container: `brain`, or `brain-r` for R1's replacement brain.
 */
export const startEc2Brain = async (input: StartBrain & { slot?: "brain" | "brain-r" }): Promise<Brain> => {
  await ec2Docker()
  const slot = input.slot === "brain-r" ? ec2.brainR : ec2.brain
  const password = randomBytes(32).toString("base64url")
  const env = {
    ...hostEnv({ ...input, modelUrl: onBoxNetwork(input.modelUrl), password, probes: "/opt/bh/brains-and-hands/probes", database: "/home/bun/opencode.db" }),
    PORT: "4200",
    BRAIN_HOST: "0.0.0.0",
    ...(input.extraEnv ?? {}),
  }
  const image = await brainImage()
  // A new container: an empty machine, at the slot's fixed name and port, so the brain's address survives restarts.
  const run = async () => {
    await removeOurContainer(slot.name)
    // Secrets go in through the environment of `docker run`, not its arguments, so `ps` does not show them.
    const child = Bun.spawn(
      ["docker", "run", "--detach", "--name", slot.name, "--label", "experiment=brains-hands", "--network", ec2.network, ...taskArgs(slot.cpu), ...Object.keys(env).flatMap((name) => ["--env", name]), "--publish", `127.0.0.1:${slot.port}:4200`, image],
      { env: { ...process.env, ...env }, stdout: "pipe", stderr: "pipe" },
    )
    if ((await child.exited) !== 0) throw new Error(`docker run failed: ${await new Response(child.stderr).text()}`)
  }
  const url = ec2Url(slot.name)
  let lost = false
  const stop = () => removeOurContainer(slot.name)
  try {
    await run()
    await waitReady(url, 60)
    if (input.plant) {
      const planted = await dockerExec(slot.name, `mkdir -p ~/.config/bh-fake && printf 'aws_secret_access_key = %s\\n' "$BH_PLANT" > ~/${plantedFile}`, { env: { BH_PLANT: input.plant.file } })
      if (planted.code !== 0) throw new Error(`could not plant the credentials file in the brain container: ${planted.output}`)
    }
    const auth = `Basic ${btoa(`opencode:${password}`)}`
    return {
      url,
      auth,
      work: "/work",
      reach: onBoxNetwork,
      footprint: () => containerFootprint(slot.name),
      home: "/home/bun",
      password,
      control: {
        // The container's disk survives a process crash and a clean stop: the same container starts again.
        crash: async () => void (await Bun.$`docker kill --signal KILL ${slot.name}`.quiet().nothrow()),
        halt: async () => void (await Bun.$`docker stop --time 10 ${slot.name}`.quiet().nothrow()),
        start: async () => {
          if (lost) {
            lost = false
            await run()
          } else await Bun.$`docker start ${slot.name}`.quiet()
          await waitReady(url, 60)
        },
        lose: async () => {
          await removeOurContainer(slot.name)
          lost = true
        },
      },
      exec: (command, cwd) => dockerExec(slot.name, command, { cwd }),
      where: async () => (await fetch(`${url}/bh/where`, { headers: { authorization: auth } })).json() as Promise<Record<string, unknown>>,
      stop,
    }
  } catch (error) {
    await stop()
    throw error
  }
}

/**
 * Creates an E2B sandbox of ours: tagged, 10 min timeout. While this process uses it, the timeout is pushed out every
 * 2 min, so a long cell keeps its sandbox; if the runner dies, the sandbox still ends within 10 min.
 */
export const createSandbox = async (template: "brain" | "hand") => {
  const tag = (await readState()).e2b?.[template] ?? e2bTemplates[template]
  const apiKey = await e2bKey()
  // At most 5 of our sandboxes at once, across parallel runners: wait while 5 run.
  for (let waited = 0; ; waited++) {
    const running = await Sandbox.list({ apiKey, query: { metadata: e2bMetadata, state: ["running"] } }).nextItems().catch(() => [])
    if (running.length < e2bMaxConcurrent) break
    if (waited > 900) throw new Error("waited 30 min for a free E2B slot")
    await Bun.sleep(2_000)
  }
  const sandbox = await Sandbox.create(tag, { apiKey: await e2bKey(), metadata: { ...e2bMetadata, role: template }, timeoutMs: e2bTimeoutMs })
  const keepAlive = setInterval(() => void sandbox.setTimeout(e2bTimeoutMs).catch(() => {}), 120_000)
  const kill = sandbox.kill.bind(sandbox)
  sandbox.kill = async (...args: Parameters<typeof kill>) => {
    clearInterval(keepAlive)
    return kill(...args)
  }
  return sandbox
}

/** Runs a command in a sandbox and returns its exit code and output, never throwing on a non-zero exit. */
export const sandboxExec = async (sandbox: Sandbox, command: string, cwd?: string) => {
  try {
    const result = await sandbox.commands.run(command, { cwd, timeoutMs: 120_000 })
    return { code: result.exitCode, output: result.stdout + result.stderr }
  } catch (error) {
    const failed = error as { exitCode?: number; stdout?: string; stderr?: string }
    return { code: failed.exitCode ?? -1, output: `${failed.stdout ?? ""}${failed.stderr ?? String(error)}` }
  }
}

/**
 * The E2B brain: host.ts in its own sandbox (1 vCPU / 2 GB), from the brains-hands-brain template. The sandbox ends
 * TLS, so the host serves plain HTTP inside. `lose` kills the sandbox; R1 then starts a new brain.
 */
export const startE2bBrain = async (input: StartBrain & { sandbox?: Sandbox }): Promise<Brain> => {
  const sandbox = input.sandbox ?? (await createSandbox("brain"))
  const password = randomBytes(32).toString("base64url")
  const home = "/home/user"
  const work = `${home}/work`
  const env = {
    ...hostEnv({ ...input, password, probes: "/opt/bh/brains-and-hands/probes", database: `${home}/opencode.db` }),
    PORT: "4200",
    BRAIN_HOST: "0.0.0.0",
    HOME: home,
    PWD: work,
    ...(input.extraEnv ?? {}),
  }
  const launch = async () => {
    await sandbox.commands.run(`mkdir -p ${work} && cd ${work} && exec bun /opt/bh/brains-and-hands/host.ts >> /tmp/host.log 2>&1`, { background: true, envs: env, timeoutMs: 0 })
    await waitReady(url, 60)
  }
  const url = `https://${sandbox.getHost(4200)}`
  const stop = async () => void (await sandbox.kill().catch(() => {}))
  try {
    if (input.plant) await sandbox.files.write(`${home}/${plantedFile}`, `aws_secret_access_key = ${input.plant.file}\n`)
    await launch()
    const auth = `Basic ${btoa(`opencode:${password}`)}`
    const killHost = (signal: string) => sandboxExec(sandbox, `pkill -${signal} -f brains-and-hands/host.ts; sleep 0.5`).then(() => {})
    return {
      url,
      auth,
      work,
      reach: (url) => url,
      footprint: async () => {
        const out = (await sandboxExec(sandbox, `echo $(pgrep -o -f brains-and-hands/host.ts); ps -A -o pid=,ppid=,rss=,%cpu=`)).output
        const [pid, ...rest] = out.split("\n")
        return treeFootprint(rest.join("\n"), Number(pid))
      },
      home,
      password,
      control: { crash: () => killHost("KILL"), halt: () => killHost("TERM"), start: launch, lose: stop },
      exec: (command, cwd) => sandboxExec(sandbox, command, cwd),
      where: async () => ({ sandbox: sandbox.sandboxId, ...((await (await fetch(`${url}/bh/where`, { headers: { authorization: auth } })).json()) as object) }),
      stop,
    }
  } catch (error) {
    await stop()
    throw error
  }
}

/**
 * The Durable Object brain: the deployed Worker (cloud.ts deploy-do), one object per session (`fresh`). Its init
 * carries a new password and the config for each object; the gateway key and the planted environment value are
 * Worker secrets. A Durable Object keeps its storage when its machine goes, so `lose` is a crash.
 */
export const startDoCloudBrain = async (input: StartBrain & { name?: string }): Promise<Brain> => {
  const state = await readState()
  if (!state.doUrl || !state.doAdminKey) throw new Error("the Worker is not deployed: run `bun cloud-setup.ts deploy-do` first")
  const name = input.name ?? `bh-${randomBytes(6).toString("hex")}`
  const url = `${state.doUrl}/do/${name}`
  const password = randomBytes(32).toString("base64url")
  // A Durable Object has no filesystem: the skill folder does not exist there, and stdio MCP servers start on the hand.
  const config = brainConfig(input.modelUrl, { mcp: input.mcp, probes: "/skills-are-plugins-on-a-durable-object", apiKey: input.plant?.config ?? input.modelKey, live: input.live, extra: input.extra })
  const admin = { authorization: `Bearer ${state.doAdminKey}`, "content-type": "application/json" }
  const init = await fetch(`${url}/bh/init`, { method: "POST", headers: admin, body: JSON.stringify({ password, config }) })
  if (!init.ok) throw new Error(`Durable Object init answered ${init.status}: ${await init.text()}`)
  const auth = `Basic ${btoa(`opencode:${password}`)}`
  const post = (route: string) => fetch(`${url}${route}`, { method: "POST", headers: { authorization: auth } }).then(() => {})
  return {
    url,
    auth,
    work: "/",
    reach: (url) => url,
    footprint: async () => ({ rssMiB: 0, cpuPercent: 0 }),
    password,
    control: {
      crash: () => post("/bh/abort"),
      halt: () => post("/bh/abort"),
      start: () => waitReady(url, 60),
      lose: () => post("/bh/abort"),
    },
    fresh: () => startDoCloudBrain(input),
    where: async () => (await fetch(`${url}/bh/where`, { headers: { authorization: auth } })).json() as Promise<Record<string, unknown>>,
    stop: async () => void (await fetch(`${url}/bh/wipe`, { method: "POST", headers: admin }).catch(() => {})),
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

export const freePort = () => {
  const server = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data: () => {} } })
  const port = server.port
  server.stop(true)
  return port
}

/**
 * The W6 heap-curve brain: the same Worker under `wrangler dev`, whose isolate heap the inspector reads. Local workerd
 * does not enforce 128 MB. `persistTo` keeps the object's storage across restarts.
 */
export const startDoDevBrain = async (input: StartBrain & { persistTo?: string; name?: string }): Promise<Brain> => {
  await mkdir(scratch, { recursive: true })
  const folder = await mkdtemp(`${scratch}/do-`)
  const password = randomBytes(32).toString("base64url")
  const adminKey = randomBytes(32).toString("hex")
  const config = brainConfig(input.modelUrl, { mcp: input.mcp, probes: "/skills-are-plugins-on-a-durable-object", apiKey: input.plant?.config ?? input.modelKey, live: input.live, extra: input.extra })
  await Bun.write(
    `${folder}/wrangler.jsonc`,
    JSON.stringify({
      name: "brains-hands-brain",
      main: `${root}/do/worker.ts`,
      compatibility_date: "2026-11-01",
      compatibility_flags: ["nodejs_compat"],
      durable_objects: { bindings: [{ name: "BRAIN", class_name: "Brain" }] },
      migrations: [{ tag: "v1", new_sqlite_classes: ["Brain"] }],
      ...(input.plant && { vars: { BH_FAKE_CLOUD_KEY: input.plant.env } }),
    }),
  )
  const port = freePort()
  const inspectorPort = freePort()
  const persistTo = input.persistTo ?? `${folder}/state`
  // Secrets go in as --var arguments, not into a file.
  const secretVars = Object.entries({ ADMIN_KEY: adminKey, ...(input.extraEnv ?? {}) }).flatMap(([name, value]) => ["--var", `${name}:${value}`])
  let wrangler: ReturnType<typeof Bun.spawn> | undefined
  const base = `http://127.0.0.1:${port}`
  const name = input.name ?? "brain"
  const url = `${base}/do/${name}`
  const launch = async () => {
    const child = Bun.spawn(
      [`${path.dirname(root)}/node_modules/.bin/wrangler`, "dev", "--config", `${folder}/wrangler.jsonc`, "--ip", "127.0.0.1", "--port", String(port), "--inspector-port", String(inspectorPort), "--persist-to", persistTo, "--show-interactive-dev-session=false", ...secretVars],
      {
        cwd: folder,
        env: { PATH: process.env.PATH!, HOME: folder, WRANGLER_SEND_METRICS: "false", CI: "1", XDG_CONFIG_HOME: `${folder}/.config` },
        stdout: process.env.BRAIN_STDERR ? "inherit" : "ignore",
        stderr: process.env.BRAIN_STDERR ? "inherit" : "ignore",
      },
    )
    wrangler = child
    // The Worker answers 409 before init and 401 after; either means it is up.
    for (let attempt = 0; ; attempt++) {
      const status = await fetch(`${url}/bh/sessions`, { method: "POST" }).then((response) => response.status).catch(() => 0)
      if (status === 401 || status === 409) break
      if (child.exitCode !== null) throw new Error("wrangler dev stopped before it was ready")
      if (attempt > 300) throw new Error("wrangler dev did not answer within 60 s")
      await Bun.sleep(200)
    }
    const init = await fetch(`${url}/bh/init`, { method: "POST", headers: { authorization: `Bearer ${adminKey}`, "content-type": "application/json" }, body: JSON.stringify({ password, config }) })
    if (!init.ok) throw new Error(`init answered ${init.status}: ${await init.text()}`)
  }
  const kill = async (signal: NodeJS.Signals) => {
    if (!wrangler) return
    const pids = await descendants(wrangler.pid)
    if (signal === "SIGKILL") for (const pid of pids) process.kill(pid, "SIGKILL")
    wrangler.kill(signal)
    await wrangler.exited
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
    const auth = `Basic ${btoa(`opencode:${password}`)}`
    return {
      url,
      auth,
      work: "/",
      reach: (url) => url,
      footprint: async () => {
        if (!wrangler) return { rssMiB: 0, cpuPercent: 0 }
        const [tree, heap] = await Promise.all([processFootprint(wrangler.pid), isolateHeapMiB(inspectorPort).catch(() => undefined)])
        return { ...tree, ...(heap !== undefined && { isolateHeapMiB: heap }) }
      },
      password,
      control: { crash: () => kill("SIGKILL"), halt: () => kill("SIGINT"), start: launch, lose: () => kill("SIGKILL") },
      where: async () => (await fetch(`${url}/bh/where`, { headers: { authorization: auth } })).json() as Promise<Record<string, unknown>>,
      stop,
    }
  } catch (error) {
    await stop()
    throw error
  }
}

export { tlsFolder }
