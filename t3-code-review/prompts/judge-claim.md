You sort code review comments on pull request #{{pr}} in {{repo}} ("{{title}}"). Some comments say that the code is wrong. Other comments suggest a change to code that works.

# Comments

{{findings}}

# Task

For each comment, decide from the text only what it claims:

- `bug`: the comment says that the code behaves wrongly for some input, state or timing: a wrong result, a crash, lost or corrupted data, a security hole, a race, or a broken edge case. A comment that also asks for a test or a refactor as the fix is still a `bug`.
- `suggestion`: the comment does not say that the code behaves wrongly. It asks for tests, better assertions, style, naming, comments, documentation, a coding convention, a refactor, better performance, or hardening of code that works.

Do not decide if the claim is true. A later step checks each claim in the code.

# Output

End your answer with one JSON code block, and nothing after it. Include every comment index once:

```json
{"claims": [{"comment": 0, "kind": "bug"}, {"comment": 1, "kind": "suggestion"}]}
```
