// Hands: where a session's tools run. `own` is the brain's own machine; the others run the hand program (hand.ts).
//
//   own   opencode's local tools, in a folder on the brain's machine
//   mac   hand.ts as a local process, in its own folder the brain never uses
//   ecs   hand.ts in a Docker container, one for each hand

import { randomBytes } from "node:crypto"
import { mkdir, mkdtemp, rm } from "node:fs/promises"
import type { Brain } from "./brain.js"
import { ecsTaskArgs, readyUrl, root, scratch } from "./brain.js"
import type { Hand } from "./driver.js"
import { handToken } from "./hand.js"
import { trustingFetch, type Tls } from "./tls.js"

export type StartedHand = {
  /** The session's working directory, as a path on the hand. */
  directory: string
  /** The hand program to attach, or undefined for the brain's own machine. */
  hand?: Hand
  /** The hand's signing key, a secret W4 looks for. */
  key?: string
  /**
   * F1: the hand is gone. `replace` then starts a new, empty hand with the same key and working directory, as a
   * platform replaces a dead task, and returns its URL.
   */
  kill?: () => Promise<void>
  replace?: () => Promise<string>
  stop: () => Promise<void>
}

/** `keepOrphansMs` turns on the hand's half of the F5 fix: a process outlives a dropped stream that long. */
export type HandOptions = { keepOrphansMs?: number }

/** A token for the hand that expires in one day. */
const tokenFor = (key: string) => handToken(key, Math.floor(Date.now() / 1000) + 86_400)

const handEnv = (key: string, tls: Tls | undefined, options: HandOptions) => ({
  HAND_KEY: key,
  ...(tls && { HAND_TLS_CERT: tls.cert, HAND_TLS_KEY: tls.key }),
  ...(options.keepOrphansMs && { HAND_KEEP_ORPHANS_MS: String(options.keepOrphansMs) }),
})

export const startOwnHand = async (brain: Brain, _tls?: Tls, _options?: HandOptions): Promise<StartedHand> => ({ directory: brain.work, stop: async () => {} })

/** The hand program as a local process, with its own folder. */
export const startMacHand = async (_brain: Brain, tls?: Tls, options: HandOptions = {}): Promise<StartedHand> => {
  await mkdir(scratch, { recursive: true })
  const folder = await mkdtemp(`${scratch}/hand-`)
  const directory = `${folder}/work`
  await mkdir(directory, { recursive: true })
  const key = randomBytes(32).toString("hex")
  let child: ReturnType<typeof Bun.spawn> | undefined
  const launch = async () => {
    const started = Bun.spawn(["bun", `${root}/hand.ts`], {
      cwd: directory,
      env: { PATH: process.env.PATH!, HOME: folder, PORT: "0", LANG: "en_US.UTF-8", BH_PROBES: `${root}/probes`, ...(process.env.HAND_LOG && { HAND_LOG: process.env.HAND_LOG }), ...handEnv(key, tls, options) },
      stdout: "pipe",
      stderr: process.env.HAND_STDERR ? "inherit" : "ignore",
    })
    child = started
    return readyUrl(started.stdout as ReadableStream<Uint8Array<ArrayBuffer>>, async () => `the hand stopped before it was ready (exit ${await started.exited})`)
  }
  const kill = async () => {
    if (!child) return
    child.kill("SIGKILL")
    await child.exited
    child = undefined
  }
  const stop = async () => {
    await kill()
    await rm(folder, { recursive: true, force: true })
  }
  try {
    const url = await launch()
    return {
      directory,
      hand: { url, token: tokenFor(key) },
      key,
      kill,
      replace: async () => {
        // A new machine: the working directory is empty again.
        await rm(directory, { recursive: true, force: true })
        await mkdir(directory, { recursive: true })
        return launch()
      },
      stop,
    }
  } catch (error) {
    await stop()
    throw error
  }
}

/** The hand image, tagged with a hash of its inputs and built when that tag is missing, so it never runs stale code. */
export const handImage = async () => {
  const inputs = ["docker/hand.Dockerfile", "hand.ts", "probes/mcp.ts"]
  const hash = new Bun.CryptoHasher("sha256")
  for (const input of inputs) hash.update(await Bun.file(`${root}/${input}`).arrayBuffer())
  const tag = `brains-hands-hand:${hash.digest("hex").slice(0, 12)}`
  if ((await Bun.$`docker image inspect ${tag}`.quiet().nothrow()).exitCode !== 0)
    await Bun.$`docker build --quiet --label experiment=brains-hands -f docker/hand.Dockerfile -t ${tag} .`.cwd(root).quiet()
  return tag
}

/**
 * The ECS hand: one Docker container for each hand, built from docker/hand.Dockerfile. Its working directory, /work,
 * exists only in the container. The 20 s Fargate start is added by the runner as a modelled delay, not here.
 */
export const startEcsHand = async (_brain: Brain, tls?: Tls, options: HandOptions = {}): Promise<StartedHand> => {
  const key = randomBytes(32).toString("hex")
  const image = await handImage()
  let container = ""
  const launch = async () => {
    const env = handEnv(key, tls, options)
    // Secrets go in through the environment of `docker run`, not its arguments, so `ps` does not show them.
    const run = Bun.spawn(
      ["docker", "run", "--detach", "--rm", "--label", "experiment=brains-hands", ...ecsTaskArgs, ...Object.keys(env).flatMap((name) => ["--env", name]), ...(process.env.HAND_LOG ? ["--env", "HAND_LOG=/tmp/hand.log"] : []), "--publish", "127.0.0.1::4100", image],
      { env: { ...process.env, ...env }, stdout: "pipe", stderr: "pipe" },
    )
    container = (await new Response(run.stdout).text()).trim()
    if ((await run.exited) !== 0) throw new Error(`docker run failed: ${await new Response(run.stderr).text()}`)
    const port = (await Bun.$`docker port ${container} 4100/tcp`.text()).trim().split("\n")[0]!.split(":").at(-1)
    const url = `${tls ? "https" : "http"}://127.0.0.1:${port}`
    // Ready when the hand answers; it refuses a request without a token with 401.
    for (let attempt = 0; ; attempt++) {
      const status = await trustingFetch(tls)(url).then((response) => response.status).catch(() => 0)
      if (status === 401) break
      if (attempt > 100) throw new Error(`the hand in ${container} did not answer within 10 s`)
      await Bun.sleep(100)
    }
    return url
  }
  const kill = async () => {
    if (container) await Bun.$`docker rm --force ${container}`.quiet().nothrow()
  }
  try {
    const url = await launch()
    return { directory: "/work", hand: { url, token: tokenFor(key) }, key, kill, replace: launch, stop: kill }
  } catch (error) {
    await kill()
    throw error
  }
}
