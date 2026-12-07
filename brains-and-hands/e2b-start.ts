// #4 on E2B: sandbox create and resume, for the hand and the brain template.
//
//   create  Sandbox.create → hand.ts answers through the sandbox URL (hand), or host.ts answers (brain)
//   resume  pause → Sandbox.connect → the hand's file, its background process and (brain) its session are still there
//
// 20 creates and 20 resumes; 100 when the median of runs 11–20 differs from runs 1–10 by more than 10%.
//
//   bun e2b-start.ts --template hand [--runs 20]

import { randomBytes } from "node:crypto"
import { mkdir } from "node:fs/promises"
import path from "node:path"
import { parseArgs } from "node:util"
import { Sandbox } from "e2b"
import { createSandbox, root, sandboxExec } from "./brain.js"
import { e2bKey } from "./cloud.js"
import { handToken } from "./hand.js"

const { values } = parseArgs({ options: { template: { type: "string", default: "hand" }, runs: { type: "string", default: "20" }, out: { type: "string", default: "runs/cloud" } } })
const template = values.template as "hand" | "brain"
// runs/cloud/control/skip: "e2b-start:<template>" when another runner took it over.
const skipFile = Bun.file(`${root}/runs/cloud/control/skip`)
if ((await skipFile.exists()) && (await skipFile.text()).split("\n").includes(`e2b-start:${template}`) && !process.env.BH_OWNER) {
  console.log(`e2b-start ${template} taken over; skipping`)
  process.exit(0)
}
const folder = path.resolve(root, values.out)
await mkdir(folder, { recursive: true })
const out = `${folder}/e2b-start-${template}-${new Date().toISOString().replace(/[:.]/g, "-")}.jsonl`

/** Starts the template's program and waits until its URL answers 401 (it is up and checks auth). */
const startProgram = async (sandbox: Sandbox) => {
  const key = randomBytes(32).toString("hex")
  const port = template === "hand" ? 4100 : 4200
  const command = template === "hand" ? "exec bun /opt/hand/hand.ts" : "exec bun /opt/bh/brains-and-hands/host.ts"
  const envs: Record<string, string> =
    template === "hand"
      ? { HAND_KEY: key, HAND_HOST: "0.0.0.0", PORT: "4100" }
      : { BRAIN_PASSWORD: key, BRAIN_CONFIG: JSON.stringify({ autoupdate: false, share: "disabled" }), BRAIN_DATABASE: "/home/user/opencode.db", BRAIN_HOST: "0.0.0.0", PORT: "4200", HOME: "/home/user" }
  await sandbox.commands.run(`mkdir -p /home/user/work && cd /home/user/work && ${command} >> /tmp/program.log 2>&1`, { background: true, envs, timeoutMs: 0 })
  const url = `https://${sandbox.getHost(port)}`
  const probe = template === "hand" ? url : `${url}/bh/sessions`
  for (let attempt = 0; ; attempt++) {
    const status = await fetch(probe, { method: template === "hand" ? "GET" : "POST" }).then((response) => response.status).catch(() => 0)
    if (status === 401) return { url, key }
    if (attempt > 300) throw new Error("the program did not answer within 60 s")
    await Bun.sleep(200)
  }
}

const write = async (row: object) => Bun.write(out, `${(await Bun.file(out).text().catch(() => ""))}${JSON.stringify({ at: new Date().toISOString(), template, ...row })}\n`)

const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? NaN

const runOnce = async (run: number) => {
  // Create: API call → program answers.
  const begun = Date.now()
  const sandbox = await createSandbox(template)
  const created = Date.now()
  try {
    const { url, key } = await startProgram(sandbox)
    const ready = Date.now()
    // State to survive the pause: a file, a background process, and (brain) a session.
    await sandbox.files.write("/home/user/work/marker.txt", "bh-marker")
    await sandbox.commands.run("nohup sleep 3600 >/dev/null 2>&1 &")
    let sessionID: string | undefined
    if (template === "brain") {
      const response = await fetch(`${url}/bh/sessions`, { method: "POST", headers: { authorization: `Basic ${btoa(`opencode:${key}`)}`, "content-type": "application/json" }, body: JSON.stringify({ title: "resume", model: { id: "none", providerID: "none" }, directory: "/home/user/work" }) })
      sessionID = response.ok ? ((await response.json()) as { id: string }).id : undefined
    }
    await sandbox.pause()
    const resumeBegun = Date.now()
    const resumed = await Sandbox.connect(sandbox.sandboxId, { apiKey: await e2bKey() })
    const connected = Date.now()
    // The program kept running through the pause, so its URL answers again without a restart.
    for (let attempt = 0; ; attempt++) {
      const status = await fetch(template === "hand" ? url : `${url}/bh/sessions`, { method: template === "hand" ? "GET" : "POST" }).then((response) => response.status).catch(() => 0)
      if (status === 401) break
      if (attempt > 300) throw new Error("the program did not answer within 60 s of resume")
      await Bun.sleep(200)
    }
    const answered = Date.now()
    const file = (await sandboxExec(resumed, "cat /home/user/work/marker.txt")).output.includes("bh-marker")
    const process = (await sandboxExec(resumed, "pgrep -f 'sleep 3600'")).code === 0
    const session = template === "brain" && sessionID ? (await fetch(`${url}/api/session/${sessionID}`, { headers: { authorization: `Basic ${btoa(`opencode:${key}`)}` } })).ok : undefined
    const row = { run, ok: true, createMs: created - begun, createToReadyMs: ready - begun, resumeConnectMs: connected - resumeBegun, resumeToReadyMs: answered - resumeBegun, kept: { file, process, ...(session !== undefined && { session }) } }
    await write(row)
    console.log(JSON.stringify(row))
    return row
  } catch (error) {
    await write({ run, ok: false, error: String(error).slice(0, 500) })
    console.error(`run ${run}: ${error}`)
    return undefined
  } finally {
    await sandbox.kill().catch(() => {})
  }
}

const rows = []
let runs = Number(values.runs)
for (let run = 0; run < runs; run++) {
  rows.push(await runOnce(run))
  if (run === 19 && runs === 20) {
    const created = rows.flatMap((row) => (row ? [row.createToReadyMs] : []))
    const first = median(created.slice(0, 10))
    const second = median(created.slice(10, 20))
    if (Math.abs(second - first) / first > 0.1) {
      console.log(`median(11–20) ${second} ms differs from median(1–10) ${first} ms by more than 10%: extending to 100`)
      runs = 100
    }
  }
}
process.exit(0)
