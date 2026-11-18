# apps/server/src/orchestration-v2/ProviderSessionManager.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-11-08. Refresh linking tools in existing agent sessions.
- 2026-11-05. Prepare restart continuations faster on shutdown. Tests: "prepares independent continuations together and waits for durable writes", "skips restart discovery when no project enables continuation".
- 2026-11-02. Delegated children keep replies after their parent settles.
- 2026-10-29. Stop always completes, and an agent that ignores it can be force stopped. Tests: "lets a caller abandon Stop while hard teardown stalls, and finishes the teardown", "ProviderSessionManagerV2 gives up on a provider that never confirms a Stop", "Force stop refuses once a newer run has started, before killing anything", "an unanswered Stop is flagged until Force stop ends the run with its own reason".
- 2026-10-29. Show readable provider runtime failure banners.
- 2026-10-27. Agent questions stay answerable after a server restart. Tests: "serializes a recovered child answer with its parent and tracks the follow-up".

Past bot comments:
- Lines changed later. High. If `getSettings` fails during the first native load, the thread's linked-environment state is never recorded, so later setting changes cannot trigger a reload and the provider keeps the stale catalog.
- Lines not changed. Minor. Stale `linkedEnvironmentsByThread` record can survive a provider-thread error.
- Lines not changed. Minor. Keep Pi extension status updates as activity signals. Reply: The proposed classification would restore the idle-session leak this PR fixes.
