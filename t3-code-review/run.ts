// Runs the agent once on every case, or on the cases given with --pr, and writes runs/<pr>/.
//
//   bun run.ts [--parallel 2] [--pr 26164 ...] [--from merge]
//
// A case with findings.json is done and is skipped, so after a failure the same command continues.
// `--from merge` runs only the merge stage again on each finished case's saved verify output, after a change to the
// merge prompt. It replaces findings.json, stages/merge.json and the merge session in traces.json.gz, and adjusts the
// time, tokens and cost in run.json. run.json then records when the merge ran again.

import { parseArgs } from "node:util"
import { casesFor, root, scratch, type ReviewCase } from "./cases.js"
import { keptOf, merge, review, settings, type Verdict } from "./agent.js"
import { mirror, withCheckout } from "./repository.js"
import { cost, inParallel, leaks, tokens, type Trace } from "./session.js"

const { values } = parseArgs({
  options: {
    parallel: { type: "string", default: "2" },
    pr: { type: "string", multiple: true },
    from: { type: "string" },
  },
})
if (values.from !== undefined && values.from !== "merge") throw new Error("--from takes only `merge`")

const reviewOnce = async (c: ReviewCase) => {
  const out = `${root}/runs/${c.pr}`
  if (await Bun.file(`${out}/findings.json`).exists()) return
  const started = Date.now()
  const result = await withCheckout(c, `${scratch}/agent-${c.pr}/t3code`, (work) => review(c, work, out))
  const traces = result.sessions.map((session) => session.trace)
  const found = leaks(c, traces)
  await Bun.write(`${out}/traces.json.gz`, Bun.gzipSync(JSON.stringify(traces)))
  await Bun.write(
    `${out}/run.json`,
    JSON.stringify(
      {
        settings,
        historyCutoff: c.historyCutoff,
        seconds: Math.round((Date.now() - started) / 1000),
        sessions: result.sessions.length,
        tokens: tokens(result.sessions),
        cost: Number(cost(result.sessions).toFixed(2)),
        candidates: result.candidates,
        leaks: found,
        refused: result.sessions.flatMap((session) => session.refused),
        errors: result.sessions.map((session) => session.error).filter(Boolean),
      },
      null,
      2,
    ),
  )
  // A run without findings stays unfinished, so the next `bun run.ts` tries it again.
  if (result.findings) await Bun.write(`${out}/findings.json`, JSON.stringify(result.findings, null, 2))
  console.log(`#${c.pr}: ${result.findings ? `${result.findings.length} findings` : "no findings answer"} from ${result.candidates} candidates, $${cost(result.sessions).toFixed(2)}${found.length ? `, LEAK: ${found.join("; ")}` : ""}`)
}

/** The merge stage again on a finished case's saved verify output. A case whose verify kept nothing has no merge. */
const mergeAgain = async (c: ReviewCase) => {
  const out = `${root}/runs/${c.pr}`
  const verdicts: Verdict[] | null = await Bun.file(`${out}/stages/verify.json`).json()
  if (!verdicts || !(await Bun.file(`${out}/findings.json`).exists())) return
  const kept = keptOf(verdicts)
  if (kept.length === 0) return
  const merged = await withCheckout(c, `${scratch}/agent-${c.pr}/t3code`, (work) => merge(c, work, settings.merger, kept))
  if (!merged.findings) return console.log(`#${c.pr}: no merge answer, case left as it was`)
  const session = merged.sessions[0]!
  const traces: Trace[] = JSON.parse(new TextDecoder().decode(Bun.gunzipSync(await Bun.file(`${out}/traces.json.gz`).bytes())))
  const isMerge = (trace: Trace) => JSON.stringify(trace.messages[0] ?? "").includes("You prepare the final review")
  const old = traces.findIndex(isMerge)
  if (old === -1) throw new Error(`#${c.pr}: no merge session in traces.json.gz`)
  const seconds = (trace: Trace) => { const time = (trace.info as { time?: { created: number; idle?: number } }).time; return time?.idle ? (time.idle - time.created) / 1000 : 0 }
  const before = await Bun.file(`${out}/run.json`).json()
  const replaced = traces.with(old, session.trace)
  const sessions = replaced.map((trace) => ({ trace }))
  const previous = ((await Bun.file(`${out}/findings.json`).json()) as unknown[]).length
  await Bun.write(`${out}/traces.json.gz`, Bun.gzipSync(JSON.stringify(replaced)))
  await Bun.write(`${out}/stages/merge.json`, JSON.stringify(merged.findings, null, 2))
  await Bun.write(`${out}/findings.json`, JSON.stringify(merged.findings, null, 2))
  await Bun.write(
    `${out}/run.json`,
    JSON.stringify(
      {
        ...before,
        seconds: Math.round(before.seconds - seconds(traces[old]!) + session.seconds),
        tokens: tokens(sessions),
        cost: Number(cost(sessions).toFixed(2)),
        leaks: leaks(c, replaced),
        refused: [...before.refused, ...session.refused],
        errors: [...before.errors, ...(session.error ? [session.error] : [])],
        mergedAgain: { at: new Date().toISOString(), model: settings.merger, findingsBefore: before.mergedAgain?.findingsBefore ?? previous },
      },
      null,
      2,
    ),
  )
  console.log(`#${c.pr}: merge again, ${kept.length} kept -> ${merged.findings.length} findings (was ${previous})`)
}

const selected = casesFor(values.pr)
await mirror(...selected.flatMap((c) => [c.snapshot, c.base]))
await inParallel(selected, Number(values.parallel), (c) => (values.from === "merge" ? mergeAgain(c) : reviewOnce(c)))
