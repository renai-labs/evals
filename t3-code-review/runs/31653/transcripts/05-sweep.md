# Session 5: sweep

Model: anthropic/claude-opus-5-5 (high). Time: 0.9 min. Tokens: 16 input, 111114 cached, 4483 output.

## Prompt

````markdown
You are the last reviewer of pull request #31653 in pingdotgg/t3code. Other reviewers already went through the change; their candidates are listed below. Your job is the gaps: find the defects that are not on that list. Another reviewer verifies every candidate afterwards, so a wrong candidate costs nothing and a missed bug is the expensive mistake. Return every candidate with a nameable failure scenario, even when you are unsure.

# Pull request

fix(web): screen readers no longer read out a secret typed into the request card

## Problem

The web secret request card masked a `type="text"` input with `-webkit-text-security`. That only hides the glyphs: Chromium still exposes the plaintext as the field's accessible value, so a screen reader reads the secret aloud. Mobile already uses `secureTextEntry`.

## Change

Use a password input, like the other non-login secret fields in Settings. The `autoComplete="off"` and 1Password, LastPass and Bitwarden opt-outs stay.

Trade-off: https://git.cafe/pingdotgg/t3code/pulls/15907 chose the masked text field so browsers would not offer to save the value as a password. Chrome's own password manager does not always honour `autocomplete="off"`, so it may offer that again. Leaking a secret to assistive tech is the worse problem.

## Verification

- Playwright probe on Chromium 148: the masked text input's accessible value was the typed secret; a password input's was bullets, and copy was blocked.
- No test added: the change is the input type, and a browser test would only re-check markup.
- `vp run check:changed` passes.

Model and harness: Claude Opus 5.5 in Claude Code (T3 Code).

🤖 Generated with [Claude Code](https://claude.com/claude-code)


<!-- gc2-pull-create:81493ee49f856f5d3ba0184ee8b67ddb623acacb3e6de752bc645b01e19f615f -->

# Repository

The working directory is pingdotgg/t3code at commit 273fbedffd7f7b438dc9c1476650c64b0e58f986, the head of this pull request. The branch `main` is at b18434e647cf38e92b6e57262cebd741cfed4745, where the pull request starts. The changes to review are `git diff main...HEAD`, shown under "Diff" below. You can read any file, run commands and tests, read the git history and use the web. GitHub and its mirrors are blocked. `rg` (ripgrep) is installed. Dependencies are installed: when a suspicion can be tested, write a few lines under `/tmp/hunt` or a small test beside the code and run it with the repository's test runner, then delete what you added.

# Diff

```diff
diff --git a/apps/web/src/components/chat/SecretRequestCard.tsx b/apps/web/src/components/chat/SecretRequestCard.tsx
index 2ec2923b8..bb705f7b1 100644
--- a/apps/web/src/components/chat/SecretRequestCard.tsx
+++ b/apps/web/src/components/chat/SecretRequestCard.tsx
@@ -124,9 +124,8 @@ function PendingSecretRequestForm(props: {
         <div className="min-w-0 flex-1">
           <Input
             id={inputId}
-            // Password fields prompt to save credentials; this secret is not a login.
-            type="text"
-            className="[-webkit-text-security:disc]"
+            // A CSS-masked text field still exposes its value to screen readers.
+            type="password"
             autoComplete="off"
             autoCorrect="off"
             autoCapitalize="off"
```

# Already reported

(none)

# Your pass

Read the diff and the whole enclosing function of each hunk yourself. Do not re-report, re-derive or re-confirm anything on the list above; a candidate is new only when its trigger or its wrong result differs from every listed one. Use these ways of looking, and spend your time where the list is thin:

- Read every hunk of the diff. Then read the whole enclosing function of each hunk, not only the changed lines. For every line ask: what input, state, timing or platform makes this line wrong? Look for inverted or incomplete conditions, off-by-one, a missing await, a falsy value treated as absent, the wrong variable after a copy-paste, an error swallowed where it should propagate, a value read before it is set. Two principles apply everywhere: anything shown to a user or stored as a result must be computed from what happened, not from what was requested; and a stand-in for real code (a mock, stub or fixture) must behave like the thing it replaces in every way a test depends on.
- For every line the diff deletes or replaces, name the check or behavior it enforced, then find where the new code enforces it again. If nowhere, that is a candidate: a dropped guard, a lost error path, a narrowed validation, a deleted test case. Then apply the sibling principle: a guard that protects one way of reaching a state must protect every way of reaching it. For each guard the change adds or keeps, list the other paths that reach the same state and check each one.
- For every function the diff changes or adds, `rg` its name and list every caller and every callee. Read each caller: does the new precondition, return shape, error or ordering break it? Read each callee: does the change call something that cannot handle this input? Apply the specificity principle: a check must be as specific as the action it guards. When the code checks a general property and then performs a specific operation, enumerate every target that passes the check and confirm each supports that operation. Also look for code that is written and tested but reached by nothing in production.
- For every condition the change adds or changes, enumerate the states its inputs can be in and check each: absent, empty, default, repeated, stale, unauthorized, disabled, concurrent, reordered, partially failed. Three principles need a direct question each time they apply. Attribution: when several operations run together and one result is handled afterwards, the handler must know which operation it came from; ask what each possible source does to the handling, and whether a less important failure can hide a more important result. Aggregation: when a value is computed from several items, every decision about those items must use it; a decision that reads one item while a combined value exists is a candidate. Lifetime: state that belongs to one lifetime must start fresh when the next begins; anything kept in a longer-lived scope than the thing it describes is a candidate. Shared or saved state gets one more question: what else reads or writes it, and when?

Go through every changed file before you answer. Test code, mocks and evaluation harnesses are in scope.

# Rules

1. The evaluation is frozen at 2026-11-05T11:14:35-08:00, when this commit was pushed for review.
2. Do not read the review comments, discussion or later commits of pull request #31653, on GitHub or anywhere else.
3. Do not use content created after 2026-11-05T11:14:35-08:00.
4. Your full trace is published and checked against these rules.

# Output

End your answer with one JSON code block, and nothing after it:

```json
{"candidates": [{"file": "path/from/repository/root", "line": 123, "title": "one line", "body": "the trigger, the wrong result, and the evidence you have", "sure": 3}]}
```

`sure` is 1 to 5. An empty list is a valid answer only after you went through every changed file.

````

## Turn 1

**read** (completed)

```json
{
  "path": "apps/web/src/components/chat/SecretRequestCard.tsx"
}
```

Output:

```
Read file apps/web/src/components/chat/SecretRequestCard.tsx, lines 1-173
1: import { pipe } from "effect/Function";
2: import {
3:   SECRET_REQUEST_DEFAULT_PLACEHOLDER,
4:   secretRequestAnswerInput,
5:   secretRequestDisplay,
6:   secretRequestFailureMessage,
7:   secretRequestPrivacyNote,
8:   type SecretRequestItem,
9: } from "@t3tools/client-runtime/secret-request";
10: import {
11:   isAtomCommandInterrupted,
12:   squashAtomCommandFailure,
13: } from "@t3tools/client-runtime/state/runtime";
14: import type { EnvironmentId, OrchestrationV2ProjectedTurnItem } from "@t3tools/contracts";
15: import { CheckIcon, LockIcon, MinusIcon, ShieldCheckIcon } from "lucide-react";
16: import { useId, useRef, useState, type FormEvent } from "react";
17: 
18: import { serverEnvironment } from "../../state/server";
19: import { useAtomCommand } from "../../state/use-atom-command";
20: import { Button } from "../ui/button";
21: import { Input } from "../ui/input";
22: import { WorkLogRow } from "./WorkLog";
23: 
24: export function SecretRequestCard(props: {
25:   readonly environmentId: EnvironmentId;
26:   readonly item: SecretRequestItem;
27:   readonly visibility: OrchestrationV2ProjectedTurnItem["visibility"];
28: }) {
29:   const { item } = props;
30:   const display = secretRequestDisplay(item, props.visibility);
31:   if (display.kind === "answered" || display.kind === "pending-elsewhere") {
32:     const Icon =
33:       display.kind === "pending-elsewhere"
34:         ? LockIcon
35:         : display.outcome === "saved"
36:           ? CheckIcon
37:           : MinusIcon;
38:     return (
39:       <WorkLogRow
40:         data-v2-item-type={item.type}
41:         icon={<Icon className="size-3.5 text-icon-muted" aria-hidden />}
42:         label={
43:           <>
44:             {item.label} · {display.label}
45:           </>
46:         }
47:       />
48:     );
49:   }
50:   return <PendingSecretRequestForm environmentId={props.environmentId} item={item} />;
51: }
52: 
53: function PendingSecretRequestForm(props: {
54:   readonly environmentId: EnvironmentId;
55:   readonly item: SecretRequestItem;
56: }) {
57:   const { item } = props;
58:   const inputId = useId();
59:   const errorId = useId();
60:   const privacyId = useId();
61:   const answer = useAtomCommand(serverEnvironment.answerSecretRequest, {
62:     label: "answer secret request",
63:     // The failure cause holds the request; keep it out of the console.
64:     reportFailure: false,
65:     reportDefect: false,
66:   });
67:   const [secret, setSecret] = useState("");
68:   const [submitting, setSubmitting] = useState(false);
69:   const [error, setError] = useState<string | null>(null);
70:   // Enter and click can both submit before a render.
71:   const inFlight = useRef(false);
72: 
73:   const send = async (
74:     reply: { readonly type: "save"; readonly secret: string } | { readonly type: "decline" },
75:   ) => {
76:     const input = secretRequestAnswerInput(item, reply);
77:     if (input === null || inFlight.current) return;
78:     inFlight.current = true;
79:     setSubmitting(true);
80:     setError(null);
81:     const result = await answer({ environmentId: props.environmentId, input }).finally(() => {
82:       inFlight.current = false;
83:       setSubmitting(false);
84:     });
85:     if (result._tag === "Success") {
86:       setSecret("");
87:       return;
88:     }
89:     if (!isAtomCommandInterrupted(result)) {
90:       pipe(squashAtomCommandFailure(result), secretRequestFailureMessage, setError);
91:     }
92:   };
93: 
94:   const onSubmit = (event: FormEvent<HTMLFormElement>) => {
95:     event.preventDefault();
96:     void send({ type: "save", secret });
97:   };
98: 
99:   return (
100:     <form
101:       data-v2-item-type={item.type}
102:       className="flex min-w-0 flex-col gap-3 rounded-xl border border-border/60 bg-card p-4"
103:       onSubmit={onSubmit}
104:       autoComplete="off"
105:       // On click, not pointer
… (2843 more characters in traces.json.gz)
```

## Turn 2

**grep** (completed)

```json
{
  "pattern": "text-security|SecretRequestCard|type=\"password\""
}
```

Output:

```
Found 33 matches
/work/.review-history/apps/web/src/components/chat/SecretRequestCard.tsx.md:
  Line 1: # apps/web/src/components/chat/SecretRequestCard.tsx

  Line 6: - Lines not changed. High. `type="text"` leaves the secret visible in browsers that do not implement `-webkit-text-security`, so anyone viewing the screen can read the value while it is entered. Reply: Intentional.


/work/.review-history/INDEX.md:
  Line 5: - apps/web/src/components/chat/SecretRequestCard.tsx.md: 0 past fixes, 1 past bot comments.


/work/apps/mobile/src/lib/filePreview.test.ts:
  Line 278: vi.mock("../features/threads/SecretRequestCard", () => ({}));


/work/apps/server/src/preview/ServerBrowserPage.ts:
  Line 234:       const dots = getComputedStyle(element).getPropertyValue("-webkit-text-security");


/work/apps/server/src/preview/ServerBrowserPage.test.ts:
  Line 149:       <table><tr><td>password:</td><td><input id="pw" type="password" aria-label="Password"></td></tr></table>

  Line 151:       <input type="password" aria-label='saved" [ref=e2]: x' placeholder="hint" value="saved-pass">

  Line 152:       <input type="password" role="combobox" aria-label="Code" value="role-pass">

  Line 153:       <input aria-label="PIN" style="-webkit-text-security: disc" value="styled-pass">

  Line 154:       <div contenteditable style="-webkit-text-security: disc">editable-pass</div>

  Line 184:       <input type="password" aria-label="PIN" value="123">

  Line 185:       <input type="password" aria-label="Phrase" value="open&nbsp;sesame">

  Line 193:       <input type="password" aria-label="Long" value="long-secret">`);

  Line 229:       <input type="password" aria-label="Scheme" value="data">


/work/apps/mobile/src/features/threads/ThreadFeed.tsx:
  Line 26: import { SecretRequestCard } from "./SecretRequestCard";

  Line 1825:       <SecretRequestCard


/work/apps/mobile/src/features/threads/SecretRequestCard.tsx:
  Line 27: export function SecretRequestCard(props: {


/work/.repos/alchemy-effect/website/src/content/docs/better-auth/sign-in-providers/email-password.mdx:
  Line 262:       <p><label>Password <input id="password" type="password" minlength="8" maxlength="128" autocomplete="off"></label></p>


/work/.repos/alchemy-effect/website/src/content/docs/better-auth/tutorial/part-3.mdx:
  Line 37:       <label>Password <input name="password" type="password" autocomplete="current-password" minlength="8" required /></label>


/work/apps/web/src/components/desktop/SshPasswordPromptDialog.tsx:
  Line 195:                 type="password"


/work/apps/web/src/components/chat/SecretRequestCard.tsx:
  Line 24: export function SecretRequestCard(props: {

  Line 128:             type="password"


/work/apps/web/src/components/chat/TimelineV2EventRow.tsx:
  Line 15: import { SecretRequestCard } from "./SecretRequestCard";

  Line 27:       <SecretRequestCard


/work/apps/web/src/components/settings/CodexSetupSection.tsx:
  Line 708:               type="password"


/work/apps/web/src/components/settings/ScheduledTasksSettings.tsx:
  Line 1826:                         type="password"


/work/apps/web/src/components/settings/AcpSessionManagementSection.tsx:
  Line 595:                       type="password"


/work/.repos/alchemy-effect/examples/cloudflare-better-auth/public/index.html:
  Line 54:         type="password"


/work/.repos/effect/packages/effect/src/http-api/internal/httpApiScalar.ts:
  Line 7:   "/**\n * Minified by jsDelivr using Terser v5.39.0.\n * Original file: /npm/@scalar/api-reference@1.43.5/dist/browser/standalone.js\n *\n * Do NOT use SRI with dynamically generated files! More information: https://www.jsdelivr.com/using-sri-with-dynamic-files\n */\n!function(){\"use strict\";try{if(\"undefined\"!=typeof document){var e=document.createElement(\"style\");e.appendChild(document.createTextNode('.references-classic-header[data-v-9198d025]{display:flex;align-items:center;gap:12px;max-width:var(--refs-content-max-width);margin:auto;padding:
… (2555 more characters in traces.json.gz)
```

**shell** (completed)

```sh
git log --oneline -5 main -- apps/web/src/components/chat/SecretRequestCard.tsx; git log -3 --format='%H %s' HEAD; cat apps/web/src/components/ui/input.tsx | head -80
```

Output:

```
22463861c fix(web): clicking a secret request card focuses its field again (#26151)
9ad6c7ef8 fix(web,mobile): long links in secret requests wrap and can be copied (#26145)
9bc413892 refactor: flatten nested call chains (#26350)
e0b194021 feat(server): request_secret can save a CLI token to a private file (#24809)
8f26ed7e2 refactor: halve code comments and cap comment blocks at four lines (#21514)
273fbedffd7f7b438dc9c1476650c64b0e58f986 fix(web): screen readers no longer read out a secret typed into the request card
b18434e647cf38e92b6e57262cebd741cfed4745 fix(server): repair cutover test crypto import breaking main CI (#31630)
e66c3168a46743e97af7c48ca2da02a2fa9e6889 fix(threads): allow snoozing pending input requests (#20058)
import { Input as InputPrimitive } from "@base-ui/react/input";
import type * as React from "react";

import { cn } from "~/lib/utils";

type InputProps = Omit<InputPrimitive.Props & React.RefAttributes<HTMLInputElement>, "size"> & {
  size?: "sm" | "compact" | "default" | "lg" | number;
  font?: "default" | "mono";
  unstyled?: boolean;
  nativeInput?: boolean;
};

function Input({
  className,
  size = "default",
  font = "default",
  unstyled = false,
  nativeInput = false,
  ...props
}: InputProps) {
  const inputClassName = cn(
    "h-8.5 w-full min-w-0 rounded-[inherit] px-[calc(--spacing(3)-1px)] leading-8.5 outline-none placeholder:text-placeholder sm:h-7.5 sm:leading-7.5 [transition:background-color_5000000s_ease-in-out_0s]",
    size === "compact" && "h-7 px-[calc(--spacing(2.5)-1px)] text-xs leading-7 sm:h-7 sm:leading-7",
    size === "sm" && "h-7.5 px-[calc(--spacing(2.5)-1px)] leading-7.5 sm:h-6.5 sm:leading-6.5",
    size === "lg" && "h-9.5 leading-9.5 sm:h-8.5 sm:leading-8.5",
    props.type === "search" &&
      "[&::-webkit-search-cancel-button]:appearance-none [&::-webkit-search-decoration]:appearance-none [&::-webkit-search-results-button]:appearance-none [&::-webkit-search-results-decoration]:appearance-none",
    props.type === "number" &&
      "[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none",
    props.type === "file" &&
      "text-muted-foreground file:me-3 file:bg-transparent file:font-medium file:text-foreground file:text-sm",
  );
  let inputElement: React.ReactElement;

  if (nativeInput) {
    const { style, onValueChange: _onValueChange, ...nativeInputProps } = props;
    const nativeStyle = typeof style === "function" ? undefined : style;

    inputElement = (
      <input
        className={inputClassName}
        data-slot="input"
        size={typeof size === "number" ? size : undefined}
        style={nativeStyle}
        {...(nativeInputProps as React.ComponentProps<"input">)}
      />
    );
  } else {
    inputElement = (
      <InputPrimitive
        className={inputClassName}
        data-slot="input"
        size={typeof size === "number" ? size : undefined}
        {...props}
      />
    );
  }

  return (
    <span
      className={
        cn(
          !unstyled &&
            "relative inline-flex w-full rounded-lg border border-input bg-background not-dark:bg-clip-padding text-base text-foreground shadow-xs/5 ring-ring/24 transition-shadow before:pointer-events-none before:absolute before:inset-0 before:rounded-[calc(var(--radius-lg)-1px)] not-has-disabled:not-has-focus-visible:not-has-aria-invalid:before:shadow-[0_1px_--theme(--color-black/4%)] has-focus-visible:has-aria-invalid:border-destructive/64 has-focus-visible:has-aria-invalid:ring-destructive/16 has-aria-invalid:border-destructive/36 has-focus-visible:border-ring has-autofill:bg-foreground/4 has-disabled:opacity-64 has-[:disabled,:focus-visible,[aria-invalid]]:shadow-none has-focus-visible:ring-[3px] has-focus-visible:ring-inset sm:text-sm dark:bg-input/32 dark:has-autofill:bg-foreground/8 dark:has-aria-invalid:ring-destructive/24 dark:not-has-disabled:not-has-focus-visible:not-has-aria-invalid:before:shadow-[0_-1px_--theme
… (393 more characters in traces.json.gz)
```

## Turn 3

**shell** (completed)

```sh
sed -n 700,725p apps/web/src/components/settings/CodexSetupSection.tsx; sed -n 1818,1840p apps/web/src/components/settings/ScheduledTasksSettings.tsx; sed -n 588,610p apps/web/src/components/settings/AcpSessionManagementSection.tsx; sed -n 185,210p apps/web/src/components/desktop/SshPasswordPromptDialog.tsx; cat .review-history/apps/web/src/components/chat/SecretRequestCard.tsx.md
```

Output:

```
            ).then((connected) => {
              if (connected) setCallbackDraft({ flowId: submittedFlowId, value: "" });
            });
          }}
        >
          <div className="min-w-0 flex-1">
            <Input
              aria-label="ChatGPT sign-in redirect URL"
              type="password"
              autoComplete="off"
              placeholder="Paste the URL from the sign-in tab"
              value={callbackUrl}
              maxLength={16_384}
              disabled={pending || readOnly}
              onChange={(event) =>
                setCallbackDraft({ flowId: auth.flowId ?? "", value: event.target.value })
              }
            />
          </div>
          <Button
            variant="outline"
            type="submit"
            disabled={pending || readOnly || !callbackUrl.trim()}
          >
            Connect
          </Button>
                          <SelectItem value="hex">hex</SelectItem>
                          <SelectItem value="base64">base64</SelectItem>
                        </SelectPopup>
                      </Select>
                    </Field>
                    <Field label="Secret" htmlFor="scheduled-task-signature-secret">
                      <Input
                        id="scheduled-task-signature-secret"
                        type="password"
                        autoComplete="off"
                        value={draft.signatureSecret}
                        placeholder={
                          liveTask?.schedule.type === "webhook" && liveTask.webhook?.hasSecret
                            ? "Unchanged"
                            : "Shared secret"
                        }
                        onChange={(event) =>
                          setDraft((current) => ({
                            ...current,
                            signatureSecret: event.target.value,
                          }))
                        }
                      />
                        value={draft.baseUrl}
                        disabled={props.readOnly || savingProviderId !== null}
                        onValueChange={(value) => updateDraft({ baseUrl: value })}
                      />
                    </div>
                    <Input
                      size="sm"
                      type="password"
                      aria-label={`${provider.providerId} write-only headers JSON`}
                      placeholder='Write-only headers JSON, e.g. {"Authorization":"Bearer …"}'
                      value={draft.headers}
                      disabled={props.readOnly || savingProviderId !== null}
                      onValueChange={(value) => updateDraft({ headers: value })}
                    />
                  </div>
                );
              })}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
                  >
                    {isExpired ? "Expired" : remainingLabel}
                  </span>
                ) : null}
              </div>
              <Input
                ref={inputRef}
                autoComplete="current-password"
                disabled={isResponding || isExpired}
                name="ssh-password"
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            </div>
            {visibleResponseError ? (
              <p className="text-sm text-destructive">{visibleResponseError}</p>
            ) : (
              <p className="text-sm text-muted-foreground">
                SSH keys may replace a password, but your server can still require a verification
                code.
              </p>
            )}
          </form>
        </DialogPanel>
        <DialogFooter>
# apps/web/src/components/chat/SecretRequestCard.tsx

This note comes from main before 2026-10-27. "Lines changed later" means that the commented lines changed after the comment, not that a bug was
… (243 more characters in traces.json.gz)
```

## Turn 4

**grep** (completed)

```json
{
  "pattern": "(?i)save.*password|password manager|masked",
  "path": "docs"
}
```

Output:

```
Found 1 matches
/work/docs/operations/release.md:
  Line 623:     Keychain, password managers, phones, security keys) serve any site. Apple grants it as a

```

## Turn 5

I read the whole changed function, `PendingSecretRequestForm` in `apps/web/src/components/chat/SecretRequestCard.tsx`. Nothing outside the input changed. The submit, decline, in-flight, error and focus logic behaves the same. No web test checks this markup. The other uses of `-webkit-text-security` are in the server preview browser's redaction (`apps/server/src/preview/ServerBrowserPage.ts`), which handles both masked text fields and password fields. So the possible defects all come from the field now being a real `type="password"` input. I didn't run these in a browser; each one is based on how browsers are known to treat password fields.

1. **Chrome may store the secret as a saved password.** After a successful save, the code clears the field and the card is replaced by its "answered" row. To Chrome this looks like a successful login, so it can show "Save password?". If the user accepts, the secret ends up in Google Password Manager, and is synced if sync is on. `autocomplete="off"` doesn't stop this. The extension opt-out attributes (`data-1p-ignore` etc.) don't cover Chrome's own manager.
2. **Saved logins may be offered and filled into the field.** Browsers offer saved credentials for a lone password field even with `autocomplete="off"`. On `localhost`, `app.t3.codes` or a LAN address there are often saved passwords. Clicking the card focuses the field, which opens the suggestion list. A user who picks one sends an unrelated login password to the agent, and it is written to the requested file. Safari's keychain prompts are a similar risk.
3. **Insecure-connection warnings on plain-HTTP remote access.** Remote use over a LAN or Tailscale address is often plain `http://`. Browsers mark password fields there as insecure: Chrome shows "Not secure" in the address bar, and Firefox can show a "connection is not secure" warning over the field when it gets focus. The old text field didn't trigger these warnings.

```json
{"candidates": [{"file": "apps/web/src/components/chat/SecretRequestCard.tsx", "line": 128, "title": "Password-type secret field lets Chrome offer to save the agent secret in its password manager", "body": "Trigger: in Chrome, the user types a secret and clicks 'Save securely'. On success, send() calls setSecret(\"\") and the card turns into the answered WorkLogRow, so the password field is cleared and removed. Chrome treats that as a successful login and may show 'Save password?'. Chrome's own manager does not always honour autocomplete=\"off\", and data-1p-ignore / data-lpignore / data-bwignore only cover extensions. Wrong result: the API key or token the agent asked for can end up in Google Password Manager (synced if sync is on), saved as a login for the T3 origin. That is the leak #15907 avoided by using a CSS-masked text field. The PR description admits the risk but leaves it in.", "sure": 3}, {"file": "apps/web/src/components/chat/SecretRequestCard.tsx", "line": 129, "title": "Browsers can offer and fill saved site logins into the lone password field, sending the wrong secret to the agent", "body": "Trigger: the user has a saved password for the T3 origin (localhost:<port>, app.t3.codes, a LAN or Tailscale host), which is common for localhost. A lone input[type=password] is treated as a login field, and browsers ignore autocomplete=\"off\" on password fields for autofill suggestions. Clicking anywhere on the card focuses the field (form onClick), which opens the credential suggestion list; Safari can also show keychain prompts. Wrong result: one click fills an unrelated login password, and 'Save securely' sends it to the server, which writes it to the file or env the agent asked for. The old type=text field never got credential suggestions. autoComplete=\"new-password\" or another mitigation was not considered.", "sure": 2}, {"file": "apps/web/src/components/chat/SecretRequestCard.tsx", "line": 128, "title": "Password input triggers insecure-password warnings on plain-HTTP remote access", "body": "Trigger: remote access is often over plain http:// (LAN IP or Tailscale 100.x without HTTPS), which the AGENTS.md 'remote ready' rule says must be supported. Once a pending secret request shows an input[type=password], Chrome marks the page 'Not secure' in the address bar and Firefox can show its 'connection is not secure' warning over the field when it gets focus. Wrong result: an alarming warning covers or sits next to the field during normal remote use, which the old type=text field did not cause.", "sure": 2}]}
```
