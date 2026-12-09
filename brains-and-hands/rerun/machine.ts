// One machine of the rerun: a Fargate task or an E2B sandbox that runs brains or hands (rerun.md 3, 4.1).
//
//   runner ── GET :4000/bh/health, /bh/stats?since= (Bearer BH_CONTROL_TOKEN) ──▶ machine.ts
//   runner, brains ── :4200+i (host.ts, HTTP) or :4100+i (hand.ts, HTTPS on Fargate) ──▶ process i
//
// A machine under test runs one process. A counterpart runs BH_PROCS processes, at most 4 sessions each, so no single
// process limits the result. machine.ts samples the machine's CPU and memory every 250 ms; each process samples its
// own event-loop lag.
//
// Environment:
//   BH_ROLE            brain | hand
//   BH_PROCS           processes (default 1)
//   BH_VCPU, BH_MEMORY_MIB   the machine's size, for CPU and memory percentages
//   BH_CONTROL_TOKEN   Bearer token of the control port
//   BH_WORK            where sessions work (default /work)
//   brain: BRAIN_PASSWORD, BRAIN_CONFIG, GATEWAY_API_KEY, BH_CA_CERT (PEM of the run's test CA, trusted for hands)
//   hand:  HAND_KEY; BH_CA_CERT and BH_CA_KEY to serve HTTPS with a certificate for this machine's public IP

import { mkdir, readFile } from "node:fs/promises"
import path from "node:path"
import { after, machineSampler, sinceOf } from "../stats.js"

const root = path.dirname(import.meta.dir)
const env = (name: string) => process.env[name] ?? (() => { throw new Error(`${name} is not set`) })()
const role = env("BH_ROLE") as "brain" | "hand"
const procs = Number(process.env.BH_PROCS ?? 1)
const vcpu = Number(env("BH_VCPU"))
const memoryMiB = Number(env("BH_MEMORY_MIB"))
const token = env("BH_CONTROL_TOKEN")
const work = process.env.BH_WORK ?? "/work"
const scratch = "/tmp/bh"
const fixture = `${root}/rerun/fixture`

export const brainPort = (index: number) => 4200 + index
export const handPort = (index: number) => 4100 + index
/** BH_CONTROL_PORT moves it, for two machines on one laptop in a local test. */
export const controlPort = Number(process.env.BH_CONTROL_PORT ?? 4000)

await mkdir(work, { recursive: true })
await mkdir(scratch, { recursive: true })

/** The CPU model, for the results (rerun.md 3: "Record its CPU model"). */
const cpuModel = async () => {
  const info = await readFile("/proc/cpuinfo", "utf8").catch(() => "")
  const name = info.match(/^model name\s*:\s*(.+)$/m)?.[1]
  if (name) return name
  // Graviton: no model name; the part number names the core (0xd0c Neoverse-N1 = Graviton2, 0xd40 V1 = Graviton3).
  const part = info.match(/^CPU part\s*:\s*(\S+)$/m)?.[1]
  return part ? `arm ${part}` : "unknown"
}

/** A certificate for this machine's public IP, signed by the run's test CA, so brains anywhere can verify it. */
const tlsForPublicIp = async () => {
  if (!process.env.BH_CA_CERT || !process.env.BH_CA_KEY) return undefined
  const ip = (await (await fetch("https://checkip.amazonaws.com")).text()).trim()
  const folder = `${scratch}/tls`
  await mkdir(folder, { recursive: true })
  await Bun.write(`${folder}/ca.pem`, process.env.BH_CA_CERT)
  await Bun.write(`${folder}/ca.key`, process.env.BH_CA_KEY)
  await Bun.write(`${folder}/server.ext`, `subjectAltName=IP:${ip}\nextendedKeyUsage=serverAuth\n`)
  await Bun.$`openssl req -newkey rsa:2048 -nodes -subj /CN=${ip} -keyout server.key -out server.csr`.cwd(folder).quiet()
  await Bun.$`openssl x509 -req -in server.csr -CA ca.pem -CAkey ca.key -CAcreateserial -days 2 -extfile server.ext -out server.pem`.cwd(folder).quiet()
  return { ip, cert: await Bun.file(`${folder}/server.pem`).text(), key: await Bun.file(`${folder}/server.key`).text() }
}

/** The environment of process `index`: its own home and database, and only the variables its role needs. */
const childEnv = async (index: number, tls?: { cert: string; key: string }): Promise<Record<string, string>> => {
  const home = `${scratch}/${role}-${index}`
  await mkdir(`${home}/tmp`, { recursive: true })
  const base = { PATH: process.env.PATH!, LANG: "en_US.UTF-8", HOME: home, TMPDIR: `${home}/tmp`, BH_FIXTURE: fixture, BH_PROBES: `${root}/probes` }
  if (role === "hand") return { ...base, PORT: String(handPort(index)), HAND_HOST: "0.0.0.0", HAND_KEY: env("HAND_KEY"), ...(tls && { HAND_TLS_CERT: tls.cert, HAND_TLS_KEY: tls.key }) }
  let caPath: string | undefined
  if (process.env.BH_CA_CERT) {
    caPath = `${scratch}/ca.pem`
    await Bun.write(caPath, process.env.BH_CA_CERT)
  }
  return {
    ...base,
    XDG_CONFIG_HOME: `${home}/.config`,
    XDG_DATA_HOME: `${home}/.local/share`,
    XDG_STATE_HOME: `${home}/.local/state`,
    XDG_CACHE_HOME: `${home}/.cache`,
    SHELL: "/bin/bash",
    PWD: work,
    PORT: String(brainPort(index)),
    BRAIN_HOST: "0.0.0.0",
    BRAIN_PASSWORD: env("BRAIN_PASSWORD"),
    BRAIN_CONFIG: env("BRAIN_CONFIG"),
    BRAIN_DATABASE: `${home}/opencode.db`,
    GATEWAY_API_KEY: env("GATEWAY_API_KEY"),
    OPENCODE_DISABLE_CLAUDE_CODE: "1",
    OPENCODE_DISABLE_FREE_MODELS: "1",
    ...(caPath && { NODE_EXTRA_CA_CERTS: caPath }),
  }
}

type Child = { index: number; port: number; ready: boolean; exit?: number }
const children: Child[] = []
const spawned: Array<ReturnType<typeof Bun.spawn>> = []
// The processes stop with the machine program, so a stopped test leaves nothing listening.
for (const signal of ["SIGTERM", "SIGINT"] as const)
  process.on(signal, () => {
    for (const child of spawned) child.kill("SIGKILL")
    process.exit(0)
  })

/** Starts process `index` and marks it ready when it prints {"url": ...}. */
const start = async (index: number, tls?: { cert: string; key: string }) => {
  const child: Child = { index, port: role === "hand" ? handPort(index) : brainPort(index), ready: false }
  children.push(child)
  const program = role === "hand" ? `${root}/hand.ts` : `${root}/host.ts`
  const proc = Bun.spawn(["bun", program], { cwd: work, env: await childEnv(index, tls), stdout: "pipe", stderr: "inherit" })
  spawned.push(proc)
  void proc.exited.then((code) => (child.exit = code))
  void (async () => {
    let buffer = ""
    for await (const chunk of proc.stdout.pipeThrough(new TextDecoderStream())) {
      if (child.ready) continue
      buffer += chunk
      if (buffer.split("\n").some((line) => line.startsWith('{"url":'))) child.ready = true
    }
  })()
}

const samples = machineSampler({ vcpu, memoryLimitMiB: memoryMiB })
const tls = role === "hand" ? await tlsForPublicIp() : undefined
const model = await cpuModel()
// Brains start one after another: opencode's first start is CPU-heavy, and the processes would slow each other.
for (let index = 0; index < procs; index++) {
  await start(index, tls)
  if (role === "brain") for (let waited = 0; !children[index]!.ready && children[index]!.exit === undefined && waited < 600; waited++) await Bun.sleep(100)
}

Bun.serve({
  port: controlPort,
  hostname: "0.0.0.0",
  fetch: (request) => {
    if (request.headers.get("authorization") !== `Bearer ${token}`) return new Response("unauthorized", { status: 401 })
    const url = new URL(request.url)
    if (url.pathname === "/bh/health") return Response.json({ role, procs, vcpu, memoryMiB, cpuModel: model, publicIp: tls?.ip, ready: children.length === procs && children.every((child) => child.ready), children })
    if (url.pathname === "/bh/stats") return Response.json(after(samples.items, sinceOf(url)))
    return new Response("not found", { status: 404 })
  },
})
console.log(JSON.stringify({ machine: role, procs, cpuModel: model }))
