# apps/web/src/components/chat/ComposerPrimaryActions.tsx

This note comes from main before 2026-10-27. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-10-19. Preserve context usage when forking threads. Tests: "keeps fork-point context and its cache expiry before the fork reports usage", "replaces inherited usage with the fork", "keeps the fallback after a native fork is consumed", "does not reuse usage for portable handoffs, different providers, or missing history".
- 2026-10-19. Implementation menu opens while preserving composer focus. Tests: "opens implementation actions with a mouse while the composer is resting".
- 2026-10-16. Queue follow-ups sent while a thread compacts. Tests: "queues with or without the modifier while steering is unavailable".
- 2026-10-10. Align compact button touch targets.
- 2026-10-10. Stop button icon no longer shifts on hover.
- 2026-10-09. Keep focus and selection borders visible across the app.

Past bot comments:
- Lines not changed. Minor. Include the visible chip label in its accessible name.
