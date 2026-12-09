// The Durable Object brain: opencode 2.4.4's workerd profile in one Durable Object per name, with the same `hand`
// workspace provider and the same /bh/* routes as host.ts.
//
//   runner ── HTTPS /do/<name>/… ──▶ Worker ── stub.fetch (locationHint "enam") ──▶ Durable Object <name>
//                                                       ├── opencode routes (/api/*)
//                                                       └── driver.ts ── HTTPS ──▶ hand.ts
//
//   POST /do/<name>/bh/init      Bearer ADMIN_KEY, {password, config}: stores them; the object builds opencode from them
//   POST /do/<name>/bh/abort     ctx.abort(): the process-crash fault; storage stays
//   POST /do/<name>/bh/wipe      deletes the object's storage, then aborts
//   GET  /do/<name>/bh/where     colo, isolate ID, object start time, sessions held
//   plus /bh/sessions, /bh/replay, /bh/instruction-blobs, /bh/timings, /bh/ping, /bh/rebind as in host.ts
//
// opencode is built through the SDK's profile hook, so the object keeps the service context and can replay a session
// log (R1) as host.ts does. The same Worker runs under `wrangler dev` for the W6 heap curve.

import { DurableObject } from "cloudflare:workers"
import { Bus } from "@opencode/core/bus"
import { Database } from "@opencode/core/database/database"
import { InstructionBlobTable } from "@opencode/core/session/sql"
import { Session } from "@opencode/core/session"
import { SessionRestart } from "@opencode/core/session/execution/restart"
import { Workspace } from "@opencode/core/workspace"
import { Plugin } from "@opencode/plugin/effect"
import { OpenCode } from "@opencode/sdk/effect"
import { ServerWorkerd } from "@opencode/server/workerd"
import { Cause, Context, Effect, Exit, Scope } from "effect"
import { createSession, handProvider, handWorkspaceDriver, type CreateSession, type Hand, type Replay } from "../driver.js"
import { benchLimit, countPrimes } from "../bench-work.js"
import { notePrompt, pingResponse, timedFetch, timingsResponse } from "../timing.js"

/**
 * One ID for this isolate: two objects that report the same ID share an isolate and its 128 MB (W6 L2). Made on
 * first use: Workers forbid random values at global scope.
 */
let isolate: string | undefined
const isolateID = () => (isolate ??= crypto.randomUUID().slice(0, 8))

/**
 * The probe skills. A Durable Object has no filesystem, so skills go in as strings through a plugin, with the same
 * text as probes/skills.
 */
const probeSkills = Plugin.define({
  id: "brains-hands-probe-skills",
  effect: (context) =>
    context.skill
      .transform((editor) => {
        editor.add({ id: "probe", name: "probe", description: "A probe skill for the brains and hands experiment. Load it only when told to.", path: "/skills/probe/SKILL.md", content: "probe-skill\n" } as never)
        editor.add({ id: "w5", name: "w5", description: "The W5 skill: a reference file and a script. Load it only when told to.", path: "/skills/w5/SKILL.md", content: "w5-skill\nReference: reference.md. Script: scripts/probe.sh.\n" } as never)
      })
      .pipe(Effect.asVoid),
})

type Env = { BRAIN: DurableObjectNamespace<Brain>; ADMIN_KEY: string; GATEWAY_API_KEY?: string; BH_FAKE_CLOUD_KEY?: string }

type Init = { password: string; config: Record<string, unknown> }

type Services = Workspace.Service | Session.Service | Bus.Service | SessionRestart.Service | Database.Service

type Built = { handler: (request: Request) => Promise<Response>; context: Context.Context<Services>; sdk: OpenCode.Interface; alarm: () => Promise<void> }

const basic = (password: string) => `Basic ${btoa(`opencode:${password}`)}`

/** {env:NAME} in the config is filled from the Worker's variables, as opencode does from the environment. */
const fillEnv = (config: Record<string, unknown>, env: Env) =>
  JSON.parse(JSON.stringify(config).replace(/\{env:([A-Z0-9_]+)\}/g, (_, name: string) => JSON.stringify((env as unknown as Record<string, string>)[name] ?? "").slice(1, -1))) as Record<string, unknown>

export class Brain extends DurableObject<Env> {
  private built: Promise<Built> | undefined
  private init: Init | undefined
  private readonly started = Date.now()

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    // After a crash or eviction, the object finds its init in storage and builds opencode again.
    void ctx.blockConcurrencyWhile(async () => {
      this.init = await ctx.storage.get<Init>("bh-init")
    })
  }

  private build(init: Init) {
    return (this.built ??= this.ctx.blockConcurrencyWhile(async () => {
      const scope = Effect.runSync(Scope.make())
      const server = {
        storage: this.ctx.storage as never,
        password: init.password,
        app: { name: "brains-hands", version: "2.4.4" },
        config: { content: JSON.stringify(fillEnv(init.config, this.env)) },
        models: { fetch: false },
        fetch: timedFetch,
      }
      let served: { handler: Built["handler"]; context: Context.Context<Services> } | undefined
      const profile = {
        routes: (overrides: never) => ServerWorkerd.routes(server, overrides),
        serve: (context: never) =>
          ServerWorkerd.serve(context, {}).pipe(Effect.tap((handler) => Effect.sync(() => (served = { handler, context: context as Context.Context<Services> })))),
        password: init.password,
      }
      const sdk = await Effect.runPromise(
        (OpenCode.create as (options: unknown, embed: unknown) => ReturnType<typeof OpenCode.create>)({ plugins: [probeSkills], workspaceProviders: { [handProvider]: handWorkspaceDriver } }, { profile }).pipe(Scope.provide(scope)) as never,
      ) as OpenCode.Interface
      if (!served) throw new Error("the workerd profile did not serve")
      return { ...served, sdk, alarm: () => Effect.runPromise(sdk.workspace.suspendIdle() as Effect.Effect<unknown>).then(() => {}) }
    }))
  }

  override async fetch(request: Request) {
    const url = new URL(request.url)
    if (url.pathname === "/bh/init" && request.method === "POST") {
      if (request.headers.get("authorization") !== `Bearer ${this.env.ADMIN_KEY}`) return new Response("unauthorized", { status: 401 })
      const init = (await request.json()) as Init
      await this.ctx.storage.put("bh-init", init)
      this.init = init
      await this.build(init)
      return Response.json({ isolate: isolateID() })
    }
    if (url.pathname === "/bh/wipe" && request.method === "POST") {
      if (request.headers.get("authorization") !== `Bearer ${this.env.ADMIN_KEY}`) return new Response("unauthorized", { status: 401 })
      await this.ctx.storage.deleteAlarm()
      await this.ctx.storage.deleteAll()
      setTimeout(() => this.ctx.abort("brains-hands: wipe"), 10)
      return new Response(null, { status: 204 })
    }
    // The compute benchmark: the same workload as bench-work.ts elsewhere. In-isolate clocks do not advance during
    // compute, so bench.ts times it from outside and from Workers Logs' CPU time.
    if (url.pathname === "/bh/bench" && request.method === "POST") {
      if (request.headers.get("authorization") !== `Bearer ${this.env.ADMIN_KEY}`) return new Response("unauthorized", { status: 401 })
      return Response.json({ primes: countPrimes(benchLimit), isolate: isolateID() })
    }
    const init = this.init
    if (!init) return new Response("not initialised: POST /bh/init first", { status: 409 })
    // Unauthenticated session create answers 401 once the object is up: the runner's readiness check.
    if (url.pathname.startsWith("/bh/") && request.headers.get("authorization") !== basic(init.password)) return new Response("unauthorized", { status: 401 })
    if (url.pathname === "/bh/abort" && request.method === "POST") {
      setTimeout(() => this.ctx.abort("brains-hands: crash"), 10)
      return new Response(null, { status: 204 })
    }
    if (url.pathname === "/bh/timings") return timingsResponse(url)
    if (url.pathname === "/bh/ping" && request.method === "POST") return pingResponse(request)
    if (url.pathname === "/bh/where") {
      const trace = await fetch("https://www.cloudflare.com/cdn-cgi/trace").then((response) => response.text()).catch(() => "")
      return Response.json({ colo: trace.match(/colo=(\w+)/)?.[1], isolate: isolateID(), objectStartedAt: this.started, built: !!this.built })
    }
    const built = await this.build(init)
    notePrompt(request)
    const services = built.context
    if (url.pathname === "/bh/sessions" && request.method === "POST") {
      const workspaces = Context.get(services, Workspace.Service)
      const sessions = Context.get(services, Session.Service)
      try {
        return Response.json(await Effect.runPromise(createSession({ attach: (input) => workspaces.attach(input as never), create: (input) => sessions.create(input) }, (await request.json()) as CreateSession) as Effect.Effect<unknown>))
      } catch (error) {
        return new Response(String(error), { status: 500 })
      }
    }
    if (url.pathname === "/bh/rebind" && request.method === "POST") {
      const body = (await request.json()) as { workspaceID: string; binding: Hand }
      await Effect.runPromise(Context.get(services, Workspace.Service).attach({ id: body.workspaceID as never, provider: handProvider, binding: body.binding }) as Effect.Effect<unknown>)
      return new Response(null, { status: 204 })
    }
    if (url.pathname === "/bh/instruction-blobs") {
      const { db } = Context.get(services, Database.Service)
      const hashes = url.searchParams.getAll("hash")
      const rows = await Effect.runPromise(db.select().from(InstructionBlobTable).all() as unknown as Effect.Effect<Array<{ hash: string; value: unknown }>>)
      return Response.json(Object.fromEntries(rows.filter((row) => hashes.includes(row.hash)).map((row) => [row.hash, row.value])))
    }
    if (url.pathname === "/bh/replay" && request.method === "POST") {
      const exit = await Effect.runPromiseExit(replay(services, (await request.json()) as Replay) as Effect.Effect<{ replayed: number }>)
      if (Exit.isSuccess(exit)) return Response.json(exit.value)
      return new Response(String(Cause.squash(exit.cause)).slice(0, 2000), { status: 500 })
    }
    return built.handler(request)
  }

  override async alarm() {
    if (this.init) await (await this.build(this.init)).alarm()
  }
}

/** The R1 restore, as in host.ts: re-attach the workspace, replay the log in order, resume interrupted turns. */
const replay = (services: Context.Context<Services>, body: Replay) =>
  Effect.gen(function* () {
    const workspaces = Context.get(services, Workspace.Service)
    const sessions = Context.get(services, Session.Service)
    const bus = Context.get(services, Bus.Service)
    const restart = Context.get(services, SessionRestart.Service)
    const { db } = Context.get(services, Database.Service)
    if (body.workspace) yield* workspaces.attach({ id: body.workspace.id as never, provider: handProvider, binding: body.workspace.binding })
    const blobs = Object.entries(body.blobs ?? {}).map(([hash, value]) => ({ hash: hash as never, value: value as never }))
    if (blobs.length) yield* db.insert(InstructionBlobTable).values(blobs).onConflictDoNothing().run()
    const events = [...body.events].sort((a, b) => a.durable.seq - b.durable.seq)
    const created = events.find((event) => event.type === "session.created")
    const location = created?.data.location as { directory: string; workspaceID?: string } | undefined
    if (created && location) {
      const probe = (yield* sessions.create({ title: "brains-hands replay", location } as never)) as { id: string; projectID: string }
      yield* sessions.remove(probe.id as never)
      if (probe.projectID !== created.data.projectID) created.data = { ...created.data, projectID: probe.projectID }
    }
    for (const event of events)
      yield* bus.replay({ id: event.id as never, type: Bus.versionedType(event.type, event.durable.version), created: event.created, seq: event.durable.seq, aggregateID: event.durable.aggregateID, data: event.data }, { publish: false })
    yield* restart.resumeSuspendedSessions.pipe(Effect.provideContext(services as Context.Context<never>), Effect.forkDetach)
    return { replayed: body.events.length }
  })

export default {
  fetch: (request: Request, env: Env) => {
    const url = new URL(request.url)
    const match = url.pathname.match(/^\/do\/([\w-]{1,64})(\/.*)?$/)
    if (!match) return new Response("not found: use /do/<name>/…", { status: 404 })
    url.pathname = match[2] ?? "/"
    const stub = env.BRAIN.get(env.BRAIN.idFromName(match[1]!), { locationHint: "enam" })
    return stub.fetch(new Request(url, request))
  },
} satisfies ExportedHandler<Env>
