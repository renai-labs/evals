# packages/provider-cursor/src/server/accountCache.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-11-07. Use the SDK account for usage data. Tests: "shares an in-flight check and skips duplicate automatic refreshes", "requires explicit credentials and accepts an auth token", "reports failed requests without exposing credentials or response bodies", "exchanges an API key to read its account limits".
- 2026-11-02. Show Cursor usage after signing in with Cursor. Tests: "reads the Cursor account of an API key or T3 sign-in instead of a CLI login", "does not show a previous Cursor account", "keeps a new Cursor key", "reports one Cursor source when two API keys belong to the same account".
