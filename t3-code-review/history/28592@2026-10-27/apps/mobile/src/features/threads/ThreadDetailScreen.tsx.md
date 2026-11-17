# apps/mobile/src/features/threads/ThreadDetailScreen.tsx

This note comes from main before 2026-10-27. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-10-26. Keep floating status within the composer width.
- 2026-10-26. Queued messages can't be edited while a question is open. Tests: "blocks edits only while a question holds the composer".
- 2026-10-26. Queued edits end when their run starts, wherever you are. Tests: "stops showing an acknowledged message once the projection holds it, even when the feed hides it", "keeps the materialized preview when the upload reference lands", "writes the preview again after a failed write instead of reusing the partial file", "ends a changed edit when its run starts, without the thread".
- 2026-10-26. A new thread's first send no longer sticks on Starting. Tests: "withholds the detail ref until the creation is delivered", "does not hold back existing threads with only follow-ups queued".
- 2026-10-25. Threads open with less waiting, and the Threads tab remembers drafts. Tests: "reopens a draft the tab showed after its last chat, until another chat opens".
- 2026-10-24. Back from a sub-agent opened from its delegator returns to the delegator. Tests: "opens a linked thread above the current one so Back returns to it".

Past bot comments:
- Lines changed later. Major. Re-arm the thread scope after effect cleanup. Reply: the scope lives in a ref, the effect arms a fresh controller on each run (a hidden Activity pane or StrictMode re-runs it), and each async handler captures the signal it started under.
- Lines not changed. Minor. Honor a user scroll during post-send dismissal. Reply: ("fix(mobile): a scroll during post-send keyboard dismissal is left alone").
