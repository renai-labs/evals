# apps/mobile/src/lib/composerContextClipboard.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-11-02. Drafts on threads with colons in their ids upload attachments early. Tests: "uploads draft attachments for threads whose ids contain colons", "does not upload a disconnected colon environment".
- 2026-10-19. Don't send or paste attached threads a machine can't read. Tests: "pastes local threads, text context and files at the cap after excluding foreign threads", "reports foreign threads and failed files together while keeping the rest of a paste", "preserves both machines".
