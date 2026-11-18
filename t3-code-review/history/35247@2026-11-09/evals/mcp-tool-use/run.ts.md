# evals/mcp-tool-use/run.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-11-06. Request_secret asks for one value per card.
- 2026-11-03. Resume browser verification after unavailable status.
- 2026-11-01. GPT eval summaries no longer call a proxied run free.
- 2026-10-26. Sonnet also answers trend and comparison data with inline charts.

Past bot comments:
- Lines changed later. Minor. Support tool alternatives in `distinctCalls`.
- Lines changed later. Minor. Check the original prompt when resuming a side chat. Reply: Empty-prompt detection now uses the original case prompt, and side-chat context goes before the replayed turns when resuming.
- Lines changed later. Minor. Do not inject side-chat context during an empty-prompt resume. Reply: Confirmed the production lifecycle.
