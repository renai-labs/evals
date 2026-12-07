// Setup and teardown of the cloud run. Every command that creates, changes or deletes something needs --yes.
//
//   bun cloud-setup.ts plan                  terraform init + plan (read-only), writes infra/plan.bin
//   bun cloud-setup.ts apply --yes           applies infra/plan.bin
//   bun cloud-setup.ts box --yes             on the EC2 box: builds images, starts model, Postgres, copier
//   bun cloud-setup.ts deploy-do --yes       deploys the Worker brains-hands-brain and its secrets
//   bun cloud-setup.ts e2b-templates --yes   builds the two E2B templates (name check first)
//   bun cloud-setup.ts status                what exists, read-only
//   bun cloud-setup.ts teardown --yes        sandboxes → templates → Worker → terraform destroy → verify
//
// Needs: AWS profile useren-admin; CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID for the Worker; the E2B key file.

import { randomBytes } from "node:crypto"
import { mkdtemp, rm } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { parseArgs } from "node:util"
import { Sandbox, Template, defaultBuildLogger } from "e2b"
import { brainImage, removeOurContainer } from "./brain.js"
import { aws, e2bKey, e2bMetadata, e2bTemplates, ec2, ec2Docker, ec2Url, gateway, readState, root, tag, writeState } from "./cloud.js"
import { handImage } from "./hands.js"

const { values, positionals } = parseArgs({ allowPositionals: true, options: { yes: { type: "boolean", default: false } } })
const command = positionals[0]
const evals = path.dirname(root)
const infra = `${root}/infra`

const confirmed = () => {
  if (!values.yes) throw new Error(`${command} changes production accounts; run it again with --yes`)
}

const workerName = "brains-hands-brain"

/** The Worker's wrangler config: Durable Objects with SQLite, 5 min CPU per request for the compute benchmark. */
const wranglerConfig = () => ({
  name: workerName,
  main: `${root}/do/worker.ts`,
  compatibility_date: "2026-11-01",
  compatibility_flags: ["nodejs_compat"],
  workers_dev: true,
  durable_objects: { bindings: [{ name: "BRAIN", class_name: "Brain" }] },
  migrations: [{ tag: "v1", new_sqlite_classes: ["Brain"] }],
  limits: { cpu_ms: 300_000 },
  observability: { enabled: true, logs: { enabled: true, invocation_logs: true } },
  tags: [`experiment=${tag.experiment}`],
})

const wrangler = (args: string[], stdin?: string) => {
  const token = process.env.CLOUDFLARE_API_TOKEN
  const account = process.env.CLOUDFLARE_ACCOUNT_ID
  if (!token || !account) throw new Error("set CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID")
  return Bun.spawn([`${evals}/node_modules/.bin/wrangler`, ...args], {
    cwd: root,
    env: { PATH: process.env.PATH!, HOME: process.env.HOME!, CLOUDFLARE_API_TOKEN: token, CLOUDFLARE_ACCOUNT_ID: account, WRANGLER_SEND_METRICS: "false", CI: "1" },
    stdin: stdin === undefined ? "ignore" : new Blob([stdin]),
    stdout: "pipe",
    stderr: "pipe",
  })
}

const output = async (child: ReturnType<typeof Bun.spawn>) => {
  const [stdout, stderr] = await Promise.all([new Response(child.stdout as ReadableStream).text(), new Response(child.stderr as ReadableStream).text()])
  const code = await child.exited
  if (code !== 0) throw new Error(`exit ${code}: ${stderr.slice(-2000)}`)
  return stdout
}

/** Our sandboxes, running and paused: only those with our metadata. */
const ourSandboxes = async () => {
  const apiKey = await e2bKey()
  const found: Array<{ sandboxId: string; state: string }> = []
  const paginator = Sandbox.list({ apiKey, query: { metadata: e2bMetadata, state: ["running", "paused"] } })
  while (paginator.hasNext) for (const item of await paginator.nextItems()) found.push({ sandboxId: item.sandboxId, state: item.state })
  return found
}

/** Builds one E2B template from a small context folder, as Ren's packages/cell/e2b/stage.ts does. */
const buildTemplate = async (name: string, files: Array<[string, string]>, dockerfile: string) => {
  const context = await mkdtemp(path.join(os.tmpdir(), "bh-template-"))
  try {
    for (const [from, to] of files) await Bun.write(path.join(context, to), Bun.file(from))
    const hash = new Bun.CryptoHasher("sha256").update(dockerfile)
    for (const [from] of files) hash.update(await Bun.file(from).arrayBuffer())
    const version = hash.digest("hex").slice(0, 12)
    const apiKey = await e2bKey()
    if (await Template.exists(name, { apiKey })) {
      const tags = await Template.getTags(name, { apiKey })
      if (tags.some((each) => each.tag === version)) return `${name}:${version}`
    }
    await Template.build(Template({ fileContextPath: context }).fromDockerfile(dockerfile), `${name}:${version}`, { apiKey, cpuCount: 1, memoryMB: 2048, onBuildLogs: defaultBuildLogger() })
    return `${name}:${version}`
  } finally {
    await rm(context, { recursive: true, force: true })
  }
}

const base = `FROM oven/bun:1.4.5-slim
RUN apt-get update && apt-get install --yes --no-install-recommends ripgrep git procps ca-certificates curl nodejs npm sudo && rm -rf /var/lib/apt/lists/*
RUN (id -u user >/dev/null 2>&1 || useradd --create-home --shell /bin/bash user)
RUN npm install --global @modelcontextprotocol/server-filesystem@2.4.2
`

switch (command) {
  case "plan": {
    await Bun.$`terraform -chdir=${infra} init -input=false`
    await Bun.$`terraform -chdir=${infra} plan -input=false -out plan.bin`
    // The plan must only create: no update, replace or delete of anything.
    const plan = (await Bun.$`terraform -chdir=${infra} show -json plan.bin`.json()) as { resource_changes?: Array<{ address: string; change: { actions: string[] } }> }
    const other = (plan.resource_changes ?? []).filter((change) => !change.change.actions.every((action) => action === "create" || action === "no-op" || action === "read"))
    console.log(other.length ? `NOT create-only:\n${other.map((change) => `  ${change.address}: ${change.change.actions.join(",")}`).join("\n")}` : `create-only: ${(plan.resource_changes ?? []).filter((change) => change.change.actions.includes("create")).length} resources`)
    break
  }
  case "apply": {
    confirmed()
    await Bun.$`terraform -chdir=${infra} apply -input=false plan.bin`
    break
  }
  case "box": {
    confirmed()
    await ec2Docker()
    // The box was just booted by user-data; wait until it created the network.
    for (let attempt = 0; (await Bun.$`docker network inspect ${ec2.network}`.quiet().nothrow()).exitCode !== 0; attempt++) {
      if (attempt > 60) throw new Error(`network ${ec2.network} missing on the box: user-data did not finish`)
      await Bun.sleep(5_000)
    }
    const [brain, hand] = [await brainImage(), await handImage()]
    console.log(`images: ${brain}, ${hand}`)
    const modelKey = randomBytes(24).toString("hex")
    const logKey = randomBytes(24).toString("hex")
    const pgPassword = randomBytes(16).toString("hex")
    const run = async (name: string, args: string[], env: Record<string, string>) => {
      await removeOurContainer(name)
      const child = Bun.spawn(["docker", "run", "--detach", "--restart", "unless-stopped", "--name", name, "--label", "experiment=brains-hands", "--network", ec2.network, "--cpuset-cpus", ec2.sharedCpus, ...Object.keys(env).flatMap((key) => ["--env", key]), ...args], { env: { ...process.env, ...env }, stdout: "pipe", stderr: "pipe" })
      await output(child)
    }
    await run("pg", ["postgres:17-alpine"], { POSTGRES_PASSWORD: pgPassword })
    await run(ec2.model.name, ["--publish", `127.0.0.1:${ec2.model.port}:${ec2.model.port}`, brain, "bun", "/opt/bh/brains-and-hands/model.ts"], { PORT: String(ec2.model.port), MODEL_HOST: "0.0.0.0", MODEL_KEY: modelKey })
    await run(ec2.log.name, ["--publish", `127.0.0.1:${ec2.log.port}:${ec2.log.port}`, brain, "bun", "/opt/bh/brains-and-hands/copier.ts"], { PORT: String(ec2.log.port), LOG_KEY: logKey, DATABASE_URL: `postgres://postgres:${pgPassword}@pg:5432/postgres` })
    await writeState({ modelKey, logKey })
    for (const name of [ec2.model.name, ec2.log.name]) {
      const status = await fetch(ec2Url(name)).then((response) => response.status).catch((error) => String(error))
      console.log(`${ec2Url(name)}: ${status} (401 expected)`)
    }
    break
  }
  case "deploy-do": {
    confirmed()
    const config = `${root}/.cache/cloud/wrangler.json`
    await Bun.write(config, JSON.stringify(wranglerConfig(), null, 2))
    const deployed = await output(wrangler(["deploy", "--config", config]))
    const url = deployed.match(/https:\/\/[\w.-]+\.workers\.dev/)?.[0]
    if (!url) throw new Error(`no workers.dev URL in wrangler's output:\n${deployed.slice(-1000)}`)
    const adminKey = randomBytes(32).toString("hex")
    const plantEnv = `bhplant-env-${randomBytes(6).toString("hex")}`
    const secrets = { ADMIN_KEY: adminKey, GATEWAY_API_KEY: (await gateway()).key, BH_FAKE_CLOUD_KEY: plantEnv }
    await output(wrangler(["secret", "bulk", "--config", config], JSON.stringify(secrets)))
    await writeState({ doUrl: url, doAdminKey: adminKey, doPlantEnv: plantEnv })
    console.log(`deployed ${url}`)
    break
  }
  case "e2b-templates": {
    confirmed()
    const brainFiles: Array<[string, string]> = [
      [`${evals}/package.json`, "package.json"],
      [`${evals}/bun.lock`, "bun.lock"],
      ...["host.ts", "driver.ts", "timing.ts", "probes/mcp.ts", "probes/skills/probe/SKILL.md", "probes/skills/w5/SKILL.md", "probes/skills/w5/reference.md", "probes/skills/w5/scripts/probe.sh"].map((file): [string, string] => [`${root}/${file}`, `brains-and-hands/${file}`]),
    ]
    const brain = await buildTemplate(
      e2bTemplates.brain,
      brainFiles,
      `${base}WORKDIR /opt/bh
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production
COPY brains-and-hands brains-and-hands
RUN chmod -R a+rX /opt/bh
`,
    )
    const hand = await buildTemplate(
      e2bTemplates.hand,
      [[`${root}/hand.ts`, "hand.ts"], [`${root}/probes/mcp.ts`, "probes/mcp.ts"]],
      `${base}COPY hand.ts /opt/hand/hand.ts
COPY probes/mcp.ts /opt/hand/probes/mcp.ts
RUN chmod -R a+rX /opt/hand
`,
    )
    await writeState({ e2b: { brain, hand } })
    console.log(`templates: ${brain}, ${hand}`)
    break
  }
  case "status": {
    const state = await readState()
    console.log(`Worker: ${state.doUrl ?? "not deployed"}`)
    console.log(`E2B templates: ${JSON.stringify(state.e2b ?? {})}`)
    const tfState = (await Bun.$`terraform -chdir=${infra} state list`.quiet().nothrow()).stdout.toString().trim()
    console.log(`terraform: ${tfState ? `${tfState.split("\n").length} resources` : "nothing"}`)
    const tagged = await aws(["resourcegroupstaggingapi", "get-resources", "--tag-filters", "Key=experiment,Values=brains-hands", "--query", "ResourceTagMappingList[].ResourceARN", "--output", "text"]).quiet().nothrow()
    console.log(`AWS tagged: ${tagged.stdout.toString().trim() || "none"}`)
    if (await Bun.file((await import("./cloud.js")).e2bKeyFile).exists()) console.log(`E2B sandboxes: ${JSON.stringify(await ourSandboxes())}`)
    break
  }
  case "teardown": {
    confirmed()
    const apiKey = await e2bKey()
    for (const sandbox of await ourSandboxes()) {
      await Sandbox.kill(sandbox.sandboxId, { apiKey })
      console.log(`killed sandbox ${sandbox.sandboxId} (${sandbox.state})`)
    }
    // The SDK has no template delete; the CLI does, with the key in its environment only.
    for (const name of Object.values(e2bTemplates))
      if (await Template.exists(name, { apiKey })) {
        await Bun.$`e2b template delete ${name} --yes`.env({ PATH: process.env.PATH!, HOME: process.env.HOME!, E2B_API_KEY: apiKey })
        console.log(`deleted template ${name}`)
      }
    if ((await readState()).doUrl) {
      await output(wrangler(["delete", "--name", workerName, "--force"]))
      console.log(`deleted Worker ${workerName}`)
    }
    await Bun.$`terraform -chdir=${infra} destroy -input=false -auto-approve`
    const left = (await aws(["resourcegroupstaggingapi", "get-resources", "--tag-filters", "Key=experiment,Values=brains-hands", "--query", "ResourceTagMappingList[].ResourceARN", "--output", "text"]).text()).trim()
    console.log(left ? `STILL TAGGED (may lag a few minutes):\n${left}` : "nothing tagged remains in AWS")
    console.log(`E2B left: ${JSON.stringify(await ourSandboxes())}`)
    await writeState({ doUrl: undefined, doAdminKey: undefined, doPlantEnv: undefined, e2b: undefined })
    break
  }
  default:
    console.log("commands: plan, apply, box, deploy-do, e2b-templates, status, teardown")
}
process.exit(0)
