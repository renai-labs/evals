// Network delays: every local link of a cell goes through Toxiproxy, which delays the data in each direction by half
// the round trip, with ±10% jitter (README section 5).
//
//   runner ── client link ──▶ toxiproxy ──▶ brain ── hand link ──▶ toxiproxy ──▶ hand
//
// Toxiproxy takes whole milliseconds, so a round trip under 2 ms is modelled as 0 and labelled so in each row.

/** A round trip in milliseconds, where it comes from, and whether it is a measurement elsewhere or an assumption. */
export type Delay = { rttMs: number; source: string; kind: "measured elsewhere" | "assumed" | "same machine" }

const sameMachine: Delay = { rttMs: 0, source: "same machine", kind: "same machine" }

/** User → brain. The user is on the US West Coast. */
export const clientDelay: Record<string, Delay> = {
  mac: sameMachine,
  ecs: { rttMs: 65, source: "RIPE Atlas, Seattle → Ashburn, 2026-09-30", kind: "measured elsewhere" },
  e2b: { rttMs: 65, source: "RIPE Atlas, Seattle → Ashburn, 2026-09-30", kind: "measured elsewhere" },
  "do-east": { rttMs: 77, source: "65 ms + 9–14 ms Worker overhead (Context Mode), midpoint", kind: "measured elsewhere" },
  "do-west": { rttMs: 13, source: "a nearby Cloudflare location plus the Durable Object hop, 10–15 ms, midpoint", kind: "assumed" },
}

/** Brain → hand, by `<brain>+<hand>`. A hand on the brain's own machine has no link. */
export const handDelay: Record<string, Delay> = {
  "mac+mac": sameMachine,
  "mac+ecs": { rttMs: 65, source: "Seattle → Ashburn", kind: "measured elsewhere" },
  "mac+e2b": { rttMs: 65, source: "Seattle → Ashburn", kind: "measured elsewhere" },
  "ecs+ecs": { rttMs: 0, source: "AWS us-east-1 same zone, 0.3 ms, modelled as 0", kind: "measured elsewhere" },
  "ecs+e2b": { rttMs: 2, source: "a different AWS account in the same region, 1–2 ms", kind: "assumed" },
  "e2b+ecs": { rttMs: 2, source: "a different AWS account in the same region, 1–2 ms", kind: "assumed" },
  "ecs+mac": { rttMs: 75, source: "65 ms + about 10 ms for the tunnel hop", kind: "assumed" },
  "e2b+mac": { rttMs: 75, source: "65 ms + about 10 ms for the tunnel hop", kind: "assumed" },
  "do-east+ecs": { rttMs: 2, source: "Cloudflare placement docs, 1–3 ms, midpoint", kind: "measured elsewhere" },
  "do-west+ecs": { rttMs: 60, source: "PacketFabric, Seattle/San Francisco → Washington DC", kind: "measured elsewhere" },
  "do-east+mac": { rttMs: 75, source: "65 ms + about 10 ms for the tunnel hop", kind: "assumed" },
  "do-west+mac": { rttMs: 15, source: "both on the West Coast, 10–20 ms, midpoint", kind: "assumed" },
}

/** `profile` applies the table; `zero` keeps every link but adds no delay, to separate processing from network time. */
export type DelayMode = "profile" | "zero"

export const startToxiproxy = async () => {
  const apiPort = await freePort()
  const server = Bun.spawn(["toxiproxy-server", "-host", "127.0.0.1", "-port", String(apiPort)], { stdout: "ignore", stderr: "ignore" })
  const api = `http://127.0.0.1:${apiPort}`
  for (let attempt = 0; ; attempt++) {
    if (await fetch(`${api}/version`).then((response) => response.ok).catch(() => false)) break
    if (attempt > 50) throw new Error("toxiproxy did not start within 5 s")
    await Bun.sleep(100)
  }
  const call = async (path: string, body?: object, method = "POST") => {
    // No connection reuse: a call after a long idle wait (the 60 s link cut) would otherwise meet a socket Toxiproxy
    // already closed, and fail with ECONNRESET. One retry covers a reset that still happens.
    const send = () => fetch(`${api}${path}`, { method, headers: { connection: "close" }, keepalive: false, ...(body && { body: JSON.stringify(body) }) })
    const response = await send().catch(send)
    if (!response.ok) throw new Error(`toxiproxy ${method} ${path} answered ${response.status}: ${await response.text()}`)
    return response.status === 204 ? undefined : ((await response.json()) as { listen: string })
  }
  return {
    /**
     * A delayed link to `upstream` (a URL). Returns the URL to use instead. `cut` and `restore` drop and bring back
     * the link, for the F5 and F6 fault tests; `retarget` moves it to a replaced hand (F1).
     */
    link: async (name: string, upstream: string, rttMs: number) => {
      const target = new URL(upstream)
      const proxy = (await call("/proxies", { name, listen: "127.0.0.1:0", upstream: `${target.hostname}:${target.port}`, enabled: true }))!
      const half = Math.round(rttMs / 2)
      if (half > 0)
        for (const stream of ["upstream", "downstream"])
          await call(`/proxies/${name}/toxics`, { name: `latency-${stream}`, type: "latency", stream, toxicity: 1, attributes: { latency: half, jitter: Math.round(half / 10) } })
      const url = new URL(upstream)
      url.port = proxy.listen.split(":").at(-1)!
      return {
        url: url.toString().replace(/\/$/, ""),
        cut: () => call(`/proxies/${name}`, { enabled: false }),
        restore: () => call(`/proxies/${name}`, { enabled: true }),
        /** Points the link at a new upstream, so a replaced hand keeps its old address. */
        retarget: (upstream: string) => {
          const next = new URL(upstream)
          return call(`/proxies/${name}`, { upstream: `${next.hostname}:${next.port}` })
        },
      }
    },
    stop: async () => {
      server.kill()
      await server.exited
    },
  }
}

const freePort = async () => {
  const server = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data: () => {} } })
  const port = server.port
  server.stop(true)
  return port
}
