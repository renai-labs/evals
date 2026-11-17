# packages/client-runtime/src/work-log/presentation.ts

This note comes from main before 2026-10-27. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-10-24. Working holds only background work the agent waits on. Tests: "holds only the background tasks the agent marks awaited, until they end", "keeps settled live work until its awaited monitor finishes", "keeps settled work held open by an awaited monitor", "keeps a settled run waiting on each visible watch, as an awaited monitor".
- 2026-10-24. Change requests use their host's own term. Tests: "names the change request with its host", "names the change request with its host", "points a withheld merge request diff at the merge request", "describes the change request with its host".
- 2026-10-20. Settle compaction items when turns end.
- 2026-10-19. Show automatic compaction while it runs. Tests: "shows automatic compaction before its boundary and completes the same item".
- 2026-10-18. Show a real arrow in the context compacted divider.
- 2026-10-12. Show computer-use action titles and align app icons. Tests: "keeps a failed Sky MCP call in Computer Use when its error has no metadata", "recovers the failed Sky call stored as a generic js integration", "names Computer Use once when native-app and fallback sources share its label", "recovers computer-use presentation for retained calls without result metadata".

Past bot comments:
- Lines not changed. Minor. Use the deduplicated count for the integration noun. Reply: Confirmed this edge case with a regression test: two integration source keys named Foo produced "Used Foo integrations and ran 1 command" before the fix.
- Lines changed later. Minor. Accept CRLF after a bold-only opening line. Reply: The heading pattern now accepts `\r\n` after the bold line, and a CRLF case is in `presentation.test.ts`.
- Lines not changed. Medium. `liveThoughtLine` truncates reasoning such as `I should inspect e.g. the adapter before changing it.` to `I should inspect e.g.`, so the live row drops the actual finding and action. Reply: Not changing this.
