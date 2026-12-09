// The cloud run's fixed names, ports and secrets, and the runner's link to the EC2 box's Docker.
//
//   runner (Mac) ── aws ssm start-session, port forward ──▶ EC2 127.0.0.1:2375 (dockerd) ── docker run/stats/kill
//   runner (Mac) ── HTTPS <name>.bh.agentfactorio.com ──▶ Caddy on EC2 ── 127.0.0.1:<port> ──▶ container
//
// Secrets stay in memory or in their source file. The one file this module writes, .cache/cloud/state.json (mode
// 0600, gitignored), holds the deployed Worker's URL and its admin key, which only control that Worker.

import { chmod, mkdir } from "node:fs/promises"
import os from "node:os"
import path from "node:path"

export const root = import.meta.dir
export const domain = "bh.agentfactorio.com"
export const awsProfile = "useren-admin"
export const awsRegion = "us-east-1"
export const tag = { experiment: "brains-hands" }

/** The containers on the EC2 box: their name, the host port Caddy forwards to, and the vCPU they are pinned to. */
export const ec2 = {
  brain: { name: "brain", port: 4200, cpu: 2 },
  /** R1: the replacement brain on the same box. */
  brainR: { name: "brain-r", port: 4201, cpu: 2 },
  hands: [
    { name: "hand-1", port: 4101, cpu: 3 },
    { name: "hand-2", port: 4102, cpu: 4 },
    { name: "hand-3", port: 4103, cpu: 5 },
    { name: "hand-4", port: 4104, cpu: 6 },
  ],
  handShared: { name: "hand-shared", port: 4105, cpu: 7 },
  model: { name: "model", port: 4300 },
  log: { name: "log", port: 4400 },
  /** The Docker network the containers share, so the EC2 brain reaches a hand at http://hand-1:4100. */
  network: "bh",
  /** Model, Caddy, Postgres and the copier share these. */
  sharedCpus: "0,1",
} as const

/** The public URL of a container on the EC2 box. */
export const ec2Url = (name: string) => `https://${name}.${domain}`

/** BH_MODEL_URL and BH_MODEL_KEY point the runner at a local scripted model, for local smoke runs. */
export const scriptedModelUrl = process.env.BH_MODEL_URL ?? `${ec2Url(ec2.model.name)}/v1`

/** The Haiku model through the Ren gateway; without the `ren/` prefix the gateway answers 403. */
export const haiku = { providerID: "gateway", id: "ren/anthropic/claude-haiku-5-5" }

export const providersFile = path.resolve(root, "../t3-code-review/providers.local.json")
export const e2bKeyFile = path.join(os.homedir(), ".local/state/ren-stack/e2b.secrets.env.prod-backup")

/** The gateway's provider entry and key, from the providers file. */
export const gateway = async () => {
  const config = (await Bun.file(providersFile).json()) as { provider: Record<string, { options: { apiKey: string; baseURL: string } & Record<string, unknown> } & Record<string, unknown>> }
  const entry = config.provider[haiku.providerID]
  if (!entry) throw new Error(`${providersFile} has no "${haiku.providerID}" provider`)
  return { entry, key: entry.options.apiKey }
}

/** The E2B key, read from its file into memory. */
export const e2bKey = async () => {
  const line = (await Bun.file(e2bKeyFile).text()).split("\n").find((line) => line.startsWith("E2B_API_KEY="))
  if (!line) throw new Error(`no E2B_API_KEY in ${e2bKeyFile}`)
  return line.slice("E2B_API_KEY=".length).trim().replace(/^["']|["']$/g, "")
}

export const e2bTemplates = { brain: "brains-hands-brain", hand: "brains-hands-hand" }

/** Every E2B sandbox of the run carries this metadata; cleanup kills only sandboxes that have it. */
export const e2bMetadata = { experiment: "brains-hands" }
export const e2bTimeoutMs = 10 * 60_000
export const e2bMaxConcurrent = 5

const stateFile = `${root}/.cache/cloud/state.json`

export type State = {
  /** The deployed Worker, as https://brains-hands-brain.<account>.workers.dev. */
  doUrl?: string
  /** Bearer key for the Worker's /do/<name>/bh/init; a Worker secret too. */
  doAdminKey?: string
  /** W4's planted environment value in the Worker; a Worker secret too. */
  doPlantEnv?: string
  /** E2B template tags in use. */
  e2b?: { brain?: string; hand?: string }
  /** Bearer keys of the scripted model and the copier on the EC2 box, made by `cloud-setup.ts box`. */
  modelKey?: string
  logKey?: string
}

export const readState = async (): Promise<State> => {
  const state = (await Bun.file(stateFile).exists()) ? ((await Bun.file(stateFile).json()) as State) : {}
  return process.env.BH_MODEL_KEY ? { ...state, modelKey: process.env.BH_MODEL_KEY } : state
}

export const writeState = async (patch: Partial<State>) => {
  await mkdir(path.dirname(stateFile), { recursive: true })
  await Bun.write(stateFile, JSON.stringify({ ...(await readState()), ...patch }, null, 2))
  await chmod(stateFile, 0o600)
}

const aws = (args: string[]) => Bun.$`aws ${args} --profile ${awsProfile} --region ${awsRegion}`

/** Terraform outputs of infra/: the instance and its address. */
export const infraOutputs = async () => {
  const outputs = (await Bun.$`terraform -chdir=${root}/infra output -json`.json()) as Record<string, { value: string }>
  const value = (name: string) => outputs[name]?.value ?? (() => { throw new Error(`terraform output ${name} is missing; run terraform apply in infra/ first`) })()
  return { instanceId: value("instance_id"), publicIp: value("public_ip"), subnetId: value("subnet_id"), securityGroupId: value("security_group_id"), cluster: value("calibration_cluster"), taskDefinition: value("calibration_task_definition") }
}

let tunnel: Promise<string> | undefined

/**
 * DOCKER_HOST for the EC2 box's dockerd, through an SSM port forward (no SSH, no open Docker port). Started once per
 * process; later calls reuse it. Sets process.env.DOCKER_HOST, so every `docker` call of this process goes to EC2.
 */
export const ec2Docker = () =>
  (tunnel ??= (async () => {
    const { instanceId } = await infraOutputs()
    const server = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data: () => {} } })
    const port = server.port
    server.stop(true)
    const child = Bun.spawn(
      ["aws", "ssm", "start-session", "--target", instanceId, "--document-name", "AWS-StartPortForwardingSession", "--parameters", JSON.stringify({ portNumber: ["2375"], localPortNumber: [String(port)] }), "--profile", awsProfile, "--region", awsRegion],
      { stdout: "ignore", stderr: "ignore" },
    )
    process.on("exit", () => child.kill())
    const host = `tcp://127.0.0.1:${port}`
    for (let attempt = 0; ; attempt++) {
      if ((await Bun.$`docker --host ${host} version --format {{.Server.Version}}`.quiet().nothrow()).exitCode === 0) break
      if (child.exitCode !== null) throw new Error("the SSM port forward to the EC2 box stopped")
      if (attempt > 60) throw new Error("the EC2 box's Docker did not answer within 30 s")
      await Bun.sleep(500)
    }
    process.env.DOCKER_HOST = host
    return host
  })())

/**
 * Runs a command in a container on the EC2 box through the Docker Engine API, and returns its exit code and output.
 * The Docker CLI's attached streams (`docker exec`, `docker run` without -d) come back empty through the SSM port
 * forward; the API's plain HTTP response does not. `env` passes values without a command line or stdin.
 */
export const dockerExec = async (container: string, command: string, options: { cwd?: string; env?: Record<string, string> } = {}) => {
  const host = (await ec2Docker()).replace("tcp://", "http://")
  const created = await fetch(`${host}/containers/${container}/exec`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ Cmd: ["sh", "-c", command], AttachStdout: true, AttachStderr: true, Tty: false, ...(options.cwd && { WorkingDir: options.cwd }), ...(options.env && { Env: Object.entries(options.env).map(([name, value]) => `${name}=${value}`) }) }),
  })
  if (!created.ok) throw new Error(`exec create in ${container} answered ${created.status}: ${await created.text()}`)
  const { Id } = (await created.json()) as { Id: string }
  const started = await fetch(`${host}/exec/${Id}/start`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ Detach: false, Tty: false }) })
  // The body is frames: 1 byte stream, 3 bytes zero, 4 bytes length, then the bytes.
  const bytes = new Uint8Array(await started.arrayBuffer())
  let output = ""
  for (let offset = 0; offset + 8 <= bytes.length; ) {
    const length = new DataView(bytes.buffer, bytes.byteOffset + offset + 4, 4).getUint32(0)
    output += new TextDecoder().decode(bytes.subarray(offset + 8, offset + 8 + length))
    offset += 8 + length
  }
  const { ExitCode } = (await (await fetch(`${host}/exec/${Id}/json`)).json()) as { ExitCode: number | null }
  return { code: ExitCode ?? -1, output }
}

/** Round trip to a URL: the median of `count` GETs over one kept-alive connection, after one warm-up. */
export const measureRtt = async (url: string, init: RequestInit = {}, count = 5) => {
  await fetch(url, init).then((response) => response.arrayBuffer()).catch(() => {})
  const samples: number[] = []
  for (let index = 0; index < count; index++) {
    const started = performance.now()
    await fetch(url, init).then((response) => response.arrayBuffer()).catch(() => {})
    samples.push(performance.now() - started)
  }
  return Math.round(samples.sort((a, b) => a - b)[Math.floor(samples.length / 2)]!)
}

export { aws }
