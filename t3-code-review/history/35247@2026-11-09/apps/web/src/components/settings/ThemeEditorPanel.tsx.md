# apps/web/src/components/settings/ThemeEditorPanel.tsx

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-11-01. Esc in the theme color picker restores the previous color. Tests: "restores the colors from before the picker opened when Escape closes it".
- 2026-10-25. Theme editor returns to its spot after the window shrinks and grows back. Tests: "keeps its left edge when resized after the window shrank", "returns to where the user left it when the window shrinks and grows back".
- 2026-10-19. Programmatic scrolls jump instead of glide when Reduce Motion is on. Tests: "uses the current motion preference for page taps in both directions".
- 2026-09-04. Use segmented controls for mode switches.
- 2026-09-02. Unify control sizing across settings pages.
- 2026-09-01. Preserve theme when toggling advanced colors.

Past bot comments:
- Lines not changed. Minor. Keep the viewport width as a hard cap.
- Lines changed later. Medium. After the viewport shrinks, resizing can move the panel’s top-left corner because `position` retains its pre-shrink coordinates while `shownPosition` clamps the displayed panel.
- Lines not changed. Medium. When the viewport shrinks, the panel can remain below the visible area, hiding its save/cancel footer even when the panel would fit.
