# apps/server/src/provider/ClaudeProvider.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-10-30. Recognize a Claude proxy set in Claude's settings.json.
- 2026-10-30. Keep model upgrade notices when signed out. Tests: "tells a logged-out CLI which models need a Claude Code update".
- 2026-10-30. Claude accounts show the new Max and Ultra plan names.
- 2026-10-25. Restore files reverted by 5f1f604. Tests: "resolveWsl carries the kill switch and resource attributes into the distro", "dispatch records the command outcome and its duration", "records the outcome and duration of a committed project command", "reports a deleted worktree".
- 2026-10-19. Older probes no longer overwrite live usage limits. Tests: "keeps live usage through a refresh of cached Claude capabilities", "uses read order for windows while taking metadata from the successful probe".
- 2026-10-19. Custom Claude endpoint no longer reads as logged out.

Past bot comments:
- Lines changed later. Minor. Include the machine probe’s project and local settings in the grace calculation. Reply: Not changing this.
- Lines changed later. Minor. Invalidate the Claude capabilities cache during normal provider refresh. Reply: Not changing this here: it alters refresh semantics for every provider in provider-core.
- Lines not changed. Minor. Do not scan `stateDir` as the session cwd.
