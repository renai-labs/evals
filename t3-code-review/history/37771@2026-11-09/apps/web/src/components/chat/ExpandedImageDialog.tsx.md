# apps/web/src/components/chat/ExpandedImageDialog.tsx

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-11-02. Hide image action tooltip in expanded viewer.
- 2026-11-01. Expanded SVG diagrams fill the image viewer.
- 2026-10-25. Escape and copy work in chat media and markdown widgets, which attach through ref callbacks. Tests: "Escape closes a popup opened inside the dialog before the dialog", "reports leaving full screen when it unmounts while expanded", "copies a code block through the execCommand fallback", "copies a table through the execCommand fallback".
- 2026-10-18. Render stored HEIC attachments. Tests: "keeps MIME type for stored images without a filename extension", "leaves PNG errors to the caller without fetching or converting", "reports failed HEIC conversion through the existing error handler", "discards an old decode when navigating to a different source".
- 2026-10-18. Image viewer close button stays clear of the window controls.
- 2026-10-10. Media preview centers its content and pins the close button.

Past bot comments:
- Lines changed later. Minor. Classify decoded filenames as literal filenames.
- Lines not changed. Minor. Revoke only host-owned video URLs. Reply: Fixed: preview items now carry `ownsSrc`, set only where `buildExpandedImagePreview` calls `URL.createObjectURL`, and the host revokes only those.
- Lines not changed. Minor. Reserve the navigation width in the caption row. Reply: Below `sm`, the caption row now has `px-10`.
