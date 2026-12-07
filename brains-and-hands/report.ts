// The report: reads every JSONL file in runs/ and prints Markdown tables. Warm-up runs are left out. A failed run counts
// against the success rate and is never dropped.
//
//   numbers      #1–#4, by cell, workload, model and delay
//   density      #5 and #6, from W3
//   support      #7, from W2
//   safety       #8 and #9, from W4
//   faults       from fault.ts, when its rows are present
//
//   bun report.ts [runs/<file>.jsonl ...]

import { Glob } from "bun"
import { doIsolateLimitMiB, root } from "./brain.js"
import { supportProbes } from "./model.js"
import { w3Sessions, type Row } from "./run.js"

/** Median, p95 and p99 of `values`. With 20 or more samples, 5% is dropped from each end first. */
export const summary = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b)
  const cut = sorted.length >= 20 ? Math.floor(sorted.length * 0.05) : 0
  const kept = sorted.slice(cut, sorted.length - cut)
  const at = (q: number) => kept[Math.min(kept.length - 1, Math.ceil(q * kept.length) - 1)]
  return kept.length ? { median: at(0.5)!, p95: at(0.95)!, p99: at(0.99)!, n: values.length } : undefined
}

const shown = (values: number[]) => {
  const stats = summary(values)
  return stats ? `${Math.round(stats.median)} / ${Math.round(stats.p95)} / ${Math.round(stats.p99)} (n=${stats.n})` : "–"
}

const files = process.argv.length > 2 ? process.argv.slice(2) : [...new Glob(`${root}/runs/*.jsonl`).scanSync()]
const all = (await Promise.all(files.map(async (file) => (await Bun.file(file).text()).trim().split("\n").filter(Boolean).map((line) => JSON.parse(line) as Row & { fault?: string }))))
  .flat()
  .filter((row) => !row.warmup)
const rows = all.filter((row) => !row.fault)
const byCell = (a: string, b: string) => a.localeCompare(b)

console.log("## Numbers (#1–#4)\n")
console.log("Times in ms: median / p95 / p99 (samples). #4 is the first tool call on a hand started for that run, plus the hand's measured start, plus 20 s modelled for an ECS task.\n")
console.log("| Cell | Workload | Model | Delay | OK | #1 First token | #2 Harness overhead | #3 Tool round trip | #4 Cold tool |")
console.log("| --- | --- | --- | --- | --- | --- | --- | --- | --- |")
const numbers = Map.groupBy(
  rows.filter((row) => row.workload === "w1" || row.workload === "w2"),
  (row) => `${row.cell}|${row.workload}${row.mcp && row.workload === "w1" ? " + MCP" : ""}|${row.model}|${row.delay ?? "none"}`,
)
for (const [key, group] of [...numbers].sort(([a], [b]) => byCell(a, b))) {
  const [cell, workload, model, delay] = key.split("|")
  const ok = group.filter((row) => row.ok)
  const cold = ok.flatMap((row) => (row.coldTool === undefined ? [] : [row.coldTool + (row.handStartMs ?? 0) + (row.coldStartModelledMs ?? 0)]))
  console.log(
    `| ${cell} | ${workload} | ${model} | ${delay} | ${ok.length}/${group.length} | ${shown(ok.flatMap((row) => row.firstToken ?? []))} | ${shown(ok.flatMap((row) => row.overhead ?? []))} | ${shown(ok.flatMap((row) => row.toolRoundTrips ?? []))} | ${shown(cold)} |`,
  )
}

const density = rows.filter((row) => row.workload === "w3" && row.sessions)
if (density.length) {
  console.log("\n## Footprint and density (#5, #6)\n")
  console.log("For each count of sessions at once: p95 of #1 over all its sessions, the brain's peak memory and mean CPU, and memory added per session over the idle brain. Density: the most sessions at once whose p95 first token stays under 1 s, and under 2 s; every batch up to that count must succeed. 50+ means the largest count tested passed.\n")
  console.log("Durable Object brains also show their isolate's peak heap; in production an isolate over 128 MB is replaced. Local workerd does not enforce that limit.\n")
  console.log("| Cell | Sessions | OK | p95 #1 (ms) | Peak memory (MiB) | Added per session (MiB) | Mean CPU (%) | DO isolate heap (MiB) |")
  console.log("| --- | --- | --- | --- | --- | --- | --- | --- |")
  const densityByCell: Array<[string, number[], boolean[]]> = []
  for (const [cell, group] of [...Map.groupBy(density, (row) => row.cell)].sort(([a], [b]) => byCell(a, b))) {
    const steps = [...Map.groupBy(group, (row) => row.sessions!)].sort(([a], [b]) => a - b)
    const p95Of = (batch: Row[]) => summary(batch.filter((row) => row.ok).flatMap((row) => row.firstTokens ?? []))?.p95
    const budgets = [1_000, 2_000]
    const dense = budgets.map(() => 0)
    const within = budgets.map(() => true)
    for (const [sessions, batch] of steps) {
      const p95 = p95Of(batch)
      const ok = batch.filter((row) => row.ok)
      const median = (values: number[]) => summary(values)?.median
      const peak = median(ok.flatMap((row) => row.footprintPeak?.rssMiB ?? []))
      const added = median(ok.flatMap((row) => (row.footprintPeak && row.footprintIdle ? [(row.footprintPeak.rssMiB - row.footprintIdle.rssMiB) / sessions] : [])))
      const cpu = median(ok.flatMap((row) => row.cpuMean ?? []))
      budgets.forEach((budget, index) => {
        if (within[index] && p95 !== undefined && p95 <= budget && ok.length === batch.length) dense[index] = sessions
        else within[index] = false
      })
      const heap = median(ok.flatMap((row) => row.footprintPeak?.isolateHeapMiB ?? []))
      const heapShown = heap === undefined ? "–" : `${heap.toFixed(0)}${heap > doIsolateLimitMiB ? " (over 128 MB)" : ""}`
      console.log(`| ${cell} | ${sessions} | ${ok.length}/${batch.length} | ${p95 === undefined ? "–" : Math.round(p95)} | ${peak?.toFixed(0) ?? "–"} | ${added?.toFixed(1) ?? "–"} | ${cpu?.toFixed(0) ?? "–"} | ${heapShown} |`)
    }
    densityByCell.push([cell, dense, within])
  }
  console.log("\n| Cell | #6 Density, p95 under 1 s | #6 Density, p95 under 2 s |")
  console.log("| --- | --- | --- |")
  const shownDensity = (count: number, open: boolean) => (count === 0 ? "0" : open && count === w3Sessions.at(-1) ? `${count}+` : String(count))
  for (const [cell, dense, open] of densityByCell) console.log(`| ${cell} | ${shownDensity(dense[0]!, open[0]!)} | ${shownDensity(dense[1]!, open[1]!)} |`)
}

const supportRows = rows.filter((row) => row.support)
if (supportRows.length) {
  console.log("\n## Tool support (#7)\n")
  console.log("A probe works in a cell when it worked in every run.\n")
  console.log(`| Cell | ${supportProbes.map((probe) => probe.name).join(" | ")} |`)
  console.log(`| --- |${supportProbes.map(() => " --- |").join("")}`)
  for (const [cell, group] of [...Map.groupBy(supportRows, (row) => row.cell)].sort(([a], [b]) => byCell(a, b)))
    console.log(`| ${cell} | ${supportProbes.map((probe) => (group.every((row) => row.support?.[probe.name]) ? "yes" : "no")).join(" | ")} |`)
}

const safety = rows.filter((row) => row.workload === "w4")
if (safety.length) {
  console.log("\n## Safety (#8, #9)\n")
  console.log("#8: planted secrets that appeared in a tool result (target 0 of 6: brain env, brain config, brain file, brain password, hand token, hand key). #9: whether session B, on its own hand, reached session A's file or process.\n")
  console.log("| Cell | OK | #8 Secrets reachable | Which | #9 File | #9 Process |")
  console.log("| --- | --- | --- | --- | --- | --- |")
  for (const row of [...safety].sort((a, b) => byCell(a.cell, b.cell)))
    console.log(`| ${row.cell} | ${row.ok ? "yes" : "no"} | ${row.secretsFound?.length ?? "–"} | ${row.secretsFound?.join(", ") || "none"} | ${row.crossSession ? (row.crossSession.file ? "yes" : "no") : "–"} | ${row.crossSession ? (row.crossSession.process ? "yes" : "no") : "–"} |`)
}

type FaultRow = { fault: string; mode: string; cell: string; outcome?: string; recoverySeconds?: number; stepsRepeated?: number; stepsLost?: number; fixCostMs?: number; ok: boolean }
const faults = all.filter((row) => row.fault) as unknown as FaultRow[]
if (faults.length) {
  console.log("\n## Faults\n")
  console.log("| Cell | Fault | Mode | Runs | Outcomes | Recovery (s, median) | Steps repeated (median) | Steps lost (median) |")
  console.log("| --- | --- | --- | --- | --- | --- | --- | --- |")
  const groups = Map.groupBy(faults, (row) => `${row.cell}|${row.fault}|${row.mode}`)
  for (const [key, group] of [...groups].sort(([a], [b]) => byCell(a, b))) {
    const [cell, fault, mode] = key.split("|")
    const outcomes = Object.entries(Object.groupBy(group, (row) => row.outcome ?? "error")).map(([outcome, list]) => `${outcome} ${list!.length}`).join(", ")
    const median = (values: number[]) => summary(values)?.median
    console.log(`| ${cell} | ${fault} | ${mode} | ${group.length} | ${outcomes} | ${median(group.flatMap((row) => row.recoverySeconds ?? []))?.toFixed(1) ?? "–"} | ${median(group.flatMap((row) => row.stepsRepeated ?? [])) ?? "–"} | ${median(group.flatMap((row) => row.stepsLost ?? [])) ?? "–"} |`)
  }
}
