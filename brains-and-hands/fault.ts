// The fault tests (README section 4B): a real two-turn task on a live model, with a fault while step 5 runs.
//
//   turn 1   steps 1–4: git init, sum.ts, sum.test.ts, README.md          → end of turn: the F1 fix saves the workspace
//   turn 2   step 5 `sleep 8 && bun test`  ← the fault, while this runs
//            steps 6–10: mul.ts, a test for it, bun test, git commit, DONE
//
// The runner watches the session over plain HTTP (message list, active sessions), which survives a brain restart, and
// checks the final state on the hand. Each run writes one JSON row to runs/.
//
//   bun fault.ts --cell mac+ecs --fault F1 --mode native --runs 3 [--model seat/openai/gpt-5.6-luna]
//   bun fault.ts --all --runs 3                       every fault and mode that applies, in every local cell
//
// Faults: F1 hand killed, F2 brain crash, F3 brain clean restart, F4 brain machine lost, F5-5s and F5-60s brain ↔ hand
// link down, F6 client ↔ brain link down. Modes: native, fix.

import { OpenCode } from "@opencode/client"
import { SQL } from "bun"
import { randomBytes } from "node:crypto"
import { mkdir } from "node:fs/promises"
import path from "node:path"
import { parseArgs } from "node:util"
import { opencodeVersion, root, type Brain, type LiveModel } from "./brain.js"
import type { Hand } from "./driver.js"
import type { StartedHand } from "./hands.js"
import type { Replay } from "./host.js"
import { startModel } from "./model.js"
import { clientDelay, handDelay, startToxiproxy } from "./net.js"
import { cells, createSession, type Cell, type Reached } from "./run.js"
import { testTls, trustingFetch } from "./tls.js"

export const faults = ["F1", "F2", "F3", "F4", "F5-5s", "F5-60s", "F6"] as const
export type Fault = (typeof faults)[number]
export type Mode = "native" | "fix"

/** Whether a fault applies to a cell, and whether it has a fix mode there (README section 4B). */
export const applies = (cell: Cell, fault: Fault, mode: Mode) => {
  const ownHand = cell.hand === "own"
  if ((fault === "F1" || fault.startsWith("F5")) && ownHand) return false
  // A laptop does not lose its disk; a Durable Object keeps its storage, so it has no F4 fix to add.
  if (fault === "F4") return cell.brain === "ecs" || (cell.brain.startsWith("do-") && mode === "native")
  if ((fault === "F2" || fault === "F3") && mode === "fix") return false
  return true
}

const turn1 = `Work in the current directory. Do these steps in order, one tool call for each step, and do not combine steps:
1. Run \`git init -q\`.
2. Write \`sum.ts\` that exports \`function add(a: number, b: number): number\`.
3. Write \`sum.test.ts\` that imports \`add\` from "./sum" and tests \`add(2, 3) === 5\` with "bun:test".
4. Write \`README.md\` with one line that describes the project.
Then reply DONE.`

const turn2 = `Continue in the same directory, one tool call for each step, in order:
5. Run \`sleep 8 && bun test\`.
6. Write \`mul.ts\` that exports \`function mul(a: number, b: number): number\`.
7. Add a test for \`mul(2, 3) === 6\` to \`sum.test.ts\` with the edit tool.
8. Run \`bun test\`.
9. Run \`git add -A && git -c user.name=bh -c user.email=bh@example.com commit -qm init\`.
10. Reply DONE.`

const nudge = "The previous turn was interrupted. Look at the current state of the directory and finish steps 5 to 10 that are not done yet."

/** The final state the task must leave on the hand, as shell checks. */
const checks: Array<[string, string]> = [
  ["git repo", "test -d .git"],
  ["sum.ts", "test -f sum.ts"],
  ["sum.test.ts", "test -f sum.test.ts"],
  ["README.md", "test -f README.md"],
  ["mul.ts", "test -f mul.ts"],
  ["mul test", "grep -q mul sum.test.ts"],
  ["commit", "git log --oneline -1"],
  ["tests pass", "bun test"],
]

export type FaultRow = {
  at: string
  opencode: string
  cell: string
  brain: string
  hand: string
  fault: Fault
  mode: Mode
  model: string
  run: number
  ok: boolean
  error?: string
  /** continues by itself / continues after a new message / continues, but work was lost or repeated / session lost */
  outcome?: string
  /** Fault → the first tool call after it that succeeded. */
  recoverySeconds?: number
  /** Tool calls after the fault that redid a completed call made before it (same tool, same file name or command). */
  stepsRepeated?: number
  /** Final checks that failed. */
  stepsLost?: number
  failedChecks?: string[]
  nudged?: boolean
  nudgeError?: string
  toolCallsAfterFault?: number
  endState?: string
  /** F6: durable events the client never saw, out of all of the session's events. */
  clientMissedEvents?: number
  clientEvents?: number
  /** F4 fix: the events in Postgres when the machine went, and the fix's parts. */
  copiedEvents?: number
  fixParts?: string
  totalSeconds?: number
}

type ToolPart = { id: string; name: string; state: { status: string; input: Record<string, unknown> }; time: { created: number; ran?: number; completed?: number } }

/** The key of a tool call that makes a step: its tool and its path or command. */
const stepKey = (part: ToolPart) => {
  const target = part.state.input.path ?? part.state.input.filePath
  // A path counts by its file name: the model may write `sum.ts` once relative and once absolute.
  if (typeof target === "string") return `${part.name}:${path.basename(target)}`
  return `${part.name}:${String(part.state.input.command ?? JSON.stringify(part.state.input)).trim()}`
}

/** Runs a shell command on a hand through its own API, with its token. */
const handExec = async (hand: Hand, fetcher: typeof fetch, command: string, cwd: string) => {
  const response = await fetcher(`${hand.url}/process`, {
    method: "POST",
    headers: { authorization: `Bearer ${hand.token}`, "content-type": "application/json" },
    body: JSON.stringify({ command: "sh", args: ["-c", command], cwd }),
  })
  let output = ""
  let code = -1
  for (const line of (await response.text()).split("\n").filter(Boolean)) {
    const parsed = JSON.parse(line) as { type: string; data?: string; code?: number | null }
    if (parsed.type === "stdout" || parsed.type === "stderr") output += Buffer.from(parsed.data!, "base64").toString()
    if (parsed.type === "exit") code = parsed.code ?? -1
  }
  return { code, output }
}

/**
 * The live model's provider entry from the providers file, with the model added and its key replaced by
 * {env:GATEWAY_API_KEY}. The gateway serves Claude subscription models only to Claude Code and its own models were
 * down, so the fault tests use the OpenAI models it serves: GPT-5.6 Luna in place of Haiku, GPT-6 Astra as the check.
 */
const liveModel = async (providers: string, providerID: string, model: string): Promise<{ live: LiveModel; key: string }> => {
  const config = (await Bun.file(providers).json()) as { provider: Record<string, { options: { apiKey: string } & Record<string, unknown>; models?: Record<string, unknown> } & Record<string, unknown>> }
  const entry = config.provider[providerID]
  if (!entry) throw new Error(`${providers} has no "${providerID}" provider`)
  const models = { ...entry.models, [model]: { name: model, tool_call: true, limit: { context: 200_000, output: 32_000 } } }
  return { live: { providerID, provider: { ...entry, models, options: { ...entry.options, apiKey: "{env:GATEWAY_API_KEY}" } } }, key: entry.options.apiKey }
}

/** A local Postgres for the F4 fix, in a labelled container. */
const startPostgres = async () => {
  const password = randomBytes(16).toString("hex")
  const run = await Bun.$`docker run --detach --rm --label experiment=brains-hands --env POSTGRES_PASSWORD=${password} --publish 127.0.0.1::5432 postgres:17-alpine`.text()
  const container = run.trim()
  const port = (await Bun.$`docker port ${container} 5432/tcp`.text()).trim().split("\n")[0]!.split(":").at(-1)
  const sql = new SQL(`postgres://postgres:${password}@127.0.0.1:${port}/postgres`)
  for (let attempt = 0; ; attempt++) {
    try {
      await sql`select 1`
      break
    } catch (error) {
      if (attempt > 100) throw error
      await Bun.sleep(300)
    }
  }
  await sql`create table if not exists event (aggregate_id text not null, seq integer not null, payload jsonb not null, primary key (aggregate_id, seq))`
  await sql`create table if not exists instruction_blob (hash text primary key, value jsonb not null)`
  return { sql, stop: async () => (await sql.close(), void (await Bun.$`docker rm --force ${container}`.quiet().nothrow())) }
}

const sleep = (ms: number) => Bun.sleep(ms)

export const runFault = async (input: { cell: Cell; fault: Fault; mode: Mode; model: string; providerID: string; run: number; providers: string }): Promise<FaultRow> => {
  const started = Date.now()
  const base = { at: new Date().toISOString(), opencode: opencodeVersion, cell: input.cell.name, brain: input.cell.brain, hand: input.cell.hand, fault: input.fault, mode: input.mode, model: input.model, run: input.run }
  const cleanup: Array<() => unknown> = []
  const fix = input.mode === "fix"
  try {
    const clientLink = clientDelay[input.cell.brain]!
    const handLink = input.cell.hand === "own" ? undefined : handDelay[input.cell.name]!
    const tlsUse = { client: clientLink.kind !== "same machine", hand: !!handLink && handLink.kind !== "same machine" && !input.cell.brain.startsWith("do-") }
    const tls = await testTls()
    const { live, key } = await liveModel(input.providers, input.providerID, input.model)
    const model = startModel()
    cleanup.unshift(() => model.stop())
    const toxiproxy = await startToxiproxy()
    cleanup.unshift(() => toxiproxy.stop())
    const brain: Brain = await input.cell.start({ modelUrl: model.url, mcp: false, live, extraEnv: { GATEWAY_API_KEY: key }, ...(tlsUse.client && { tls }) })
    cleanup.unshift(() => brain.stop())
    const hand: StartedHand = await input.cell.startHand(brain, tlsUse.hand ? tls : undefined, fix && input.fault.startsWith("F5") ? { keepOrphansMs: 120_000 } : {})
    cleanup.unshift(() => hand.stop())
    const brainLink = await toxiproxy.link("client", brain.url, clientLink.rttMs)
    const handProxy = hand.hand ? await toxiproxy.link("hand", hand.hand.url, handLink!.rttMs) : undefined
    const fetcher = trustingFetch(tls)
    const reached: Reached = { url: brainLink.url, auth: brain.auth, fetch: fetcher }
    const client = OpenCode.make({ baseUrl: reached.url, headers: { authorization: brain.auth }, fetch: fetcher })
    // The brain reaches the hand through its delayed link; the runner checks the hand through the same link.
    const bound: Hand | undefined = hand.hand && handProxy ? { url: brain.reach(handProxy.url), token: hand.hand.token, ...(fix && input.fault.startsWith("F5") && { retry: true }) } : undefined
    const runnerHand: Hand | undefined = hand.hand && handProxy ? { url: handProxy.url, token: hand.hand.token } : undefined
    const session = (await createSession(reached, { title: `brains-hands ${input.fault}`, model: { id: input.model, providerID: live.providerID }, directory: hand.directory, ...(bound && { hand: bound }) })) as { id: string; location?: { workspaceID?: string } }

    // F4 fix: copy the session's events to Postgres while it runs.
    let copied = 0
    const postgres = input.fault === "F4" && fix ? await startPostgres() : undefined
    if (postgres) {
      cleanup.unshift(() => postgres.stop())
      const abort = new AbortController()
      cleanup.unshift(() => abort.abort())
      void (async () => {
        for await (const item of client.experimental.session.log({ sessionID: session.id, follow: true }, { signal: abort.signal })) {
          if (item.type === "log.synced" || !("durable" in item)) continue
          // Instructions are blobs outside the log; copy the ones this event names before the event itself.
          if (item.type === "session.instructions.updated") {
            const hashes = Object.values((item.data as { delta: Record<string, string> }).delta).filter((hash) => hash !== "removed")
            const query = hashes.map((hash) => `hash=${hash}`).join("&")
            const blobs = (await (await fetcher(`${reached.url}/bh/instruction-blobs?${query}`, { headers: { authorization: brain.auth } })).json()) as Record<string, unknown>
            for (const [hash, value] of Object.entries(blobs)) await postgres.sql`insert into instruction_blob ${postgres.sql({ hash, value })} on conflict do nothing`
          }
          await postgres.sql`insert into event ${postgres.sql({ aggregate_id: item.durable.aggregateID, seq: item.durable.seq, payload: item })} on conflict do nothing`
          copied++
        }
      })().catch(() => {})
    }

    // F6: the client's own event view. Native: it re-subscribes after a drop. Fix: it also catches up from the log.
    const seen = new Set<string>()
    let lastSeq = -1
    if (input.fault === "F6") {
      const abort = new AbortController()
      cleanup.unshift(() => abort.abort())
      void (async () => {
        while (!abort.signal.aborted) {
          try {
            if (fix && lastSeq >= 0)
              for await (const item of client.experimental.session.log({ sessionID: session.id, after: lastSeq, follow: false }, { signal: abort.signal })) {
                if (item.type === "log.synced" || !("durable" in item)) continue
                seen.add(item.id)
                lastSeq = Math.max(lastSeq, item.durable.seq)
              }
            const response = await fetcher(`${reached.url}/api/event`, { headers: { authorization: brain.auth }, signal: abort.signal })
            const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader()
            let buffer = ""
            for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
              buffer += chunk.value
              const lines = buffer.split("\n")
              buffer = lines.pop() ?? ""
              for (const line of lines) {
                if (!line.startsWith("data:")) continue
                const event = JSON.parse(line.slice(5)) as { id?: string; durable?: { seq: number; aggregateID: string } }
                if (event.id && event.durable?.aggregateID === session.id) (seen.add(event.id), (lastSeq = Math.max(lastSeq, event.durable.seq)))
              }
            }
          } catch {}
          await sleep(500)
        }
      })()
    }

    const tools = async () => {
      const list = await client.message.list({ sessionID: session.id, limit: 200, order: "asc" })
      return (list.data as Array<{ type: string; content?: Array<{ type: string } & Partial<ToolPart>> }>).flatMap((message) => (message.type === "assistant" ? (message.content ?? []).filter((part): part is ToolPart & { type: string } => part.type === "tool") : []))
    }
    /** Waits until the session is idle (or `limitMs` passes), tolerating a brain that is down for a while. */
    const waitIdle = async (limitMs: number) => {
      const deadline = Date.now() + limitMs
      await sleep(1_000)
      while (Date.now() < deadline) {
        try {
          const active = await client.session.active()
          if (!active[session.id]) return true
        } catch {}
        await sleep(500)
      }
      return false
    }

    await client.session.prompt({ sessionID: session.id, text: turn1 })
    if (!(await waitIdle(300_000))) throw new Error("turn 1 did not end within 5 minutes")

    // F1 fix: save the workspace at the end of the turn.
    let snapshot: string | undefined
    if (input.fault === "F1" && fix && runnerHand) {
      const saved = await handExec(runnerHand, fetcher, `tar -czf - . | base64 | tr -d '\\n'`, hand.directory)
      if (saved.code !== 0) throw new Error(`workspace snapshot failed: ${saved.output.slice(0, 200)}`)
      snapshot = saved.output
    }

    await client.session.prompt({ sessionID: session.id, text: turn2 })
    // The fault goes in while step 5 (`sleep 8 && bun test`) runs.
    let before: ToolPart[] = []
    for (let waited = 0; ; waited += 200) {
      const list = await tools().catch(() => [] as ToolPart[])
      if (list.some((part) => String(part.state.input.command ?? "").includes("sleep 8") && part.state.status === "running")) {
        before = list
        break
      }
      if (waited > 180_000) throw new Error(`step 5 did not start within 3 minutes; tool calls: ${list.map((part) => `${part.name}[${part.state.status}] ${String(part.state.input.command ?? part.state.input.path ?? "")}`.slice(0, 80)).join("; ")}`)
      await sleep(200)
    }
    const faultAt = Date.now()
    const copiedAtFault = copied
    switch (input.fault) {
      case "F1": {
        await hand.kill!()
        // The platform replaces the dead hand at the same address; the fix also restores the saved workspace.
        await sleep(1_000)
        const url = await hand.replace!()
        await handProxy!.retarget(url)
        if (snapshot) {
          const restored = await handExec(runnerHand!, fetcher, `echo '${snapshot}' | base64 -d | tar -xzf -`, hand.directory)
          if (restored.code !== 0) throw new Error(`workspace restore failed: ${restored.output.slice(0, 200)}`)
        }
        break
      }
      case "F2":
        await brain.control.crash()
        await brain.control.start()
        break
      case "F3":
        await brain.control.halt()
        await brain.control.start()
        break
      case "F4": {
        await brain.control.lose!()
        await brain.control.start()
        if (postgres) {
          const rows = await postgres.sql`select payload from event where aggregate_id = ${session.id} order by seq`
          const blobs = await postgres.sql`select hash, value from instruction_blob`
          const replay: Replay = {
            events: rows.map((row: { payload: Replay["events"][number] }) => row.payload),
            blobs: Object.fromEntries(blobs.map((row: { hash: string; value: unknown }) => [row.hash, row.value])),
            ...(session.location?.workspaceID && bound && { workspace: { id: session.location.workspaceID, binding: bound } }),
          }
          const answer = await fetcher(`${reached.url}/bh/replay`, { method: "POST", headers: { authorization: brain.auth, "content-type": "application/json" }, body: JSON.stringify(replay) })
          if (!answer.ok) throw new Error(`replay answered ${answer.status}: ${(await answer.text()).replace(/insert into[\s\S]*?returning "id"/, "insert …").replace(/params: .*/g, "params: …").slice(0, 1500)}`)
        }
        break
      }
      case "F5-5s":
      case "F5-60s":
        await handProxy!.cut()
        await sleep(input.fault === "F5-5s" ? 5_000 : 60_000)
        await handProxy!.restore()
        break
      case "F6":
        await brainLink.cut()
        await sleep(5_000)
        await brainLink.restore()
        break
    }

    // Outcome: does the turn finish by itself, after one nudge, or not at all?
    let nudged = false
    let idle = await waitIdle(300_000)
    const done = async () => {
      const results = await Promise.all(
        checks.map(async ([name, command]) => {
          const result = runnerHand ? await handExec(runnerHand, fetcher, command, hand.directory).catch(() => ({ code: -1, output: "" })) : await brain.exec!(command, hand.directory).catch(() => ({ code: -1, output: "" }))
          return [name, result.code === 0] as const
        }),
      )
      return results.filter(([, passed]) => !passed).map(([name]) => name)
    }
    let failed = idle ? await done() : checks.map(([name]) => name)
    let sessionGone = false
    let nudgeError: string | undefined
    if (failed.length) {
      try {
        await client.session.prompt({ sessionID: session.id, text: nudge })
        nudged = true
        idle = await waitIdle(300_000)
        failed = await done()
      } catch (error) {
        sessionGone = true
        nudgeError = String(error).slice(0, 300)
      }
    }
    const after = await tools().catch(() => [] as ToolPart[])
    // What the session looks like at the end, for runs that stalled: its state, its waiting inbox, its last messages.
    const endState = await (async () => {
      const info = (await client.session.get({ sessionID: session.id })) as { outcome?: string; time?: Record<string, number> }
      const inbox = await client.session.inbox.list({ sessionID: session.id })
      const last = (await client.message.list({ sessionID: session.id, limit: 3, order: "desc" })).data as Array<{ type: string; error?: { message?: string } }>
      return JSON.stringify({ outcome: info.outcome, inbox: inbox.length, last: last.map((message) => message.type + (message.error ? `:${message.error.message}` : "")) }).slice(0, 500)
    })().catch((error) => `unreadable: ${String(error).slice(0, 200)}`)
    const beforeKeys = new Set(before.filter((part) => part.state.status === "completed").map(stepKey))
    const afterFault = after.filter((part) => part.time.created >= faultAt - 1_000 && !before.some((earlier) => earlier.id === part.id))
    const stepsRepeated = afterFault.filter((part) => beforeKeys.has(stepKey(part))).length
    // Recovery ends at the first tool call after the fault that succeeds; failed calls against a dead hand do not count.
    const firstFinished = afterFault.filter((part) => part.state.status === "completed").map((part) => part.time.completed ?? Infinity).reduce((a, b) => Math.min(a, b), Infinity)
    const outcome =
      sessionGone || failed.length === checks.length
        ? "session lost"
        : failed.length > 0 || stepsRepeated > 0
          ? "continues, but work was lost or repeated"
          : nudged
            ? "continues after a new message"
            : "continues by itself"
    const missed =
      input.fault === "F6"
        ? await (async () => {
            // The last events can still be on their way to the client's stream.
            await sleep(1_000)
            const all: string[] = []
            for await (const item of client.experimental.session.log({ sessionID: session.id, follow: false })) if (item.type !== "log.synced" && "durable" in item) all.push(item.id)
            return { clientMissedEvents: all.filter((id) => !seen.has(id)).length, clientEvents: all.length }
          })()
        : {}
    return {
      ...base,
      ok: true,
      outcome,
      recoverySeconds: Number.isFinite(firstFinished) ? Math.max(0, (firstFinished - faultAt) / 1000) : undefined,
      stepsRepeated,
      stepsLost: failed.length,
      failedChecks: failed,
      nudged,
      ...(nudgeError && { nudgeError }),
      toolCallsAfterFault: afterFault.length,
      endState,
      ...missed,
      ...(postgres && { copiedEvents: copiedAtFault, fixParts: "Postgres, a copier for the session log and its instruction blobs, POST /bh/replay" }),
      totalSeconds: Math.round((Date.now() - started) / 1000),
    }
  } catch (error) {
    return { ...base, ok: false, error: String(error).slice(0, 500), totalSeconds: Math.round((Date.now() - started) / 1000) }
  } finally {
    for (const step of cleanup) await Promise.resolve(step()).catch(() => {})
  }
}

if (import.meta.main) {
  const { values } = parseArgs({
    options: {
      cell: { type: "string" },
      fault: { type: "string" },
      mode: { type: "string", default: "native" },
      /** Every fault and mode that applies, in every cell (or in --cell's cells, comma-separated). */
      all: { type: "boolean", default: false },
      runs: { type: "string", default: "3" },
      /** Pairs run this many at a time. Fault results are outcomes and seconds, which parallel load barely moves. */
      parallel: { type: "string", default: "1" },
      /** Skips a pair that already has a file with all its runs in --out. */
      "skip-done": { type: "boolean", default: false },
      model: { type: "string", default: "seat/openai/gpt-5.6-luna" },
      provider: { type: "string", default: "gateway-codex" },
      providers: { type: "string", default: path.resolve(root, "../t3-code-review/providers.local.json") },
      out: { type: "string", default: "runs" },
    },
  })
  const folder = path.resolve(root, values.out)
  await mkdir(folder, { recursive: true })
  const chosen = (values.cell ?? (values.all ? Object.keys(cells).join(",") : "")).split(",").filter(Boolean)
  for (const name of chosen) if (!cells[name]) throw new Error(`unknown cell ${name}; known: ${Object.keys(cells).join(", ")}`)
  const plan = values.all
    ? chosen.flatMap((name) => faults.flatMap((fault) => (["native", "fix"] as const).flatMap((mode) => (applies(cells[name]!, fault, mode) ? [{ cell: cells[name]!, fault, mode }] : []))))
    : (() => {
        const cell = cells[chosen[0] ?? ""]
        if (!cell) throw new Error(`unknown cell ${values.cell}; known: ${Object.keys(cells).join(", ")}`)
        const fault = values.fault as Fault
        if (!faults.includes(fault)) throw new Error(`unknown fault ${values.fault}; known: ${faults.join(", ")}`)
        const mode = values.mode as Mode
        if (mode !== "native" && mode !== "fix") throw new Error("mode is native or fix")
        if (!applies(cell, fault, mode)) throw new Error(`${fault} ${mode} does not apply to ${cell.name}`)
        return [{ cell, fault, mode }]
      })()
  const runs = Number(values.runs)
  const done = new Set<string>()
  if (values["skip-done"])
    for (const file of new Bun.Glob("fault-*.jsonl").scanSync({ cwd: folder })) {
      const lines = (await Bun.file(`${folder}/${file}`).text()).trim().split("\n").filter(Boolean)
      if (lines.length < runs) continue
      const row = JSON.parse(lines[0]!) as FaultRow
      done.add(`${row.cell}|${row.fault}|${row.mode}`)
    }
  const todo = plan.filter((pair) => !done.has(`${pair.cell.name}|${pair.fault}|${pair.mode}`))
  console.log(`${todo.length} fault and mode pairs to run (${plan.length - todo.length} done), ${runs} runs each, ${values.parallel} at a time`)
  let next = 0
  let finished = 0
  const worker = async () => {
    while (next < todo.length) {
      const { cell, fault, mode } = todo[next++]!
      const out = `${folder}/fault-${cell.name}-${fault}-${mode}-${new Date().toISOString().replace(/[:.]/g, "-")}.jsonl`
      for (let run = 0; run < runs; run++) {
        const row = await runFault({ cell, fault, mode, model: values.model, providerID: values.provider, run, providers: values.providers })
        await Bun.write(out, `${(await Bun.file(out).text().catch(() => ""))}${JSON.stringify(row)}\n`)
        console.log(`${cell.name} ${fault} ${mode} run ${run}: ${row.ok ? `${row.outcome}, recovery ${row.recoverySeconds?.toFixed(1) ?? "–"} s, repeated ${row.stepsRepeated}, lost ${row.stepsLost}${row.failedChecks?.length ? ` (${row.failedChecks.join(", ")})` : ""}` : `error: ${row.error}`}`)
      }
      console.log(`[${++finished}/${todo.length}] pairs done`)
    }
  }
  await Promise.all(Array.from({ length: Number(values.parallel) }, worker))
}
