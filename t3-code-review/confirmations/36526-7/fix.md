# Handoff budgeting uses the empty resume message rather than the recovered request and attachments.

opencode: `apps/server/src/orchestration-v2/ProviderTurnStartService.ts:1459` Handoff budget ignores the recovered original request and attachments

Fixed by the t3code authors in [1dd5de41a09](https://github.com/pingdotgg/t3code/commit/1dd5de41a09) (same pull request).

Adds `const providerMessage = unsentResumeMessage ?? message;` before handoff preparation and changes `let userText = projectComposerContextForProvider({ text: message.text, records: message.context?.records ?? [] })` to `const userText = projectComposerContextForProvider({ text: providerMessage.text, records: providerMessage.context?.records ?? [] })`, and also edits the handoffBudget input hunk (@@ -943,7 +956,7 @@; the changed line is cut off in the diff, most likely attachments → providerMessage.attachments). The cached budget now counts the recovered original request's text, and most likely its attachments, instead of the empty resume message's.
