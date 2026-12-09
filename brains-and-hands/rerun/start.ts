// Part C (rerun.md 5.2, TODO 3): how long until a hand or a brain can work after a start or a wake, from the runner
// in us-east-1. Each row starts when the start or the wake is asked for (t0, runner clock) and has two ends:
//
//   ready        the first tool call can run (the hand answers; the Durable Object answers the prompt)
//   firstToken   the first token of a plain-prompt session that uses it: (prompt sent − t0) on the runner's clock
//                + prompt in → first token on the brain's clock (runner and brain are in one VPC: < 1 ms apart)
//
//   new-e2b       Sandbox.create + the hand answers                                      100
//   paused-e2b    pause, then Sandbox.connect + the hand answers; file and process kept    100
//   do-cold       POST /bh/abort, then a turn; objectStartedAt must change                  30
//   do-idle       wait 1, 5, 15, 30 min, then a turn; did objectStartedAt change          3 per wait, in parallel
//   ec2-running   one `true` call to a running Fargate hand                               100

import { appendFile, mkdir } from "node:fs/promises"
import { randomBytes } from "node:crypto"
import { Sandbox } from "e2b"
import { OpenCode } from "@opencode/client"
import { openEvents } from "../run.js"
import { runBatch, type BrainProc, type HandProc } from "./batch.js"
import { startE2b, startFargate, type FleetConfig, type Machine } from "./fleet.js"

type Config = FleetConfig & { worker?: { url: string; adminKey: string }; brainConfigObject: Record<string, unknown> }

const plain = "Reply with the single word: done."

/** A brain keeps about 16 MB per finished session for 60 min (opencode's default), so a fresh one every 50. */
const sessionsPerBrain = 50

export const runStart = async (input: { config: Config; out: string; model: { id: string; providerID: string }; runs: { e2b: number; do: number; ec2: number }; idleMinutes: number[]; only?: string[]; log: (line: string) => void }) => {
  const wanted = (event: string) => !input.only || input.only.includes(event)
  await mkdir(input.out, { recursive: true })
  const file = `${input.out}/C.jsonl`
  const write = (row: object) => appendFile(file, `${JSON.stringify({ run: "C", at: new Date().toISOString(), ...row })}\n`)
  const [brain, ec2Hand] = await Promise.all([
    startFargate(input.config, { name: "c-brain", region: "east", role: "brain", procs: 1, vcpu: 1, memoryMiB: 2048 }),
    startFargate(input.config, { name: "c-hand", region: "east", role: "hand", procs: 1, vcpu: 1, memoryMiB: 2048 }),
  ])
  let current = brain
  let served = 0
  /** First token of a plain session on `hand`, measured from t0. */
  const firstTokenFrom = async (t0: number, hand: HandProc | undefined, directory: string, onBrain?: BrainProc) => {
    if (!onBrain && served++ >= sessionsPerBrain) {
      const fresh = await startFargate(input.config, { name: "c-brain", region: "east", role: "brain", procs: 1, vcpu: 1, memoryMiB: 2048 })
      await current.stop()
      current = fresh
      served = 1
    }
    onBrain ??= current.brains[0]!
    const batch = await runBatch({ placements: [{ brain: onBrain, ...(hand && { hand }), directory }], model: input.model, timeoutMs: 120_000, prompt: plain })
    const row = batch.rows[0]!
    return { sessionOk: row.ok, ...(row.failure && { failure: row.failure }), firstToken: row.firstToken !== undefined ? row.sentAt - t0 + row.firstToken : undefined, brainFirstToken: row.firstToken }
  }
  const handOf = (machine: Machine) => machine.hands[0]!
  try {
    // ── An EC2 hand already running ──
    for (let run = 0; wanted("ec2-running") && run < input.runs.ec2; run++) {
      const hand = handOf(ec2Hand)
      const t0 = Date.now()
      const response = await fetch(`${hand.url}/process`, { method: "POST", headers: { authorization: `Bearer ${hand.token}`, "content-type": "application/json" }, body: JSON.stringify({ command: "true", args: [] }) })
      await response.text()
      const ready = Date.now() - t0
      await write({ event: "ec2-running", run, ok: response.ok, ready, ...(await firstTokenFrom(Date.now() - ready, hand, `/work/c-ec2-${run}`)) })
    }
    input.log("C: ec2-running done")

    // ── New and paused E2B sandboxes, one at a time ──
    for (const event of (["new-e2b", "paused-e2b"] as const).filter(wanted))
      for (let run = 0; run < input.runs.e2b; run++) {
        let machine: Machine | undefined
        try {
          const t0 = Date.now()
          machine = await startE2b(input.config, { name: `c-${event}-${run}`, role: "hand", procs: 1, size: "small", vcpu: 1, memoryMiB: 2048 })
          if (event === "new-e2b") {
            const ready = Date.now() - t0
            await write({ event, run, ok: true, ready, ...(await firstTokenFrom(t0, handOf(machine), `/home/user/work/c-${run}`)) })
            continue
          }
          const hand = handOf(machine)
          const sandboxId = machine.where.split(" ")[1]!
          const sandbox = await Sandbox.connect(sandboxId, { apiKey: input.config.e2bKey })
          await sandbox.files.write("/home/user/work/marker.txt", "bh-marker")
          await sandbox.commands.run("nohup sleep 3600 >/dev/null 2>&1 &")
          await sandbox.pause()
          const t1 = Date.now()
          const resumed = await Sandbox.connect(sandboxId, { apiKey: input.config.e2bKey })
          for (let attempt = 0; (await fetch(`${hand.url}/bh/noop`, { headers: { authorization: `Bearer ${hand.token}` } }).then((response) => response.status).catch(() => 0)) !== 204; attempt++) {
            if (attempt > 600) throw new Error("the hand did not answer within 60 s of resume")
            await Bun.sleep(100)
          }
          const ready = Date.now() - t1
          const kept = { file: (await resumed.commands.run("cat /home/user/work/marker.txt").catch(() => ({ stdout: "" }))).stdout.includes("bh-marker"), process: (await resumed.commands.run("pgrep -f 'sleep 3600'").then(() => true).catch(() => false)) }
          await write({ event, run, ok: true, ready, kept, ...(await firstTokenFrom(t1, hand, `/home/user/work/c-${run}`)) })
        } catch (error) {
          await write({ event, run, ok: false, failure: String(error).slice(0, 300) })
        } finally {
          await machine?.stop()
        }
      }
    input.log("C: e2b done")

    // ── Durable Objects ──
    const worker = input.config.worker
    if (!wanted("do")) input.log("C: do not asked for")
    else if (!worker) await write({ event: "do", skipped: "the Worker is not deployed (needs CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID)" })
    else {
      const object = async (name: string) => {
        const password = randomBytes(24).toString("base64url")
        const url = `${worker.url}/do/${name}`
        const init = await fetch(`${url}/bh/init`, { method: "POST", headers: { authorization: `Bearer ${worker.adminKey}`, "content-type": "application/json" }, body: JSON.stringify({ password, config: input.config.brainConfigObject }) })
        if (!init.ok) throw new Error(`init answered ${init.status}`)
        const auth = `Basic ${btoa(`opencode:${password}`)}`
        const where = async () => ((await (await fetch(`${url}/bh/where`, { headers: { authorization: auth } })).json()) as { objectStartedAt: number; colo?: string })
        return { proc: { machine: `do-${name}`, index: 0, url, auth } satisfies BrainProc, where, abort: () => fetch(`${url}/bh/abort`, { method: "POST", headers: { authorization: auth } }).then(() => {}), wipe: () => fetch(`${url}/bh/wipe`, { method: "POST", headers: { authorization: `Bearer ${worker.adminKey}` } }).then(() => {}) }
      }
      const hand = handOf(ec2Hand)
      /**
       * One plain turn on a Durable Object, timed on the runner's clock from its event stream: inside an object the
       * clock only moves across I/O, so the object's own times are not usable (as in the first cloud run).
       */
      const doTurn = async (t0: number, proc: BrainProc, directory: string) => {
        await fetch(`${hand.url}/bh/prepare`, { method: "POST", headers: { authorization: `Bearer ${hand.token}`, "content-type": "application/json" }, body: JSON.stringify({ directory }), signal: AbortSignal.timeout(30_000) })
        const client = OpenCode.make({ baseUrl: proc.url, headers: { authorization: proc.auth } })
        const created = await fetch(`${proc.url}/bh/sessions`, { method: "POST", headers: { authorization: proc.auth, "content-type": "application/json" }, body: JSON.stringify({ title: "brains-hands rerun C", model: input.model, directory, hand: { url: hand.reach, token: hand.token } }), signal: AbortSignal.timeout(60_000) })
        if (!created.ok) return { sessionOk: false, failure: `session create answered ${created.status}` }
        const { id } = (await created.json()) as { id: string }
        const events = await openEvents(client)
        const watch = events.watch(id)
        try {
          const signal = AbortSignal.timeout(120_000)
          const sent = Date.now()
          await client.session.prompt({ sessionID: id, text: plain }, { signal })
          const ready = Date.now() - t0
          await client.experimental.session.wait({ sessionID: id }, { signal })
          await Promise.race([watch.ended, Bun.sleep(10_000)])
          const first = watch.received.find(({ event }) => event.type === "session.step.first-token")
          const ok = watch.received.some(({ event }) => event.type === "session.execution.succeeded")
          return { sessionOk: ok, ready, promptSentMs: sent - t0, ...(first && { firstToken: first.at - t0 }), ...(!ok && { failure: "no session.execution.succeeded" }) }
        } catch (error) {
          return { sessionOk: false, failure: String(error).slice(0, 300) }
        } finally {
          watch.stop()
          events.close()
        }
      }
      for (let run = 0; run < input.runs.do; run++) {
        const each = await object(`bh-c-cold-${randomBytes(4).toString("hex")}`)
        try {
          await doTurn(Date.now(), each.proc, `/work/c-do-warm-${run}`)
          const before = await each.where()
          await each.abort()
          await Bun.sleep(1000)
          const t0 = Date.now()
          const result = await doTurn(t0, each.proc, `/work/c-do-${run}`)
          const after = await each.where()
          await write({ event: "do-cold", run, ...result, restarted: after.objectStartedAt !== before.objectStartedAt, colo: after.colo })
        } finally {
          await each.wipe()
        }
      }
      // Natural idle: every wait in parallel, so the longest (30 min) sets the time.
      await Promise.all(
        input.idleMinutes.flatMap((minutes) =>
          [0, 1, 2].map(async (run) => {
            const each = await object(`bh-c-idle-${minutes}-${run}-${randomBytes(3).toString("hex")}`)
            try {
              await doTurn(Date.now(), each.proc, `/work/c-idle-${minutes}-${run}-a`)
              const before = await each.where()
              await Bun.sleep(minutes * 60_000)
              const t0 = Date.now()
              const result = await doTurn(t0, each.proc, `/work/c-idle-${minutes}-${run}-b`)
              const after = await each.where()
              await write({ event: "do-idle", minutes, run, ...result, restarted: after.objectStartedAt !== before.objectStartedAt })
            } finally {
              await each.wipe()
            }
          }),
        ),
      )
      input.log("C: do done")
    }
  } finally {
    await Promise.all([current.stop(), ec2Hand.stop()])
  }
}


if (import.meta.main) {
  const { parseArgs } = await import("node:util")
  const { values } = parseArgs({ options: { out: { type: "string", default: "/tmp/rerun" }, e2b: { type: "string", default: "100" }, do: { type: "string", default: "30" }, ec2: { type: "string", default: "100" }, idle: { type: "string", default: "1,5,15,30" }, only: { type: "string" } } })
  const config = JSON.parse(process.env.BH_RUNNER ?? "{}")
  config.gatewayKey = process.env.GATEWAY_API_KEY ?? config.gatewayKey
  config.e2bKey = process.env.E2B_API_KEY ?? config.e2bKey
  await runStart({ config, out: values.out!, model: config.model, runs: { e2b: Number(values.e2b), do: Number(values.do), ec2: Number(values.ec2) }, idleMinutes: values.idle!.split(",").map(Number), ...(values.only && { only: values.only.split(",") }), log: (line) => console.log(line) })
  process.exit(0)
}
