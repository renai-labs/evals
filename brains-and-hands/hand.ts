// The hand program: runs on the hand and does the brain's file and process calls. Plain Bun, no dependencies, so the
// same file runs as a local process, in a Docker container and in an E2B sandbox.
//
//   brain (driver.ts) ── HTTP, Authorization: Bearer <exp>.<hmac> ──▶ hand.ts ── fs / Bun.spawn ──▶ the hand's disk
//
//   POST /files/<op>         read, write, append, stat, list, remove, move, mkdir. JSON in, JSON out; bytes as base64.
//   POST /process            spawns a process and streams NDJSON: started, stdout, stderr, exit. With `outputFile`,
//                            the merged output goes to that file on the hand and only started and exit are streamed.
//   GET  /process/<id>/output?after=<n>  re-attaches to a process: its lines after line n, then live ones.
//   POST /process/<id>/stdin raw bytes; header `x-end: 1` closes stdin.
//   POST /process/<id>/kill  { signal }
//   GET  /bh/noop            204, for the brain → hand round trip
//   POST /bh/switch          { downMs }: the F5 link cut, done by the hand itself
//   GET  /bh/requests?since= the rerun's per-request log: arrival, start of work, end, the driver's x-bh-tag, and
//                            the client's source port (a new port is a new connection)
//   GET  /bh/lag?since=      this process's event-loop lag every 250 ms
//   POST /bh/prepare         { directory }: copies the rerun's fixture repository (BH_FIXTURE) into `directory`
//
// A process lives as long as its stream: when the brain's connection drops, the process is killed. With
// HAND_KEEP_ORPHANS_MS set (the F5 fix), it outlives its stream that long, and the brain can re-attach.
//
// Environment: HAND_KEY (the HMAC key), PORT (0 picks a free port), HAND_TLS_CERT and HAND_TLS_KEY (PEM text, for
// HTTPS). Prints {"url": ...} when ready.

import { createHmac, timingSafeEqual } from "node:crypto"
import { appendFile, cp, lstat, mkdir, readdir, rename, rm, stat } from "node:fs/promises"
import path from "node:path"
import { after, lagSampler, ring, sinceOf } from "./stats.js"

/** One request as the hand saw it. Epoch ms; `start` is when its work began (body read), `end` when it answered. */
export type HandRequest = { at: number; start?: number; end?: number; tag?: string; path: string; port?: number; status?: number }

/** A token for HAND_KEY that expires at `exp` (epoch seconds): `<exp>.<hex hmac of exp>`. */
export const handToken = (key: string, exp: number) => `${exp}.${createHmac("sha256", key).update(String(exp)).digest("hex")}`

const verify = (key: string, header: string | null) => {
  const token = header?.match(/^Bearer (\d+)\.([0-9a-f]{64})$/)
  if (!token || Number(token[1]) * 1000 < Date.now()) return false
  const expected = Buffer.from(handToken(key, Number(token[1])).split(".")[1]!, "hex")
  return timingSafeEqual(expected, Buffer.from(token[2]!, "hex"))
}

type FileType = "file" | "directory" | "symlink" | "other"
const typeOf = (info: { isFile(): boolean; isDirectory(): boolean; isSymbolicLink(): boolean }): FileType =>
  info.isSymbolicLink() ? "symlink" : info.isDirectory() ? "directory" : info.isFile() ? "file" : "other"
const infoOf = (info: Awaited<ReturnType<typeof lstat>>) => ({ type: typeOf(info), size: Number(info.size), mtimeMs: Number(info.mtimeMs) })

/** A file error the driver maps to opencode's NotFound, WrongKind or Failed. */
class FileError extends Error {
  constructor(
    readonly kind: "not-found" | "wrong-kind" | "failed",
    message: string,
    readonly actual?: FileType,
  ) {
    super(message)
  }
}
const fileError = (error: unknown): FileError =>
  error instanceof FileError ? error : (error as { code?: string }).code === "ENOENT" ? new FileError("not-found", String(error)) : new FileError("failed", String(error))

const bytesOf = (base64: string) => Buffer.from(base64, "base64")

const files: Record<string, (input: any) => Promise<unknown>> = {
  read: async (input: { path: string; offset?: number; length?: number }) => {
    const info = await stat(input.path)
    if (info.isDirectory()) throw new FileError("wrong-kind", `${input.path} is a directory`, "directory")
    const file = Bun.file(input.path)
    const start = input.offset ?? 0
    const bytes = new Uint8Array(await (input.length === undefined ? file.slice(start) : file.slice(start, start + input.length)).arrayBuffer())
    return { info: { ...infoOf(info), type: typeOf(info) }, data: Buffer.from(bytes).toString("base64") }
  },
  write: async (input: { path: string; data: string }) => {
    await mkdir(path.dirname(input.path), { recursive: true })
    await Bun.write(input.path, bytesOf(input.data))
  },
  append: async (input: { path: string; data: string }) => {
    await mkdir(path.dirname(input.path), { recursive: true })
    await appendFile(input.path, bytesOf(input.data))
  },
  stat: async (input: { path: string }) => infoOf(await lstat(input.path)),
  list: async (input: { path: string }) => {
    const info = await stat(input.path)
    if (!info.isDirectory()) throw new FileError("wrong-kind", `${input.path} is not a directory`, typeOf(info))
    return (await readdir(input.path, { withFileTypes: true })).map((entry) => ({ name: entry.name, type: typeOf(entry) }))
  },
  remove: async (input: { path: string }) => rm(input.path, { recursive: true, force: true }),
  move: async (input: { from: string; to: string }) => {
    await mkdir(path.dirname(input.to), { recursive: true })
    await rename(input.from, input.to)
  },
  mkdir: async (input: { path: string }) => mkdir(input.path, { recursive: true }),
}

type SpawnInput = {
  command: string
  args: string[]
  cwd?: string
  env?: Record<string, string>
  /** Adds the hand's own environment under `env`. */
  extendEnv?: boolean
  /** Runs `command args...` through this shell, or /bin/sh when true. */
  shell?: boolean | string
  stdin?: boolean
  /** Writes the merged output to this file on the hand instead of streaming it. */
  outputFile?: string
}

/** The hand's environment without its own secrets, for the commands it runs. */
const commandEnv = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith("HAND_")))

/**
 * A running process and its numbered output lines. A stream follows the lines from any point, so a brain that lost
 * its stream can re-attach by process ID (the F5 fix).
 */
type Proc = {
  child: Bun.Subprocess<"pipe" | "ignore", "pipe", "pipe">
  lines: string[]
  listeners: Set<() => void>
  done: boolean
  /** Followers attached now; with none and HAND_KEEP_ORPHANS_MS set, the process is killed after that time. */
  attached: number
  orphanTimer?: ReturnType<typeof setTimeout>
}

const running = new Map<string, Proc>()
let nextId = 0

/** How long a process outlives its last stream. Unset: it dies with its stream, the native behaviour. */
const keepOrphansMs = Number(process.env.HAND_KEEP_ORPHANS_MS ?? 0)

const startProcess = (input: SpawnInput) => {
  const argv = input.shell ? [typeof input.shell === "string" ? input.shell : "/bin/sh", "-c", [input.command, ...input.args].join(" ")] : [input.command, ...input.args]
  const child = Bun.spawn(argv, {
    cwd: input.cwd,
    // The hand's own key and TLS key never reach the commands it runs.
    env: input.extendEnv === false ? (input.env ?? {}) : { ...commandEnv, ...input.env },
    stdin: input.stdin ? "pipe" : "ignore",
    stdout: "pipe",
    stderr: "pipe",
  })
  const id = `p${++nextId}`
  const proc: Proc = { child, lines: [], listeners: new Set(), done: false, attached: 0 }
  running.set(id, proc)
  const push = (line: object) => {
    proc.lines.push(`${JSON.stringify({ n: proc.lines.length, ...line })}\n`)
    for (const listener of proc.listeners) listener()
  }
  push({ type: "started", id, pid: child.pid })
  void (async () => {
    let bytes = 0
    let lines = 0
    if (input.outputFile) await mkdir(path.dirname(input.outputFile), { recursive: true })
    const sink = input.outputFile ? Bun.file(input.outputFile).writer() : undefined
    const pump = async (from: ReadableStream<Uint8Array>, type: "stdout" | "stderr") => {
      for await (const chunk of from) {
        if (sink) {
          sink.write(chunk)
          bytes += chunk.length
          for (const byte of chunk) if (byte === 10) lines++
        } else push({ type, data: Buffer.from(chunk).toString("base64") })
      }
    }
    await Promise.all([pump(child.stdout, "stdout"), pump(child.stderr, "stderr")])
    const code = await child.exited
    await sink?.end()
    push({ type: "exit", code: child.signalCode ? null : code, ...(child.signalCode && { signal: child.signalCode }), ...(sink && { bytes, lines }) })
    proc.done = true
    for (const listener of proc.listeners) listener()
    // A finished process stays readable for a minute, for a brain that re-attaches after a short drop.
    setTimeout(() => running.delete(id), 60_000)
  })()
  return { id, proc }
}

/** The process's lines after line `after`, then live ones, until it exits. */
const follow = (proc: Proc, after: number, signal: AbortSignal) => {
  const encoder = new TextEncoder()
  let sent = after + 1
  proc.attached++
  if (proc.orphanTimer) clearTimeout(proc.orphanTimer)
  let detached = false
  const detach = () => {
    if (detached) return
    detached = true
    proc.attached--
    if (proc.done || proc.attached > 0) return
    if (!keepOrphansMs) proc.child.kill("SIGKILL")
    else proc.orphanTimer = setTimeout(() => proc.attached === 0 && proc.child.kill("SIGKILL"), keepOrphansMs)
  }
  signal.addEventListener("abort", detach)
  return new ReadableStream<Uint8Array>({
    start: (controller) =>
      new Promise<void>((resolve) => {
        const flush = () => {
          if (detached) return
          while (sent < proc.lines.length) controller.enqueue(encoder.encode(proc.lines[sent++]!))
          if (proc.done && sent >= proc.lines.length) {
            proc.listeners.delete(flush)
            detach()
            controller.close()
            resolve()
          }
        }
        proc.listeners.add(flush)
        flush()
        signal.addEventListener("abort", () => (proc.listeners.delete(flush), resolve()))
      }),
    cancel: detach,
  })
}

/** Whether the fixture's tests pass in `directory` now: the rerun's check that a session fixed the code. */
export const checkFixture = async (directory: string) => {
  const child = Bun.spawn(["bun", "test"], { cwd: directory, env: commandEnv, stdout: "pipe", stderr: "pipe" })
  const [stdout, stderr] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()])
  const code = await child.exited
  return { code, summary: `${stdout}${stderr}`.match(/\d+ pass[\s\S]*?\d+ fail/)?.[0].replace(/\s+/g, " ") ?? "" }
}

/** Calls `done` once, when a streamed body ends or its reader cancels. */
const onEnd = (body: ReadableStream<Uint8Array>, done: () => void) => {
  const reader = body.getReader()
  return new ReadableStream<Uint8Array>({
    pull: async (controller) => {
      const chunk = await reader.read()
      if (chunk.done) {
        done()
        controller.close()
      } else controller.enqueue(chunk.value)
    },
    cancel: async (reason) => {
      done()
      await reader.cancel(reason)
    },
  })
}

export const startHand = (input: { key: string; port?: number; tls?: { cert: string; key: string } }) => {
  const requests = ring<HandRequest>(200_000)
  const lag = lagSampler()
  const serve = (port: number) => Bun.serve({
    port,
    hostname: process.env.HAND_HOST ?? "127.0.0.1",
    idleTimeout: 0,
    ...(input.tls && { tls: input.tls }),
    fetch: async (request, server) => {
      const record: HandRequest = { at: Date.now(), path: new URL(request.url).pathname, port: server.requestIP(request)?.port, ...(request.headers.get("x-bh-tag") && { tag: request.headers.get("x-bh-tag")! }) }
      const response = await handle(request, record)
      record.status = response.status
      if (record.path.startsWith("/bh/")) return response
      requests.push(record)
      if (!response.body || record.path !== "/process") return ((record.end = Date.now()), response)
      // A process call answers at once and streams until the process exits: its end is the stream's end.
      return new Response(onEnd(response.body, () => (record.end ??= Date.now())), { status: response.status, headers: response.headers })
    },
  })
  const handle = async (request: Request, record: HandRequest): Promise<Response> => {
    if (!verify(input.key, request.headers.get("authorization"))) return new Response("token refused", { status: 401 })
    const url = new URL(request.url)
    if (url.pathname === "/bh/requests") return Response.json(after(requests.items, sinceOf(url)))
    if (url.pathname === "/bh/lag") return Response.json(after(lag.items, sinceOf(url)))
    if (url.pathname === "/bh/prepare" && request.method === "POST") {
      const { directory } = (await request.json()) as { directory: string }
      const fixture = process.env.BH_FIXTURE
      if (!fixture) return new Response("BH_FIXTURE is not set", { status: 500 })
      await rm(directory, { recursive: true, force: true })
      await cp(fixture, directory, { recursive: true })
      return new Response(null, { status: 204 })
    }
    if (url.pathname === "/bh/check" && request.method === "POST") return Response.json(await checkFixture(((await request.json()) as { directory: string }).directory))
    // The brain's round trip to the hand, for the RTTs each cell records at start.
    if (url.pathname === "/bh/noop") return new Response(null, { status: 204 })
    // F5 on links without Toxiproxy: the hand closes every connection, open streams included, and listens again
    // after `downMs`. A proxy in front (Caddy, E2B) answers 502 meanwhile, as it does for a hand that is gone.
    if (url.pathname === "/bh/switch" && request.method === "POST") {
      const { downMs } = (await request.json()) as { downMs: number }
      const port = server.port!
      setTimeout(() => {
        server.stop(true)
        setTimeout(() => (server = serve(port)), downMs)
      }, 50)
      return new Response(null, { status: 204 })
    }
    // HAND_LOG names a file that gets one line for each call, to check which calls reached the hand.
    const [, area, name, action] = url.pathname.split("/")
    if (process.env.HAND_LOG) {
      const detail = area === "files" || (area === "process" && !name) ? JSON.stringify(await request.clone().json()).slice(0, 160) : ""
      await appendFile(process.env.HAND_LOG, `${Date.now()} ${url.pathname} ${detail}\n`)
    }
    if (area === "files" && name && files[name]) {
      try {
        const body = await request.json()
        record.start = Date.now()
        return Response.json({ ok: true, result: (await files[name](body)) ?? null })
      } catch (error) {
        const failure = fileError(error)
        return Response.json({ ok: false, kind: failure.kind, message: failure.message, ...(failure.actual && { actual: failure.actual }) })
      }
    }
    if (area === "process" && !name && request.method === "POST") {
      try {
        const body = (await request.json()) as SpawnInput
        record.start = Date.now()
        const { proc } = startProcess(body)
        return new Response(follow(proc, -1, request.signal), { headers: { "content-type": "application/x-ndjson" } })
      } catch (error) {
        // Bun.spawn throws when the command does not exist.
        return new Response(`${JSON.stringify({ type: "error", message: String(error) })}\n`, { headers: { "content-type": "application/x-ndjson" } })
      }
    }
    const proc = name ? running.get(name) : undefined
    const child = proc?.child
    if (area === "process" && action === "output") {
      if (!proc) return new Response("no such process", { status: 404 })
      return new Response(follow(proc, Number(url.searchParams.get("after") ?? -1), request.signal), { headers: { "content-type": "application/x-ndjson" } })
    }
    if (area === "process" && action === "stdin") {
      if (!child || typeof child.stdin !== "object") return new Response("no such process", { status: 404 })
      child.stdin.write(new Uint8Array(await request.arrayBuffer()))
      await child.stdin.flush()
      if (request.headers.get("x-end") === "1") await child.stdin.end()
      return new Response(null, { status: 204 })
    }
    if (area === "process" && action === "kill") {
      if (!child) return new Response("no such process", { status: 404 })
      child.kill(((await request.json()) as { signal?: NodeJS.Signals }).signal ?? "SIGTERM")
      return new Response(null, { status: 204 })
    }
    return new Response("not found", { status: 404 })
  }
  let server = serve(input.port ?? 0)
  return { url: `${input.tls ? "https" : "http"}://${server.hostname}:${server.port}`, stop: () => server.stop(true) }
}

if (import.meta.main) {
  const key = process.env.HAND_KEY
  if (!key) throw new Error("HAND_KEY is not set")
  const tls = process.env.HAND_TLS_CERT && process.env.HAND_TLS_KEY ? { cert: process.env.HAND_TLS_CERT, key: process.env.HAND_TLS_KEY } : undefined
  const hand = startHand({ key, port: Number(process.env.PORT ?? 0), tls })
  console.log(JSON.stringify({ url: hand.url }))
}
