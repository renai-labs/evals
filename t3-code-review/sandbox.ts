// The walls around one model session, so it cannot read the answers or fetch them from GitHub.
//
//   files     macOS sandbox-exec denies the home folder and the temporary folder, except the session's own working
//             copy, its install, its private folder and the runtimes in `runtimes`. So cases.json, earlier runs, the
//             full mirror, other working copies and your opencode history are not readable.
//   network   the session can connect only to its own proxy and to local ports that were free when it started. The
//             proxy refuses GitHub and its mirrors, IP addresses, and plain HTTP. A program that ignores the proxy
//             settings gets no network.
//
// This is not a container. File metadata (names, sizes) stays visible, and the session runs as the user.

import { realpathSync } from "node:fs"
import net from "node:net"
import os from "node:os"
import path from "node:path"

/** Hosts the proxy refuses: GitHub, its content hosts, and git.cafe, which mirrors t3code. */
export const blockedHosts = [/(^|\.)github\.com$/i, /(^|\.)githubusercontent\.com$/i, /(^|\.)git\.cafe$/i]

/** Folders under the home folder that sessions may read: the runtimes on the session's PATH. */
const runtimes = [".bun"]

/** The PATH of a session. Folders outside the home folder, and the runtimes in `runtimes`. */
export const sessionPath = [path.join(os.homedir(), ".bun/bin"), "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin", "/usr/sbin", "/sbin"].join(":")

/** A forward proxy for one session. It tunnels HTTPS to every host except `blockedHosts` and records what it refused. */
export const startProxy = async () => {
  const refused: string[] = []
  const server = net.createServer((client) => {
    client.on("error", () => client.destroy())
    client.once("data", (head) => {
      const [method = "", target = ""] = head.toString("latin1").split("\r\n", 1)[0]!.split(" ")
      const colon = target.lastIndexOf(":")
      const host = target.slice(0, colon).replace(/^\[|\]$/g, "")
      const port = Number(target.slice(colon + 1))
      if (method !== "CONNECT" || !host || !port || net.isIP(host) || blockedHosts.some((blocked) => blocked.test(host))) {
        refused.push(method === "CONNECT" ? host : `${method} ${target}`.slice(0, 120))
        client.end("HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n")
        return
      }
      const upstream = net.connect(port, host, () => {
        client.write("HTTP/1.1 200 Connection Established\r\n\r\n")
        upstream.pipe(client)
        client.pipe(upstream)
      })
      upstream.on("error", () => client.destroy())
      client.on("close", () => upstream.destroy())
    })
  })
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  return { port: (server.address() as net.AddressInfo).port, refused, close: () => server.close() }
}

/** The local TCP ports something listens on now, such as the opencode service, Docker or a model gateway. */
export const listeningPorts = async () => {
  const output = await Bun.$`lsof -nP -iTCP -sTCP:LISTEN -Fn`.nothrow().quiet().text()
  return [...new Set([...output.matchAll(/^n.*:(\d+)$/gm)].map((match) => Number(match[1])))]
}

/** The install a git worktree belongs to, from its `.git` file, or undefined when `folder` is not a worktree. */
export const installOf = async (folder: string) => {
  const file = Bun.file(`${folder}/.git`)
  if (!(await file.exists()) || (await file.stat()).isDirectory()) return undefined
  return /^gitdir: (.+)\/\.git\/worktrees\//m.exec(await file.text())?.[1]
}

const quote = (value: string) => JSON.stringify(realpathSync(value))

/**
 * The sandbox-exec profile of one session. Files: deny the home and temporary folders, then allow the session's own
 * folders; the later file rule wins. Network: deny every connection that is not local or to the DNS service, and deny
 * the local ports in `busyPorts` except the proxy. Network rules only deny, because a later allow did not override
 * an earlier deny for local ports in a test on macOS.
 */
export const profile = (input: { folders: string[]; proxyPort: number; busyPorts: number[] }) =>
  [
    "(version 1)",
    "(allow default)",
    `(deny file-read-data file-write* (subpath ${quote(os.homedir())}) (subpath ${quote(os.tmpdir())}))`,
    `(allow file-read-data file-write* ${input.folders.map((folder) => `(subpath ${quote(folder)})`).join(" ")})`,
    `(allow file-read-data ${runtimes.map((folder) => `(subpath ${quote(path.join(os.homedir(), folder))})`).join(" ")})`,
    // Apple's git and other developer tools keep a cache of tool paths in the temporary folder.
    `(allow file-read-data file-write* (regex ${JSON.stringify(`^${realpathSync(os.tmpdir()).replaceAll(/[.*+?^${}()|[\]\\]/g, "\\$&")}/xcrun_db`)}))`,
    '(deny network-outbound (require-all (require-not (remote ip "localhost:*")) (require-not (remote unix-socket (path-literal "/private/var/run/mDNSResponder")))))',
    ...input.busyPorts.filter((port) => port !== input.proxyPort).map((port) => `(deny network-outbound (remote ip "localhost:${port}"))`),
  ].join("\n")
