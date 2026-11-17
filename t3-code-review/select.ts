// Draws the test cases: pull requests merged in a fixed window, where CodeRabbit and Macroscope both reviewed the
// snapshot (the commit of the first bot review). The draw uses a fixed seed, so it gives the same pull requests again.
// The 7 pull requests the agent was tuned on are left out. Prints the pull request numbers; give them to draft.ts.
//
//   bun select.ts [--count 10] [--seed 20261109] [--from 2026-10-10] [--to 2026-11-09T07:30:00Z]
//
// The window must end at a fixed time in the past. An end date of today grows as more pull requests merge, which
// changes the shuffle. The first draw had 357 pull requests, at 2026-11-09T07:30:00Z.

import { $ } from "bun"
import { parseArgs } from "node:util"
import { repo } from "./cases.js"

const { values } = parseArgs({
  options: {
    count: { type: "string", default: "10" },
    seed: { type: "string", default: "20261109" },
    from: { type: "string", default: "2026-10-10" },
    to: { type: "string", default: "2026-11-09T07:30:00Z" },
  },
})
const bots = ["coderabbitai", "macroscopeapp"]

type PullRequest = { number: number; reviews: { nodes: Array<{ author: { login: string } | null; submittedAt: string; commit: { oid: string } | null }> } }

/** Merged pull requests in the window, oldest review first. GitHub search returns at most 1,000. */
const merged = async () => {
  const query = `query($q:String!,$cursor:String){search(query:$q,type:ISSUE,first:50,after:$cursor){pageInfo{hasNextPage endCursor} nodes{... on PullRequest{number reviews(first:100){nodes{author{login} submittedAt commit{oid}}}}}}}`
  const search = `repo:${repo} is:pr is:merged merged:${values.from}..${values.to}`
  const found: PullRequest[] = []
  let cursor: string | undefined
  do {
    const page = (await $`gh api graphql -f query=${query} -f q=${search} ${cursor ? ["-f", `cursor=${cursor}`] : []}`.json()).data.search
    found.push(...page.nodes)
    cursor = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : undefined
  } while (cursor)
  return found
}

/** True when both bots reviewed the commit of the first bot review. */
const isEligible = (pr: PullRequest) => {
  const reviews = pr.reviews.nodes.filter((review) => bots.includes(review.author?.login ?? "") && review.commit)
  const first = reviews.toSorted((a, b) => a.submittedAt.localeCompare(b.submittedAt))[0]
  return first !== undefined && bots.every((bot) => reviews.some((review) => review.author!.login === bot && review.commit!.oid === first.commit!.oid))
}

/** mulberry32: a small seeded random number generator, so the draw repeats exactly. */
const random = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

/** The pull requests the agent was tuned on. Listed here, not read from cases.json, so the draw never changes. */
const tuning = new Set([26164, 26727, 26859, 27008, 27994, 29450, 30441])
const eligible = (await merged())
  .filter((pr) => !tuning.has(pr.number) && isEligible(pr))
  .map((pr) => pr.number)
  .toSorted((a, b) => a - b)
// Fisher-Yates shuffle with the seed, then the first `count`.
const next = random(Number(values.seed))
const shuffled = [...eligible]
for (let i = shuffled.length - 1; i > 0; i--) {
  const j = Math.floor(next() * (i + 1))
  ;[shuffled[i], shuffled[j]] = [shuffled[j]!, shuffled[i]!]
}
const chosen = shuffled.slice(0, Number(values.count)).toSorted((a, b) => a - b)
console.error(`${eligible.length} eligible pull requests merged ${values.from}..${values.to}; seed ${values.seed}`)
console.log(chosen.join(" "))
