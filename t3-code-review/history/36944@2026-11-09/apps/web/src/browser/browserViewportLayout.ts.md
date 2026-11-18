# apps/web/src/browser/browserViewportLayout.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-10-19. Preview viewports keep their size when the main window is zoomed. Tests: "keeps fixed viewports sized in guest pixels across host zoom and fitted surfaces", "preserves preview scaling with an older bridge or no desktop bridge".
- 2026-10-08. Browser tab fixes for fullscreen, shortcuts, links, reload and hidden tabs. Tests: "opens custom-scheme links externally only after the user confirms", "attaches the open-externally prompt to the window hosting the preview", "tells a download the person clicked from one the agent", "opens target=_blank links as a new tab".
- 2026-07-27. Stabilize PiP viewport identity. Tests: "preserves the PiP content area across aspect-ratio changes", "does not collapse toward the minimum size when orientation changes repeatedly", "keeps a recording reachable through its runtime id after a server epoch changes", "keeps a hidden background tab on its own last rect".
