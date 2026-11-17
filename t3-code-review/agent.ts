// The agent's review of one pull request, in four stages:
//
//   find     four lens sessions read the whole change, each with one way of looking, and report candidates
//   sweep    one session of another model family sees those candidates and looks only for what they missed
//   verify   the candidates go in groups to a verifier that confirms, calls plausible, or refutes each one
//   merge    one session makes the kept findings one finding per defect
//
// Code only groups candidates; only models drop or merge them. A stage whose answer is missing or incomplete makes
// the review unfinished: its findings are undefined, so a missing answer never counts as "nothing found".

import { $ } from "bun"
import { mkdir } from "node:fs/promises"
import { repo, root, type ReviewCase, type Finding } from "./cases.js"
import { answerList, inParallel, prompt, runSession, slug, type Session } from "./session.js"

/** The agent's choices, from the probes in probes/summary.md. */
export const settings = {
  finder: "gateway-codex/openai/gpt-6.1-terra#high",
  sweeper: "gateway/anthropic/claude-opus-5-5#high",
  verifier: "gateway/anthropic/claude-opus-5-5#high",
  merger: "gateway/anthropic/claude-opus-5-5#high",
  /** Candidates per verifier session. */
  groupSize: 5,
  /**
   * Verifier sessions at a time: enough for every group of a usual review (the pilot had 30 candidates in 6 groups),
   * so verify takes one wave. Model turns, not tools, took 97% of the pilot's session time.
   */
  verifiersAtOnce: 10,
  /** The cutoff of the history notes the finders get, or undefined for none. See history.ts. */
  historyCutoff: "2026-10-27" as string | undefined,
}

export type Candidate = Finding & { sure: number; from: string }
export type Verdict = Finding & { candidate: number; verdict: "confirmed" | "plausible" | "refuted"; same_as?: number | null; reason: string }

const lenses: Array<{ name: string; focus: string }> = await Bun.file(`${root}/prompts/lenses.json`).json()

/** Above this size the prompt shows only the diff's file list; the session reads the diff itself. */
const diffLimitChars = 120_000

/** The pull request's diff for a prompt, so a session does not spend its first turns reading it. */
const diffOf = async (work: string) => {
  const diff = await $`git -C ${work} diff main...HEAD`.text()
  if (diff.length <= diffLimitChars) return "```diff\n" + diff + "```"
  const stat = await $`git -C ${work} diff --stat main...HEAD`.text()
  return `The diff has ${diff.length} characters, too many to show. Its files:\n\n\`\`\`\n${stat}\`\`\`\n\nRead it with \`git diff main...HEAD -- <file>\`.`
}

/** The values every stage prompt shares. */
const context = async (c: ReviewCase, work: string, historyCutoff: string | undefined) => ({
  repo,
  pr: c.pr,
  title: c.title,
  body: c.description,
  snapshot: c.snapshot,
  base: c.base,
  time: c.snapshotPushedAt,
  diff: await diffOf(work),
  history: historyCutoff ? await prompt("history.md", { cutoff: historyCutoff }) : "",
})

/** Findings as a numbered list for a prompt. */
const listed = (findings: Finding[], indexes = findings.map((_, index) => index)) =>
  indexes.map((index) => `[${index}] ${findings[index]!.file}:${findings[index]!.line ?? "?"} ${findings[index]!.title}\n${findings[index]!.body}`).join("\n\n")

/** Copies the history notes of `c` into the working copy as .review-history/. */
export const addHistory = async (c: ReviewCase, work: string, historyCutoff: string | undefined) => {
  if (!historyCutoff) return
  const notes = `${root}/history/${c.pr}@${historyCutoff}`
  if (!(await Bun.file(`${notes}/INDEX.md`).exists())) throw new Error(`#${c.pr}: no history notes at ${notes}; run bun history.ts --cutoff ${historyCutoff}`)
  await $`cp -R ${notes} ${work}/.review-history`
}

/** Stage 1: one session per lens, all at once. `candidates` is undefined when a lens gave no answer. */
export const find = async (c: ReviewCase, work: string, model: string, historyCutoff: string | undefined) => {
  const shared = await context(c, work, historyCutoff)
  const sessions = await Promise.all(lenses.map(async (lens) => runSession({ cwd: work, model, prompt: await prompt("find.md", { ...shared, focus: lens.focus }), tools: true })))
  const answers = sessions.map((session) => answerList<Omit<Candidate, "from">>(session.text, "candidates"))
  const candidates = answers.every((answer) => answer !== undefined)
    ? answers.flatMap((answer, index) => answer!.map((candidate) => ({ ...candidate, from: `${slug(model)}/${lenses[index]!.name}` })))
    : undefined
  return { candidates, sessions }
}

/** Stage 2: one session that sees the earlier candidates and reports only new ones. */
export const sweep = async (c: ReviewCase, work: string, model: string, earlier: Candidate[], historyCutoff: string | undefined) => {
  const session = await runSession({
    cwd: work,
    model,
    prompt: await prompt("sweep.md", {
      ...(await context(c, work, historyCutoff)),
      focus: lenses.map((lens) => `- ${lens.focus}`).join("\n"),
      candidates: listed(earlier) || "(none)",
    }),
    tools: true,
  })
  const candidates = answerList<Omit<Candidate, "from">>(session.text, "candidates")?.map((candidate) => ({ ...candidate, from: `${slug(model)}/sweep` }))
  return { candidates, sessions: [session] }
}

/**
 * Stage 3: the candidates, sorted by file, in groups of `groupSize`, one verifier session per group. One session over
 * 30 or more candidates gave each about one tool call. A group's verdicts count only when they cover every candidate
 * of the group. `kept` are the verdicts confirmed or plausible and not the same as another; it is undefined when a
 * group has no complete answer.
 */
export const verify = async (c: ReviewCase, work: string, model: string, candidates: Candidate[], options: { groupSize: number; atOnce: number }) => {
  const shared = await context(c, work, undefined)
  const ordered = candidates
    .toSorted((a, b) => a.file.localeCompare(b.file) || (a.line ?? 0) - (b.line ?? 0))
    .map((candidate, index) => ({ ...candidate, index }))
  const groups = Array.from({ length: Math.ceil(ordered.length / options.groupSize) }, (_, g) => ordered.slice(g * options.groupSize, (g + 1) * options.groupSize))
  const results = await inParallel(groups, options.atOnce, async (group, g) => {
    // Verifiers decide from the code: tests took over half of the slowest verifier's time in the pilot.
    const session = await runSession({ cwd: work, model, prompt: await prompt("verify.md", { ...shared, candidates: listed(ordered, group.map((candidate) => candidate.index)) }), tools: true, tests: false })
    const verdicts = answerList<Verdict>(session.text, "verdicts")
    const indexes = group.map((candidate) => candidate.index)
    const isComplete = verdicts && indexes.every((index) => verdicts.some((each) => each.candidate === index)) && verdicts.every((each) => indexes.includes(each.candidate))
    return { verdicts: isComplete ? verdicts : undefined, session }
  })
  const verdicts = results.flatMap((result) => result.verdicts ?? [])
  return { ordered, verdicts, kept: results.every((result) => result.verdicts) ? keptOf(verdicts) : undefined, sessions: results.map((result) => result.session) }
}

/** The findings that the merge gets: verdicts confirmed or plausible and not the same as another. */
export const keptOf = (verdicts: Verdict[]): Finding[] =>
  verdicts
    .filter((verdict) => (verdict.verdict === "confirmed" || verdict.verdict === "plausible") && verdict.same_as == null)
    .map(({ file, line, title, body }) => ({ file, line, title, body }))

/**
 * Stage 4: one session that merges findings of the same defect and splits findings that bundle defects. `findings` is
 * undefined when the answer is missing or drops a kept finding: every kept finding must be a source of a final one.
 */
export const merge = async (c: ReviewCase, work: string, model: string, kept: Finding[]) => {
  if (kept.length === 0) return { findings: [] as Finding[], sessions: [] as Session[] }
  const session = await runSession({ cwd: work, model, prompt: await prompt("merge.md", { ...(await context(c, work, undefined)), findings: listed(kept) }), tools: true })
  const merged = answerList<Finding & { sources?: number[] }>(session.text, "findings")
  const isComplete = merged && kept.every((_, index) => merged.some((finding) => finding.sources?.includes(index)))
  return { findings: isComplete ? merged : undefined, sessions: [session] }
}

/** All four stages on a working copy. Writes each stage's output to `out`; returns the findings and all sessions. */
export const review = async (c: ReviewCase, work: string, out: string) => {
  await mkdir(`${out}/stages`, { recursive: true })
  const write = (name: string, value: unknown) => Bun.write(`${out}/stages/${name}.json`, JSON.stringify(value ?? null, null, 2))
  const sessions: Session[] = []
  const unfinished = (candidates: number) => ({ findings: undefined, candidates, sessions })

  await addHistory(c, work, settings.historyCutoff)
  const found = await find(c, work, settings.finder, settings.historyCutoff)
  sessions.push(...found.sessions)
  await write("find", found.candidates)
  if (!found.candidates) return unfinished(0)

  const swept = await sweep(c, work, settings.sweeper, found.candidates, undefined)
  sessions.push(...swept.sessions)
  await write("sweep", swept.candidates)
  if (!swept.candidates) return unfinished(found.candidates.length)

  const candidates = [...found.candidates, ...swept.candidates]
  const verified = await verify(c, work, settings.verifier, candidates, { groupSize: settings.groupSize, atOnce: settings.verifiersAtOnce })
  sessions.push(...verified.sessions)
  await write("verify", verified.verdicts)
  if (!verified.kept) return unfinished(candidates.length)

  const merged = await merge(c, work, settings.merger, verified.kept)
  sessions.push(...merged.sessions)
  await write("merge", merged.findings)
  return { findings: merged.findings, candidates: candidates.length, sessions }
}
