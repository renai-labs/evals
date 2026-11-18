# apps/desktop/src/preload.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-11-07. Published themes reach the app when it uses this machine's service. Tests: "reads the shared home identity without creating one", "prefers the primary environment over this machine", "uses the connected background service sharing the app", "uses no environment when that service is not among the connections".
- 2026-11-06. First-run voice setup offers a model for the user's language. Tests: "sends the chosen language in the spelling the loaded model advertises".
- 2026-11-05. Idle agent tabs free a slot when the server's 32-tab browser limit is full. Tests: "re-sends shown to a backend that starts later and when a tab attaches again", "replays an explicit hidden report before announcing another tab", "protects unknown desktop visibility until an explicit hidden report arrives", "a full server takes back the slot of the longest idle agent tab nobody views".
- 2026-11-01. Save and copy any image the app can show. Tests: "reads http(s) media only for the main window", "reads media the renderer cannot fetch through the desktop main process".
- 2026-10-21. Use Clerk's upstream fix for abandoned browser sign-ins.
- 2026-10-21. An abandoned browser sign-in no longer blocks T3 Connect for 3 minutes. Tests: "cancel rejects the pending flow and reports it is no longer pending", "a new attempt replaces the pending one, and the old result cannot clear it".
