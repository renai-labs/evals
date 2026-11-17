# apps/mobile/modules/t3-native-controls/ios/T3NativeControlsModule.swift

This note comes from main before 2026-10-27. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-10-24. Every Duo header blurs under the vertical bar, from one place.
- 2026-10-22. Unify draft and thread navigation and composer behavior. Tests: "keeps the screen key and clears old identity when switching both ways", "keeps only the latest selection until all checkouts settle", "waits for the removal guard commit after checkout completes", "releases selection after a failed checkout".
- 2026-10-19. App no longer stays on Loading environments after a locked background launch.
- 2026-10-18. Gallery images shrink back into their thumbnail on close.
- 2026-10-15. Release iOS audio session after video playback. Tests: "releases once, after the last playing player stops, unless playback restarts first", "stays fullscreen until every overlapping presentation closes".
- 2026-08-13. Show a real settings cog in the Android sidebar header.

Past bot comments:
- Lines changed later. Medium. `getShowcaseScene` now returns a Promise, so the synchronous `getNativeShowcaseScene()` call invokes `.trim()` on that Promise and falls back to `null` on iOS.
