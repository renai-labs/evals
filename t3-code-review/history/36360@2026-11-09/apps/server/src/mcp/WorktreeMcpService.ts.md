# apps/server/src/mcp/WorktreeMcpService.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-11-03. T3_worktree_list lists refs after storage cleanup removes a thread's worktree. Tests: "lists refs from the thread", "fails instead of falling back when the worktree cannot be checked".
- 2026-11-03. Worktree handoff follows the project's start-from-origin setting. Tests: "defaults startFromOrigin to the project".
- 2026-10-19. #15464 (MCP agents respond to approvals).
- 2026-10-19. New worktrees fetch their base branch's own remote. Tests: "labels a remote worktree base with a remote marker", "generates PR content from the created worktree", "uses the fetched commit and remote PR base for an explicit local alias", "maps a remote base fetch failure to operation_failed".
