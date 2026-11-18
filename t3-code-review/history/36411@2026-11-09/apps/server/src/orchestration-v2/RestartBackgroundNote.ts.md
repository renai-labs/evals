# apps/server/src/orchestration-v2/RestartBackgroundNote.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-11-03. Restart notes no longer split an emoji in a long background task label.
- 2026-10-30. Restart continuations retry failed starts and respect a parent's stop. Tests: "backs off twice from a continuation the provider never took, then lets it fail", "continues again after a continuation fails before its prompt".
- 2026-10-24. Working holds only background work the agent waits on. Tests: "holds only the background tasks the agent marks awaited, until they end", "keeps settled live work until its awaited monitor finishes", "keeps settled work held open by an awaited monitor", "keeps a settled run waiting on each visible watch, as an awaited monitor".
- 2026-10-24. Grok monitors show as monitors in background work.
- 2026-10-17. Wake threads whose subagents' background work a restart cut. Tests: "wakes the run whose subagent lost its shell, past a wake cut before it started", "wakes a settled run whose native subagent ran on its own provider thread", "names a lost subagent by the id the agent resumes it with", "wakes a run whose subagent".
- 2026-10-14. Update all no longer runs agents twice or loses background work. Tests: "records the version an install hands to the installer", "flags an install that did not apply and keeps the flag through checks", "does not flag an install that applied", "does not install again a version that did not apply on this machine".

Past bot comments:
- Lines not changed. Minor. Handle a lone low surrogate at the truncation boundary.
- Lines not changed. Major. Preserve precedence when a user stops an unstarted run. Reply: This one doesn't apply.
- Lines changed later. Major. Stop note traversal when any attempt of the run delivered the note. Reply: note traversal now recognizes completed turns from earlier attempts of the same run, and later ordinary prompts use those attempts too. continuation recovery explicitly reads attempt ownership. the re...
