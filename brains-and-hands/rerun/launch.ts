// The rerun from the laptop (rerun.md 8). Every command that creates or changes something needs --yes.
//
//   bun rerun/launch.ts plan                     terraform plan of infra/ (read-only), create-only check
//   bun rerun/launch.ts apply --yes              applies it
//   bun rerun/launch.ts secrets --yes            the gateway and E2B keys into the two secrets, over stdin
//   bun rerun/launch.ts image --yes              builds the ARM image, pushes it to ECR in both regions
//   bun rerun/launch.ts templates --yes          builds the E2B templates (1 vCPU / 2 GB and 4 vCPU / 8 GB)
//   bun rerun/launch.ts mac-hand                 part A: hand.ts on this Mac behind a quick tunnel (keep it running)
//   bun rerun/launch.ts wave --yes --runs B1 [--max 4] [--predicted V1=20]   config to S3, starts the runner task
//   bun rerun/launch.ts logs                     the runner's log
//   bun rerun/launch.ts fetch                    s3 results → runs/rerun/<runId>/
//
// State (test CA, run ids, template tags, Mac hand) is in .cache/rerun, mode 0600. Keys never leave their files
// except into the two secrets and the runner config's E2B brains (in memory).

import { randomBytes } from "node:crypto"
import { chmod, cp, mkdir, mkdtemp, rm } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { parseArgs } from "node:util"
import { Template, defaultBuildLogger } from "e2b"
import { brainConfig } from "../brain.js"
import { e2bKey, gateway } from "../cloud.js"
import { handToken, startHand } from "../hand.js"
import { quickTunnel } from "../hands.js"
import { modelChoice } from "../run.js"

const { values, positionals } = parseArgs({ allowPositionals: true, options: { yes: { type: "boolean", default: false }, runs: { type: "string" }, max: { type: "string", default: "64" }, predicted: { type: "string" }, stagger: { type: "string", default: "120" }, cap: { type: "string", default: "18" }, "c-only": { type: "string" } } })
const command = positionals[0]
const root = path.dirname(import.meta.dir)
const evals = path.dirname(root)
const infra = `${root}/infra`
const state = `${root}/.cache/rerun`
const profile = "useren-admin"
await mkdir(state, { recursive: true })

const confirmed = () => {
  if (!values.yes) throw new Error(`${command} changes the production AWS account or E2B team; run it again with --yes`)
}
const aws = (region: string) => (args: string[]) => Bun.$`aws ${args} --profile ${profile} --region ${region}`
const east = aws("us-east-1")
/** Runs a command with `input` on stdin, so a secret is in no command line. */
const withStdin = async (argv: string[], input: string) => {
  const child = Bun.spawn(argv, { stdin: new Blob([input]), stdout: "pipe", stderr: "pipe" })
  const [stdout, stderr] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()])
  if ((await child.exited) !== 0) throw new Error(`${argv.slice(0, 3).join(" ")}: ${stderr.slice(0, 400)}`)
  return stdout
}
const awsArgs = (region: string, args: string[]) => ["aws", ...args, "--profile", profile, "--region", region]
const outputs = async () => (await Bun.$`terraform -chdir=${infra} output -json rerun`.json()) as { bucket: string; secrets: { gateway: string; e2b: string }; ecr: { east: string; far: string }; runner: { cluster: string; taskDefinition: string }; regions: { east: { subnets: string[]; securityGroup: string } } & Record<string, unknown> }
const save = async (name: string, value: unknown) => {
  await Bun.write(`${state}/${name}`, JSON.stringify(value, null, 2))
  await chmod(`${state}/${name}`, 0o600)
}
const load = async <T>(name: string) => (await Bun.file(`${state}/${name}`).exists() ? ((await Bun.file(`${state}/${name}`).json()) as T) : undefined)

/** The run's test CA: hands get certificates from it for their public IP, brains trust it. Made once. */
const testCa = async () => {
  const folder = `${state}/ca`
  if (!(await Bun.file(`${folder}/ca.pem`).exists())) {
    await mkdir(folder, { recursive: true })
    await Bun.$`openssl req -x509 -newkey rsa:2048 -nodes -days 7 -subj /CN=brains-hands-rerun-ca -keyout ca.key -out ca.pem`.cwd(folder).quiet()
    await chmod(`${folder}/ca.key`, 0o600)
  }
  return { cert: await Bun.file(`${folder}/ca.pem`).text(), key: await Bun.file(`${folder}/ca.key`).text() }
}

switch (command) {
  case "plan": {
    await Bun.$`terraform -chdir=${infra} init -input=false`.quiet()
    await Bun.$`terraform -chdir=${infra} plan -input=false -no-color -out plan.bin`
    const plan = (await Bun.$`terraform -chdir=${infra} show -json plan.bin`.json()) as { resource_changes?: Array<{ address: string; change: { actions: string[] } }> }
    const changes = plan.resource_changes ?? []
    const other = changes.filter((change) => !change.change.actions.every((action) => ["create", "no-op", "read"].includes(action)))
    console.log(other.length ? `NOT create-only:\n${other.map((change) => `  ${change.address}: ${change.change.actions.join(",")}`).join("\n")}` : `create-only: ${changes.filter((change) => change.change.actions.includes("create")).length} resources`)
    break
  }
  case "apply": {
    confirmed()
    await Bun.$`terraform -chdir=${infra} apply -input=false plan.bin`
    break
  }
  case "secrets": {
    confirmed()
    const { secrets } = await outputs()
    // Over stdin, so the values are in no command line and no Terraform state.
    await withStdin(awsArgs("us-east-1", ["secretsmanager", "put-secret-value", "--secret-id", secrets.gateway, "--secret-string", "file:///dev/stdin"]), (await gateway()).key)
    await withStdin(awsArgs("us-east-1", ["secretsmanager", "put-secret-value", "--secret-id", secrets.e2b, "--secret-string", "file:///dev/stdin"]), await e2bKey())
    console.log("secrets set")
    break
  }
  case "image": {
    confirmed()
    const { ecr } = await outputs()
    await Bun.$`docker build --platform linux/arm64 --label experiment=brains-hands -f brains-and-hands/rerun/Dockerfile -t brains-hands-rerun:rerun .`.cwd(evals)
    for (const [region, repository] of [["us-east-1", ecr.east], ["ap-south-1", ecr.far]] as const) {
      const registry = repository.split("/")[0]!
      const password = await aws(region)(["ecr", "get-login-password"]).text()
      await withStdin(["docker", "login", "--username", "AWS", "--password-stdin", registry], password)
      await Bun.$`docker tag brains-hands-rerun:rerun ${repository}:rerun`
      await Bun.$`docker push --quiet ${repository}:rerun`
    }
    break
  }
  case "templates": {
    confirmed()
    const context = await mkdtemp(path.join(os.tmpdir(), "bh-rerun-template-"))
    try {
      await cp(`${evals}/package.json`, `${context}/package.json`)
      await cp(`${evals}/bun.lock`, `${context}/bun.lock`)
      for (const file of ["host.ts", "hand.ts", "driver.ts", "timing.ts", "stats.ts", "probes", "rerun/machine.ts", "rerun/fixture"]) await cp(`${root}/${file}`, `${context}/brains-and-hands/${file}`, { recursive: true })
      const dockerfile = `FROM oven/bun:1.4.5-slim
RUN apt-get update && apt-get install --yes --no-install-recommends ripgrep git procps ca-certificates openssl curl sudo && rm -rf /var/lib/apt/lists/*
RUN (id -u user >/dev/null 2>&1 || useradd --create-home --shell /bin/bash user)
WORKDIR /opt/bh
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production
COPY brains-and-hands brains-and-hands
RUN chmod -R a+rX /opt/bh
`
      const hash = new Bun.CryptoHasher("sha256").update(dockerfile)
      for (const file of (await Array.fromAsync(new Bun.Glob("**/*").scan(context))).sort()) hash.update(file).update(await Bun.file(`${context}/${file}`).arrayBuffer())
      const version = hash.digest("hex").slice(0, 12)
      const apiKey = await e2bKey()
      const templates: Record<string, string> = {}
      for (const [size, name, cpuCount, memoryMB] of [["small", "brains-hands-rerun", 1, 2048], ["big", "brains-hands-rerun-big", 4, 8192]] as const) {
        await Template.build(Template({ fileContextPath: context }).fromDockerfile(dockerfile), `${name}:${version}`, { apiKey, cpuCount, memoryMB, onBuildLogs: defaultBuildLogger() })
        templates[size] = `${name}:${version}`
      }
      await save("templates.json", templates)
      console.log(`templates: ${JSON.stringify(templates)}`)
    } finally {
      await rm(context, { recursive: true, force: true })
    }
    break
  }
  case "mac-hand": {
    // Part A's hand: hand.ts as this user, its own folder, behind a cloudflared quick tunnel. Stop with Ctrl-C.
    const folder = await mkdtemp(path.join(os.tmpdir(), "bh-mac-hand-"))
    const key = randomBytes(32).toString("hex")
    process.env.BH_PROBES = `${root}/probes`
    process.env.BH_FIXTURE = `${root}/rerun/fixture`
    const hand = startHand({ key, port: 0 })
    const port = Number(new URL(hand.url).port)
    const token = handToken(key, Math.floor(Date.now() / 1000) + 86_400)
    const tunnel = await quickTunnel(port, async (url) => (await fetch(`${url}/bh/noop`, { headers: { authorization: `Bearer ${token}` } })).status === 204)
    await save("mac-hand.json", { url: tunnel.url, token, directory: `${folder}/work` })
    console.log(`Mac hand at ${tunnel.url}; keep this running for part A`)
    process.on("SIGINT", async () => (await tunnel.stop(), hand.stop(), process.exit(0)))
    await new Promise(() => {})
    break
  }
  case "wave": {
    confirmed()
    if (!values.runs) throw new Error("--runs B1,B3,...")
    const out = await outputs()
    const templates = (await load<{ small: string; big: string }>("templates.json")) ?? { small: "", big: "" }
    const model = await modelChoice("haiku")
    const probes = "/opt/bh/brains-and-hands/probes"
    const configObject = brainConfig("http://127.0.0.1:9/v1", { mcp: false, probes, live: model.live })
    const config = {
      infra: out,
      ca: await testCa(),
      brainConfig: JSON.stringify(configObject),
      brainConfigMcp: JSON.stringify(brainConfig("http://127.0.0.1:9/v1", { mcp: true, probes, live: model.live })),
      brainConfigObject: configObject,
      templates,
      model: { id: model.id, providerID: model.providerID },
      macHand: await load<{ url: string; token: string; directory: string }>("mac-hand.json"),
      worker: await load<{ url: string; adminKey: string }>("worker.json"),
    }
    const runId = `${new Date().toISOString().replace(/[:.]/g, "-")}-${values.runs.replaceAll(",", "_")}`
    const configUrl = `s3://${out.bucket}/${runId}/config.json`
    await withStdin(awsArgs("us-east-1", ["s3", "cp", "-", configUrl, "--only-show-errors"]), JSON.stringify(config))
    const environment = [
      { name: "BH_CONFIG", value: configUrl },
      { name: "BH_RUNS", value: values.runs },
      { name: "BH_MAX", value: values.max },
      { name: "BH_STAGGER_S", value: values.stagger },
      { name: "BH_CAP_EAST", value: values.cap },
      ...(values["c-only"] ? [{ name: "BH_C_ONLY", value: values["c-only"] }] : []),
      ...(values.predicted ? [{ name: "BH_PREDICTED", value: values.predicted }] : []),
    ]
    const network = { awsvpcConfiguration: { subnets: out.regions.east.subnets, securityGroups: [out.regions.east.securityGroup], assignPublicIp: "ENABLED" } }
    const started = await east(["ecs", "run-task", "--cluster", out.runner.cluster, "--task-definition", out.runner.taskDefinition, "--launch-type", "FARGATE", "--network-configuration", JSON.stringify(network), "--overrides", JSON.stringify({ containerOverrides: [{ name: "runner", environment }] }), "--tags", "key=experiment,value=brains-hands", "--output", "json"]).json()
    const task = started.tasks?.[0]?.taskArn
    if (!task) throw new Error(`run-task: ${JSON.stringify(started.failures)}`)
    const runs = (await load<Array<{ runId: string; task: string }>>("runs.json")) ?? []
    await save("runs.json", [...runs, { runId, task }])
    console.log(`runner ${task}\nrun ${runId}`)
    break
  }
  case "logs": {
    await east(["logs", "tail", "/brains-hands/rerun", "--log-stream-name-prefix", "runner", "--since", "3h", "--format", "short"])
    break
  }
  case "fetch": {
    const { bucket } = await outputs()
    const runs = (await load<Array<{ runId: string }>>("runs.json")) ?? []
    for (const { runId } of runs) await east(["s3", "sync", `s3://${bucket}/${runId}/results/`, `${root}/runs/rerun/${runId}/`, "--only-show-errors"])
    console.log(`fetched ${runs.length} runs into runs/rerun/`)
    break
  }
  default:
    console.log("commands: plan, apply, secrets, image, templates, mac-hand, wave, logs, fetch")
}
process.exit(0)
