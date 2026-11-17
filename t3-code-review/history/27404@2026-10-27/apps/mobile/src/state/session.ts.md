# apps/mobile/src/state/session.ts

This note comes from main before 2026-10-27. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-10-26. Queued messages are delivered by an app service, not a render loop. Tests: "backs off instead of redelivering at once when a delivery hits a defect", "starts one delivery when mounting a thread family changes the rows mid-pass", "drops echoed acknowledged rows at the next delivery without subscribing to the thread".
- 2026-10-06. Keep old clients connected across scope changes. Tests: "uses exact new-server permissions and keeps old-server grants usable", "keeps recorded scopes unchanged for both token versions", "keeps the notice visible and persists dismissal, with a route to pairing settings", "does not repeat on session refresh or remount".
