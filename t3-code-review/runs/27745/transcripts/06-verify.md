# Session 6: verify

Model: anthropic/claude-opus-5-5 (high). Time: 0.7 min. Tokens: 24 input, 194779 cached, 3232 output.

## Prompt

````markdown
You verify candidate bugs that other reviewers found in pull request #27745 in pingdotgg/t3code ("fix(server): Claude accounts show the new Max and Ultra plan names"). You get a few candidates, so check each one properly in the code before you decide.

# Repository

The working directory is pingdotgg/t3code at commit bf2fd7ef425cfb470606c858ffefaacb4407a5ea, the head of this pull request. The branch `main` is at 6fc9144a60c4a5f45089316ddd5f7371bafd3bf2. The changes under review are `git diff main...HEAD`, shown under "Diff" below. You can read any file and run read-only commands such as `rg`, `git` and `sed`. Do not write files and do not run tests: decide each candidate from the code. Other verifiers work in the same checkout at the same time.

# Diff

```diff
diff --git a/apps/server/src/provider/ClaudeProvider.ts b/apps/server/src/provider/ClaudeProvider.ts
index 5bc82a41d..723101fd3 100644
--- a/apps/server/src/provider/ClaudeProvider.ts
+++ b/apps/server/src/provider/ClaudeProvider.ts
@@ -78,11 +78,10 @@ function claudeSubscriptionLabel(subscriptionType: string | undefined): string |
 
   switch (normalized) {
     case "claudemaxsubscription":
-      return "Max";
     case "claudemax5xsubscription":
-      return "Max 5x";
+      return "Max";
     case "claudemax20xsubscription":
-      return "Max 20x";
+      return "Ultra";
     case "claudeenterprisesubscription":
       return "Enterprise";
     case "claudeteamsubscription":
@@ -93,11 +92,10 @@ function claudeSubscriptionLabel(subscriptionType: string | undefined): string |
       return "Free";
     case "max":
     case "maxplan":
-      return "Max";
     case "max5":
-      return "Max 5x";
+      return "Max";
     case "max20":
-      return "Max 20x";
+      return "Ultra";
     case "enterprise":
       return "Enterprise";
     case "team":
```

# Candidates

[0] apps/server/src/provider/ClaudeProvider.ts:80 Plan-label mapping changed with no test; the validation tests listed in the PR don't exercise these cases
No test anywhere passes a Max-family subscriptionType. Searching for `subscriptionType: "max` / `claude_max` finds nothing; ProviderInstanceRegistry.test.ts only uses `pro`, and ProviderRegistry.test.ts uses undefined. So the renamed values (and the fall-through ordering in the switch, where `claudemaxsubscription` and `max` now fall into the 5x case) are unverified. A later edit that reorders the cases, or a regression back to the old strings, would pass CI. A row in an existing ClaudeProvider status test that asserts auth.label for max5/max20/max would cover it.

[1] apps/server/src/provider/ClaudeProvider.ts:93 Bare `max` subscriptionType (what the Claude CLI actually reports for both tiers) now labels Ultra users as the lower 'Max' tier
Trigger: an Ultra (former Max 20x) user signed in through Claude Code OAuth. To my knowledge the CLI reports `account.subscriptionType` as plain `max` for both old tiers, and the tier exists only in a separate rateLimitTier field (`default_claude_max_5x` / `default_claude_max_20x`). The probe at ClaudeProvider.ts:373-384 reads only subscriptionType and never the tier. Before this PR, 'Max' was the family name, so 'Claude Max Subscription' was right for every Max user. After the rename, 'Max' means only the lower tier (5x), so Ultra users are shown 'Claude Max Subscription': the wrong plan in provider settings (providerStatus.ts / ProviderInstanceCard via auth.label) and in usage-limit account cards (packages/shared/src/usageLimits.ts:326 and :813, `plan: provider.auth.label`). The `max5`/`max20`/`claude_max_20x_subscription` cases that the PR renamed are probably never hit in practice, so the PR's fix doesn't reach the real input. The same applies to `maxplan` and `claude_max_subscription`. I could not confirm against the CLI because it isn't installed here; the SDK types declare `subscriptionType?: string`. Safer choices: a neutral label for a bare max, or reading the rate-limit tier.

[2] apps/server/src/provider/ClaudeProvider.ts:107 Tier spellings not matched exactly (max_20x, max20x, claude_max_20x, max_5x) still show the stale 'Max 20x' / 'Max 5x' names
Normalization only lowercases and removes spaces, underscores and hyphens, then the switch matches exact strings. `max20` and `max5` are handled, but `max_20x` normalizes to `max20x`, which matches nothing. It goes through the default branch, toTitleCaseWords('max_20x') = 'Max 20x', and formatClaudeSubscriptionAuthLabel outputs 'Claude Max 20x Subscription'. In the same way, `claude_max_20x` gives 'Claude Max 20x Subscription', `max_5x` gives 'Claude Max 5x Subscription', and the rate-limit-tier style `default_claude_max_20x` gives 'Claude Default Claude Max 20x Subscription'. So the old names still show for formats next to the ones the PR handled, which defeats its goal. Matching `max20x`/`claudemax20x`/`max5x`/`claudemax5x` (or a pattern on `max.*20`) would cover them.

# Task

For each candidate, go to the code and give one verdict:

- **confirmed**: you can name the input or state that triggers it and the wrong result, and quote the line that causes it. The pull request introduces it, or makes an existing defect newly reachable.
- **plausible**: the mechanism is real in the code, but you cannot establish the trigger from the code alone (timing, environment, configuration, an external tool's behavior). Say what would confirm it.
- **refuted**: the code does not do that, a guard elsewhere prevents it (quote the guard), or the candidate is not a defect for one of the reasons below.

A candidate is not a defect when:

- It is an optional improvement, hardening or robustness: the code works as intended; it could be better. This does not cover state kept in a longer-lived scope than the thing it describes: when a new lifetime starts with the previous one's state, that is a defect.
- The behavior is deliberate, visible from a comment, a test that asserts it, or the pull request description.
- The behavior is pre-existing: it was the same before this pull request, and this change did not make it worse or newly reachable.
- It is about documentation, naming, style, comments or a message's wording, unless the wording claims a behavior the code does not have in a way that misleads the user.
- It is about test or evaluation harness conventions: how strict a check is, how a fixture is shaped, which cases a suite covers. This does not cover a stand-in that behaves differently from the code it replaces in a way a test depends on: that is a defect.
- It is about performance, unless it is unbounded or blocks a hot path.
- It is a general limitation of the whole codebase (version skew, startup races) that this pull request does not create.

One verdict states one defect: one trigger, one wrong result, one fix. Two candidates that describe the same defect get one verdict: give the second one `"same_as"` with the index of the first. Two different defects at the same place get a verdict each. When one candidate bundles several defects that need different fixes, give each defect its own verdict with the same candidate index.

# Rules

1. The evaluation is frozen at 2026-10-30T18:18:11+00:00. Do not read the review comments, discussion or later commits of pull request #27745. Do not use content created after 2026-10-30T18:18:11+00:00.
2. Your full trace is published.

# Output

End your answer with one JSON code block, and nothing after it. Give every candidate index once:

```json
{"verdicts": [{"candidate": 0, "verdict": "confirmed", "file": "path", "line": 123, "title": "one line", "body": "the trigger, the wrong result, and the quoted line", "reason": "short"}, {"candidate": 1, "verdict": "refuted", "same_as": null, "reason": "short, with the quoted line or guard"}]}
```

````

## Turn 1

**read** (completed)

```json
{
  "path": "apps/server/src/provider/ClaudeProvider.ts",
  "offset": 55,
  "limit": 90
}
```

Output:

```
Read file apps/server/src/provider/ClaudeProvider.ts, lines 55-144
55: 
56: const DEFAULT_CLAUDE_MODEL_CAPABILITIES: ModelCapabilities = createModelCapabilities({
57:   optionDescriptors: [],
58: });
59: 
60: const CLAUDE_PRESENTATION = {
61:   displayName: "Claude",
62:   showInteractionModeToggle: true,
63:   reportsContextWindow: true,
64: } as const;
65: function toTitleCaseWords(value: string): string {
66:   const parts: Array<string> = [];
67:   for (const part of value.split(/[\s_-]+/g)) {
68:     if (part.length > 0) {
69:       parts.push(part[0]!.toUpperCase() + part.slice(1).toLowerCase());
70:     }
71:   }
72:   return parts.join(" ");
73: }
74: 
75: function claudeSubscriptionLabel(subscriptionType: string | undefined): string | undefined {
76:   const normalized = subscriptionType?.toLowerCase().replace(/[\s_-]+/g, "");
77:   if (!normalized) return undefined;
78: 
79:   switch (normalized) {
80:     case "claudemaxsubscription":
81:     case "claudemax5xsubscription":
82:       return "Max";
83:     case "claudemax20xsubscription":
84:       return "Ultra";
85:     case "claudeenterprisesubscription":
86:       return "Enterprise";
87:     case "claudeteamsubscription":
88:       return "Team";
89:     case "claudeprosubscription":
90:       return "Pro";
91:     case "claudefreesubscription":
92:       return "Free";
93:     case "max":
94:     case "maxplan":
95:     case "max5":
96:       return "Max";
97:     case "max20":
98:       return "Ultra";
99:     case "enterprise":
100:       return "Enterprise";
101:     case "team":
102:       return "Team";
103:     case "pro":
104:       return "Pro";
105:     case "free":
106:       return "Free";
107:     default:
108:       return toTitleCaseWords(subscriptionType!);
109:   }
110: }
111: 
112: function normalizeClaudeAuthMethod(authMethod: string | undefined): string | undefined {
113:   const normalized = authMethod?.toLowerCase().replace(/[\s_-]+/g, "");
114:   if (!normalized) return undefined;
115:   if (
116:     normalized === "apikey" ||
117:     normalized === "anthropicapikey" ||
118:     normalized === "anthropicauthtoken"
119:   ) {
120:     return "apiKey";
121:   }
122:   return undefined;
123: }
124: 
125: function formatClaudeSubscriptionAuthLabel(subscriptionType: string): string {
126:   const subscriptionLabel =
127:     claudeSubscriptionLabel(subscriptionType) ?? toTitleCaseWords(subscriptionType);
128:   const normalized = subscriptionLabel.toLowerCase().replace(/[\s_-]+/g, "");
129: 
130:   if (normalized.startsWith("claude") && normalized.endsWith("subscription")) {
131:     return subscriptionLabel;
132:   }
133:   if (normalized.startsWith("claude")) {
134:     return `${subscriptionLabel} Subscription`;
135:   }
136:   if (normalized.endsWith("subscription")) {
137:     return `Claude ${subscriptionLabel}`;
138:   }
139:   return `Claude ${subscriptionLabel} Subscription`;
140: }
141: 
142: function claudeAuthMetadata(input: {
143:   readonly subscriptionType: string | undefined;
144:   readonly authMethod: string | undefined;
[Output truncated. Continue reading with offset: 145]
```

**shell** (completed)

```sh
git log --format='%H %s%n%b' main..HEAD; sed -n 340,420p apps/server/src/provider/ClaudeProvider.ts
```

Output:

```
bf2fd7ef425cfb470606c858ffefaacb4407a5ea fix(server): Claude accounts show the new Max and Ultra plan names

          await waitForAbortSignal(abort.signal);
        })(),
        options: buildClaudeCapabilitiesProbeQueryOptions({
          executablePath,
          abortController: abort,
          environment: claudeEnvironment,
          cwd,
          managedMcpConfig,
        }),
      });
      const init = await q.initializationResult();
      return { q, init };
    });
  }).pipe(
    Effect.timeout(CAPABILITIES_PROBE_TIMEOUT_MS),
    Effect.flatMap(({ q, init }) =>
      Effect.gen(function* () {
        // Usage has its own deadline so a slow optional request cannot discard initialization.
        // Only the rate limits are read, so skip the local transcript scan that fills
        // `behaviors`: with a few GB of transcripts it outlasts the deadline.
        const usageCheckedAt = DateTime.formatIso(yield* DateTime.now);
        const usageResult = includeUsage
          ? yield* Effect.tryPromise(() =>
              q.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET({ skipBehaviors: true }),
            ).pipe(Effect.timeout(DEFAULT_TIMEOUT_MS), Effect.result)
          : undefined;
        const usage =
          usageResult && Result.isSuccess(usageResult)
            ? {
                rate_limits_available: usageResult.success.rate_limits_available,
                rate_limits: usageResult.success.rate_limits,
              }
            : undefined;
        const account = init.account as
          | {
              readonly email?: string;
              readonly subscriptionType?: string;
              readonly tokenSource?: string;
              readonly apiKeySource?: string;
              readonly apiProvider?: string;
            }
          | undefined;
        return {
          email: account?.email,
          subscriptionType: account?.subscriptionType,
          tokenSource: account?.tokenSource,
          apiKeySource: account?.apiKeySource,
          apiProvider: account?.apiProvider,
          slashCommands: parseClaudeInitializationCommands(init.commands),
          ...(usage ? { usage, usageCheckedAt } : {}),
        } satisfies ClaudeCapabilitiesProbe;
      }),
    ),
    Effect.ensuring(
      Effect.sync(() => {
        if (!abort.signal.aborted) abort.abort();
      }),
    ),
    Effect.tapError((error) =>
      Effect.logWarning("Claude capability probe failed.", { errorTag: error._tag }),
    ),
  );
};

type ClaudeCapabilitiesProbeError = Effect.Error<ReturnType<typeof probeClaudeCapabilities>>;

const runClaudeCommand = Effect.fn("runClaudeCommand")(function* (
  claudeSettings: ClaudeSettings,
  args: ReadonlyArray<string>,
  environment?: NodeJS.ProcessEnv,
  cwd?: string,
) {
  const claudeEnvironment = yield* makeClaudeEnvironment(claudeSettings, environment);
  const spawnCommand = yield* resolveSpawnCommand(claudeSettings.binaryPath, args, {
    env: claudeEnvironment,
  });
  const command = ChildProcess.make(spawnCommand.command, spawnCommand.args, {
    env: claudeEnvironment,
    shell: spawnCommand.shell,
    ...(cwd ? { cwd } : {}),
  });

```

## Turn 2

**shell** (completed)

```sh
rg -n "subscriptionType|rateLimitTier|rate_limit_tier" --glob '!node_modules' apps packages | head -50; rg -n "max_20x|max20|claude_max|\"max\"" apps/server/src --glob '*.test.ts' | head
```

Output:

```
apps/server/src/provider/ProviderRegistry.test.ts:167:  readonly subscriptionType: string | undefined;
apps/server/src/provider/ProviderRegistry.test.ts:178:      subscriptionType: undefined,
apps/server/src/provider/testing/ProviderInstanceRegistryLive.fixture.mjs:86:            : { email: "test@example.com", subscriptionType: "pro", tokenSource: "oauth" },
apps/server/src/provider/ProviderInstanceRegistry.test.ts:349:                  subscriptionType: "pro",
apps/server/src/provider/ClaudeProvider.ts:75:function claudeSubscriptionLabel(subscriptionType: string | undefined): string | undefined {
apps/server/src/provider/ClaudeProvider.ts:76:  const normalized = subscriptionType?.toLowerCase().replace(/[\s_-]+/g, "");
apps/server/src/provider/ClaudeProvider.ts:108:      return toTitleCaseWords(subscriptionType!);
apps/server/src/provider/ClaudeProvider.ts:125:function formatClaudeSubscriptionAuthLabel(subscriptionType: string): string {
apps/server/src/provider/ClaudeProvider.ts:127:    claudeSubscriptionLabel(subscriptionType) ?? toTitleCaseWords(subscriptionType);
apps/server/src/provider/ClaudeProvider.ts:143:  readonly subscriptionType: string | undefined;
apps/server/src/provider/ClaudeProvider.ts:153:  if (input.subscriptionType) {
apps/server/src/provider/ClaudeProvider.ts:155:      type: input.subscriptionType,
apps/server/src/provider/ClaudeProvider.ts:156:      label: formatClaudeSubscriptionAuthLabel(input.subscriptionType),
apps/server/src/provider/ClaudeProvider.ts:173:    "email" | "subscriptionType" | "tokenSource" | "apiKeySource" | "apiProvider"
apps/server/src/provider/ClaudeProvider.ts:182:  return hasApiKey || capabilities.email || capabilities.subscriptionType
apps/server/src/provider/ClaudeProvider.ts:238:  readonly subscriptionType: string | undefined;
apps/server/src/provider/ClaudeProvider.ts:376:              readonly subscriptionType?: string;
apps/server/src/provider/ClaudeProvider.ts:384:          subscriptionType: account?.subscriptionType,
apps/server/src/provider/ClaudeProvider.ts:629:      subscriptionType: capabilities.subscriptionType,
apps/server/src/provider/ClaudeProvider.ts:648:    capabilities.subscriptionType &&
apps/server/src/claudeModelOptions.test.ts:22:          { id: "effort", value: "max" },
apps/server/src/claudeModelOptions.test.ts:28:      effort: "max",
apps/server/src/claudeModelOptions.test.ts:44:        selection("claude-pool-model-not-in-catalog", [{ id: "effort", value: "max" }]),
apps/server/src/claudeModelOptions.test.ts:46:    ).toBe("max");
apps/server/src/textGeneration/ClaudeTextGeneration.test.ts:227:                    { id: "effort", value: "max" },
apps/server/src/orchestration-v2/workflowAgentAnswers.test.ts:25:    const metadata = { messageId: "a", effort: "max", speed: "standard" };
apps/server/src/orchestration-v2/workflowAgentAnswers.test.ts:43:        effort: "max",
apps/server/src/mcp/OrchestratorMcpService.test.ts:2424:            { id: "effort", value: "max" },
apps/server/src/mcp/OrchestratorMcpService.test.ts:2502:        const override = [{ id: "reasoningEffort", value: "max" }] as const;
apps/server/src/mcp/OrchestratorMcpService.test.ts:2526:            target: { providerInstanceId: peerId, options: { reasoningEffort: "max" } },

```

## Turn 3

**shell** (completed)

```sh
d=$(find node_modules apps/server/node_modules -maxdepth 3 -type d -name "claude-agent-sdk" 2>/dev/null | head -3); echo "$d"; for x in $d; do rg -n -o ".{0,120}(subscriptionType|rateLimitTier|default_claude_max|max_20x).{0,160}" "$x" -g '*.d.ts' -g '*.mjs' -g '*.js' 2>/dev/null | head -30; done
```

Output:

```


```

## Turn 4

**shell** (completed)

```sh
find . -path ./.git -prune -o -type d -name "claude-agent-sdk*" -print 2>/dev/null | head; ls node_modules/.pnpm 2>/dev/null | grep -i claude | head
```

Output:

```
@anthropic-ai+claude-agent-sdk@0.3.276_@anthropic-ai+sdk@0.93.0_zod@4.6.5__@modelcontex_f96d439c6f919b6343f06102cacda03b

```

## Turn 5

**shell** (completed)

```sh
p=node_modules/.pnpm/@anthropic-ai+claude-agent-sdk@0.3.276_*/node_modules/@anthropic-ai/claude-agent-sdk; ls $p; rg -n -o ".{0,200}(subscriptionType|rateLimitTier|default_claude_max|max_20x|claude_max).{0,200}" $p 2>/dev/null | head -40
```

Output:

```
ls: node_modules/.pnpm/@anthropic-ai+claude-agent-sdk@0.3.276_*/node_modules/@anthropic-ai/claude-agent-sdk: No such file or directory

```

## Turn 6

**shell** (completed)

```sh
ls node_modules/.pnpm/@anthropic-ai+claude-agent-sdk@0.3.276_*/ ; ls node_modules/.pnpm/@anthropic-ai+claude-agent-sdk@0.3.276_*/node_modules/@anthropic-ai/
```

Output:

```
node_modules
claude-agent-sdk
sdk

```

## Turn 7

**shell** (completed)

```sh
cd node_modules/.pnpm/@anthropic-ai+claude-agent-sdk@0.3.276_*/node_modules/@anthropic-ai/claude-agent-sdk && ls -la && rg -n -o ".{0,200}(subscriptionType|rateLimitTier|default_claude_max|max_20x|claude_max).{0,200}" . | head -40
```

Output:

```
total 10200
drwxr-xr-x@ 18 parthkashikar  staff      576 Nov 10 01:01 .
drwxr-xr-x@  4 parthkashikar  staff      128 Nov 10 01:01 ..
-rw-r--r--@  1 parthkashikar  staff       25 Nov  6 23:40 agentSdkTypes.d.ts
-rw-r--r--@  1 parthkashikar  staff    17300 Nov  6 23:40 bridge.d.ts
-rw-r--r--@  1 parthkashikar  staff  1494915 Nov  6 23:40 bridge.mjs
-rw-r--r--@  1 parthkashikar  staff     8628 Nov  6 23:40 browser-sdk.d.ts
-rw-r--r--@  1 parthkashikar  staff  1432438 Nov  6 23:40 browser-sdk.js
-rw-r--r--@  1 parthkashikar  staff       63 Nov  6 23:40 extractFromBunfs.d.ts
-rw-r--r--@  1 parthkashikar  staff     6606 Nov  6 23:40 extractFromBunfs.js
-rw-r--r--@  1 parthkashikar  staff      147 Nov  6 23:40 LICENSE.md
-rw-r--r--@  1 parthkashikar  staff     2161 Nov  6 23:40 manifest.json
-rw-r--r--@  1 parthkashikar  staff     2465 Nov  6 23:40 manifest.zst.json
drwxr-xr-x@  3 parthkashikar  staff       96 Nov 10 01:01 node_modules
-rw-r--r--@  1 parthkashikar  staff     2380 Nov  6 23:40 package.json
-rw-r--r--@  1 parthkashikar  staff     3173 Nov  6 23:40 README.md
-rw-r--r--@  1 parthkashikar  staff   170108 Nov  6 23:40 sdk-tools.d.ts
-rw-r--r--@  1 parthkashikar  staff   477325 Nov  6 23:40 sdk.d.ts
-rw-r--r--@  1 parthkashikar  staff  1572559 Nov  6 23:40 sdk.mjs
./sdk.d.ts:26:    subscriptionType?: string;

```

## Turn 8

**shell** (completed)

```sh
ls node_modules/.pnpm | grep -i -E "claude|anthropic" ; which claude; ls ~/.claude 2>/dev/null | head
```

Output:

```
@anthropic-ai+claude-agent-sdk@0.3.276_@anthropic-ai+sdk@0.93.0_zod@4.6.5__@modelcontex_f96d439c6f919b6343f06102cacda03b
@anthropic-ai+sdk@0.93.0_zod@4.6.5
claude not found

```

## Turn 9

I checked each candidate against `claudeSubscriptionLabel` in `apps/server/src/provider/ClaudeProvider.ts` and the code that calls it. None of them is a defect introduced by this pull request, so all three are refuted.

- **[0] No test for the Max/Ultra labels: refuted.** It's true that no test passes a Max-family `subscriptionType`. The only fixtures I found use `"pro"` (`ProviderInstanceRegistry.test.ts:349` and `ProviderInstanceRegistryLive.fixture.mjs:86`) or `undefined` (`ProviderRegistry.test.ts:178`). But which cases a suite covers is a test-coverage question, not a code defect. The label mapping itself is correct.

- **[1] A bare `max` shows Ultra users as "Max": refuted, because it predates this PR.** The probe only reads `account.subscriptionType` (lines 373–384). The SDK types it as `subscriptionType?: string`, and the Claude CLI isn't installed here, so I couldn't check what it actually sends.
  - The PR leaves the output for `max`, `maxplan` and `claudemaxsubscription` unchanged: they returned "Max" before and still do.
  - Any Ultra user who is reported as a bare `max` was already labelled "Max" before this change. The PR doesn't change that output or make the case newly reachable.
  - Reading the rate-limit tier would make the label more accurate, but that's a separate improvement.

- **[2] Spellings like `max_20x` still show "Max 20x": refuted, because it predates this PR.** The mechanism is real: `max_20x` normalizes to `max20x`, which matches no case and falls through to `default: return toTitleCaseWords(subscriptionType!)`. But the PR didn't touch the default branch, and these inputs produced exactly the same labels before. Matching more spellings would extend the fix rather than correct anything the PR broke.

```json
{"verdicts": [{"candidate": 0, "verdict": "refuted", "same_as": null, "reason": "About which cases the test suite covers (a test-harness concern), not a code defect. The mapping is correct as written: `case \"max20\": return \"Ultra\";`"}, {"candidate": 1, "verdict": "refuted", "same_as": null, "reason": "Pre-existing. The output for bare `max` is the same before and after the PR (`case \"max\": case \"maxplan\": case \"max5\": return \"Max\";`). It returned \"Max\" before too, so an Ultra user reported as `max` was already labelled Max. The PR doesn't change or newly reach this; reading rateLimitTier would be a separate improvement."}, {"candidate": 2, "verdict": "refuted", "same_as": null, "reason": "Pre-existing. Unmatched spellings like `max_20x` reach the untouched `default: return toTitleCaseWords(subscriptionType!);` and gave the same 'Max 20x' label before the PR. Covering more spellings would be an extension, not a regression."}]}
```
