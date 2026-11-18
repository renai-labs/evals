# packages/shared/src/t3McpToolPresentation.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-10-24. Working holds only background work the agent waits on. Tests: "holds only the background tasks the agent marks awaited, until they end", "keeps settled live work until its awaited monitor finishes", "keeps settled work held open by an awaited monitor", "keeps a settled run waiting on each visible watch, as an awaited monitor".
- 2026-10-19. #15464 (MCP agents respond to approvals).
- 2026-10-19. Unwatch, review guide, and task cancel labels read as plain sentences. Tests: "distinguishes an interrupted unwatch from a completed unwatch", "describes starting review-guide writing in rows and groups without outcomes", "describes delegated-task cancellation as an ongoing action then a request".

Past bot comments:
- Lines not changed. Minor. Cap the length of keys stored in the tool-name cache. Reply: labels over 256 characters are parsed without being cached, so the map holds at most 10,000 short keys.
- Lines not changed. Minor. Parse serialized tool input before resolving its action.
