// W6: the Durable Object brain's limits. Each load grows until a reset or a failure; each row says whether the
// session then continues by itself, after a nudge, or not at all. The hand is EC2 hand-1, the model the scripted one.
//
//   L1  concurrent sessions in one object             1, 2, 3, 4, 6, 8, 12, 16, 24, 32
//   L2  objects at one location, 1 session each       1, 5, 10, 25, 50          (isolate IDs: shared isolate?)
//   L3  session length, 10 KB per tool output         turns of 100 calls, up to 2,000
//   L4  calls in one turn                             50, 100, 250, 500, 1,000, 2,000, 4,000
//   L5  one result via shell / read / MCP             0.1, 1, 5, 10, 25, 50 MB
//   L6  concurrent streamed processes                 1 … 10 background shells, then one `true`
//   L7  idle before the next prompt                   10 s, 1, 5, 15 min
//
//   bun w6.ts --load L1 [--target prod|dev|local] [--runs 3]
//
// `dev` runs the same Worker under wrangler dev and records the isolate heap (prod has no heap reading). `local` is
// dev with no cloud at all: a Mac hand and an in-process scripted model, each behind Toxiproxy at a 20 ms round trip
// (production measured 6–37 ms DO → hand, 4–25 ms DO → model). Local workerd enforces none of Cloudflare's limits.

import { OpenCode } from "@opencode/client"
import { mkdir } from "node:fs/promises"
import path from "node:path"
import { parseArgs } from "node:util"
import { root, startDoCloudBrain, startDoDevBrain, type Brain, type StartBrain } from "./brain.js"
import type { Hand } from "./driver.js"
import { startEc2Hand, type StartedHand } from "./hands.js"
import { startModel } from "./model.js"
import { startToxiproxy } from "./net.js"
import { startMacHand } from "./hands.js"
import { brainInput, cells, createSession, modelChoice } from "./run.js"

const { values } = parseArgs({ options: { load: { type: "string", default: "L1" }, target: { type: "string", default: "prod" }, runs: { type: "string", default: "3" }, out: { type: "string", default: "runs/cloud" } } })
const folder = path.resolve(root, values.out)
await mkdir(folder, { recursive: true })
const out = `${folder}/w6-${values.load}-${values.target}-${new Date().toISOString().replace(/[:.]/g, "-")}.jsonl`

// Called by cloud-run.ts (no BH_HAND_SLOTS): first wait until the extra runners (lanes E and F, and the separate W6
// runner, which sets BH_HAND_SLOTS=hand-4) are finished. cloud-run.ts awaits this stage, so its AWS teardown cannot
// start under them.
if (!process.env.BH_HAND_SLOTS)
  while ((await Bun.$`pgrep -f ${"lane-E.sh|lane-F.sh|w6-all.sh|rerun-f1-e2b.sh"}`.quiet().nothrow()).exitCode === 0) await Bun.sleep(60_000)

// A load that a separate W6 runner already finished is skipped (runs/cloud/control/w6-done-<load>-<target>).
const done = Bun.file(`${root}/runs/cloud/control/w6-done-${values.load}-${values.target}`)
if (await done.exists()) {
  console.log(`${values.load} ${values.target} already done; skipping`)
  process.exit(0)
}

const local = values.target === "local"
const toxiproxy = local ? await startToxiproxy() : undefined
// local: the scripted model in this process, behind a 20 ms link, with its own key.
const localModel = local ? startModel(0, { key: "w6-local" }) : undefined
const modelLink = localModel && toxiproxy ? await toxiproxy.link("model", localModel.url.replace(/\/v1$/, ""), 20) : undefined
if (modelLink) (process.env.BH_MODEL_URL = `${modelLink.url}/v1`), (process.env.BH_MODEL_KEY = "w6-local")

const model = await modelChoice("scripted-0")
const settings: StartBrain = { ...(await brainInput(cells["do+ec2"]!, model)), ...(modelLink && { modelUrl: `${modelLink.url}/v1`, modelKey: "w6-local" }), mcp: values.load === "L5" }
const startBrain = (name?: string) => (values.target === "prod" ? startDoCloudBrain({ ...settings, ...(name && { name }) }) : startDoDevBrain({ ...settings, ...(name && { name }) }))

const write = async (row: object) => {
  await Bun.write(out, `${(await Bun.file(out).text().catch(() => ""))}${JSON.stringify({ at: new Date().toISOString(), load: values.load, target: values.target, ...row })}\n`)
  console.log(JSON.stringify(row).slice(0, 400))
}

type Outcome = "ok" | "continues by itself" | "continues after a nudge" | "does not continue"

/** One scripted turn on `brain`; on failure, one nudge (the same prompt again) decides the outcome. */
type Turn = { sessionID: string; outcome: Outcome; ms: number; error?: string; nudgeError?: string }

const turn = async (brain: Brain, hand: StartedHand, prompt: string, timeoutMs = 600_000, sessionID?: string): Promise<Turn> => {
  const client = OpenCode.make({ baseUrl: brain.url, headers: { authorization: brain.auth } })
  const binding: Hand = { ...hand.hand!, url: brain.reach(hand.hand!.url) }
  const id = sessionID ?? (await createSession({ url: brain.url, auth: brain.auth, fetch }, { title: `w6 ${values.load}`, model: { id: model.id, providerID: "scripted" }, directory: hand.directory, hand: binding })).id
  const started = Date.now()
  const attempt = async (text: string) => {
    try {
      await client.session.prompt({ sessionID: id, text }, { signal: AbortSignal.timeout(timeoutMs) })
      await client.experimental.session.wait({ sessionID: id }, { signal: AbortSignal.timeout(timeoutMs) })
      const last = (await client.message.list({ sessionID: id, limit: 1, order: "desc" })).data as Array<{ type: string; outcome?: string }>
      return last[0]?.type === "idle" && last[0].outcome === "succeeded" ? undefined : `ended: ${JSON.stringify(last[0]).slice(0, 200)}`
    } catch (error) {
      return String(error).slice(0, 300)
    }
  }
  const error = await attempt(prompt)
  if (!error) return { sessionID: id, outcome: "ok", ms: Date.now() - started }
  // A dropped request can hide a turn that still finishes: wait up to 2 min for it to end in success by itself.
  const succeeded = async () => {
    const last = (await client.message.list({ sessionID: id, limit: 1, order: "desc" })).data as Array<{ type: string; outcome?: string }>
    return last[0]?.type === "idle" && last[0].outcome === "succeeded"
  }
  for (const deadline = Date.now() + 120_000; Date.now() < deadline; await Bun.sleep(2_000))
    if (await succeeded().catch(() => false)) return { sessionID: id, outcome: "continues by itself", error, ms: Date.now() - started }
  const nudgeError = await attempt("script:w1")
  return { sessionID: id, outcome: nudgeError ? "does not continue" : "continues after a nudge", error, ...(nudgeError && { nudgeError }), ms: Date.now() - started }
}

const where = (brain: Brain) => brain.where!().catch((error) => ({ error: String(error).slice(0, 200) }))
const heap = async (brain: Brain) => (values.target !== "prod" ? (await brain.footprint()).isolateHeapMiB : undefined)

/** local: a Mac hand process behind a 20 ms Toxiproxy link; otherwise an EC2 hand. */
const startHandFor = async (): Promise<StartedHand> => {
  if (!local) return startEc2Hand(undefined as never)
  const started = await startMacHand({ url: "http://127.0.0.1" } as Brain)
  const link = await toxiproxy!.link("hand", started.hand!.url, 20)
  return { ...started, hand: { ...started.hand!, url: link.url } }
}
const hand = await startHandFor()
try {
  for (let run = 0; run < Number(values.runs); run++) {
    switch (values.load) {
      case "L1": {
        for (const count of [1, 2, 3, 4, 6, 8, 12, 16, 24, 32]) {
          const brain = await startBrain()
          const before = await where(brain)
          const results = await Promise.all(Array.from({ length: count }, () => turn(brain, hand, "script:w3")))
          await write({ run, step: count, outcomes: results.map((result) => result.outcome), errors: results.flatMap((result) => result.error ?? []).slice(0, 3), before, after: await where(brain), heapMiB: await heap(brain) })
          await brain.stop()
          if (results.every((result) => result.outcome === "does not continue")) break
        }
        break
      }
      case "L2": {
        for (const count of [1, 5, 10, 25, 50]) {
          const brains = await Promise.all(Array.from({ length: count }, (_, index) => startBrain(`l2-${run}-${count}-${index}-${Date.now()}`)))
          const results = await Promise.all(brains.map((brain) => turn(brain, hand, "script:w3")))
          const places = await Promise.all(brains.map(where))
          await write({ run, step: count, outcomes: results.map((result) => result.outcome), isolates: [...new Set(places.map((place) => (place as { isolate?: string }).isolate))].length, colos: [...new Set(places.map((place) => (place as { colo?: string }).colo))] })
          await Promise.all(brains.map((brain) => brain.stop()))
        }
        break
      }
      case "L3": {
        const brain = await startBrain()
        let sessionID: string | undefined
        // BH_L3_MAX lowers the 2,000-call bound (W6 local stopped at 1,200: production fails at ~1,000).
        for (let calls = 100; calls <= Number(process.env.BH_L3_MAX ?? 2_000); calls += 100) {
          const result = await turn(brain, hand, `script:repeat ${JSON.stringify({ n: 100, tool: "shell", input: { command: "head -c 10240 /dev/zero | tr '\\0' x; echo" } })}`, 600_000, sessionID)
          sessionID = result.sessionID
          await write({ run, step: calls, outcome: result.outcome, error: result.error, ms: result.ms, where: await where(brain), heapMiB: await heap(brain) })
          if (result.outcome === "does not continue") break
        }
        await brain.stop()
        break
      }
      case "L4": {
        for (const count of [50, 100, 250, 500, 1_000, 2_000, 4_000]) {
          const brain = await startBrain()
          const result = await turn(brain, hand, `script:repeat ${JSON.stringify({ n: count, tool: "shell", input: { command: "true" } })}`, 1_800_000)
          await write({ run, step: count, outcome: result.outcome, error: result.error, ms: result.ms, where: await where(brain), heapMiB: await heap(brain) })
          await brain.stop()
          if (result.outcome === "does not continue") break
        }
        break
      }
      case "L5": {
        for (const via of ["shell", "read", "mcp"] as const)
          for (const mb of [0.1, 1, 5, 10, 25, 50]) {
            const bytes = Math.round(mb * 1_048_576)
            const steps =
              via === "shell"
                ? [{ tool: "shell", input: { command: `head -c ${bytes} /dev/zero | tr '\\0' x; echo` } }]
                : via === "read"
                  ? [{ tool: "shell", input: { command: `head -c ${bytes} /dev/zero | tr '\\0' x > big.txt` } }, { tool: "read", input: { path: "big.txt" } }]
                  : [{ tool: "execute", input: { code: `const r = await tools.probe.blob({ bytes: ${bytes} }); return String(JSON.stringify(r).length)` } }]
            const brain = await startBrain()
            const result = await turn(brain, hand, `script:steps ${JSON.stringify({ steps })}`)
            await write({ run, via, step: mb, outcome: result.outcome, error: result.error, ms: result.ms, where: await where(brain), heapMiB: await heap(brain) })
            await brain.stop()
          }
        break
      }
      case "L6": {
        for (let count = 1; count <= 10; count++) {
          const brain = await startBrain()
          const streams = Array.from({ length: count }, () => ({ tool: "shell", input: { command: "for i in $(seq 20); do echo tick; sleep 1; done", background: true } }))
          const result = await turn(brain, hand, `script:steps ${JSON.stringify({ steps: [...streams, { tool: "shell", input: { command: "true" } }] })}`)
          await write({ run, step: count, outcome: result.outcome, error: result.error, ms: result.ms, where: await where(brain) })
          await brain.stop()
        }
        break
      }
      case "L7": {
        for (const idleMs of [10_000, 60_000, 300_000, 900_000]) {
          const brain = await startBrain()
          const first = await turn(brain, hand, "script:w1")
          const before = await where(brain)
          await Bun.sleep(idleMs)
          const started = Date.now()
          const second = await turn(brain, hand, "script:w1", 120_000, first.sessionID)
          await write({ run, step: idleMs / 1000, outcome: second.outcome, error: second.error, wakeTurnMs: Date.now() - started, before, after: await where(brain) })
          await brain.stop()
        }
        break
      }
      default:
        throw new Error(`unknown load ${values.load}; known: L1–L7`)
    }
  }
} finally {
  await hand.stop()
  localModel?.stop()
  await toxiproxy?.stop()
}
await Bun.write(done, `${new Date().toISOString()}\n`)
process.exit(0)
