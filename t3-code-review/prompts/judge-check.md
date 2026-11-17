You judge defects that code reviewers reported on pull request #{{pr}} in {{repo}} ("{{title}}"). Each defect below comes with one or more findings that describe it, from different reviewers or runs. Each defect is either a real bug that this pull request introduces, or a wrong claim. Decide which.

# Repository

The working directory is {{repo}} at commit {{snapshot}}, the head of this pull request. The branch `main` is at {{base}}. The changes under review are `git diff main...HEAD`. Read any file, run `rg` and `git`. Do not edit files.

# Defects

{{defects}}

# Task

For each defect, read all of its findings as descriptions of one claim. Go to the code and decide:

- `valid`: the pull request introduces this defect, or makes an existing defect newly reachable. You can name the input or state that triggers it and the wrong result, and quote the line. It is a correctness bug: wrong behavior, crash, data loss, security, race, or a broken edge case. A mock or test that behaves differently from the code it stands for also counts.
- `invalid`: the code does not do that, a guard elsewhere prevents it (quote it), the behavior is pre-existing and this pull request did not make it worse or newly reachable, the behavior is clearly intended, or the claim is about style, naming, performance or an optional improvement.
- `unsure`: the mechanism is real but you cannot establish the trigger from the code. Say what is missing.

Give one verdict per defect. When one finding of a defect gives a trigger that holds, the defect is valid, even if another finding of it is vague or partly wrong. Judge each defect on the code, not on how confident or how long a finding is.

# Rules

The evaluation is frozen at {{time}}. Do not read the review comments, discussion or later commits of pull request #{{pr}}, and do not use content created after {{time}}. Your trace is published.

# Output

End your answer with one JSON code block, and nothing after it. Include every defect number once:

```json
{"verdicts": [{"defect": 0, "verdict": "valid", "reason": "short, with the quoted line or guard"}]}
```
