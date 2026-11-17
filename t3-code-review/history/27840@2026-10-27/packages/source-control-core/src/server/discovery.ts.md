# packages/source-control-core/src/server/discovery.ts

This note comes from main before 2026-10-27. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-10-15. Stop re-probing hosting CLIs for unrecognized hosts. Tests: "asks once for every checkout of a server no integration claims", "asks again after a check that could not answer", "asks again once Settings change", "tells a host glab has no login for apart from output that cannot say".
