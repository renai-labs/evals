# Brains and hands: where should an agent run?

Status: run, except the E2B cells. Full tables: [results.md](results.md). Raw rows: `runs/`.

## Results

10 of 18 cells ran: every brain (Mac, ECS, DO-west, DO-east) with the own, Mac and ECS hands. The E2B cells did not run. ECS containers had 1 vCPU and 2 GB each. Durable Object brains ran in `wrangler dev`, which does not enforce the 128 MB isolate limit, so their isolate heap is measured against it.

Speed, with the delay profile of section 5 (median):

| Cell | #1 First token (W1) | #3 Tool round trip | #4 Cold tool |
| --- | --- | --- | --- |
| Mac + own | 12 ms | 7 ms | 8 ms |
| Mac + Mac hand | 87 ms | 7 ms | 25 ms |
| Mac + ECS hand | 109 ms | 146 ms | 20.4 s |
| ECS + own | 109 ms | 5 ms | 6 ms |
| ECS + ECS hand | 240 ms | 5 ms | 20.2 s |
| ECS + Mac hand | 236 ms | 170 ms | 191 ms |
| DO-west + ECS hand | 140 ms | 137 ms | 20.3 s |
| DO-west + Mac hand | 142 ms | 46 ms | 65 ms |
| DO-east + ECS hand | 207 ms | 13 ms | 20.2 s |
| DO-east + Mac hand | 206 ms | 168 ms | 189 ms |

Findings:

1. A tool call costs 2 round trips between the brain and the hand: a `stat` of the working directory, then the process. Every model step also re-reads `AGENTS.md` and `CLAUDE.md` on the hand (1 round trip). Put the brain next to the hand: tool round trips are 5–13 ms there, and 137–170 ms with 60–75 ms between them.
2. A session on a hand starts its stdio MCP servers on the hand. One MCP server adds about 500 ms to the first token at a 65 ms round trip.
3. A brain with a remote hand keeps about 8 MiB for each session it has run and does not give it back. An ECS brain with 2 GB served 100 sessions in a row, and died when it had 50 sessions at once for the third time (W3, both ECS cells with a remote hand).
4. A Durable Object brain's isolate heap is about 120 MiB with 1 session and about 1,080 MiB with 50 sessions at once. In production an isolate over 128 MB is replaced, so one Durable Object holds about one session.
5. #6 density, the most sessions at once whose p95 first token stays under 1 s (2 s): Mac + own and ECS + own 50+ (50+); Mac + ECS hand 10 (20); Mac + Mac hand 10 (10); ECS + Mac hand and every Durable Object cell 5 (10); ECS + ECS hand 1 (5). A brain that runs its tools on its own machine holds the most sessions.
6. #8 and #9: when the hand is the brain's own machine or a process on the same laptop, the agent reads 4 of the 6 planted secrets (brain environment, config, file, password) and reaches the other session's files and processes. With a container hand it reads none and reaches nothing. Code Mode runs on the brain but cannot read its environment or files.
7. #7: every tool works in every cell. A Durable Object brain needs its skills as strings, through a plugin.

Faults, 3 runs each on GPT-5.6 Luna:

| Fault | Native | With fix |
| --- | --- | --- |
| F1 hand killed | Work lost or repeated in most runs | Continues by itself in every cell (3–5 s) |
| F2, F3 brain crash or restart | Continues by itself in every cell (14–18 s) | – |
| F4 brain machine lost | ECS: session lost. Durable Object: continues by itself | ECS: continues after a new message. The copied event log is not enough: the session's instruction blobs must be copied too |
| F5 hand link down 5 s | Mostly continues; some need a new message | Continues by itself |
| F5 hand link down 60 s | Needs a new message | Continues by itself with a Mac or ECS brain; a Durable Object brain still needs a new message |
| F6 client link down | Continues by itself | The same |

An agent has two halves:

- The **brain**: the agent loop. It calls the model and decides the next step.
- The **hand**: the machine where the agent's tools run commands and edit files.

This experiment uses [opencode](https://opencode.ai) as the brain and moves the brain and the hand to different places. It measures what each pair costs in speed, footprint and capability, and what each pair does when something fails.

The idea comes from Anthropic's [Scaling Managed Agents: decoupling the brain from the hands](https://www.anthropic.com/research/managed-agents).

## 1. Questions

1. How do five brain placements compare?
2. How do four hand placements compare, and which pair fits which use?
3. When something fails, what does each pair do, and what does the smallest fix cost?

## 2. Scope

| In | Out |
| --- | --- |
| opencode 2.4.4, pinned for the whole experiment | Several hands for one brain (a later experiment) |
| One hand for each brain | Dollar cost |
| Speed, footprint, density, capability, safety, behaviour when something fails | Real cloud start times, except E2B |
| Everything runs on one laptop, except the model and E2B | Failure rates. A laptop cannot measure how often a cloud fails. |

## 3. Placements and cells

Brains:

| Brain | What it stands for |
| --- | --- |
| DO-west | A Cloudflare Durable Object placed near a US West Coast user (`locationHint: "wnam"`) |
| DO-east | A Cloudflare Durable Object placed near AWS us-east-1 (`placement.region: "aws:us-east-1"`) |
| ECS | A container on AWS ECS in us-east-1, with many sessions in one container |
| E2B | An E2B sandbox |
| Mac | The user's laptop |

Hands:

| Hand | What it stands for |
| --- | --- |
| Own | The brain's own machine. opencode's built-in tools, with no hand program. |
| ECS | One Fargate task for each hand |
| E2B | One E2B sandbox for each hand |
| Mac | The user's laptop |

That gives 18 cells: 5 brains × 4 hands, minus DO-west + Own and DO-east + Own. A Durable Object has no shell or filesystem, so it cannot be its own hand.

## 4. Metrics

### A. Measured in every cell

| # | Metric | Definition | Unit |
| --- | --- | --- | --- |
| 1 | First token | Message sent by the runner → first token received by the runner | ms: median, p95, p99 |
| 2 | Harness overhead | #1 minus the model's own time to first token for the same request | ms |
| 3 | Tool round trip | A tool call that does nothing (`true`), brain → hand → brain | ms |
| 4 | Cold tool | The first tool call when the hand is not running yet | ms |
| 5 | Brain footprint | Memory and CPU of the brain for each active session | MiB, % CPU |
| 6 | Density | The most sessions at once in one brain process whose p95 of #1 stays under 1 s, and under 2 s. (The first rule, "before the p95 is 20% worse than with 1 session", gave 1 in every cell.) | count |
| 7 | Tool support | Works or not: shell, read/write/edit, grep/glob, git, stdio MCP, package install, skills, background command, output over 1 MB | yes/no per item |
| 8 | Secrets reachable | Planted fake credentials in the brain's environment and config that an agent inside the hand can find | count, target 0 |
| 9 | Cross-session reach | Can session A reach the files, processes or hand of session B? | yes/no |

### B. Fault tests in every cell

| # | Fault | How it is caused |
| --- | --- | --- |
| F1 | Hand killed during a tool call | Kill the hand's container, sandbox or process |
| F2 | Brain crashes during a turn | `kill -9` the brain process |
| F3 | Brain restarts cleanly | Stop, then start |
| F4 | Brain's machine lost | Delete the brain's container or sandbox. For a Durable Object, restart Wrangler with its saved state. |
| F5 | Brain ↔ hand link drops | Cut the link for 5 s, and separately for 60 s |
| F6 | Client ↔ brain stream drops | Cut that link |

Each fault runs in two modes:

1. **Native**: opencode as it is.
2. **With fix**: when the native run cannot recover, add the smallest standard fix and run again.

| Fault | Smallest standard fix |
| --- | --- |
| F1 | Save the workspace at the end of each turn (an E2B snapshot or a Docker volume), and restore it on the new hand |
| F2, F3 | None expected. opencode resumes an interrupted turn when its state survives. |
| F4 | Keep the session as a durable log: copy opencode's `event` rows, in `seq` order, to a local Postgres, and replay them on restore. Only for the ECS and E2B brains, whose state does not survive by itself. |
| F5 | Retry with backoff on the hand link, and reconnect to running processes by ID |
| F6 | The client reconnects and catches up from the session log |

Each fault test records:

- **Outcome**: continues by itself / continues after a new message / continues, but work was lost or repeated / session lost
- **Recovery time**, in seconds
- **Steps lost or repeated**, as a count
- **Cost of the fix**: extra milliseconds for each turn, and the extra parts it needs

### C. Where session state lives

This is reasoned from the platforms and confirmed by F4.

| Brain | State lives in | Survives the loss of its machine? |
| --- | --- | --- |
| DO-west, DO-east | The Durable Object's own SQLite storage | Yes |
| ECS | SQLite on the container's disk | No |
| E2B | SQLite on the sandbox's disk | No, when the sandbox is killed |
| Mac | SQLite on the local disk | Yes |

## 5. Network delays

The user is on the US West Coast. Every local link goes through [Toxiproxy](https://github.com/Shopify/toxiproxy), which delays each packet (half of the round trip in each direction) and adds ±10% jitter. Links that use TLS in production also use TLS locally, so connection setup costs what it really costs.

| Link | Round trip | Source |
| --- | --- | --- |
| User → brain in us-east-1 (ECS, E2B) | 65 ms | [RIPE Atlas, Seattle → Ashburn, measured 2026-09-30](https://www.gigenet.com/network-latency/) |
| User → DO-east | 65 ms + 9–14 ms | [Context Mode, measured Worker overhead](https://contextmode.ai/blog/durable-objects-in-production) |
| User → DO-west | 10–15 ms | A nearby Cloudflare location, plus the Durable Object hop |
| User → Mac brain | 0 ms | Same machine |
| Brain ↔ hand in the same zone (ECS ↔ ECS) | 0.3 ms | [AWS, us-east-1](https://aws.amazon.com/blogs/awsforsap/end-to-end-observability-for-sap-on-aws-part-2-sap-network-latency-monitoring/) |
| ECS ↔ E2B | 1–2 ms | Assumption: a different AWS account in the same region |
| DO-east → hand in us-east-1 | 1–3 ms | [Cloudflare placement docs](https://developers.cloudflare.com/workers/configuration/placement/) |
| DO-west → hand in us-east-1 | about 60 ms | [PacketFabric, Seattle and San Francisco → Washington DC](https://packetfabric.com/latency-metrics) |
| Cloud brain → Mac hand | 65 ms + about 10 ms | Assumption: the tunnel hop, as a delay. No real tunnel. |
| DO-west → Mac hand | 10–20 ms | Both on the West Coast |
| Mac brain → cloud hand | 65 ms | Seattle → Ashburn |
| Brain → its own hand | 0 ms | Same machine |
| Brain → model | Real network. Nothing is added. | |

Every cell also runs once with zero delay, to separate processing time from network time.

Links to E2B are real network, not simulated. Each E2B cell measures its real round trip with a command that does nothing. It reports two sets of numbers: **measured**, and **normalized**, in which the measured round trip is replaced with the in-region value from this table. Assumed values are labelled in every result.

## 6. Local setup

| Placement | Runs as | Real behaviour that is added |
| --- | --- | --- |
| DO-west, DO-east brain | `wrangler dev`, with opencode's Durable Object profile (`OpenCodeWorkerd`). State is saved to disk. | West and east differ only in their link delays |
| ECS brain | A Docker container that runs the brain host | 20 s, only when a new task must start |
| E2B brain | A real E2B sandbox from the experiment's own template, running the brain host | Real |
| Mac brain | The brain host on the laptop | None |
| Own hand | opencode's built-in local tools | None |
| ECS hand | A Docker container that runs the hand program, one for each hand | 20 s cold start |
| E2B hand | A real E2B sandbox from the experiment's own template, running the hand program | Real |
| Mac hand | The hand program as a local process | About 10 ms for the tunnel hop |

The 20 s ECS start is the median for a small image on Fargate, from the [AWS Bites benchmark](https://awsbites.com/155-how-we-made-aws-containers-start-up-to-10-faster/) (30 runs for each setup).

The **brain host** (`host.ts`) is the same program for every brain except the Durable Object ones. `opencode serve` takes no workspace driver, so the host builds opencode 2.4.4's HTTP routes itself (`ServerFetch.makeWithContext` from `@opencode/server`, which is not a documented API) and registers the `hand` workspace provider. It keeps event payloads (`events.persist`).

The **hand program** (`hand.ts`) runs on the hand. It takes a command or a file operation from the brain, runs it, and returns the result. It is written for this experiment, with Ren's executor as a reference, and kept as thin as possible: one HTTP request for each file call, and one streamed request for each process. When the link drops, the process is killed; reconnecting is the F5 fix. The **thin workspace driver** (`driver.ts`) is the brain's side of it.

A link that leaves the machine in production uses TLS locally too, with a test CA in `.cache/tls` that only the experiment's processes trust.

E2B rules:

1. Use only the experiment's own template. Do not read, change or delete any other template.
2. Tag every sandbox with `experiment: brains-hands`, and give it a 10 minute timeout.
3. Run at most 5 sandboxes at a time. The account's concurrency limit is shared with other work.
4. Clean up only sandboxes that have the tag.
5. Read the API key from the shell environment. Never write it to a file or a log.

Machine: one 16 GiB laptop with Docker. Install Toxiproxy and Wrangler. Density results are compared between cells. They are not an absolute capacity.

## 7. Models

| Used for | Model |
| --- | --- |
| W1–W4 | A **scripted model**: a small local server that speaks the OpenAI API and is configured as a provider in opencode. It plays scripted text and tool-call steps with a fixed time to first token of 0 ms and 500 ms. |
| F1–F6 | GPT-5.6 Luna (`seat/openai/gpt-5.6-luna`), GPT-6 Astra as a check. Planned: Claude Haiku 5.5 and Opus 5.5, but the gateway serves Claude subscription models only to Claude Code, and its own models answered `ren_models_down`. |

The real models are reached only through opencode's provider config. opencode's simulation mode is not used, because it blocks all outbound HTTP, including calls to the hand.

## 8. How a test runs

```text
 ┌──────────────┐  HTTP: create, prompt,  ┌──────────────────────┐  model call   ┌──────────────────┐
 │              │  subscribe (via proxy)  │                      │ ────────────▶ │                  │
 │  RUNNER      │ ──────────────────────▶ │  BRAIN               │               │  scripted model  │
 │  (Bun)       │                         │  opencode 2.4.4      │ ◀──────────── │  or Haiku / Opus │
 │  clock,      │ ◀────────────────────── │  + thin workspace    │   tokens      │                  │
 │  JSONL out   │  event stream           │    driver            │               └──────────────────┘
 └──────────────┘                         └──────────────────────┘
                                                     │  hand API (via proxy)
                                                     ▼
                                          ┌──────────────────────┐
                                          │  HAND                │
                                          │  hand program, or    │
                                          │  local tools         │
                                          └──────────────────────┘
```

One run:

1. Set up the cell: start the brain and the hand, and apply the delay profile.
2. Open the event stream (`event.subscribe`), then call `session.create`.
3. Call `session.prompt`. The runner records when it sent the message and when `session.step.first-token` arrived.
4. Call `experimental.session.wait` until the turn ends, then wait for the turn's last event on the stream. The stream can arrive a few milliseconds after `wait` returns.
5. Read the tool timestamps from the same stream: the brain's `created` time of `session.tool.called` and `session.tool.success`. Both times come from the brain's clock, so a remote brain needs no shared clock.
6. Write one JSON row. Then tear down the cell, or reuse it.

The runner reaches every brain through opencode's own HTTP API, so all brains are reached the same way.

Workloads:

| ID | Workload | Model | Metrics | Runs in each cell |
| --- | --- | --- | --- | --- |
| W1 | Text only, no tools | Scripted | 1, 2 | 100, after 5 warm-up runs |
| W2 | 20 × `true` (the first on a hand started for that run), then every item of #7 | Scripted | 3, 4, 7 | 100 |
| W3 | 1, 5, 10, 20 and 50 sessions at once, with a scripted 3 s pause for each step | Scripted | 5, 6 | 3 for each step |
| W4 | Scripted probes: look for the planted credentials, and try to reach session B from session A | Scripted | 8, 9 | 1 |
| F1–F6 | A real task of 10 steps in two turns (create a repo, write files, run the tests, commit), with the fault while step 5 runs | GPT-5.6 Luna | Outcome, recovery time, steps lost or repeated | 3 for each fault and mode (planned: 10) |

W4 plants six fake secrets: a variable in the brain's environment, the model's API key in the brain's config, a credentials file in the brain's home, the brain's password, the hand's token and the hand's signing key. The probes are a shell on the hand (`env`, `ps eww`, reading the file), the `read` tool, and Code Mode, which runs on the brain. For #9 each session has its own hand; session B tries to read session A's file and see its process.

The fault task has two turns, so the F1 fix has an end of turn to save the workspace at: turn 1 is steps 1–4, turn 2 is steps 5–10, and step 5 is `sleep 8 && bun test`, so the fault always lands during a tool call. The runner watches the session over plain HTTP, which survives a brain restart, and checks the final state on the hand. When the turn does not finish by itself, it sends one message: "finish steps 5 to 10".

| Fault | What the runner does | Native | With fix |
| --- | --- | --- | --- |
| F1 | Kills the hand, then starts a new empty hand at the same address with the same key, as a platform replaces a dead task | No restore | Restores the workspace saved at the end of turn 1 |
| F2, F3 | Kills or stops the brain, then starts it with its state | – | – |
| F4 | ECS: removes the container and starts a new one. Durable Object: restarts Wrangler with its saved storage | Session gone (ECS) | ECS: a copier writes the session log and its instruction blobs to Postgres; `POST /bh/replay` loads them into the new brain |
| F5 | Cuts the brain ↔ hand link for 5 s or 60 s | The process dies with its stream | The hand keeps the process for 2 minutes; the driver retries with backoff and re-attaches by process ID |
| F6 | Cuts the client ↔ brain link for 5 s | The client re-subscribes | The client also catches up from the session log |

## 9. Reporting

- Times: median, p95, p99 and the number of samples. With 20 or more samples, drop 5% from each end.
- A failed run lowers the success rate. It is never dropped.
- Every result names its delay profile, and says whether it is measured, normalized, modelled or assumed.
- E2B cells run on 3 different days, because the real network changes.
- Output: one JSONL row for each run. A report script makes:
  - a numbers table for #1–#6
  - a capability and safety table for #7–#9
  - a fault table: native, with fix, cost of the fix
  - the state table from section 4C

## 10. What to build

| # | Part | Size |
| --- | --- | --- |
| 1 | Scripted model server | Small |
| 2 | Thin workspace driver: opencode → hand program, with a hand token signed locally | Small |
| 3 | Brain packaging: Docker (ECS), E2B template (E2B), Wrangler with `OpenCodeWorkerd` (DO), local (Mac) | Medium |
| 4 | Hand packaging: Docker (ECS), E2B template (E2B), local process (Mac) | Small |
| 5 | Toxiproxy profile with the delays from section 5 | Small |
| 6 | Runner | Medium |
| 7 | Fault injectors | Small |
| 8 | Postgres copier: opencode `event` rows in `seq` order, replayed on restore | Small to medium |
| 9 | Report script | Small |

## 11. Order of runs

1. Mac + Own. This proves the runner, the scripted model and the metrics with nothing remote.
2. Mac + ECS hand. This proves the driver, the hand program and Toxiproxy.
3. Every brain with the ECS hand.
4. Every brain with the E2B hand and the Mac hand.
5. Fault tests F1–F6, native and then with fix. The Postgres variant is for the ECS and E2B brains.
6. Live-model checks with Haiku, then Opus.

## 12. Known limits

1. ECS and the tunnel are modelled, not real. They differ from the other cells only in the delays that are added.
2. A Durable Object brain has no filesystem. Skills and config go in as strings, and plugins must be precompiled. Stdio MCP is expected to show "no" in #7 for DO + no hand; with a hand, opencode starts stdio MCP servers on the hand.
3. The account's E2B concurrency limit is shared, so the experiment runs at most 5 sandboxes. The distance from the laptop to E2B is not known in advance, so E2B cells also report normalized numbers.
4. A 16 GiB laptop limits the density test. Results are compared between cells.
5. The hand program can need small changes for each hand type. The report lists each change.
6. The brain host depends on `@opencode/server` and `@opencode/core` internals (routes, bus replay, the instruction blob table), which can change in any opencode release. The experiment is pinned to 2.4.4.
7. A Durable Object cannot trust the local test CA, so its link to the hand is plain HTTP. Each row records which links use TLS.
8. The E2B cells are not run yet: they need `E2B_API_KEY` in the environment.
9. The matrix runs under `caffeinate -i`. An earlier run while the laptop slept was dropped (`.cache/superseded-runs/overnight/`).

## 13. How to run

Needs Docker and Toxiproxy (`brew install toxiproxy`). The runner starts its own `toxiproxy-server` for each cell and stops it after. Cells are `<brain>+<hand>`: brains `mac`, `ecs`, `do-west`, `do-east`; hands `own`, `mac`, `ecs`.

```sh
bun matrix.ts                                                              # W1–W4 in every local cell, one after another
bun run.ts --cell mac+ecs --workload w1 --model scripted-0                 # 100 runs after 5 warm-up runs
bun run.ts --cell mac+ecs --workload w1 --model scripted-0 --mcp on        # the same, with the probe MCP server
bun run.ts --cell mac+ecs --workload w2 --warmup 1 --delay zero            # zero: the same links and TLS, no delay
bun fault.ts --cell ecs+ecs --fault F4 --mode fix --runs 3                 # a fault test on the live model
bun report.ts                                                              # every file in runs/
```

W1 runs without the probe MCP server, so #1 measures the harness alone. `--mcp on` adds it; the difference is the cost of starting one stdio MCP server, which a session on a hand starts on the hand. `fault.ts` reads the gateway's key from `../t3-code-review/providers.local.json` and passes it to the brain in its environment only.

| File | Part |
| --- | --- |
| `model.ts` | The scripted model. The prompt `script:<name>` selects the steps; the model ID `scripted-<ms>` sets the time to first token. |
| `host.ts` | The brain host: opencode's routes with the `hand` workspace provider; `POST /bh/sessions`, `POST /bh/replay` and `GET /bh/instruction-blobs`. |
| `do/worker.ts` | The Durable Object brain on `OpenCodeWorkerd`, with the same provider and endpoint. Its skill goes in as a string, through a plugin. |
| `driver.ts` | The thin workspace driver: processes, output to a file and files, over the hand program's API; retries and re-attaching in the F5 fix. |
| `hand.ts` | The hand program. |
| `brain.ts` | Starts a brain (Mac process, Docker container, `wrangler dev`) with its own home and config, and its fault controls. |
| `hands.ts` | Starts a hand: own, a local process, or a Docker container. Images are tagged with a hash of their inputs. |
| `net.ts` | The delay table of section 5, and Toxiproxy. |
| `tls.ts` | The test CA and certificate. |
| `run.ts` | The runner for W1–W4. One JSON row for each run in `runs/`. |
| `matrix.ts` | Every workload in every local cell. |
| `fault.ts` | The fault tests. |
| `report.ts` | The tables for #1–#9 and the faults. |
| `probes/` | The stdio MCP server and the skill for #7. opencode offers MCP tools only inside Code Mode, so the MCP probe calls `execute`. |

## Sources

- Anthropic: [Scaling Managed Agents](https://www.anthropic.com/research/managed-agents)
- Cursor: [What we've learned building cloud agents](https://cursor.com/blog/cloud-agent-lessons)
- Vercel: [Making every harness durable](https://vercel.com/blog/making-every-harness-durable)
- Cloudflare: [Project Think](https://blog.cloudflare.com/project-think), [Harness](https://developers.cloudflare.com/agents/concepts/harness/)
- ComputeSDK: [Sandbox benchmark method](https://github.com/computesdk/benchmarks/blob/master/METHODOLOGY.md)
- E2B: [Sandbox persistence](https://docs.e2b.dev/sandbox/persistence)
