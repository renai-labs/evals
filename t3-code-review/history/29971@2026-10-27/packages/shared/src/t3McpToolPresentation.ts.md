# packages/shared/src/t3McpToolPresentation.ts

This note comes from main before 2026-10-27. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-10-24. Working holds only background work the agent waits on. Tests: "holds only the background tasks the agent marks awaited, until they end", "keeps settled live work until its awaited monitor finishes", "keeps settled work held open by an awaited monitor", "keeps a settled run waiting on each visible watch, as an awaited monitor".
- 2026-10-19. #15464 (MCP agents respond to approvals).
- 2026-10-19. Unwatch, review guide, and task cancel labels read as plain sentences. Tests: "distinguishes an interrupted unwatch from a completed unwatch", "describes starting review-guide writing in rows and groups without outcomes", "describes delegated-task cancellation as an ongoing action then a request".

Past bot comments:
- Lines changed later. Medium. Successful `t3_workflow_stop` calls are displayed as `Stopped a workflow` before the coordinator receives its later `stopped` notification, so the activity row reports an outcome that has not happened yet. Reply: Completed activity now says Requested a stop for a workflow.
