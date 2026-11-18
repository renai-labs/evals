# .github/workflows/mobile-eas-production.yml

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-10-28. Android merges stop cutting a new Play Store build every time.
- 2026-10-19. Skip production workflows in forks.
- 2026-10-16. Android fingerprint covers Expo native modules again.
- 2026-10-15. Separate TestFlight and store release versions.
- 2026-10-02. Production OTAs no longer reach the previous major's store binaries.
- 2026-08-11. Guard App Store release versions.

Past bot comments:
- Lines changed later. Major. Apply the fingerprint guard to manual production updates. Reply: The check now lives in its own `Verify fingerprints hash Expo native modules` step that runs before both `Publish OTA update (manual)` and the push reconcile, for every platform the run targets, and f...
- Lines not changed. Minor. Declare and assign `T3CODE_MOBILE_VERSION` separately. Reply: All three lookups now assign before exporting.
- Lines changed later. Minor. Pass `inputs.message` through an environment variable.
