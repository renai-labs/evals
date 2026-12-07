// The compute calibration: the same single-thread workload (bench-work.ts, about 30 s on the Mac) on every place, 3
// runs each, CPU model recorded. Output: relative speed per place, and the EC2-container / Fargate ratio that the
// report applies to CPU-bound EC2 numbers.
//
//   mac       a local Bun process
//   ec2       a container on the EC2 box, 1 vCPU pinned, the brain image
//   e2b       a sandbox from the brain template
//   fargate   5 tasks, 1 vCPU / 2 GB (infra/ task definition), the workload in BENCH_SCRIPT, result from CloudWatch
//   do        a request to the Worker's /bh/bench: timed from outside minus the round trip (in-isolate clocks do not
//             advance during compute); Workers Logs' CPU time is the check, read in the dashboard
//
//   bun bench.ts [--places mac,ec2,e2b,fargate,do]

import { mkdir } from "node:fs/promises"
import path from "node:path"
import { parseArgs } from "node:util"
import { brainImage, createSandbox, root, sandboxExec, taskArgs } from "./brain.js"
import { aws, ec2, ec2Docker, infraOutputs, measureRtt, readState } from "./cloud.js"

const { values } = parseArgs({ options: { places: { type: "string", default: "mac,ec2,e2b,fargate,do" }, out: { type: "string", default: "runs/cloud" } } })
const folder = path.resolve(root, values.out)
await mkdir(folder, { recursive: true })
const out = `${folder}/bench-${new Date().toISOString().replace(/[:.]/g, "-")}.jsonl`

/** A self-contained script: the workload, then one JSON line with its time and the CPU model. */
const script = `${(await Bun.file(`${root}/bench-work.ts`).text()).replace(/export /g, "")}
const cpu = await Bun.file("/proc/cpuinfo").text().then((text) => text.match(/model name\\s*:\\s*(.*)/)?.[1], () => undefined) ?? (await import("node:os")).cpus()[0]?.model
const started = performance.now()
const primes = countPrimes(benchLimit)
console.log(JSON.stringify({ ms: Math.round(performance.now() - started), primes, cpu }))
`

const write = async (row: object) => {
  await Bun.write(out, `${(await Bun.file(out).text().catch(() => ""))}${JSON.stringify({ at: new Date().toISOString(), ...row })}\n`)
  console.log(JSON.stringify(row))
}

const lastJson = (text: string) => JSON.parse(text.trim().split("\n").filter((line) => line.startsWith("{")).at(-1)!) as { ms: number; primes: number; cpu?: string }

const places: Record<string, () => Promise<void>> = {
  mac: async () => {
    const file = `${root}/.cache/bench-script.ts`
    await Bun.write(file, script)
    for (let run = 0; run < 3; run++) await write({ place: "mac", run, ...lastJson(await Bun.$`bun ${file}`.text()) })
  },
  ec2: async () => {
    await ec2Docker()
    const image = await brainImage()
    // Detached, then `docker wait` and `docker logs`: attached output does not survive the SSM port forward.
    for (let run = 0; run < 3; run++) {
      const id = (await Bun.$`docker run --detach --label experiment=brains-hands ${taskArgs(ec2.brain.cpu)} --env BENCH_SCRIPT ${image} sh -c ${'printf "%s" "$BENCH_SCRIPT" > /tmp/bench.ts && bun /tmp/bench.ts'}`.env({ ...process.env, BENCH_SCRIPT: script }).text()).trim()
      await Bun.$`docker wait ${id}`.quiet()
      const logs = await Bun.$`docker logs ${id}`.text()
      await Bun.$`docker rm ${id}`.quiet()
      await write({ place: "ec2", run, ...lastJson(logs) })
    }
  },
  e2b: async () => {
    const sandbox = await createSandbox("brain")
    try {
      await sandbox.files.write("/tmp/bench.ts", script)
      for (let run = 0; run < 3; run++) {
        const result = await sandboxExec(sandbox, "bun /tmp/bench.ts")
        await write({ place: "e2b", run, ...lastJson(result.output) })
      }
    } finally {
      await sandbox.kill().catch(() => {})
    }
  },
  fargate: async () => {
    const infra = await infraOutputs()
    const network = JSON.stringify({ awsvpcConfiguration: { subnets: [infra.subnetId], securityGroups: [infra.securityGroupId], assignPublicIp: "ENABLED" } })
    const overrides = JSON.stringify({ containerOverrides: [{ name: "bench", environment: [{ name: "BENCH_SCRIPT", value: script }] }] })
    // 5 tasks of 1 vCPU, one run each: Fargate places each task on its own host, so the spread is across hosts.
    const started = (await aws(["ecs", "run-task", "--cluster", infra.cluster, "--task-definition", infra.taskDefinition, "--launch-type", "FARGATE", "--count", "5", "--network-configuration", network, "--overrides", overrides, "--tags", "key=experiment,value=brains-hands", "--query", "tasks[].taskArn", "--output", "json"]).json()) as string[]
    await aws(["ecs", "wait", "tasks-stopped", "--cluster", infra.cluster, "--tasks", ...started]).quiet()
    for (const [run, arn] of started.entries()) {
      const id = arn.split("/").at(-1)
      const events = (await aws(["logs", "get-log-events", "--log-group-name", "/brains-hands/calibration", "--log-stream-name", `bench/bench/${id}`, "--query", "events[].message", "--output", "json"]).json()) as string[]
      await write({ place: "fargate", run, task: id, ...lastJson(events.join("\n")) })
    }
  },
  do: async () => {
    const state = await readState()
    if (!state.doUrl || !state.doAdminKey) throw new Error("the Worker is not deployed")
    for (let run = 0; run < 3; run++) {
      // A new object each run, at the same location hint; the round trip is measured on that object first.
      const url = `${state.doUrl}/do/bench-${Date.now()}`
      const rttMs = await measureRtt(`${url}/bh/where`)
      const started = performance.now()
      const response = await fetch(`${url}/bh/bench`, { method: "POST", headers: { authorization: `Bearer ${state.doAdminKey}` } })
      const wallMs = Math.round(performance.now() - started)
      const body = (await response.json().catch(() => ({}))) as { primes?: number; isolate?: string }
      await write({ place: "do", run, status: response.status, wallMs, rttMs, ms: wallMs - rttMs, ...body })
    }
  },
}

for (const place of values.places.split(",")) {
  try {
    await places[place]!()
  } catch (error) {
    await write({ place, ok: false, error: String(error).slice(0, 500) })
  }
}
process.exit(0)
