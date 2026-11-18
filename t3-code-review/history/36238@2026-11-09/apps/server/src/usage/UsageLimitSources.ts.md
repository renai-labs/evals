# apps/server/src/usage/UsageLimitSources.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-10-19. Honor disabled usage hub polling.
- 2026-10-14. Usage hubs with a host-less URL no longer vanish from Limits. Tests: "keeps malformed source URLs encodable for config subscribers".
- 2026-09-06. Read and redeem hub reset credits through CLIProxyAPI. Tests: "keeps usage when the credits endpoint fails", "isolates a failed account and never publishes upstream error bodies", "maps Claude scoped windows without a scheduler plugin", "pins redemption to the displayed credit and clears only that account".

Past bot comments:
- Lines not changed. Medium. Concurrent `refresh` runs can publish stale settings: an older hub request can finish after a settings-change refresh publishes `[]` and restore a source that was removed.
- Lines changed later. Medium. An invalid persisted `config.url` causes the entire refresh to fail, so `Effect.forEach` publishes no snapshots for that batch—including valid sources—and the configured source never gets its documented `error` row.
- Lines not changed. `Effect.result` hands back a typed failure (`HttpClientError ParseError TimeoutException`), but `errorDetail` widens it to `unknown` and copies `cause.message`/`String(cause)` straight onto `UsageLimitSourceSnapshot.error`, which is published to clients. Reply: `errorDetail` is gone; `readFailureMessage` narrows the typed failure (HttpClientError / SchemaError / TimeoutError / InvalidUrl) to a bounded phrase and the structured cause is logged.

Past author replies to reviewers:
- Reviewer: ### Invalid hub URL fails every source High Severity `new URL` runs outside the per-source `Effect.result` handling, and `refresh` swallows the failure before `publish`. Author: URL construction now runs inside the per-source read (`Effect.try` → tagged `InvalidUrl`), so a bad URL becomes that source's `error` row and the rest of the batch still publishes.
- Reviewer: ### Overlapping hub polls publish stale snapshots Medium Severity `refresh` has no generation token or mutex, but settings changes, the health-check loop, boot, and an untargeted provider refresh all... Author: `refresh` is serialised with a `Semaphore.make(1)`, so a slow hub read cannot publish after a settings-change refresh.
