# apps/server/src/orchestration-v2/Orchestrator.ts

This note comes from main before 2026-10-27. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-10-26. Goals stop the running turn, clear while working, no echoes. Tests: "keeps the CLI", "pauses a goal Codex does not continue before its run settles", "stops a turn Codex starts while the expiry pause is in flight", "settles the run when Codex never answers the expiry pause".
- 2026-10-25. Ended roots no longer leave provider turns running. Tests: "startup ends the provider turn of a native child root it cancels".
- 2026-10-25. Restore files reverted by 5f1f604. Tests: "resolveWsl carries the kill switch and resource attributes into the distro", "dispatch records the command outcome and its duration", "records the outcome and duration of a committed project command", "reports a deleted worktree".
- 2026-10-25. Orchestrator records command count and duration again. Tests: "dispatch records the command outcome and its duration", "records the outcome and duration of a committed project command".
- 2026-10-25. Shorten delegated follow-up comment.
- 2026-10-25. Notify parents after delegated background runs. Tests: "delivers the run a background command".

Past bot comments:
- Lines changed later. Minor. Instrument the direct `autoArmLimitRecovery` dispatch.
- Lines not changed. Minor. Closing an already-closed share is recorded as a rejected command. Reply: `thread.guest-share.close` is in the no-event allowlist, so a second Stop sharing, or one after the share already ended, records an accepted receipt.
- Lines not changed. Minor. Data Integrity & Integration. Reply: Not changing this; the guest's files already reach the turn.
