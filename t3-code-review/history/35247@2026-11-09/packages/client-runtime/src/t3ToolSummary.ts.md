# packages/client-runtime/src/t3ToolSummary.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-10-24. Working holds only background work the agent waits on. Tests: "holds only the background tasks the agent marks awaited, until they end", "keeps settled live work until its awaited monitor finishes", "keeps settled work held open by an awaited monitor", "keeps a settled run waiting on each visible watch, as an awaited monitor".
- 2026-10-19. #15464 (MCP agents respond to approvals).
- 2026-10-20. Show Waiting when a turn waits on another thread. Tests: "presents decoded thread waits as Waiting while preserving requests and older servers", "shows an active thread wait without a pulse and resumes Working when it ends".
- 2026-10-19. Unwatch, review guide, and task cancel labels read as plain sentences. Tests: "distinguishes an interrupted unwatch from a completed unwatch", "describes starting review-guide writing in rows and groups without outcomes", "describes delegated-task cancellation as an ongoing action then a request".

Past bot comments:
- Lines changed later. Minor. Count linked pull requests from the result. Reply: the result carries `linkedCount` (unique valid PRs), the wire compaction keeps it, and the label counts it.
- Lines not changed. Minor. Check `wasLinked` before counting a legacy unlink. Reply: Not changing this.
- Lines changed later. Medium. When `write-pr-guides` returns only guides with `outcome: "failed"`, this branch reports `Started review guides 1 time` and `failedCount` stays `0`, even though no guide started. Reply: the summary reads the per-guide outcomes.
