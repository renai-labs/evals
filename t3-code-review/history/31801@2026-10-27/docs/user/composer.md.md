# docs/user/composer.md

This note comes from main before 2026-10-27. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-10-26. Goals stop the running turn, clear while working, no echoes. Tests: "keeps the CLI", "pauses a goal Codex does not continue before its run settles", "stops a turn Codex starts while the expiry pause is in flight", "settles the run when Codex never answers the expiry pause".
- 2026-10-19. Edit from here warns that "Revert files too" also undoes your own edits.
- 2026-10-18. A message you send resumes a held queue, and mobile can resume one. Tests: "a message the user sends after Stop releases the held queue; an agent".
- 2026-10-18. Honor the send shortcut for follow-up actions. Tests: "honors the send preference with an existing install".
- 2026-10-14. Read dropped threads across environments. Tests: "exports full history with size, scope, and missing-thread checks", "rejects the next drop before loading when the draft takes the final slot", "rejects a repeated drop until the reserved slot is released", "keeps the second drop".
- 2026-10-14. # suggestions include pull requests linked to the thread. Tests: "offers a linked pull request from another repository above the project", "keeps one row for a linked pull request the project listing already has", "skips links that are not synced yet or were dismissed".

Past bot comments:
- Lines changed later. Minor. Correct the description of subagent results after Stop. Reply: Right: a Stop disposes the completion deliveries of the tasks it stops.
- Lines changed later. Minor. Name the mobile resume control accurately. Reply: the docs name Resume on web and desktop and Resume queue on mobile.
