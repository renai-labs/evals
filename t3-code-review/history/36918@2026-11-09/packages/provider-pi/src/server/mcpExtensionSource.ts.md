# packages/provider-pi/src/server/mcpExtensionSource.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-10-30. Explain when an untrusted folder makes Pi skip project resources.
- 2026-10-21. Declare properties on MCP tool schemas that omit them. Tests: "keeps declared properties and other schema keywords".
- 2026-10-19. T3's orchestration guidance no longer overrides other extensions' prompt changes. Tests: "adds a stable section without overriding the prompt or skipping discovery".
- 2026-10-13. Load T3 tool schemas for completion gateways. Tests: "restores gateway declarations after model switches and older tree loadouts without excluded tools".
- 2026-10-10. Allow known read-only T3 tools without approval.
- 2026-10-10. Expire and cancel extension approvals. Tests: "expires native dialogs and rejects stale answers without caching approval", "cancels startup dialogs when Pi exits before a turn exists".

Past bot comments:
- Lines changed later. Minor. Keep the new thread in the trusted worktree. Reply: Fixed both guidance gaps in `585f767e09`.
- Lines changed later. Minor. Recognize skill references beside punctuation. Reply: Not changing this.
- Lines changed later. Minor. Recognize skill references next to punctuation. Reply: The input hook now recognizes references after opening brackets and tries an exact catalog name before stripping trailing prose punctuation.
