# Comment sending lacks a synchronous in-flight guard before flushing editor input.

opencode: `apps/mobile/src/features/issues/IssueCommentComposer.tsx:85` Two quick sends can post the same comment twice

Fixed by the t3code authors in [2b0f7e57521](https://github.com/pingdotgg/t3code/commit/2b0f7e57521) (same pull request).

The rewritten file adds `const sending = useRef(false);` right before `const flushAndSubmit = async () => { await editorRef.current?.flushPendingInput(); const submitted = latestDraft.current; ...`. That is a synchronous in-flight ref around the flush and submit, so a second tap or Return-key submit during the native readState() round trip is rejected instead of calling postComment again with the stale busy === null. The diff is cut off before the send() body that checks and sets the ref.
