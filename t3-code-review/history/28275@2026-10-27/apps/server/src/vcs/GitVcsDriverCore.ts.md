# apps/server/src/vcs/GitVcsDriverCore.ts

This note comes from main before 2026-10-27. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-10-26. A thread whose worktree was deleted recovers on the next message.
- 2026-10-21. Pushes the remote refuses say why instead of a generic failure. Tests: "leaves a rejected fetch unclassified", "reads a hook-declined push from git".
- 2026-10-21. Removing a worktree on Windows no longer deletes what its junctions point to. Tests: "force-removes a worktree without deleting what its junctions point to", "keeps the junctions of a worktree that git refuses to remove".
- 2026-10-21. Avoid expensive diff minimization in status refreshes. Tests: "reads Changes totals without minimizing and keeps review diffs minimal".
- 2026-10-19. #15464 (MCP agents respond to approvals).
- 2026-10-19. New threads reuse the worktree that already holds a branch instead of failing checkout. Tests: "switches to a free branch and clears its historical worktree path", "reuses an occupied picker worktree when the project root is a symlink", "resolves historical branch metadata to its worktree beyond a long query", "resolves a non-origin remote to the right worktree when the remote name contains slashes".

Past bot comments:
- Lines changed later. Major. Do not add spans around already traced Git operations.
- Lines changed later. `readBranchBase` is a new, reusable Git I/O operation but returns an Effect from an untraced arrow.
- Lines changed later. The two new ref-fetch service operations use bare span names.
