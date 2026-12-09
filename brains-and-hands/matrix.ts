// The metric matrix on the cloud cells: W1–W5 in every cell, one `bun run.ts` after another, so no two runs share a
// brain, a hand slot or the scripted model's request log.
//
//   bun matrix.ts [--only <cell>,<cell>] [--workloads w1,w2]
//   bun matrix.ts --smoke            one W2 run per cell: every link, tunnel and stream works (plan step 3)

import { parseArgs } from "node:util"
import { root } from "./brain.js"
import { cells } from "./run.js"

const { values } = parseArgs({ options: { only: { type: "string" }, workloads: { type: "string" }, smoke: { type: "boolean", default: false }, out: { type: "string", default: "runs/cloud" } } })

const steps: Record<string, string[][]> = {
  w1: [
    ["--workload", "w1", "--model", "haiku"],
    ["--workload", "w1", "--model", "haiku", "--mcp", "on"],
  ],
  w2: [["--workload", "w2"]],
  w3: [["--workload", "w3"]],
  w4: [["--workload", "w4"]],
  w5: [["--workload", "w5"]],
}

const chosen = values.only ? values.only.split(",") : Object.keys(cells)
const workloads = values.smoke ? ["w2"] : values.workloads ? values.workloads.split(",") : Object.keys(steps)
// runs/cloud/control/skip lists "<cell>:<workload>" lines another runner took over; this one leaves them out.
const skipFile = Bun.file(`${root}/runs/cloud/control/skip`)
const skip = new Set(!process.env.BH_OWNER && (await skipFile.exists()) ? (await skipFile.text()).split("\n").map((line) => line.trim()).filter(Boolean) : [])
const plan = chosen.flatMap((cell) => workloads.filter((workload) => !skip.has(`${cell}:${workload}`)).flatMap((workload) => steps[workload]!.map((args) => ["--cell", cell, ...args, ...(values.smoke ? ["--runs", "1", "--warmup", "0", "--out", ".cache/smoke-cloud"] : ["--out", values.out])])))
console.log(`${plan.length} steps`)
for (const [index, args] of plan.entries()) {
  const started = Date.now()
  const child = Bun.spawn(["bun", `${root}/run.ts`, ...args], { stdout: "pipe", stderr: "pipe" })
  const [stdout, stderr] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()])
  const code = await child.exited
  const lines = stdout.trim().split("\n")
  console.log(`[${index + 1}/${plan.length}] ${args.slice(0, -2).join(" ")}: ${code === 0 ? `${lines[0]} | ${lines.at(-1)}` : `failed (exit ${code}): ${stderr.trim().split("\n").slice(-3).join(" / ")}`} in ${Math.round((Date.now() - started) / 1000)} s`)
  if (code === 0 && stderr.trim()) console.log(`  errors: ${stderr.trim().split("\n").slice(-3).join(" / ")}`)
}
