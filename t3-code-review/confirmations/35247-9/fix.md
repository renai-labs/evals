# Batch-import renaming and pairing omit custom CSS when rebuilding themes.

opencode: `apps/web/src/vscodeThemeImport.ts:444` Batch import renaming/pairing rebuilds themes without css

Fixed by the t3code authors in [077b206b33b](https://github.com/pingdotgg/t3code/commit/077b206b33b) (main).

`-      return parseThemeFile({ version: THEME_FILE_VERSION, name: name.slice(0, 48), appearance: theme.appearance, colors: theme.colors, ...variants, ...managed });` `+      return renameTheme(theme, name.slice(0, 48));` — the rename in resolveThemeLabelCollisions (the reported line) no longer rebuilds the theme without css, because renameTheme keeps the rest of the theme, css included (per the commit title; not checked in its source). The pairing half was fixed earlier on main in 81049d2b922 by adding `css: light.css ?? dark.css,` to the paired parseThemeFile call.
