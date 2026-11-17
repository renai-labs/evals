# apps/server/src/cli/connect.ts

This note comes from main before 2026-10-27. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-10-22. No more em dashes in product copy.
- 2026-10-19. `t3 update` and `t3 service restart` run from inside T3 no longer leave the service stopped. Tests: "reports pending onboarding until the handed-off service is ready", "restart from inside the service says the restart is only queued", "install reports a handed-off switch as pending", "hands the whole install to systemd without changing the running service".
- 2026-10-18. Warn when connect unlink leaves the relay record. Tests: "warns to deregister when unlink has no stored CLI authorization", "points a failed relay unlink at retry and account deregistration".
- 2026-10-14. A deregistered T3 Connect host shows it was removed and offers a relink. Tests: "drops only a revoked link, keeping the sign-in and preferences", "marks a link the relay rejects as revoked without dropping or replacing it", "does not mark a link that was replaced while its rejection was in flight", "clears the revoked mark when the environment is linked again".
- 2026-09-04. Diagnose incomplete headless server setup. Tests: "explains an incomplete nightly installation and keeps repair on its installed version", "suggests the newer CLI version when the installed service needs an update", "keeps the manual-server fallback when background prerequisites fail", "enables lingering before installing and repairs stopped or disabled services".
- 2026-08-31. Isolate remote web session cookies. Tests: "prefers a bearer token over a stale legacy cookie", "keys remote cookies by environment identity instead of state directory", "isolates remote web servers by server state", "keeps a remote web server cookie stable across port changes".

Past bot comments:
- Lines changed later. Minor. Skip managed-tunnel reachability for publish-only links. Reply: `t3 connect status` now runs the live check only when the desired link mode is `managed`, and prints no reachability line for `publish_only`.
