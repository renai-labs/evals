# apps/web/src/components/settings/ProviderModelsSection.tsx

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-10-31. Model picker stays put with long names and agent options. Tests: "draws an agent", "falls back to the word when the value is unknown or the scale is too short or long".
- 2026-10-30. Model settings show "No reasoning" instead of labeling every model.
- 2026-10-19. Provider model names no longer get cut off by their slug.
- 2026-10-11. Sync model favorites and visibility across clients. Tests: "cannot select a hidden model exposed only for visibility management", "applies server visibility and ordering independently to each provider instance", "exposes hidden built-ins for management without offering custom visibility controls", "keeps custom models visible and restores built-in models when the server clears hidden models".
- 2026-09-24. Appearance classes use theme tokens and scale values.
- 2026-09-11. Align provider settings with shared settings rows.

Past bot comments:
- Lines changed later. Minor. Do not label unknown capabilities as missing reasoning. Reply: The label now needs a capabilities object, so null (not resolved yet) gets no label.
- Lines changed later. Minor. Do not label Pi’s default alias as “No reasoning”. Reply: The `default` slug (Pi, Muse, FX, ACP registry) defers to the provider's own model setting, so it no longer gets "No reasoning".
- Lines not changed. Minor. Preserve unknown Grok capabilities. Reply: Declining this one.
