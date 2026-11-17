// Writes a readable transcript of every agent session of every case: runs/<pr>/transcripts/.
// One markdown file per session, in the order the sessions ran: the prompt, then each turn's thinking, text and
// tool calls with their output. traces.json.gz stays the complete record; long tool output is cut here.
//
//   bun transcripts.ts

import { mkdir, rm } from "node:fs/promises"
import { root } from "./cases.js"

/** Characters of one tool output to show. */
const outputLimit = 4000

type Part = { type: string; text?: string; name?: string; state?: { status?: string; input?: unknown; content?: Array<{ text?: string }>; error?: unknown } }
type Message = { type: string; text?: string; content?: Part[]; time?: { created: number; completed?: number } }
type Trace = { info: { model: { id: string; variant?: string }; tokens: { input: number; output: number; reasoning?: number; cache: { read: number } }; time: { created: number; idle?: number } }; messages: Message[] }

/** The stage of a session, from the first words of its prompt. */
const stageOf = (prompt: string) =>
  prompt.startsWith("You are one of several reviewers") ? "find"
  : prompt.startsWith("You are the last reviewer") ? "sweep"
  : prompt.startsWith("You verify candidate bugs") ? "verify"
  : prompt.startsWith("You prepare the final review") ? "merge"
  : "session"

const lenses: Array<{ name: string; focus: string }> = await Bun.file(`${root}/prompts/lenses.json`).json()
/** The lens of a find session: the lens whose focus text its prompt contains. */
const lensOf = (prompt: string) => lenses.find((lens) => prompt.includes(lens.focus))?.name

const cut = (text: string) => (text.length > outputLimit ? `${text.slice(0, outputLimit)}\n… (${text.length - outputLimit} more characters in traces.json.gz)` : text)

/** A fenced block that cannot be closed early by backticks in its text. */
const fenced = (text: string, language = "") => {
  const fence = "`".repeat(Math.max(3, ...[...text.matchAll(/`+/g)].map((match) => match[0].length + 1)))
  return `${fence}${language}\n${text}\n${fence}`
}

const render = (trace: Trace, index: number) => {
  // opencode stores the prompt argument in quotes, with its inner quotes escaped.
  const stored = trace.messages.find((message) => message.type === "user")?.text ?? ""
  const prompt = /^"[\s\S]*"$/.test(stored) ? stored.slice(1, -1).replaceAll('\\"', '"') : stored
  const stage = stageOf(prompt)
  const minutes = ((trace.info.time.idle ?? trace.info.time.created) - trace.info.time.created) / 60000
  const tokens = trace.info.tokens
  const lines = [
    `# Session ${index + 1}: ${stage}`,
    "",
    `Model: ${trace.info.model.id}${trace.info.model.variant ? ` (${trace.info.model.variant})` : ""}. Time: ${minutes.toFixed(1)} min. Tokens: ${tokens.input} input, ${tokens.cache.read} cached, ${tokens.output + (tokens.reasoning ?? 0)} output.`,
    "",
    "## Prompt",
    "",
    fenced(prompt, "markdown"),
  ]
  let turn = 0
  for (const message of trace.messages.filter((each) => each.type === "assistant")) {
    turn++
    lines.push("", `## Turn ${turn}`)
    for (const part of message.content ?? []) {
      if (part.type === "reasoning" && part.text) lines.push("", "Thinking:", "", fenced(part.text))
      if (part.type === "text" && part.text) lines.push("", part.text)
      if (part.type === "tool") {
        const input = part.state?.input as Record<string, unknown> | undefined
        const call = typeof input?.command === "string" ? fenced(input.command, "sh") : fenced(JSON.stringify(input ?? {}, null, 2), "json")
        const output = part.state?.content?.map((each) => each.text ?? "").join("") || JSON.stringify(part.state?.error ?? "")
        lines.push("", `**${part.name}** (${part.state?.status ?? "unknown"})`, "", call, "", "Output:", "", fenced(cut(output)))
      }
    }
  }
  return { name: `${String(index + 1).padStart(2, "0")}-${stage}${stage === "find" ? `-${lensOf(prompt) ?? "lens"}` : ""}.md`, text: lines.join("\n") + "\n" }
}

const files = await Array.fromAsync(new Bun.Glob("*/traces.json.gz").scan(`${root}/runs`))
for (const file of files) {
  const folder = `${root}/runs/${file.replace(/\/traces\.json\.gz$/, "")}/transcripts`
  const traces: Trace[] = JSON.parse(new TextDecoder().decode(Bun.gunzipSync(await Bun.file(`${root}/runs/${file}`).bytes())))
  await rm(folder, { recursive: true, force: true })
  await mkdir(folder, { recursive: true })
  for (const [index, trace] of traces.entries()) {
    const { name, text } = render(trace, index)
    await Bun.write(`${folder}/${name}`, text)
  }
}
console.log(`Wrote transcripts for ${files.length} runs.`)
