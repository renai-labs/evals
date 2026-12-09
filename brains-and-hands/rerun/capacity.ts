// Part B and the V checks (rerun.md 4): sessions per machine, one side at a time.
//
//   B1–B8   the machine under test holds every session; the counterpart (other side) has spare room, at most 4
//           sessions per process. Steps 1, 4, 16, 64, then halve the gap until within 25% (4.5).
//   V1–V3   real pairs at the predicted capacity and at 1.5 times it.
//
// Every step runs (1, 4, 16, 64); capacity is judged afterwards on the stored rows. Each step row still carries the
// spec's 4.6 check for information: against 1 session: p95 of opencode's added time at the first token is at most 500 ms
// higher, the median task time at most 1.5 times, and no session failed. The tool round trip is recorded but does
// not decide: a 25 ms baseline fails "2 times" on which tools land in the top 5%, at 18% CPU (first wave, B1, B2). A
// batch with a 429 from the gateway is void and runs again; a step whose counterpart went above 50% CPU or 70%
// memory is void and runs again on a counterpart twice the size (rerun.md 8, rule 6).
//
//   bun rerun/capacity.ts --run B3 [--max 64] [--predicted 20]     (BH_RUNNER: the runner's config, rerun/wave.ts)

import { appendFile, mkdir } from "node:fs/promises"
import { parseArgs } from "node:util"
import { runBatch, type BrainProc, type HandProc, type Placement, type SessionRow } from "./batch.js"
import { startE2b, startFargate, type FleetConfig, type Machine } from "./fleet.js"

export type RunId = "B1" | "B2" | "B3" | "B4" | "B5" | "B6" | "B7" | "B8" | "V1" | "V2" | "V3"

/** Counterpart sizes at the start: enough for 64 sessions under 50% CPU (from the first run's W3 numbers). */
const counterpart = { hands: { vcpu: 2, memoryMiB: 4096 }, brains: { vcpu: 4, memoryMiB: 16384 } }

type Side = { start: (procs: number, size?: { vcpu: number; memoryMiB: number }) => Promise<Machine> }

/** What each run starts. `test` is the side whose number the run answers. */
export const runs = (config: FleetConfig): Record<RunId, { test: "brain" | "hand" | "pair"; underTest: Side; other?: Side; colocated?: boolean }> => {
  const fargateBrain = (name: string): Side => ({ start: (procs, size = { vcpu: 1, memoryMiB: 2048 }) => startFargate(config, { name, region: "east", role: "brain", procs, ...size }) })
  const fargateHand = (name: string, region: "east" | "far"): Side => ({ start: (procs, size = { vcpu: 1, memoryMiB: 2048 }) => startFargate(config, { name, region, role: "hand", procs, ...size }) })
  const e2b = (name: string, role: "brain" | "hand"): Side => ({
    start: (procs, size) => (size && size.vcpu > 1 ? startE2b(config, { name, role, procs, size: "big", vcpu: 4, memoryMiB: 8192 }) : startE2b(config, { name, role, procs, size: "small", vcpu: 1, memoryMiB: 2048 })),
  })
  return {
    B1: { test: "brain", underTest: fargateBrain("b1-brain"), colocated: true },
    B2: { test: "brain", underTest: e2b("b2-brain", "brain"), colocated: true },
    B3: { test: "brain", underTest: fargateBrain("b3-brain"), other: fargateHand("b3-hands", "east") },
    B4: { test: "brain", underTest: fargateBrain("b4-brain"), other: fargateHand("b4-hands", "far") },
    B5: { test: "brain", underTest: e2b("b5-brain", "brain"), other: e2b("b5-hands", "hand") },
    B6: { test: "brain", underTest: e2b("b6-brain", "brain"), other: fargateHand("b6-hands", "far") },
    B7: { test: "hand", underTest: fargateHand("b7-hand", "east"), other: fargateBrain("b7-brains") },
    B8: { test: "hand", underTest: e2b("b8-hand", "hand"), other: fargateBrain("b8-brains") },
    V1: { test: "pair", underTest: fargateBrain("v1-brain"), colocated: true },
    V2: { test: "pair", underTest: e2b("v2-brain", "brain"), other: e2b("v2-hand", "hand") },
    V3: { test: "pair", underTest: fargateBrain("v3-brain"), other: e2b("v3-hand", "hand") },
  }
}

const percentile = (values: number[], p: number) => {
  if (!values.length) return undefined
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)]!
}
const mean = (values: number[]) => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : undefined)

/** The four values of 4.6 for a set of sessions. */
export const valuesOf = (rows: SessionRow[]) => ({
  sessions: rows.length,
  addedP95: percentile(rows.flatMap((row) => row.added ?? []), 95),
  toolP95: percentile(rows.flatMap((row) => row.toolRoundTrips ?? []), 95),
  taskMedian: percentile(rows.flatMap((row) => row.task ?? []), 50),
  failures: rows.filter((row) => !row.ok).length,
})
export type Values = ReturnType<typeof valuesOf>

/** 4.6: which values failed against the 1-session baseline. Empty: the step passes. */
export const failedOn = (step: Values, base: Values) => [
  ...(step.addedP95 !== undefined && base.addedP95 !== undefined && step.addedP95 > base.addedP95 + 500 ? ["added time at first token"] : []),
  ...(step.taskMedian !== undefined && base.taskMedian !== undefined && step.taskMedian > 1.5 * base.taskMedian ? ["task time"] : []),
  ...(step.failures > 0 ? ["failures"] : []),
]

/** The next step between the last pass and the first fail (4.5): the geometric middle; done when within 25%. */
export const nextStep = (pass: number, fail: number) => {
  if ((fail - pass) / pass <= 0.25) return undefined
  const next = Math.round(Math.sqrt(pass * fail))
  // Small gaps round back onto a step already run (3 and 4 give 3): then there is nothing between them to try.
  return next > pass && next < fail ? next : undefined
}

/** CPU and memory of a machine over a window: mean and max CPU %, max memory %. */
const usage = async (machine: Machine, from: number, to: number) => {
  const samples = (await machine.stats(from).catch(() => [])).filter(([at]) => at <= to)
  return { samples: samples.length, cpuMean: mean(samples.map((sample) => sample[1])), cpuMax: Math.max(0, ...samples.map((sample) => sample[1])), memoryMaxPercent: Math.max(0, ...samples.map((sample) => sample[3])) }
}

const getJson = async <T>(url: string, auth: string) => ((await fetch(url, { headers: { authorization: auth } })).json() as Promise<T>)

/** 4.7's signals on the machine under test: event-loop lag of its processes, and the hand's waits and connections. */
const signals = async (machine: Machine, from: number) => {
  const lag = (await Promise.all([...machine.brains.map((brain) => getJson<Array<[number, number]>>(`${brain.url}/bh/lag?since=${from}`, brain.auth)), ...machine.hands.map((hand) => getJson<Array<[number, number]>>(`${hand.url}/bh/lag?since=${from}`, `Bearer ${hand.token}`))]).catch(() => [])).flat()
  const requests = (await Promise.all(machine.hands.map((hand) => getJson<Array<{ at: number; start?: number; end?: number; port?: number }>>(`${hand.url}/bh/requests?since=${from}`, `Bearer ${hand.token}`))).catch(() => [])).flat()
  return {
    lagP95: percentile(lag.map((sample) => sample[1]), 95),
    lagMax: Math.max(0, ...lag.map((sample) => sample[1])),
    ...(requests.length && {
      handRequests: requests.length,
      handWaitP95: percentile(requests.flatMap((request) => (request.start ? [request.start - request.at] : [])), 95),
      handWorkP95: percentile(requests.flatMap((request) => (request.end && request.start ? [request.end - request.start] : [])), 95),
      // A new source port is a new connection: how often the driver connects again instead of reusing one.
      handConnections: new Set(requests.map((request) => request.port)).size,
    }),
  }
}

/** Session i's brain and hand: the side under test holds every session; the counterpart 4 per process. */
const place = (input: { test: "brain" | "hand" | "pair"; underTest: Machine; other?: Machine; colocated?: boolean; sessions: number; label: string; work: string }) =>
  Array.from({ length: input.sessions }, (_, index): Placement => {
    const brains = input.underTest.role === "brain" ? input.underTest.brains : input.other!.brains
    const hands = input.colocated ? [] : input.underTest.role === "hand" ? input.underTest.hands : input.other!.hands
    const counterpartIndex = Math.floor(index / 4)
    const brain: BrainProc = input.test === "hand" ? brains[counterpartIndex % brains.length]! : brains[0]!
    const hand: HandProc | undefined = hands.length ? (input.test === "brain" ? hands[counterpartIndex % hands.length]! : hands[0]!) : undefined
    const machine = hand ? (input.underTest.role === "hand" ? input.underTest : input.other!) : input.underTest
    const work = machine.where.startsWith("e2b") ? "/home/user/work" : "/work"
    return { brain, ...(hand && { hand }), directory: `${work}/${input.label}-s${index}` }
  })

export const runCapacity = async (input: { config: FleetConfig; run: RunId; max: number; predicted?: number; out: string; model: { id: string; providerID: string }; log: (line: string) => void }) => {
  const plan = runs(input.config)[input.run]
  await mkdir(input.out, { recursive: true })
  const rowsFile = `${input.out}/${input.run}.jsonl`
  const rawFile = `${input.out}/${input.run}-raw.jsonl`
  const write = (row: object) => appendFile(rowsFile, `${JSON.stringify({ run: input.run, at: new Date().toISOString(), ...row })}\n`)
  const counterpartSize = plan.test === "hand" ? { ...counterpart.brains } : { ...counterpart.hands }
  const procs = Math.ceil(Math.max(input.max, Math.ceil(1.5 * (input.predicted ?? 0))) / 4)
  const machines: Machine[] = []
  const stopAll = () => Promise.all(machines.map((machine) => machine.stop()))
  try {
    // The counterpart, sized for the largest step; a pair (V) uses one process per side.
    const otherProcs = plan.test === "pair" ? 1 : procs
    const [underTest, other] = await Promise.all([plan.underTest.start(1), plan.other?.start(otherProcs, plan.test === "pair" ? undefined : counterpartSize)])
    machines.push(underTest, ...(other ? [other] : []))
    let current = { underTest, other }
    const health = await Promise.all(machines.map((machine) => machine.health()))
    await write({ kind: "machines", machines: machines.map((machine, index) => ({ name: machine.name, where: machine.where, role: machine.role, cpuModel: health[index]!.cpuModel, procs: machine.brains.length + machine.hands.length })) })
    input.log(`${input.run}: machines ready: ${machines.map((machine) => `${machine.name} (${machine.where})`).join(", ")}`)

    // The brain → hand round trip of this run (4.3: 180–300 ms is the far range).
    const probe = place({ ...plan, underTest, other, sessions: 1, label: "rtt", work: "" })[0]!
    if (probe.hand) {
      const ping = await fetch(`${probe.brain.url}/bh/ping`, { method: "POST", headers: { authorization: probe.brain.auth, "content-type": "application/json" }, body: JSON.stringify({ url: `${probe.hand.reach}/bh/noop`, headers: { authorization: `Bearer ${probe.hand.token}` } }) }).then((response) => response.json() as Promise<{ medianMs: number; status: unknown }>)
      await write({ kind: "rtt", brainToHandMs: ping.medianMs, status: ping.status })
      input.log(`${input.run}: brain → hand ${ping.medianMs} ms (status ${ping.status})`)
    }

    let batchNumber = 0
    /** One step: its batches (5 at 1 session for the baseline, else 2, and a third when they differ by > 20%). */
    const runStep = async (sessions: number): Promise<SessionRow[]> => {
      for (let attempt = 0; ; attempt++) {
        const rows: SessionRow[] = []
        const medians: number[] = []
        let voidReason: string | undefined
        const batches = sessions === 1 ? 5 : 2
        for (let batch = 0; batch < batches || (batch === 2 && medians.length === 2 && Math.abs(medians[0]! - medians[1]!) / Math.min(medians[0]!, medians[1]!) > 0.2); batch++) {
          const label = `n${sessions}-b${batchNumber++}`
          const placements = place({ ...plan, underTest: current.underTest, other: current.other, sessions, label, work: "" })
          let result: Awaited<ReturnType<typeof runBatch>> | undefined
          for (let tries = 0; tries < 3; tries++) {
            result = await runBatch({ placements, model: input.model, timeoutMs: 300_000 })
            if (!result.rows.some((row) => row.rateLimited)) break
            input.log(`${input.run}: ${label} void (429 from the gateway); again in 60 s`)
            await write({ kind: "batch-void", step: sessions, batch: label, reason: "429" })
            await Bun.sleep(60_000)
          }
          const { started, ended } = result!
          const [testUsage, otherUsage, testSignals] = await Promise.all([usage(current.underTest, started, ended), current.other ? usage(current.other, started, ended) : undefined, signals(current.underTest, started)])
          const spread = Math.max(...result!.rows.map((row) => row.sentAt)) - Math.min(...result!.rows.map((row) => row.sentAt))
          for (const row of result!.rows) await write({ step: sessions, batch: label, attempt, ...row })
          await appendFile(rawFile, `${JSON.stringify({ step: sessions, batch: label, sessions: result!.raw })}\n`)
          const batchValues = valuesOf(result!.rows)
          await write({ kind: "batch", step: sessions, batch: label, attempt, startedAt: started, endedAt: ended, startSpreadMs: spread, values: batchValues, underTest: { ...testUsage, ...testSignals }, ...(otherUsage && { counterpart: otherUsage }), rateLimited: result!.rows.some((row) => row.rateLimited) })
          input.log(`${input.run}: ${label} ${JSON.stringify(batchValues)} cpu ${testUsage.cpuMean?.toFixed(0)}%${otherUsage ? ` counterpart cpu ${otherUsage.cpuMean?.toFixed(0)}% mem ${otherUsage.memoryMaxPercent}%` : ""}`)
          rows.push(...result!.rows)
          if (batchValues.taskMedian !== undefined) medians.push(batchValues.taskMedian)
          if (plan.test !== "pair" && otherUsage && ((otherUsage.cpuMean ?? 0) > 50 || otherUsage.memoryMaxPercent > 70)) voidReason = `counterpart at ${otherUsage.cpuMean?.toFixed(0)}% CPU, ${otherUsage.memoryMaxPercent}% memory`
          if (voidReason) break
        }
        if (!voidReason) return rows
        // Rule 6: the step is void; run it again on a counterpart twice the size. Growing can pass the wave's vCPU cap
        // (18 in us-east-1, shared with another stack's quota), so it needs BH_ALLOW_GROW=1; else the run stops here.
        if (!process.env.BH_ALLOW_GROW || counterpartSize.vcpu >= 16 || attempt >= 2) throw new Error(`${input.run}: step ${sessions} void, counterpart needs more than ${counterpartSize.vcpu} vCPU: ${voidReason}`)
        counterpartSize.vcpu *= 2
        counterpartSize.memoryMiB *= 2
        input.log(`${input.run}: step ${sessions} void (${voidReason}); counterpart now ${counterpartSize.vcpu} vCPU`)
        await write({ kind: "step-void", step: sessions, reason: voidReason, counterpart: counterpartSize })
        const bigger = await plan.other!.start(procs, counterpartSize)
        await current.other!.stop()
        machines.splice(machines.indexOf(current.other!), 1, bigger)
        current = { ...current, other: bigger }
      }
    }

    // A warm-up batch, not counted: the first session after a start pays opencode's cold start (about 1.9 s in the
    // cloud smoke test, against 0.26 s after it), which would set the 1-session baseline too high.
    const warm = await runBatch({ placements: place({ ...plan, underTest: current.underTest, other: current.other, sessions: 1, label: "warmup", work: "" }), model: input.model, timeoutMs: 300_000 })
    await write({ kind: "warmup", values: valuesOf(warm.rows) })
    const base = valuesOf(await runStep(1))
    await write({ kind: "step", step: 1, values: base, pass: base.failures === 0, failedOn: base.failures ? ["failures"] : [] })
    const steps = plan.test === "pair" ? [input.predicted!, Math.ceil(1.5 * input.predicted!)] : [4, 16, 64].filter((step) => step <= input.max)
    let pass = 1
    let fail: { step: number; on: string[] } | undefined
    const tryStep = async (sessions: number) => {
      const values = valuesOf(await runStep(sessions))
      const on = failedOn(values, base)
      await write({ kind: "step", step: sessions, values, pass: !on.length, failedOn: on })
      input.log(`${input.run}: step ${sessions} ${on.length ? `fails on ${on.join(", ")}` : "passes"}`)
      return on
    }
    if (plan.test === "pair") {
      const [atPrediction, atOneAndHalf] = [await tryStep(steps[0]!), await tryStep(steps[1]!)]
      await write({ kind: "result", predicted: input.predicted, holdsPrediction: !atPrediction.length, failsAtOneAndHalf: atOneAndHalf.length > 0, check: !atPrediction.length && atOneAndHalf.length > 0 ? "pass" : "fail", failedOn: { atPrediction, atOneAndHalf } })
      return
    }
    // Every step runs, whatever the one before showed: the rule that decides capacity is chosen afterwards, on the
    // stored rows (agreed 2026-12-09). failedOn in each step row is the spec's 4.6 rule, for information only.
    for (const step of steps) {
      const on = await tryStep(step)
      if (on.length) fail ??= { step, on }
      else if (!fail) pass = step
    }
    await write({ kind: "result", stepsRun: [1, ...steps], ...(fail ? { firstFailUnderSpecRule: fail.step, failedOn: fail.on } : {}), baseline: base })
    input.log(`${input.run}: all steps run (${[1, ...steps].join(", ")})`)
  } finally {
    await stopAll()
  }
}

if (import.meta.main) {
  const { values } = parseArgs({ options: { run: { type: "string" }, max: { type: "string", default: "64" }, predicted: { type: "string" }, out: { type: "string", default: "/tmp/rerun" } } })
  const config = JSON.parse(process.env.BH_RUNNER ?? "{}") as FleetConfig & { model: { id: string; providerID: string } }
  config.gatewayKey = process.env.GATEWAY_API_KEY ?? config.gatewayKey
  config.e2bKey = process.env.E2B_API_KEY ?? config.e2bKey
  const run = values.run as RunId
  if (!runs(config)[run]) throw new Error(`unknown run ${values.run}`)
  await runCapacity({ config, run, max: Number(values.max), ...(values.predicted && { predicted: Number(values.predicted) }), out: values.out!, model: config.model, log: (line) => console.log(`${new Date().toISOString()} ${line}`) })
  process.exit(0)
}
