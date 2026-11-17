# apps/server/src/cli/service.ts

This note comes from main before 2026-10-27. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-10-23. Make stale CLI service recovery actionable.
- 2026-10-19. `t3 update` and `t3 service restart` run from inside T3 no longer leave the service stopped. Tests: "reports pending onboarding until the handed-off service is ready", "restart from inside the service says the restart is only queued", "install reports a handed-off switch as pending", "hands the whole install to systemd without changing the running service".
- 2026-09-04. Diagnose incomplete headless server setup. Tests: "explains an incomplete nightly installation and keeps repair on its installed version", "suggests the newer CLI version when the installed service needs an update", "keeps the manual-server fallback when background prerequisites fail", "enables lingering before installing and repairs stopped or disabled services".
- 2026-09-01. Prevent accidental service downgrades. Tests: "reports a newer installed service and gives an exact-version repair command", "leaves a newer service unchanged during onboarding without prompting", "keeps onboarding successful when a newer version appears before install", "reports an unknown version for invalid service state".
- 2026-08-04. Allow remote updates with database migrations. Tests: "keeps a successful connection when a remote service update is pending", "restarts without overwriting a pending remote update", "requires the database-snapshot launcher protocol", "restores the database when a migrating trial exits".

Past bot comments:
- Lines changed later. High. `--no-start` records the target version while leaving the old service process running, so `t3 service status` reports the service as current even though it is still executing the previous version. Reply: a no-start install now writes a `.restart-pending` marker beside the state file.
- Lines not changed. Medium. When `status.installedVersion` is a non-SemVer string such as `"unknown"`, the call to `compareExactServiceVersions(status.installedVersion, packageJson.version)` throws a `SyntaxError` inside `BigInt(...)`, which aborts the entire onboarding offer with a defect instead of returning `true` to leave... Reply: [GPT-5. ----- This is not reachable in production.
- Lines changed later. High. `offerServiceDuringOnboarding` returns `true` for a newer-but-not-current installed service, causing the `connect` handler to print "Background service ready" and skip the manual-serve fallback — even though `status.current` is `false`, meaning the service is unusable (missing unit/launcher/runtime... Reply: [GPT-5. ----- Fixed in 6207f1afc.
