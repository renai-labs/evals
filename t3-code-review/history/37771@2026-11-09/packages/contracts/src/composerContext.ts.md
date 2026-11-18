# packages/contracts/src/composerContext.ts

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-10-06. A context record that cannot be encoded no longer fails the send. Tests: "drops an element it cannot encode instead of failing the array", "drops it too when a wrapper reads the encoded array as JSON values", "still drops the null holes a server on an earlier build sends", "does not accept holes as a decoded value".

Past bot comments:
- Lines not changed. Minor. Data Integrity & Integration. Reply: Leaving this one out of this PR.
