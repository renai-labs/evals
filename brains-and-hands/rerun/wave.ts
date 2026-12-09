// The runner (rerun.md 6): one Fargate task in us-east-1 that runs the runs of a wave, each as its own process, and
// copies their results to the bucket every minute.
//
//   launch.ts ── s3://<bucket>/<runId>/config.json ──▶ wave.ts ── bun rerun/<run>.ts ──▶ machines
//                                                       └── every 60 s: /tmp/rerun ──▶ s3://<bucket>/<runId>/results/
//
// A run starts only when its machines fit under the vCPU cap: 18 in us-east-1, the runner's 2 included, because
// Another stack shares the account's 30 vCPU Fargate quota; 6 in ap-south-1 (the region's quota). E2B runs use none.
// The runner's own CPU is sampled every 250 ms (rerun.md 3: keep it under 50%).
//
// Environment: BH_CONFIG (s3:// URL of the config), BH_RUNS (B1,B3,A,C,...), BH_MAX (largest step, default 64),
// BH_PREDICTED (V runs: V1=20,V2=8,...), GATEWAY_API_KEY and E2B_API_KEY (task secrets).

import { appendFile, mkdir } from "node:fs/promises"
import { machineSampler } from "../stats.js"

// BH_CAP_EAST lowers the cap for a second runner, so two runners together stay at 18.
const capEast = Number(process.env.BH_CAP_EAST ?? 18)
const capFar = 6
const runnerVcpu = 2

/** vCPU each run holds in us-east-1 and ap-south-1 (rerun/capacity.ts runs, start.ts, first-token.ts). */
const footprint: Record<string, { east: number; far: number }> = {
  B1: { east: 1, far: 0 },
  B2: { east: 0, far: 0 },
  B3: { east: 3, far: 0 },
  B4: { east: 1, far: 2 },
  B5: { east: 0, far: 0 },
  B6: { east: 0, far: 2 },
  B7: { east: 5, far: 0 },
  B8: { east: 4, far: 0 },
  V1: { east: 1, far: 0 },
  V2: { east: 0, far: 0 },
  V3: { east: 1, far: 0 },
  A: { east: 1, far: 0 },
  C: { east: 2, far: 0 },
}

const env = (name: string) => process.env[name] ?? (() => { throw new Error(`${name} is not set`) })()
const configUrl = env("BH_CONFIG")
const runId = configUrl.split("/").at(-2)!
const results = configUrl.replace(/config\.json$/, "results/")
const out = "/tmp/rerun"
await mkdir(out, { recursive: true })
const log = async (line: string) => {
  const text = `${new Date().toISOString()} ${line}`
  console.log(text)
  await appendFile(`${out}/wave.log`, `${text}\n`)
}

const config = await Bun.$`aws s3 cp ${configUrl} -`.text()
// The runner calls hands too (fixture copy, test check, samples): it trusts the run's test CA, as brains do.
const caPath = `${out}/ca.pem`
await Bun.write(caPath, (JSON.parse(config) as { ca: { cert: string } }).ca.cert)
const runs = env("BH_RUNS").split(",")
const predicted = Object.fromEntries((process.env.BH_PREDICTED ?? "").split(",").filter(Boolean).map((pair) => pair.split("=") as [string, string]))
for (const run of runs) if (!footprint[run]) throw new Error(`unknown run ${run}`)

const cpu = machineSampler({ vcpu: runnerVcpu, memoryLimitMiB: 4096 })
const sync = async () => {
  await Bun.write(`${out}/runner-cpu.json`, JSON.stringify(cpu.items))
  await Bun.$`aws s3 sync ${out} ${results} --only-show-errors`.nothrow()
}
const syncing = setInterval(() => void sync(), 60_000)

let east = runnerVcpu
let far = 0
const pending = [...runs]
const running = new Set<Promise<void>>()
const start = (run: string) => {
  const size = footprint[run]!
  east += size.east
  far += size.far
  const script = run.startsWith("B") || run.startsWith("V") ? "capacity.ts" : run === "A" ? "first-token.ts" : "start.ts"
  const args = script === "capacity.ts" ? ["--run", run, "--max", process.env.BH_MAX ?? "64", ...(predicted[run] ? ["--predicted", predicted[run]!] : []), "--out", out] : ["--out", out, ...(run === "C" && process.env.BH_C_ONLY ? ["--only", process.env.BH_C_ONLY] : [])]
  const child = Bun.spawn(["bun", `${import.meta.dir}/${script}`, ...args], { env: { ...process.env, BH_RUNNER: config, NODE_EXTRA_CA_CERTS: caPath }, stdout: "pipe", stderr: "pipe" })
  const pipe = async (stream: ReadableStream<Uint8Array<ArrayBuffer>>) => {
    for await (const chunk of stream.pipeThrough(new TextDecoderStream())) for (const line of chunk.split("\n").filter(Boolean)) await log(`[${run}] ${line}`)
  }
  const done = (async () => {
    await Promise.all([pipe(child.stdout), pipe(child.stderr)])
    await log(`[${run}] exit ${await child.exited}`)
    east -= size.east
    far -= size.far
  })()
  running.add(done)
  void done.then(() => running.delete(done))
}

await log(`wave ${runId}: ${runs.join(", ")}; cap ${capEast} vCPU us-east-1, ${capFar} ap-south-1`)
while (pending.length || running.size) {
  for (const run of [...pending]) {
    const size = footprint[run]!
    if (east + size.east <= capEast && far + size.far <= capFar) {
      pending.splice(pending.indexOf(run), 1)
      await log(`start ${run} (us-east-1 ${east + size.east}/${capEast} vCPU, ap-south-1 ${far + size.far}/${capFar})`)
      start(run)
      // Staggered starts, so the large steps of different runs do not overlap (rerun.md 6).
      await Bun.sleep(Number(process.env.BH_STAGGER_S ?? 120) * 1000)
    }
  }
  if (running.size) await Promise.race(running)
}
clearInterval(syncing)
await log("wave done")
await sync()
process.exit(0)
