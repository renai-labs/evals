# packages/shared/package.json

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-11-05. A big server config on a slow link no longer drops the connection in a loop. Tests: "connects while a large config snapshot downloads at 4000 bytes per second".
- 2026-11-05. Save pull request description checkbox changes. Tests: "keeps an unsaved description when collapsed and reopened, and after a failed save", "ticks a description checkbox placed after an attachment and edits from the ticked body", "leaves description checkboxes read-only without the right to edit it", "hides readings taken during the saves and ends at the first one after them".
- 2026-11-01. Hebrew and Arabic read right to left in questions, citations, attachments and diff comments. Tests: "reads a mostly Hebrew question set right to left", "keeps one direction for the whole set when a single question is Hebrew", "leaves markdown without prose letters to its surroundings".
- 2026-10-30. Codex generated images show in chat, including on Android with a Windows host. Tests: "keeps ingesting until queued background work clears after the probe goes idle".
- 2026-10-27. Windows paths in messages keep their backslashes. Tests: "keeps backslashes in drive paths in mobile Markdown prose".
- 2026-10-27. Markdown previews no longer show YAML frontmatter as a giant heading. Tests: "blanks leading frontmatter without moving later offsets", "handles a byte order mark, CR line endings, and a ... closing fence", "leaves unterminated or non-leading fences alone".
