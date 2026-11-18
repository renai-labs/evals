# Import-conflict copy creation omits custom CSS when rebuilding the theme.

opencode: `apps/web/src/components/settings/ThemeImportDialog.tsx:334` Importing a conflicting theme as a copy silently drops its custom CSS

Fixed by the t3code authors in [83e3c4f60da](https://github.com/pingdotgg/t3code/commit/83e3c4f60da) (main).

versionedCopy now builds both copies through `const copyNamed = (name: string) => parseThemeFile({ ..., ...(theme.managed ? { managed: true } : {}), ...(theme.css ? { css: theme.css } : {}) })`, used as `copyNamed(preferredName.slice(0, 48))` and `copyNamed(`${theme.label...} (${copy})`)`, so the copy installed when 'copy' is chosen on an id conflict keeps the theme's custom CSS.
