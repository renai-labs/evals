// Part A (rerun.md 5.1, TODO 1): first token for an EC2 brain with a Mac hand. W1: a plain prompt, 100 sessions
// after 5 warm-up, then the same with one stdio MCP server (started on the hand).
//
//   runner (us-east-1) ── prompt ──▶ Fargate brain ── hand calls over the quick tunnel ──▶ hand.ts on the Mac
//
// The Mac hand and its tunnel run on the laptop (launch.ts mac-hand); the runner gets its URL and token in the config.
// Times are on the brain's clock: A prompt in → model request out, B → first chunk in, C → first token.

import { appendFile, mkdir } from "node:fs/promises"
import { runBatch } from "./batch.js"
import { startFargate, type FleetConfig } from "./fleet.js"

export const runFirstToken = async (input: { config: FleetConfig & { brainConfigMcp: string; macHand?: { url: string; token: string; directory: string } }; out: string; model: { id: string; providerID: string }; runs: number; warmup: number; log: (line: string) => void }) => {
  await mkdir(input.out, { recursive: true })
  const file = `${input.out}/A.jsonl`
  const write = (row: object) => appendFile(file, `${JSON.stringify({ run: "A", at: new Date().toISOString(), ...row })}\n`)
  const mac = input.config.macHand
  if (!mac) return void (await write({ kind: "result", skipped: "no Mac hand in the config (launch.ts mac-hand)" }))
  for (const variant of ["plain", "mcp"] as const) {
    const config = { ...input.config, brainConfig: variant === "mcp" ? input.config.brainConfigMcp : input.config.brainConfig }
    const brain = await startFargate(config, { name: `a-brain-${variant}`, region: "east", role: "brain", procs: 1, vcpu: 1, memoryMiB: 2048 })
    try {
      const hand = { machine: "mac", index: 0, url: mac.url, reach: mac.url, token: mac.token }
      // 5.1's check: the tunnel answers before the run starts.
      const ping = await fetch(`${brain.brains[0]!.url}/bh/ping`, { method: "POST", headers: { authorization: brain.brains[0]!.auth, "content-type": "application/json" }, body: JSON.stringify({ url: `${mac.url}/bh/noop`, headers: { authorization: `Bearer ${mac.token}` } }) }).then((response) => response.json() as Promise<{ medianMs: number; status: unknown }>)
      await write({ kind: "rtt", variant, brainToHandMs: ping.medianMs, status: ping.status })
      if (ping.status !== 204) throw new Error(`the tunnel to the Mac hand answered ${ping.status}`)
      for (let run = 0; run < input.warmup + input.runs; run++) {
        const batch = await runBatch({ placements: [{ brain: brain.brains[0]!, hand, directory: `${mac.directory}/a-${variant}-${run}` }], model: input.model, timeoutMs: 120_000, prompt: "Reply with the single word: done." })
        const row = batch.rows[0]!
        const raw = batch.raw[0]!
        const firstToken = raw.events.find((event) => event.type === "session.step.first-token")?.created
        const timing = raw.timing
        await write({
          variant,
          run: run - input.warmup,
          warmup: run < input.warmup,
          ok: row.ok,
          ...(row.failure && { failure: row.failure }),
          firstToken: row.firstToken,
          ...(timing.promptIn && timing.modelOut && { a: timing.modelOut - timing.promptIn }),
          ...(timing.modelOut && timing.firstChunkIn && { b: timing.firstChunkIn - timing.modelOut }),
          ...(firstToken && timing.firstChunkIn && { c: firstToken - timing.firstChunkIn }),
          handCallsBeforeModel: row.handCallsBeforeModel,
        })
      }
      input.log(`A ${variant}: done`)
    } finally {
      await brain.stop()
    }
  }
}

if (import.meta.main) {
  const { parseArgs } = await import("node:util")
  const { values } = parseArgs({ options: { out: { type: "string", default: "/tmp/rerun" }, runs: { type: "string", default: "100" }, warmup: { type: "string", default: "5" } } })
  const config = JSON.parse(process.env.BH_RUNNER ?? "{}")
  config.gatewayKey = process.env.GATEWAY_API_KEY ?? config.gatewayKey
  config.e2bKey = process.env.E2B_API_KEY ?? config.e2bKey
  await runFirstToken({ config, out: values.out!, model: config.model, runs: Number(values.runs), warmup: Number(values.warmup), log: (line) => console.log(line) })
  process.exit(0)
}
