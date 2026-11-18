# Code review: opencode vs CodeRabbit and Macroscope

Stock [opencode](https://opencode.ai) with a 4-stage review setup (353 lines of code and prompts), against CodeRabbit and Macroscope, on 20 merged pull requests of [t3code](https://github.com/pingdotgg/t3code).

## Result

| | opencode | CodeRabbit | Macroscope |
| --- | --- | --- | --- |
| **Points** (real bugs − wrong claims) | **30** | 1 | 10 |
| Real bugs | 36 | 8 | 11 |
| Wrong claims | 6 | 7 | 1 |

Per pull request, opencode is better than CodeRabbit on 12, equal on 6, worse on 2; against Macroscope: 8, 11, 1. Details per pull request: [results.md](results.md).

opencode and Macroscope found 7 of the same real bugs; opencode and CodeRabbit, 6. Outside the two largest pull requests, the points are opencode 7, Macroscope −1, CodeRabbit −3.

A review takes opencode 7.3 minutes on average. The first round takes Macroscope 2.1 minutes and CodeRabbit 6.5.

### Confirmed by the t3code authors

The judge counted 24 real bugs that only opencode found. The t3code authors later fixed 6 of them:

- **#27222**: completion releases worktree holds while setup is unfinished. Fixed before merge in [06a20aa](https://github.com/pingdotgg/t3code/commit/06a20aa7fb73acce2412c8d6f6c4890ac0379315).
- **#27996**: `t3 up` updates a running service without asking. Fixed before merge in [feb5f57](https://github.com/pingdotgg/t3code/commit/feb5f57d8af13c8c017fcda27dbe799ab28951ae).
- **#27996**: a skipped restart is reported as done. Fixed before merge in [c6e64f7](https://github.com/pingdotgg/t3code/commit/c6e64f7a8321f60fa8249f4357f133351aff4d7a).
- **#31998**: DPoP keys fail on Android API 24 and 25. Fixed before merge in [c10ba0c](https://github.com/pingdotgg/t3code/commit/c10ba0c202a6fc3c75d6e2eef7f88649c39626ff).
- **#27996**: `service.env` updates break multiline values. Fixed after merge in [c54e5b3](https://github.com/pingdotgg/t3code/commit/c54e5b31cebb524bda9ad787bba43a08d2488c8c).
- **#27996**: a service for another home blocks the LAN-off default. Fixed after merge in [33f8584](https://github.com/pingdotgg/t3code/commit/33f85846be8bc4bc592f0e621d6f0313e5abd4a4).

15 more are shown by a test that fails on the reviewed code. No later commit, up to 2026-11-17, fixes them. 3 could not be checked.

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

Every stage gets the diff and reads the code at the reviewed commit. Find and Sweep can also run tests and read history notes (see below). Code: [agent.ts](agent.ts). Prompts: [prompts/](prompts/).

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

## The pull requests

[select.ts](select.ts) draws 20 at random (fixed seed) from the 357 t3code pull requests merged from 2026-10-10 to 2026-11-09 that both bots reviewed. The 7 pull requests used to tune the setup are excluded. All three reviewers review the same commit: the one the first bot reviewed.

## Notes

1. **Sample.** 2 large pull requests, 27222 and 27996, give 23 of opencode's 30 points. On 11 of 20, no reviewer found a real bug.
2. **Severity.** Points count bugs, not how serious they are.
3. **Tries.** The bots get credit for comments on every push (18 from CodeRabbit, 12 from Macroscope). opencode reviews only the first reviewed commit.
4. **History notes.** opencode reads notes on each changed file from main before 2026-10-27: past fixes, their tests, and past bot comments, including CodeRabbit's and Macroscope's.
5. **No leaks.** Each session runs in a sandbox with only the reviewed commit and its base, and GitHub blocked. In all 20 reviews: 8 web searches returned nothing, no request went to GitHub, the other web reads were third-party docs and source code, and no reported bug depends on content from after the reviewed commit.

## Files

```text
t3-code-review/
├── results.md          results per pull request
├── cases.json          the 20 pull requests and every bot comment
├── history/            history notes, one folder per pull request
├── prompts/            agent and judge prompts
├── runs/<pr>/
│   ├── findings.json                         final review
│   ├── run.json                              models, time, leak check
│   ├── stages/                               output of each stage
│   ├── transcripts/                          every session, readable
│   ├── traces.json.gz                        full record
│   └── groups.json, checks.<commit>.json     judge answers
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
2. `bun history.ts --cutoff 2026-10-27`
3. `bun run.ts --parallel 1` (skips pull requests that have `findings.json`)
4. `bun score.ts 'gateway-codex/openai/gpt-6-astra#high'` (reuses saved judge answers)
5. `bun transcripts.ts`
