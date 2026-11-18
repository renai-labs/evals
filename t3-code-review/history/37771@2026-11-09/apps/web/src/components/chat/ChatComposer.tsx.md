# apps/web/src/components/chat/ChatComposer.tsx

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-11-06. First-run voice setup offers a model for the user's language. Tests: "sends the chosen language in the spelling the loaded model advertises".
- 2026-11-05. Compact stale Claude threads before sending. Tests: "queues /compact ahead of the message and resends the same /compact on a retry", "holds the message when its /compact cannot be sent".
- 2026-11-02. Allow folder references on saved local desktop servers.
- 2026-11-01. Skill menus show loading while project skills arrive. Tests: "reports skills loading while a missing snapshot is scanned, until it arrives", "stops reporting skills loading when the scan fails", "keeps reporting skills loading while the scan returns a pending snapshot", "stops reporting skills loading once a pending snapshot exhausts its retries".
- 2026-10-31. Hide Ultrathink from the Claude effort picker. Tests: "leaves out prompt-injected choices and keeps workflow choices in declared order", "keeps body-controlled Ultrathink locked", "never steps into Ultrathink and strips a typed prefix with the caret on the same character".
- 2026-10-30. Keep deleted clipboard attachments out of the draft.

Past bot comments:
- Lines changed later. Medium. When an approval is pending in an expanded composer with dictation idle, the footer is unmounted, so users cannot click or tap Send to submit the feedback the editor invites them to enter. Reply: An expanded composer now keeps its Send footer during approval feedback.
- Lines changed later. High. When one pending request is dismissed and another request has the same question ID and answer text, the old recording or transcript is committed to the new request, and a queued send can submit it there. Reply: Dictation now uses the same draft identity as question attachments, which includes the request ID as well as the question, thread and environment.
- Lines not changed. High. Dictating over a selection containing an attachment or context chip removes its reference from the prompt but leaves its payload in the draft, so the next send still includes content the user replaced.
