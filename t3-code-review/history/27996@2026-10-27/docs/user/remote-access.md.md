# docs/user/remote-access.md

This note comes from main before 2026-10-27. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-10-19. Hosted app skips setup and recommends signing in. Tests: "adds every linked computer only after discovery finishes checking them", "requires explicit Close to complete local setup", "opens the app without setup, even with no saved computers".
- 2026-10-18. Browser setup installs missing fonts. Tests: "setup without root does not report a host without fonts as ready", "setup as root installs missing libraries and fonts after one package refresh".
- 2026-10-14. A deregistered T3 Connect host shows it was removed and offers a relink. Tests: "drops only a revoked link, keeping the sign-in and preferences", "marks a link the relay rejects as revoked without dropping or replacing it", "does not mark a link that was replaced while its rejection was in flight", "clears the revoked mark when the environment is linked again".
- 2026-10-09. Cloudflare and other VPN addresses no longer show as Tailscale. Tests: "tags only addresses on Tailscale", "saves the Tailscale mark when the server reports a learned address as tailnet", "labels a learned address Tailscale only while the server reports it as tailnet", "labels a paired numeric Tailscale address Tailscale once the server confirms it".
- 2026-10-08. Show connection permissions and enforce session lifetime. Tests: "expires a connected session at its credential deadline", "waits for the remaining target before reporting a partial save", "keeps a single-target failure specific to that environment", "names the failed environment when a server rejects a save after the grant check".
- 2026-10-07. Setup prompts name a t3 that runs on desktop installs. Tests: "runs the AppImage", "extracts the AppImage where it cannot be mounted", "keeps the install", "runs an installed app".

Past bot comments:
- Lines changed later. Minor. Limit the VPN label claim to shared-range addresses.
