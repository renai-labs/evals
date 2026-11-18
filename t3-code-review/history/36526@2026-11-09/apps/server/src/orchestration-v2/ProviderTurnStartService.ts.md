# apps/server/src/orchestration-v2/ProviderTurnStartService.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-11-05. Side chats inherit parent permissions by default. Tests: "marks only requested forks as side chats and inherits parent permissions".
- 2026-11-03. Codex threads open in another client are no longer silently replaced. Tests: "reports a thread another Codex client is writing to as in use", "explains a native thread another client is writing to".
- 2026-11-03. Native forks after an undo no longer copy later turns.
- 2026-11-01. Token telemetry counts each request once and only confirmed models. Tests: "leaves models unknown when a step ends without a seen start", "measures Claude ledger growth only from a known, nondecreasing baseline", "keeps a request partial when its start, a steered segment, or a counter is missing", "confirms only the models a provider reported".
- 2026-10-31. Deleted worktree threads recover from a detached checkout.
- 2026-10-29. Antigravity stops retrying session startup while signed out.

Past bot comments:
- Lines not changed. Major. Data Integrity & Integration. Reply: I checked each adapter's rollback against these two points.
- Lines changed later. High. The side-chat digest is permanently lost when its first run fails before provider acceptance or is a Codex/Claude `/goal` turn: this lookup only selects handoffs targeting the current run, and the normal carry-forward excludes side-chat handoffs, while the goal path sends only `userText`. Reply: The side chat context now uses the same carry-forward rule as other handoffs.
- Lines not changed. Minor. The resumed-thread fit check leaves out the missed-run retry handoff. Reply: The fit probe and delivery now reuse the same prepared retry handoff.
