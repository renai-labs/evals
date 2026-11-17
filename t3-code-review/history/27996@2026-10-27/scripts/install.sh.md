# scripts/install.sh

This note comes from main before 2026-10-27. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-10-25. Restore files reverted by 5f1f604. Tests: "resolveWsl carries the kill switch and resource attributes into the distro", "dispatch records the command outcome and its duration", "records the outcome and duration of a committed project command", "reports a deleted worktree".
- 2026-10-25. Stable installs no longer fail behind a page of nightlies.
- 2026-10-20. Updates no longer keep every old runtime on disk. Tests: "removes only completed runtimes nothing references", "matches a Windows shim whatever its casing".

Past bot comments:
- Lines changed later. Minor. Clean up the release index when a page fetch fails. Reply: Not changed here.
