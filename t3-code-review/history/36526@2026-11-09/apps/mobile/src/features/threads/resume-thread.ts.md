# apps/mobile/src/features/threads/resume-thread.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-11-01. Resume continues a usage-limited thread before its queue. Tests: "continues the limited run before resuming its held queue", "does not resume the queue when the continuation fails", "only continues the run when nothing is queued", "saves changed modes to the thread before continuing".
