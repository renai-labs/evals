# apps/web/src/components/chat/ExpandedImagePreview.tsx

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-10-18. Render stored HEIC attachments. Tests: "keeps MIME type for stored images without a filename extension", "leaves PNG errors to the caller without fetching or converting", "reports failed HEIC conversion through the existing error handler", "discards an old decode when navigating to a different source".
- 2026-09-01. Preview host files and stream videos across clients. Tests: "treats protocol-relative media as an external URL, not a filesystem path", "separates encoded filename characters from a video playback fragment", "decodes remote filenames once without changing the authored URL", "provides extensionless image actions only for image embeds".

Past bot comments:
- Lines changed later. High. Protocol-relative media URLs such as `//cdn.example.com/clip.mp4` omit `originalUrl`, so the expanded viewer cannot offer `Open original` when decoding fails. Reply: External host validation now accepts protocol-relative URLs while preserving the exact authored src and original destination.
- Lines changed later. Revoking the object URL on the next macrotask can abort the save before the browser has opened the stream, and this path carries the largest payloads in the app (a whole video buffered into a blob). Reply: Video download blob URLs now stay alive for 30 seconds, matching the existing safe download pattern for browsers that open the stream asynchronously.

Past author replies to reviewers:
- Reviewer: ### Protocol-relative media breaks in Electron Medium Severity Direct protocol-relative media keeps its authored `//` URL as the playback `src`. Author: Inline images/videos and expanded media now share the same protocol-relative URL normalization as the fallback browser link: HTTP pages keep HTTP, while HTTPS and desktop app schemes use HTTPS.
