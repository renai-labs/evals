# Brains and hands: rerun results

Date: 2026-12-09. Spec: [../../rerun.md](../../rerun.md). Runner and machines in us-east-1 (far hands in ap-south-1).
Model: Haiku 5.5 through the Ren gateway. opencode 2.4.4 with its default settings.

Data in this folder:

| Folder | Content | Use |
| --- | --- | --- |
| `2026-12-09T06-07-54-549Z-…` | Wave 1: B1–B8, part C | Results |
| `2026-12-09T06-14-33-133Z-A` | Part A | Results |
| `2026-12-09T06-53-48-865Z-V1_V2_V3` | Wave 2 at 4 and 6 sessions | Results |
| `2026-12-09T06-53-53-262Z-V1_V2_V3` | Wave 2 at 16 and 24 sessions | Results |
| `2026-12-09T07-44-22-127Z-C` | Part C rerun: paused E2B sandboxes | Results |
| `2026-12-09T07-50-53-699Z-C` | Part C: Durable Objects | Results |
| Other folders | Smoke test and stopped first attempts | Do not use |

Each `<run>.jsonl` has one row per session, per batch and per step. Each `<run>-raw.jsonl` has the brain's events,
model calls and hand calls for each session.

## 1. Decisions made during the run

| Decision | Reason |
| --- | --- |
| Every step (1, 4, 16, 64) runs on every machine. Capacity is decided afterwards | The spec's stop rule stopped runs at 2–4 sessions on noise |
| The tool round trip does not decide capacity | A 25 ms baseline fails "2 times" when other tools land in the top 5%, at 18% CPU |
| Two numbers per brain: **4** (extra wait under about 1.5 s) and **16** (no failures) | How the post shows them is open |
| opencode keeps its defaults, including 60 min retention of finished sessions | The test measures opencode as it is |
| One warm-up batch after each start is not counted | The first session after a start had 1.9 s extra wait; the next ones 0.26 s |
| Fargate total at most 18 vCPU | ren-v2-prod shares the account's 30 vCPU quota |

## 2. Part B: sessions per machine

Extra wait = opencode's added time at the first token, p95: first token minus the model's own time to first token,
both on the brain's clock. All prompts of a batch start within 1 s (spread 0–265 ms).

### Brains (one brain machine holds every session)

| Run | Brain | Hand | Brain → hand | 1 | 4 | 16 | 64 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| B1 | EC2 | on the brain | – | 0.4 s | 1.3 s | 3.8 s | died: memory 100% |
| B3 | EC2 | EC2, near | 1 ms | 0.5 s | 1.2 s | 4.2 s | died: memory 100% |
| B4 | EC2 | EC2, far | 216 ms | 0.5 s | 1.2 s | 4.7 s | died: memory 100% |
| B2 | E2B | on the brain | – | 0.5 s | 1.4 s | 4.4 s | 27 s, then died in batch 2 (memory 96%) |
| B5 | E2B | E2B, near | ~70 ms | 0.5 s | 1.9 s | 4.3 s | 76 s; no failures (memory 97%) |
| B6 | E2B | EC2, far | 215 ms | 0.8 s | 1.7 s | 5.5 s | 82 s, then died in batch 2 (memory 97%) |

Failures: 0 at 1, 4 and 16 sessions in every run.

### Hands (one hand machine holds every session)

| Run | Hand | 1 | 4 | 16 | 64 | Hand CPU at 64 | Failures |
| --- | --- | --- | --- | --- | --- | --- | --- |
| B7 | EC2 | 0.3 s | 0.9 s | 3.1 s | 13 s | 3% | 0 |
| B8 | E2B | 0.3 s | 1.0 s | 3.1 s | 13 s | 7% | 0 |

The extra wait in B7 and B8 comes from the brains (the counterpart), not from the hand (section 4).

### Counterparts

Every counterpart stayed under the limits (50% CPU, 70% memory) at every step: CPU at most 28%, memory at most 47%.
No step was void. No 429 from the gateway.

## 3. Part B: distance

| Step | EC2 brain: near hand (B3) | far hand (B4) | E2B brain: near hand (B5) | far hand (B6) |
| --- | --- | --- | --- | --- |
| 16 sessions, extra wait p95 | 4.2 s | 4.7 s | 4.3 s | 5.5 s |
| First failure | 64 | 64 | none (64 survived, 76 s) | 64 |
| Task time at 1 session (median) | 7.4 s | 23.2 s | 20.4 s | 41.4 s |

Result (rerun.md 4.3): near and far fill up at the same step. Distance makes each task slower (every hand call pays
the round trip) but does not lower sessions per brain. The earlier figure "1–5 sessions with a remote hand" is not
correct; section 4 gives the cause.

## 4. Why a brain fills up (rerun.md 4.7)

| Signal | Result |
| --- | --- |
| Hand calls before the first model call | 0 in every run |
| Where the extra wait is | All in "prompt in → model request out" (A). "First chunk → first token" (C) stays at 5–150 ms |
| A at N sessions on one brain | About N × 230 ms: 0.3 s at 1, 0.9 s at 4, 3.7 s at 16 (B1) |
| Brain CPU while prompts are prepared | Peaks at 99%; event-loop lag up to 730 ms |
| Brain CPU mean over a batch | 10–50% up to 16 sessions: the queue clears in seconds; the rest of a batch waits on the model |
| Hand waits before work starts | None measurable; hand CPU 1–7% |
| Brain memory | Grows with every finished session and is not freed within the run: B1 23% → 55% over about 40 sessions (about 16 MB each). Every brain that died was at 96–100% |

Causes:

1. **Prompt preparation in a line.** opencode does about 230–300 ms of CPU work on each prompt before it calls the
   model. One brain process does this for one prompt at a time. This test starts every prompt in the same second,
   so it measures the worst case. This is the "shared wait of 250–300 ms per session" of the post's TODO 2. Not
   known: which part of opencode takes the time. A CPU profile of one brain during a batch can show it.
2. **Memory of finished sessions.** opencode keeps the services of each session's location for 60 minutes after
   its last use (`@opencode/core/dist/location-activity.js`, `timeToLive = "60 minutes"`, configurable with
   `experimental.location_idle_timeout`). Each session of this test has its own folder, as in Ren. A brain therefore
   holds about 16 MB for each session it served in the last hour. At 2 GB, it died at 64 sessions in this test; the
   part C brain died after about 210 short sessions.

## 5. Wave 2: real pairs (V checks)

| Pair | 4 | 6 (1.5 × 4) | 16 | 24 (1.5 × 16) | Failures |
| --- | --- | --- | --- | --- | --- |
| V1: EC2 brain, tools on it | 1.2 s | 1.4–1.5 s | 4.2 s | 6.2 s | 0 |
| V2: E2B brain + E2B hand | 1.2 s | 1.8 s | 5.0–8.3 s | 5.7 s | 0 |
| V3: EC2 brain + E2B hand | 0.9–1.1 s | 1.1–1.2 s | 3.3–3.8 s | 5.9 s | 0 |

Result:

- **4 sessions (extra wait under about 1.5 s): holds** in every real pair. At 6, the wait is 1.1–1.8 s.
- **16 sessions (no failures): holds.** 24 also had no failures. The limit for "no failures" is between 24 and 64
  sessions; this data does not give it more exactly.

## 6. Part A: EC2 brain with a Mac hand (TODO 1)

Fargate brain in us-east-1; hand.ts on the laptop in Bangalore, through a Cloudflare quick tunnel. 100 sessions after
5 warm-up, each variant. Times on the brain's clock.

| Variant | Brain → hand | OK | First token p50 / p95 | A (prompt → model out) p50 | B (model) p50 | C p50 | Hand calls before model |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Plain prompt | 298 ms | 100/100 | 803 / 6,196 ms | 239 ms | 522 ms | 12 ms | 0 |
| One stdio MCP server | 246 ms | 100/100 | 2,223 / 3,195 ms | 1,652 ms | 443 ms | 4 ms | 10 |

For Figure 1 (`ec2+mac`, plain): first token 803 ms p50, opencode's part (A + C) 251 ms. This replaces the
estimate (790 ms, 280 ms). The p95 of 6.2 s comes from the model's own time (B), not from opencode.

## 7. Part C: start and wake (TODO 3)

Runner in us-east-1. Each time starts when the start or the wake is asked for.

| Event | n | Ready p50 / p95 | First token p50 / p95 | Notes |
| --- | --- | --- | --- | --- |
| EC2 hand already running | 100 | 2 / 2 ms (one tool call) | 1.9 / 6.6 s | – |
| New E2B sandbox | 100 | 2.8 / 3.1 s | 3.8 / 6.4 s | – |
| Paused E2B sandbox | 100 | 0.39 / 0.64 s | 1.65 / 3.2 s | File and background process kept in all 100. Rerun at 13:14 IST with a fresh brain every 50 sessions: the first attempt's brain died of memory after about 210 sessions (section 4) |
| Durable Object, forced cold | 30 | 0.74 / 1.66 s (prompt accepted) | 1.19 / 2.23 s | Restarted in all 30. Colos: EWR 10, IAD 9, ATL 7, ORD 4 |
| Durable Object, after 1 / 5 / 15 / 30 min idle | 3 each | – | 1 min: 0.9–2.0 s; 5 min: 2.3–3.4 s; 15 min: 2.4–3.8 s; 30 min: 3.6–4.4 s | **Did not restart after any wait, up to 30 min** (`objectStartedAt` the same) |

Durable Object times are on the runner's clock, from opencode's event stream: inside an object the clock only moves
across I/O. Each wake turn starts when the prompt is sent.

Result: a forced cold Durable Object answers in about 1.2 s (p50). Left idle, the object did not shut down within 30
minutes, so a real cold wake did not happen in this test; the post's "warm turn" label is still correct for idle
objects. Why the first token grows with the idle time (0.9 s at 1 min to 4.4 s at 30 min) without a restart is not
known.

## 8. Deviations from the spec

| Spec | Done | Why |
| --- | --- | --- |
| 4.5: halve the gap between pass and fail | Every step 1, 4, 16, 64 | Section 1 |
| 4.6: four values decide a step | Values stored; rule chosen afterwards; tool rule dropped | Section 1 |
| 4.5: 2 batches at each step | 5 batches at 1 session, plus 1 warm-up | A stable baseline |
| 3: valid certificate on hands | Certificate from the run's test CA; every brain and the runner trust it | No load balancer or DNS needed |
| 3: opencode traces | Event times, model and hand call times, event-loop lag | opencode 2.4.4's server does not wire its tracing |
| 8 rule 6: bigger counterpart when void | Not needed | No step was void |
| Part C, Durable Objects | Run with the Cloudflare token of `ren-v2-prod/server`; Worker deleted after | – |
| Part C, Durable Object times | On the runner's clock | In-object clocks only move across I/O |

## 9. Teardown

| Item | State |
| --- | --- |
| Terraform `infra/` | `Destroy complete! Resources: 32 destroyed.` State empty |
| ECS clusters (both regions) | INACTIVE, 0 tasks. Task definitions INACTIVE (AWS keeps them; no cost) |
| VPCs, IAM roles, secrets, ECR repositories, S3 bucket | None left |
| E2B | Templates `brains-hands-rerun` and `brains-hands-rerun-big` deleted; 0 sandboxes left |
| Cloudflare | Worker `brains-hands-brain` deleted (`Successfully deleted`); 0 Workers with that name left. No other Worker touched |
| Tag index | Still lists stopped tasks and INACTIVE clusters for a while; these are not resources |
| ren-v2-prod | 3 tasks, unchanged |

## 10. Open

1. How the post shows the two numbers (4 and 16).
2. Which part of opencode takes about 230 ms of CPU per prompt (a CPU profile).
3. The "no failures" limit between 24 and 64 sessions.
4. Why a Durable Object's first token grows with idle time without a restart.
