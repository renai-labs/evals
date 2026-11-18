# apps/web/src/components/chat/TimelineUserMessageRow.tsx

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-11-01. Hebrew and Arabic read right to left in questions, citations, attachments and diff comments. Tests: "reads a mostly Hebrew question set right to left", "keeps one direction for the whole set when a single question is Hebrew", "leaves markdown without prose letters to its surroundings".
- 2026-10-31. Back-to-back messages stack tight with joined corners.
- 2026-10-30. Back-to-back messages from you stack as one burst with a single steer label. Tests: "stacks back-to-back steers as one burst with a single steer label".
- 2026-10-30. Image-only messages show the image, not the placeholder prompt. Tests: "hides the prompt that stands in for an attachment-only message", "excludes the hidden prompt of an attachment-only message".
- 2026-10-29. Edit from here uses a pencil icon.
- 2026-10-28. Prevent image thumbnails from warping during repaints.

Past bot comments:
- Lines changed later. Minor. Keep floating actions inside the chat pane. Reply: The floating row is capped at `20cqw - 0.5rem`, which is exactly the space a max-width (80%) bubble leaves inside the lane, and it wraps when the content is wider.
- Lines changed later. Minor. Prevent wrapped actions from overlapping the preceding message.
- Lines not changed. Minor. Keep grouped messages tightly spaced in narrow panes. Reply: Intentional.
