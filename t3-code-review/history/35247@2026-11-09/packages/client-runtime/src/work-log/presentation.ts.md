# packages/client-runtime/src/work-log/presentation.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-10-30. Commands that exit 0 no longer show as failed.
- 2026-10-24. Working holds only background work the agent waits on. Tests: "holds only the background tasks the agent marks awaited, until they end", "keeps settled live work until its awaited monitor finishes", "keeps settled work held open by an awaited monitor", "keeps a settled run waiting on each visible watch, as an awaited monitor".
- 2026-10-24. Change requests use their host's own term. Tests: "names the change request with its host", "names the change request with its host", "points a withheld merge request diff at the merge request", "describes the change request with its host".
- 2026-10-20. Settle compaction items when turns end.
- 2026-10-19. Show automatic compaction while it runs. Tests: "shows automatic compaction before its boundary and completes the same item".
- 2026-10-18. Show a real arrow in the context compacted divider.
