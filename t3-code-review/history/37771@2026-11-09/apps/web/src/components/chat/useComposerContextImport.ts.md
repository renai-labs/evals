# apps/web/src/components/chat/useComposerContextImport.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-10-30. Keep deleted clipboard attachments out of the draft.
- 2026-10-26. Searches and refreshes no longer wait on an unreachable environment. Tests: "reads a folder that failed while unreachable again once a new session is up", "changes the session generation only when a new session comes up", "changes when a replaced supervisor", "a refresh started on a new session generation answers from that session".
- 2026-10-23. Pasted images show their upload tile instantly. Tests: "gives the compressed file its source".

Past bot comments:
- Lines not changed. Minor. Synchronize pending-question answers before checking attachment references.
- Lines not changed. Major. Skip the prompt-reference check for question attachments.
