// Prints a case for each pull request: the commit the first bot reviewed, the bots' review comments before merge,
// CodeRabbit's findings outside the diff, and each bot's review rounds with their times. The commits after the
// snapshot print to stderr.
//
//   bun draft.ts --batch 2 --history-cutoff 2026-11-09 33213 31286 > drafts.json

import { $ } from "bun"
import { parseArgs } from "node:util"
import { repo, type ReviewCase, type Round } from "./cases.js"
import { mirror } from "./repository.js"

const bots = ["coderabbitai[bot]", "macroscopeapp[bot]"]
const { values, positionals } = parseArgs({ allowPositionals: true, options: { batch: { type: "string" }, "history-cutoff": { type: "string" } } })
if (!values.batch || !values["history-cutoff"]) throw new Error("Usage: bun draft.ts --batch <n> --history-cutoff <date> <pr ...>")

type Comment = { id: number; user: { login: string }; path: string; original_line: number | null; original_commit_id: string; in_reply_to_id?: number; body: string; html_url: string }
type Review = { user: { login: string }; commit_id: string; submitted_at: string; body: string; html_url: string }
type CheckRun = { app: { slug: string } | null; started_at: string | null; completed_at: string | null; conclusion: string | null }

const api = async <T>(route: string): Promise<T[]> => (await $`gh api --paginate --slurp ${route}`.json()).flat()

/**
 * Each bot's review rounds: per commit, from the first start to the last end of the bot's check runs on it. Skipped
 * and cancelled runs did no review. `commits` adds commits that a force push removed from the pull request.
 */
const roundsOf = async (pr: number, commits: string[]) => {
  const rounds: Record<string, Round[]> = {}
  const current = (await api<{ sha: string }>(`repos/${repo}/pulls/${pr}/commits`)).map((commit) => commit.sha)
  for (const sha of new Set([...commits, ...current])) {
    const runs = (await api<{ check_runs: CheckRun[] }>(`repos/${repo}/commits/${sha}/check-runs`)).flatMap((page) => page.check_runs)
    for (const bot of bots.map((bot) => bot.replace("[bot]", ""))) {
      const mine = runs.filter((run) => run.app?.slug === bot && run.started_at && run.completed_at && run.conclusion !== "skipped" && run.conclusion !== "cancelled")
      if (!mine.length) continue
      const startedAt = mine.map((run) => run.started_at!).toSorted()[0]!
      const completedAt = mine.map((run) => run.completed_at!).toSorted().at(-1)!
      ;(rounds[bot] ??= []).push({ commit: sha, startedAt, completedAt })
    }
  }
  for (const list of Object.values(rounds)) list.sort((a, b) => a.startedAt.localeCompare(b.startedAt))
  return rounds
}

/**
 * CodeRabbit's findings on lines the pull request did not change. GitHub allows inline comments only on changed lines,
 * so CodeRabbit writes these into the review text, in a quoted "Outside diff range comments (N)" block. Each finding
 * starts with its location, such as `path/file.ts:246-255`.
 */
const outsideDiff = (review: Review) => {
  const start = review.body.indexOf("Outside diff range comments (")
  if (start < 0) return []
  const expected = Number(/Outside diff range comments \((\d+)\)/.exec(review.body.slice(start))![1])
  const lines = review.body.slice(start).split("\n").slice(1)
  const end = lines.findIndex((line) => !line.startsWith(">"))
  const quoted = (end < 0 ? lines : lines.slice(0, end)).map((line) => line.replace(/^> ?/, ""))
  const items = quoted.join("\n").split(/^(?=`[^`\n]+:\d+(?:-\d+)?`$)/m).slice(1)
  if (items.length !== expected) throw new Error(`${review.html_url}: found ${items.length} outside-diff findings, expected ${expected}`)
  return items.map((item, index) => {
    const [, file, line] = /^`([^`\n]+):(\d+)/.exec(item)!
    const body = item
      .split("<!-- ai-agent-prompt:start -->")[0]!
      .replaceAll(/<!--[\s\S]*?-->|<[^>]+>/g, "")
      .replaceAll(/\n{3,}/g, "\n\n")
      .trim()
    return { by: "coderabbitai", file: file!, line: Number(line), body, url: `${review.html_url}#outside-diff-${index}`, commit: review.commit_id }
  })
}

const draft = async (pr: number) => {
  const pull = await $`gh api repos/${repo}/pulls/${pr}`.json()
  const reviews = await api<Review>(`repos/${repo}/pulls/${pr}/reviews`)
  const first = reviews.filter((r) => bots.includes(r.user.login)).toSorted((a, b) => a.submitted_at.localeCompare(b.submitted_at))[0]
  if (!first) return console.error(`#${pr}: no bot review`)
  const snapshot = first.commit_id
  // Comments on every commit before merge.
  const comments = (await api<Comment>(`repos/${repo}/pulls/${pr}/comments`)).filter((c) => !c.in_reply_to_id && bots.includes(c.user.login))

  const git = await mirror(snapshot, pull.head.sha)
  // The mirror fetches single commits, which leaves its main behind. The base needs the current main.
  await $`git -C ${git} fetch --quiet origin +refs/heads/main:refs/heads/main`
  const time = (await $`git -C ${git} show -s --format=%cI ${snapshot}`.text()).trim()
  // The newest main commit the snapshot contains, as of the snapshot's time.
  const main = (await $`git -C ${git} rev-list -1 --first-parent --before=${time} refs/heads/main`.text()).trim()
  const base = (await $`git -C ${git} merge-base ${snapshot} ${main}`.text()).trim()

  // The description as first posted. Bots and authors edit it later, sometimes with review summaries.
  const [owner, name] = repo.split("/")
  const query = `{repository(owner:"${owner}",name:"${name}"){pullRequest(number:${pr}){userContentEdits(last:1){nodes{diff}}}}}`
  const edits = await $`gh api graphql -f query=${query} --jq .data.repository.pullRequest.userContentEdits.nodes`.json()

  const reviewers = bots.filter((bot) => reviews.some((r) => r.user.login === bot)).map((bot) => bot.replace("[bot]", ""))
  const botComments = [
    ...comments.map((c) => ({ by: c.user.login.replace("[bot]", ""), file: c.path, line: c.original_line, body: c.body.replaceAll(/<!--[\s\S]*?-->/g, "").trim(), url: c.html_url, commit: c.original_commit_id })),
    ...reviews.filter((review) => review.user.login === "coderabbitai[bot]").flatMap(outsideDiff),
  ]
  console.error(`#${pr} commits after the snapshot:\n${await $`git -C ${git} log --reverse --first-parent --format=%h\ %s ${snapshot}..${pull.head.sha}`.text()}`)
  return {
    pr,
    batch: Number(values.batch),
    historyCutoff: values["history-cutoff"]!,
    title: pull.title,
    description: edits[0]?.diff ?? pull.body ?? "",
    snapshot,
    base,
    snapshotPushedAt: time,
    botCommentCounts: Object.fromEntries(reviewers.map((bot) => [bot, botComments.filter((comment) => comment.by === bot).length])),
    comments: botComments,
    botRounds: await roundsOf(pr, [snapshot, ...reviews.map((r) => r.commit_id), ...comments.map((c) => c.original_commit_id)]),
  } satisfies ReviewCase
}

const drafts = []
for (const pr of positionals.map(Number)) drafts.push(await draft(pr))
console.log(JSON.stringify(drafts.filter(Boolean), null, 2))
