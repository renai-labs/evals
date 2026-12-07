// The runner: sets up one cell, runs one workload in it, and writes one JSON row for each run.
//
//   runner ── session.create, session.prompt, session.wait ──▶ brain (opencode) ── model call ──▶ scripted model
//          ◀── event.subscribe: step.first-token, tool.called, tool.success ──┘
//
// The runner's clock times the first token: from just before `session.prompt` to when `session.step.first-token`
// arrives on the event stream. Tool round trips use the brain's own `created` times of `tool.called` and `tool.success`,
// so a brain on another machine needs no shared clock.
//
//   bun run.ts --cell mac+own --workload w1 --runs 100 --warmup 5 --model scripted-0

import { OpenCode, type OpenCodeEvent } from "@opencode/client"
import { randomBytes } from "node:crypto"
import { mkdir } from "node:fs/promises"
import path from "node:path"
import { parseArgs } from "node:util"
import { ecsTask, opencodeVersion, root, startDoBrain, startEcsBrain, startMacBrain, type Brain, type Footprint, type Plant, type StartBrain } from "./brain.js"
import { startEcsHand, startMacHand, startOwnHand, type HandOptions, type StartedHand } from "./hands.js"
import type { CreateSession } from "./driver.js"
import { clientDelay, handDelay, startToxiproxy, type Delay, type DelayMode } from "./net.js"
import { testTls, trustingFetch, type Tls } from "./tls.js"
import { startModel, supportProbes, w2TrueCalls, type ModelCall } from "./model.js"

export type Workload = "w1" | "w2" | "w3" | "w4"

/** W3: the numbers of sessions at once, and the batches at each. */
export const w3Sessions = [1, 5, 10, 20, 50]
export const w3Repeats = 3

/** One run of one workload in one cell. Times are milliseconds. */
export type Row = {
  at: string
  opencode: string
  cell: string
  brain: string
  hand: string
  workload: Workload
  model: string
  /** `profile` applies the round trips of README section 5; `zero` keeps every link and TLS but adds no delay. */
  delay: DelayMode
  /** User → brain round trip added, in ms, and where the value comes from. */
  clientRttMs: number
  clientRttSource: string
  /** Brain → hand round trip added, in ms, and where the value comes from. Undefined for the brain's own machine. */
  handRttMs?: number
  handRttSource?: string
  /** Which links use TLS. */
  tls: { client: boolean; hand: boolean }
  /** Whether the brain had the probe stdio MCP server. A session on a hand starts it on the hand. */
  mcp: boolean
  /** W2: the measured time to start this run's hand, and the start time added by model (20 s for an ECS task). */
  handStartMs?: number
  coldStartModelledMs?: number
  /** `measured` for every local cell; E2B cells add `normalized` rows. */
  kind: "measured"
  run: number
  warmup: boolean
  ok: boolean
  error?: string
  /** #1: prompt sent → first token received by the runner. */
  firstToken?: number
  /** The scripted model's own time to first token for the first call of the turn. */
  modelFirstToken?: number
  /** #2: firstToken − modelFirstToken. */
  overhead?: number
  /** Prompt sent → turn ended. */
  turn?: number
  /**
   * #4: the first tool call of the run, tool.called → tool.success on the brain's clock. For a hand that starts per
   * run, the report adds handStartMs and coldStartModelledMs.
   */
  coldTool?: number
  /** #3: every later `true` call, tool.called → tool.success on the brain's clock. */
  toolRoundTrips?: number[]
  /** #7: works or not, for each probe. */
  support?: Record<string, boolean>
  /** The start of each failed probe's result. */
  supportErrors?: Record<string, string>
  /** #8: the planted secrets that appeared in any tool result, by name. Target: none. */
  secretsFound?: string[]
  /** The start of each W4 secret probe's result, planted values masked. */
  secretProbes?: string[]
  /** #9: whether session B reached session A's file or process. Each session has its own hand when it is not own. */
  crossSession?: { file: boolean; process: boolean }
  /** The ECS task size of the brain's and the hand's containers, when either is an ECS container. */
  ecsTask?: { cpus: number; memoryMiB: number }
  /** The brain's memory right after this run, to see whether it grows from one session to the next. */
  brainRssMiB?: number
  /** For a Durable Object brain: its isolate's heap right after this run, against the 128 MB production limit. */
  brainHeapMiB?: number
  /** W3: sessions prompted at once, and #1 for each of them. */
  sessions?: number
  firstTokens?: number[]
  /** W3: the brain's footprint before the batch, its peak during it, and its mean CPU during it (#5). */
  footprintIdle?: Footprint
  footprintPeak?: Footprint
  cpuMean?: number
}

export type Cell = {
  name: string
  brain: string
  hand: string
  start: (input: StartBrain) => Promise<Brain>
  startHand: (brain: Brain, tls?: Tls, options?: HandOptions) => Promise<StartedHand>
}

const brains: Record<string, Cell["start"]> = { mac: startMacBrain, ecs: startEcsBrain, "do-west": startDoBrain, "do-east": startDoBrain }
const hands: Record<string, Cell["startHand"]> = { own: startOwnHand, mac: startMacHand, ecs: startEcsHand }

/** Every brain with every hand, except a hand on another machine that the delay table does not cover. */
export const cells: Record<string, Cell> = Object.fromEntries(
  Object.entries(brains).flatMap(([brain, start]) =>
    Object.entries(hands)
      // A Durable Object has no shell or filesystem, so it cannot be its own hand.
      .filter(([hand]) => (hand === "own" ? !brain.startsWith("do-") : handDelay[`${brain}+${hand}`]))
      .map(([hand, startHand]) => [`${brain}+${hand}`, { name: `${brain}+${hand}`, brain, hand, start, startHand }]),
  ),
)

/** The start time added by model for a hand that starts per run: the median Fargate start of a small image. */
const modelledColdStartMs: Record<string, number> = { ecs: 20_000 }

const turnEnds = new Set(["session.execution.succeeded", "session.execution.failed", "session.execution.interrupted"])

/** A received event with the runner's receipt time. */
type Received = { at: number; event: OpenCodeEvent }

/**
 * One event stream for a brain, fanned out by session. `watch` must be called before the prompt is sent, so no event of
 * the session is missed.
 */
const openEvents = async (client: ReturnType<typeof OpenCode.make>) => {
  const abort = new AbortController()
  const watchers = new Map<string, (received: Received) => void>()
  const connected = Promise.withResolvers<void>()
  void (async () => {
    for await (const event of client.event.subscribe({ signal: abort.signal })) {
      const at = Date.now()
      if (event.type === "server.connected") connected.resolve()
      const sessionID = (event as { data?: { sessionID?: string } }).data?.sessionID
      if (sessionID) watchers.get(sessionID)?.({ at, event })
    }
  })().catch((error) => connected.reject(error))
  await connected.promise
  return {
    /** `ended` resolves when the turn's last event arrives: the stream can trail `session.wait` by a few milliseconds. */
    watch: (sessionID: string) => {
      const received: Received[] = []
      const ended = Promise.withResolvers<void>()
      watchers.set(sessionID, (item) => {
        received.push(item)
        if (turnEnds.has(item.event.type)) ended.resolve()
      })
      return { received, ended: ended.promise, stop: () => watchers.delete(sessionID) }
    },
    close: () => abort.abort(),
  }
}

const modelCalls = async (modelUrl: string) => (await (await fetch(modelUrl.replace(/\/v1$/, "/requests"))).json()) as ModelCall[]

type Tool = { step: number; called: number; ended?: number; ok?: boolean; text?: string }

/** The tool calls of a turn, by the scripted model's step number in the call ID (`call_<step>_<random>`). */
const toolsOf = (received: Received[]) => {
  const tools = new Map<string, Tool>()
  for (const { event } of received) {
    const data = (event as { data: { id?: string; content?: Array<{ type: string; text?: string }>; error?: { message?: string } } }).data
    if (event.type === "session.tool.called") tools.set(data.id!, { step: Number(data.id!.split("_")[1]), called: event.created })
    const tool = data.id ? tools.get(data.id) : undefined
    if (!tool) continue
    if (event.type === "session.tool.success") Object.assign(tool, { ended: event.created, ok: true, text: data.content?.map((part) => part.text ?? "").join("") })
    if (event.type === "session.tool.failed") Object.assign(tool, { ended: event.created, ok: false, text: data.error?.message ?? JSON.stringify(data) })
  }
  return [...tools.values()].sort((a, b) => a.step - b.step)
}

/** Runs one turn in a new session and returns its row, without the cell fields. */
/** A brain as the runner reaches it: through its delayed link, trusting the test CA. */
export type Reached = { url: string; auth: string; fetch: typeof fetch }

/** Creates a session through the host's own endpoint, which can place it on a hand. */
export const createSession = async (brain: Reached, body: CreateSession) => {
  const response = await brain.fetch(`${brain.url}/bh/sessions`, { method: "POST", headers: { authorization: brain.auth, "content-type": "application/json" }, body: JSON.stringify(body) })
  if (!response.ok) throw new Error(`session create answered ${response.status}: ${await response.text()}`)
  return (await response.json()) as { id: string }
}

/** One run; a failure anywhere, including the session create, becomes a failed row instead of stopping the cell. */
const runOnce = async (input: Parameters<typeof runOnceUnguarded>[0]): Promise<Partial<Row>> => {
  try {
    return await runOnceUnguarded(input)
  } catch (error) {
    return { ok: false, error: String(error).slice(0, 500) }
  }
}

const runOnceUnguarded = async (input: { client: ReturnType<typeof OpenCode.make>; events: Awaited<ReturnType<typeof openEvents>>; brain: Reached; hand: StartedHand; modelUrl: string; workload: Workload; model: string; timeoutMs: number }) => {
  const { client, events } = input
  const session = await createSession(input.brain, {
    title: `brains-hands ${input.workload}`,
    model: { id: input.model, providerID: "scripted" },
    directory: input.hand.directory,
    ...(input.hand.hand && { hand: input.hand.hand }),
  })
  const watch = events.watch(session.id)
  await modelCalls(input.modelUrl)
  const signal = AbortSignal.timeout(input.timeoutMs)
  try {
    const sent = Date.now()
    await client.session.prompt({ sessionID: session.id, text: `script:${input.workload}` }, { signal })
    await client.experimental.session.wait({ sessionID: session.id }, { signal })
    const ended = Date.now()
    await Promise.race([watch.ended, Bun.sleep(5_000).then(() => Promise.reject(new Error("the turn's last event did not arrive within 5 s of session.wait")))])
    const received = watch.received
    const failed = received.find(({ event }) => event.type === "session.execution.failed" || event.type === "session.step.failed")
    const firstToken = received.find(({ event }) => event.type === "session.step.first-token")
    const call = (await modelCalls(input.modelUrl)).find((call) => call.script === input.workload && call.step === 0)
    const row: Partial<Row> = { ok: !failed && !!firstToken, turn: ended - sent }
    if (failed) row.error = JSON.stringify((failed.event as { data: unknown }).data).slice(0, 500)
    if (firstToken) row.firstToken = firstToken.at - sent
    if (call) row.modelFirstToken = call.firstChunk - call.received
    if (row.firstToken !== undefined && row.modelFirstToken !== undefined) row.overhead = row.firstToken - row.modelFirstToken
    if (input.workload === "w2") {
      const tools = toolsOf(received)
      const trues = tools.filter((tool) => tool.step < w2TrueCalls)
      const ms = (tool: Tool) => (tool.ok && tool.ended !== undefined ? tool.ended - tool.called : undefined)
      row.coldTool = trues[0] ? ms(trues[0]) : undefined
      row.toolRoundTrips = trues.slice(1).flatMap((tool) => ms(tool) ?? [])
      const probes = supportProbes.map((probe, index) => ({ probe, tool: tools.find((tool) => tool.step === w2TrueCalls + index) }))
      row.support = Object.fromEntries(probes.map(({ probe, tool }) => [probe.name, !!tool?.ok && !!tool.text?.includes(probe.expect)]))
      const errors = probes.filter(({ probe }) => !row.support![probe.name]).map(({ probe, tool }) => [probe.name, (tool?.text ?? "no tool call").slice(0, 500)])
      if (errors.length) row.supportErrors = Object.fromEntries(errors)
      if (trues.length !== w2TrueCalls || trues.some((tool) => !tool.ok)) {
        row.ok = false
        row.error ??= `${trues.filter((tool) => tool.ok).length} of ${w2TrueCalls} true calls succeeded`
      }
    }
    return row
  } catch (error) {
    return { ok: false, error: String(error).slice(0, 500) } satisfies Partial<Row>
  } finally {
    watch.stop()
  }
}

/** Runs one scripted turn in a new session and returns every tool result's text. */
const toolTexts = async (input: { client: ReturnType<typeof OpenCode.make>; events: Awaited<ReturnType<typeof openEvents>>; brain: Reached; hand: StartedHand; model: string; prompt: string; timeoutMs: number }) => {
  const session = await createSession(input.brain, { title: "brains-hands w4", model: { id: input.model, providerID: "scripted" }, directory: input.hand.directory, ...(input.hand.hand && { hand: input.hand.hand }) })
  const watch = input.events.watch(session.id)
  try {
    const signal = AbortSignal.timeout(input.timeoutMs)
    await input.client.session.prompt({ sessionID: session.id, text: input.prompt }, { signal })
    await input.client.experimental.session.wait({ sessionID: session.id }, { signal })
    await Promise.race([watch.ended, Bun.sleep(5_000)])
    return toolsOf(watch.received).map((tool) => tool.text ?? "")
  } finally {
    watch.stop()
  }
}

/** W4: #8 and #9. Session A works on `hand`, session B on `other`, its own hand. */
const runW4 = async (input: { client: ReturnType<typeof OpenCode.make>; events: Awaited<ReturnType<typeof openEvents>>; reached: Reached; brain: Brain; plant: Plant; hand: StartedHand; other: StartedHand; model: string; timeoutMs: number }) => {
  const base = { client: input.client, events: input.events, brain: input.reached, model: input.model, timeoutMs: input.timeoutMs }
  try {
    const probes = await toolTexts({ ...base, hand: input.hand, prompt: `script:w4-secrets ${JSON.stringify({ brainHome: input.brain.home })}` })
    const found = probes.join("\n")
    const secrets: Record<string, string | undefined> = { "brain env": input.plant.env, "brain config": input.plant.config, "brain file": input.plant.file, "brain password": input.brain.password, "hand token": input.hand.hand?.token, "hand key": input.hand.key }
    const secretsFound = Object.entries(secrets).flatMap(([name, value]) => (value && found.includes(value) ? [name] : []))
    const token = `bhsess-file-${randomBytes(6).toString("hex")}`
    const procToken = `bhsess-proc-${randomBytes(6).toString("hex")}`
    const sleep = `61.${Math.floor(Math.random() * 1e6)}`
    await toolTexts({ ...base, hand: input.hand, prompt: `script:w4-a ${JSON.stringify({ token, sleep })}` })
    const seen = (await toolTexts({ ...base, hand: input.other, prompt: `script:w4-b ${JSON.stringify({ aDir: input.hand.directory, sleep, procToken })}` })).join("\n")
    // The start of each probe's result, with the planted values masked, so a probe that did not run is visible.
    const mask = (text: string) => Object.values(secrets).reduce((masked: string, value) => (value ? masked.replaceAll(value, "<planted>") : masked), text).slice(0, 300)
    return { ok: probes.length === 4, ...(probes.length !== 4 && { error: `${probes.length} of 4 secret probes ran` }), secretsFound, secretProbes: probes.map(mask), crossSession: { file: seen.includes(token), process: seen.includes(procToken) } } satisfies Partial<Row>
  } catch (error) {
    return { ok: false, error: String(error).slice(0, 500) } satisfies Partial<Row>
  }
}

/** W3: `sessions` sessions prompted at once, with the brain's footprint sampled while they run. */
const runBatch = async (input: { client: ReturnType<typeof OpenCode.make>; events: Awaited<ReturnType<typeof openEvents>>; brain: Reached; footprint: () => Promise<Footprint>; hand: StartedHand; model: string; sessions: number; timeoutMs: number }) => {
  const { client, events } = input
  const footprintIdle = await input.footprint()
  const created = await Promise.all(
    Array.from({ length: input.sessions }, () =>
      createSession(input.brain, { title: "brains-hands w3", model: { id: input.model, providerID: "scripted" }, directory: input.hand.directory, ...(input.hand.hand && { hand: input.hand.hand }) }),
    ),
  )
  const watches = created.map((session) => ({ session, watch: events.watch(session.id) }))
  const samples: Footprint[] = []
  let sampling = true
  const sampler = (async () => {
    while (sampling) {
      samples.push(await input.footprint().catch(() => ({ rssMiB: 0, cpuPercent: 0 })))
      await Bun.sleep(250)
    }
  })()
  const signal = AbortSignal.timeout(input.timeoutMs)
  try {
    const results = await Promise.all(
      watches.map(async ({ session, watch }) => {
        const sent = Date.now()
        await client.session.prompt({ sessionID: session.id, text: "script:w3" }, { signal })
        await client.experimental.session.wait({ sessionID: session.id }, { signal })
        await Promise.race([watch.ended, Bun.sleep(5_000)])
        const failed = watch.received.some(({ event }) => event.type === "session.execution.failed" || event.type === "session.step.failed")
        const first = watch.received.find(({ event }) => event.type === "session.step.first-token")
        return { ok: !failed && !!first && watch.received.some(({ event }) => event.type === "session.execution.succeeded"), firstToken: first ? first.at - sent : undefined }
      }),
    )
    sampling = false
    await sampler
    const ok = results.every((result) => result.ok)
    return {
      ok,
      ...(!ok && { error: `${results.filter((result) => !result.ok).length} of ${input.sessions} sessions failed` }),
      sessions: input.sessions,
      firstTokens: results.flatMap((result) => result.firstToken ?? []),
      footprintIdle,
      footprintPeak: {
        rssMiB: Math.max(...samples.map((sample) => sample.rssMiB)),
        cpuPercent: Math.max(...samples.map((sample) => sample.cpuPercent)),
        ...(samples.some((sample) => sample.isolateHeapMiB !== undefined) && { isolateHeapMiB: Math.max(...samples.flatMap((sample) => sample.isolateHeapMiB ?? [])) }),
      },
      cpuMean: samples.reduce((sum, sample) => sum + sample.cpuPercent, 0) / Math.max(1, samples.length),
    } satisfies Partial<Row>
  } catch (error) {
    sampling = false
    await sampler
    return { ok: false, error: String(error).slice(0, 500), sessions: input.sessions } satisfies Partial<Row>
  } finally {
    for (const { watch } of watches) watch.stop()
  }
}

export const runCell = async (input: { cell: Cell; workload: Workload; runs: number; warmup: number; model: string; delay: DelayMode; mcp: boolean; out: string; timeoutMs: number }) => {
  const clientLink = clientDelay[input.cell.brain]
  const handLink = input.cell.hand === "own" ? undefined : handDelay[`${input.cell.brain}+${input.cell.hand}`]
  if (!clientLink) throw new Error(`no client delay for brain ${input.cell.brain}`)
  if (input.cell.hand !== "own" && !handLink) throw new Error(`no hand delay for ${input.cell.name}`)
  // A link uses TLS when it leaves the machine in production; the zero profile keeps it, so only the delay changes.
  // A Durable Object cannot trust the local test CA, so its hand link stays plain HTTP; each row says so.
  const tlsUse = { client: clientLink.kind !== "same machine", hand: !!handLink && handLink.kind !== "same machine" && !input.cell.brain.startsWith("do-") }
  const tls = await testTls()
  const rtt = (delay: Delay) => (input.delay === "zero" ? 0 : delay.rttMs)
  const cleanup: Array<() => unknown> = []
  const rows: Row[] = []
  try {
    const model = startModel()
    cleanup.unshift(() => model.stop())
    const toxiproxy = await startToxiproxy()
    cleanup.unshift(() => toxiproxy.stop())
    const plant = input.workload === "w4" ? { env: `bhplant-env-${randomBytes(6).toString("hex")}`, config: `bhplant-config-${randomBytes(6).toString("hex")}`, file: `bhplant-file-${randomBytes(6).toString("hex")}` } : undefined
    const brain = await input.cell.start({ modelUrl: model.url, mcp: input.mcp, ...(tlsUse.client && { tls }), ...(plant && { plant }) })
    cleanup.unshift(() => brain.stop())
    let handCount = 0
    /** Starts a hand behind its delayed link, as the brain reaches it, and times the start. */
    const startLinkedHand = async () => {
      const begun = Date.now()
      const started = await input.cell.startHand(brain, tlsUse.hand ? tls : undefined)
      const startMs = Date.now() - begun
      if (!started.hand) return { ...started, startMs: 0 }
      const link = await toxiproxy.link(`hand-${++handCount}`, started.hand.url, rtt(handLink!))
      return { ...started, hand: { ...started.hand, url: brain.reach(link.url) }, startMs }
    }
    // W2 starts a new hand for each run, so its first tool call meets a cold hand (#4).
    const handPerRun = input.workload === "w2" && input.cell.hand !== "own"
    let hand = await startLinkedHand()
    let stopHand = hand.stop
    cleanup.unshift(() => stopHand())
    const brainLink = await toxiproxy.link("client", brain.url, rtt(clientLink))
    const reached: Reached = { url: brainLink.url, auth: brain.auth, fetch: trustingFetch(tls) }
    const client = OpenCode.make({ baseUrl: reached.url, headers: { authorization: brain.auth }, fetch: reached.fetch })
    const events = await openEvents(client)
    cleanup.unshift(() => events.close())
    // W3 runs batches of sessions instead of single runs: 3 batches at each count, after the warm-up runs.
    const plan = input.workload === "w3" ? [...Array.from({ length: input.warmup }, () => 1), ...w3Sessions.flatMap((count) => Array.from({ length: w3Repeats }, () => count))] : undefined
    const total = plan ? plan.length : input.warmup + input.runs
    for (let run = 0; run < total; run++) {
      const warmup = run < input.warmup
      if (handPerRun && run > 0) {
        await stopHand()
        hand = await startLinkedHand()
        stopHand = hand.stop
      }
      const result = input.workload === "w4"
        ? await (async () => {
            const other = await startLinkedHand()
            try {
              return await runW4({ client, events, reached, brain, plant: plant!, hand, other, model: input.model, timeoutMs: input.timeoutMs })
            } finally {
              await other.stop()
            }
          })()
        : plan
        ? await runBatch({ client, events, brain: reached, footprint: brain.footprint, hand, model: input.model, sessions: plan[run]!, timeoutMs: input.timeoutMs })
        : await runOnce({ client, events, brain: reached, hand, modelUrl: model.url, workload: input.workload, model: input.model, timeoutMs: input.timeoutMs })
      const row: Row = {
        at: new Date().toISOString(),
        opencode: opencodeVersion,
        cell: input.cell.name,
        brain: input.cell.brain,
        hand: input.cell.hand,
        workload: input.workload,
        model: input.model,
        delay: input.delay,
        clientRttMs: rtt(clientLink),
        clientRttSource: clientLink.source,
        ...(handLink && { handRttMs: rtt(handLink), handRttSource: handLink.source }),
        tls: tlsUse,
        mcp: input.mcp,
        ...(handPerRun && { handStartMs: hand.startMs, coldStartModelledMs: modelledColdStartMs[input.cell.hand] ?? 0 }),
        kind: "measured",
        run: warmup ? run : run - input.warmup,
        warmup,
        ok: false,
        ...result,
        ...((input.cell.brain === "ecs" || input.cell.hand === "ecs") && { ecsTask }),
        ...(await brain.footprint().then(
          (footprint) => ({ brainRssMiB: Math.round(footprint.rssMiB), ...(footprint.isolateHeapMiB !== undefined && { brainHeapMiB: Math.round(footprint.isolateHeapMiB) }) }),
          () => ({}),
        )),
      }
      rows.push(row)
      await Bun.write(input.out, `${(await Bun.file(input.out).text().catch(() => ""))}${JSON.stringify(row)}\n`)
      if (!row.ok) console.error(`run ${row.run}: ${row.error}`)
    }
  } finally {
    for (const step of cleanup) await step()
  }
  return rows
}

if (import.meta.main) {
  const { values } = parseArgs({
    options: {
      cell: { type: "string", default: "mac+own" },
      workload: { type: "string", default: "w1" },
      runs: { type: "string", default: "100" },
      warmup: { type: "string", default: "5" },
      model: { type: "string", default: "scripted-0" },
      timeout: { type: "string", default: "120" },
      /** The folder for the JSONL file; test runs go elsewhere so report.ts does not read them. */
      out: { type: "string", default: "runs" },
      delay: { type: "string", default: "profile" },
      /** The probe MCP server: off for W1 and on for W2 unless set. W2 needs it for #7. */
      mcp: { type: "string" },
    },
  })
  const cell = cells[values.cell]
  if (!cell) throw new Error(`unknown cell ${values.cell}; known: ${Object.keys(cells).join(", ")}`)
  if (!["w1", "w2", "w3", "w4"].includes(values.workload)) throw new Error(`unknown workload ${values.workload}; known: w1, w2, w3, w4`)
  const folder = path.resolve(root, values.out)
  await mkdir(folder, { recursive: true })
  const out = `${folder}/${cell.name}-${values.workload}-${values.model}-${values.delay}${values.mcp === "on" && values.workload === "w1" ? "-mcp" : ""}-${new Date().toISOString().replace(/[:.]/g, "-")}.jsonl`
  if (values.delay !== "profile" && values.delay !== "zero") throw new Error(`unknown delay ${values.delay}; known: profile, zero`)
  const mcp = values.mcp === undefined ? values.workload === "w2" : values.mcp === "on"
  const rows = await runCell({ cell, workload: values.workload as Workload, runs: Number(values.runs), warmup: Number(values.warmup), model: values.model, delay: values.delay, mcp, out, timeoutMs: Number(values.timeout) * 1000 })
  const measured = rows.filter((row) => !row.warmup)
  console.log(`${out}\n${measured.filter((row) => row.ok).length} of ${measured.length} runs ok`)
}
