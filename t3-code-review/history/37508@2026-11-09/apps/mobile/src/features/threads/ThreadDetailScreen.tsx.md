# apps/mobile/src/features/threads/ThreadDetailScreen.tsx

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-11-06. Show one usage-limit recovery notice.
- 2026-11-06. Approval card buttons line up.
- 2026-11-05. One aligned notice for ChatGPT sharing limits. Tests: "drops a failed copy", "ignores a second copy while the first is still in flight".
- 2026-11-02. Chat images reload when the agent rewrites the file. Tests: "re-mints a settled URL on first read and on each new revision, not on remount", "re-mints when a revert returns to an earlier revision", "shares a mint in flight on the first read", "re-mints after a mint that was in flight when the revision changed".
- 2026-11-02. Keep the conversation steady during layout changes.
- 2026-11-01. Open a delegated child's approval on the environment it runs in.

Past bot comments:
- Lines not changed. Minor. Gate `offersSideChat` on the same states that bypass the `/side` command. Reply: the menu offers /side and /btw only when there's no queued edit, pending approval, or pending question, the same conditions /clear uses.
- Lines not changed. Minor. Do not apply the question card’s minimum height here. Reply: Keeping the floor.
- Lines not changed. Major. Count child approval height in the iOS approval cap. Reply: Out of scope here.
