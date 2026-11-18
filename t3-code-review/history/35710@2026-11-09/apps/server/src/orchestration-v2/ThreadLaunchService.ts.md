# apps/server/src/orchestration-v2/ThreadLaunchService.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-11-03. Cancelling worktree setup no longer leaves its new branch behind.
- 2026-10-28. Delivered messages no longer reappear at the bottom of long threads. Tests: "stops showing an acknowledged message once the thread catches up, even when the feed hides it", "drops caught-up acknowledged rows at the next delivery without subscribing to the thread".
- 2026-10-24. Analytics stop counting reconnects, retries, and dev servers. Tests: "reports one concurrent same-command launch as new and the rest as resumed", "leaves thread launches to client.thread.started", "tells watching a pull request apart from unwatching it", "reads RPC variants from enums, never from paths or text".
- 2026-10-19. New worktrees fetch their base branch's own remote. Tests: "labels a remote worktree base with a remote marker", "generates PR content from the created worktree", "uses the fetched commit and remote PR base for an explicit local alias", "maps a remote base fetch failure to operation_failed".
- 2026-10-19. Scheduled tasks for No project launch in a scratch folder. Tests: "launches a worktree request for Scratch at the root, in its own folder", "stores a Scratch scheduled task at the root and keeps worktrees elsewhere", "runs a Scratch scheduled task saved with a worktree in its own folder".
- 2026-10-18. Stop the branch rename before cancelling worktree setup. Tests: "stops an in-flight branch rename when tracked setup is cancelled".

Past bot comments:
- Lines not changed. Major. Track the branch before checkout can be cancelled. Reply: This case is already handled on `main`. #28373 merged at 02:30Z.
