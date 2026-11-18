# apps/server/src/environmentTheme.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-11-07. Theme files saved with a UTF-8 BOM are published instead of rejected.
- 2026-09-04. Refuse symlinked theme files on Windows too.

Past bot comments:
- Lines changed later. This module owns construction, so `make` should be exported alongside `layer` (the prevailing pattern across `apps/server/src` services).
- Lines changed later. Medium. `streamChanges` can emit a newer disk snapshot and then replay an older queued snapshot, temporarily reverting clients to stale colors.
- Lines changed later. Medium. Concurrent `refresh` calls can publish an older filesystem snapshot after a newer one, so connected clients are regressed to stale colors until another watcher event occurs.
