# Pi resume eligibility ignores trailing user messages and rejects stopped turns without a persisted aborted assistant reply.

opencode: `packages/provider-pi/src/server/mcpExtensionSource.ts:319` Pi resume check ignores the trailing user message and refuses stops that left no aborted reply

Fixed by the t3code authors in [961a972ec29](https://github.com/pingdotgg/t3code/commit/961a972ec29) (same pull request).

The revert deletes the whole t3-resume handler, including `const last = [...ctx.sessionManager.getBranch()].reverse().find((entry) => entry.type === "message" && entry.message.role === "assistant");` and `if (stopReason !== "aborted" && stopReason !== "error") { throw new Error("Pi has no stopped turn to resume."); }`, leaving Pi resume unsupported, so the flawed latest-assistant check that wrongly refused stops with no aborted reply no longer exists.
