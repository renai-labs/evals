# apps/server/src/orchestration-v2/ProviderEventIngestor.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-11-01. Token telemetry counts each request once and only confirmed models. Tests: "leaves models unknown when a step ends without a seen start", "measures Claude ledger growth only from a known, nondecreasing baseline", "keeps a request partial when its start, a steered segment, or a counter is missing", "confirms only the models a provider reported".
- 2026-10-30. Codex generated images show in chat, including on Android with a Windows host. Tests: "keeps ingesting until queued background work clears after the probe goes idle".
- 2026-10-29. Refresh provider usage when a turn hits its usage limit. Tests: "refreshes the failing instance snapshot after a committed usage_limit terminal", "invalidates cached usage and queues one refresh behind an in-flight refresh", "keeps the waiting usage refresh", "classifies APIError 429 as a usage limit".
- 2026-10-24. Retry provider event writes after brief SQLite locks. Tests: "moves a native subagent".
- 2026-10-24. Analytics stop counting reconnects, retries, and dev servers. Tests: "reports one concurrent same-command launch as new and the rest as resumed", "leaves thread launches to client.thread.started", "tells watching a pull request apart from unwatching it", "reads RPC variants from enums, never from paths or text".
- 2026-10-19. Claude subagents resumed after a missed launch get their child thread.

Past bot comments:
- Lines not changed. Major. Keep the post-creation synchronization best-effort. Reply: The post-creation check now catches and logs any failure and returns the stored events, so it never fails the provider run.
- Lines not changed. Minor. Treat a failed deduplication read as a cache miss.
