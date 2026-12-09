// The whole cloud run at the README's counts, then the AWS teardown of infra/ only.
//
//   caffeinate -i bun cloud-run.ts          progress: runs/cloud/progress.log, one log per lane and stage
//
// Cells run in 4 parallel lanes that share no EC2 slot:
//
//   A  ec2+own, ec2+mac, ec2+e2b     the EC2 brain slot (and hand-3 for R1)
//   B  mac+ec2, e2b+ec2, do+ec2      EC2 hand-1, hand-2, hand-shared
//   C  mac+own, do+mac               nothing on EC2
//   D  mac+e2b, e2b+own, e2b+mac, e2b+e2b, do+e2b
//
// E2B sandboxes stay ≤ 5 across lanes (brain.ts createSandbox waits). W6 runs after the lanes (it uses hand-1). The
// last stage destroys only the resources in infra/terraform.tfstate and checks that nothing tagged
// experiment=brains-hands is left in AWS. The Worker and the E2B templates stay (no cost while idle).

import { appendFile, mkdir } from "node:fs/promises"
import { aws, root } from "./cloud.js"

await mkdir(`${root}/runs/cloud`, { recursive: true })
const progress = `${root}/runs/cloud/progress.log`
const log = async (line: string) => {
  const text = `${new Date().toISOString()} ${line}\n`
  await appendFile(progress, text)
  process.stdout.write(text)
}

/** Runs one command to its end, its output in its own log file. */
const stage = async (name: string, command: string[], env: Record<string, string> = {}) => {
  const started = Date.now()
  await log(`start ${name}`)
  const child = Bun.spawn(command, { cwd: root, env: { ...process.env, ...env }, stdout: "pipe", stderr: "pipe" })
  const file = `${root}/runs/cloud/stage-${name}.log`
  await Promise.all([child.stdout, child.stderr].map(async (stream) => {
    for await (const chunk of stream as ReadableStream<Uint8Array>) await appendFile(file, chunk)
  }))
  await log(`end ${name}: exit ${await child.exited} in ${Math.round((Date.now() - started) / 60_000)} min`)
}

const lanes: Record<string, { cells: string[]; env: Record<string, string>; r1: boolean }> = {
  A: { cells: ["ec2+own", "ec2+mac", "ec2+e2b"], env: { BH_HAND_SLOTS: "hand-3" }, r1: true },
  B: { cells: ["mac+ec2", "e2b+ec2", "do+ec2"], env: { BH_HAND_SLOTS: "hand-1,hand-2" }, r1: false },
  C: { cells: ["mac+own", "do+mac"], env: {}, r1: false },
  D: { cells: ["mac+e2b", "e2b+own", "e2b+mac", "e2b+e2b", "do+e2b"], env: {}, r1: false },
}

await Promise.all(
  Object.entries(lanes).map(async ([lane, { cells, env, r1 }]) => {
    const only = cells.join(",")
    for (const workload of ["w4", "w3", "w5", "w2", "w1"]) await stage(`${lane}-${workload}`, ["bun", "matrix.ts", "--workloads", workload, "--only", only], env)
    await stage(`${lane}-faults`, ["bun", "fault.ts", "--all", "--only", only, "--r1", r1 ? "on" : "off", "--runs", "3"], env)
    if (lane === "D") await stage("D-e2b-start-brain", ["bun", "e2b-start.ts", "--template", "brain", "--runs", "20"])
  }),
)

for (const load of ["L1", "L2", "L3", "L4", "L5", "L6", "L7"]) await stage(`w6-${load}-prod`, ["bun", "w6.ts", "--load", load, "--target", "prod", "--runs", "3"])
for (const load of ["L1", "L3", "L4", "L5"]) await stage(`w6-${load}-dev`, ["bun", "w6.ts", "--load", load, "--target", "dev", "--runs", "3"])

await log("teardown: terraform destroy of infra/ (our 19 resources only)")
const destroyed = await Bun.$`terraform -chdir=${root}/infra destroy -input=false -auto-approve -no-color`.nothrow().quiet()
await log(`terraform destroy exit ${destroyed.exitCode}: ${destroyed.stdout.toString().match(/Destroy complete!.*|Error.*/)?.[0] ?? "no summary"}`)
await Bun.sleep(60_000)
const left = (await aws(["resourcegroupstaggingapi", "get-resources", "--tag-filters", "Key=experiment,Values=brains-hands", "--query", "ResourceTagMappingList[].ResourceARN", "--output", "text"]).nothrow().text()).trim()
await log(left ? `still tagged (the tagging index can lag up to an hour): ${left.replace(/\s+/g, " ")}` : "nothing tagged experiment=brains-hands left in AWS")
process.exit(0)
