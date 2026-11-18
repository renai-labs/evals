# .github/workflows/mobile-eas-preview.yml

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-10-01. Pin eas-cli so mobile PR previews deploy again.
- 2026-07-30. Drop sparse-checkout from EAS workflows.

Past bot comments:
- Lines changed later. Medium. Line 25 interpolates `${{ secrets.EXPO_TOKEN }}` directly into the shell script, so if the token contains shell metacharacters (e.g., backticks, `$()`, semicolons), the shell executes them as commands rather than treating the token as literal data.
- Lines not changed. High. Line 70 pins the `continuous-deploy-fingerprint` action to `@main`, a mutable branch.
