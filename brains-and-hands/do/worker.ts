// The Durable Object brain: opencode 2.4.4's workerd profile (`OpenCodeWorkerd` from @opencode/sdk) in one Durable
// Object, with the same `hand` workspace provider and the same POST /bh/sessions as host.ts.
//
//   runner ── HTTP ──▶ Worker ── stub.fetch ──▶ Durable Object "brain" ── opencode.fetch ──▶ opencode routes
//                                                        └── driver.ts ── HTTP ──▶ hand.ts
//
// State lives in the Durable Object's own SQLite storage; `wrangler dev --persist-to` keeps it on disk.

import { DurableObject } from "cloudflare:workers"
import { Plugin } from "@opencode/plugin/effect"
import { OpenCodeWorkerd } from "@opencode/sdk/workerd/effect"
import { Effect, Scope } from "effect"
import { createSession, handProvider, handWorkspaceDriver, type CreateSession, type Hand } from "../driver.js"

/**
 * The #7 probe skill. A Durable Object has no filesystem, so the skill goes in as a string through a plugin, the
 * same text as probes/skills/probe/SKILL.md.
 */
const probeSkill = Plugin.define({
  id: "brains-hands-probe-skill",
  effect: (context) =>
    context.skill
      .transform((editor) =>
        editor.add({
          id: "probe",
          name: "probe",
          description: "A probe skill for the brains and hands experiment. Load it only when told to.",
          path: "/skills/probe/SKILL.md",
          content: "probe-skill\n",
        } as never),
      )
      .pipe(Effect.asVoid),
})

type Env = { BRAIN: DurableObjectNamespace<Brain>; BRAIN_PASSWORD: string; BRAIN_CONFIG: string }

export class Brain extends DurableObject<Env> {
  private readonly opencode: Promise<OpenCodeWorkerd.Interface>

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    // The scope lives as long as the object: the host is held for the object's lifetime, not created per request.
    const scope = Effect.runSync(Scope.make())
    this.opencode = ctx.blockConcurrencyWhile(() =>
      Effect.runPromise(
        OpenCodeWorkerd.create({
          storage: ctx.storage,
          password: env.BRAIN_PASSWORD,
          app: { name: "brains-hands", version: "2.4.4" },
          // The same JSON as the other brains; the workerd profile takes it as an object.
          // {env:NAME} in the config is filled from the Worker's variables, as opencode does from the environment.
          config: JSON.parse(env.BRAIN_CONFIG.replace(/\{env:([A-Z0-9_]+)\}/g, (_, name: string) => JSON.stringify((env as unknown as Record<string, string>)[name] ?? "").slice(1, -1))) as OpenCodeWorkerd.Configuration,
          models: { fetch: false },
          workspaceProviders: { [handProvider]: handWorkspaceDriver },
          plugins: [probeSkill],
        }).pipe(Scope.provide(scope)),
      ),
    )
  }

  override async fetch(request: Request) {
    const opencode = await this.opencode
    const url = new URL(request.url)
    if (url.pathname === "/bh/sessions" && request.method === "POST") {
      if (request.headers.get("authorization") !== `Basic ${btoa(`opencode:${this.env.BRAIN_PASSWORD}`)}`) return new Response("unauthorized", { status: 401 })
      const services = {
        attach: (input: { provider: string; binding: Hand }) => opencode.workspace.attach(input),
        create: (input: never) => opencode.sessions.create(input),
      }
      try {
        return Response.json(await Effect.runPromise(createSession(services, (await request.json()) as CreateSession)))
      } catch (error) {
        return new Response(String(error), { status: 500 })
      }
    }
    return opencode.fetch(request)
  }

  override async alarm() {
    await Effect.runPromise((await this.opencode).alarm)
  }
}

export default {
  fetch: (request: Request, env: Env) => env.BRAIN.get(env.BRAIN.idFromName("brain")).fetch(request),
} satisfies ExportedHandler<Env>
