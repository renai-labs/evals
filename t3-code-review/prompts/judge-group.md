You compare code review findings on pull request #{{pr}} in {{repo}} ("{{title}}"). Several reviewers reviewed this pull request, some of them more than once. Different reviewers often report the same defect in different words, and one reviewer can report the same defect twice. Some findings can be wrong. A later step checks each defect in the code.

# Findings

{{findings}}

# Task

Put the findings into groups, one group per distinct defect. A defect is one root cause: one code change fixes it.

- Findings with the same root cause are one defect, even when they describe different triggers, symptoms, files or lines.
- A finding about a cause and a finding about one of its effects are one defect.
- Findings that need different fixes are different defects, even in the same file or function.
- When you are unsure, keep the findings in separate groups.

Decide from the text only.

# Output

End your answer with one JSON code block, and nothing after it. Put every finding index in exactly one group:

```json
{"groups": [{"findings": [0, 3], "defect": "one line"}, {"findings": [1], "defect": "one line"}]}
```
