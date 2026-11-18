# apps/mobile/src/features/threads/ThreadComposer.tsx

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-11-05. Sending on iOS no longer leaves an autocorrected draft behind. Tests: "sends the autocorrection the Send tap accepted, and its late event cannot refill the draft", "does not flush past a paste whose event has not reached JS", "drops a native edit a send already read, so it cannot refill the cleared draft".
- 2026-11-01. Resume continues a usage-limited thread before its queue. Tests: "continues the limited run before resuming its held queue", "does not resume the queue when the continuation fails", "only continues the run when nothing is queued", "saves changed modes to the thread before continuing".
- 2026-11-01. TalkBack reads the message field before Send.
- 2026-10-30. Keep the composer text box off the model button on RTL phones. Tests: "keeps the measured slot position in left-to-right layouts", "swaps the insets in right-to-left layouts so the editor stays over its slot".
- 2026-10-27. Dictation buttons line up with the send button on every composer.
- 2026-10-26. Align the iPad composer with workspace navigation.

Past bot comments:
- Lines not changed. Minor. Read the usage-limits command from the post-flush draft.
- Lines not changed. Major. Data Integrity & Integration.
- Lines not changed. Minor. Maintainability & Code Quality.
