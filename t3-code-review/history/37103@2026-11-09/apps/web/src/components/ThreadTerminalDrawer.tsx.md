# apps/web/src/components/ThreadTerminalDrawer.tsx

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-11-03. Validate terminal links against filesystem metadata. Tests: "only activates terminal paths confirmed to exist on their environment", "only requests validation for a stable visible link under the pointer".
- 2026-11-04. Revert "fix(web): terminal controls no longer cover the first line".
- 2026-11-02. Terminal controls no longer cover the first line.
- 2026-10-30. Preserve terminal selections across unchanged redraws. Tests: "keeps a selection through redraws until the selected text changes", "reports where a selection sits after output scrolls it", "keeps a drag anchored to its text when output scrolls it mid-drag".
- 2026-10-30. Keep terminal close confirmations on their original thread. Tests: "closes an exited terminal on its own thread after navigating to one reusing its ID".
- 2026-10-27. Keep shared terminal grids in sync. Tests: "tells every attached stream the shared PTY size when attaches disagree", "gives the PTY back to the remaining viewer when the narrowest one detaches", "keeps a viewer", "follows the shared PTY grid from snapshots and activity without disturbing output".

Past bot comments:
- Lines not changed. Major. Data Integrity & Integration.
- Lines changed later. High. F6 can focus controls in the hidden terminal drawer instead of the next visible workspace area because this aside remains registered as a workspace area when `visible` is `false`. Reply: Confirmed: a hidden drawer collapses with `grid-rows-[0fr]` but keeps its rects, so it passed the visibility check.
- Lines changed later. Major. Attach errors can be dropped before they reach the terminal. Reply: Confirmed and fixed in ab785b4d29: the listener now advances `previousSession` on every notification and writes a newly changed error even when version and output are unchanged (extracted as `synchron...
