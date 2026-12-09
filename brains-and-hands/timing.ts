// Brain-internal timing for #1 and #2, on the brain's own clock. Shared by host.ts and the Durable Object brain.
//
//   prompt in ──A──▶ model request out ──B──▶ first chunk in ──C──▶ session.step.first-token (event `created`)
//
// The runner puts a nonce (`bh-nonce-<hex>`) in the prompt text. The first model request whose body carries it is the
// turn's first call; the wrapper records when it left and when its first body chunk came back. The prompt's arrival
// is recorded by session ID from the request path. GET /bh/timings returns both. The brain passes `timedFetch` as
// opencode's `fetch` server option.
//
// In a Durable Object, Date.now() only advances across I/O, so A and C there read close to 0 (known limit).

/**
 * The turn's first model call (modelOut, firstChunkIn, modelStatus), and every model call of the session in `calls`:
 * later requests carry the nonce too, because the first user message stays in the history.
 */
export type Timing = { promptIn?: number; modelOut?: number; firstChunkIn?: number; modelStatus?: number; calls?: ModelCallTiming[] }

/** One model request on the brain's clock: sent, first body chunk in, body ended. */
export type ModelCallTiming = { out: number; firstChunk?: number; end?: number; status?: number }

const byNonce = new Map<string, Timing>()
const promptIn = new Map<string, number>()
const limit = 2_000

const remember = <V>(map: Map<string, V>, key: string, value: V) => {
  map.set(key, value)
  if (map.size > limit) map.delete(map.keys().next().value!)
}

/** The nonce in a request body; opencode sends model bodies as bytes (a Buffer). */
const nonceOf = (body: unknown) => {
  const text = typeof body === "string" ? body : body instanceof Uint8Array ? new TextDecoder().decode(body) : body instanceof ArrayBuffer ? new TextDecoder().decode(new Uint8Array(body)) : undefined
  return text?.match(/bh-nonce-[0-9a-f]{8,}/)?.[0]
}

/**
 * A fetch for opencode's `fetch` server option, which opencode uses for its own requests, model calls included. Calls
 * that carry a nonce are timed; the rest pass through.
 */
export const timedFetch: typeof fetch = Object.assign(
  async (input: RequestInfo | URL, init?: RequestInit) => {
    const nonce = nonceOf(init?.body)
    if (!nonce) return fetch(input, init)
    const existing = byNonce.get(nonce)
    const first = !existing?.modelOut
    const call: ModelCallTiming = { out: Date.now() }
    const timing: Timing = existing ?? {}
    if (first) timing.modelOut = call.out
    ;(timing.calls ??= []).push(call)
    if (!existing) remember(byNonce, nonce, timing)
    const response = await fetch(input, init)
    call.status = response.status
    if (first) timing.modelStatus = response.status
    if (!response.body) return ((call.end = Date.now()), response)
    let seen = false
    const tap = new TransformStream<Uint8Array, Uint8Array>({
      transform: (chunk, controller) => {
        if (!seen) {
          seen = true
          call.firstChunk = Date.now()
          if (first) timing.firstChunkIn = call.firstChunk
        }
        controller.enqueue(chunk)
      },
      flush: () => void (call.end = Date.now()),
    })
    return new Response(response.body.pipeThrough(tap), { status: response.status, statusText: response.statusText, headers: response.headers })
  },
  { preconnect: fetch.preconnect },
)

/** Records a prompt's arrival when `request` is POST /api/session/<id>/prompt. */
export const notePrompt = (request: Request) => {
  if (request.method !== "POST") return
  const match = new URL(request.url).pathname.match(/\/api\/session\/([^/]+)\/prompt$/)
  if (match) remember(promptIn, decodeURIComponent(match[1]!), Date.now())
}

/** GET /bh/timings?session=<id>&nonce=<nonce>. */
export const timingsResponse = (url: URL) =>
  Response.json({ promptIn: promptIn.get(url.searchParams.get("session") ?? ""), ...byNonce.get(url.searchParams.get("nonce") ?? "") } satisfies Timing)

/** POST /bh/ping {url, headers?, count?}: the brain's own median round trip to `url`, e.g. a hand or the model. */
export const pingResponse = async (request: Request) => {
  const { url, headers, count = 5 } = (await request.json()) as { url: string; headers?: Record<string, string>; count?: number }
  const once = async () => {
    const started = Date.now()
    const response = await fetch(url, { headers }).catch((error: unknown) => error)
    if (response instanceof Response) await response.arrayBuffer()
    return { ms: Date.now() - started, status: response instanceof Response ? response.status : String(response) }
  }
  await once()
  const samples = []
  for (let index = 0; index < count; index++) samples.push(await once())
  const sorted = samples.map((sample) => sample.ms).sort((a, b) => a - b)
  return Response.json({ medianMs: sorted[Math.floor(sorted.length / 2)], status: samples.at(-1)!.status })
}
