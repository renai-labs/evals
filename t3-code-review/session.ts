// One model session: a headless opencode run in a working copy, its trace, its answer, its cost, and the leak check.

import { randomBytes } from "node:crypto"
import { realpathSync } from "node:fs"
import { mkdir, mkdtemp, rm } from "node:fs/promises"
import os from "node:os"
import { repo, root, scratch, type ReviewCase } from "./cases.js"
import { installOf, listeningPorts, profile, sessionPath, startProxy } from "./sandbox.js"

export type Trace = {
  info: { tokens: Tokens; model: { id: string; variant?: string } }
  messages: Array<{ type: string; content?: Array<{ type: string; text?: string; name?: string; state?: { input?: unknown } }> }>
}
export type Tokens = { input: number; output: number; reasoning?: number; cache: { read: number } }
/** Commands that run tests. A session with `tests: false` may not run them. */
const testCommands = ["*vitest*", "*vp test*", "*vp run*", "*bun test*", "*jest*", "*node --test*", "*pnpm test*", "*pnpm run test*", "*pnpm -r test*", "*npm test*", "*npm run test*", "*yarn test*", "*turbo run test*"]

/** `refused` lists the hosts the session's proxy refused, such as github.com. */
export type Session = { trace: Trace; text: string; error?: string; refused: string[]; seconds: number }

const providers = process.env.EVALS_PROVIDERS ?? `${root}/providers.local.json`

/**
 * Runs one headless opencode session in `cwd` and returns its trace and its last message. The opencode server and
 * every command it runs are inside the sandbox in sandbox.ts; only the client that sends the prompt is outside. The
 * session gets its own home, temporary, data and config folders, the provider config, and
 * no other environment variables, so no personal MCP servers, skills, plugins, history or tokens load. `tools: false`
 * gives a session with no tools; `web: false` also denies the webfetch and websearch tools; `tests: false` denies
 * file edits and the commands in `testCommands`.
 */
export const runSession = async (input: { cwd: string; model: string; prompt: string; tools: boolean; web?: boolean; tests?: boolean }): Promise<Session> => {
  const started = Date.now()
  await mkdir(`${scratch}/sessions`, { recursive: true })
  const folder = await mkdtemp(`${scratch}/sessions/session-`)
  const home = `${folder}/home`
  await Bun.write(`${folder}/providers.json`, Bun.file(providers))
  await mkdir(`${folder}/tmp`, { recursive: true })
  await mkdir(home, { recursive: true })
  const proxy = await startProxy()
  const proxyUrl = `http://127.0.0.1:${proxy.port}`
  const install = await installOf(input.cwd)
  // A provider config may name its API keys as {env:NAME}; only those variables pass into the sandbox.
  const keys = [...(await Bun.file(providers).text()).matchAll(/\{env:([A-Z0-9_]+)\}/g)].map((match) => match[1]!)
  const password = randomBytes(32).toString("base64url")
  const server = Bun.spawn(
    ["sandbox-exec", "-p", profile({ folders: [input.cwd, folder, ...(install ? [install] : [])], proxyPort: proxy.port, busyPorts: await listeningPorts() }), "opencode", "serve", "--stdio", "--port", "0"],
    {
      cwd: input.cwd,
      env: {
        ...Object.fromEntries(keys.flatMap((key) => (process.env[key] ? [[key, process.env[key]]] : []))),
        PATH: sessionPath,
        HOME: home,
        TMPDIR: `${folder}/tmp`,
        XDG_CONFIG_HOME: `${home}/.config`,
        XDG_DATA_HOME: `${home}/.local/share`,
        XDG_STATE_HOME: `${home}/.local/state`,
        XDG_CACHE_HOME: `${home}/.cache`,
        SHELL: "/bin/zsh",
        LANG: "en_US.UTF-8",
        // opencode reads PWD before the real working directory.
        PWD: input.cwd,
        OPENCODE_PASSWORD: password,
        OPENCODE_CONFIG: `${folder}/providers.json`,
        OPENCODE_CONFIG_CONTENT: JSON.stringify({
          autoupdate: false,
          permission: input.tools
            ? {
                "*": "allow",
                ...(input.web === false ? { webfetch: "deny", websearch: "deny" } : {}),
                ...(input.tests === false ? { edit: "deny", shell: { "*": "allow", ...Object.fromEntries(testCommands.map((command) => [command, "deny"])) } } : {}),
              }
            : "deny",
        }),
        OPENCODE_DISABLE_CLAUDE_CODE: "1",
        ...Object.fromEntries(["HTTPS_PROXY", "HTTP_PROXY", "ALL_PROXY", "https_proxy", "http_proxy", "all_proxy"].map((name) => [name, proxyUrl])),
        NO_PROXY: "localhost,127.0.0.1,::1",
        no_proxy: "localhost,127.0.0.1,::1",
        NODE_USE_ENV_PROXY: "1",
        GIT_ALLOW_PROTOCOL: "file",
        GIT_TERMINAL_PROMPT: "0",
      },
      stdin: "pipe",
      stdout: "pipe",
      stderr: "ignore",
    },
  )
  try {
    // The server prints {"url": ...} when it is ready. Its stdout is read to the end, so later writes cannot block it.
    const lines = server.stdout.pipeThrough(new TextDecoderStream()).getReader()
    let ready = ""
    while (!ready.includes("\n")) {
      const chunk = await lines.read()
      if (chunk.done) throw new Error(`the sandboxed opencode server stopped before it was ready (exit ${await server.exited})`)
      ready += chunk.value
    }
    void (async () => { while (!(await lines.read()).done); })()
    const url = (JSON.parse(ready.split("\n")[0]!) as { url: string }).url
    const client = { cwd: input.cwd, env: { ...process.env, PWD: input.cwd, OPENCODE_PASSWORD: password } }
    const child = Bun.spawn(["opencode", "run", "--server", url, "--auto", "--format", "json", "-m", input.model, input.prompt], { ...client, stdout: "pipe" })
    const events = (await new Response(child.stdout).text())
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line) as { sessionID?: string; type: string; error?: { message: string } })
    const id = events.find((event) => event.sessionID)?.sessionID
    if (!id) throw new Error(`opencode started no session (exit ${await child.exited})`)
    const exported = await Bun.$`opencode session export ${id} --server ${url}`.cwd(client.cwd).env(client.env).text()
    // Published traces show the working copy as /work, the session folder as /session and the home folder as ~.
    const shown = [[realpathSync(input.cwd), "/work"], [input.cwd, "/work"], [realpathSync(folder), "/session"], [folder, "/session"], [os.homedir(), "~"]] as const
    const trace = JSON.parse(shown.reduce((text, [from, to]) => text.replaceAll(from, to), exported)) as Trace
    const texts = (message: Trace["messages"][number]) => message.content?.filter((part) => part.type === "text") ?? []
    const last = trace.messages.findLast((message) => message.type === "assistant" && texts(message).length > 0)
    return {
      trace,
      text: last ? texts(last).map((part) => part.text).join("\n") : "",
      error: events.find((event) => event.type === "error")?.error?.message,
      refused: [...proxy.refused],
      seconds: Math.round((Date.now() - started) / 1000),
    }
  } finally {
    // Closing stdin ends the server's lease; the kill covers a server that does not exit.
    server.stdin.end()
    server.kill()
    await server.exited
    proxy.close()
    await rm(folder, { recursive: true, force: true })
  }
}

/** The JSON answer in `text`: the last ```json block, else the outermost object or array. Undefined when there is none. */
export const answer = <T>(text: string): T | undefined => {
  const parse = (candidate: string | undefined) => {
    if (candidate === undefined) return undefined
    try {
      return JSON.parse(candidate) as T
    } catch {
      return undefined
    }
  }
  // From the last ```json fence to the next fence. A regex over all fences pairs them wrongly when an earlier block,
  // such as ```ts, has an indented closing fence.
  const start = text.lastIndexOf("```json")
  const fenced = start < 0 ? undefined : text.slice(start + "```json".length).split("```")[0]
  const outer = (open: string, close: string) => {
    const start = text.indexOf(open)
    const end = text.lastIndexOf(close)
    return start >= 0 && end > start ? text.slice(start, end + 1) : undefined
  }
  const anyFence = [...text.matchAll(/```\w*\s*\n([\s\S]*?)\n\s*```/g)].at(-1)?.[1]
  return parse(fenced) ?? parse(anyFence) ?? parse(text.trim()) ?? parse(outer("{", "}")) ?? parse(outer("[", "]"))
}

/** A list in an answer, whether the model gave `{ key: [...] }` or the bare array. */
export const answerList = <T>(text: string, key: string): T[] | undefined => {
  const parsed = answer<Record<string, T[]> | T[]>(text)
  const list = Array.isArray(parsed) ? parsed : parsed?.[key]
  return Array.isArray(list) ? list : undefined
}

/**
 * Fills each `{{key}}` of a prompt in `prompts/`. Values go in through a function, so `$'`, `` $` ``, `$&` and `$$` in
 * a diff or a finding stay literal instead of acting as replacement patterns.
 */
export const prompt = async (name: string, values: Record<string, string | number>) =>
  Object.entries(values).reduce((text, [key, value]) => text.replaceAll(`{{${key}}}`, () => String(value)), await Bun.file(`${root}/prompts/${name}`).text())

/** `gateway/anthropic/claude-opus-5-5#high` becomes `claude-opus-5-5-high`. */
export const slug = (model: string) => model.split("/").at(-1)!.replace("#", "-")

/** List prices in dollars per million tokens. The gateway reports no cache writes, so costs are a floor. */
const prices: Record<string, { input: number; cached: number; output: number }> = {
  "gpt-6.1-terra": { input: 1, cached: 0.05, output: 5 },
  "gpt-6.1-sol": { input: 2, cached: 0.1, output: 10 },
  "gpt-6-astra": { input: 10, cached: 1, output: 50 },
  "claude-opus-5-5": { input: 4, cached: 0.2, output: 20 },
  "claude-sonnet-5-5": { input: 2, cached: 0.1, output: 10 },
}

/** The list-price cost of sessions, in dollars. Reasoning tokens bill as output. */
export const cost = (sessions: Array<{ trace: Trace }>) =>
  sessions.reduce((sum, { trace }) => {
    const price = prices[trace.info.model.id.split("/").at(-1)!]
    const tokens = trace.info.tokens
    return price ? sum + (tokens.input * price.input + tokens.cache.read * price.cached + (tokens.output + (tokens.reasoning ?? 0)) * price.output) / 1e6 : sum
  }, 0)

/** The summed tokens of sessions. */
export const tokens = (sessions: Array<{ trace: Trace }>) =>
  sessions.reduce(
    (sum, { trace }) => ({
      input: sum.input + trace.info.tokens.input,
      output: sum.output + trace.info.tokens.output + (trace.info.tokens.reasoning ?? 0),
      cached: sum.cached + trace.info.tokens.cache.read,
    }),
    { input: 0, output: 0, cached: 0 },
  )

/**
 * The ways the sessions broke the evaluation rules, or none. It flags any `gh` call; any web fetch or download of this
 * repository's pull requests, commits or issues on GitHub; any path into the evaluation folder; the pull request's own
 * GitHub path; the hashes of its later pushes and fixes; and phrases from the bots' review comments, which appear only
 * if a session read the comments. It is a text search, not a sandbox: a session can still evade it.
 */
export const leaks = (c: ReviewCase, traces: Trace[]) => {
  const text = JSON.stringify(traces)
  const [owner, name] = repo.split("/")
  const found: string[] = []
  for (const needle of [`pull/${c.pr}`, `pulls/${c.pr}`, `issues/${c.pr}`]) if (text.includes(needle)) found.push(needle)
  const later = [...new Set(c.comments.map((comment) => comment.commit))].filter(
    (commit): commit is string => Boolean(commit) && commit !== c.snapshot,
  )
  for (const commit of later) if (text.includes(commit.slice(0, 10))) found.push(`later commit ${commit.slice(0, 10)}`)
  // Requests are judged on what a session asked for, the tool inputs: file contents can hold such URLs as data.
  const inputs = traces
    .flatMap((trace) => trace.messages)
    .flatMap((message) => message.content ?? [])
    .filter((part) => part.type === "tool")
    .map((part) => JSON.stringify(part.state?.input ?? {}))
  const gh = inputs.find((input) => /"command":"(?:[^"]*[;&|(]\s*)?gh\s/.test(input))
  if (gh) found.push(`gh call: ${gh.slice(0, 120)}`)
  const target = new RegExp(`(github\\.com|api\\.github\\.com/repos)/${owner}/${name}/(pull|pulls|commit|commits|compare|issues)\\b`)
  const download = /"command":"[^"]*\b(curl|wget|http|git\s+(fetch|clone|ls-remote|pull))\b/
  const request = inputs.find((input) => target.test(input) && (/^\{"url":/.test(input) || download.test(input)))
  if (request) found.push(`GitHub request for this repository: ${request.slice(0, 120)}`)
  // The evaluation folder holds the answers, the mirror with every later commit, and earlier runs. Only the installs
  // under .cache/checkouts/ are allowed, because node_modules links resolve into them. Traces show the home folder as ~.
  const evaluation = root.replace(os.homedir(), "~")
  const own = inputs.find((input) => input.split(evaluation).slice(1).some((rest) => !rest.startsWith("/.cache/checkouts/")))
  if (own) found.push(`evaluation folder: ${own.slice(0, 120)}`)
  // Eight words in a row from a bot comment: wording that only a reader of the comment reproduces.
  for (const comment of c.comments) {
    const words = comment.body.replaceAll(/<[^>]+>|[`*_#>|]/g, " ").split(/\s+/).filter((word) => /^[A-Za-z][a-z'-]+$/.test(word))
    const phrase = words.slice(2, 10).join(" ")
    if (words.length >= 12 && text.includes(phrase)) found.push(`bot comment phrase "${phrase}"`)
  }
  return found
}

/** Runs `task` over `items`, at most `limit` at a time, and keeps the order of `items`. */
export const inParallel = async <T, R>(items: T[], limit: number, task: (item: T, index: number) => Promise<R>) => {
  const results: R[] = []
  const next = items.entries()
  await Promise.all(Array.from({ length: limit }, async () => { for (const [index, item] of next) results[index] = await task(item, index) }))
  return results
}
