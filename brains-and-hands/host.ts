// The brain host: opencode 2.4.4's HTTP routes in one Bun process, with the `hand` workspace provider (driver.ts).
// Every brain placement runs this same program, so cells differ only in where it runs.
//
//   runner ── opencode HTTP API (Basic opencode:<password>) ──▶ host.ts ── driver.ts ── HTTP ──▶ hand.ts
//          ── POST /bh/sessions ──────────────────────────────▶ creates a session, on a hand or on this machine
//          ── POST /bh/replay ────────────────────────────────▶ restores a session from its copied events (F4 fix)
//          ── GET  /bh/instruction-blobs?hash=… ───────────────▶ the instruction blobs its events name (F4 fix)
//          ── GET  /bh/timings?session=…&nonce=… ──────────────▶ #2's brain-internal times (timing.ts)
//          ── POST /bh/ping {url} ─────────────────────────────▶ the brain's own round trip to a hand or the model
//          ── POST /bh/rebind {workspaceID, binding} ──────────▶ points a session's workspace at a replaced hand (F1)
//          ── GET  /bh/where ──────────────────────────────────▶ host name and process, for the smoke test
//          ── GET  /bh/events?session=… ───────────────────────▶ the rerun: the session's step, tool and turn events
//                                                                 with their `created` times, from the bus
//          ── GET  /bh/calls?tag=… | since=… ──────────────────▶ the rerun: the driver's hand calls (driver.ts)
//          ── GET  /bh/lag?since=… ────────────────────────────▶ the rerun: this process's event-loop lag
//          ── POST /bh/prepare {directory} ────────────────────▶ the rerun: copies the fixture (BH_FIXTURE) here
//
// opencode's `serve` takes no workspace driver, so this host builds the routes itself with `ServerFetch.makeWithContext`
// from @opencode/server, which is not a documented API.
//
// Environment: PORT, BRAIN_PASSWORD, BRAIN_CONFIG (opencode config JSON), BRAIN_DATABASE (SQLite path),
// BRAIN_TLS_CERT and BRAIN_TLS_KEY (PEM text, for HTTPS), NODE_EXTRA_CA_CERTS (to trust a hand's test CA). Prints
// {"url": ...} when ready.

import { Bus } from "@opencode/core/bus"
import { Database } from "@opencode/core/database/database"
import { InstructionBlobTable } from "@opencode/core/session/sql"
import { Session } from "@opencode/core/session"
import { SessionRestart } from "@opencode/core/session/execution/restart"
import { Workspace } from "@opencode/core/workspace"
import { WorkspaceDriver } from "@opencode/core/workspace/driver"
import { ServerFetch } from "@opencode/server/fetch"
import { Cause, Context, Effect, Exit, Scope, Stream } from "effect"
import { cp, rm } from "node:fs/promises"
import os from "node:os"
import { calls, createSession, handProvider, handWorkspaceDriver, type CreateSession, type Hand, type Replay } from "./driver.js"
import { checkFixture } from "./hand.js"
import { after, lagSampler, sinceOf } from "./stats.js"

/** A session event the rerun times: its type, `created` on this brain's clock, the tool call ID, and a failure's message. */
export type SessionEvent = { type: string; created: number; id?: string; tool?: string; error?: string }

/**
 * The event types the rerun keeps: steps, tool calls (input.started carries the tool's name), model retries (a 429
 * makes the batch void) and the turn's end. Text deltas are left out.
 */
const timedEvent = /^session\.(step\.(started|first-token|ended|failed)|tool\.(input\.started|called|success|failed)|retry\.scheduled|execution\.)/

export type { Replay }
import { notePrompt, pingResponse, timedFetch, timingsResponse } from "./timing.js"

const overrides = [WorkspaceDriver.node.replace(WorkspaceDriver.registryNode({ [handProvider]: handWorkspaceDriver }))]

export const startHost = async (input: { port: number; password: string; config: string; database: string; tls?: { cert: string; key: string } }) => {
  const scope = Effect.runSync(Scope.make())
  const { handler, context } = await Effect.runPromise(
    ServerFetch.makeWithContext(
      {
        password: input.password,
        app: { name: "brains-hands", version: "2.4.4" },
        database: { path: input.database },
        // Keeps event payloads, so session.log can replay a session and the F4 fix has rows to copy.
        events: { persist: true },
        config: { content: input.config },
        fs: { filewatcher: false },
        fetch: timedFetch,
      },
      { overrides },
    ).pipe(Scope.provide(scope)),
  )
  const services = context as Context.Context<Workspace.Service | Session.Service | Bus.Service | SessionRestart.Service | Database.Service>
  const workspaces = Context.get(services, Workspace.Service)
  const sessions = Context.get(services, Session.Service)
  const bus = Context.get(services, Bus.Service)
  const restart = Context.get(services, SessionRestart.Service)
  const { db } = Context.get(services, Database.Service)

  /**
   * A session's system-prompt instructions are blobs in the instruction_blob table, outside the event log; its events
   * name them by hash. The F4 fix copies them with the events. The table is small, so this reads it whole.
   */
  const instructionBlobs = (hashes: string[]) =>
    db
      .select()
      .from(InstructionBlobTable)
      .all()
      .pipe(Effect.map((rows) => Object.fromEntries(rows.filter((row) => hashes.includes(row.hash)).map((row) => [row.hash, row.value]))))

  /**
   * The F4 fix's restore: re-attaches the session's workspace under its old ID, replays the copied events in order, and
   * resumes interrupted turns as a brain does when it boots.
   */
  const replay = (body: Replay) =>
    Effect.gen(function* () {
      if (body.workspace) yield* workspaces.attach({ id: body.workspace.id as never, provider: handProvider, binding: body.workspace.binding })
      const blobs = Object.entries(body.blobs ?? {}).map(([hash, value]) => ({ hash: hash as never, value: value as never }))
      if (blobs.length) yield* db.insert(InstructionBlobTable).values(blobs).onConflictDoNothing().run()
      // A new brain has no project row for the session's location yet; resolving the location makes it, as a boot does.
      const events = [...body.events].sort((a, b) => a.durable.seq - b.durable.seq)
      const created = events.find((event) => event.type === "session.created")
      const location = created?.data.location as { directory: string; workspaceID?: string } | undefined
      if (created && location) {
        const probe = (yield* sessions.create({ title: "brains-hands replay", location } as never)) as { id: string; projectID: string }
        yield* sessions.remove(probe.id as never)
        if (probe.projectID !== created.data.projectID) created.data = { ...created.data, projectID: probe.projectID }
      }
      for (const event of events)
        // The log gives a type and its version; the bus keys durable definitions by both, as `<type>.<version>`.
        yield* bus.replay({ id: event.id as never, type: Bus.versionedType(event.type, event.durable.version), created: event.created, seq: event.durable.seq, aggregateID: event.durable.aggregateID, data: event.data }, { publish: false })
      yield* restart.resumeSuspendedSessions.pipe(Effect.provideContext(context as Context.Context<never>), Effect.forkDetach)
      return { replayed: body.events.length }
    })
  const authorization = `Basic ${btoa(`opencode:${input.password}`)}`

  const lag = lagSampler()
  const sessionEvents = new Map<string, SessionEvent[]>()
  Effect.runFork(
    Stream.runForEach(bus.subscribe(), (event) =>
      Effect.sync(() => {
        if (!timedEvent.test(event.type)) return
        const data = event.data as { sessionID?: string; id?: string; name?: string; tool?: string; error?: { message?: string } }
        if (!data.sessionID) return
        const list = sessionEvents.get(data.sessionID) ?? []
        if (!list.length) sessionEvents.set(data.sessionID, list)
        list.push({ type: event.type, created: (event as { created: number }).created, ...(data.id && { id: data.id }), ...((data.tool ?? data.name) && { tool: data.tool ?? data.name }), ...(data.error && { error: (data.error.message ?? JSON.stringify(data.error)).slice(0, 300) }) })
      }),
    ).pipe(Scope.provide(scope)),
  )

  const server = Bun.serve({
    port: input.port,
    hostname: process.env.BRAIN_HOST ?? "127.0.0.1",
    idleTimeout: 0,
    ...(input.tls && { tls: input.tls }),
    fetch: async (request) => {
      const url = new URL(request.url)
      notePrompt(request)
      if (url.pathname.startsWith("/bh/") && url.pathname !== "/bh/sessions" && request.headers.get("authorization") !== authorization) return new Response("unauthorized", { status: 401 })
      if (url.pathname === "/bh/timings") return timingsResponse(url)
      if (url.pathname === "/bh/ping" && request.method === "POST") return pingResponse(request)
      if (url.pathname === "/bh/where") return Response.json({ host: os.hostname(), pid: process.pid, uptimeS: Math.round(process.uptime()) })
      if (url.pathname === "/bh/events") return Response.json(sessionEvents.get(url.searchParams.get("session") ?? "") ?? [])
      if (url.pathname === "/bh/calls") {
        const tag = url.searchParams.get("tag")
        return Response.json(tag ? calls.items.filter((call) => call.tag === tag) : calls.items.filter((call) => call.start >= sinceOf(url)))
      }
      if (url.pathname === "/bh/lag") return Response.json(after(lag.items, sinceOf(url)))
      if (url.pathname === "/bh/prepare" && request.method === "POST") {
        const { directory } = (await request.json()) as { directory: string }
        if (!process.env.BH_FIXTURE) return new Response("BH_FIXTURE is not set", { status: 500 })
        await rm(directory, { recursive: true, force: true })
        await cp(process.env.BH_FIXTURE, directory, { recursive: true })
        return new Response(null, { status: 204 })
      }
      if (url.pathname === "/bh/check" && request.method === "POST") return Response.json(await checkFixture(((await request.json()) as { directory: string }).directory))
      if (url.pathname === "/bh/rebind" && request.method === "POST") {
        const body = (await request.json()) as { workspaceID: string; binding: Hand }
        await Effect.runPromise(workspaces.attach({ id: body.workspaceID as never, provider: handProvider, binding: body.binding }))
        return new Response(null, { status: 204 })
      }
      if (url.pathname === "/bh/sessions" && request.method === "POST") {
        if (request.headers.get("authorization") !== authorization) return new Response("unauthorized", { status: 401 })
        try {
          const services = { attach: (input: { provider: string; binding: Hand }) => workspaces.attach(input), create: (input: never) => sessions.create(input) }
          return Response.json(await Effect.runPromise(createSession(services, (await request.json()) as CreateSession)))
        } catch (error) {
          return new Response(String(error), { status: 500 })
        }
      }
      if (url.pathname === "/bh/instruction-blobs" && request.method === "GET") {
        if (request.headers.get("authorization") !== authorization) return new Response("unauthorized", { status: 401 })
        return Response.json(await Effect.runPromise(instructionBlobs(url.searchParams.getAll("hash"))))
      }
      if (url.pathname === "/bh/replay" && request.method === "POST") {
        if (request.headers.get("authorization") !== authorization) return new Response("unauthorized", { status: 401 })
        const exit = await Effect.runPromiseExit(replay((await request.json()) as Replay))
        if (Exit.isSuccess(exit)) return Response.json(exit.value)
        // The database's own message sits a few causes down; return each message in the chain.
        const messages: string[] = []
        for (let error: unknown = Cause.squash(exit.cause); error && messages.length < 6; error = (error as { cause?: unknown }).cause)
          messages.push(error instanceof Error ? error.message.split("\n")[0]!.replace(/insert into[\s\S]*/, "insert …") : String(error))
        return new Response(messages.join(" ← "), { status: 500 })
      }
      return handler(request)
    },
  })
  return {
    url: `${input.tls ? "https" : "http"}://${server.hostname}:${server.port}`,
    stop: async () => {
      server.stop(true)
      await Effect.runPromise(Scope.close(scope, Exit.void))
    },
  }
}

if (import.meta.main) {
  const env = (name: string) => process.env[name] ?? (() => { throw new Error(`${name} is not set`) })()
  const tls = process.env.BRAIN_TLS_CERT && process.env.BRAIN_TLS_KEY ? { cert: process.env.BRAIN_TLS_CERT, key: process.env.BRAIN_TLS_KEY } : undefined
  const host = await startHost({ port: Number(process.env.PORT ?? 0), password: env("BRAIN_PASSWORD"), config: env("BRAIN_CONFIG"), database: env("BRAIN_DATABASE"), tls })
  console.log(JSON.stringify({ url: host.url }))
}
