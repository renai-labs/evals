# packages/client-runtime/src/state/shellReducer.ts

This note comes from main before 2026-10-27. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-10-18. Retain PR links while reconnect metadata changes. Tests: "retains deferred links when the only row changes status", "retains deferred links on a renamed row alongside an unchanged sibling", "keeps an explicit link removal when metadata also changes", "keeps explicitly refreshed links instead of the previous links".

Past bot comments:
- Lines not changed. Medium. Forced unchanged-shell resends still replace the thread and `threads` array, causing subscribers to recompute/re-render on every cursor-advance event. Reply: Not fixing.
