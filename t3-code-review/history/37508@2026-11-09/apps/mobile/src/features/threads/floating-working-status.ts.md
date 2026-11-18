# apps/mobile/src/features/threads/floating-working-status.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-10-29. Stop always completes, and an agent that ignores it can be force stopped. Tests: "lets a caller abandon Stop while hard teardown stalls, and finishes the teardown", "ProviderSessionManagerV2 gives up on a provider that never confirms a Stop", "Force stop refuses once a newer run has started, before killing anything", "an unanswered Stop is flagged until Force stop ends the run with its own reason".
- 2026-10-21. Expose background work and thread status actions. Tests: "dismisses a wake at its timestamp without hiding a later wake".
- 2026-10-09. Surface pending subagent questions on parents.
- 2026-10-03. A dev server left running no longer shows the waiting bolt.
- 2026-09-15. Block incompatible server connections. Tests: "accepts the current protocol and announces it without disturbing socket credentials", "treats missing metadata as protocol 1", "blocks a different protocol before connecting", "labels a blocked protocol as unsupported".
- 2026-09-06. Show connection status in the floating pill instead of a second one. Tests: "yields the pill to sync and working state once connected", "names the environment it is retrying, and says so only after a failure", "reports why the environment is unreachable", "falls back to a generic name when the environment has no label".

Past bot comments:
- Lines not changed. Minor. Make the unsupported status non-actionable.
