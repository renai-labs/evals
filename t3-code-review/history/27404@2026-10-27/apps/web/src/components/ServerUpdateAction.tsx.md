# apps/web/src/components/ServerUpdateAction.tsx

This note comes from main before 2026-10-27. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-10-20. "fix(web): show idle server updates on environment controls" (#21950). Tests: "matches version-drift guidance to the advertised update path".
- 2026-10-19. Show idle server updates on environment controls. Tests: "keeps a sole primary server update reachable in a non-Git draft", "confirms a locked chip update and honors cancellation before updating", "copies from the picker without switching machines and still selects an action-like environment ID", "explains an unsupported desktop update in the picker without offering a runnable action".
- 2026-10-14. Update all no longer runs agents twice or loses background work. Tests: "records the version an install hands to the installer", "flags an install that did not apply and keeps the flag through checks", "does not flag an install that applied", "does not install again a version that did not apply on this machine".
- 2026-10-06. Keep old clients connected across scope changes. Tests: "uses exact new-server permissions and keeps old-server grants usable", "keeps recorded scopes unchanged for both token versions", "keeps the notice visible and persists dismissal, with a route to pairing settings", "does not repeat on session refresh or remount".
- 2026-10-04. Match manual update commands to installed cli. Tests: "recognizes runner caches for both script and executable packages", "requires the npm prefix", "proves the native executable belongs to the npm launcher", "leaves local, standalone, missing and unreadable installs unknown".
- 2026-10-02. Outdated servers can be updated even when the client can't connect. Tests: "offers a remote update only for an older host that can update itself", "pairs an outdated server so it can be updated from this client", "refuses an outdated server that cannot update itself", "updates a protocol-1 host over a bare socket, then switches it back on".
