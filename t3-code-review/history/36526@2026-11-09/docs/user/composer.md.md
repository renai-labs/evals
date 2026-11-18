# docs/user/composer.md

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-11-05. Use preferred languages for on-device iPhone dictation. Tests: "reports an unsupported language when neither preferred nor app locales are supported".
- 2026-11-05. Transcribe Android audio during recording. Tests: "starts streaming transcription during recording and commits only after stopping", "waits for canceled live inference before deleting its recording or starting again", "stops recording after a live inference failure and preserves the draft for retry".
- 2026-11-05. Make styled composer Markdown markers editable. Tests: "shows nested formatting as Markdown and restores it when the caret leaves", "undoes a marker edit in one step without an extra step for showing markers", "keeps bold around a skill pasted inside it", "walks back through inline code and its backticks with ArrowRight".
- 2026-11-02. Explain why voice input is unavailable.
- 2026-11-01. Resume continues a usage-limited thread before its queue. Tests: "continues the limited run before resuming its held queue", "does not resume the queue when the continuation fails", "only continues the run when nothing is queued", "saves changed modes to the thread before continuing".
- 2026-11-01. Handle image drops in the Android composer. Tests: "preserves the reported image type of extensionless Android content URIs", "renders unsupported images to JPEG and removes the cache file after attaching", "removes the rendered JPEG when its bytes exceed the image limit".

Past bot comments:
- Lines changed later. Minor. Say that `/clear` must be sent on its own.
- Lines changed later. Minor. Limit the chip claim to eligible thread links.
- Lines changed later. Minor. Qualify the name-based preference rule. Reply: Addressed in fab5c46043803570d5f3c0c0ba0046e00cc06279.
