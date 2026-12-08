# Brains and hands: rerun

Status: spec, nothing built or provisioned. Earlier runs: [README.md](README.md) (the cloud run), [results.md](results.md),
`runs/`. The post: `ren/packages/site/src/content/blog/brains-and-hands/` on the branch `brains-hands-post` (draft PR
renai-labs/ren#721).

The post has three open TODOs (top of its `index.mdx`). This rerun closes them with real machines and Haiku 5.5, from a
runner in us-east-1. Part 8 is the handoff for the chat that runs it.

## 1. Questions

| #   | Question                                                         | Why                                                                                                                                                  |
| --- | ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| A   | How long to the first token for an EC2 brain with a Mac hand?    | Figure 1 shows an estimate (790 ms): the first run failed because the tunnel to the laptop did not start.                                             |
| B   | How many busy sessions does one brain machine and one hand machine hold? | Figure 4 (20 colocated, 1–5 with a remote hand) came from a test that cannot tell a full brain from a full hand. The cost model needs the real numbers. |
| C   | How long until a sandbox or a Durable Object can run after a start or a wake? | Figure 5 includes round trips from Bangalore, and its Durable Object never went to sleep, so its bar is a warm turn.                                  |

### What was wrong with the old capacity test (W3)

1. All N sessions used one brain and one shared hand (`run.ts` `runBatch`, and `shared = input.workload === "w3"`). A slow result
   cannot say which side was full.
2. Each session timed its first token before any tool call (`model.ts` script `w3`), with the scripted model. With a
   remote hand, the first token was late anyway: opencode does hand calls (for example, it reads `AGENTS.md`) before
   its first model call.
3. In every batch, the median and the slowest first token were almost equal (about 250–300 ms per added session).
   Colocated pairs did not show this. This is the pattern of calls that wait in one line.

## 2. Decisions

| Decision                 | Choice                                                                                                 |
| ------------------------ | ------------------------------------------------------------------------------------------------------ |
| Model                    | Haiku 5.5 through the Ren gateway (`cloud.ts` `haiku`, `ren/anthropic/claude-haiku-5-5`)               |
| Runner                   | One small machine in us-east-1 that runs nothing else. Not the laptop                                  |
| Hand software            | The thin driver (`driver.ts`) and `hand.ts`, for every run. No Ren executor control                    |
| EC2                      | Fargate, ARM (Graviton), 1 vCPU and 2 GB, one task per machine under test, AWS profile `useren-admin` |
| E2B                      | 1 vCPU and 2 GB, as in the post                                                                        |
| Durable Object capacity  | Not tested: one session per object, by design (one object failed at 5 sessions, 50 objects worked)     |
| Distance                 | Two: hand near, and hand far (about 250 ms round trip)                                                 |
| Parallel                 | Yes: all runs of part 4 in one wave, the checks in a second wave                                       |

## 3. Shared setup

### Machines

| Part                 | Where                                                 | Notes                                                                                     |
| -------------------- | ----------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Runner               | Fargate task or small EC2 instance, us-east-1         | Drives all runs. Keep its CPU under 50% and log it.                                       |
| Machine under test   | Fargate task (1 vCPU, 2 GB, ARM) or E2B sandbox (1 vCPU, 2 GB) | One per run. Record its CPU model.                                              |
| Counterpart          | A bigger machine that holds the other side of every session | It must never be the limit: CPU under 50% and memory under 70% at every step, or the step is void. |
| Durable Object       | Worker `brains-hands-brain`, hint `enam`              | Part C only.                                                                              |
| Mac                  | The laptop in Bangalore, through a tunnel             | Part A only.                                                                              |

Every brain and hand on Fargate needs a public HTTPS address with a valid certificate: E2B sandboxes and the runner
call them over the internet. Use one load balancer with a wildcard certificate and one routing rule per task, or keep
the Caddy approach of `infra/main.tf`. Tag every resource `experiment=brains-hands`.

### Limits to check before the build (read only)

| Limit                                       | Known value                | Needed                                                     |
| ------------------------------------------- | -------------------------- | ---------------------------------------------------------- |
| Fargate on-demand vCPU, us-east-1           | 30                         | Wave 1 must fit, counterparts included                     |
| EC2 standard instance vCPU, us-east-1       | 16                         | Only if a counterpart or the runner is an EC2 instance     |
| EC2 standard instance vCPU, far region      | check                      | Only if the far counterpart is an EC2 instance (part 4.3)  |
| E2B sandboxes at once                       | check the plan             | Wave 1 uses about 10                                        |
| Haiku through the gateway                   | check the rate limit       | About 200–300 sessions at once at the peak (stagger the runs) |

If a limit is lower than needed, split wave 1 in two. Do not ask for a quota increase without approval.

### Recorded in every run

| Where              | What                                                                                                                         |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| Brain              | `timing.ts` per session: prompt in, model request out, first chunk in. opencode traces. CPU, memory and event-loop lag every 250 ms. |
| Hand               | Per request: arrival, start of work, end. CPU and memory every 250 ms. New: add this to `hand.ts`.                            |
| Driver             | Per hand call: start, end, and the time to connect. New: add this to `driver.ts`.                                             |
| Runner             | Per session: start, first token, end, failure. CPU of the runner.                                                            |

All results go to `runs/rerun/` as one JSONL row per session, with the run, the step and the batch.

## 4. Part B: sessions per machine

### 4.1 The idea

A session needs a brain and a hand. Either side can fill up. Test one side at a time: give the other side more room than
it needs, and add sessions until the side under test slows down.

```
  test a brain:   [ 1 brain ]  ──────▶  [ counterpart: hands with spare room ]

  test a hand:    [ counterpart: brains with spare room ]  ──────▶  [ 1 hand ]
```

A pair then holds the smaller of the two numbers: its brain's number at its hand's distance, and its hand's number.

The counterpart holds each session's other side in its own process, with at most 4 sessions per process, so that one
process never limits the result.

### 4.2 Runs

| Run | Machine under test        | Counterpart                                   | Answers                                       |
| --- | ------------------------- | --------------------------------------------- | --------------------------------------------- |
| B1  | Fargate task, colocated   | none (tools run in the same task)             | Sessions per EC2 machine, colocated           |
| B2  | E2B sandbox, colocated    | none                                          | Sessions per E2B sandbox, colocated           |
| B3  | Fargate task as brain     | Hands near: Fargate task, us-east-1           | Sessions per EC2 brain, hand near             |
| B4  | Fargate task as brain     | Hands far: about 250 ms away (4.3)            | Sessions per EC2 brain, hand far              |
| B5  | E2B sandbox as brain      | Hands near: a bigger E2B sandbox              | Sessions per E2B brain, hand near             |
| B6  | E2B sandbox as brain      | Hands far: about 250 ms away (4.3)            | Sessions per E2B brain, hand far              |
| B7  | Fargate task as hand      | Brains: Fargate task, us-east-1               | Sessions per EC2 hand                         |
| B8  | E2B sandbox as hand       | Brains: Fargate task, us-east-1               | Sessions per E2B hand                         |
| V1  | EC2 colocated, full size  | –                                             | Check: holds B1's number                      |
| V2  | E2B brain, E2B hands      | –                                             | Check: holds min(B5, B8)                      |
| V3  | EC2 brain, E2B hands      | –                                             | Check: holds min(B3 or B4 at its round trip, B8) |

V runs use real pairs at the predicted capacity and at 1.5 times it. A check passes when the pair holds the predicted
number and fails before 1.5 times it. If a check fails, report the gap. Do not use the formula for that pair.

### 4.3 Distance

Near: the counterpart is in the same region as the machine under test.

Far: the round trip from brain to hand is about 250 ms. Use a real far region (for example, a counterpart in ap-south-1
for a brain in us-east-1), and measure the round trip with one `GET /bh/noop` (between 180 and 300 ms is acceptable). If
a far region is not possible, add the delay with `tc netem` on the counterpart. Record which way was used.

What the two distances answer:

| Result                                        | Meaning                                                                                            |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Same number of sessions near and far          | Distance only makes each session slower (Figures 2 and 3). One number per brain type.              |
| Fewer sessions far                            | Something handles hand calls one at a time. Find it in the traces (4.7). Fix it in our code, or report it to opencode. |

### 4.4 Workload

Each session runs the same task with Haiku 5.5:

1. Before the run, copy a small TypeScript repository with one failing test into the session's own folder on the hand.
   Keep the repository in `rerun/fixture/`.
2. Prompt: "Run the tests. Find why one test fails, fix the code, and run the tests again. Stop when they pass."
3. Expected: 8–12 tool calls (shell, read, grep, edit).

A session that does not finish within 5 minutes is a failure.

### 4.5 Steps

1. Run 1, 4, 16 and 64 sessions at once.
2. Between the last step that passes and the first that fails, halve the gap until it is within 25% (for example 16
   passes and 64 fails: try 32, then 24 or 48).
3. Two batches per step. Run a third batch when the two differ by more than 20%.
4. Start every session of a batch within 1 second.

### 4.6 Capacity rule

Measure each value at 1 session first. A step passes when all four are true:

| Value                                                                                       | Limit                       |
| ------------------------------------------------------------------------------------------- | --------------------------- |
| p95 of opencode's added time at the first token (first token minus the model's own time to first token, both on the brain's clock) | At most 500 ms above 1 session |
| p95 of one tool call's round trip                                                           | At most 2 times 1 session   |
| Task time (prompt to idle)                                                                  | At most 1.5 times 1 session |
| Failures                                                                                    | None                        |

The capacity is the highest step that passes. Also report the first step that fails and which value failed it.

The model's own time is subtracted, so a slow gateway does not count against the machine. A 429 from the gateway is a
void batch: run it again.

### 4.7 Why a side fills up

For each machine under test, at 1 session and at the first step that fails, report:

| Signal                                      | Points to                                    |
| ------------------------------------------- | -------------------------------------------- |
| Hand requests wait before work starts       | The hand: its one process works in a line     |
| Brain event-loop lag or a long opencode span | The brain: CPU, or a lock in opencode        |
| Driver time to connect grows with sessions  | Connections: setup per request, or a proxy   |
| CPU near 100% on the machine under test     | The machine is simply full                   |

Also count the hand calls before the first model call, per session.

## 5. Parts A and C

### 5.1 Part A: EC2 brain with a Mac hand (TODO 1)

| Item     | Value                                                                       |
| -------- | --------------------------------------------------------------------------- |
| Pair     | EC2 brain (Fargate task), Mac hand (`hand.ts` on the laptop, through the tunnel) |
| Load     | W1: 100 sessions and 5 warm-up, plain prompt, then with one stdio MCP server |
| Command  | `bun run.ts --cell ec2+mac --workload w1 --model haiku --runs 100 --warmup 5` (adapt to Fargate) |
| Measure  | First token and opencode's part of it, on the brain's clock (as for the other bars of Figure 1) |
| Check    | The tunnel answers `GET /bh/noop` before the run starts                     |

### 5.2 Part C: start and wake (TODO 3)

Run from the runner in us-east-1. Every bar starts when the start or the wake is asked for. Record two ends: ready (the
first tool call can run) and first token.

| Event                                   | How                                                                                              | Runs        |
| --------------------------------------- | ------------------------------------------------------------------------------------------------ | ----------- |
| New E2B sandbox                         | `e2b-start.ts --template hand`, create                                                           | 100         |
| Paused E2B sandbox                      | Same script, pause then resume. Check that the file and the background process are still there    | 100         |
| Durable Object, forced cold             | `POST /do/<name>/bh/abort`, then a turn. Check that `objectStartedAt` changed                      | 30          |
| Durable Object, natural idle            | Wait 1, 5, 15 and 30 minutes, then a turn. Record whether `objectStartedAt` changed               | 3 per wait  |
| EC2 hand already running                | One tool call to a running Fargate hand                                                          | 100         |

## 6. Parallel plan

| Wave | Runs                         | Notes                                                                                 |
| ---- | ---------------------------- | ------------------------------------------------------------------------------------- |
| 1    | B1–B8, part A, part C        | Stagger the start of B runs by a few minutes, so that their large steps do not overlap |
| 2    | V1–V3                        | Uses the numbers of wave 1                                                            |

Expected time: about 1 hour for wave 1, 40 minutes for wave 2, and 35 minutes for the natural-idle waits of part C,
which overlap wave 1. Expected size: about 5,000 Haiku sessions. Price it from the gateway's model catalog before the
run.

## 7. What changes in the post

Repository `ren`, branch `brains-hands-post`, folder `packages/site/src/content/blog/brains-and-hands/`.

| Result            | Change                                                                                                                                                   |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Part A            | `charts.tsx` `FIRST_TOKEN.plain`: replace the `ec2+mac` row (790, 280, "estimate"). Remove the Limitations line about the estimate. Remove TODO 1.        |
| B1–B8, V1–V3      | Figure 4 (`SessionsChart`): sessions per brain and per hand for each machine, and per pair from the smaller-of-two rule. Its caption. Remove TODO 2.      |
| B1–B8             | "What should you pick?": the numbers "20 sessions" and "1–5 sessions".                                                                                    |
| B1–B8             | Figure 6 (`monthly` in `charts.tsx` and its caption): machines needed = sessions busy at once divided by capacity, rounded up. Today it assumes one machine. |
| Part C            | Figure 5 (`StartChart`): the rows, the caption and the "warm turn" label. "A paused sandbox resumes in 0.9 s" in "What should you pick?". Remove TODO 3. |
| All               | Limitations: remove "All EC2 containers ran on one c5.2xlarge" and the Bangalore runner line, if they no longer apply.                                    |

Write in the post's style: short sentences, numbers with units, no arrows. Run `bun run check:all` before a push.

## 8. Handoff

For the chat that builds and runs this rerun. Read parts 1–7 first.

### Context

- The experiment code is in `/Users/parthkashikar/Documents/evals/brains-and-hands`. Read `README.md` (what each test
  is), `run.ts` (the runner and W1–W5), `driver.ts` and `hand.ts` (the remote hand), `model.ts` (scripted model),
  `timing.ts` (the brain's clock), `e2b-start.ts`, `do/worker.ts`, `cloud.ts`, `cloud-setup.ts` and `infra/main.tf`.
- `infra/main.tf` is torn down (its state is empty). It builds a VPC, one EC2 box with Caddy (one HTTPS address per
  container), DNS records under `agentfactorio.com`, and a Fargate cluster for CPU calibration. Extend it for part 3.
- Keys: AWS profile `useren-admin`; the gateway key from `../t3-code-review/providers.local.json`; the E2B key from the
  file in `cloud.ts` `e2bKeyFile`; `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` for the Worker. Never print a key.
- The post is in `/Users/parthkashikar/Documents/ren` on the branch `brains-hands-post`, draft PR renai-labs/ren#721.

### Rules

1. Read-only first. Check the limits of part 3 before you build.
2. Before you create anything: show the `terraform plan` (create-only, every resource tagged `experiment=brains-hands`)
   and the cost estimate (Fargate, E2B, Haiku), and wait for approval. `cloud-setup.ts` refuses changes without `--yes`.
3. Do not ask AWS for a quota increase without approval.
4. Do not touch any production database or service. This rerun needs none.
5. Tear everything down after the run (`bun cloud-setup.ts teardown --yes`, then check that nothing tagged
   `experiment=brains-hands` is left), and report what was removed.
6. When the counterpart of a run goes above 50% CPU or 70% memory, the step is void. Rerun it with a bigger counterpart.

### Steps

1. Check the limits (part 3). Report them.
2. Build: the Fargate brain, hand and runner tasks with HTTPS addresses; the per-request timings in `hand.ts` and
   `driver.ts`; the event-loop lag on the brain; the fixture repository and the B workload; the step and capacity logic
   (4.5, 4.6); the far counterpart (4.3).
3. Smoke test on one run (B1 at 1 and 4 sessions). Check that every value of 4.6 is recorded.
4. Show the plan and the cost. Wait for approval.
5. Run wave 1, then wave 2 (part 6).
6. Tear down.
7. Write `runs/rerun/results.md`: one table per part, with the capacity of each machine, the step that failed it and
   why (4.7), and the V checks.
8. Report back. Do not change the post until the results are reviewed.

### Done when

- Every run of parts 4 and 5 has a result or a stated reason why not.
- The V checks pass, or their gaps are stated.
- Nothing tagged `experiment=brains-hands` is left in AWS, E2B or Cloudflare.
- `runs/rerun/results.md` exists.
