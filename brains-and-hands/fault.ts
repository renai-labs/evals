// The fault tests on the cloud cells: a real two-turn task on Haiku, with a fault while step 5 runs.
//
//   turn 1   steps 1–4: git init, sum.ts, sum.test.ts, README.md          → end of turn: the F1 fix saves the workspace
//   turn 2   step 5 `sleep 8 && bun test`  ← the fault, while this runs
//            steps 6–10: mul.ts, a test for it, bun test, git commit, DONE
//
//   R1     the brain is lost; a new brain (same or other platform) replays the session log from the copier (Postgres
//          on EC2) and re-attaches the hand (EC2 hand-1). Restore is the fix.
//   F1     the hand is killed: EC2 docker rm + new container, same name; E2B new sandbox, brain re-pointed; Mac new
//          process, same port. Fix: restore the end-of-turn-1 workspace.
//   F5     brain ↔ hand link down 5 s / 60 s: hand.ts drops every connection (POST /bh/switch). Fix: the hand keeps
//          processes 2 min, the driver retries and re-attaches.
//   F6     user ↔ brain link down 5 s: Toxiproxy on the Mac. Fix: the client catches up from the session log.
//   smoke  brain process crash, and brain machine removed: does the session match the state table (README, Faults)?
//
//   bun fault.ts --cell ec2+e2b --fault F1 --mode native --runs 3
//   bun fault.ts --fault R1 --move ec2>do --runs 3
//   bun fault.ts --all --runs 3                                  every fault and mode that applies, in every cell

import { OpenCode } from "@opencode/client"
import { mkdir } from "node:fs/promises"
import path from "node:path"
import { parseArgs } from "node:util"
import { freePort, opencodeVersion, root, startDoCloudBrain, startE2bBrain, startEc2Brain, type Brain } from "./brain.js"
import { ec2Url, ec2, readState } from "./cloud.js"
import type { Hand } from "./driver.js"
import { startEc2Hand, type StartedHand } from "./hands.js"
import type { Replay } from "./host.js"
import { startToxiproxy } from "./net.js"
import { brainInput, cells, createSession, modelChoice, type Cell, type ModelChoice, type Reached } from "./run.js"

export const faults = ["R1", "F1", "F5-5s", "F5-60s", "F6", "smoke-crash", "smoke-lost"] as const
export type Fault = (typeof faults)[number]
export type Mode = "native" | "fix"

/** R1's brain moves, old → new. The hand is EC2 hand-1. */
export const r1Moves = ["ec2>ec2", "e2b>e2b", "do>do", "ec2>do", "do>e2b", "e2b>ec2"] as const

/** Whether a fault applies to a cell, and whether it has a fix mode there. */
export const applies = (cell: Cell, fault: Fault, mode: Mode) => {
  if (fault === "R1") return false
  if ((fault === "F1" || fault.startsWith("F5")) && cell.hand === "own") return false
  // The smoke run is once per brain, with that brain's colocated cell (the DO with the EC2 hand).
  // A laptop's machine is not lost (README state table: n/a), so the Mac has no smoke-lost.
  if (fault === "smoke-lost" && cell.brain === "mac") return false
  if (fault.startsWith("smoke")) return mode === "native" && cell.name === (cell.brain === "do" ? "do+ec2" : `${cell.brain}+own`)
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
  /** R1: the new brain's platform. */
  movedTo?: string
  /** continues by itself / continues after a new message / continues, but work was lost or repeated / session lost */
  outcome?: string
  /** Fault → the first tool call after it that succeeded. */
  recoverySeconds?: number
  stepsRepeated?: number
  stepsLost?: number
  failedChecks?: string[]
  nudged?: boolean
  nudgeError?: string
  toolCallsAfterFault?: number
  endState?: string
  clientMissedEvents?: number
  clientEvents?: number
  /** R1: events in the copier when the brain went. */
  copiedEvents?: number
  totalSeconds?: number
}

type ToolPart = { id: string; name: string; state: { status: string; input: Record<string, unknown> }; time: { created: number; ran?: number; completed?: number } }

/** The key of a tool call that makes a step: its tool and its path or command. */
const stepKey = (part: ToolPart) => {
  const target = part.state.input.path ?? part.state.input.filePath
  if (typeof target === "string") return `${part.name}:${path.basename(target)}`
  return `${part.name}:${String(part.state.input.command ?? JSON.stringify(part.state.input)).trim()}`
}

/** Runs a shell command on a hand through its own API, with its token. */
const handExec = async (hand: Hand, command: string, cwd: string) => {
  const response = await fetch(`${hand.url}/process`, {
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
 * A plain-HTTP forwarder on the Mac to a cloud brain, so Toxiproxy (TCP) can sit between the runner and the brain's
 * HTTPS name. Cutting the Toxiproxy link drops the runner's connections; the forwarder then aborts the upstream ones.
 */
export const forwarder = (upstream: string) => {
  const server = Bun.serve({
    port: freePort(),
    hostname: "127.0.0.1",
    idleTimeout: 0,
    fetch: async (request) => {
      const url = new URL(request.url)
      const target = `${upstream}${url.pathname}${url.search}`
      const headers = new Headers(request.headers)
      headers.delete("host")
      // Bun's fetch decompresses the answer; ask for none, and drop the encoding headers, so the client does not
      // decompress twice.
      headers.set("accept-encoding", "identity")
      const answer = await fetch(target, { method: request.method, headers, body: request.body, signal: request.signal, redirect: "manual" } as RequestInit)
      const out = new Headers(answer.headers)
      out.delete("content-encoding")
      out.delete("content-length")
      return new Response(answer.body, { status: answer.status, statusText: answer.statusText, headers: out })
    },
  })
  return { url: `http://127.0.0.1:${server.port}`, stop: () => server.stop(true) }
}

const sleep = (ms: number) => Bun.sleep(ms)

const r1Brains: Record<string, (input: Parameters<typeof startEc2Brain>[0]) => Promise<Brain>> = {
  ec2: startEc2Brain,
  e2b: startE2bBrain,
  do: startDoCloudBrain,
}

export const runFault = async (input: { cell: Cell; fault: Fault; mode: Mode; model: ModelChoice; run: number; move?: string }): Promise<FaultRow> => {
  const started = Date.now()
  const [from, to] = (input.move ?? "").split(">")
  const base = { at: new Date().toISOString(), opencode: opencodeVersion, cell: input.cell.name, brain: input.cell.brain, hand: input.cell.hand, fault: input.fault, mode: input.mode, model: input.model.id, run: input.run, ...(to && { movedTo: to }) }
  const cleanup: Array<() => unknown> = []
  const fix = input.mode === "fix"
  try {
    const state = await readState()
    const brainSettings = await brainInput(input.cell, input.model)
    const brain: Brain = input.fault === "R1" ? await r1Brains[from!]!(brainSettings) : await input.cell.start(brainSettings)
    cleanup.unshift(() => brain.stop())
    const keepOrphans = fix && input.fault.startsWith("F5")
    const hand: StartedHand = input.fault === "R1" ? await startEc2Hand(brain) : await input.cell.startHand(brain, keepOrphans ? { keepOrphansMs: 120_000 } : {})
    cleanup.unshift(() => hand.stop())

    // F6: runner → Toxiproxy → (forwarder →) brain. Every other fault reaches the brain directly.
    let clientUrl = brain.url
    let clientLink: { cut: () => Promise<unknown>; restore: () => Promise<unknown> } | undefined
    if (input.fault === "F6") {
      const toxiproxy = await startToxiproxy()
      cleanup.unshift(() => toxiproxy.stop())
      const local = brain.url.startsWith("http://127.0.0.1") ? undefined : forwarder(brain.url)
      if (local) cleanup.unshift(() => local.stop())
      const link = await toxiproxy.link("client", local?.url ?? brain.url, 0)
      clientUrl = link.url
      clientLink = link
    }
    const reached: Reached = { url: clientUrl, auth: brain.auth, fetch }
    const client = OpenCode.make({ baseUrl: reached.url, headers: { authorization: brain.auth } })
    const bound = (target: Brain): Hand | undefined => (hand.hand ? { url: target.reach(hand.hand.url), token: hand.hand.token, ...(keepOrphans && { retry: true }) } : undefined)
    const session = await createSession(reached, { title: `brains-hands ${input.fault}`, model: { id: input.model.id, providerID: input.model.providerID }, directory: hand.directory, ...(bound(brain) && { hand: bound(brain) }) })

    // R1: the copier on EC2 follows the session log from the start.
    const log = { url: ec2Url(ec2.log.name), headers: { authorization: `Bearer ${state.logKey}`, "content-type": "application/json" } }
    if (input.fault === "R1") {
      const follow = await fetch(`${log.url}/follow`, { method: "POST", headers: log.headers, body: JSON.stringify({ brain: brain.url, auth: brain.auth, sessionID: session.id }) })
      if (!follow.ok) throw new Error(`copier follow answered ${follow.status}`)
      cleanup.unshift(() => fetch(`${log.url}/unfollow/${session.id}`, { headers: log.headers }))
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
            const response = await fetch(`${reached.url}/api/event`, { headers: { authorization: brain.auth }, signal: abort.signal })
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

    // After R1 the session lives on a new brain: these follow `active`.
    let active = { brain, client }
    const tools = async () => {
      const list = await active.client.message.list({ sessionID: session.id, limit: 200, order: "asc" })
      return (list.data as Array<{ type: string; content?: Array<{ type: string } & Partial<ToolPart>> }>).flatMap((message) => (message.type === "assistant" ? (message.content ?? []).filter((part): part is ToolPart & { type: string } => part.type === "tool") : []))
    }
    const waitIdle = async (limitMs: number) => {
      const deadline = Date.now() + limitMs
      await sleep(1_000)
      while (Date.now() < deadline) {
        try {
          if (!(await active.client.session.active())[session.id]) return true
        } catch {}
        await sleep(500)
      }
      return false
    }

    await client.session.prompt({ sessionID: session.id, text: turn1 })
    if (!(await waitIdle(300_000))) throw new Error("turn 1 did not end within 5 minutes")

    // F1 fix: save the workspace at the end of the turn.
    let snapshot: string | undefined
    if (input.fault === "F1" && fix && hand.hand) {
      const saved = await handExec(hand.hand, `tar -czf - . | base64 | tr -d '\\n'`, hand.directory)
      if (saved.code !== 0) throw new Error(`workspace snapshot failed: ${saved.output.slice(0, 200)}`)
      snapshot = saved.output
    }

    await client.session.prompt({ sessionID: session.id, text: turn2 })
    let before: ToolPart[] = []
    for (let waited = 0; ; waited += 200) {
      const list = await tools().catch(() => [] as ToolPart[])
      if (list.some((part) => String(part.state.input.command ?? "").includes("sleep 8") && part.state.status === "running")) {
        before = list
        break
      }
      if (waited > 180_000) throw new Error(`step 5 did not start within 3 minutes; tool calls: ${list.map((part) => `${part.name}[${part.state.status}]`).join("; ")}`)
      await sleep(200)
    }
    const faultAt = Date.now()
    let copiedAtFault: number | undefined
    switch (input.fault) {
      case "F1": {
        // The hand's URL before the replace: an E2B hand updates its own URL in place when it is replaced.
        const before = hand.hand?.url
        await hand.kill!()
        await sleep(1_000)
        const url = await hand.replace!()
        // E2B: the new sandbox has a new URL; point the session's workspace at it.
        if (bound(brain) && url !== before && session.location?.workspaceID) {
          const rebind = await fetch(`${brain.url}/bh/rebind`, { method: "POST", headers: { authorization: brain.auth, "content-type": "application/json" }, body: JSON.stringify({ workspaceID: session.location.workspaceID, binding: { ...bound(brain)!, url: brain.reach(url) } }) })
          if (!rebind.ok) throw new Error(`rebind answered ${rebind.status}`)
        }
        if (snapshot) {
          const restored = await handExec(hand.hand!, `echo '${snapshot}' | base64 -d | tar -xzf -`, hand.directory)
          if (restored.code !== 0) throw new Error(`workspace restore failed: ${restored.output.slice(0, 200)}`)
        }
        break
      }
      case "F5-5s":
      case "F5-60s":
        await hand.cut!(input.fault === "F5-5s" ? 5_000 : 60_000)
        await sleep(input.fault === "F5-5s" ? 5_000 : 60_000)
        break
      case "F6":
        await clientLink!.cut()
        await sleep(5_000)
        await clientLink!.restore()
        break
      case "smoke-crash":
        await brain.control.crash()
        await brain.control.start()
        break
      case "smoke-lost":
        await brain.control.lose!()
        // A Durable Object and a paused or running E2B sandbox keep their state; EC2 and a killed sandbox do not.
        await brain.control.start().catch(() => {})
        break
      case "R1": {
        copiedAtFault = ((await (await fetch(`${log.url}/count/${session.id}`, { headers: log.headers })).json()) as { events: number }).events
        await brain.control.lose!()
        const next = await r1Brains[to!]!({ ...brainSettings, ...(to === "ec2" && { slot: "brain-r" as const }) })
        cleanup.unshift(() => next.stop())
        const replay = (await (await fetch(`${log.url}/replay/${session.id}`, { headers: log.headers })).json()) as Replay
        if (session.location?.workspaceID && hand.hand) replay.workspace = { id: session.location.workspaceID, binding: bound(next)! }
        const answer = await fetch(`${next.url}/bh/replay`, { method: "POST", headers: { authorization: next.auth, "content-type": "application/json" }, body: JSON.stringify(replay) })
        if (!answer.ok) throw new Error(`replay answered ${answer.status}: ${(await answer.text()).slice(0, 1500)}`)
        active = { brain: next, client: OpenCode.make({ baseUrl: next.url, headers: { authorization: next.auth } }) }
        break
      }
    }

    // Outcome: does the turn finish by itself, after one nudge, or not at all?
    let nudged = false
    let idle = await waitIdle(300_000)
    const done = async () => {
      const results = await Promise.all(
        checks.map(async ([name, command]) => {
          const result = hand.hand ? await handExec(hand.hand, command, hand.directory).catch(() => ({ code: -1, output: "" })) : await active.brain.exec!(command, hand.directory).catch(() => ({ code: -1, output: "" }))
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
        await active.client.session.prompt({ sessionID: session.id, text: nudge })
        nudged = true
        idle = await waitIdle(300_000)
        failed = await done()
      } catch (error) {
        sessionGone = true
        nudgeError = String(error).slice(0, 300)
      }
    }
    const after = await tools().catch(() => [] as ToolPart[])
    const endState = await (async () => {
      const info = (await active.client.session.get({ sessionID: session.id })) as { outcome?: string }
      const last = (await active.client.message.list({ sessionID: session.id, limit: 3, order: "desc" })).data as Array<{ type: string; error?: { message?: string } }>
      return JSON.stringify({ outcome: info.outcome, last: last.map((message) => message.type + (message.error ? `:${message.error.message}` : "")) }).slice(0, 500)
    })().catch((error) => `unreadable: ${String(error).slice(0, 200)}`)
    const beforeKeys = new Set(before.filter((part) => part.state.status === "completed").map(stepKey))
    const afterFault = after.filter((part) => part.time.created >= faultAt - 1_000 && !before.some((earlier) => earlier.id === part.id))
    const stepsRepeated = afterFault.filter((part) => beforeKeys.has(stepKey(part))).length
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
      ...(copiedAtFault !== undefined && { copiedEvents: copiedAtFault }),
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
      /** R1: old>new brain, e.g. ec2>do. */
      move: { type: "string" },
      all: { type: "boolean", default: false },
      /** With --all: only these cells (comma-separated), and R1 only with --r1. */
      only: { type: "string" },
      r1: { type: "string", default: "on" },
      runs: { type: "string", default: "3" },
      out: { type: "string", default: "runs/cloud" },
    },
  })
  const folder = path.resolve(root, values.out)
  await mkdir(folder, { recursive: true })
  const model = await modelChoice("haiku")
  // runs/cloud/control/skip: "<cell>:faults" lines another runner took over.
  const skipFile = Bun.file(`${root}/runs/cloud/control/skip`)
  const skipped = new Set(!process.env.BH_OWNER && (await skipFile.exists()) ? (await skipFile.text()).split("\n").map((line) => line.trim()).filter(Boolean) : [])
  type Pair = { cell: Cell; fault: Fault; mode: Mode; move?: string }
  const r1Cell = (move: string): Cell => cells[`${move.split(">")[0]}+ec2`] ?? { ...cells["e2b+ec2"]!, name: `${move.split(">")[0]}+ec2` }
  const plan: Pair[] = values.all
    ? [
        ...Object.values(cells).filter((cell) => (!values.only || values.only.split(",").includes(cell.name)) && !skipped.has(`${cell.name}:faults`)).flatMap((cell) => faults.flatMap((fault) => (["native", "fix"] as const).flatMap((mode) => (applies(cell, fault, mode) ? [{ cell, fault, mode }] : [])))),
        ...(values.r1 === "on" ? r1Moves : []).map((move): Pair => ({ cell: r1Cell(move), fault: "R1", mode: "fix", move })),
      ]
    : (() => {
        const fault = values.fault as Fault
        if (!faults.includes(fault)) throw new Error(`unknown fault ${values.fault}; known: ${faults.join(", ")}`)
        if (fault === "R1") {
          if (!r1Moves.includes(values.move as never)) throw new Error(`R1 needs --move, one of ${r1Moves.join(", ")}`)
          return [{ cell: r1Cell(values.move!), fault, mode: "fix" as const, move: values.move }]
        }
        const cell = cells[values.cell ?? ""]
        if (!cell) throw new Error(`unknown cell ${values.cell}; known: ${Object.keys(cells).join(", ")}`)
        const mode = values.mode as Mode
        if (!applies(cell, fault, mode)) throw new Error(`${fault} ${mode} does not apply to ${cell.name}`)
        return [{ cell, fault, mode }]
      })()
  // runs/cloud/control/fault-runs lowers the run count of a cloud run that has already started.
  const control = Bun.file(`${root}/runs/cloud/control/fault-runs`)
  if (await control.exists()) values.runs = String(Math.min(Number(values.runs), Number((await control.text()).trim())))
  console.log(`${plan.length} pairs, ${values.runs} runs each`)
  for (const [index, pair] of plan.entries()) {
    const out = `${folder}/fault-${pair.cell.name}-${process.pid}-${pair.fault}${pair.move ? `-${pair.move.replace(">", "-to-")}` : ""}-${pair.mode}-${new Date().toISOString().replace(/[:.]/g, "-")}.jsonl`
    for (let run = 0; run < Number(values.runs); run++) {
      const row = await runFault({ ...pair, model, run })
      await Bun.write(out, `${(await Bun.file(out).text().catch(() => ""))}${JSON.stringify(row)}\n`)
      console.log(`[${index + 1}/${plan.length}] ${pair.cell.name} ${pair.fault}${pair.move ? ` ${pair.move}` : ""} ${pair.mode} run ${run}: ${row.ok ? `${row.outcome}, recovery ${row.recoverySeconds?.toFixed(1) ?? "–"} s, repeated ${row.stepsRepeated}, lost ${row.stepsLost}` : `error: ${row.error}`}`)
    }
  }
  process.exit(0)
}
