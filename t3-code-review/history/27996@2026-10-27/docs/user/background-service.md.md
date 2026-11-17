# docs/user/background-service.md

This note comes from main before 2026-10-27. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-10-20. Preserve service environment across updates. Tests: "rolls back invalid trials with the startup environment".
- 2026-09-04. Diagnose incomplete headless server setup. Tests: "explains an incomplete nightly installation and keeps repair on its installed version", "suggests the newer CLI version when the installed service needs an update", "keeps the manual-server fallback when background prerequisites fail", "enables lingering before installing and repairs stopped or disabled services".
- 2026-09-01. Prevent accidental service downgrades. Tests: "reports a newer installed service and gives an exact-version repair command", "leaves a newer service unchanged during onboarding without prompting", "keeps onboarding successful when a newer version appears before install", "reports an unknown version for invalid service state".
- 2026-08-04. Allow remote updates with database migrations. Tests: "keeps a successful connection when a remote service update is pending", "restarts without overwriting a pending remote update", "requires the database-snapshot launcher protocol", "restores the database when a migrating trial exits".
- 2026-08-01. Make remote updates rollback-safe. Tests: "keeps systemd pinned to the stable launcher rather than a versioned server", "installs, reports current state, and uninstalls", "restarts an installed service when repair fails", "fails closed off Linux".

Past bot comments:
- Lines not changed. High. The installer does not reliably follow the stable train: after more than 100 newer nightly or preview releases, it searches only the first GitHub releases page and exits with `could not find a stable release` even when a stable release exists on a later page.
