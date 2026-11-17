// Collects the past of the files a pull request changes, from before a cutoff date: the fix commits that touched them,
// the tests those fixes added, the bot review comments on them and what the author did, and what authors said in
// those threads. Writes history/<pr>@<cutoff>.md, the text the review prompts include.
//
//   bun history.ts --cutoff 2026-10-27 [--pr 26164 ...]
//
// Only main's history before the cutoff is read, only pull requests merged before it, and only review comments written
// before it, so nothing from the reviewed pull request or after the cutoff can appear. The outdated flag of a thread is
// read today; for a pull request merged before the cutoff it no longer changes.

import { $ } from "bun"
import { mkdir, rm } from "node:fs/promises"
import { parseArgs } from "node:util"
import { cases, repo, root } from "./cases.js"
import { mirror } from "./repository.js"

const { values } = parseArgs({ options: { cutoff: { type: "string" }, pr: { type: "string", multiple: true } } })
if (!values.cutoff) throw new Error("Usage: bun history.ts --cutoff <date> [--pr <number> ...]")
const cutoff = new Date(values.cutoff).toISOString()
const [owner, name] = repo.split("/") as [string, string]
const bots = ["coderabbitai", "macroscopeapp"]

/**
 * Per changed file: at most this many fix commits, test names per fix, bot comments and author statements, and
 * characters per quoted comment, at most `pullRequests` pull requests read, and at most `files` changed files, the
 * largest change first.
 * Fix diffs are left out: in this repository they are mostly refactors, while the subjects state the behavior.
 */
const limits = { files: 30, fixes: 6, tests: 4, comments: 3, statements: 3, chars: 300, pullRequests: 15 }

const git = await mirror()
const head = (await $`git -C ${git} rev-list -1 --first-parent --before=${cutoff} refs/heads/main`.text()).trim()

type Thread = {
  path: string
  isOutdated: boolean
  comments: { nodes: Array<{ author: { login: string } | null; body: string; createdAt: string }> }
}
type PullRequest = { number: number; author: { login: string } | null; mergedAt: string | null; reviewThreads: { nodes: Thread[] } }

/** One merged pull request's review threads, cached on disk because many files share pull requests. */
const pullRequest = async (number: number): Promise<PullRequest | undefined> => {
  const cache = Bun.file(`${root}/.cache/prs/${number}.json`)
  if (await cache.exists()) return cache.json()
  const query = `query($n:Int!){repository(owner:"${owner}",name:"${name}"){pullRequest(number:$n){number author{login} mergedAt reviewThreads(first:100){nodes{path isOutdated comments(first:20){nodes{author{login} body createdAt}}}}}}}`
  const result = await $`gh api graphql -f query=${query} -F n=${number}`.nothrow().quiet()
  if (result.exitCode !== 0) return undefined
  const pr: PullRequest | undefined = JSON.parse(result.stdout.toString()).data?.repository?.pullRequest ?? undefined
  if (pr) await Bun.write(cache, JSON.stringify(pr))
  return pr
}

/** Plain text: no HTML, markdown emphasis, links, emojis, quote blocks or "responding on behalf of" lines. */
const plain = (text: string) =>
  text
    .replaceAll(/<!--[\s\S]*?-->/g, "")
    .replaceAll(/<details>[\s\S]*?<\/details>/g, "")
    .replaceAll(/<sup>[\s\S]*?<\/sup>/g, "")
    .replaceAll(/<[^>]+>/g, "")
    .replaceAll(/^\s*>.*$/gm, "")
    .replaceAll(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replaceAll(/[^\n.]*responding on behalf of[^\n.]*\.?/gi, "")
    .replaceAll(/\p{Extended_Pictographic}|\uFE0F/gu, "")
    .replaceAll(/\*\*|__|\||·|(?<=^|\s)_|_(?=\s|$)/g, " ")
    .replaceAll(/\s+/g, " ")
    .trim()

/** The first sentence of `text`, at most `n` characters. */
const sentence = (text: string, n = limits.chars) => {
  const first = text.split(/(?<=[.!?])\s+(?=[A-Z`])/)[0] ?? text
  return first.length > n ? `${first.slice(0, n).trimEnd()}...` : first
}

/** A bot comment as "Severity. Claim." CodeRabbit puts the claim in its last bold heading, Macroscope after the location. */
const botClaim = (raw: string) => {
  // Drop the label run before the claim, such as "Functional Correctness Minor Quick win" or "High `file.ts:12`".
  const text = plain(raw)
  const severity = /\b(Critical|High|Major|Medium|Minor|Low|Nitpick)\b/.exec(text.slice(0, 120))?.[1]
  const headings = [...raw.slice(0, 400).matchAll(/\*\*([^*]+)\*\*/g)].map((m) => plain(m[1]!)).filter((h) => h.split(" ").length >= 4)
  // CodeRabbit ends its label run with an effort label; everything before it is labels.
  const effort = /\b(?:Quick win|Heavy lift|Small effort|Medium effort|Large effort)\b\s*/.exec(text.slice(0, 120))
  const body = (effort ? text.slice(effort.index + effort[0].length) : text)
    .replace(/^(?:[A-Z][a-z]+ ){0,3}?(?:Critical|High|Major|Medium|Minor|Low|Nitpick|Trivial)\b\s*/, "")
    .replace(/^`[^`]+:\d+`\s*/, "")
  const claim = sentence(headings.at(-1) ?? body)
  return `${severity ? `${severity}. ` : ""}${/[.!?]$/.test(claim) ? claim : `${claim}.`}`
}

/** An author reply without the "Fixed in <sha>." prefix, as one sentence. */
const reply = (raw: string) => sentence(plain(raw).replace(/^Fixed in [0-9a-f]{7,40}\.?\s*/i, "").replace(/^[\s:;,.-]+/, ""), 200)

/** "fix(server): keep watches alive (#123)" becomes "Keep watches alive." */
const subject = (raw: string) => {
  const text = raw.replace(/^\w+(\([^)]*\))?!?:\s*/, "").replace(/\s*\(#\d+\)\s*$/, "").trim()
  const capital = text.charAt(0).toUpperCase() + text.slice(1)
  return /[.!?]$/.test(capital) ? capital : `${capital}.`
}

/** The past of one file as of the cutoff, as markdown. Empty when nothing relevant happened to it. */
const fileHistory = async (file: string, exclude: number) => {
  const log = (await $`git -C ${git} log ${head} --no-merges --format=%H%x09%cs%x09%s -- ${file}`.nothrow().quiet().text()).trim()
  const commits = log
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [sha = "", date = "", subject = ""] = line.split("\t")
      return { sha, date, subject, pr: Number(/\(#(\d+)\)\s*$/.exec(subject)?.[1] ?? 0) }
    })
    .filter((commit) => commit.pr !== exclude)
  const sections: string[] = []

  const fixes = commits.filter((commit) => /^(fix|revert|hotfix)\b/i.test(commit.subject)).slice(0, limits.fixes)
  for (const fix of fixes) {
    // Test names the fix added anywhere in the commit: the edge cases this code must handle.
    const tests = (await $`git -C ${git} show --format= ${fix.sha}`.nothrow().quiet().text())
      .split("\n")
      .map((line) => /^\+\s*(?:it|test)(?:\.\w+)?\(\s*["'`](.+?)["'`]/.exec(line)?.[1])
      .filter((test): test is string => Boolean(test))
      .slice(0, limits.tests)
    sections.push(`- ${fix.date}. ${subject(fix.subject)}${tests.length ? ` Tests: ${tests.map((test) => `"${test}"`).join(", ")}.` : ""}`)
  }

  const comments: string[] = []
  const statements: string[] = []
  for (const commit of commits.filter((commit) => commit.pr).slice(0, limits.pullRequests)) {
    if (comments.length >= limits.comments && statements.length >= limits.statements) break
    const pr = await pullRequest(commit.pr)
    if (!pr?.mergedAt || pr.mergedAt >= cutoff) continue
    for (const thread of pr.reviewThreads.nodes.filter((thread) => thread.path === file)) {
      // Only comments written before the cutoff: a reply can be added to an old thread at any time.
      const [first, ...replies] = thread.comments.nodes.filter((comment) => comment.createdAt < cutoff)
      if (!first) continue
      const byBot = bots.includes(first.author?.login.replace("[bot]", "") ?? "")
      const fromAuthor = replies.filter((reply) => reply.author?.login === pr.author?.login)
      if (byBot && comments.length < limits.comments) {
        // Outdated means the commented lines changed later. It does not prove a fix.
        const answer = fromAuthor[0] ? reply(fromAuthor[0].body) : ""
        comments.push(`- ${thread.isOutdated ? "Lines changed later" : "Lines not changed"}. ${botClaim(first.body)}${answer ? ` Reply: ${answer}` : ""}`)
      } else if (!byBot && fromAuthor.length && statements.length < limits.statements) {
        statements.push(`- Reviewer: ${sentence(plain(first.body), 200)} Author: ${reply(fromAuthor[0]!.body)}`)
      }
    }
  }

  if (!sections.length && !comments.length && !statements.length) return undefined
  const text = [
    `# ${file}`,
    "",
    `This note comes from main before ${values.cutoff}. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.`,
    ...(sections.length ? ["", "Past fixes, newest first:", ...sections] : []),
    ...(comments.length ? ["", "Past bot comments:", ...comments] : []),
    ...(statements.length ? ["", "Past author replies to reviewers:", ...statements] : []),
  ].join("\n")
  return { file, text, fixes: sections.length, comments: comments.length, statements: statements.length }
}

const selected = cases.filter((c) => !values.pr || values.pr.includes(String(c.pr)))
await mirror(...selected.flatMap((c) => [c.snapshot, c.base]))
await mkdir(`${root}/history`, { recursive: true })
await mkdir(`${root}/.cache/prs`, { recursive: true })
for (const c of selected) {
  if (new Date(c.snapshotPushedAt) <= new Date(cutoff)) throw new Error(`#${c.pr}: its snapshot (${c.snapshotPushedAt}) is not after the cutoff ${cutoff}`)
  // The changed files, largest change first.
  const files = (await $`git -C ${git} diff --numstat ${c.base}...${c.snapshot}`.text())
    .trim()
    .split("\n")
    .map((line) => line.split("\t"))
    .map(([added = "0", removed = "0", file = ""]) => ({ file, size: (Number(added) || 0) + (Number(removed) || 0) }))
    // Lockfiles and test files: their history is dependency bumps and flaky-test fixes, not product behavior.
    .filter(({ file }) => file && !/(^|\/)(pnpm-lock\.yaml|package-lock\.json|bun\.lock)$/.test(file) && !/\.(test|spec)\.[cm]?[jt]sx?$/.test(file))
    .toSorted((a, b) => b.size - a.size)
    .slice(0, limits.files)
  const notes = (await Promise.all(files.map(({ file }) => fileHistory(file, c.pr)))).filter((note) => note !== undefined)
  // One note per source file at the same path plus `.md`, and an index, so a reviewer reads only what it needs.
  const folder = `${root}/history/${c.pr}@${values.cutoff}`
  await rm(folder, { recursive: true, force: true })
  for (const note of notes) await Bun.write(`${folder}/${note.file}.md`, note.text + "\n")
  const index = [
    "# Index",
    "",
    `Notes on the files that this pull request changes, from main before ${values.cutoff}. This pull request is not included. Each note is at the path of its source file plus \`.md\`.`,
    "",
    ...(notes.length
      ? notes.map((note) => `- ${note.file}.md: ${note.fixes} past fixes, ${note.comments} past bot comments${note.statements ? `, ${note.statements} author replies` : ""}.`)
      : ["The changed files have no relevant history."]),
  ].join("\n")
  await Bun.write(`${folder}/INDEX.md`, index + "\n")
  console.log(`#${c.pr}: ${files.length} files, ${notes.length} notes, ${notes.reduce((n, note) => n + note.text.length, 0)} chars in total`)
}
