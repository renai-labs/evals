# apps/desktop/src/ipc/methods/preview.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-11-05. Idle agent tabs free a slot when the server's 32-tab browser limit is full. Tests: "re-sends shown to a backend that starts later and when a tab attaches again", "replays an explicit hidden report before announcing another tab", "protects unknown desktop visibility until an explicit hidden report arrives", "a full server takes back the slot of the longest idle agent tab nobody views".
- 2026-10-20. Preserve actionable native capture errors. Tests: "decodes screenshot failures and preserves successful capture types and artifacts", "reports a native arm diagnostic immediately and frees the tab for a retry".
- 2026-10-08. Browser tab fixes for fullscreen, shortcuts, links, reload and hidden tabs. Tests: "opens custom-scheme links externally only after the user confirms", "attaches the open-externally prompt to the window hosting the preview", "tells a download the person clicked from one the agent", "opens target=_blank links as a new tab".
- 2026-09-20. Align preview recording cursors and show input feedback. Tests: "formats macOS and other-platform shortcuts", "shows held modifiers once and labels navigation keys", "excludes password fields and their shadow-root focus", "excludes iframe focus whose field cannot be inspected".
- 2026-09-01. Restore recording and macOS rendering after Electron 43. Tests: "routes gesture-free starts through the desktop capture trigger", "records the native tab stream armed by the main process", "serializes display media grants for concurrent recording starts", "cancels a queued recording when stopped before its media grant".
- 2026-08-31. Improve browser recording quality. Tests: "derives the artifact extension from the recorder", "paints and holds a hidden browser surface for the recording lifetime", "bounds compositor warmup when animation frames are paused", "records the native tab stream at the preview".

Past bot comments:
- Lines changed later. Medium. Targeted clearing silently succeeds without deleting data when the profile has not been opened in the current process.
- Lines changed later. High. Distinct environment/profile pairs can resolve to the same Electron partition, causing tabs to share cookies and storage across supposedly isolated contexts. Reply: and 082c63134a.
- Lines changed later. High. `resolvePartitionScope` throws `URIError` for a profile or environment ID containing a lone surrogate, so `getPreviewConfig` and profile-scoped data clearing fail even though the IPC schema accepts the ID. Reply: Nondefault scopes use JSON.stringify([environmentId, profileId]), which escapes lone surrogates without throwing and keeps them distinct from U+FFFD.
