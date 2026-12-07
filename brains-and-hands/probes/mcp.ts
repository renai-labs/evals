// A stdio MCP server with one tool, `echo`, for metric #7. It speaks newline-delimited JSON-RPC and needs no SDK.

export {}

const reply = (id: unknown, result: unknown) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id, result })}\n`)

const tools = [{ name: "echo", description: "Returns probe-mcp.", inputSchema: { type: "object", properties: {} } }]

let buffer = ""
for await (const chunk of process.stdin) {
  buffer += chunk
  let newline: number
  while ((newline = buffer.indexOf("\n")) >= 0) {
    const line = buffer.slice(0, newline).trim()
    buffer = buffer.slice(newline + 1)
    if (!line) continue
    const message = JSON.parse(line) as { id?: unknown; method: string; params?: { protocolVersion?: string } }
    if (message.id === undefined) continue
    if (message.method === "initialize")
      reply(message.id, { protocolVersion: message.params?.protocolVersion ?? "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "probe", version: "1.0.0" } })
    else if (message.method === "tools/list") reply(message.id, { tools })
    else if (message.method === "tools/call") reply(message.id, { content: [{ type: "text", text: "probe-mcp" }] })
    else process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id: message.id, error: { code: -32601, message: `unknown method ${message.method}` } })}\n`)
  }
}
