// The evaluation cases: merged pull requests, the commit each one is reviewed at, and the review comments the bots
// posted.

import os from "node:os"
import path from "node:path"

export type Comment = {
  /** The bot that posted the comment. */
  by: string
  file: string
  line: number | null
  body: string
  url: string
  /** The commit the comment was posted on. */
  commit?: string
}

/** One review round of a bot: its check runs on one commit, from the first start to the last end. */
export type Round = { commit: string; startedAt: string; completedAt: string }

export type ReviewCase = {
  pr: number
  /** The draw the case came from, 1 or 2. Each batch is a separate random draw with select.ts. */
  batch: number
  /** The cutoff of the history notes the agent reads for this case. See history.ts. */
  historyCutoff: string
  title: string
  /** The pull request description as first posted. */
  description: string
  /** The commit the first bot reviewed. The agent reviews this commit. */
  snapshot: string
  /** The main commit the pull request started from. */
  base: string
  /** When the snapshot was pushed. Nothing after it is allowed. */
  snapshotPushedAt: string
  /** How many review comments each bot posted before merge. */
  botCommentCounts: Record<string, number>
  /** Every top-level bot review comment before merge. */
  comments: Comment[]
  /** Each bot's review rounds, oldest first, from GitHub check runs. Only cases drafted with timing have it. */
  botRounds?: Record<string, Round[]>
}

/** One reported problem: by the agent, a stage of the agent, or a bot. */
export type Finding = { file: string; line?: number; title: string; body: string }

/** The folder of this evaluation. */
export const root = import.meta.dir

/** Working copies and other files that only live during a run. */
export const scratch = path.join(os.tmpdir(), "evals")

const record = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)
const strings = (value: unknown): value is string[] => Array.isArray(value) && value.every((each) => typeof each === "string")
const count = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0

const loaded: unknown = await Bun.file(`${root}/cases.json`).json()
if (!record(loaded) || typeof loaded.repo !== "string" || !loaded.repo || !Array.isArray(loaded.cases))
  throw new Error("cases.json: expected a repository name and a cases array")

for (const [index, each] of loaded.cases.entries()) {
  const invalid = (field: string): never => { throw new Error(`cases.json: cases[${index}].${field} is missing or invalid`) }
  if (!record(each)) invalid("case")
  if (!count(each.pr) || each.pr === 0) invalid("pr")
  if (!count(each.batch) || each.batch === 0) invalid("batch")
  if (typeof each.historyCutoff !== "string" || !Number.isFinite(Date.parse(each.historyCutoff))) invalid("historyCutoff")
  for (const field of ["title", "description", "snapshot", "base", "snapshotPushedAt"])
    if (typeof each[field] !== "string" || (field !== "description" && !each[field])) invalid(field)
  if (!Number.isFinite(Date.parse(each.snapshotPushedAt as string))) invalid("snapshotPushedAt")
  if (!record(each.botCommentCounts) || !Object.values(each.botCommentCounts).every(count)) invalid("botCommentCounts")
  if (!Array.isArray(each.comments)) invalid("comments")
  for (const [index, comment] of (each.comments as unknown[]).entries()) {
    if (!record(comment) || !["by", "file", "body", "url"].every((field) => typeof comment[field] === "string") ||
      !(comment.line === null || (count(comment.line) && comment.line > 0)) ||
      !(comment.commit === undefined || typeof comment.commit === "string")) invalid(`comments[${index}]`)
  }
  if (each.botRounds !== undefined) {
    if (!record(each.botRounds)) invalid("botRounds")
    for (const [bot, rounds] of Object.entries(each.botRounds as Record<string, unknown>))
      if (!Array.isArray(rounds) || !rounds.every((round) => record(round) && ["commit", "startedAt", "completedAt"].every((field) => typeof round[field] === "string" && (field === "commit" || Number.isFinite(Date.parse(round[field] as string))))))
        invalid(`botRounds.${bot}`)
  }
}

export const { repo, cases } = loaded as { repo: string; cases: ReviewCase[] }

/** The cases with these pull request numbers, or all cases when the list is empty. An unknown number is an error. */
export const casesFor = (pullRequests: string[] | undefined) => {
  const unknown = pullRequests?.filter((pr) => !cases.some((reviewCase) => String(reviewCase.pr) === pr)) ?? []
  if (unknown.length) throw new Error(`No case for pull request ${unknown.join(", ")}`)
  return cases.filter((reviewCase) => !pullRequests?.length || pullRequests.includes(String(reviewCase.pr)))
}
