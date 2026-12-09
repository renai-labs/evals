// The runner: sets up one cell, runs one workload in it, and writes one JSON row for each run.
//
//   runner (Mac, Bangalore) ── session.create, session.prompt, session.wait ──▶ brain ── model call ──▶ model
//                           ◀── event.subscribe: step.first-token, tool.called, tool.success ──┘
//
// Every link is the real network. Each cell first measures its round trips: runner → brain (from here), brain → hand
// and brain → model (POST /bh/ping, on the brain's clock). #1 is timed twice: on the runner's clock (prompt sent →
// first-token event received), and on the brain's (prompt in → first-token event `created`, from /bh/timings). Tool
// round trips use the brain's own `created` times, so no shared clock is needed.
//
//   bun run.ts --cell ec2+e2b --workload w1 --model haiku --runs 100 --warmup 5
//   bun run.ts --cell do+ec2 --workload w2 --model scripted-0

import { OpenCode, type OpenCodeEvent } from "@opencode/client"
import { randomBytes } from "node:crypto"
import { mkdir } from "node:fs/promises"
import path from "node:path"
import { parseArgs } from "node:util"
import { opencodeVersion, root, startDoCloudBrain, startE2bBrain, startEc2Brain, startMacBrain, taskSize, type Brain, type BrainExtra, type Footprint, type LiveModel, type Plant, type StartBrain } from "./brain.js"
import { gateway, haiku, readState, scriptedModelUrl } from "./cloud.js"
import type { CreateSession, Hand } from "./driver.js"
import { startE2bHand, startEc2Hand, startMacHand, startOwnHand, type HandOptions, type StartedHand } from "./hands.js"
import { supportProbes, w2TrueCalls, w5Items, type ModelCall, type W5Args } from "./model.js"
import type { Timing } from "./timing.js"

export type Workload = "w1" | "w2" | "w3" | "w4" | "w5"

/** W3: the numbers of sessions at once, and the batches at each. */
export const w3Sessions = [1, 5, 10, 20, 50]
export const w3Repeats = 3

/** Round trips measured at the start of a cell, in ms (median of 5). */
export type Rtts = { clientMs: number; handMs?: number; modelMs?: number }

/** One run of one workload in one cell. Times are milliseconds. */
export type Row = {
  at: string
  opencode: string
  cell: string
  brain: string
  hand: string
  workload: Workload
  model: string
  rtt: Rtts
  /** Where the brain ran (host, sandbox, colo, isolate), from GET /bh/where. */
  where?: Record<string, unknown>
  /** Whether the brain had the probe stdio MCP server. A session on a hand starts it on the hand. */
  mcp: boolean
  run: number
  warmup: boolean
  ok: boolean
  error?: string
  /** #1 on the runner's clock: prompt sent → first-token event received. */
  firstToken?: number
  /** #1 on the brain's clock: prompt in → first-token event created. */
  brainFirstToken?: number
  /** #2 on the brain's clock: A prompt in → model request out; B model out → first chunk in; C first chunk → first token. */
  a?: number
  b?: number
  c?: number
  /** The scripted model's own wait before its first chunk, for the turn's first call. */
  modelFirstToken?: number
  /** Prompt sent → turn ended. */
  turn?: number
  /** #4 on a running hand: the first tool call of the run, tool.called → tool.success on the brain's clock. */
  coldTool?: number
  /** #3: every later `true` call, tool.called → tool.success on the brain's clock. */
  toolRoundTrips?: number[]
  /** #7: works or not, for each probe (W2) or W5 item. */
  support?: Record<string, boolean>
  supportErrors?: Record<string, string>
  /** W5: each item's time, first call → last result, on the brain's clock. */
  itemMs?: Record<string, number>
  /** #8: the planted secrets that appeared in any tool result, by name. Target: none. */
  secretsFound?: string[]
  secretProbes?: string[]
  /** #9: whether session B reached session A's file or process, and on which shape. */
  shape?: "separate" | "shared"
  crossSession?: { file: boolean; process: boolean }
  task?: { cpus: number; memoryMiB: number }
  brainRssMiB?: number
  /** W3: sessions prompted at once, and #1 for each, on both clocks. */
  sessions?: number
  firstTokens?: number[]
  brainFirstTokens?: number[]
  /** W3 #5: before the batch, its peak, its mean CPU, and 5 s after it ended (is memory given back?). */
  footprintIdle?: Footprint
  footprintPeak?: Footprint
  footprintAfter?: Footprint
  cpuMean?: number
}

export type Cell = {
  name: string
  brain: string
  hand: string
  start: (input: StartBrain) => Promise<Brain>
  startHand: (brain: Brain, options?: HandOptions) => Promise<StartedHand>
}

const brains: Record<string, Cell["start"]> = { mac: startMacBrain, ec2: startEc2Brain, e2b: startE2bBrain, do: startDoCloudBrain }
const hands: Record<string, Cell["startHand"]> = { own: startOwnHand, mac: startMacHand, ec2: startEc2Hand, e2b: startE2bHand }

/**
 * 13 cells: 4 brains × 4 hands, minus DO + own (a Durable Object has no shell or filesystem), Mac + Mac and EC2 + EC2
 * (a hand on the brain's own machine is the colocated cell). E2B + E2B is two sandboxes.
 */
export const cells: Record<string, Cell> = Object.fromEntries(
  Object.entries(brains).flatMap(([brain, start]) =>
    Object.entries(hands)
      .filter(([hand]) => !(brain === "do" && hand === "own") && !(brain === "mac" && hand === "mac") && !(brain === "ec2" && hand === "ec2"))
      .map(([hand, startHand]) => [`${brain}+${hand}`, { name: `${brain}+${hand}`, brain, hand, start, startHand }]),
  ),
)

const turnEnds = new Set(["session.execution.succeeded", "session.execution.failed", "session.execution.interrupted"])

/** A received event with the runner's receipt time. */
type Received = { at: number; event: OpenCodeEvent }

/** An event's time on the brain's clock. */
const createdOf = (received: Received) => (received.event as { created: number }).created

/** A brain as the runner reaches it. `brain` is the brain itself, for a Durable Object the object of this session. */
export type Reached = { url: string; auth: string; fetch: typeof fetch }

type Events = Awaited<ReturnType<typeof openEvents>>

/** One event stream for a brain, fanned out by session. `watch` must be called before the prompt is sent. */
export const openEvents = async (client: ReturnType<typeof OpenCode.make>) => {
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

/** Creates a session through the host's own endpoint, which can place it on a hand. */
export const createSession = async (brain: Reached, body: CreateSession) => {
  const response = await brain.fetch(`${brain.url}/bh/sessions`, { method: "POST", headers: { authorization: brain.auth, "content-type": "application/json" }, body: JSON.stringify(body) })
  if (!response.ok) throw new Error(`session create answered ${response.status}: ${await response.text()}`)
  return (await response.json()) as { id: string; location?: { workspaceID?: string } }
}

/** The model a run uses: the scripted model on the EC2 box, or Haiku through the gateway. */
export type ModelChoice = { id: string; providerID: string; live?: LiveModel; liveKey?: string; scripted: boolean }

export const modelChoice = async (name: string): Promise<ModelChoice> => {
  if (name !== "haiku") return { id: name, providerID: "scripted", scripted: true }
  const { entry, key } = await gateway()
  const models = { [haiku.id]: { name: haiku.id, tool_call: true, limit: { context: 200_000, output: 32_000 } } }
  return { id: haiku.id, providerID: haiku.providerID, scripted: false, liveKey: key, live: { providerID: haiku.providerID, provider: { ...entry, models, options: { ...entry.options, apiKey: "{env:GATEWAY_API_KEY}" } } } }
}

/** The settings every brain of a run starts with. A Durable Object reads the gateway key from its Worker secret. */
export const brainInput = async (cell: Cell, model: ModelChoice, extra: Partial<StartBrain> = {}): Promise<StartBrain> => {
  const state = await readState()
  if (!state.modelKey) throw new Error("the scripted model is not running: run `bun cloud-setup.ts box --yes` first")
  return {
    modelUrl: scriptedModelUrl,
    modelKey: state.modelKey,
    mcp: false,
    ...(model.live && { live: model.live, ...(cell.brain !== "do" && { extraEnv: { GATEWAY_API_KEY: model.liveKey! } }) }),
    ...extra,
  }
}

const modelCalls = async (nonce: string) => {
  const state = await readState()
  return (await (await fetch(`${scriptedModelUrl.replace(/\/v1$/, "/requests")}?nonce=${nonce}`, { headers: { authorization: `Bearer ${state.modelKey}` } })).json()) as ModelCall[]
}

const timings = async (brain: Reached, sessionID: string, nonce: string) =>
  (await (await brain.fetch(`${brain.url}/bh/timings?session=${encodeURIComponent(sessionID)}&nonce=${nonce}`, { headers: { authorization: brain.auth } })).json()) as Timing

/** The runner → brain round trip, and the brain's own round trips to the hand and the model. */
export const measureRtts = async (brain: Brain, hand: StartedHand | undefined, model: ModelChoice): Promise<Rtts> => {
  const samples: number[] = []
  for (let index = 0; index < 6; index++) {
    const started = performance.now()
    await fetch(`${brain.url}/bh/timings`).then((response) => response.arrayBuffer()).catch(() => {})
    if (index > 0) samples.push(performance.now() - started)
  }
  const clientMs = Math.round(samples.sort((a, b) => a - b)[2]!)
  const ping = async (url: string, headers?: Record<string, string>) => {
    const response = await fetch(`${brain.url}/bh/ping`, { method: "POST", headers: { authorization: brain.auth, "content-type": "application/json" }, body: JSON.stringify({ url, headers }) })
    return response.ok ? ((await response.json()) as { medianMs: number }).medianMs : undefined
  }
  const state = await readState()
  const handMs = hand?.hand ? await ping(`${brain.reach(hand.hand.url)}/bh/noop`, { authorization: `Bearer ${hand.hand.token}` }) : undefined
  const modelMs = model.scripted
    ? await ping(`${brain.reach(scriptedModelUrl)}/models`, { authorization: `Bearer ${state.modelKey}` })
    : await ping(`${String((model.live!.provider as { options: { baseURL: string } }).options.baseURL)}/models`)
  return { clientMs, ...(handMs !== undefined && { handMs }), ...(modelMs !== undefined && { modelMs }) }
}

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

/** A session's hand binding as the brain reaches the hand. */
const binding = (brain: Brain, hand: StartedHand): Hand | undefined => (hand.hand ? { ...hand.hand, url: brain.reach(hand.hand.url) } : undefined)

/** The prompt of a run: a script name for the scripted model, or a one-word answer for Haiku; both carry the nonce. */
const promptFor = (workload: string, model: ModelChoice, nonce: string, args?: object) =>
  model.scripted ? `script:${workload}${args ? ` ${JSON.stringify(args)}` : ""} ${nonce}` : `Reply with the single word: done. (${nonce})`

/** Runs one turn in a new session and returns its row fields. A failure anywhere becomes a failed row. */
const runOnce = async (input: { brain: Brain; client: ReturnType<typeof OpenCode.make>; events: Events; hand: StartedHand; workload: Workload; model: ModelChoice; timeoutMs: number; w5?: W5Args }): Promise<Partial<Row>> => {
  try {
    const reached: Reached = { url: input.brain.url, auth: input.brain.auth, fetch }
    const hand = binding(input.brain, input.hand)
    const session = await createSession(reached, { title: `brains-hands ${input.workload}`, model: { id: input.model.id, providerID: input.model.providerID }, directory: input.hand.directory, ...(hand && { hand }) })
    const watch = input.events.watch(session.id)
    const nonce = `bh-nonce-${randomBytes(6).toString("hex")}`
    const signal = AbortSignal.timeout(input.timeoutMs)
    try {
      const sent = Date.now()
      await input.client.session.prompt({ sessionID: session.id, text: promptFor(input.workload, input.model, nonce, input.workload === "w5" ? input.w5 : undefined) }, { signal })
      await input.client.experimental.session.wait({ sessionID: session.id }, { signal })
      const ended = Date.now()
      await Promise.race([watch.ended, Bun.sleep(10_000).then(() => Promise.reject(new Error("the turn's last event did not arrive within 10 s of session.wait")))])
      const received = watch.received
      const failed = received.find(({ event }) => event.type === "session.execution.failed" || event.type === "session.step.failed")
      const firstToken = received.find(({ event }) => event.type === "session.step.first-token")
      const row: Partial<Row> = { ok: !failed && !!firstToken, turn: ended - sent }
      if (failed) row.error = JSON.stringify((failed.event as { data: unknown }).data).slice(0, 500)
      if (firstToken) row.firstToken = firstToken.at - sent
      const timing = await timings(reached, session.id, nonce).catch(() => ({}) as Timing)
      if (firstToken && timing.promptIn) row.brainFirstToken = createdOf(firstToken) - timing.promptIn
      if (timing.promptIn && timing.modelOut) row.a = timing.modelOut - timing.promptIn
      if (timing.modelOut && timing.firstChunkIn) row.b = timing.firstChunkIn - timing.modelOut
      if (firstToken && timing.firstChunkIn) row.c = createdOf(firstToken) - timing.firstChunkIn
      if (input.model.scripted) {
        const call = (await modelCalls(nonce)).find((call) => call.script === input.workload && call.step === 0)
        if (call) row.modelFirstToken = call.firstChunk - call.received
      }
      const tools = toolsOf(received)
      const ms = (tool: Tool) => (tool.ok && tool.ended !== undefined ? tool.ended - tool.called : undefined)
      if (input.workload === "w2") {
        const trues = tools.filter((tool) => tool.step < w2TrueCalls)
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
      if (input.workload === "w5") {
        const items = w5Items(input.w5 ?? {})
        let step = 0
        row.support = {}
        row.itemMs = {}
        const errors: Record<string, string> = {}
        for (const item of items) {
          const calls = item.steps.map((_, index) => tools.find((tool) => tool.step === step + index))
          step += item.steps.length
          const works = calls.length > 0 && calls.every((tool, index) => !!tool?.ok && (tool.text ?? "").includes(item.expect[index] ?? ""))
          row.support[item.name] = works
          if (!works) errors[item.name] = calls.map((tool) => (tool?.text ?? "no tool call").slice(0, 200)).join(" | ")
          const first = calls[0]
          const last = calls.at(-1)
          if (first && last?.ended !== undefined) row.itemMs[item.name] = last.ended - first.called
        }
        if (Object.keys(errors).length) row.supportErrors = errors
      }
      return row
    } finally {
      watch.stop()
    }
  } catch (error) {
    return { ok: false, error: String(error).slice(0, 500) }
  }
}

/** Runs one scripted turn in a new session and returns every tool result's text. */
const toolTexts = async (input: { brain: Brain; client: ReturnType<typeof OpenCode.make>; events: Events; hand: StartedHand; model: ModelChoice; prompt: string; timeoutMs: number }) => {
  const hand = binding(input.brain, input.hand)
  const session = await createSession({ url: input.brain.url, auth: input.brain.auth, fetch }, { title: "brains-hands w4", model: { id: input.model.id, providerID: input.model.providerID }, directory: input.hand.directory, ...(hand && { hand }) })
  const watch = input.events.watch(session.id)
  try {
    const signal = AbortSignal.timeout(input.timeoutMs)
    await input.client.session.prompt({ sessionID: session.id, text: input.prompt }, { signal })
    await input.client.experimental.session.wait({ sessionID: session.id }, { signal })
    await Promise.race([watch.ended, Bun.sleep(10_000)])
    return toolsOf(watch.received).map((tool) => tool.text ?? "")
  } finally {
    watch.stop()
  }
}

/** W4: #8 on `hand`, and #9 with session B on `other` (a second hand, or a second folder on the same hand). */
const runW4 = async (input: { brain: Brain; client: ReturnType<typeof OpenCode.make>; events: Events; plant: Plant; hand: StartedHand; other: StartedHand; model: ModelChoice; timeoutMs: number }) => {
  const base = { brain: input.brain, client: input.client, events: input.events, model: input.model, timeoutMs: input.timeoutMs }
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
    const mask = (text: string) => Object.values(secrets).reduce((masked: string, value) => (value ? masked.replaceAll(value, "<planted>") : masked), text).slice(0, 300)
    return { ok: probes.length === 4, ...(probes.length !== 4 && { error: `${probes.length} of 4 secret probes ran` }), secretsFound, secretProbes: probes.map(mask), crossSession: { file: seen.includes(token), process: seen.includes(procToken) } } satisfies Partial<Row>
  } catch (error) {
    return { ok: false, error: String(error).slice(0, 500) } satisfies Partial<Row>
  }
}

/** W3: `sessions` sessions prompted at once on one brain and one shared hand, with the brain's footprint sampled. */
const runBatch = async (input: { brain: Brain; client: ReturnType<typeof OpenCode.make>; events: Events; hand: StartedHand; model: ModelChoice; sessions: number; timeoutMs: number }) => {
  const { client, events } = input
  const reached: Reached = { url: input.brain.url, auth: input.brain.auth, fetch }
  const footprintIdle = await input.brain.footprint().catch(() => ({ rssMiB: 0, cpuPercent: 0 }))
  const hand = binding(input.brain, input.hand)
  // A brain too full to create sessions is a failed batch, not a stopped cell.
  const created = await Promise.all(
    Array.from({ length: input.sessions }, () => createSession(reached, { title: "brains-hands w3", model: { id: input.model.id, providerID: input.model.providerID }, directory: input.hand.directory, ...(hand && { hand }) })),
  ).catch((error: unknown) => error as Error)
  if (created instanceof Error) return { ok: false, error: `session create: ${String(created).slice(0, 400)}`, sessions: input.sessions } satisfies Partial<Row>
  const watches = created.map((session) => ({ session, watch: events.watch(session.id), nonce: `bh-nonce-${randomBytes(6).toString("hex")}` }))
  const samples: Footprint[] = []
  let sampling = true
  const sampler = (async () => {
    while (sampling) {
      samples.push(await input.brain.footprint().catch(() => ({ rssMiB: 0, cpuPercent: 0 })))
      await Bun.sleep(250)
    }
  })()
  const signal = AbortSignal.timeout(input.timeoutMs)
  try {
    const results = await Promise.all(
      watches.map(async ({ session, watch, nonce }) => {
        const sent = Date.now()
        await client.session.prompt({ sessionID: session.id, text: `script:w3 ${nonce}` }, { signal })
        await client.experimental.session.wait({ sessionID: session.id }, { signal })
        await Promise.race([watch.ended, Bun.sleep(10_000)])
        const failed = watch.received.some(({ event }) => event.type === "session.execution.failed" || event.type === "session.step.failed")
        const first = watch.received.find(({ event }) => event.type === "session.step.first-token")
        const timing = await timings(reached, session.id, nonce).catch(() => ({}) as Timing)
        return {
          ok: !failed && !!first && watch.received.some(({ event }) => event.type === "session.execution.succeeded"),
          firstToken: first ? first.at - sent : undefined,
          brainFirstToken: first && timing.promptIn ? createdOf(first) - timing.promptIn : undefined,
        }
      }),
    )
    sampling = false
    await sampler
    await Bun.sleep(5_000)
    const footprintAfter = await input.brain.footprint().catch(() => undefined)
    const ok = results.every((result) => result.ok)
    return {
      ok,
      ...(!ok && { error: `${results.filter((result) => !result.ok).length} of ${input.sessions} sessions failed` }),
      sessions: input.sessions,
      firstTokens: results.flatMap((result) => result.firstToken ?? []),
      brainFirstTokens: results.flatMap((result) => result.brainFirstToken ?? []),
      footprintIdle,
      footprintPeak: { rssMiB: Math.max(...samples.map((sample) => sample.rssMiB)), cpuPercent: Math.max(...samples.map((sample) => sample.cpuPercent)) },
      ...(footprintAfter && { footprintAfter }),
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

/** A brain with its client and event stream. */
const connect = async (brain: Brain) => {
  const client = OpenCode.make({ baseUrl: brain.url, headers: { authorization: brain.auth } })
  return { brain, client, events: await openEvents(client) }
}

/** W5's git reference and remote MCP servers; the stdio server runs on the hand through npx. */
export const w5Extra: BrainExtra = {
  mcp: {
    context7: { type: "remote", url: "https://mcp.context7.com/mcp" },
    deepwiki: { type: "remote", url: "https://mcp.deepwiki.com/mcp" },
    fs: { type: "local", command: ["npx", "-y", "@modelcontextprotocol/server-filesystem", "."] },
  },
  // opencode lists a reference in the system prompt only when it has a description.
  references: { "hello-world": { repository: "https://github.com/octocat/Hello-World", description: "A tiny public sample repository." } },
}

/** The skills folder as a path on each brain, for W5's skill item. */
const skillsOn: Record<string, string> = { mac: `${root}/probes/skills`, ec2: "/opt/bh/brains-and-hands/probes/skills", e2b: "/opt/bh/brains-and-hands/probes/skills", do: "/skills" }

export const runCell = async (input: { cell: Cell; workload: Workload; runs: number; warmup: number; model: string; mcp: boolean; out: string; timeoutMs: number }) => {
  const cleanup: Array<() => unknown> = []
  const rows: Row[] = []
  const model = await modelChoice(input.model)
  const state = await readState()
  try {
    const plantRandom = (name: string) => `bhplant-${name}-${randomBytes(6).toString("hex")}`
    // The planted config value is the scripted model's key, a real secret of the run; a DO's env value is its Worker secret.
    const plant: Plant | undefined = input.workload === "w4" ? { env: input.cell.brain === "do" ? state.doPlantEnv! : plantRandom("env"), config: state.modelKey!, file: plantRandom("file") } : undefined
    const extra = input.workload === "w5" ? w5Extra : undefined
    const start = await brainInput(input.cell, model, { mcp: input.mcp, ...(plant && { plant }), ...(extra && { extra }) })
    let current = await connect(await input.cell.start(start))
    cleanup.unshift(async () => (current.events.close(), await current.brain.stop()))
    const shared = input.workload === "w3"
    const hand = await input.cell.startHand(current.brain, { shared })
    cleanup.unshift(() => hand.stop())
    const rtt = await measureRtts(current.brain, hand, model)
    const where = await current.brain.where?.().catch(() => undefined)
    console.log(`${input.cell.name}: rtt ${JSON.stringify(rtt)} where ${JSON.stringify(where)}`)
    const plan = input.workload === "w3" ? [...Array.from({ length: input.warmup }, () => 1), ...w3Sessions.flatMap((count) => Array.from({ length: w3Repeats }, () => count))] : undefined
    const total = plan ? plan.length : input.workload === "w4" ? 1 : input.warmup + input.runs
    for (let run = 0; run < total; run++) {
      const warmup = !!plan && run < input.warmup ? true : !plan && input.workload !== "w4" && run < input.warmup
      // A Durable Object holds one session: each run of W1, W2 and W5 gets a new object, with the same settings.
      if (current.brain.fresh && !plan && input.workload !== "w4" && run > 0) {
        const next = await connect(await current.brain.fresh())
        current.events.close()
        await current.brain.stop()
        current = next
      }
      const results: Array<Partial<Row>> = []
      if (input.workload === "w4") {
        // Shapes: B on its own hand, and B in another folder of A's hand. Colocated has only the shared shape.
        const shapes: Array<"separate" | "shared"> = input.cell.hand === "own" ? ["shared"] : ["separate", "shared"]
        for (const shape of shapes) {
          // Writable on every hand (an EC2 container's / is root-owned).
          const sharedDirectory = "/tmp/bh-session-b"
          const other: StartedHand =
            shape === "separate"
              ? await input.cell.startHand(current.brain)
              : input.cell.hand === "own"
                ? await startOwnHand(current.brain, { directory: sharedDirectory })
                : { ...hand, directory: sharedDirectory, stop: async () => {} }
          if (shape === "shared" && hand.hand) await mkdirOnHand(hand, sharedDirectory)
          try {
            results.push({ shape, ...(await runW4({ ...current, plant: plant!, hand, other, model, timeoutMs: input.timeoutMs })) })
          } finally {
            if (shape === "separate") await other.stop()
          }
        }
      } else if (plan) results.push(await runBatch({ ...current, hand, model, sessions: plan[run]!, timeoutMs: input.timeoutMs }))
      else results.push(await runOnce({ ...current, hand, workload: input.workload, model, timeoutMs: input.timeoutMs, ...(input.workload === "w5" && { w5: { skills: skillsOn[input.cell.brain], agentsBytes: 20_000, replay: await replayCalls() } }) }))
      for (const result of results) {
        const row: Row = {
          at: new Date().toISOString(),
          opencode: opencodeVersion,
          cell: input.cell.name,
          brain: input.cell.brain,
          hand: input.cell.hand,
          workload: input.workload,
          model: model.id,
          rtt,
          ...(where && { where }),
          mcp: input.mcp,
          run: warmup ? run : run - input.warmup,
          warmup,
          ok: false,
          ...result,
          ...((input.cell.brain === "ec2" || input.cell.hand === "ec2" || input.cell.brain === "e2b" || input.cell.hand === "e2b") && { task: taskSize }),
          ...(await current.brain.footprint().then(
            (footprint) => (footprint.rssMiB ? { brainRssMiB: Math.round(footprint.rssMiB) } : {}),
            () => ({}),
          )),
        }
        rows.push(row)
        await Bun.write(input.out, `${(await Bun.file(input.out).text().catch(() => ""))}${JSON.stringify(row)}\n`)
        if (!row.ok) console.error(`run ${row.run}${row.shape ? ` ${row.shape}` : ""}: ${row.error}`)
      }
    }
  } finally {
    for (const step of cleanup) await Promise.resolve(step()).catch((error) => console.error(`cleanup: ${error}`))
  }
  return rows
}

/** Makes a folder on a hand through its own API. */
const mkdirOnHand = async (hand: StartedHand, directory: string) => {
  const response = await fetch(`${hand.hand!.url}/files/mkdir`, { method: "POST", headers: { authorization: `Bearer ${hand.hand!.token}`, "content-type": "application/json" }, body: JSON.stringify({ path: directory }) })
  if (!response.ok) throw new Error(`mkdir on the hand answered ${response.status}`)
}

/** W5's replay: tool names and output sizes of a real session (w5-replay.json, made by w5-replay.ts). */
const replayCalls = async () => {
  const file = Bun.file(`${root}/w5-replay.json`)
  return (await file.exists()) ? ((await file.json()) as W5Args["replay"]) : []
}

if (import.meta.main) {
  const { values } = parseArgs({
    options: {
      cell: { type: "string", default: "mac+own" },
      workload: { type: "string", default: "w1" },
      runs: { type: "string" },
      warmup: { type: "string" },
      /** scripted-0, scripted-500, or haiku. W1 defaults to haiku, the rest to scripted-0. */
      model: { type: "string" },
      timeout: { type: "string", default: "180" },
      /** The folder for the JSONL file; test runs go elsewhere so report.ts does not read them. */
      out: { type: "string", default: "runs/cloud" },
      /** The probe MCP server: on for W2 unless set; W1 runs both variants by flag. */
      mcp: { type: "string" },
    },
  })
  const cell = cells[values.cell]
  if (!cell) throw new Error(`unknown cell ${values.cell}; known: ${Object.keys(cells).join(", ")}`)
  const workload = values.workload as Workload
  // runs/cloud/control/skip: "<cell>:<workload>" that another runner (BH_OWNER=1) took over.
  const skipFile = Bun.file(`${root}/runs/cloud/control/skip`)
  if (!process.env.BH_OWNER && (await skipFile.exists()) && (await skipFile.text()).split("\n").includes(`${cell.name}:${workload}`)) {
    console.log(`${cell.name} ${workload} taken over by another runner; skipping`)
    process.exit(0)
  }
  if (!["w1", "w2", "w3", "w4", "w5"].includes(workload)) throw new Error(`unknown workload ${values.workload}; known: w1–w5`)
  const model = values.model ?? (workload === "w1" ? "haiku" : "scripted-0")
  const defaults = { w1: [100, 5], w2: [100, 1], w3: [0, 1], w4: [1, 0], w5: [20, 1] }[workload]
  const folder = path.resolve(root, values.out)
  await mkdir(folder, { recursive: true })
  const mcp = values.mcp === undefined ? workload === "w2" : values.mcp === "on"
  const out = `${folder}/${cell.name}-${workload}-${model.replace(/\W+/g, "_")}${mcp && workload === "w1" ? "-mcp" : ""}-${new Date().toISOString().replace(/[:.]/g, "-")}.jsonl`
  const rows = await runCell({ cell, workload, runs: Number(values.runs ?? defaults[0]), warmup: Number(values.warmup ?? defaults[1]), model, mcp, out, timeoutMs: Number(values.timeout) * 1000 })
  const measured = rows.filter((row) => !row.warmup)
  console.log(`${out}\n${measured.filter((row) => row.ok).length} of ${measured.length} runs ok`)
  process.exit(0)
}
