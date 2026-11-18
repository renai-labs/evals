# Confirmations

The judge counted 109 real bugs that only opencode found. This folder holds the evidence that they are real, apart from the judge.

| Evidence | Bugs |
| --- | --- |
| Fixed later by the t3code authors | 18 |
| A test fails on the reviewed commit | 69 |
| The test did not fail, or no test | 22 |

## How each check works

1. **Fixed by the authors.** A model compared each later commit on the same files with the bug. `fix.md` gives the commit and the matching change.
2. **A failing test.** An agent wrote the smallest test that shows the bug, in a working copy of the reviewed commit, in the same sandbox as the reviews. The test was then run again without any model. It counts only when it ran and failed on its assertion. `test.diff` (or `test.ts`) is the test, and `run.txt` is the command and the output of that run. For the first 20 pull requests, a second model also read each test and confirmed that it checks the reported behavior.
3. A bug can also be real when no test fails: races, platform-specific behavior and UI timing are hard to test.

Folder names are `<pull request>-<group>`; the group number is the defect's index in `runs/<pr>/groups.json`.

## Bugs

| Pull request | Bug | Evidence | Fix | Files | Note |
| --- | --- | --- | --- | --- | --- |
| #27222 | Future-dated continuation retries block later effects on the same thread throughout the backoff. | Test fails on the reviewed commit |  | [test.ts](27222-1/test.ts), [run.txt](27222-1/run.txt) |  |
| #27222 | Stopping a thread does not cancel its pending continuation retry, delaying task settlement and waiters. | Test fails on the reviewed commit |  | [test.diff](27222-2/test.diff), [run.txt](27222-2/run.txt) |  |
| #27222 | Unattended completion releases queue holds created by another run's Stop without checking hold ownership. | Test fails on the reviewed commit |  | [test.diff](27222-3/test.diff), [run.txt](27222-3/run.txt) |  |
| #27222 | Unattended completion releases worktree-protection holds while worktree setup remains unresolved. | Fixed by the authors | [06a20aa](https://github.com/pingdotgg/t3code/commit/06a20aa7fb) | [27222-4](27222-4/fix.md) |  |
| #27222 | Missing provider-turn records are incorrectly treated as proof that a failed start never delivered its prompt. | Test fails on the reviewed commit |  | [test.ts](27222-5/test.ts), [run.txt](27222-5/run.txt) |  |
| #27222 | Retry eligibility includes deterministic start failures classified as provider errors. | Test fails on the reviewed commit |  | [test.diff](27222-6/test.diff), [run.txt](27222-6/run.txt) |  |
| #27222 | The continuation crash-loop guard counts failed-start retries, prematurely exhausting the continuation limit. | Test fails on the reviewed commit |  | [test.ts](27222-7/test.ts), [run.txt](27222-7/run.txt) |  |
| #27222 | Parent-stop detection treats ordinary interrupts as Stops that cancel delegated children. | Test fails on the reviewed commit |  | [test.diff](27222-10/test.diff), [run.txt](27222-10/run.txt) |  |
| #27996 | Inherited T3CODE_LAN exposes agent-started descendant servers beyond the service that opted in. | Test fails on the reviewed commit |  | [test.ts](27996-0/test.ts), [run.txt](27996-0/run.txt) |  |
| #27996 | The service.env updater mistakes lines inside multiline quoted values for top-level settings. | Fixed by the authors | [c54e5b3](https://github.com/pingdotgg/t3code/commit/c54e5b31ce) | [27996-1](27996-1/fix.md) |  |
| #27996 | A service installed for another base directory incorrectly triggers existing-service LAN defaults. | Fixed by the authors | [33f8584](https://github.com/pingdotgg/t3code/commit/33f85846be) | [27996-2](27996-2/fix.md) |  |
| #27996 | Empty host or LAN environment values suppress the safe new-service default despite being treated as missing at runtime. | Test fails on the reviewed commit |  | [test.ts](27996-3/test.ts), [run.txt](27996-3/run.txt) |  |
| #27996 | LAN setting changes trigger unnecessary service restarts when an explicit host overrides them. | Test fails on the reviewed commit |  | [test.ts](27996-7/test.ts), [run.txt](27996-7/run.txt) |  |
| #27996 | Status reports saved service LAN settings as active even when no service is installed. | Test fails on the reviewed commit |  | [test.ts](27996-8/test.ts), [run.txt](27996-8/run.txt) |  |
| #27996 | Reconciliation silently reinstalls and restarts a non-current service without interactive confirmation. | Fixed by the authors | [feb5f57](https://github.com/pingdotgg/t3code/commit/feb5f57d8a) | [27996-13](27996-13/fix.md) |  |
| #27996 | A skipped service restart is incorrectly reported as successful. | Fixed by the authors | [c6e64f7](https://github.com/pingdotgg/t3code/commit/c6e64f7a83) | [27996-14](27996-14/fix.md) |  |
| #27996 | Final reachability instructions ignore explicit host overrides and misrepresent effective LAN access. | Test fails on the reviewed commit |  | [test.ts](27996-15/test.ts), [run.txt](27996-15/run.txt) |  |
| #31653 | Changing the secret input to type="password" triggers browser password-manager save prompts and autofill suggestions for a non-login secret. | Not tested |  |  |  |
| #31801 | The incomplete spaceless-language set enables automatic spacing for Tibetan. | Test fails on the reviewed commit |  | [test.ts](31801-2/test.ts), [run.txt](31801-2/run.txt) |  |
| #31801 | Unicode boundary matching inserts spaces next to CJK characters in known-locale mode. | Test fails on the reviewed commit |  | [test.ts](31801-3/test.ts), [run.txt](31801-3/run.txt) |  |
| #31801 | Left-boundary spacing does not check whether the transcript starts with closing punctuation. | Test fails on the reviewed commit |  | [test.ts](31801-4/test.ts), [run.txt](31801-4/run.txt) |  |
| #31998 | Native DPoP key loading and signing may depend on EC AlgorithmParameters unavailable on supported Android API 24/25. | Fixed by the authors | [c10ba0c](https://github.com/pingdotgg/t3code/commit/c10ba0c202) | [31998-0](31998-0/fix.md) |  |
| #31998 | Relay and registration tests lack mocks for the newly required native DPoP module. | Not confirmed |  |  |  |
| #33133 | Rendering dictation controls under different parents across primary-action branches causes remounts that reset the timer during an ongoing recording. | Not confirmed |  |  |  |
| #35135 | Close interruption after unload begins can leave a closing tab's session listed. | Test fails on the reviewed commit |  | [test.diff](35135-0/test.diff), [run.txt](35135-0/run.txt) |  |
| #35247 | Publish validation accepts color definitions that the client cannot use. | Test fails on the reviewed commit |  | [test.diff](35247-0/test.diff), [run.txt](35247-0/run.txt) |  |
| #35247 | Shorthands with pending variable substitution hide remote URLs from longhand inspection. | Not confirmed |  |  |  |
| #35247 | Import-conflict copy creation omits custom CSS when rebuilding the theme. | Fixed by the authors | [83e3c4f](https://github.com/pingdotgg/t3code/commit/83e3c4f60da) | [35247-8](35247-8/fix.md) |  |
| #35247 | Batch-import renaming and pairing omit custom CSS when rebuilding themes. | Fixed by the authors | [077b206](https://github.com/pingdotgg/t3code/commit/077b206b33b) | [35247-9](35247-9/fix.md) |  |
| #35295 | Temporary-directory cleanup failures escape batch fallback and fail getDiff. | Test fails on the reviewed commit |  | [test.diff](35295-3/test.diff), [run.txt](35295-3/run.txt) |  |
| #35548 | Resize calculations and guide positioning ignore scrolling during the drag. | Not confirmed |  |  |  |
| #35548 | The minimum-size clamp enlarges existing tracks smaller than 16px without an enlarging drag. | Fixed by the authors | [b9ead1b](https://github.com/pingdotgg/t3code/commit/b9ead1b0c2b) | [35548-3](35548-3/fix.md) | One bug with group 4 (one guard, one fix in b9ead1b) |
| #35548 | Comparing rounded resize dimensions against fractional original sizes submits unintended resizes. | Fixed by the authors | [b9ead1b](https://github.com/pingdotgg/t3code/commit/b9ead1b0c2b) | [35548-4](35548-4/fix.md) | One bug with group 3 (one guard, one fix in b9ead1b) |
| #35548 | The resize lock is released before refreshed geometry arrives, allowing another drag using stale dimensions. | Fixed by the authors | [9221210](https://github.com/pingdotgg/t3code/commit/9221210d36e) | [35548-6](35548-6/fix.md) | Also found by CodeRabbit (its group 11); one fix in 9221210 |
| #35548 | Resizing runs a recalculating workbook edit that changes volatile formula values. | Not confirmed |  |  |  |
| #35710 | Baseline capture races workspace writes from provider session startup hooks. | Test fails on the reviewed commit |  | [test.diff](35710-0/test.diff), [run.txt](35710-0/run.txt) |  |
| #35710 | A baseline retained after failed session startup is reused on retry, excluding intervening workspace edits. | Test fails on the reviewed commit |  | [test.diff](35710-1/test.diff), [run.txt](35710-1/run.txt) |  |
| #36237 | GetTeams decoding accepts unrecognized successful response bodies as an empty team list. | Test fails on the reviewed commit |  | [test.diff](36237-0/test.diff), [run.txt](36237-0/run.txt) |  |
| #36237 | Authentication rejection during membership lookup returns a generic error instead of the sign-in message. | Not confirmed |  |  |  |
| #36237 | The persisted cache does not track covered teams, so newly visible teams receive only an incremental history fetch. | Test fails on the reviewed commit |  | [test.diff](36237-3/test.diff), [run.txt](36237-3/run.txt) |  |
| #36237 | Team-scope permission denials are treated as authentication failures and invalidate the session. | Test fails on the reviewed commit |  | [test.diff](36237-4/test.diff), [run.txt](36237-4/run.txt) |  |
| #36237 | A fixed sixty-second deadline covers membership lookup and all personal and team history scans. | Test fails on the reviewed commit |  | [test.diff](36237-6/test.diff), [run.txt](36237-6/run.txt) |  |
| #36238 | Hub lookup uses instance-level routing rather than the failing run's actual endpoint. | Test fails on the reviewed commit |  | [test.diff](36238-0/test.diff), [run.txt](36238-0/run.txt) |  |
| #36238 | A stale Codex adapter failure can overwrite the hub-derived reset with a native-account reset. | Test fails on the reviewed commit |  | [test.diff](36238-1/test.diff), [run.txt](36238-1/run.txt) |  |
| #36238 | Claude capability-probe failure prevents publication of the configured hub endpoint. | Test fails on the reviewed commit |  | [test.diff](36238-2/test.diff), [run.txt](36238-2/run.txt) |  |
| #36238 | Codex endpoint detection ignores OPENAI_BASE_URL from the environment. | Test fails on the reviewed commit |  | [test.diff](36238-3/test.diff), [run.txt](36238-3/run.txt) |  |
| #36238 | An exhausted monthly-spend window without a reset invalidates the pool's otherwise known reset. | Not confirmed |  |  |  |
| #36238 | An initially empty hub cache causes fallback to return before loading or refreshing the configured hub. | Test fails on the reviewed commit |  | [test.diff](36238-7/test.diff), [run.txt](36238-7/run.txt) |  |
| #36343 | Reflog mark lookup incorrectly assumes entries sharing a timestamp are contiguous. | Test fails on the reviewed commit |  | [test.diff](36343-1/test.diff), [run.txt](36343-1/run.txt) |  |
| #36343 | Branch-switch replay incorporates commits authored during the turn into its baseline, hiding those changes. | Test fails on the reviewed commit |  | [test.diff](36343-2/test.diff), [run.txt](36343-2/run.txt) |  |
| #36343 | Branch-switch replay overwrites prior checkpoint edits without checking whether they matched the source branch. | Test fails on the reviewed commit |  | [test.diff](36343-3/test.diff), [run.txt](36343-3/run.txt) |  |
| #36368 | Sequence-boundary scanning discards the next complete escape sequence when its ESC terminates the cut sequence. | Test fails on the reviewed commit |  | [test.diff](36368-4/test.diff), [run.txt](36368-4/run.txt) |  |
| #36411 | Queue-held follow-ups incorrectly qualify as open, allowing a wake to settle them before their own prompt runs. | Test fails on the reviewed commit |  | [test.diff](36411-0/test.diff), [run.txt](36411-0/run.txt) |  |
| #36465 | Tracking the env trampoline's command before exec causes the orphaned relay client to fail identity matching and escape cleanup. | Test fails on the reviewed commit |  | [test.diff](36465-1/test.diff), [run.txt](36465-1/run.txt) |  |
| #36466 | Gradual scrolling moves a previously clamped endpoint away from the mounted boundary, causing saved offscreen offsets to be overwritten. | Not confirmed |  |  |  |
| #36526 | Claude resume forces live-process replacement, which is blocked while background work remains active. | Test fails on the reviewed commit |  | [test.diff](36526-0/test.diff), [run.txt](36526-0/run.txt) |  |
| #36526 | resumeTurn bypasses the session manager's activity, busy-state, thread-hold, and metrics wrappers. | Test fails on the reviewed commit |  | [test.diff](36526-2/test.diff), [run.txt](36526-2/run.txt) |  |
| #36526 | Handoff budgeting uses the empty resume message rather than the recovered request and attachments. | Fixed by the authors | [1dd5de4](https://github.com/pingdotgg/t3code/commit/1dd5de41a09) | [36526-7](36526-7/fix.md) | Also found by Macroscope (its group 13); one fix in 1dd5de4 |
| #36526 | An unsent request selected for replay is also included in retry handoff history, duplicating it. | Test fails on the reviewed commit |  | [test.diff](36526-8/test.diff), [run.txt](36526-8/run.txt) |  |
| #36526 | Resume notification conversion strips model-switch metadata and disrupts subsequent divider comparisons. | Test fails on the reviewed commit |  | [test.diff](36526-9/test.diff), [run.txt](36526-9/run.txt) |  |
| #36906 | Reconciliation only on stored-key changes misses coalesced echo-and-revert updates, leaving stale saves queued. | Not confirmed |  |  |  |
| #36906 | A later queued save retains an earlier failed edit in its fixed payload and persists that edit despite its failure. | Not confirmed |  |  |  |
| #36918 | Cursor selects replay before in-flight checkpoint persistence completes, potentially sending the request twice. | Test fails on the reviewed commit |  | [test.diff](36918-2/test.diff), [run.txt](36918-2/run.txt) |  |
| #36918 | A stale Cursor interruptedPrompt allows a stopped compaction to resume an older request. | Test fails on the reviewed commit |  | [test.diff](36918-4/test.diff), [run.txt](36918-4/run.txt) |  |
| #36918 | Pi resume command errors do not set turn failure, so refused resumes finalize as completed. | Test fails on the reviewed commit |  | [test.diff](36918-5/test.diff), [run.txt](36918-5/run.txt) |  |
| #36918 | Pi resume eligibility ignores trailing user messages and rejects stopped turns without a persisted aborted assistant reply. | Fixed by the authors | [961a972](https://github.com/pingdotgg/t3code/commit/961a972ec29) | [36918-7](36918-7/fix.md) |  |
| #36918 | Pi resume eligibility is not tied to the interrupted run, allowing stopped compaction to resume an older aborted turn. | Fixed by the authors | [961a972](https://github.com/pingdotgg/t3code/commit/961a972ec29) | [36918-8](36918-8/fix.md) |  |
| #36944 | Screenshot draw waiting does not preserve command ordering, allowing later CDP commands to overtake the capture. | Test fails on the reviewed commit |  | [test.diff](36944-0/test.diff), [run.txt](36944-0/run.txt) |  |
| #36944 | Drawn readiness remains stale between painting episodes, allowing a subsequent screenshot to skip the required draw wait. | Test fails on the reviewed commit |  | [test.diff](36944-1/test.diff), [run.txt](36944-1/run.txt) |  |
| #37103 | Known-undelivered RPC failures incorrectly arm bracketed-paste recovery. | Not confirmed |  |  |  |
| #37103 | Writer keys omit launch identity, allowing recovery and atom retention to target an obsolete session. | Not confirmed |  |  |  |
| #37103 | Pending paste recovery indefinitely retains a closed viewport's attach subscription and viewer grid. | Not confirmed |  |  |  |
| #37103 | Reconnect invalidation silently discards queued single-chunk input. | Not confirmed |  |  |  |
| #37325 | Subagent-guarded cascade writes can overwrite concurrently settled child nodes and items because those rows are not guarded. | Test fails on the reviewed commit |  | [test.diff](37325-1/test.diff), [run.txt](37325-1/run.txt) |  |
| #37325 | Runtime-loss cleanup terminalizes child nodes and items without terminalizing their provider turns. | Test fails on the reviewed commit |  | [test.diff](37325-2/test.diff), [run.txt](37325-2/run.txt) |  |
| #37325 | The conditional-write test mock uses stale object identities, masking overwrites of already-settled rows. | Test fails on the reviewed commit |  | [test.diff](37325-5/test.diff), [run.txt](37325-5/run.txt) |  |
| #37508 | Removing active-turn and pending-message status reservation lets the composer inset change during turns. | Not confirmed |  |  |  |
| #37508 | A steered run can replace its live top-level fold with a differently keyed fold in a later segment on completion. | Test fails on the reviewed commit |  | [test.diff](37508-3/test.diff), [run.txt](37508-3/run.txt) |  |
| #37508 | The fallback live fold is inserted before an unacknowledged optimistic prompt appended later. | Test fails on the reviewed commit |  | [test.diff](37508-4/test.diff), [run.txt](37508-4/run.txt) |  |
| #37508 | Incremental presentation reuses an existing live fold but appends another without checking the reused prefix. | Test fails on the reviewed commit |  | [test.diff](37508-5/test.diff), [run.txt](37508-5/run.txt) |  |
| #37508 | With no run output, fallback placement puts the live fold below an acknowledged runless follow-up, causing it to move when earlier output arrives. | Test fails on the reviewed commit |  | [test.diff](37508-6/test.diff), [run.txt](37508-6/run.txt) |  |
| #37755 | The shared build action incorrectly requires the Android Google Services file for preview environments. | Test fails on the reviewed commit |  | [run.txt](37755-1/run.txt) | test file not saved (new file outside `git diff`); command and failing output only |
| #37755 | A failed remote tag lookup triggers errexit and bypasses the tag-recording retry loop. | Fixed by the authors | [7f84dda](https://github.com/pingdotgg/t3code/commit/7f84ddac88e) | [37755-2](37755-2/fix.md) |  |
| #37755 | The reconciliation failure guard only checks EAS cloud builds, so failed local TestFlight builds are retried on every mobile merge. | Test fails on the reviewed commit |  | [run.txt](37755-5/run.txt) | test file not saved (new file outside `git diff`); command and failing output only |
| #37771 | Clipboard records include source metadata but draft-side comparison records omit it, breaking snapshot deduplication. | Test fails on the reviewed commit |  | [test.diff](37771-0/test.diff), [run.txt](37771-0/run.txt) |  |
| #37771 | Snapshot copy replaces the attachment cache before the clipboard write succeeds. | Not confirmed |  |  |  |
| #37771 | The snapshot copy button retains its copied and disabled state when navigating between gallery images. | Not confirmed |  |  |  |
| #37771 | Sent snapshot copying requires an image context record that older snapshot messages lack. | Not confirmed |  |  |  |
| #37793 | New descendant tasks do not inherit ownership from their known parent task. | Test fails on the reviewed commit |  | [test.diff](37793-0/test.diff), [run.txt](37793-0/run.txt) |  |
| #37793 | Replacing a scheduled wakeup under the same task ID preserves the previous run's ownership. | Test fails on the reviewed commit |  | [test.diff](37793-1/test.diff), [run.txt](37793-1/run.txt) |  |
| #37814 | Comment sending lacks a synchronous in-flight guard before flushing editor input. | Fixed by the authors | [2b0f7e5](https://github.com/pingdotgg/t3code/commit/2b0f7e57521) | [37814-0](37814-0/fix.md) |  |
| #37814 | Context paste is intercepted but discarded when the issue composer has no draftKey. | Test fails on the reviewed commit |  | [test.diff](37814-1/test.diff), [run.txt](37814-1/run.txt) |  |
| #37814 | Issue details render Linear actor IDs instead of available display names. | Test fails on the reviewed commit |  | [run.txt](37814-2/run.txt) | test file not saved (new file outside `git diff`); command and failing output only |
| #37814 | Provider settings controls omit managed-policy locks. | Test fails on the reviewed commit |  | [run.txt](37814-5/run.txt) | test file not saved (new file outside `git diff`); command and failing output only |
| #37814 | App sign-in and sign-out do not refresh source-control discovery. | Not confirmed |  |  |  |
| #37814 | Host-wide viewer lookup reuse makes unrelated scopes depend on the first checkout's authentication. | Not confirmed |  |  |  |
| #37814 | Issue URL resolution lacks support for standalone tracker URLs. | Fixed by the authors | [d35ec21](https://github.com/pingdotgg/t3code/commit/d35ec21cdd0) | [37814-8](37814-8/fix.md) |  |
| #37814 | Unlinking requires live tracker resolution instead of matching stored thread links first. | Test fails on the reviewed commit |  | [test.diff](37814-10/test.diff), [run.txt](37814-10/run.txt) |  |
| #37814 | Deleting a project leaves its issue tracker binding behind. | Test fails on the reviewed commit |  | [test.diff](37814-11/test.diff), [run.txt](37814-11/run.txt) |  |
| #37814 | The Issues page hides environment failures when another environment succeeds. | Not confirmed |  |  |  |
| #37814 | Issue list errors are grouped by repository identity instead of the failing tracker. | Test fails on the reviewed commit |  | [run.txt](37814-13/run.txt) | test file not saved (new file outside `git diff`); command and failing output only |
| #37814 | Filter candidate scopes are derived only from git remotes, excluding standalone tracker bindings. | Fixed by the authors | [6f3dca4](https://github.com/pingdotgg/t3code/commit/6f3dca40fc4) | [37814-14](37814-14/fix.md) |  |
| #37814 | Successful continuation retries do not clear previously retained scope errors. | Test fails on the reviewed commit |  | [run.txt](37814-15/run.txt) | test file not saved (new file outside `git diff`); command and failing output only |
| #37814 | Continuation error merging uses project identity and overwrites errors from other scopes. | Test fails on the reviewed commit |  | [test.diff](37814-16/test.diff), [run.txt](37814-16/run.txt) |  |
| #37814 | Linear team discovery does not paginate beyond the first 250 teams. | Test fails on the reviewed commit |  | [test.diff](37814-18/test.diff), [run.txt](37814-18/run.txt) |  |
| #37814 | Linear identifier search ignores the supplied team prefix. | Test fails on the reviewed commit |  | [test.diff](37814-19/test.diff), [run.txt](37814-19/run.txt) |  |
| #37814 | An explicit assignee filter overwrites the assigned-to-me constraint. | Test fails on the reviewed commit |  | [test.diff](37814-20/test.diff), [run.txt](37814-20/run.txt) |  |
| #37814 | Linear issue reads do not validate that the issue belongs to the requested team scope. | Test fails on the reviewed commit |  | [test.diff](37814-21/test.diff), [run.txt](37814-21/run.txt) |  |
| #37814 | Linear comment reactions do not verify that the comment belongs to the authorized issue. | Test fails on the reviewed commit |  | [test.diff](37814-22/test.diff), [run.txt](37814-22/run.txt) |  |
