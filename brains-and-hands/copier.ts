// The session-log copier for R1: runs on the EC2 box next to Postgres and pulls each followed brain's session log.
//
//   runner ── POST /follow {brain, auth, sessionID} ──▶ copier ── session.log follow ──▶ brain
//                                                         └── insert event, instruction_blob ──▶ Postgres
//   runner ── GET /replay/<sessionID> ──▶ copier ── {events, blobs}: the body of the new brain's POST /bh/replay
//   runner ── GET /count/<sessionID>  ──▶ copier ── events copied so far
//
// Ren pushes events to its log instead (ren/packages/cell/README.md, Sync), so the log at fault time can differ.
// Environment: PORT, LOG_KEY (Bearer for every route), DATABASE_URL.

import { OpenCode } from "@opencode/client"
import { SQL } from "bun"

const key = process.env.LOG_KEY ?? (() => { throw new Error("LOG_KEY is not set") })()
const sql = new SQL(process.env.DATABASE_URL ?? (() => { throw new Error("DATABASE_URL is not set") })())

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

/** Followed sessions, so a second /follow for the same session does nothing. */
const following = new Map<string, AbortController>()

const follow = (input: { brain: string; auth: string; sessionID: string }) => {
  const abort = new AbortController()
  following.set(input.sessionID, abort)
  const client = OpenCode.make({ baseUrl: input.brain, headers: { authorization: input.auth } })
  void (async () => {
    let after: number | undefined
    // A brain that restarts drops the stream: follow again from the last copied event until told to stop.
    while (!abort.signal.aborted) {
      try {
        for await (const item of client.experimental.session.log({ sessionID: input.sessionID, follow: true, ...(after !== undefined && { after }) }, { signal: abort.signal })) {
          if (item.type === "log.synced" || !("durable" in item)) continue
          if (item.type === "session.instructions.updated") {
            const hashes = Object.values((item.data as { delta: Record<string, string> }).delta).filter((hash) => hash !== "removed")
            const blobs = (await (await fetch(`${input.brain}/bh/instruction-blobs?${hashes.map((hash) => `hash=${hash}`).join("&")}`, { headers: { authorization: input.auth } })).json()) as Record<string, unknown>
            for (const [hash, value] of Object.entries(blobs)) await sql`insert into instruction_blob ${sql({ hash, value })} on conflict do nothing`
          }
          await sql`insert into event ${sql({ aggregate_id: item.durable.aggregateID, seq: item.durable.seq, payload: item })} on conflict do nothing`
          after = item.durable.seq
        }
      } catch {}
      await Bun.sleep(500)
    }
  })()
}

Bun.serve({
  port: Number(process.env.PORT ?? 4400),
  hostname: "0.0.0.0",
  idleTimeout: 0,
  fetch: async (request) => {
    if (request.headers.get("authorization") !== `Bearer ${key}`) return new Response("unauthorized", { status: 401 })
    const url = new URL(request.url)
    const [, route, sessionID] = url.pathname.split("/")
    if (route === "follow" && request.method === "POST") {
      const body = (await request.json()) as { brain: string; auth: string; sessionID: string }
      if (!following.has(body.sessionID)) follow(body)
      return new Response(null, { status: 204 })
    }
    if (route === "unfollow" && sessionID) {
      following.get(sessionID)?.abort()
      following.delete(sessionID)
      return new Response(null, { status: 204 })
    }
    if (route === "count" && sessionID) return Response.json({ events: Number((await sql`select count(*) as n from event where aggregate_id = ${sessionID}`)[0].n) })
    if (route === "replay" && sessionID) {
      const rows = await sql`select payload from event where aggregate_id = ${sessionID} order by seq`
      const blobs = await sql`select hash, value from instruction_blob`
      return Response.json({ events: rows.map((row: { payload: unknown }) => row.payload), blobs: Object.fromEntries(blobs.map((row: { hash: string; value: unknown }) => [row.hash, row.value])) })
    }
    return new Response("not found", { status: 404 })
  },
})
console.log(JSON.stringify({ url: `http://0.0.0.0:${process.env.PORT ?? 4400}` }))
