# Reconciliation silently reinstalls and restarts a non-current service without interactive confirmation.

opencode: `apps/server/src/cli/up.ts:233` t3 up silently reinstalls and restarts a non-current service, stopping running agent turns

Fixed by the t3code authors in [feb5f57d8a](https://github.com/pingdotgg/t3code/commit/feb5f57d8a) (same pull request).

Added `const update = before.service.installed && !before.service.current && !newer && !stopped;` and changed the confirmation guard to `if ((restart || update) && interactive && !stopped)`, with the prompt `Update and restart T3 Code? Running agent turns will stop.` This requires interactive confirmation before reconciliation reinstalls a running non-current service, preventing the reported silent restart.
