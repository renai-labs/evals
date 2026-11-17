# apps/server/src/orchestration-v2/RestartContinuation.ts

This note comes from main before 2026-10-27. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-10-19. Limit restart loops within a five-minute window. Tests: "stops rapid restart loops but allows repeated restarts after normal work".
- 2026-10-17. Wake threads whose subagents' background work a restart cut. Tests: "wakes the run whose subagent lost its shell, past a wake cut before it started", "wakes a settled run whose native subagent ran on its own provider thread", "names a lost subagent by the id the agent resumes it with", "wakes a run whose subagent".
- 2026-10-16. Queue follow-ups sent while a thread compacts. Tests: "queues with or without the modifier while steering is unavailable".
- 2026-10-14. Update all no longer runs agents twice or loses background work. Tests: "records the version an install hands to the installer", "flags an install that did not apply and keeps the flag through checks", "does not flag an install that applied", "does not install again a version that did not apply on this machine".
- 2026-10-11. Cap automatic thread continuations and turn them on by default. Tests: "stops continuing after three automatic restart continuations in a row", "does not wake a snoozed or settled thread, but continues once a snooze elapsed", "does not continue a run waiting on a secret the restart closed".
- 2026-10-09. Restart continuations show as a T3 Code notice, not another agent's message. Tests: "expands a T3 Code notice to the prompt the agent got", "shows a continuation as a T3 Code notice whose detail is the prompt", "attributes older server-sent restart continuations to T3 Code, not another agent".
