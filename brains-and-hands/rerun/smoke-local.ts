// One real session on this laptop before anything runs in the cloud: a brain machine and a hand machine
// (machine.ts, one process each), the fixture, Haiku 5.5 through the gateway, and the batch code of the rerun.
//
//   bun rerun/smoke-local.ts [--colocated] [--docker]
//
// --docker runs each machine in a container of the rerun image (1 vCPU, 2 GB, Linux), so the CPU and memory
// sampler runs as on Fargate. The brain reaches the hand at host.docker.internal.
//
// Prints the session's row and checks that every value of rerun.md 4.6 was recorded.

import { randomBytes } from "node:crypto"
import { mkdtemp, rm } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { parseArgs } from "node:util"
import { brainConfig } from "../brain.js"
import { handToken } from "../hand.js"
import { modelChoice } from "../run.js"
import { runBatch, type Placement } from "./batch.js"

const { values } = parseArgs({ options: { colocated: { type: "boolean", default: false }, docker: { type: "boolean", default: false } } })
const root = path.dirname(import.meta.dir)
const folder = await mkdtemp(path.join(os.tmpdir(), "bh-smoke-"))
const model = await modelChoice("haiku")
const password = randomBytes(24).toString("base64url")
const handKey = randomBytes(32).toString("hex")
const control = randomBytes(16).toString("hex")

const machine = (role: "brain" | "hand", controlPort: number, extra: Record<string, string>) => {
  if (values.docker) {
    const port = role === "brain" ? 4200 : 4100
    const env = { BH_ROLE: role, BH_PROCS: "1", BH_VCPU: "1", BH_MEMORY_MIB: "2048", BH_CONTROL_TOKEN: control, ...extra }
    // Values go in through docker's environment, not its arguments, so `ps` does not show them.
    return Bun.spawn(["docker", "run", "--rm", "--name", `bh-smoke-${role}`, "--label", "experiment=brains-hands", "--cpus", "1", "--memory", "2g", "--memory-swap", "2g", "-p", `127.0.0.1:${controlPort}:4000`, "-p", `127.0.0.1:${port}:${port}`, ...Object.keys(env).flatMap((name) => ["--env", name]), "brains-hands-rerun:local"], { env: { ...process.env, ...env }, stdout: "inherit", stderr: process.env.BH_STDERR ? "inherit" : "ignore" })
  }
  return Bun.spawn(["bun", `${root}/rerun/machine.ts`], {
    env: { PATH: process.env.PATH!, BH_ROLE: role, BH_PROCS: "1", BH_VCPU: "1", BH_MEMORY_MIB: "2048", BH_CONTROL_TOKEN: control, BH_CONTROL_PORT: String(controlPort), BH_WORK: `${folder}/${role}-work`, ...extra },
    stdout: "inherit",
    stderr: process.env.BH_STDERR ? "inherit" : "ignore",
  })
}

const ready = async (port: number) => {
  for (let attempt = 0; attempt < 300; attempt++) {
    const health = await fetch(`http://127.0.0.1:${port}/bh/health`, { headers: { authorization: `Bearer ${control}` } }).then((response) => response.json() as Promise<{ ready: boolean }>).catch(() => undefined)
    if (health?.ready) return
    await Bun.sleep(200)
  }
  throw new Error(`machine on ${port} not ready within 60 s`)
}

const config = brainConfig("http://127.0.0.1:9/v1", { mcp: false, probes: `${root}/probes`, live: model.live })
const brain = machine("brain", 4900, { BRAIN_PASSWORD: password, BRAIN_CONFIG: JSON.stringify(config), GATEWAY_API_KEY: model.liveKey! })
const hand = values.colocated ? undefined : machine("hand", 4901, { HAND_KEY: handKey })
try {
  await Promise.all([ready(4900), ...(hand ? [ready(4901)] : [])])
  const auth = `Basic ${btoa(`opencode:${password}`)}`
  const token = handToken(handKey, Math.floor(Date.now() / 1000) + 3600)
  const placement: Placement = {
    brain: { machine: "local-brain", index: 0, url: "http://127.0.0.1:4200", auth },
    ...(hand && { hand: { machine: "local-hand", index: 0, url: "http://127.0.0.1:4100", reach: values.docker ? "http://host.docker.internal:4100" : "http://127.0.0.1:4100", token } }),
    directory: values.docker ? "/work/s0" : `${folder}/${hand ? "hand" : "brain"}-work/s0`,
  }
  const batch = await runBatch({ placements: [placement], model: { id: model.id, providerID: model.providerID }, timeoutMs: 300_000 })
  const row = batch.rows[0]!
  console.log(JSON.stringify(row, null, 1))
  const missing = ["firstToken", "modelFirstToken", "added", "task", "toolRoundTrips", ...(hand ? ["handCallsBeforeModel"] : [])].filter((key) => (row as Record<string, unknown>)[key] === undefined || (Array.isArray((row as Record<string, unknown>)[key]) && !((row as Record<string, unknown>)[key] as unknown[]).length))
  console.log(missing.length ? `MISSING: ${missing.join(", ")}` : `all 4.6 values recorded; ok=${row.ok} fixed=${row.fixed} tools=${row.toolCalls} in ${Math.round((batch.ended - batch.started) / 1000)} s`)
  if (hand) {
    const requests = (await (await fetch(`http://127.0.0.1:4100/bh/requests?since=${batch.started}`, { headers: { authorization: `Bearer ${token}` } })).json()) as unknown[]
    const lag = (await (await fetch(`http://127.0.0.1:4100/bh/lag?since=${batch.started}`, { headers: { authorization: `Bearer ${token}` } })).json()) as unknown[]
    console.log(`hand log: ${requests.length} requests, first ${JSON.stringify(requests[0])}; lag samples ${lag.length}`)
  }
  const stats = (await (await fetch(`http://127.0.0.1:4900/bh/stats?since=${batch.started}`, { headers: { authorization: `Bearer ${control}` } })).json()) as unknown[]
  console.log(`machine samples: ${stats.length}, last ${JSON.stringify(stats.at(-1))}`)
} finally {
  brain.kill()
  hand?.kill()
  if (values.docker) await Bun.$`docker rm --force bh-smoke-brain bh-smoke-hand`.quiet().nothrow()
  await rm(folder, { recursive: true, force: true })
}
process.exit(0)
