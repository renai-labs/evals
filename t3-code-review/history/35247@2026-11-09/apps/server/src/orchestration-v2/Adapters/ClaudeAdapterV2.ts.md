# apps/server/src/orchestration-v2/Adapters/ClaudeAdapterV2.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-11-06. Report Claude settings compaction threshold. Tests: "reports the settings directory of a reused Claude query".
- 2026-11-05. Turns use the downloaded model catalog.
- 2026-11-03. Show images from MCP and OpenCode outputs. Tests: "preserves inline raster file content and leaves other files unserved".
- 2026-11-03. Claude context meter shows the window for models outside the catalog. Tests: "measures a model outside the catalog against the window Claude reports".
- 2026-11-03. Native forks after an undo no longer copy later turns.
- 2026-11-02. Imported Claude sessions resume on their first turn. Tests: "resumes an imported native session on its first T3 turn".

Past bot comments:
- Lines not changed. Major. Keep the reported window aligned with the reused Claude query. Reply: A reused query now keeps its original settings directory and launch-settings snapshot when resolving the threshold.
- Lines changed later. Minor. Data Integrity & Integration. Reply: capture and every app request refuse a server whose Claude tool-name prefix overlaps another connected server, so an ambiguous match falls back to a plain tool row.
- Lines not changed. `mcpAppError` only constructs an error, which the service conventions explicitly disallow for new helpers. Reply: the helper is gone; each operation constructs `ProviderAdapterProtocolError` in its own `mapError` with the failure as `cause`.
