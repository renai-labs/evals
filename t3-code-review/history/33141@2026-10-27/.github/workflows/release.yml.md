# .github/workflows/release.yml

This note comes from main before 2026-10-27. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-10-21. Keep Vercel warnings out of deployment URLs. Tests: "${name}: saves one deployment URL after ${label}", "${name}: rejects ${label} without saving output".
- 2026-10-19. Isolate full workspace dependency caches.
- 2026-10-19. Skip production workflows in forks.
- 2026-10-17. Release tests install Chromium for the web browser tests.
- 2026-10-16. Make test builds optional and preserve APK releases.
- 2026-10-06. Unblock nightly browser tests and cli builds.

Past bot comments:
- Lines not changed. Minor. Disable persisted checkout credentials in the web test job. Reply: Not changing this here.
- Lines changed later. Medium. A transient or authorization failure in `gh release view` now suppresses the prerelease Discord notification, even though `continue-on-error` lets the job continue and the release succeeds. Reply: Removed the lookup-outcome gate and clear the notes file when gh fails, so partial output is discarded and the generic prerelease announcement still sends.
