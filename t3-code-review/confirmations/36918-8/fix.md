# Pi resume eligibility is not tied to the interrupted run, allowing stopped compaction to resume an older aborted turn.

opencode: `packages/provider-pi/src/server/mcpExtensionSource.ts:321` Pi resume of a stopped prompt-less run (e.g. /compact) continues an older, abandoned aborted turn

Fixed by the t3code authors in [961a972ec29](https://github.com/pingdotgg/t3code/commit/961a972ec29) (same pull request).

The revert 'revert(pi): leave Pi resume unsupported' deletes the whole resume path: `-export const PI_T3_RESUME_COMMAND = "t3-resume";`, `-  pi.registerCommand(RESUME_COMMAND, { ... handler: ... .find((entry) => entry.type === "message" && entry.message.role === "assistant"); ... pi.sendMessage({ customType: RESUME_COMMAND, content: [], display: false }, { triggerTurn: true });`, plus the context filter. With Pi resume unsupported and the handler gone, a stopped /compact can no longer be resumed by picking up an older aborted assistant reply and starting a run that answers that old request.
