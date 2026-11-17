# .github/scripts/check-nightly-release.cjs

This note comes from main before 2026-10-27. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-09-15. Restrict stable channels to main. Tests: "allows preview releases from any branch without consulting main", "rejects a manual ${releaseChannel} release from a feature branch", "allows a manual ${releaseChannel} release from main", "rejects a release commit that is ${comparisonStatus} from main".
- 2026-09-06. Space automatic nightlies at least six hours apart. Tests: "releases the first nightly when no nightly is published", "waits six hours after publication, including manual nightlies", "releases new commits at six hours and after an idle period", "skips unchanged commits after the gap".

Past bot comments:
- Lines changed later. High. The check returns `true` for any different SHA, so it can publish a nightly from a scheduled commit that predates or diverges from `lastNightly.tag_name`. Reply: The check now compares the nightly tag with the candidate SHA and proceeds only when GitHub reports `ahead`.
