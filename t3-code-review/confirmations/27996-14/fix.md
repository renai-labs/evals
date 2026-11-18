# A skipped service restart is incorrectly reported as successful.

opencode: `apps/server/src/cli/up.ts:257` A skipped service restart is reported as 'Restarted the T3 Code service'

Fixed by the t3code authors in [c6e64f7a83](https://github.com/pingdotgg/t3code/commit/c6e64f7a83) (same pull request).

Replacement lines, confirmed by f3156ec1f8's pre-change context: if (outcome === "queued") yield* Console.log("Restart queued. This session will disconnect."); started = outcome === "restarted"; These remove the fallback success message, so a skipped restart no longer reports that the service restarted.
