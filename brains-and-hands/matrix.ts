// The metric matrix: W1–W4 in every cell that runs locally, one `bun run.ts` after another, so no two runs share the
// machine. E2B cells are left out until E2B_API_KEY is in the environment.
//
//   bun matrix.ts [--out <folder>] [--only <cell>,<cell>]

import { parseArgs } from "node:util"
import path from "node:path"
import { root } from "./brain.js"

const cells = ["mac+own", "mac+mac", "mac+ecs", "ecs+own", "ecs+mac", "ecs+ecs", "do-west+mac", "do-west+ecs", "do-east+mac", "do-east+ecs"]

/** A cell whose links are all on one machine adds no delay, so its zero profile would repeat its delay profile. */
const sameMachine = new Set(["mac+own", "mac+mac"])

const steps = (cell: string) => {
  const delays = sameMachine.has(cell) ? ["profile"] : ["profile", "zero"]
  return [
    ...delays.flatMap((delay) => [
      ["--workload", "w1", "--model", "scripted-0", "--delay", delay],
      ["--workload", "w1", "--model", "scripted-500", "--delay", delay],
      ["--workload", "w1", "--model", "scripted-0", "--delay", delay, "--mcp", "on"],
      ["--workload", "w2", "--warmup", "1", "--delay", delay],
    ]),
    ["--workload", "w3", "--warmup", "1"],
    ["--workload", "w4", "--runs", "1", "--warmup", "0"],
  ]
}

const { values } = parseArgs({ options: { out: { type: "string", default: `${root}/runs` }, only: { type: "string" } } })
const chosen = values.only ? values.only.split(",") : cells
const plan = chosen.flatMap((cell) => steps(cell).map((args) => ["--cell", cell, ...args, "--out", path.resolve(values.out)]))
console.log(`${plan.length} steps`)
for (const [index, args] of plan.entries()) {
  const started = Date.now()
  const child = Bun.spawn(["bun", `${root}/run.ts`, ...args], { stdout: "pipe", stderr: "pipe" })
  const [stdout, stderr] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()])
  const code = await child.exited
  const summary = stdout.trim().split("\n").at(-1)
  console.log(`[${index + 1}/${plan.length}] ${args.slice(0, -2).join(" ")}: ${code === 0 ? summary : `failed (exit ${code}): ${stderr.trim().split("\n").slice(-3).join(" / ")}`} in ${Math.round((Date.now() - started) / 1000)} s`)
}
