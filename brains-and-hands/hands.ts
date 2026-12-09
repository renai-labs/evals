// Hands: where a session's tools run. `own` (colocated) is the brain's own machine; the others run hand.ts.
//
//   own   opencode's local tools, in a folder on the brain's machine; no hand program
//   mac   hand.ts as a local process; a cloud brain reaches it through a cloudflared quick tunnel
//   ec2   hand.ts in a container on the EC2 box: hand-1..4 (one session each) or hand-shared, behind Caddy
//   e2b   hand.ts in its own E2B sandbox, https://4100-<sandbox>.e2b.app
//
// The runner and a brain outside the box reach an EC2 hand at https://hand-N.bh.agentfactorio.com; the EC2 brain
// reaches it at http://hand-N:4100 (brain.reach).

import { randomBytes } from "node:crypto"
import { mkdir, mkdtemp, rm } from "node:fs/promises"
import type { Sandbox } from "e2b"
import type { Brain } from "./brain.js"
import { createSandbox, readyUrl, removeOurContainer, root, scratch, taskArgs } from "./brain.js"
import { dockerExec, ec2, ec2Docker, ec2Url } from "./cloud.js"
import type { Hand } from "./driver.js"
import { handToken } from "./hand.js"

export type StartedHand = {
  /** The session's working directory, as a path on the hand. */
  directory: string
  /** The hand program as the runner reaches it, or undefined for the brain's own machine. */
  hand?: Hand
  /** The hand's signing key, a secret W4 looks for. */
  key?: string
  /**
   * F1: the hand is gone. `replace` then starts a new, empty hand with the same key and working directory, as a
   * platform replaces a dead task, and returns its URL as the runner reaches it. The URL changes for E2B: the brain
   * must be re-pointed (POST /bh/rebind).
   */
  kill?: () => Promise<void>
  replace?: () => Promise<string>
  /** F5 on a link without Toxiproxy: the hand drops every connection for `ms`. */
  cut?: (ms: number) => Promise<void>
  stop: () => Promise<void>
}

/**
 * `keepOrphansMs` turns on the hand's half of the F5 fix: a process outlives a dropped stream that long. `shared`
 * picks the shared EC2 hand (W3, W4's shared shape). `directory` sets the working directory on a shared hand.
 */
export type HandOptions = { keepOrphansMs?: number; shared?: boolean; directory?: string }

/** A token for the hand that expires in one day. */
const tokenFor = (key: string) => handToken(key, Math.floor(Date.now() / 1000) + 86_400)

const handEnv = (key: string, options: HandOptions) => ({
  HAND_KEY: key,
  ...(options.keepOrphansMs && { HAND_KEEP_ORPHANS_MS: String(options.keepOrphansMs) }),
})

/** The F5 switch, through the hand's own API. */
const switchOff = (hand: () => Hand) => async (ms: number) => {
  const response = await fetch(`${hand().url}/bh/switch`, { method: "POST", headers: { authorization: `Bearer ${hand().token}`, "content-type": "application/json" }, body: JSON.stringify({ downMs: ms }) })
  if (response.status !== 204) throw new Error(`the hand's switch answered ${response.status}`)
}

/** Colocated: the brain's own machine. A second directory on it for W4's other session. */
export const startOwnHand = async (brain: Brain, options: HandOptions = {}): Promise<StartedHand> => {
  const directory = options.directory ?? brain.work
  if (options.directory && brain.exec) await brain.exec(`mkdir -p '${options.directory}'`, "/")
  return { directory, stop: async () => {} }
}

/**
 * A cloudflared quick tunnel to a local port: https://<random>.trycloudflare.com. Best-effort (Cloudflare's terms);
 * the smoke run checks that streams pass. Waits until `reaches` says the brain gets the hand's 401 through it.
 */
export const quickTunnel = async (port: number, reaches: (url: string) => Promise<boolean>) => {
  const child = Bun.spawn(["cloudflared", "tunnel", "--no-autoupdate", "--url", `http://127.0.0.1:${port}`], { stdout: "ignore", stderr: "pipe" })
  const reader = (child.stderr as ReadableStream<Uint8Array<ArrayBuffer>>).pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ""
  let url: string | undefined
  const deadline = Date.now() + 30_000
  while (!url) {
    const chunk = await Promise.race([reader.read(), Bun.sleep(Math.max(0, deadline - Date.now())).then(() => undefined)])
    if (!chunk || chunk.done) {
      child.kill()
      throw new Error("cloudflared did not print a tunnel URL within 30 s")
    }
    buffer += chunk.value
    url = buffer.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/)?.[0]
  }
  void (async () => {
    while (!(await reader.read()).done);
  })()
  // The name needs a few seconds before it resolves. The check runs where the hand is used, on the brain: a lookup
  // from this Mac before the name exists would be cached as missing here.
  for (let attempt = 0; ; attempt++) {
    if (await reaches(url).catch(() => false)) break
    if (attempt > 120) {
      child.kill()
      throw new Error(`the tunnel ${url} did not reach the hand within 120 s`)
    }
    await Bun.sleep(1_000)
  }
  return { url, stop: async () => (child.kill(), void (await child.exited)) }
}

/** The hand program as a local process, with its own folder. A cloud brain reaches it through a quick tunnel. */
export const startMacHand = async (brain: Brain, options: HandOptions = {}): Promise<StartedHand> => {
  const tunnelled = !brain.url.startsWith("http://127.0.0.1") && !brain.url.startsWith("https://127.0.0.1")
  await mkdir(scratch, { recursive: true })
  const folder = await mkdtemp(`${scratch}/hand-`)
  const directory = `${folder}/work`
  await mkdir(directory, { recursive: true })
  const key = randomBytes(32).toString("hex")
  let child: ReturnType<typeof Bun.spawn> | undefined
  let port = 0
  const launch = async () => {
    const started = Bun.spawn(["bun", `${root}/hand.ts`], {
      cwd: directory,
      env: { PATH: process.env.PATH!, HOME: folder, PORT: String(port), LANG: "en_US.UTF-8", BH_PROBES: `${root}/probes`, ...(process.env.HAND_LOG && { HAND_LOG: process.env.HAND_LOG }), ...handEnv(key, options) },
      stdout: "pipe",
      stderr: process.env.HAND_STDERR ? "inherit" : "ignore",
    })
    child = started
    const url = await readyUrl(started.stdout as ReadableStream<Uint8Array<ArrayBuffer>>, async () => `the hand stopped before it was ready (exit ${await started.exited})`)
    // A replaced hand listens on the same port, so the tunnel keeps reaching it.
    port = Number(new URL(url).port)
    return url
  }
  const kill = async () => {
    if (!child) return
    child.kill("SIGKILL")
    await child.exited
    child = undefined
  }
  let tunnel: Awaited<ReturnType<typeof quickTunnel>> | undefined
  const stop = async () => {
    await tunnel?.stop()
    await kill()
    await rm(folder, { recursive: true, force: true })
  }
  try {
    const local = await launch()
    const reaches = async (url: string) => {
      const response = await fetch(`${brain.url}/bh/ping`, { method: "POST", headers: { authorization: brain.auth, "content-type": "application/json" }, body: JSON.stringify({ url, count: 1 }) })
      return response.ok && ((await response.json()) as { status: unknown }).status === 401
    }
    // Quick tunnels are best-effort: one that never becomes reachable is replaced once.
    if (tunnelled) tunnel = await quickTunnel(port, reaches).catch(() => quickTunnel(port, reaches))
    const hand: Hand = { url: tunnel?.url ?? local, token: tokenFor(key) }
    return {
      directory,
      hand,
      key,
      kill,
      replace: async () => {
        // A new machine: the working directory is empty again.
        await rm(directory, { recursive: true, force: true })
        await mkdir(directory, { recursive: true })
        await launch()
        return hand.url
      },
      cut: switchOff(() => hand),
      stop,
    }
  } catch (error) {
    await stop()
    throw error
  }
}

/** The hand image, tagged with a hash of its inputs and built when that tag is missing (on the EC2 box). */
export const handImage = async () => {
  const inputs = ["docker/hand.Dockerfile", "hand.ts", "probes/mcp.ts"]
  const hash = new Bun.CryptoHasher("sha256")
  for (const input of inputs) hash.update(await Bun.file(`${root}/${input}`).arrayBuffer())
  const tag = `brains-hands-hand:${hash.digest("hex").slice(0, 12)}`
  if ((await Bun.$`docker image inspect ${tag}`.quiet().nothrow()).exitCode !== 0)
    await Bun.$`docker build --quiet --label experiment=brains-hands -f docker/hand.Dockerfile -t ${tag} .`.cwd(root).quiet()
  return tag
}

/** EC2 hand slots in use by this process. */
const slotsInUse = new Set<string>()

/**
 * The EC2 hand: a container on the box, 1 vCPU / 2 GB pinned to its own core, from a slot hand-1..4, or the shared
 * hand. A new container per start: an empty machine with a new key.
 */
export const startEc2Hand = async (_brain: Brain, options: HandOptions = {}): Promise<StartedHand> => {
  await ec2Docker()
  // BH_HAND_SLOTS gives a parallel runner its own slots (e.g. "hand-1,hand-2"), so two runners never share one.
  const allowed = process.env.BH_HAND_SLOTS?.split(",")
  const slot = options.shared ? ec2.handShared : ec2.hands.find((slot) => !slotsInUse.has(slot.name) && (!allowed || allowed.includes(slot.name)))
  if (!slot) throw new Error("all four EC2 hand slots are in use")
  if (!options.shared) slotsInUse.add(slot.name)
  const key = randomBytes(32).toString("hex")
  const image = await handImage()
  const url = ec2Url(slot.name)
  const hand: Hand = { url, token: tokenFor(key) }
  const launch = async () => {
    await removeOurContainer(slot.name)
    const env = handEnv(key, options)
    // Secrets go in through the environment of `docker run`, not its arguments, so `ps` does not show them.
    const run = Bun.spawn(
      ["docker", "run", "--detach", "--name", slot.name, "--label", "experiment=brains-hands", "--network", ec2.network, ...taskArgs(slot.cpu), ...Object.keys(env).flatMap((name) => ["--env", name]), "--publish", `127.0.0.1:${slot.port}:4100`, image],
      { env: { ...process.env, ...env }, stdout: "pipe", stderr: "pipe" },
    )
    if ((await run.exited) !== 0) throw new Error(`docker run failed: ${await new Response(run.stderr).text()}`)
    // Ready when the hand answers through Caddy; it refuses a request without a token with 401.
    for (let attempt = 0; ; attempt++) {
      const status = await fetch(url).then((response) => response.status).catch(() => 0)
      if (status === 401) break
      if (attempt > 100) throw new Error(`the hand ${slot.name} did not answer within 20 s`)
      await Bun.sleep(200)
    }
    return url
  }
  const kill = () => removeOurContainer(slot.name)
  const stop = async () => {
    await kill()
    slotsInUse.delete(slot.name)
  }
  try {
    await launch()
    const directory = options.directory ?? "/work"
    if (options.directory) await dockerExec(slot.name, `mkdir -p '${options.directory}'`)
    return { directory, hand, key, kill, replace: launch, cut: switchOff(() => hand), stop }
  } catch (error) {
    await stop()
    throw error
  }
}

/** Starts hand.ts in a sandbox and waits until its public URL answers. */
const launchInSandbox = async (sandbox: Sandbox, key: string, options: HandOptions) => {
  await sandbox.commands.run("mkdir -p /home/user/work && cd /home/user/work && exec bun /opt/hand/hand.ts >> /tmp/hand.log 2>&1", {
    background: true,
    envs: { ...handEnv(key, options), HAND_HOST: "0.0.0.0", PORT: "4100", BH_PROBES: "/opt/hand/probes" },
    timeoutMs: 0,
  })
  const url = `https://${sandbox.getHost(4100)}`
  for (let attempt = 0; ; attempt++) {
    const status = await fetch(url).then((response) => response.status).catch(() => 0)
    if (status === 401) return url
    if (attempt > 150) throw new Error(`the hand in sandbox ${sandbox.sandboxId} did not answer within 30 s`)
    await Bun.sleep(200)
  }
}

/** The E2B hand: hand.ts in its own sandbox (1 vCPU / 2 GB), from the brains-hands-hand template. */
export const startE2bHand = async (_brain: Brain, options: HandOptions = {}): Promise<StartedHand & { sandbox: () => Sandbox }> => {
  const key = randomBytes(32).toString("hex")
  let sandbox = await createSandbox("hand")
  const hand: Hand = { url: "", token: tokenFor(key) }
  const stop = async () => void (await sandbox.kill().catch(() => {}))
  try {
    hand.url = await launchInSandbox(sandbox, key, options)
    const directory = options.directory ?? "/home/user/work"
    if (options.directory) await sandbox.commands.run(`mkdir -p '${options.directory}'`)
    return {
      directory,
      hand,
      key,
      kill: stop,
      // A new sandbox: an empty machine at a new URL; the caller re-points the brain.
      replace: async () => {
        sandbox = await createSandbox("hand")
        hand.url = await launchInSandbox(sandbox, key, options)
        return hand.url
      },
      cut: switchOff(() => hand),
      sandbox: () => sandbox,
      stop,
    }
  } catch (error) {
    await stop()
    throw error
  }
}
