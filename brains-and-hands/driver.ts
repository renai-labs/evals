// The thin workspace driver: opencode's environment for one hand, over the hand program's HTTP API (hand.ts).
//
//   opencode tools ── EnvironmentDriver: spawner, spawnToFile, files ──▶ driver.ts ── HTTP + NDJSON ──▶ hand.ts
//
// Native behaviour only: one HTTP stream per process and no retries. When the link drops, the call fails and the
// process on the hand is killed. Retry and reconnect are the F5 fix.

import type { EnvironmentDriver } from "@opencode/core/environment/driver"
import { WorkspaceDriver } from "@opencode/core/workspace/driver"
import { Failed, NotFound, WrongKind, type FileType, type FilesImpl } from "@opencode/core/environment/files"
import { CrossSpawnSpawner } from "@opencode/util/cross-spawn-spawner"
import { Cause, Deferred, Effect, PlatformError, Queue, Redacted, Sink, Stream } from "effect"
import { ChildProcessSpawner } from "effect/process"
import { ring } from "./stats.js"

/**
 * A hand's address and token. `retry` turns on the F5 fix: retries with backoff, and re-attaching to processes.
 * `tag` names the session in the rerun's call log (`calls`) and goes to the hand as `x-bh-tag`.
 */
export type Hand = { url: string; token: string; retry?: boolean; tag?: string }

/**
 * One hand call as the driver saw it, on the brain's clock: sent, response headers in, done (a process: its stream
 * ended). `headers - start` holds the connection setup, the network and the hand's wait; the hand's own log
 * (hand.ts /bh/requests) splits off its part.
 */
export type DriverCall = { tag?: string; path: string; start: number; headers?: number; end?: number; status?: number; error?: string }

/** The rerun's call log, read with GET /bh/calls on the brain (host.ts). */
export const calls = ring<DriverCall>(200_000)

/** How long the F5 fix keeps trying a hand that does not answer. */
const retryForMs = 120_000

/** Runs `attempt`; with `retry`, runs it again after a network error, with backoff, for up to two minutes. */
const withRetry = async <A>(retry: boolean | undefined, attempt: () => Promise<A>, signal?: AbortSignal): Promise<A> => {
  const deadline = Date.now() + retryForMs
  for (let wait = 250; ; wait = Math.min(wait * 2, 4_000)) {
    try {
      const result = await attempt()
      // A proxy in front of the hand (Caddy, E2B) answers 502–504 for a hand it cannot reach: the same as no answer.
      if (retry && result instanceof Response && result.status >= 502 && result.status <= 504) throw Object.assign(new Error(`hand proxy answered ${result.status}`), { code: "PROXY" })
      return result
    } catch (error) {
      // Only a request that got no answer is retried; an answer from the hand, even an error, is final.
      if (!retry || signal?.aborted || Date.now() > deadline || !(error instanceof TypeError || (error as { code?: string }).code !== undefined)) throw error
      await new Promise((resolve) => setTimeout(resolve, wait))
    }
  }
}

const failure = (method: string) => (cause: unknown) =>
  PlatformError.systemError({ _tag: "Unknown", module: "ChildProcess", method, description: cause instanceof Error ? cause.message : String(cause), cause })

/** A POST to the hand, logged in `calls`. `call.end` is set here unless the caller ends it later (`keepOpen`). */
const post = async (hand: Hand, path: string, body: BodyInit, signal?: AbortSignal, headers: Record<string, string> = {}, keepOpen?: (call: DriverCall) => void) => {
  const call: DriverCall = { ...(hand.tag && { tag: hand.tag }), path, start: Date.now() }
  calls.push(call)
  try {
    const response = await fetch(`${hand.url}${path}`, { method: "POST", body, signal, headers: { authorization: `Bearer ${hand.token}`, ...(hand.tag && { "x-bh-tag": hand.tag }), ...headers } })
    call.headers = Date.now()
    call.status = response.status
    if (keepOpen) keepOpen(call)
    else call.end = call.headers
    return response
  } catch (error) {
    call.end = Date.now()
    call.error = String(error).slice(0, 200)
    throw error
  }
}

type FileAnswer = { ok: true; result: unknown } | { ok: false; kind: "not-found" | "wrong-kind" | "failed"; message: string; actual?: FileType }

type FileFailure = NotFound | WrongKind | Failed

const fileCall = <A>(hand: Hand, op: string, path: string, body: object): Effect.Effect<A, FileFailure> =>
  Effect.tryPromise({
    try: async () => {
      let call: DriverCall | undefined
      const response = await withRetry(hand.retry, () => post(hand, `/files/${op}`, JSON.stringify(body), undefined, { "content-type": "application/json" }, (each) => (call = each)))
      try {
        if (!response.ok) throw new Error(`hand answered ${response.status}: ${await response.text()}`)
        return (await response.json()) as FileAnswer
      } finally {
        if (call) call.end = Date.now()
      }
    },
    catch: (cause) => new Failed({ path, cause }),
  }).pipe(
    Effect.flatMap((answer): Effect.Effect<A, FileFailure> => {
      if (answer.ok) return Effect.succeed(answer.result as A)
      if (answer.kind === "not-found") return Effect.fail(new NotFound({ path }))
      if (answer.kind === "wrong-kind") return Effect.fail(new WrongKind({ path, actual: answer.actual ?? "other" }))
      return Effect.fail(new Failed({ path, cause: new Error(answer.message) }))
    }),
  )

/** Narrows a file call to the errors an operation may fail with: the others become Failed. */
const only =
  <K extends FileFailure["_tag"]>(path: string, ...kept: K[]) =>
  <A>(effect: Effect.Effect<A, FileFailure>): Effect.Effect<A, Extract<FileFailure, { _tag: K }> | Failed> =>
    Effect.catch(effect, (error) =>
      (kept as string[]).includes(error._tag) || error._tag === "Environment.Failed"
        ? Effect.fail(error as Extract<FileFailure, { _tag: K }> | Failed)
        : Effect.fail(new Failed({ path, cause: error })),
    )

const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64")

/** The file channel. Without it, opencode would run each file call as a shell command through the spawner. */
export const files = (hand: Hand): FilesImpl => ({
  read: (path, range) =>
    fileCall<{ info: { type: FileType; size: number; mtimeMs: number }; data: string }>(hand, "read", path, { path, ...range }).pipe(
      Effect.map((result) => ({ info: result.info, bytes: new Uint8Array(Buffer.from(result.data, "base64")) })),
    ),
  write: (path, bytes) => fileCall<void>(hand, "write", path, { path, data: base64(bytes) }).pipe(only(path)),
  append: (path, bytes) => fileCall<void>(hand, "append", path, { path, data: base64(bytes) }).pipe(only(path)),
  stat: (path) => fileCall<{ type: FileType; size: number; mtimeMs: number }>(hand, "stat", path, { path }).pipe(only(path, "Environment.NotFound")),
  list: (path) => fileCall<Array<{ name: string; type: FileType }>>(hand, "list", path, { path }),
  remove: (path) => fileCall<void>(hand, "remove", path, { path }).pipe(only(path)),
  move: (from, to) => fileCall<void>(hand, "move", from, { from, to }).pipe(only(from, "Environment.NotFound")),
  mkdir: (path) => fileCall<void>(hand, "mkdir", path, { path }).pipe(only(path)),
})

type ProcessLine = { n: number } & (
  | { type: "started"; id: string; pid: number }
  | { type: "stdout" | "stderr"; data: string }
  | { type: "exit"; code: number | null; signal?: string; bytes?: number; lines?: number }
  | { type: "error"; message: string }
)

/** The NDJSON lines of a response body. */
async function* ndjson(body: ReadableStream<Uint8Array>) {
  const decoder = new TextDecoder()
  let buffer = ""
  for await (const chunk of body) {
    buffer += decoder.decode(chunk, { stream: true })
    let newline: number
    while ((newline = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, newline)
      buffer = buffer.slice(newline + 1)
      if (line) yield JSON.parse(line) as ProcessLine
    }
  }
}

/**
 * A process's lines until it exits. Natively, a stream that drops fails the process. With `hand.retry`, the driver
 * re-attaches by process ID from the last line it got, with backoff, for up to two minutes.
 */
async function* processLines(hand: Hand, first: Response, signal: AbortSignal) {
  let response = first
  let last = -1
  let id: string | undefined
  while (true) {
    try {
      for await (const line of ndjson(response.body!)) {
        last = line.n
        if (line.type === "started") id = line.id
        yield line
        if (line.type === "exit" || line.type === "error") return
      }
    } catch (error) {
      if (!hand.retry || signal.aborted || !id) throw error
    }
    if (!hand.retry || signal.aborted || !id) throw new Error("the hand closed the stream before the process exited")
    const after = last
    response = await withRetry(
      true,
      async () => {
        const answer = await fetch(`${hand.url}/process/${id}/output?after=${after}`, { signal, headers: { authorization: `Bearer ${hand.token}` } })
        if (answer.status === 404) throw Object.assign(new Error("the hand no longer knows the process"), { final: true })
        if (!answer.ok || !answer.body) throw Object.assign(new Error(`hand answered ${answer.status}`), { code: "PROXY" })
        return answer
      },
      signal,
    )
  }
}

/** Starts a process on the hand and returns its first line, the rest of its lines, and the abort that kills it. */
const startProcess = Effect.fnUntraced(function* (hand: Hand, body: object) {
  const abort = new AbortController()
  // Aborting the request kills the process on the hand, so a scope that closes early leaves nothing running.
  yield* Effect.addFinalizer(() => Effect.sync(() => abort.abort()))
  let call: DriverCall | undefined
  const ended = () => call && (call.end ??= Date.now())
  // A scope that closes before the stream ends (an aborted process) ends the call too.
  yield* Effect.addFinalizer(() => Effect.sync(ended))
  const response = yield* Effect.tryPromise({
    try: () => withRetry(hand.retry, () => post(hand, "/process", JSON.stringify(body), abort.signal, { "content-type": "application/json" }, (each) => (call = each)), abort.signal),
    catch: failure("spawn"),
  })
  if (!response.ok || !response.body) return yield* failure("spawn")(new Error(`hand answered ${response.status}: ${response.statusText}`))
  const lines = Stream.fromAsyncIterable(processLines(hand, response, abort.signal), failure("output"))
  const queue = yield* Queue.unbounded<ProcessLine, Cause.Done | PlatformError.PlatformError>()
  yield* lines.pipe(
    Stream.runForEach((line) => Queue.offer(queue, line)),
    Effect.matchCauseEffect({
      onSuccess: () => Effect.andThen(Effect.sync(ended), Queue.end(queue)),
      onFailure: (cause) => Effect.andThen(Effect.sync(ended), Queue.failCause(queue, cause)),
    }),
    Effect.forkScoped,
  )
  const first = yield* Queue.take(queue).pipe(Effect.mapError((error) => (Cause.isDone(error) ? failure("spawn")(new Error("the hand closed the stream")) : error)))
  if (first.type === "error") return yield* failure("spawn")(new Error(first.message))
  if (first.type !== "started") return yield* failure("spawn")(new Error(`unexpected first line ${first.type}`))
  return { started: first, queue, abort }
})

const commandBody = (command: { command: string; args: ReadonlyArray<string | Redacted.Redacted<string>>; options: { cwd?: string; env?: Record<string, string | Redacted.Redacted<string> | undefined>; extendEnv?: boolean; shell?: boolean | string } }) => ({
  command: command.command,
  args: command.args.map((arg) => (Redacted.isRedacted(arg) ? Redacted.value(arg) : arg)),
  ...(command.options.cwd && { cwd: command.options.cwd }),
  env: Object.fromEntries(Object.entries(command.options.env ?? {}).flatMap(([key, value]) => (value === undefined ? [] : [[key, Redacted.isRedacted(value) ? Redacted.value(value) : value]]))),
  ...(command.options.extendEnv !== undefined && { extendEnv: command.options.extendEnv }),
  ...(command.options.shell !== undefined && { shell: command.options.shell }),
})

export const spawner = (hand: Hand) =>
  ChildProcessSpawner.make(
    Effect.fnUntraced(function* (command) {
      if (command._tag === "PipedCommand") return yield* PlatformError.badArgument({ module: "ChildProcess", method: "spawn", description: "the hand does not run piped commands" })
      const stdin = command.options.stdin
      const stdinConfig = typeof stdin === "object" && !Stream.isStream(stdin) ? stdin : { stream: stdin, endOnDone: true }
      const stdinStream = Stream.isStream(stdinConfig.stream) ? stdinConfig.stream : undefined
      const hasStdin = Boolean(stdinStream) || !stdinConfig.stream || stdinConfig.stream === "pipe"
      const endStdin = stdinConfig.endOnDone !== false
      const { started, queue, abort } = yield* startProcess(hand, { ...commandBody(command), stdin: hasStdin })
      const stdout = yield* Queue.unbounded<Uint8Array, Cause.Done>()
      const stderr = yield* Queue.unbounded<Uint8Array, Cause.Done>()
      const exit = yield* Deferred.make<ChildProcessSpawner.ExitCode, PlatformError.PlatformError>()
      yield* Effect.gen(function* () {
        while (true) {
          const line = yield* Queue.take(queue)
          if (line.type === "stdout" || line.type === "stderr") yield* Queue.offer(line.type === "stdout" ? stdout : stderr, new Uint8Array(Buffer.from(line.data, "base64")))
          if (line.type === "exit") {
            yield* line.signal
              ? Deferred.fail(exit, failure("exitCode")(new CrossSpawnSpawner.KilledBySignal(line.signal as NodeJS.Signals)))
              : Deferred.succeed(exit, ChildProcessSpawner.ExitCode(line.code ?? 1))
            return
          }
        }
      }).pipe(
        Effect.catchCause((cause) => Deferred.failCause(exit, Cause.hasFails(cause) && !Cause.isDone(Cause.squash(cause)) ? (cause as Cause.Cause<PlatformError.PlatformError>) : Cause.fail(failure("output")(new Error("the hand closed the stream before the process exited"))))),
        Effect.ensuring(Effect.andThen(Queue.end(stdout), Queue.end(stderr))),
        Effect.forkScoped,
      )
      const writeStdin = (bytes: Uint8Array, end: boolean) =>
        Effect.tryPromise({ try: () => post(hand, `/process/${started.id}/stdin`, new Uint8Array(bytes), undefined, end ? { "x-end": "1" } : {}), catch: failure("stdin") }).pipe(Effect.asVoid)
      if (stdinStream)
        yield* stdinStream.pipe(
          Stream.runForEach((bytes) => writeStdin(bytes, false)),
          Effect.andThen(endStdin ? writeStdin(new Uint8Array(), true) : Effect.void),
          Effect.ignore,
          Effect.forkScoped,
        )
      return ChildProcessSpawner.makeHandle({
        pid: ChildProcessSpawner.ProcessId(started.pid),
        exitCode: Deferred.await(exit),
        isRunning: Deferred.isDone(exit).pipe(Effect.map((done) => !done)),
        kill: (options) =>
          Effect.tryPromise({
            try: () => post(hand, `/process/${started.id}/kill`, JSON.stringify({ signal: options?.killSignal ?? "SIGTERM" }), undefined, { "content-type": "application/json" }),
            catch: failure("kill"),
          }).pipe(Effect.andThen(Deferred.await(exit).pipe(Effect.ignore)), Effect.timeout(options?.forceKillAfter ?? "5 seconds"), Effect.catchTag("TimeoutError", () => Effect.sync(() => abort.abort()))),
        stdin: Sink.forEachArray((chunks: ReadonlyArray<Uint8Array>) => Effect.forEach(chunks, (bytes) => writeStdin(bytes, false), { discard: true })).pipe(
          Sink.mapEffect(() => (endStdin ? writeStdin(new Uint8Array(), true) : Effect.void)),
        ),
        stdout: Stream.fromQueue(stdout),
        stderr: Stream.fromQueue(stderr),
        all: Stream.merge(Stream.fromQueue(stdout), Stream.fromQueue(stderr)),
        getInputFd: () => Sink.drain,
        getOutputFd: () => Stream.empty,
        unref: Effect.succeed(Effect.void),
      })
    }),
  )

/** Runs a command whose merged output goes to `outputFile` on the hand; only the exit comes back over the link. */
const spawnToFile =
  (hand: Hand): NonNullable<EnvironmentDriver.Driver["spawnToFile"]> =>
  (input) =>
    Effect.gen(function* () {
      const { started, queue, abort } = yield* startProcess(hand, { command: input.command, args: input.args, cwd: input.cwd, env: input.env, outputFile: input.outputFile })
      const exit = yield* Deferred.make<EnvironmentDriver.SpawnedFileExit, PlatformError.PlatformError>()
      yield* Effect.gen(function* () {
        while (true) {
          const line = yield* Queue.take(queue)
          if (line.type === "exit") return yield* Deferred.succeed(exit, { code: line.code, ...(line.signal && { signal: line.signal }), bytes: line.bytes ?? 0, ...(line.lines !== undefined && { lines: line.lines }) })
        }
      }).pipe(
        Effect.catchCause(() => Deferred.fail(exit, failure("output")(new Error("the hand closed the stream before the process exited")))),
        Effect.forkScoped,
      )
      return {
        pid: started.pid,
        exit: Deferred.await(exit),
        kill: (options) =>
          Effect.tryPromise({
            try: () => post(hand, `/process/${started.id}/kill`, JSON.stringify({ signal: options?.killSignal ?? "SIGTERM" }), undefined, { "content-type": "application/json" }),
            catch: failure("kill"),
          }).pipe(Effect.andThen(Deferred.await(exit).pipe(Effect.ignore)), Effect.timeout(options?.forceKillAfter ?? "5 seconds"), Effect.catchTag("TimeoutError", () => Effect.sync(() => abort.abort()))),
      } satisfies EnvironmentDriver.SpawnedFileProcess
    })

/** The environment opencode uses for a workspace on this hand. */
export const driver = (hand: Hand): EnvironmentDriver.Driver => ({ spawner: spawner(hand), spawnToFile: spawnToFile(hand), overrides: files(hand) })

export const handProvider = "hand"

/** The `hand` workspace provider: a workspace's binding is its hand's URL and token, given at attach. */
export const handWorkspaceDriver = WorkspaceDriver.make({
  create: () => Effect.fail(new WorkspaceDriver.Error({ message: "attach a hand with its binding instead" })),
  connect: (input) => Effect.succeed(driver(input.binding as Hand)),
  suspendForIdle: () => Effect.void,
  destroy: () => Effect.void,
})

/** The body of POST /bh/sessions. Without `hand`, the session works in `directory` on the brain's own machine. */
export type CreateSession = { title: string; model: { id: string; providerID: string }; directory: string; hand?: Hand }

/** Creates a session, in a workspace on its hand when it has one. Shared by host.ts and the Durable Object brain. */
export const createSession = (
  services: {
    readonly attach: (input: { provider: string; binding: Hand }) => Effect.Effect<unknown, unknown>
    readonly create: (input: never) => Effect.Effect<unknown, unknown>
  },
  body: CreateSession,
) =>
  Effect.gen(function* () {
    const workspaceID = body.hand ? yield* services.attach({ provider: handProvider, binding: body.hand }) : undefined
    return yield* services.create({ title: body.title, model: body.model, location: { directory: body.directory, ...(workspaceID ? { workspaceID } : {}) } } as never)
  })

/** The body of POST /bh/replay: a session's events from the session log, and the workspace to re-attach. */
export type Replay = {
  events: Array<{ id: string; type: string; created: number; durable: { aggregateID: string; seq: number; version: number }; data: Record<string, unknown> }>
  workspace?: { id: string; binding: Hand }
  /** Instruction blobs by hash, from GET /bh/instruction-blobs. */
  blobs?: Record<string, unknown>
}
