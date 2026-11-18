# docs/user/thread-sidebar.md

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-11-08. Boring sidebar threads drag onto the composer again.
- 2026-11-07. Side chats start with the parent's permission mode and reasoning level.
- 2026-11-05. Allow snoozing pending input requests. Tests: "offers snooze for a presented input request and moves it onto the snoozed shelf", "lists the thread in the active block instead of the settled shelf", "keeps a snooze when a live question is cancelled or an approval is answered", "defers existing input while new questions and approvals wake the thread".
- 2026-11-05. Side chats inherit parent permissions by default. Tests: "marks only requested forks as side chats and inherits parent permissions".
- 2026-11-03. Open project picker from boring sidebar's header.
- 2026-11-01. Resume continues a usage-limited thread before its queue. Tests: "continues the limited run before resuming its held queue", "does not resume the queue when the continuation fails", "only continues the run when nothing is queued", "saves changed modes to the thread before continuing".
