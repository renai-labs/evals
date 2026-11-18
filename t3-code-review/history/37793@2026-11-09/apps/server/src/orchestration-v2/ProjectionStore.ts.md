# apps/server/src/orchestration-v2/ProjectionStore.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-11-08. Unloaded thread links show their title and project icon. Tests: "uses confirmed matches instead of provisional titles when resolving legacy links".
- 2026-11-05. Prepare restart continuations faster on shutdown. Tests: "prepares independent continuations together and waits for durable writes", "skips restart discovery when no project enables continuation".
- 2026-11-06. Usage-limit auto-resume no longer arms subagents of archived or deleted parents. Tests: "does not freshly arm limit recovery for a subagent of a put-away parent".
- 2026-11-05. Allow snoozing pending input requests. Tests: "offers snooze for a presented input request and moves it onto the snoozed shelf", "lists the thread in the active block instead of the settled shelf", "keeps a snooze when a live question is cancelled or an approval is answered", "defers existing input while new questions and approvals wake the thread".
- 2026-11-05. Deleted forks no longer remain in Lineage. Tests: "hides a deleted fork and keeps unloaded and archived forks with their current titles", "re-checks thread titles when one of their threads leaves the shell".
- 2026-11-05. Keep older pending questions answerable. Tests: "SQL snapshot windows keep cards for requests still pending".

Past bot comments:
- Lines not changed. Minor. Use a correlated owner lookup for the three point reads. Reply: Checked against a real 14 GB `statev2.sqlite` opened read-only.
- Lines not changed. Minor. Keep all child JSON predicates inside the `json_valid` CASE. Reply: Verified against the current query and the installed Electron 44.10.0 / SQLite 3.53.4 runtime.
