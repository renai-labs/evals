# packages/contracts/src/server.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-11-08. Unloaded thread links show their title and project icon. Tests: "uses confirmed matches instead of provisional titles when resolving legacy links".
- 2026-10-30. Version checks respect your configured npm registry. Tests: "treats a registry 404 as unpublished without trying another registry", "falls back to public npm only when npm is not installed", "runs at most two npm lookups at once", "resolves track metadata through a supporting server when there is no primary".
- 2026-10-29. Servers check secret provider writes and keep unknown configs to themselves. Tests: "sends clients a known secret provider", "rejects writes of an unknown kind or an account op could misread".
- 2026-10-19. Verify updates using the installed CLI version. Tests: "preserves installed-version presence through the provider wire codec", "reports the upgraded CLI without restarting a borrowed OpenCode server".
- 2026-10-19. Preserve workspace model options. Tests: "stores workspace skills, commands and options without changing machine metadata", "switches workspace options for every model without changing the machine catalog".
- 2026-10-10. Keep one email in two workspaces as two accounts. Tests: "keeps one email in two workspaces apart while merging each workspace", "joins a report without a workspace to the only workspace signed in with its email", "pools Codex windows by kind, whichever slot reported them", "gives a hub credit to no native row when its email is signed in to two workspaces".
