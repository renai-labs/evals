# apps/server/src/cli/server.ts

This note comes from main before 2026-10-27. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-10-21. A desktop backend whose launcher died shuts down cleanly instead of crashing.
- 2026-10-18. Desktop backend now exits when its launcher dies. Tests: "completes when the parent changes, including to a subreaper", "notices a launcher that was already gone when the watch began", "does not watch a backend that already starts under init", "does not watch on Windows, where the original parent id outlives the parent".
- 2026-10-04. Reject accidental server launches. Tests: "rejects unknown command words without creating a home or project", "shows help without creating state", "refuses manual startup over a live server before creating directories", "keeps stale records and supervised startup out of the manual launch preflight".

Past bot comments:
- Lines changed later. Major. Keep startup validation in a service, not the CLI layer. Reply: keeping these checks in cli startup for this scoped fix. the directory rule disambiguates root-command syntax; it is deliberately not a server capability exposed through ws, mcp, or scheduled tasks. t...
- Lines changed later. Medium. `runDefaultServerCommand` treats any existing path as a valid project, so `t3 README.md` proceeds to `resolveServerConfig` and fails while trying to create a directory instead of returning `UnknownServerCommandError`. Reply: bare existing paths must now be directories. reproduced the filesystem error with `t3 package.json`; it now returns the unknown-command diagnostic without creating a home. extended the existing regres...
- Lines changed later. Medium. `C:my-project` is rejected as an unknown command when the target does not exist, so Windows drive-relative project paths cannot be created. Reply: drive-prefixed paths are now explicit, including `C:new-project`. added it to the existing cli regression coverage and exercised the real entry point to confirm it reaches the live-server preflight ra...
