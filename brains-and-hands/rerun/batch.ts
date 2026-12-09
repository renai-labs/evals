// One batch of the rerun: N sessions started at once, each on its own brain process and hand (rerun.md 4.4, 4.5).
//
//   runner ── POST /bh/prepare {directory} ──▶ hand (or the brain, colocated): a fresh copy of the fixture
//          ── POST /bh/sessions ────────────▶ brain: a session on that hand, tagged for the driver's call log
//          ── POST /api/session/<id>/prompt ▶ brain: every prompt of the batch within 1 s
//          ── session.wait ────────────────▶ brain: until the turn ends, or 5 min (a failure)
//          ── GET /bh/timings, /bh/events, /bh/calls; POST /bh/check ──▶ times on the brain's clock, and whether the
//                                                                          tests pass now
//
// Every time in a row is on the brain's clock, so no shared clock is needed (timing.ts).

import { OpenCode } from "@opencode/client"
import { randomBytes } from "node:crypto"
import type { DriverCall } from "../driver.js"
import type { SessionEvent } from "../host.js"
import type { Timing } from "../timing.js"

/** A brain process as the runner reaches it. */
export type BrainProc = { machine: string; index: number; url: string; auth: string }

/** A hand process: `url` as the runner reaches it, `reach` as the brains reach it (the same unless a tunnel). */
export type HandProc = { machine: string; index: number; url: string; reach: string; token: string }

/** Where one session runs. Without `hand`, it works on the brain's own machine (colocated). */
export type Placement = { brain: BrainProc; hand?: HandProc; directory: string }

export const taskPrompt = "Run the tests. Find why one test fails, fix the code, and run the tests again. Stop when they pass."

/** One session's row (rerun.md 3: one JSONL row per session). Times are ms on the brain's clock. */
export type SessionRow = {
  kind: "session"
  session: number
  brain: string
  hand: string
  directory: string
  ok: boolean
  failure?: string
  /** A 429 from the gateway: the batch is void and runs again (4.6). */
  rateLimited?: boolean
  /** The tests pass after the session. Not a failure when false: it is the model's work, not the machine's. */
  fixed?: boolean
  tests?: string
  /** Runner clock: the prompt left. Spread across a batch shows the 1 s start rule (4.5). */
  sentAt: number
  promptIn?: number
  /** Prompt in → first token. */
  firstToken?: number
  /** The model's own time to first token on the first call: first chunk in − request out. */
  modelFirstToken?: number
  /** opencode's added time at the first token: firstToken − modelFirstToken (4.6). */
  added?: number
  /** Prompt in → the turn's end (4.6 "task time"). */
  task?: number
  toolCalls?: number
  toolNames?: string[]
  /** tool.called → tool.success or tool.failed, per call. */
  toolRoundTrips?: number[]
  modelCalls?: number
  /** The model's own time per call (first chunk − out), and its statuses other than 200. */
  modelFirstTokens?: number[]
  modelErrors?: number[]
  /** Hand calls before the turn's first model call (4.7). */
  handCallsBeforeModel?: number
  handCalls?: number
  /** Per hand call: response headers in − sent (connection, network and the hand's wait). */
  handHeadersMs?: number[]
}

const get = async <T>(url: string, auth: string) => {
  const response = await fetch(url, { headers: { authorization: auth }, signal: AbortSignal.timeout(30_000) })
  if (!response.ok) throw new Error(`GET ${url.replace(/\?.*/, "")} answered ${response.status}`)
  return (await response.json()) as T
}

const post = async (url: string, auth: string, body: object) => {
  const response = await fetch(url, { method: "POST", headers: { authorization: auth, "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(30_000) })
  if (!response.ok) throw new Error(`POST ${url.replace(/\?.*/, "")} answered ${response.status}: ${(await response.text()).slice(0, 300)}`)
  return response
}

/** A tool failure that comes from the link or the hand, not from the command: these count as failures (4.6). */
const linkError = /hand answered|closed the stream|fetch failed|ECONN|socket|connection|certificate|TLS|unable to connect|timed? ?out/i

const prepare = async (placement: Placement) =>
  placement.hand
    ? post(`${placement.hand.url}/bh/prepare`, `Bearer ${placement.hand.token}`, { directory: placement.directory })
    : post(`${placement.brain.url}/bh/prepare`, placement.brain.auth, { directory: placement.directory })

const check = async (placement: Placement) => {
  const response = placement.hand
    ? await post(`${placement.hand.url}/bh/check`, `Bearer ${placement.hand.token}`, { directory: placement.directory })
    : await post(`${placement.brain.url}/bh/check`, placement.brain.auth, { directory: placement.directory })
  return (await response.json()) as { code: number; summary: string }
}

const clients = new Map<string, ReturnType<typeof OpenCode.make>>()
const clientOf = (brain: BrainProc) => {
  const key = `${brain.url} ${brain.auth}`
  if (!clients.has(key)) clients.set(key, OpenCode.make({ baseUrl: brain.url, headers: { authorization: brain.auth } }))
  return clients.get(key)!
}

/** The row of one session from what its brain recorded. */
const rowOf = (input: { index: number; placement: Placement; sentAt: number; waitError?: string; timing: Timing; events: SessionEvent[]; driver: DriverCall[]; tests?: { code: number; summary: string } }): SessionRow => {
  const { timing, events } = input
  const first = events.find((event) => event.type === "session.step.first-token")
  const end = events.find((event) => event.type.startsWith("session.execution.") && event.type !== "session.execution.started")
  const succeeded = end?.type === "session.execution.succeeded"
  const called = new Map(events.filter((event) => event.type === "session.tool.called").map((event) => [event.id!, event.created]))
  const names = new Map(events.filter((event) => event.type === "session.tool.input.started").map((event) => [event.id!, event.tool ?? "?"]))
  const ended = events.filter((event) => event.type === "session.tool.success" || event.type === "session.tool.failed")
  const toolRoundTrips = ended.flatMap((event) => (called.has(event.id!) ? [event.created - called.get(event.id!)!] : []))
  const broken = ended.find((event) => event.type === "session.tool.failed" && linkError.test(event.error ?? ""))
  const calls = timing.calls ?? []
  const rateLimited = calls.some((call) => call.status === 429) || events.some((event) => event.type === "session.retry.scheduled" && /429|rate.?limit|overloaded/i.test(event.error ?? ""))
  const failure = input.waitError ?? (!end ? "the turn did not end" : !succeeded ? `${end.type}: ${end.error ?? ""}` : broken ? `tool failed on the link: ${broken.error}` : undefined)
  const modelFirstToken = timing.modelOut && timing.firstChunkIn ? timing.firstChunkIn - timing.modelOut : undefined
  const firstToken = first && timing.promptIn ? first.created - timing.promptIn : undefined
  return {
    kind: "session",
    session: input.index,
    brain: `${input.placement.brain.machine}/${input.placement.brain.index}`,
    hand: input.placement.hand ? `${input.placement.hand.machine}/${input.placement.hand.index}` : "own",
    directory: input.placement.directory,
    ok: !failure,
    ...(failure && { failure: failure.slice(0, 400) }),
    ...(rateLimited && { rateLimited }),
    ...(input.tests && { fixed: input.tests.code === 0, tests: input.tests.summary }),
    sentAt: input.sentAt,
    ...(timing.promptIn && { promptIn: timing.promptIn }),
    ...(firstToken !== undefined && { firstToken }),
    ...(modelFirstToken !== undefined && { modelFirstToken }),
    ...(firstToken !== undefined && modelFirstToken !== undefined && { added: firstToken - modelFirstToken }),
    ...(end && timing.promptIn && { task: end.created - timing.promptIn }),
    toolCalls: called.size,
    toolNames: [...called.keys()].map((id) => names.get(id) ?? "?"),
    toolRoundTrips,
    modelCalls: calls.length,
    modelFirstTokens: calls.flatMap((call) => (call.firstChunk ? [call.firstChunk - call.out] : [])),
    modelErrors: calls.flatMap((call) => (call.status && call.status !== 200 ? [call.status] : [])),
    ...(input.placement.hand && {
      handCalls: input.driver.length,
      handCallsBeforeModel: timing.modelOut ? input.driver.filter((call) => call.start < timing.modelOut!).length : undefined,
      handHeadersMs: input.driver.flatMap((call) => (call.headers ? [call.headers - call.start] : [])),
    }),
  }
}

/**
 * Runs one batch: one session per placement, all prompts sent within 1 s. Returns a row per session, the batch's
 * window on the runner's clock, and the raw records each brain kept, for the samples file.
 */
export const runBatch = async (input: { placements: Placement[]; model: { id: string; providerID: string }; timeoutMs: number; prompt?: string }) => {
  const model = input.model
  await Promise.all(input.placements.map(prepare))
  const sessions = await Promise.all(
    input.placements.map(async (placement, index) => {
      const tag = `bh-${randomBytes(5).toString("hex")}-${index}`
      const nonce = `bh-nonce-${randomBytes(6).toString("hex")}`
      const hand = placement.hand && { url: placement.hand.reach, token: placement.hand.token, tag }
      const response = await post(`${placement.brain.url}/bh/sessions`, placement.brain.auth, { title: `brains-hands rerun ${index}`, model, directory: placement.directory, ...(hand && { hand }) })
      const { id } = (await response.json()) as { id: string }
      return { index, placement, tag, nonce, id }
    }),
  )
  const started = Date.now()
  const signal = AbortSignal.timeout(input.timeoutMs)
  const waited = await Promise.all(
    sessions.map(async (session) => {
      const client = clientOf(session.placement.brain)
      const sentAt = Date.now()
      try {
        await client.session.prompt({ sessionID: session.id, text: `${input.prompt ?? taskPrompt}\n\n(run id: ${session.nonce})` }, { signal })
        await client.experimental.session.wait({ sessionID: session.id }, { signal })
        return { session, sentAt }
      } catch (error) {
        // A session still running at the timeout is stopped, so it does not load the next batch.
        await fetch(`${session.placement.brain.url}/api/session/${session.id}/abort`, { method: "POST", headers: { authorization: session.placement.brain.auth } }).catch(() => {})
        return { session, sentAt, waitError: signal.aborted ? `no end within ${input.timeoutMs / 1000} s` : String(error).slice(0, 300) }
      }
    }),
  )
  const ended = Date.now()
  const rows = await Promise.all(
    waited.map(async ({ session, sentAt, waitError }) => {
      const brain = session.placement.brain
      const [timing, events, driver, tests] = await Promise.all([
        get<Timing>(`${brain.url}/bh/timings?session=${encodeURIComponent(session.id)}&nonce=${session.nonce}`, brain.auth).catch(() => ({}) as Timing),
        get<SessionEvent[]>(`${brain.url}/bh/events?session=${encodeURIComponent(session.id)}`, brain.auth).catch(() => []),
        session.placement.hand ? get<DriverCall[]>(`${brain.url}/bh/calls?tag=${session.tag}`, brain.auth).catch(() => []) : Promise.resolve([]),
        check(session.placement).catch((error: unknown) => ({ code: -1, summary: `check failed: ${String(error).slice(0, 200)}` })),
      ])
      return { row: rowOf({ index: session.index, placement: session.placement, sentAt, waitError, timing, events, driver, tests }), raw: { session: session.index, id: session.id, tag: session.tag, timing, events, driver } }
    }),
  )
  return { started, ended, rows: rows.map((each) => each.row), raw: rows.map((each) => each.raw) }
}
