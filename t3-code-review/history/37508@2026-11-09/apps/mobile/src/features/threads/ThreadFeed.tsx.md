# apps/mobile/src/features/threads/ThreadFeed.tsx

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-11-03. Smoother Settings and composer transitions on wide Android.
- 2026-11-02. Keep the conversation steady during layout changes.
- 2026-11-01. Sent messages rise into place instead of dropping in.
- 2026-11-01. Chat folds stay closed until tapped, as on web and desktop. Tests: "splits a top-level fold into its summary and hidden body", "keeps nested folds in the body and honours the open attribute", "leaves folds in code and inline tags as markdown", "ignores a closing tag inside a code example in the fold".
- 2026-10-31. Give Android reply actions 48dp touch targets.
- 2026-10-30. Image-only messages show the image, not the placeholder prompt. Tests: "hides the prompt that stands in for an attachment-only message", "excludes the hidden prompt of an attachment-only message".

Past bot comments:
- Lines changed later. Minor. Do not supply the settled feed width while the sidebar is moving.
- Lines not changed. Medium. On wide Android, the feed jumps to `settledPaneWidth` during keyboard-driven sidebar transitions instead of following the available pane width, so its content extends past the pane while the sidebar dismisses and shrinks early while it restores.
- Lines changed later. Minor. Default the optional layout variant before these comparisons. Reply: `ThreadFeed` now reads `layoutVariant ?? "compact"` once and uses it for the initial viewport width, the horizontal padding and the Duo inset behaviour.
