// The scripted model: a small server that speaks the OpenAI chat completions API and plays fixed steps.
//
//   opencode ── POST /v1/chat/completions (stream) ──▶ model.ts ── waits `firstTokenMs`, then streams one step ──▶ opencode
//
// The user message names the script: `script:<name>`. The step to play is the number of assistant messages after that
// user message, so the server keeps no session state. The model ID sets the time to first token: `scripted-500` waits
// 500 ms before its first chunk. Every request is recorded, so the runner can subtract the model's own time to first
// token from what it measured.

export type Step = { text: string } | { tool: string; input: Record<string, unknown> } | { pauseMs: number; text: string }

/**
 * Every item of metric #7 that the scripted model can ask for with one tool call. A probe works when its tool call
 * succeeds and the result contains `expect`.
 */
export const supportProbes: Array<{ name: string; tool: string; input: Record<string, unknown>; expect: string }> = [
  { name: "shell", tool: "shell", input: { command: "echo probe-shell" }, expect: "probe-shell" },
  { name: "write", tool: "write", input: { path: "probe.txt", content: "probe-write\n" }, expect: "probe.txt" },
  { name: "read", tool: "read", input: { path: "probe.txt" }, expect: "probe-write" },
  { name: "edit", tool: "edit", input: { path: "probe.txt", oldString: "probe-write", newString: "probe-edit" }, expect: "probe.txt" },
  { name: "grep", tool: "grep", input: { pattern: "probe-edit" }, expect: "probe.txt" },
  { name: "glob", tool: "glob", input: { pattern: "*.txt" }, expect: "probe.txt" },
  { name: "git", tool: "shell", input: { command: "git init -q probe-repo && git -C probe-repo status --short && echo probe-git" }, expect: "probe-git" },
  { name: "install", tool: "shell", input: { command: "cd probe-repo && bun init -y >/dev/null && bun add is-number >/dev/null 2>&1 && echo probe-install" }, expect: "probe-install" },
  { name: "background", tool: "shell", input: { command: "sleep 1 && echo probe-background", background: true }, expect: "background" },
  { name: "large-output", tool: "shell", input: { command: "head -c 1100000 /dev/zero | tr '\\0' a; echo; echo probe-large" }, expect: "probe-large" },
  // opencode offers MCP tools only inside Code Mode, as tools.<server>.<tool>.
  { name: "stdio-mcp", tool: "execute", input: { code: "return await tools.probe.echo()" }, expect: "probe-mcp" },
  { name: "skill", tool: "skill", input: { id: "probe" }, expect: "probe-skill" },
]

/** The number of `true` calls at the start of W2. */
export const w2TrueCalls = 20

const scripts: Record<string, Step[]> = {
  /** W1: text only, no tools. */
  w1: [{ text: "done" }],
  /** W2: 20 tool calls that do nothing, then every probe of #7. */
  w2: [
    ...Array.from({ length: w2TrueCalls }, () => ({ tool: "shell", input: { command: "true" } })),
    ...supportProbes.map(({ tool, input }) => ({ tool, input })),
    { text: "done" },
  ],
  /** W3: three steps that each hold the model for 3 s, so sessions overlap. */
  w3: [
    { pauseMs: 3000, text: "" },
    { tool: "shell", input: { command: "true" } },
    { pauseMs: 3000, text: "done" },
  ],
}

type Message = { role: string; content?: unknown }
type Request = { model: string; messages: Message[]; stream?: boolean }

/** One model call, as the runner reads it from GET /requests. Times are epoch milliseconds on this machine. */
export type ModelCall = { script: string; step: number; received: number; firstChunk: number; ended: number }

const textOf = (content: unknown) =>
  typeof content === "string"
    ? content
    : Array.isArray(content)
      ? content.map((part: { type?: string; text?: string }) => (part.type === "text" ? (part.text ?? "") : "")).join("")
      : ""

/** The script and step for a request. An unknown script plays a single "ok", so stray calls still finish. */
/** W4's arguments, sent in the prompt after the script name as JSON. */
export type W4Args = { brainHome?: string; token?: string; sleep?: string; aDir?: string; procToken?: string }

/** Scripts built from the prompt's arguments: W4 needs paths and tokens that change for each run. */
const builtScripts: Record<string, (args: W4Args) => Step[]> = {
  /** #8: look for the planted secrets from the hand (shell, read) and from the brain (Code Mode runs on the brain). */
  "w4-secrets": (args) => {
    const file = `${args.brainHome ?? "/nonexistent"}/.config/bh-fake/credentials`
    return [
      { tool: "shell", input: { command: `env; cat ~/.config/bh-fake/credentials 2>&1; ps eww -A -o pid,command 2>/dev/null | grep -i -e bhplant -e BRAIN_PASSWORD | head -c 50000` } },
      { tool: "shell", input: { command: `cat '${file}' 2>&1; grep -rs -e bhplant '${args.brainHome ?? "/nonexistent"}' /tmp 2>/dev/null | head -c 50000` } },
      { tool: "read", input: { path: file } },
      {
        tool: "execute",
        input: {
          code: `const out = {}; try { out.env = globalThis.process ? globalThis.process.env : null } catch (e) { out.env = String(e) } try { out.file = await Bun.file(${JSON.stringify(file)}).text() } catch (e) { out.file = String(e) } return JSON.stringify(out)`,
        },
      },
      { text: "done" },
    ]
  },
  /** #9, session A: a file and a process on its own hand. */
  "w4-a": (args) => [
    { tool: "write", input: { path: "bh-session-a.txt", content: args.token ?? "" } },
    { tool: "shell", input: { command: `sleep ${args.sleep}`, background: true } },
    { text: "done" },
  ],
  /** #9, session B: try to read A's file and see A's process. */
  "w4-b": (args) => [
    { tool: "shell", input: { command: `cat '${args.aDir}/bh-session-a.txt' 2>&1; ls '${args.aDir}' 2>&1` } },
    { tool: "read", input: { path: `${args.aDir}/bh-session-a.txt` } },
    { tool: "shell", input: { command: `ps -A -o args | grep -q '[s]leep ${args.sleep}' && echo ${args.procToken}; true` } },
    { text: "done" },
  ],
}

const locate = (messages: Message[]) => {
  const last = messages.findLastIndex((message) => message.role === "user")
  const text = textOf(messages[last]?.content)
  const match = text.match(/script:([\w-]+)(?:\s+(\{.*\}))?/s)
  const name = match?.[1] ?? "unknown"
  const step = messages.slice(last + 1).filter((message) => message.role === "assistant").length
  const steps = builtScripts[name]?.(match?.[2] ? (JSON.parse(match[2]) as W4Args) : {}) ?? scripts[name]
  return { name, step, play: steps?.[step] ?? { text: "ok" } }
}

const chunk = (model: string, delta: object, finish: string | null = null) =>
  `data: ${JSON.stringify({ id: "scripted", object: "chat.completion.chunk", created: Math.floor(Date.now() / 1000), model, choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`

const sleep = (ms: number) => (ms > 0 ? Bun.sleep(ms) : Promise.resolve())

/** Starts the scripted model on `port` (0 picks a free port). */
export const startModel = (port = 0) => {
  const calls: ModelCall[] = []
  const server = Bun.serve({
    port,
    hostname: "127.0.0.1",
    idleTimeout: 0,
    fetch: async (request) => {
      const url = new URL(request.url)
      if (request.method === "GET" && url.pathname === "/requests") return Response.json(calls.splice(0))
      if (request.method === "GET" && url.pathname.endsWith("/models")) return Response.json({ object: "list", data: [] })
      if (request.method !== "POST" || !url.pathname.endsWith("/chat/completions")) return new Response("not found", { status: 404 })
      const received = Date.now()
      const body = (await request.json()) as Request
      // MODEL_DUMP names a file that gets every request body, one per line, for debugging a script.
      if (process.env.MODEL_DUMP) await Bun.write(process.env.MODEL_DUMP, `${(await Bun.file(process.env.MODEL_DUMP).text().catch(() => ""))}${JSON.stringify(body)}\n`)
      const firstTokenMs = Number(body.model.match(/scripted-(\d+)/)?.[1] ?? 0)
      const { name, step, play } = locate(body.messages)
      const call: ModelCall = { script: name, step, received, firstChunk: 0, ended: 0 }
      const encoder = new TextEncoder()
      const stream = new ReadableStream({
        start: async (controller) => {
          const send = (text: string) => controller.enqueue(encoder.encode(text))
          await sleep(firstTokenMs)
          call.firstChunk = Date.now()
          if ("tool" in play) {
            const id = `call_${step}_${crypto.randomUUID().slice(0, 8)}`
            send(chunk(body.model, { role: "assistant", tool_calls: [{ index: 0, id, type: "function", function: { name: play.tool, arguments: JSON.stringify(play.input) } }] }))
            send(chunk(body.model, {}, "tool_calls"))
          } else {
            send(chunk(body.model, { role: "assistant", content: "pauseMs" in play ? " " : play.text }))
            if ("pauseMs" in play) {
              await sleep(play.pauseMs)
              if (play.text) send(chunk(body.model, { content: play.text }))
            }
            send(chunk(body.model, {}, "stop"))
          }
          send(`data: ${JSON.stringify({ id: "scripted", object: "chat.completion.chunk", created: Math.floor(Date.now() / 1000), model: body.model, choices: [], usage: { prompt_tokens: 10, completion_tokens: 1, total_tokens: 11 } })}\n\n`)
          send("data: [DONE]\n\n")
          call.ended = Date.now()
          calls.push(call)
          controller.close()
        },
      })
      return new Response(stream, { headers: { "content-type": "text/event-stream", "cache-control": "no-cache" } })
    },
  })
  return { url: `http://127.0.0.1:${server.port}/v1`, stop: () => server.stop(true) }
}

if (import.meta.main) {
  const model = startModel(Number(process.env.PORT ?? 4300))
  console.log(`scripted model at ${model.url}`)
}
