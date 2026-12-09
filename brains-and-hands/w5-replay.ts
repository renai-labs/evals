// W5's replay input: the tool calls of one real opencode session, as tool kind and output size only. No content, no
// paths, no commands leave the database: the replay fills each call with filler of the same size.
//
//   bun w5-replay.ts [--db ~/.local/share/opencode/opencode.db] [--calls 40]   writes w5-replay.json

import { Database } from "bun:sqlite"
import os from "node:os"
import { parseArgs } from "node:util"

const { values } = parseArgs({ options: { db: { type: "string", default: `${os.homedir()}/.local/share/opencode/opencode.db` }, calls: { type: "string", default: "40" } } })
const wanted = Number(values.calls)
const db = new Database(values.db, { readonly: true })

/** The session whose tool-call count is closest to `wanted`, among sessions with at least that many. */
const session = db
  .query<{ session_id: string; n: number }, [number]>("select session_id, count(*) as n from session_part where type = 'tool' group by session_id having n >= ? order by n asc limit 1")
  .get(wanted)
if (!session) throw new Error(`no session with ${wanted} tool calls`)

const rows = db
  .query<{ name: string; size: number }, [string, number]>(
    "select json_extract(data, '$.name') as name, coalesce(length(json_extract(data, '$.state.content')), 0) as size from session_part where type = 'tool' and session_id = ? order by time_created, ordinal limit ?",
  )
  .all(session.session_id, wanted)

const kind = (name: string): "shell" | "read" | "write" => (name === "read" ? "read" : name === "write" || name === "edit" ? "write" : "shell")
const calls = rows.map((row) => ({ tool: kind(row.name), bytes: Math.max(1, row.size) }))
await Bun.write(`${import.meta.dir}/w5-replay.json`, `${JSON.stringify(calls)}\n`)
console.log(`${calls.length} calls from one session: ${JSON.stringify(Object.groupBy(calls, (call) => call.tool), (key, value) => (Array.isArray(value) ? value.length : value))}, ${calls.reduce((sum, call) => sum + call.bytes, 0)} bytes`)
