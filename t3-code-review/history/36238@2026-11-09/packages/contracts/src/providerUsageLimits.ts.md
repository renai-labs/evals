# packages/contracts/src/providerUsageLimits.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-10-10. Keep one email in two workspaces as two accounts. Tests: "keeps one email in two workspaces apart while merging each workspace", "joins a report without a workspace to the only workspace signed in with its email", "pools Codex windows by kind, whichever slot reported them", "gives a hub credit to no native row when its email is signed in to two workspaces".
- 2026-09-29. Merge OpenCode Go limits by credential. Tests: "merges OpenCode Go limits from machines with the same API key".
- 2026-09-06. Read and redeem hub reset credits through CLIProxyAPI. Tests: "keeps usage when the credits endpoint fails", "isolates a failed account and never publishes upstream error bodies", "maps Claude scoped windows without a scheduler plugin", "pins redemption to the displayed credit and clears only that account".
