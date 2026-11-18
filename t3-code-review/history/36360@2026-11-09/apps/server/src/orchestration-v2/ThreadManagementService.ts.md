# apps/server/src/orchestration-v2/ThreadManagementService.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-11-08. Unloaded thread links show their title and project icon. Tests: "uses confirmed matches instead of provisional titles when resolving legacy links".
- 2026-11-05. Wait for automatic follow-ups before settling threads.
- 2026-11-05. Deleted forks no longer remain in Lineage. Tests: "hides a deleted fork and keeps unloaded and archived forks with their current titles", "re-checks thread titles when one of their threads leaves the shell".
- 2026-10-30. Gate prepared provider starts. Tests: "rejects a preparation retry after the project disables its provider", "does not release a prepared run after the project disables its provider".
- 2026-10-29. Stop always completes, and an agent that ignores it can be force stopped. Tests: "lets a caller abandon Stop while hard teardown stalls, and finishes the teardown", "ProviderSessionManagerV2 gives up on a provider that never confirms a Stop", "Force stop refuses once a newer run has started, before killing anything", "an unanswered Stop is flagged until Force stop ends the run with its own reason".
- 2026-10-28. Load long thread history in bounded pages. Tests: "defers completed work above 150 items and keeps conversation and persistent rows", "replaces only the updated visible item and retains its deferred work cursor", "loads a long unwrapped turn through its user message and resumes failed pages", "loads deferred work on demand and resumes a failed page".

Past bot comments:
- Lines changed later. Minor. Handle previously rejected settle commands. Reply: Confirmed against the rejected-command receipt path.
- Lines changed later. Minor. Queue fresh-context sends before validating steer/restart.
- Lines changed later. High. Force-stopping this thread can close a provider session another thread has started using, interrupting that thread's work. Reply: Valid, fixed (now in 57586736ce).
