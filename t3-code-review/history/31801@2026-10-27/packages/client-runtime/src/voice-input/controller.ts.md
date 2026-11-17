# packages/client-runtime/src/voice-input/controller.ts

This note comes from main before 2026-10-27. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-10-03. Keep dictation running across navigation behind an edge pill. Tests: "keeps the prompt outside the screen and retains its original change baseline", "rejects an old voice target when another task opens in the same environment", "does not restore the default prompt after the editor is discarded", "appends to the starting draft after its screen leaves and another draft opens".

Past bot comments:
- Lines not changed. Medium. `finishRecording` proceeds to `transcribeRecording` while `recordingConfigured` is still `true` when `releaseRecording()` fails, leaving the audio session active for the full transcription.
- Lines not changed. Medium. Canceling during `transcribing` exposes the mic as available while the uncancelable native transcription still holds the global session lock, so the next tap produces `Another voice recording is already active` instead of starting a recording.
- Lines changed later. Medium. `ownerChanged()` leaves the controller in its prior `error` state, so changing `ownerKey` keeps the previous draft's permission or transcription error visible for the newly selected draft.
