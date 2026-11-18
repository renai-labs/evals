# apps/server/src/mcp/McpHttpServer.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-11-07. Saved preview screenshots keep full resolution. Tests: "saves the uncapped screenshot while the agent sees the capped one".
- 2026-11-06. MCP auth spans no longer include the tool call.
- 2026-11-03. Preview snapshots no longer cut an emoji in half.
- 2026-11-01. Accept case-insensitive MCP bearer schemes. Tests: "accepts case-insensitive MCP bearer schemes and diagnoses rejected credentials".
- 2026-10-30. Preserve actionable device screenshot errors.
- 2026-10-28. Agents drive simulators through the device tools instead of ssh. Tests: "binds one device", "passes each command only the bound flags agent-device accepts for it", "tells a released session from a close that failed or timed out", "stops before agent-device when T3".
