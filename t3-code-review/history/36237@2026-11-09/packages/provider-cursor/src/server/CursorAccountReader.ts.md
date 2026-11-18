# packages/provider-cursor/src/server/CursorAccountReader.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-11-07. Use the SDK account for usage data. Tests: "shares an in-flight check and skips duplicate automatic refreshes", "requires explicit credentials and accepts an auth token", "reports failed requests without exposing credentials or response bodies", "exchanges an API key to read its account limits".
