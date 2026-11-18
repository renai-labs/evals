# Code review: opencode vs CodeRabbit and Macroscope

Stock [opencode](https://opencode.ai) with a 4-stage review setup (351 lines of code and prompts), against CodeRabbit and Macroscope, on 45 merged pull requests of [t3code](https://github.com/pingdotgg/t3code). The setup was tuned on 7 other pull requests.

## Result

| | opencode | CodeRabbit | Macroscope |
| --- | --- | --- | --- |
| **Points** (real bugs − wrong claims) | **132** | 43 | 36 |
| Real bugs | 157 | 61 | 43 |
| Wrong claims | 25 | 18 | 7 |
| Suggestions, not counted | 3 | 17 | 6 |
| Median time to first review | 9.7 min | 8.0 min | **2.1 min** |

| opencode against | Better | Equal | Worse |
| --- | --- | --- | --- |
| CodeRabbit | 28 | 14 | 3 |
| Macroscope | 28 | 14 | 3 |

Each row counts pull requests by points. A suggestion asks for a change to code that works, such as a test, a convention or better performance; it counts 0, not as a wrong claim. Details per pull request: [results.md](results.md).

opencode and CodeRabbit found 38 of the same real bugs; opencode and Macroscope, 24. Without the two pull requests where opencode scored most (#37814, #27996), the points are opencode 100, CodeRabbit 37, Macroscope 25.

**Macroscope is the fastest by far:** about 4.5 times faster than opencode at the median. Its mean is 5.4 minutes only because of one 138-minute review (#36526); without it, 2.4.

### Confirmed by the t3code authors

The judge counted 109 real bugs that only opencode found. The t3code authors later fixed 18 of them:

- **#27222**: completion releases worktree holds while setup is unfinished. Fixed before merge in [06a20aa](https://github.com/pingdotgg/t3code/commit/06a20aa7fb73acce2412c8d6f6c4890ac0379315).
- **#27996**: `t3 up` updates a running service without asking. Fixed before merge in [feb5f57](https://github.com/pingdotgg/t3code/commit/feb5f57d8af13c8c017fcda27dbe799ab28951ae).
- **#27996**: a skipped restart is reported as done. Fixed before merge in [c6e64f7](https://github.com/pingdotgg/t3code/commit/c6e64f7a8321f60fa8249f4357f133351aff4d7a).
- **#27996**: `service.env` updates break multiline values. Fixed after merge in [c54e5b3](https://github.com/pingdotgg/t3code/commit/c54e5b31cebb524bda9ad787bba43a08d2488c8c).
- **#27996**: a service for another home blocks the LAN-off default. Fixed after merge in [33f8584](https://github.com/pingdotgg/t3code/commit/33f85846be8bc4bc592f0e621d6f0313e5abd4a4).
- **#31998**: DPoP keys fail on Android API 24 and 25. Fixed before merge in [c10ba0c](https://github.com/pingdotgg/t3code/commit/c10ba0c202a6fc3c75d6e2eef7f88649c39626ff).
- **#35247**: copying a theme on import drops its custom CSS. Fixed after merge in [83e3c4f](https://github.com/pingdotgg/t3code/commit/83e3c4f60da114220eac8d0b54c238e33defbab3).
- **#35247**: batch import drops custom CSS from renamed themes. Fixed after merge in [077b206](https://github.com/pingdotgg/t3code/commit/077b206b33b63e664f5f68dc1ad675d76bd2c730).
- **#35548**: the minimum size enlarges small spreadsheet tracks without a drag. Fixed before merge in [b9ead1b](https://github.com/pingdotgg/t3code/commit/b9ead1b0c2b3ff0ffdcce9e1139bd41f817bfed6).
- **#35548**: rounded sizes trigger resizes nobody asked for. Fixed before merge in [b9ead1b](https://github.com/pingdotgg/t3code/commit/b9ead1b0c2b3ff0ffdcce9e1139bd41f817bfed6).
- **#35548**: a second drag can use stale track sizes. Fixed before merge in [9221210](https://github.com/pingdotgg/t3code/commit/9221210d36ecf339d830d21f89405df897468219).
- **#36526**: handoff budgeting counts the empty resume message, not the recovered request. Fixed before merge in [1dd5de4](https://github.com/pingdotgg/t3code/commit/1dd5de41a09d77aed9451c329499032673a381cc).
- **#36918**: two bugs in Pi resume eligibility. The author removed the feature before merge in [961a972](https://github.com/pingdotgg/t3code/commit/961a972ec29f71c7ce3136f82cb60bb026362320).
- **#37755**: a failed tag lookup skips the retry loop. Fixed before merge in [7f84dda](https://github.com/pingdotgg/t3code/commit/7f84ddac88e5ff0344ec2c47072004a4cd6fb89f).
- **#37814**: a comment can be sent twice. Fixed before merge in [2b0f7e5](https://github.com/pingdotgg/t3code/commit/2b0f7e575215f4a50ae63d2090f4c0d8fc92ba3b).
- **#37814**: issue filters ignore standalone trackers. Fixed before merge in [6f3dca4](https://github.com/pingdotgg/t3code/commit/6f3dca40fc42da4d7544e948f916b7a12feee14a).
- **#37814**: standalone tracker issue URLs do not resolve. Fixed after merge in [d35ec21](https://github.com/pingdotgg/t3code/commit/d35ec21cdd029ce6f97fa963e9a3263662fb1320).

69 more are shown by a test that fails on the reviewed code when it is run again without a model, and no later commit, up to 2026-11-18, fixes them. 22 could not be confirmed. The evidence for each bug, with the tests and their output, is in [confirmations/](confirmations/).

## The review setup

```text
      pull request at the commit the bots reviewed
      (diff, code, history notes)
                         │
                         ▼
   ┌───────────────────────────────────────────┐
   │                                           │
   │   1. Find                                 │
   │   4 sessions, one per lens:               │
   │   lines · removed · callers · states      │
   │   GPT-6.1 Terra (high)                    │
   │                                           │
   └───────────────────────────────────────────┘
                         │
                         │  candidates
                         ▼
   ┌───────────────────────────────────────────┐
   │                                           │
   │   2. Sweep                                │
   │   1 session sees all candidates and       │
   │   looks only for what they missed         │
   │   Claude Opus 5.5 (high)                  │
   │                                           │
   └───────────────────────────────────────────┘
                         │
                         │  candidates + new ones
                         ▼
   ┌───────────────────────────────────────────┐
   │                                           │
   │   3. Verify                               │
   │   5 candidates per session, 10 at once    │
   │   reads the code, runs no tests           │
   │   confirmed · plausible · refuted         │
   │   Claude Opus 5.5 (high)                  │
   │                                           │
   └───────────────────────────────────────────┘
                         │
                         │  confirmed + plausible
                         ▼
   ┌───────────────────────────────────────────┐
   │                                           │
   │   4. Merge                                │
   │   one finding per root cause              │
   │   Claude Opus 5.5 (high)                  │
   │                                           │
   └───────────────────────────────────────────┘
                         │
                         ▼
                   findings.json
```

Every stage gets the diff and reads the code at the reviewed commit. Find also reads history notes (see below). Find and Sweep can run tests. Code: [agent.ts](agent.ts). Prompts: [prompts/](prompts/).

## Scoring

```text
   opencode findings           bot comments
   (one review per PR)         (every push)
          │                          │
          └────────────┬─────────────┘
                       ▼
   ┌───────────────────────────────────────────┐
   │                                           │
   │   Group                                   │
   │   all findings, reviewer names hidden     │
   │   one group per root cause                │
   │                                           │
   └───────────────────────────────────────────┘
                       │
                       ▼
   ┌───────────────────────────────────────────┐
   │                                           │
   │   Check                                   │
   │   the judge reads the code at the commit  │
   │   one verdict per bug, for everyone:      │
   │   valid · invalid · unsure                │
   │                                           │
   └───────────────────────────────────────────┘
                       │
                       ▼
       points = real bugs − wrong claims
       (each reviewer gets a bug once)
```

The judge is GPT-6 Astra (high), without web access. A bug counts when the pull request introduces it or makes it newly reachable.

Before it groups, the judge sorts each finding from its text only: a bug claim, or a suggestion for code that works (a test, a convention, a refactor, performance). A suggestion that the judge finds is not a real bug counts 0, not as a wrong claim. The bots post suggestions by design; opencode posts few.

## The pull requests

[select.ts](select.ts) drew the 45 pull requests at random, with a fixed seed, from t3code pull requests that both bots reviewed, in two draws. The 7 pull requests used to tune the setup are excluded. All three reviewers review the same commit: the one the first bot reviewed.

| Draw | Merged | Rule | Eligible | Drawn | Seed |
| --- | --- | --- | --- | --- | --- |
| 1 | 2026-10-10 to 2026-11-09 07:30 UTC | any size | 357 | 20 | 20261109 |
| 2 | 2026-11-09 07:30 to 2026-11-18 UTC | 300 to 1,500 changed lines, first bot review after 2026-11-09 | 39 | 25 | 20261118 |

## Notes

1. **Sample.** 45 pull requests. #37814 and #27996 give 32 of opencode's 132 points. On 12 of 45, no reviewer found a real bug.
2. **Severity.** Points count bugs, not how serious they are.
3. **Tries.** The bots get credit for comments on every push (101 from CodeRabbit, 56 from Macroscope). opencode reviews only the first reviewed commit.
4. **History notes.** opencode reads notes on each changed file from main before a cutoff (draw 1: 2026-10-27, draw 2: 2026-11-09): past fixes, their tests, and past bot comments, including CodeRabbit's and Macroscope's.
5. **No leaks.** Each session runs in a sandbox with only the reviewed commit and its base, and GitHub blocked. In all 45 reviews: 16 web searches returned nothing, no request went to GitHub, the other web reads were third-party docs and source code, and no reported bug depends on content from after the reviewed commit.
6. **Grouping.** A manual pass over every group found 3 places where the judge split one root cause: in #35548, two opencode findings that one change fixes ([b9ead1b](https://github.com/pingdotgg/t3code/commit/b9ead1b0c2b3ff0ffdcce9e1139bd41f817bfed6)), and one opencode finding that CodeRabbit also reported ([9221210](https://github.com/pingdotgg/t3code/commit/9221210d36ecf339d830d21f89405df897468219)); in #36526, one opencode finding that Macroscope also reported ([1dd5de4](https://github.com/pingdotgg/t3code/commit/1dd5de41a09d77aed9451c329499032673a381cc)). With these merged, opencode has 156 real bugs, 106 of them found only by opencode, and the authors later fixed 15 of those. 34 more pairs were borderline and stay split.

## Files

```text
t3-code-review/
├── results.md          results per pull request
├── confirmations/      evidence for each bug only opencode found
├── cases.json          the 45 pull requests and every bot comment
├── history/            history notes, one folder per pull request
├── prompts/            agent and judge prompts
├── runs/<pr>/
│   ├── findings.json                         final review
│   ├── run.json                              models, time, leak check
│   ├── stages/                               output of each stage
│   ├── transcripts/                          every session, readable
│   ├── traces.json.gz                        full record
│   └── claims.json, groups.json, checks.<commit>.json     judge answers
│
├── select.ts           draw the pull requests
├── draft.ts            build cases.json from GitHub
├── history.ts          write the history notes
├── agent.ts            the 4 stages
├── run.ts              run the agent
├── score.ts            judge and write results.md
├── transcripts.ts      write readable transcripts
└── cases.ts, repository.ts, session.ts, sandbox.ts
```

## Run it

Needs macOS (sandbox), opencode 2.2, Bun 1.4, git, `gh`, and about 3.6 GB per pull request.

1. Copy `providers.example.json` to `providers.local.json`, set the gateway URL, export `GATEWAY_API_KEY`.
2. `bun history.ts --cutoff <date> --pr <number> ...`, with each case's `historyCutoff` from `cases.json`
3. `bun run.ts --parallel 1` (skips pull requests that have `findings.json`)
4. `bun score.ts 'gateway-codex/openai/gpt-6-astra#high'` (reuses saved judge answers)
5. `bun transcripts.ts`
