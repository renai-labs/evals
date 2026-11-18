# Unattended completion releases worktree-protection holds while worktree setup remains unresolved.

opencode: `apps/server/src/orchestration-v2/Orchestrator.ts:2247` releaseUnattendedHolds clears worktree-protection holds while the worktree is still missing

Fixed by the t3code authors in [06a20aa7fb](https://github.com/pingdotgg/t3code/commit/06a20aa7fb) (same pull request).

releaseUnattendedHolds adds `|| worktreeSetupPending(projection)` to its early-return condition; the helper checks `projection.thread.worktreePath === null` and any failed/interrupted run with `run.workspacePreparation?.type === "worktree"`. This preserves the worktree-protection holds after an unattended run completes, preventing the protected queued runs from starting in the project checkout.
