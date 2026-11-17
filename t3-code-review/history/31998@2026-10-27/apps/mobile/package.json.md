# apps/mobile/package.json

This note comes from main before 2026-10-27. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-10-26. Select the correct draft after adding a project. Tests: "blocks local add on a requested unavailable host until reconnect or manual choice", "keeps a manual host selection when the requested host finishes connecting", "follows warm environment requests while preserving manual selection between requests", "keeps navigation in place and explains a project projection timeout".
- 2026-10-25. Upgrade react-native-keyboard-controller to 1.22.8 for the Duo fold composer.
- 2026-10-25. The Duo sidebar changes with the rotation, not after it.
- 2026-10-23. Stabilize Duo search and portrait navigation. Tests: "does not reserve a hinge twice when a native column starts at the division", "keeps a native column".
- 2026-10-21. Screens 5.0.0-t3.36 stops an iPhone Duo unfold crash.
- 2026-10-21. A closed search no longer risks freezing the app.
