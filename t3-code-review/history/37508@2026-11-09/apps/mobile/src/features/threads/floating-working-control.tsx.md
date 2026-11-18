# apps/mobile/src/features/threads/floating-working-control.tsx

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-11-07. Keep settled status pills readable.
- 2026-11-01. Keep reduced-motion views visible and aligned.
- 2026-10-29. Stop always completes, and an agent that ignores it can be force stopped. Tests: "lets a caller abandon Stop while hard teardown stalls, and finishes the teardown", "ProviderSessionManagerV2 gives up on a provider that never confirms a Stop", "Force stop refuses once a newer run has started, before killing anything", "an unanswered Stop is flagged until Force stop ends the run with its own reason".
- 2026-10-27. Queued messages get a simpler Send now row, no reordering. Tests: "sorts queued messages and gates promotion from capabilities".
- 2026-10-24. Center floating status actions.
- 2026-10-21. Expose background work and thread status actions. Tests: "dismisses a wake at its timestamp without hiding a later wake".

Past bot comments:
- Lines changed later. Medium. When an extension status is shown alongside agents or queued messages in light mode, those controls become nearly unreadable against the black capsule.
