// The machines of a run (rerun.md 3): Fargate tasks through the AWS CLI, and E2B sandboxes through the SDK. Each runs
// rerun/machine.ts; this file starts it, finds its addresses, waits until every process answers, and stops it.
//
//   Fargate brain   runner ── http://<private IP>:4200+i ──▶ host.ts       (us-east-1 only)
//   Fargate hand    brains ── https://<public IP>:4100+i ──▶ hand.ts       (certificate from the run's test CA)
//   E2B             runner, brains ── https://<port>-<sandbox>.e2b.app ──▶ host.ts or hand.ts (E2B ends TLS)
//   control         runner ── :4000 /bh/health, /bh/stats ──▶ machine.ts

import { randomBytes } from "node:crypto"
import { Sandbox } from "e2b"
import { handToken } from "../hand.js"
import type { BrainProc, HandProc } from "./batch.js"

/** Terraform's `infra` output (rerun/infra/main.tf), given to the runner as BH_INFRA. */
export type Infra = {
  bucket: string
  regions: {
    east: { region: string; cluster: string; brain: string; hand: string; subnets: string[]; securityGroup: string }
    far: { region: string; cluster: string; hand: string; subnets: string[]; securityGroup: string }
  }
}

/** The run's shared settings: the test CA for hands, the brains' config, the E2B templates. */
export type FleetConfig = { infra: Infra; ca: { cert: string; key: string }; brainConfig: string; gatewayKey: string; e2bKey: string; templates: { small: string; big: string } }

export type Machine = {
  name: string
  where: string
  role: "brain" | "hand"
  vcpu: number
  memoryMiB: number
  brains: BrainProc[]
  hands: HandProc[]
  /** GET /bh/health and /bh/stats. */
  control: { url: string; token: string }
  health: () => Promise<Health>
  stats: (since: number) => Promise<Array<[number, number, number, number]>>
  stop: () => Promise<void>
}

export type Health = { ready: boolean; cpuModel: string; publicIp?: string; children: Array<{ index: number; port: number; ready: boolean; exit?: number }> }

/** Fargate's sizes: memory steps for each vCPU count (MiB). The runner asks for the smallest that fits. */
export const fargateMemory = (vcpu: number, memoryMiB: number) => {
  const min = { 0.25: 512, 0.5: 1024, 1: 2048, 2: 4096, 4: 8192, 8: 16384, 16: 32768 }[vcpu]
  if (!min) throw new Error(`no Fargate size with ${vcpu} vCPU`)
  return Math.max(min, Math.ceil(memoryMiB / 1024) * 1024)
}

const aws = async (region: string, args: string[]) => {
  const result = await Bun.$`aws ${args} --region ${region} --output json`.quiet().nothrow()
  if (result.exitCode !== 0) throw new Error(`aws ${args.slice(0, 2).join(" ")}: ${result.stderr.toString().slice(0, 500)}`)
  return JSON.parse(result.stdout.toString() || "{}")
}

const controlToken = () => randomBytes(16).toString("hex")

const getJson = async <T>(url: string, token: string) => {
  const response = await fetch(url, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10_000) })
  if (!response.ok) throw new Error(`${url} answered ${response.status}`)
  return (await response.json()) as T
}

const waitHealthy = async (machine: Machine, seconds: number) => {
  let last: unknown
  for (const deadline = Date.now() + seconds * 1000; Date.now() < deadline; await Bun.sleep(1000)) {
    const health = await machine.health().catch((error) => ((last = error), undefined))
    if (health?.children.some((child) => child.exit !== undefined)) throw new Error(`${machine.name}: a process exited at start: ${JSON.stringify(health.children)}`)
    if (health?.ready) return health
  }
  throw new Error(`${machine.name} not ready within ${seconds} s: ${String(last)}`)
}

/** Environment of a machine: its role and size, and the secrets of its role only. Hands get none. */
const machineEnv = (config: FleetConfig, input: { role: "brain" | "hand"; procs: number; vcpu: number; memoryMiB: number; token: string; password: string; handKey: string; tls: boolean }) => ({
  BH_ROLE: input.role,
  BH_PROCS: String(input.procs),
  BH_VCPU: String(input.vcpu),
  BH_MEMORY_MIB: String(input.memoryMiB),
  BH_CONTROL_TOKEN: input.token,
  ...(input.role === "brain" ? { BRAIN_PASSWORD: input.password, BRAIN_CONFIG: config.brainConfig, BH_CA_CERT: config.ca.cert } : { HAND_KEY: input.handKey, ...(input.tls && { BH_CA_CERT: config.ca.cert, BH_CA_KEY: config.ca.key }) }),
})

const procsOf = (input: { name: string; role: "brain" | "hand"; procs: number; brainUrl: (port: number) => string; handUrl: (port: number) => string; password: string; handKey: string }) => {
  const auth = `Basic ${btoa(`opencode:${input.password}`)}`
  const token = handToken(input.handKey, Math.floor(Date.now() / 1000) + 2 * 86_400)
  const indexes = Array.from({ length: input.procs }, (_, index) => index)
  return {
    brains: input.role === "brain" ? indexes.map((index): BrainProc => ({ machine: input.name, index, url: input.brainUrl(4200 + index), auth })) : [],
    hands: input.role === "hand" ? indexes.map((index): HandProc => ({ machine: input.name, index, url: input.handUrl(4100 + index), reach: input.handUrl(4100 + index), token })) : [],
  }
}

/** A Fargate task running machine.ts. Brains only in us-east-1, where the runner reaches their private IP. */
export const startFargate = async (config: FleetConfig, input: { name: string; region: "east" | "far"; role: "brain" | "hand"; procs: number; vcpu: number; memoryMiB: number }): Promise<Machine> => {
  const place = config.infra.regions[input.region]
  const definition = input.role === "brain" ? (place as Infra["regions"]["east"]).brain : place.hand
  if (!definition) throw new Error(`no ${input.role} task definition in ${place.region}`)
  const memoryMiB = fargateMemory(input.vcpu, input.memoryMiB)
  const token = controlToken()
  const password = randomBytes(24).toString("base64url")
  const handKey = randomBytes(32).toString("hex")
  const env = machineEnv(config, { ...input, memoryMiB, token, password, handKey, tls: true })
  const overrides = {
    cpu: String(input.vcpu * 1024),
    memory: String(memoryMiB),
    containerOverrides: [{ name: "machine", environment: Object.entries(env).map(([name, value]) => ({ name, value })) }],
  }
  const network = { awsvpcConfiguration: { subnets: place.subnets, securityGroups: [place.securityGroup], assignPublicIp: "ENABLED" } }
  const started = await aws(place.region, ["ecs", "run-task", "--cluster", place.cluster, "--task-definition", definition, "--launch-type", "FARGATE", "--network-configuration", JSON.stringify(network), "--overrides", JSON.stringify(overrides), "--tags", `key=experiment,value=brains-hands`, `key=name,value=${input.name}`, "--started-by", "brains-hands-rerun"])
  const taskArn = started.tasks?.[0]?.taskArn as string | undefined
  if (!taskArn) throw new Error(`${input.name}: run-task started nothing: ${JSON.stringify(started.failures ?? started).slice(0, 400)}`)
  const stop = async () => void (await aws(place.region, ["ecs", "stop-task", "--cluster", place.cluster, "--task", taskArn, "--reason", "brains-hands rerun done"]).catch(() => {}))
  try {
    let privateIp: string | undefined
    let eni: string | undefined
    for (const deadline = Date.now() + 180_000; ; await Bun.sleep(3000)) {
      const task = (await aws(place.region, ["ecs", "describe-tasks", "--cluster", place.cluster, "--tasks", taskArn])).tasks[0]
      const details = (task.attachments?.[0]?.details ?? []) as Array<{ name: string; value: string }>
      privateIp = details.find((detail) => detail.name === "privateIPv4Address")?.value
      eni = details.find((detail) => detail.name === "networkInterfaceId")?.value
      if (task.lastStatus === "RUNNING" && privateIp && eni) break
      if (task.lastStatus === "STOPPED") throw new Error(`${input.name} stopped: ${task.stoppedReason}`)
      if (Date.now() > deadline) throw new Error(`${input.name} not running within 3 min (${task.lastStatus})`)
    }
    const publicIp = (await aws(place.region, ["ec2", "describe-network-interfaces", "--network-interface-ids", eni!])).NetworkInterfaces[0].Association?.PublicIp as string
    // The runner sits in us-east-1: private addresses there, public ones in the far region.
    const host = input.region === "east" ? privateIp! : publicIp
    const control = { url: `http://${host}:4000`, token }
    const procs = procsOf({ name: input.name, role: input.role, procs: input.procs, brainUrl: (port) => `http://${privateIp}:${port}`, handUrl: (port) => `https://${publicIp}:${port}`, password, handKey })
    const machine: Machine = {
      name: input.name,
      where: `fargate ${place.region} ${input.vcpu} vCPU ${memoryMiB} MiB`,
      role: input.role,
      vcpu: input.vcpu,
      memoryMiB,
      ...procs,
      control,
      health: () => getJson<Health>(`${control.url}/bh/health`, token),
      stats: (since) => getJson(`${control.url}/bh/stats?since=${since}`, token),
      stop,
    }
    await waitHealthy(machine, 180)
    return machine
  } catch (error) {
    await stop()
    throw error
  }
}

/** An E2B sandbox running machine.ts, from the small (1 vCPU, 2 GB) or the big template. */
export const startE2b = async (config: FleetConfig, input: { name: string; role: "brain" | "hand"; procs: number; size: "small" | "big"; vcpu: number; memoryMiB: number }): Promise<Machine> => {
  const sandbox = await Sandbox.create(config.templates[input.size], { apiKey: config.e2bKey, metadata: { experiment: "brains-hands", role: input.role, name: input.name }, timeoutMs: 30 * 60_000 })
  // While the run uses it, the timeout is pushed out; if the runner dies, the sandbox ends within 30 min.
  const keepAlive = setInterval(() => void sandbox.setTimeout(30 * 60_000).catch(() => {}), 5 * 60_000)
  const stop = async () => {
    clearInterval(keepAlive)
    await sandbox.kill().catch(() => {})
  }
  try {
    const token = controlToken()
    const password = randomBytes(24).toString("base64url")
    const handKey = randomBytes(32).toString("hex")
    const env = { ...machineEnv(config, { ...input, token, password, handKey, tls: false }), BH_WORK: "/home/user/work", ...(input.role === "brain" && { GATEWAY_API_KEY: config.gatewayKey }) }
    await sandbox.commands.run("exec bun /opt/bh/brains-and-hands/rerun/machine.ts >> /tmp/machine.log 2>&1", { background: true, envs: env, timeoutMs: 0, cwd: "/home/user" })
    const url = (port: number) => `https://${sandbox.getHost(port)}`
    const control = { url: url(4000), token }
    const machine: Machine = {
      name: input.name,
      where: `e2b ${sandbox.sandboxId} ${input.vcpu} vCPU ${input.memoryMiB} MiB`,
      role: input.role,
      vcpu: input.vcpu,
      memoryMiB: input.memoryMiB,
      ...procsOf({ name: input.name, role: input.role, procs: input.procs, brainUrl: url, handUrl: url, password, handKey }),
      control,
      health: () => getJson<Health>(`${control.url}/bh/health`, token),
      stats: (since) => getJson(`${control.url}/bh/stats?since=${since}`, token),
      stop,
    }
    await waitHealthy(machine, 180)
    return machine
  } catch (error) {
    await stop()
    throw error
  }
}
