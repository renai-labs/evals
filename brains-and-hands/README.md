# Brains and hands: cloud run

Status: plan, nothing provisioned. Local run: [local-run.md](local-run.md), [results.md](results.md), `runs/`.

Brain = agent loop (opencode 2.4.4). Hand = where tools execute. Colocated = tools run inside the brain's own machine, container or sandbox via opencode's built-in tools, no hand service. Remote = brain and hand in separate boxes on the same platform. Scripted model = `model.ts`, a deterministic OpenAI-compatible endpoint with fixed TTFT. Goal: per brain/hand pair, measure latency, density, isolation, recovery and DO limits; derive cost, scaling and UX trade-offs.

## Cells

13 = 4 brains × 4 hands − DO+colocated − Mac+Mac − EC2+EC2.

| Brain \ Hand | colocated | Mac | EC2 | E2B |
| --- | --- | --- | --- | --- |
| Mac | ✓ | – | ✓ | ✓ |
| EC2 | ✓ | ✓ | – | ✓ |
| E2B | ✓ | ✓ | ✓ | ✓ (remote) |
| DO | – | ✓ | ✓ | ✓ |

| Place | Brain | Hand |
| --- | --- | --- |
| Mac | `host.ts`, M2 Pro, no CPU limit, Bangalore | `hand.ts` as user; cloudflared quick tunnel for cloud brains |
| EC2 | `host.ts` container, 1 vCPU/2 GB, multi-session (stands in for a deployed ECS task) | `hand.ts` containers, 1 vCPU/2 GB: hand-1..4 (one session each), hand-shared |
| E2B | sandbox per session, 1 vCPU/2 GB | sandbox per session, 1 vCPU/2 GB |
| DO | object per session, `locationHint: "enam"` | – |

## Tests

| ID | Workload | Model | Output | Cells | Runs |
| --- | --- | --- | --- | --- | --- |
| W1 | No-tool prompt; plain and +1 stdio MCP | Haiku 5.5 | #1, #2 | 13 | 100 (+5 warm-up) per variant |
| W2 | 20× `true`, 12 tool probes | scripted | #3, #4, #7 | 13 | 100 |
| W3 | 1/5/10/20/50 concurrent sessions, one brain, shared hand | scripted | #5, #6 | 13 | 3 per step |
| W4 | Planted-secret hunt; B reaches for A (separate and shared hand) | scripted | #8, #9 | 13 / 10 | 1 per shape |
| W5 | Realistic tools/context | scripted | #7, time per item | 13 | 20 |
| W6 | DO limits, prod + `wrangler dev` | scripted | breaking points, heap curve | DO+EC2 | 3 per step |
| R1 | Kill brain at step 5; new brain replays log | Haiku 5.5 | outcome, recovery s, steps lost | see Faults | 3 |
| F1 | Hand killed at step 5 | Haiku 5.5 | outcome, recovery s, steps lost/repeated | 10 | 3 × {native, fix} |
| F5 | Brain↔hand link down 5 s / 60 s | Haiku 5.5 | same | 10 | 3 × {native, fix} |
| F6 | User↔brain link down 5 s | Haiku 5.5 | same | 13 | 3 × {native, fix} |
| Smoke | Brain process crash; brain machine removed | Haiku 5.5 | matches state table | per brain | 1 |

E2B start (W2): 20 create + 20 resume; extend to 100 if median(11–20) differs from median(1–10) by >10%. Resume must preserve hand files, background process, brain session.

### W5

| Item | Runs on |
| --- | --- |
| Remote MCP: Context7, DeepWiki, one call each | brain |
| Stdio MCP: `@modelcontextprotocol/server-filesystem` via `npx` | hand |
| Skill with reference file and script | skill: brain; script: hand |
| 20 KB `AGENTS.md` (re-read per step) | hand |
| Git `reference` to a small public repo | brain clone; expected to fail on DO |
| Replay of a real session's tool calls (real output sizes, filler content) | hand |

### W6 (DO limits)

Increase until reset/failure; record whether the session then continues by itself, after a nudge, or not at all.

| # | Load | Steps |
| --- | --- | --- |
| L1 | Concurrent sessions, one object | 1, 2, 3, 4, 6, 8, 12, 16, 24, 32 |
| L2 | Objects at one location, 1 session each (shared isolate?) | 1, 5, 10, 25, 50 |
| L3 | Session length, 10 KB per tool output | ≤ 2,000 calls |
| L4 | Calls in one turn (30 s CPU, 10k subrequests) | 50 → 4,000 |
| L5 | Single result via shell / `read` / MCP | 0.1, 1, 5, 10, 25, 50 MB |
| L6 | Concurrent streamed processes (6-connection limit) | 1 → 10 |
| L7 | Idle before next prompt | 10 s, 1, 5, 15 min |

### Faults

Ren keeps the session log outside brain and hand, so disk survival is a platform fact (state table), not a test. Tests cover restore and re-attach.

| Test | Injection | Fix |
| --- | --- | --- |
| R1 | Kill brain; new brain `POST /bh/replay` from Postgres. Moves: EC2→EC2, E2B→E2B, DO→DO, EC2→DO, DO→E2B, E2B→EC2. Hand: EC2 | restore is the fix |
| F1 | EC2: `docker rm`, empty hand, same name. E2B: new sandbox, brain re-pointed. Mac: new process, same port | restore end-of-turn-1 workspace |
| F5 | `hand.ts` switch drops streams and refuses requests | hand keeps process 2 min; driver retries, re-attaches |
| F6 | Toxiproxy on MacBook | client catches up from the log |

Task: turn 1 `git init`, `sum.ts`, `sum.test.ts`, `README.md`; turn 2 `sleep 8 && bun test` (fault), `mul.ts`, edit test, `bun test`, commit. One nudge if stuck.

Log: Postgres + copier on EC2; copier pulls each brain's event stream. Ren pushes instead (`ren/packages/cell/README.md`, Sync).

| Brain | Process crash | Machine lost |
| --- | --- | --- |
| Mac | restores from disk | n/a |
| DO | restores (`ctx.abort()`) | storage survives |
| EC2 | restores from disk | lost → R1 |
| E2B | restores from disk | survives running/paused; lost when killed → R1 |

## Metrics

| # | Metric | Definition |
| --- | --- | --- |
| 1 | First token | runner send → runner first token; also brain-internal |
| 2 | Harness overhead | brain clock: A (prompt in → model request out) + C (first chunk in → first token out); B (model + network) reported apart |
| 3 | Tool round trip | `true`, brain → hand → brain |
| 4 | Start | EC2/Mac: first call on running hand; E2B: create, resume; DO: wake (L7) |
| 5 | Footprint | Per W3 step: idle, peak, added per session, CPU; and again once idle after the step (is memory freed?). EC2 `docker stats`; Mac process tree; E2B sandbox metrics; DO restart count + isolate ID (heap from `wrangler dev`) |
| 6 | Density | max concurrent sessions with brain-internal p95 first token < 1 s / < 2 s |
| 7 | Tool support | 12 probes + W5, pass/fail |
| 8 | Secrets reachable | of 6 planted, target 0 |
| 9 | Cross-session reach | separate and shared hand |

Median/p95/p99 + n; trim 5% each end at n ≥ 20. Failures count.

## Trade-offs

| | Method | Inputs |
| --- | --- | --- |
| Cost | Modelled $/1,000 sessions of the F6 task (F6 leaves the session undisturbed), at 5%, 25%, 100% busy. Tokens excluded. Extras listed apart: AWS data-out (~$0.09/GB, from measured bytes), public IPv4, LB/hand router, plan fees (Workers Paid $5/mo, E2B plan) | Billed time per pair: EC2 24/7 (Fargate 1 vCPU/2 GB $0.0494/h), ÷ sessions served. E2B: busy + auto-pause timeout per idle gap, storage when paused. DO: wall-clock × 128 MB while it cannot hibernate (running turn, open SSE to a client, pending I/O ≤ 15 min, alarms) at $12.50/M GB-s + $0.15/M requests + SQLite rows/storage; checked against Cloudflare's billed GB-s per script. Mac: $0 |
| Horizontal scaling | Analysis only: effort from one unit to many; ceilings (one Mac, Fargate vCPU quota, E2B team limit, 128 MB/DO) | #6, W6 |
| UX | Measured | W1, W2, W1+MCP, W5 |

Report closes with pairs × trade-offs and a pick per use case: interactive on user files, background at scale, untrusted code, long sessions.

## Location

Runner is in Bangalore: us-east-1 265 ms, us-west-2 236 ms, ap-south-1 31 ms (TCP connect, 2026-12-07). West Coast → us-east-1 ≈ 65 ms.

- Each cell measures user→brain, brain→hand, brain→model RTT at start.
- Bangalore-affected numbers reported twice: measured, and recomputed for West Coast.
- Recompute: round trips per action = (local with delay − without) ÷ added RTT; recomputed = measured − count × (RTT_BLR − RTT_WC).
- Density uses brain-internal time: no recompute.

## Infrastructure

```text
 MacBook (Bangalore)                 EC2 c5.2xlarge (us-east-1)                     Cloudflare / E2B

 ┌──────────────────────┐   HTTPS   ┌──────────────────────────────────┐   HTTPS   ┌──────────────────────┐
 │                      │ ────────▶ │                                  │ ◀───────▶ │                      │
 │  runner              │           │  Caddy *.bh.agentfactorio.com    │           │  DO brain (enam)     │
 │  Mac brain           │           │  EC2 brain                       │           │  E2B brain / hand    │
 │  Mac hand + tunnel   │ ◀──────── │  hand-1..4, hand-shared          │           │                      │
 │  Toxiproxy (F6)      │           │  scripted model                  │           │                      │
 │                      │           │  Postgres + copier               │           │                      │
 └──────────────────────┘           └──────────────────────────────────┘           └──────────────────────┘
```

| | |
| --- | --- |
| EC2 | `c5.2xlarge` (c5 = 71% of 1 vCPU x86 Fargate placements, [Hatena 2026](https://developer.hatenastaff.com/entry/2026/07/15/120512)). Brain/hands pinned 1 core each; model, Caddy, Postgres, copier on cores 0–1. SSM only; ports 80/443. Stopped when idle |
| Compute benchmark | Same 30 s single-thread Bun workload, CPU model recorded, 3 runs each (spread reported): Mac, EC2 container, E2B sandbox, 5 Fargate tasks. DO: same workload as a request, timed from outside minus RTT and from Workers Logs CPU time (in-isolate clocks don't advance during compute). Output: relative speed per place; Fargate ratio applied to CPU-bound EC2 numbers. Brain compute also from W1 A + C |
| DNS/TLS | `bh` and `*.bh.agentfactorio.com` → EC2 EIP; Let's Encrypt via Caddy |
| DO | Worker `brains-hands-brain` on `workers.dev`; `/do/<name>/…`; shared object for W3/L1; paid defaults. `/bh/abort`, `/bh/wipe`, `/bh/replay`, `/bh/where`. Workers Logs on. Risk: 1 s startup with 19 MB bundle (4.3 MB gz) |
| E2B | Templates `brains-hands-brain`, `brains-hands-hand` (cf. Ren `packages/cell/e2b/stage.ts`). Explicit pause in resume tests only. ≤ 3 used, 5 enforced |
| MacBook | runner (`caffeinate -i`, overnight OK), Mac brain/hand, tunnel per cell, Toxiproxy |
| Models | Haiku 5.5 `ren/anthropic/claude-haiku-5-5` via `the Ren gateway` (no `ren/` prefix → 403). Scripted at `model.bh.agentfactorio.com` |

## Production safety

All three accounts are production; isolation is by resource and name.

- AWS (`useren-admin`): own stack `infra/`, local state; own VPC `10.77.0.0/16`; tag `experiment=brains-hands`; SSM-only role; reads only the `agentfactorio.com` zone; plan must be create-only; other stacks in the account untouched; Fargate ≤ 5/30 vCPU (calibration).
- Cloudflare (`CLOUDFLARE_API_TOKEN`): `wrangler deploy`/`delete` on `brains-hands-brain` only.
- E2B (prod key, read from `e2b.secrets.env.prod-backup` into memory): our two templates only (name check first), tagged sandboxes, 10 min timeout, ≤ 5 concurrent, tagged-only cleanup incl. paused.
- Secrets stay in memory or their source file; gateway key also as Worker secret. Per-run passwords/keys.
- Mac hand runs as the user and can read the user's files.

## Plan

1. Code, MacBook-only.
2. `terraform plan` → review.
3. Apply, deploy Worker, build templates, calibrate, smoke each cell.
4. Measure Haiku tokens per call, report cost → approval.
5. W1–W5, progress per cell.
6. R1, F1, F5, F6, smoke.
7. W6.
8. Report.
9. Teardown immediately: tagged sandboxes → templates → `wrangler delete` → `terraform destroy` → verify nothing tagged remains.

Code: EC2/E2B/DO/tunnel backends (`brain.ts`, `hands.ts`, rename `ecs`→`ec2`); DO per-session objects + endpoints; `fetch` timing wrapper (#2); `hand.ts` F5 switch + no-op; runner: RTTs, brain-internal first token, E2B create/resume, W4 shapes, W5, W6, R1, smoke; copier; scripts; `infra/`; `e2b/`; report.

Cost: EC2 $0.34/h (~$16–25), calibration ~$0.01, Cloudflare < $5, E2B < $10 → < $50 excl. Haiku (~3,800 W1 calls + faults; estimated at step 4). Daily spend from Cost Explorer by tag.

## Known limits

1. EC2 containers ≠ Fargate tasks: processor calibrated; shared kernel weakens #9.
2. West Coast numbers are recomputed, not measured.
3. Quick tunnels are best-effort; smoke run checks streaming.
4. No heap in production DO; heap curve from `wrangler dev`.
5. DO placement is a hint; actual location recorded.
6. E2B concurrency shared with production.
7. Host relies on opencode 2.4.4 internals.
8. Copier pulls, Ren pushes: log contents at fault time may differ.
9. W1 B varies (real model); A + C isolated.

Sources: [Managed Agents](https://www.anthropic.com/research/managed-agents) · [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) · [DO `abort`](https://developers.cloudflare.com/durable-objects/api/state/) · [DO location](https://developers.cloudflare.com/durable-objects/reference/data-location/) · [Fargate pricing](https://aws.amazon.com/fargate/pricing/) · [Hatena](https://developer.hatenastaff.com/entry/2026/07/15/120512) · [E2B persistence](https://docs.e2b.dev/sandbox/persistence)
