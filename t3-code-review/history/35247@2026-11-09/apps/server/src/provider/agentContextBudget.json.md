# apps/server/src/provider/agentContextBudget.json

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-11-06. Keep PR generation focused on the change. Tests: "preserves custom PR instructions while allowing checkout inspection".
- 2026-11-06. Request_secret asks for one value per card.
- 2026-10-31. Allow requested browser verification.
- 2026-10-29. Keep HTML prototype selection rings visible. Tests: "keeps the first and last selected card rings inside the fitted renderer frame".
- 2026-10-28. Agents drive simulators through the device tools instead of ssh. Tests: "binds one device", "passes each command only the bound flags agent-device accepts for it", "tells a released session from a close that failed or timed out", "stops before agent-device when T3".
- 2026-10-26. All MCP tools now send compact schemas, cutting tool context by 23%. Tests: "advertises the compact input schema for every registered tool".

Past bot comments:
- Lines not changed. Major. Get approval for the budget increase.
- Lines changed later. Major. Resolve the agent context budget failure before merging.
- Lines changed later. Major. Resolve the failing agent-context budget check. Reply: Expected.
