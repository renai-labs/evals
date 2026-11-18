# apps/server/src/mcp/OrchestratorMcpService.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-11-08. Wake idle parents for late delegated results. Tests: "a late unobserved read wakes a pending result without restarting".
- 2026-11-03. Orchestrator_capabilities no longer offers providers the project turned off.
- 2026-11-03. Create_threads titles no longer end in a broken character.
- 2026-11-01. T3_thread_read pages no longer split an emoji in half. Tests: "readThread pages cut-off text without splitting an emoji across pages".
- 2026-11-01. Delegate_task accepts the inherited options orchestrator_capabilities reports. Tests: "accepts the inherited options it reports back as a delegate target".
- 2026-11-01. Scheduled tasks start from the default branch, not always main. Tests: "starts from the project", "follows the default branch when a task is unbound from its thread".

Past bot comments:
- Lines changed later. High. A request with `effort: "ultracode"` and `ultracode: "false"` is accepted and runs with Ultracode enabled, instead of rejecting the malformed toggle. Reply: Valid.
- Lines changed later. Minor. Normalize inherited legacy options before merging an effort override. Reply: Valid.
- Lines changed later. Major. Keep the one-thread destination when turning off fresh sessions. Reply: with no thread yet, an update now picks new_thread only when it unbinds (bindToCurrentThread: false) or the task already was new_thread; turning off freshSession on a one-thread task keeps it in one t...
