# apps/web/src/components/settings/ProviderInstanceCard.tsx

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-11-01. Keep saved sensitive variables from losing their value. Tests: "requires a replacement before renaming or unlocking a stored secret".
- 2026-10-22. No more em dashes in product copy.
- 2026-10-20. Show unchecked Antigravity sign-in neutrally. Tests: "presents an unchecked Google sign-in neutrally without claiming authentication is required", "preserves actionable warnings, failures and disabled states outside unchecked Google sign-in".
- 2026-10-18. Tell users how to update an install T3 cannot update. Tests: "sends installs the server cannot update to the tool that installed them", "names the install to update when it is behind but unowned", "offers the update when an owned install is behind".
- 2026-10-18. Antigravity setup card separators match other settings cards.
- 2026-10-11. Sync model favorites and visibility across clients. Tests: "cannot select a hidden model exposed only for visibility management", "applies server visibility and ordering independently to each provider instance", "exposes hidden built-ins for management without offering custom visibility controls", "keeps custom models visible and restores built-in models when the server clears hidden models".

Past bot comments:
- Lines not changed. Medium. With a `maxRuntimeMode` policy, the `CURSOR_API_KEY` setup field remains editable even though writes are rejected as locked, because the bare `environment` lock sets `wholeEnvironment` without populating `environmentNames`.
- Lines not changed. Medium. A user-created or renamed variable disappears from the editor when its name matches a managed variable, leaving it impossible to correct or remove.
- Lines changed later. Minor. Add the sign-in action to the Antigravity provider card. Reply: Intentional for this PR: adding the Sign in action to the card is left for a follow-up, as noted under "Left for a follow-up" in the PR description.
