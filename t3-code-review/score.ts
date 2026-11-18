// Scores the agent against CodeRabbit and Macroscope with one judge model and writes results.md.
//
//   bun score.ts <judge provider/model#variant> [--parallel 4] [--cli opencode|codex]
//
// --parallel is how many pull requests the judge works on at once; each also checks up to 2 commits at once.
// --cli codex runs the same model and prompts through the Codex CLI and its read-only sandbox, for when the model is
// served there and not through the opencode provider.
//
// The agent's review of each pull request is in runs/<pr>/. The bots are scored from their comments in cases.json, by the same judge
// and the same rules. The judge's answers are saved in runs/<pr>/: groups.json and checks.<commit>.json.
//
// The judge does three jobs on each pull request:
//   claim   each finding of the agent and of both bots: does it say the code is wrong (a bug), or does it suggest a
//           change to code that works (tests, style, a convention, performance)? The judge sees the text only,
//           without the reviewers. The bots post suggestions by design; a suggestion is not a wrong bug claim.
//   group   all findings: which ones report the same defect, that is, the same root cause that one fix repairs. The
//           judge sees the text only, without the reviewers.
//   check   each defect: is it a real bug that this pull request introduces? The judge reads the code at each commit
//           the defect's findings are about (the snapshot for the agent, the commit of the comment for a bot), with all
//           of its findings at that commit side by side. So one defect at one commit gets one verdict for everyone.
// Per reviewer, a defect counts once: valid when any of its findings is valid, else wrong when any finding that claims
// a bug is invalid; an invalid suggestion and `unsure` count 0. Points = valid defects - wrong defects.
// A review whose trace broke the rules (see `leaks` in session.ts) is left out. A saved judge answer is reused only for
// the same question.

import { mkdir, mkdtemp, rm } from "node:fs/promises"
import os from "node:os"
import { parseArgs } from "node:util"
import { cases, repo, root, scratch, type ReviewCase, type Finding } from "./cases.js"
import { mirror, withCheckout } from "./repository.js"
import { answerList, inParallel, prompt, runSession } from "./session.js"

const { values, positionals } = parseArgs({ allowPositionals: true, options: { parallel: { type: "string", default: "4" }, cli: { type: "string", default: "opencode" } } })
const judge = positionals[0]
if (!judge) throw new Error("Usage: bun score.ts <judge provider/model#variant> [--parallel 4]")
const parallel = Number(values.parallel)
if (values.cli !== "opencode" && values.cli !== "codex") throw new Error("--cli takes opencode or codex")

/**
 * One judge session through the Codex CLI: the same model and prompt, the prompt on stdin, a read-only sandbox and no
 * web search. It gets its own CODEX_HOME with only the login, so no personal instructions, config or MCP servers load.
 */
const codexSession = async (input: { cwd: string; prompt: string }) => {
  const [model, effort] = judge.split("/").at(-1)!.split("#") as [string, string | undefined]
  const home = await mkdtemp(`${scratch}/codex-home-`)
  try {
    await Bun.write(`${home}/auth.json`, Bun.file(`${os.homedir()}/.codex/auth.json`))
    const last = `${home}/answer.md`
    const child = Bun.spawn(
      ["codex", "exec", "-m", model, ...(effort ? ["-c", `model_reasoning_effort=${effort}`] : []), "-c", "tools.web_search=false", "-s", "read-only", "--skip-git-repo-check", "--ephemeral", "-C", input.cwd, "-o", last, "-"],
      { env: { ...process.env, CODEX_HOME: home }, stdin: new Blob([input.prompt]), stdout: "pipe", stderr: "pipe" },
    )
    const [stderr, exit] = await Promise.all([new Response(child.stderr).text(), child.exited])
    const text = (await Bun.file(last).exists()) ? await Bun.file(last).text() : ""
    return { text, error: exit === 0 ? undefined : `codex exit ${exit}: ${stderr.slice(-300)}` }
  } finally {
    await rm(home, { recursive: true, force: true })
  }
}

/** One judge session with the configured CLI. */
const judgeSession = async (input: { cwd: string; tools: boolean; prompt: string }): Promise<{ text: string; error?: string }> =>
  values.cli === "codex" ? codexSession(input) : runSession({ cwd: input.cwd, model: judge, tools: input.tools, web: false, prompt: input.prompt })
const bots = ["coderabbitai", "macroscopeapp"]
const botNames: Record<string, string> = { coderabbitai: "CodeRabbit", macroscopeapp: "Macroscope" }

type Verdict = "valid" | "invalid" | "unsure"
type Check = { defect: number; verdict: Verdict; reason: string }
type Group = { findings: number[]; defect: string }
/** A finding with its reviewer and the commit it is about. */
type Claim = Finding & { by: string; commit: string }

/**
 * One saved judge answer per folder, kind and judge. The question is saved with it, so a changed finding or prompt
 * asks the judge again instead of reusing an old answer.
 */
const remembered = async <T>(file: string, question: string, ask: () => Promise<T[]>) => {
  const saved = Bun.file(file)
  if (await saved.exists()) {
    const before = (await saved.json()) as { question?: string; answers: T[] }
    if (before.question === question) return before.answers
  }
  const answers = await ask()
  await Bun.write(file, JSON.stringify({ judge, question, answers }, null, 2))
  return answers
}

const described = (finding: Finding) => `${finding.file}:${finding.line ?? "?"} ${finding.title}\n${finding.body}`
const listed = (findings: Finding[]) => findings.map((finding, index) => `[${index}] ${described(finding)}`).join("\n\n")

/**
 * A bot comment as the judge sees it: at most 4,000 characters. A longer comment first loses its collapsed blocks, such
 * as CodeRabbit's analysis chain of scripts and output, which come before the finding; otherwise the cut can fall before
 * the finding. Comments within the limit stay as they are.
 */
const limit = 4000
const judged = (body: string) => (body.length <= limit ? body : body.replaceAll(/<details>[\s\S]*?<\/details>/g, "").replaceAll(/\n{3,}/g, "\n\n").trim()).slice(0, limit)

/** Every finding on a case: the agent's at the snapshot, and each bot comment at the commit it was posted on. */
const claimsOf = async (folder: string, c: ReviewCase): Promise<Claim[]> => [
  ...((await Bun.file(`${folder}/findings.json`).json()) as Finding[]).map((finding) => ({ ...finding, by: "agent", commit: c.snapshot })),
  ...c.comments
    .filter((comment) => bots.includes(comment.by) && comment.by in c.botCommentCounts)
    .map((comment) => ({ file: comment.file, line: comment.line ?? undefined, title: "", body: judged(comment.body), by: comment.by, commit: comment.commit ?? c.snapshot })),
]

type Kind = "bug" | "suggestion"

/** Job 1: what each finding of a case claims, a bug or a suggestion, from the text only. Returns the kind by index into `claims`. */
const classify = async (folder: string, c: ReviewCase, claims: Claim[]) => {
  const question = await prompt("judge-claim.md", { repo, pr: c.pr, title: c.title, findings: listed(claims) })
  const answers = await remembered<{ comment: number; kind: Kind }>(`${folder}/claims.json`, question, async () => {
    if (claims.length === 0) return []
    const session = await judgeSession({ cwd: scratch, tools: false, prompt: question })
    if (session.error) throw new Error(`${folder}: ${session.error}`)
    const kinds = answerList<{ comment: number; kind: Kind }>(session.text, "claims")
    const isComplete = kinds && claims.every((_, index) => kinds.filter((each) => each.comment === index && (each.kind === "bug" || each.kind === "suggestion")).length === 1)
    if (!isComplete) throw new Error(`${folder}: the judge did not sort every finding once`)
    return kinds
  })
  return claims.map((_, index) => answers.find((each) => each.comment === index)!.kind)
}

/** Job 2: all findings of a case grouped into distinct defects, one root cause each. Returns groups of indexes into `claims`. */
const group = async (folder: string, c: ReviewCase, claims: Claim[]) => {
  const question = await prompt("judge-group.md", { repo, pr: c.pr, title: c.title, findings: listed(claims) })
  return remembered<Group>(`${folder}/groups.json`, question, async () => {
    if (claims.length === 0) return []
    const session = await judgeSession({ cwd: scratch, tools: false, prompt: question })
    if (session.error) throw new Error(`${folder}: ${session.error}`)
    const groups = answerList<Group>(session.text, "groups")
    const isComplete = groups && claims.every((_, index) => groups.filter((each) => each.findings?.includes(index)).length === 1) && groups.every((each) => each.findings.every((index) => index >= 0 && index < claims.length))
    if (!isComplete) throw new Error(`${folder}: the judge did not put every finding in exactly one group`)
    return groups
  })
}

/**
 * Job 3: each defect with a finding at `commit`, valid, invalid or unsure, with the code open at `commit` and no web.
 * The judge sees all findings of a defect at that commit together, so the defect gets one verdict for every reviewer.
 * Returns the verdict by group index.
 */
const check = async (folder: string, c: ReviewCase, claims: Claim[], groups: Group[], commit: string) => {
  const asked = groups.flatMap((each, index) => {
    const here = each.findings.map((finding) => claims[finding]!).filter((claim) => claim.commit === commit)
    return here.length ? [{ index, here }] : []
  })
  const defects = asked.map(({ here }, number) => [`## Defect ${number}`, ...here.map(described)].join("\n\n")).join("\n\n")
  const time = commit === c.snapshot ? c.snapshotPushedAt : (await Bun.$`git -C ${await mirror(commit)} show -s --format=%cI ${commit}`.text()).trim()
  const question = await prompt("judge-check.md", { repo, pr: c.pr, title: c.title, snapshot: commit, base: c.base, time, defects })
  const checks = await remembered<Check>(`${folder}/checks.${commit.slice(0, 10)}.json`, question, async () => {
    if (asked.length === 0) return []
    const work = `${scratch}/judge-${folder.replace(`${root}/runs/`, "")}-${commit.slice(0, 10)}/t3code`
    const session = await withCheckout(c, work, (cwd) => judgeSession({ cwd, tools: true, prompt: question }), commit)
    if (session.error) throw new Error(`${folder}: ${session.error}`)
    const answers = answerList<Check>(session.text, "verdicts")
    const isComplete = answers?.length === asked.length && asked.every((_, number) => answers.filter((each) => each.defect === number).length === 1)
    if (!isComplete) throw new Error(`${folder}: the judge did not check every defect at ${commit.slice(0, 10)} once`)
    return answers!
  })
  return new Map(asked.map(({ index }, number) => [index, checks.find((each) => each.defect === number)!.verdict]))
}

type Score = { defects: number; invalid: number; points: number; suggestions: number }

/**
 * Per defect, the outcome for the findings that `mine` selects: valid when any is valid, else invalid when any finding
 * that claims a bug is invalid, else `suggestion` when its invalid findings only suggest a change.
 */
type Outcome = Verdict | "suggestion" | undefined
const scoreOf = (outcomes: Outcome[]): Score => {
  const defects = outcomes.filter((each) => each === "valid").length
  const invalid = outcomes.filter((each) => each === "invalid").length
  return { defects, invalid, points: defects - invalid, suggestions: outcomes.filter((each) => each === "suggestion").length }
}

/** One case: one grouping of the agent's and the bots' findings, one check per commit, then a score per reviewer. */
const scoreCase = async (c: ReviewCase) => {
  const folder = `${root}/runs/${c.pr}`
  const claims = await claimsOf(folder, c)
  const kinds = await classify(folder, c, claims)
  const groups = await group(folder, c, claims)
  const commits = [...new Set(claims.map((claim) => claim.commit))]
  const verdicts = new Map(await inParallel(commits, Math.min(2, parallel), async (commit) => [commit, await check(folder, c, claims, groups, commit)] as const))
  const outcomes = (mine: (claim: Claim) => boolean): Outcome[] =>
    groups.map((each, index) => {
      const found = each.findings.filter((finding) => mine(claims[finding]!)).map((finding) => ({ kind: kinds[finding]!, verdict: verdicts.get(claims[finding]!.commit)!.get(index)! }))
      if (found.some((each) => each.verdict === "valid")) return "valid"
      if (found.some((each) => each.verdict === "invalid" && each.kind === "bug")) return "invalid"
      if (found.some((each) => each.verdict === "invalid")) return "suggestion"
      return found.length ? "unsure" : undefined
    })
  const theirs = Object.fromEntries(bots.map((name) => [name, outcomes((claim) => claim.by === name)]))
  const mine = outcomes((claim) => claim.by === "agent")
  const shared = Object.fromEntries(bots.map((name) => [name, mine.filter((each, index) => each === "valid" && theirs[name]![index] === "valid").length]))
  const info = (await Bun.file(`${folder}/run.json`).json()) as { seconds?: number }
  return { c, agent: scoreOf(mine), bots: Object.fromEntries(bots.map((name) => [name, scoreOf(theirs[name]!)])), shared, seconds: info.seconds ?? 0 }
}

const prs = (await Array.fromAsync(new Bun.Glob("*/findings.json").scan(`${root}/runs`))).map((file) => file.split("/")[0]!).toSorted()
// A review whose trace broke the rules is left out, not scored.
const isLeaked = async (pr: string) => Boolean(((await Bun.file(`${root}/runs/${pr}/run.json`).json()) as { leaks?: string[] }).leaks?.length)
const leaked = await Promise.all(prs.map(isLeaked))
await mkdir(scratch, { recursive: true })
const scored = await inParallel(prs.filter((_, index) => !leaked[index]), parallel, (pr) => scoreCase(cases.find((each) => String(each.pr) === pr)!))

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0)
const minutes = (seconds: number | undefined) => (seconds === undefined ? "-" : (seconds / 60).toFixed(1))
const between = (round: { startedAt: string; completedAt: string }) => (Date.parse(round.completedAt) - Date.parse(round.startedAt)) / 1000
/** A bot's time on a case: its round on the snapshot (else its first round), and all its rounds together. */
const botTime = (c: ReviewCase, bot: string) => {
  const rounds = c.botRounds?.[bot] ?? []
  const first = rounds.find((round) => round.commit === c.snapshot) ?? rounds[0]
  return { first: first && between(first), all: rounds.length ? sum(rounds.map(between)) : undefined, rounds: rounds.length }
}

type Row = (typeof scored)[number]
const cell = (score: Score) => `${score.points} (${score.defects} − ${score.invalid})`
const totalOf = (rows: Row[], pick: (row: Row) => Score): Score => {
  const each = rows.map(pick)
  return { points: sum(each.map((s) => s.points)), defects: sum(each.map((s) => s.defects)), invalid: sum(each.map((s) => s.invalid)), suggestions: sum(each.map((s) => s.suggestions)) }
}
const median = (values: number[]) => {
  const sorted = values.toSorted((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2
}

const rows = scored.toSorted((a, b) => a.c.pr - b.c.pr)
const agent = totalOf(rows, (row) => row.agent)
const [rabbit, macro] = bots.map((bot) => totalOf(rows, (row) => row.bots[bot]!)) as [Score, Score]
const firstRound = (bot: string) => median(rows.flatMap((row) => botTime(row.c, bot).first ?? []))
const tally = (bot: string) => {
  const results = rows.flatMap((row) => (bot in row.c.botCommentCounts ? [Math.sign(row.agent.points - row.bots[bot]!.points)] : []))
  return `| ${botNames[bot]} | ${results.filter((each) => each > 0).length} | ${results.filter((each) => each === 0).length} | ${results.filter((each) => each < 0).length} |`
}
const timeMedians = [median(rows.map((row) => row.seconds)), firstRound("coderabbitai"), firstRound("macroscopeapp")].map(minutes)

const report = [
  `# Results: ${rows.length} t3code pull requests`,
  "",
  `opencode was tuned on 7 other pull requests. The bots get credit for comments on every push; opencode reviews only the first reviewed commit. The judge is ${judge}. How the pull requests were drawn: [README.md](README.md#the-pull-requests). Reviews left out for a leak: ${leaked.filter(Boolean).length}.`,
  "",
  "## Totals",
  "",
  "| | opencode | CodeRabbit | Macroscope |",
  "| --- | --- | --- | --- |",
  `| **Points** (real bugs − wrong claims) | **${agent.points}** | ${rabbit.points} | ${macro.points} |`,
  `| Real bugs | ${agent.defects} | ${rabbit.defects} | ${macro.defects} |`,
  `| Wrong claims | ${agent.invalid} | ${rabbit.invalid} | ${macro.invalid} |`,
  `| Suggestions, not counted | ${agent.suggestions} | ${rabbit.suggestions} | ${macro.suggestions} |`,
  `| Real bugs shared with opencode | | ${sum(rows.map((row) => row.shared.coderabbitai!))} | ${sum(rows.map((row) => row.shared.macroscopeapp!))} |`,
  `| Median time to first review | ${timeMedians[0]} min | ${timeMedians[1]} min | **${timeMedians[2]} min** |`,
  "",
  "A suggestion is a finding that asks for a change to code that works, such as a test, a convention or better performance, and that the judge found is not a real bug. It counts 0, not as a wrong claim.",
  "",
  "| opencode against | Better | Equal | Worse |",
  "| --- | --- | --- | --- |",
  ...bots.map(tally),
  "",
  "## Bugs per pull request",
  "",
  "Each cell: points (real bugs − wrong claims). A bug is one root cause; each reviewer gets it once. Shared: real bugs that opencode and the bot both reported.",
  "",
  "| PR | opencode | CodeRabbit | Macroscope | Shared with CodeRabbit | Shared with Macroscope |",
  "| --- | --- | --- | --- | --- | --- |",
  ...rows.map((row) => `| ${row.c.pr} | ${cell(row.agent)} | ${cell(row.bots.coderabbitai!)} | ${cell(row.bots.macroscopeapp!)} | ${row.shared.coderabbitai} | ${row.shared.macroscopeapp} |`),
  "",
  "## Review time per pull request, minutes",
  "",
  "Bot times come from their GitHub check runs. First round: the review of the commit opencode also reviewed. All rounds: every push, with the number of rounds.",
  "",
  "| PR | opencode | CodeRabbit first round | CodeRabbit all rounds | Macroscope first round | Macroscope all rounds |",
  "| --- | --- | --- | --- | --- | --- |",
  ...rows.map((row) => {
    const [r, m] = bots.map((bot) => botTime(row.c, bot))
    return `| ${row.c.pr} | ${minutes(row.seconds)} | ${minutes(r!.first)} | ${minutes(r!.all)} (${r!.rounds}) | ${minutes(m!.first)} | ${minutes(m!.all)} (${m!.rounds}) |`
  }),
  `| **Median** | **${timeMedians[0]}** | **${timeMedians[1]}** | | **${timeMedians[2]}** | |`,
].join("\n")
await Bun.write(`${root}/results.md`, report + "\n")
console.log(report)
