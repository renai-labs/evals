# apps/server/src/preview/Manager.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-10-27. Agent and browser panel show the same page after a late desktop attach. Tests: "a tab the desktop does not draw is marked headless, so the desktop streams it".
- 2026-10-08. Environment-hosted browser tabs behave like a normal browser. Tests: "trusts the browser", "a tab opened to a file the browser cannot show reports the file to download", "a file a blank tab opened is offered to download if the tab moves on while it saves", "a download from a superseded navigation leaves the newer navigation loading".

Past bot comments:
- Lines changed later. High. `open` creates a `runtime: "server"` session even when `serverBrowser` is disabled, so the `ServerBrowser` subscriber never mirrors the tab and clients select a permanently unusable server-rendering path. Reply: `previewOpen` now drops `runtime: "server"` when `isServerBrowserEnabled` is false, so the tab opens as a normal client-rendered session instead of a dead server one.
- Lines changed later. Minor. Reject server-runtime opens when `serverBrowser` is disabled. Reply: at the RPC boundary: a server-runtime open is downgraded to a client-rendered session when the server browser is disabled.
- Lines not changed. Medium. `reportStatus` persists and broadcasts client-supplied navigation state for `runtime: "server"` sessions, so `previewReportStatus` callers can make collaborators see a false URL, error, or history state without Chromium navigating. Reply: server-tab reports require an internal serverControlled flag supplied by the trusted browser service; it is absent from the public input schema. the regression verifies rejected reports leave state an...
