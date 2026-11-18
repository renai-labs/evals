# packages/contracts/src/settings.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-11-07. Use the SDK account for usage data. Tests: "shares an in-flight check and skips duplicate automatic refreshes", "requires explicit credentials and accepts an auth token", "reports failed requests without exposing credentials or response bodies", "exchanges an API key to read its account limits".
- 2026-11-05. Removing a secret provider clears the fields that used it. Tests: "removing a secret provider unsets every field that read from it".
- 2026-11-03. Saving one source control token no longer drops the other hosts' tokens. Tests: "keeps a source control host".
- 2026-10-29. Project edits keep overrides the client does not know. Tests: "keeps an override key a newer server saved when a project setting is edited", "sends back an override key from a newer server when an older client edits the entry", "drops an override key this server does not know from a patch and keeps one it stored".
- 2026-10-29. Servers check secret provider writes and keep unknown configs to themselves. Tests: "sends clients a known secret provider", "rejects writes of an unknown kind or an account op could misread".
- 2026-10-23. Agent recordings honor the browser frame rate setting.

Past bot comments:
- Lines changed later. Major. Data Integrity & Integration. Reply: `hiddenThreadTags` decodes from `unknown[]` and keeps only strings, so `["private", 123]` becomes `["private"]` and the rest of settings.json still loads.
