# Session 5: sweep

Model: anthropic/claude-opus-5-5 (high). Time: 1.9 min. Tokens: 28 input, 389283 cached, 10152 output.

## Prompt

````markdown
You are the last reviewer of pull request #30383 in pingdotgg/t3code. Other reviewers already went through the change; their candidates are listed below. Your job is the gaps: find the defects that are not on that list. Another reviewer verifies every candidate afterwards, so a wrong candidate costs nothing and a missed bug is the expensive mistake. Return every candidate with a nameable failure scenario, even when you are unsure.

# Pull request

fix(gitlab): bot authors are flagged as bots

## Problem

GitLab comments from bots are never hidden by the "Bot comments" filter. The adapter reads notes over REST, and REST note authors carry no bot field, so `isBot` is never set. Closes #30382.

## Change

The adapter already sends one GraphQL query per activity read, for reactions (`AWARD_EMOJI_GRAPHQL_QUERY`), and it walks every note. Its note nodes now also ask for `author { username bot }`, so this costs no extra request. The decoder collects the bot usernames and the provider sets `isBot` on matching comment and thread comment authors. That mirrors how the GitHub provider marks bots by login.

The flag only comes from GitLab's own `bot` field, which covers project and group access tokens, service accounts and GitLab's built-in bots. No username guessing.

## Scope and approval

Small fix for an obvious gap: the filter exists on every host, and the GitLab adapter never fed it. Tracked in #30382.

## Verification

- New tests fail on main and pass here: the decoder collects bot authors from the GraphQL page, and the provider flags bot authors in the conversation and in review threads.
- `vp run check:changed`: format, lint, knip, typecheck (11 packages) and tests (136) pass.
- Manual, web dev build against [gitlab-org/gitlab!267288](https://gitlab.com/gitlab-org/gitlab/-/merge_requests/267288), "Bot comments" unchecked:

| Before | After |
|---|---|
| _(before.png)_ "Comments (5)", all shown | _(after.png)_ "3 hidden", only the two human comments |

Mobile reads the same `isBot` flag (`pullRequestActivityFilter.ts`) and needs no change. Not checked on a device.

Fixed by Claude Opus 5.5 in Claude Code, running inside T3 Code.

🤖 Generated with [Claude Code](https://claude.com/claude-code)


# Repository

The working directory is pingdotgg/t3code at commit a69442796560c142f609a97adc4155b53a555100, the head of this pull request. The branch `main` is at 260297b55fc97c5b10ff55511967f6d20c622e54, where the pull request starts. The changes to review are `git diff main...HEAD`, shown under "Diff" below. You can read any file, run commands and tests, read the git history and use the web. GitHub and its mirrors are blocked. `rg` (ripgrep) is installed. Dependencies are installed: when a suspicion can be tested, write a few lines under `/tmp/hunt` or a small test beside the code and run it with the repository's test runner, then delete what you added.

# Diff

```diff
diff --git a/packages/source-control-gitlab/src/server/GitLabPullRequestCli.ts b/packages/source-control-gitlab/src/server/GitLabPullRequestCli.ts
index ba8710f82..a28d72afb 100644
--- a/packages/source-control-gitlab/src/server/GitLabPullRequestCli.ts
+++ b/packages/source-control-gitlab/src/server/GitLabPullRequestCli.ts
@@ -461,6 +461,7 @@ export class GitLabPullRequestCli extends Context.Service<
       {
         readonly reactions: ReadonlyArray<PullRequestReaction>;
         readonly reactionsByNoteId: ReadonlyMap<string, ReadonlyArray<PullRequestReaction>>;
+        readonly botLogins: ReadonlySet<string>;
       },
       GitLabPullRequestCliError
     >;
@@ -1086,11 +1087,13 @@ export const make = Effect.gen(function* () {
     readonly collected: {
       readonly reactions: ReadonlyArray<PullRequestReaction>;
       readonly reactionsByNoteId: Map<string, ReadonlyArray<PullRequestReaction>>;
+      readonly botLogins: Set<string>;
     } | null;
   }): Effect.Effect<
     {
       readonly reactions: ReadonlyArray<PullRequestReaction>;
       readonly reactionsByNoteId: ReadonlyMap<string, ReadonlyArray<PullRequestReaction>>;
+      readonly botLogins: ReadonlySet<string>;
     },
     GitLabPullRequestCliError
   > =>
@@ -1123,9 +1126,11 @@ export const make = Effect.gen(function* () {
         const collected = input.collected ?? {
           reactions: decoded.success.reactions,
           reactionsByNoteId: new Map<string, ReadonlyArray<PullRequestReaction>>(),
+          botLogins: new Set<string>(),
         };
         for (const [id, reactions] of decoded.success.reactionsByNoteId)
           collected.reactionsByNoteId.set(id, reactions);
+        for (const login of decoded.success.botLogins) collected.botLogins.add(login);
         return decoded.success.nextCursor === null || input.page >= CONVERSATION_PAGES
           ? Effect.succeed(collected)
           : awardsPage({
diff --git a/packages/source-control-gitlab/src/server/GitLabPullRequestProvider.test.ts b/packages/source-control-gitlab/src/server/GitLabPullRequestProvider.test.ts
index dbf25b531..e69805d9c 100644
--- a/packages/source-control-gitlab/src/server/GitLabPullRequestProvider.test.ts
+++ b/packages/source-control-gitlab/src/server/GitLabPullRequestProvider.test.ts
@@ -484,7 +484,8 @@ describe("optional activity reads", () => {
     listNotes: () => Effect.succeed({ comments: [comment], truncated: false }),
     listCommits: () => Effect.succeed([commit]),
     listDiscussions: () => Effect.succeed({ threads: [], truncated: false }),
-    listReactions: () => Effect.succeed({ reactions: [], reactionsByNoteId: new Map() }),
+    listReactions: () =>
+      Effect.succeed({ reactions: [], reactionsByNoteId: new Map(), botLogins: new Set<string>() }),
   };
   const context = {
     operation: "execute" as const,
@@ -561,6 +562,55 @@ describe("optional activity reads", () => {
       });
     }),
   );
+
+  it.effect("flags comments by bot authors as bots, in the conversation and in threads", () =>
+    Effect.gen(function* () {
+      const bot = { login: "project_1_bot_abc", name: "Review bot", avatarUrl: null };
+      const human = { login: "julius", name: null, avatarUrl: null };
+      const provider = yield* make.pipe(
+        Effect.provide(
+          Layer.mock(GitLabPullRequestCli.GitLabPullRequestCli)({
+            ...reads,
+            listNotes: () =>
+              Effect.succeed({
+                comments: [
+                  { ...comment, author: bot },
+                  { ...comment, id: "43", author: human },
+                ],
+                truncated: false,
+              }),
+            listDiscussions: () =>
+              Effect.succeed({
+                threads: [
+                  {
+                    id: "d1",
+                    path: "a.ts",
+                    line: 1,
+                    side: "right" as const,
+                    isResolved: false,
+                    isOutdated: false,
+                    comments: [
+                      { id: "44", author: bot, body: "x", createdAt: comment.createdAt, url: null },
+                    ],
+                  },
+                ],
+                truncated: false,
+              }),
+            listReactions: () =>
+              Effect.succeed({
+                reactions: [],
+                reactionsByNoteId: new Map(),
+                botLogins: new Set([bot.login]),
+              }),
+          }),
+        ),
+      );
+
+      const activity = yield* provider.getChangeRequestActivity(reference);
+      expect(activity.comments.map((entry) => entry.author?.isBot)).toEqual([true, undefined]);
+      expect(activity.reviewThreads[0]?.comments[0]?.author?.isBot).toBe(true);
+    }),
+  );
 });
 
 describe("review decisions", () => {
diff --git a/packages/source-control-gitlab/src/server/GitLabPullRequestProvider.ts b/packages/source-control-gitlab/src/server/GitLabPullRequestProvider.ts
index 9935bf17a..1024c526d 100644
--- a/packages/source-control-gitlab/src/server/GitLabPullRequestProvider.ts
+++ b/packages/source-control-gitlab/src/server/GitLabPullRequestProvider.ts
@@ -4,6 +4,7 @@ import * as Duration from "effect/Duration";
 import * as Effect from "effect/Effect";
 import * as Exit from "effect/Exit";
 import type {
+  PullRequestActor,
   PullRequestCapabilities,
   PullRequestReaction,
   PullRequestReviewDecision,
@@ -328,28 +329,37 @@ export const make = Effect.gen(function* () {
           recoverRead(cli.listReactions(input), {
             reactions: [] as ReadonlyArray<PullRequestReaction>,
             reactionsByNoteId: new Map<string, ReadonlyArray<PullRequestReaction>>(),
+            botLogins: new Set<string>(),
           }),
         ],
         { concurrency: 4 },
       ).pipe(
         Effect.mapError(fail("getChangeRequestActivity")),
-        Effect.map(([notes, commits, discussions, awards]): ProviderChangeRequestActivity => ({
-          reactions: awards.reactions,
-          comments: notes.comments.map((comment) => ({
-            ...comment,
-            reactions: awards.reactionsByNoteId.get(comment.id) ?? [],
-          })),
-          commentCount: notes.comments.length,
-          commentsTruncated: notes.truncated || discussions.truncated,
-          reviewThreads: discussions.threads.map((thread) => ({
-            ...thread,
-            comments: thread.comments.map((comment) => ({
+        Effect.map(([notes, commits, discussions, awards]): ProviderChangeRequestActivity => {
+          const withBotFlag = (author: PullRequestActor | null) =>
+            author !== null && awards.botLogins.has(author.login)
+              ? { ...author, isBot: true }
+              : author;
+          return {
+            reactions: awards.reactions,
+            comments: notes.comments.map((comment) => ({
               ...comment,
+              author: withBotFlag(comment.author),
               reactions: awards.reactionsByNoteId.get(comment.id) ?? [],
             })),
-          })),
-          commits,
-        })),
+            commentCount: notes.comments.length,
+            commentsTruncated: notes.truncated || discussions.truncated,
+            reviewThreads: discussions.threads.map((thread) => ({
+              ...thread,
+              comments: thread.comments.map((comment) => ({
+                ...comment,
+                author: withBotFlag(comment.author),
+                reactions: awards.reactionsByNoteId.get(comment.id) ?? [],
+              })),
+            })),
+            commits,
+          };
+        }),
       ),
 
     // Straight from the host, never the shared read: this is what a write is refused or let
diff --git a/packages/source-control-gitlab/src/server/gitLabMergeRequestJson.test.ts b/packages/source-control-gitlab/src/server/gitLabMergeRequestJson.test.ts
index 371c2e3f3..60807c55f 100644
--- a/packages/source-control-gitlab/src/server/gitLabMergeRequestJson.test.ts
+++ b/packages/source-control-gitlab/src/server/gitLabMergeRequestJson.test.ts
@@ -494,7 +494,7 @@ describe("merge request viewer fields", () => {
 });
 
 describe("decodeAwardEmojiJson", () => {
-  it("reads MR-level awards, keys per-note awards by the REST id inside their gid, and ignores an award outside the eight", () => {
+  it("reads MR-level awards, keys per-note awards by the REST id inside their gid, ignores an award outside the eight, and collects bot note authors", () => {
     const result = expectSuccess(
       decodeAwardEmojiJson(
         JSON.stringify({
@@ -513,10 +513,12 @@ describe("decodeAwardEmojiJson", () => {
                   nodes: [
                     {
                       id: "gid://gitlab/DiffNote/42",
+                      author: { username: "julius", bot: false },
                       awardEmoji: { nodes: [{ name: "heart", user: { username: "julius" } }] },
                     },
                     {
                       id: "gid://gitlab/Note/7",
+                      author: { username: "project_278964_bot_89f97e2c", bot: true },
                       awardEmoji: {
                         nodes: [{ name: "partyparrot", user: { username: "bilal" } }],
                       },
@@ -536,6 +538,7 @@ describe("decodeAwardEmojiJson", () => {
     expect([...result.reactionsByNoteId]).toEqual([
       ["42", [{ content: "heart", count: 1, actors: ["julius"], viewerHasReacted: false }]],
     ]);
+    expect([...result.botLogins]).toEqual(["project_278964_bot_89f97e2c"]);
     expect(result.nextCursor).toBeNull();
   });
 
diff --git a/packages/source-control-gitlab/src/server/gitLabMergeRequestJson.ts b/packages/source-control-gitlab/src/server/gitLabMergeRequestJson.ts
index 79ab379ff..bb13449b8 100644
--- a/packages/source-control-gitlab/src/server/gitLabMergeRequestJson.ts
+++ b/packages/source-control-gitlab/src/server/gitLabMergeRequestJson.ts
@@ -767,7 +767,7 @@ export const AWARD_EMOJI_GRAPHQL_QUERY = `query($fullPath: ID!, $iid: String!, $
       awardEmoji { nodes { name user { username } } }
       notes(first: 100, after: $cursor) {
         pageInfo { hasNextPage endCursor }
-        nodes { id awardEmoji { nodes { name user { username } } } }
+        nodes { id author { username bot } awardEmoji { nodes { name user { username } } } }
       }
     }
   }
@@ -819,6 +819,15 @@ const RawAwardEmojiPageSchema = Schema.Struct({
                     Schema.NullOr(
                       Schema.Struct({
                         id: Schema.optional(Schema.NullOr(Schema.String)),
+                        // REST note authors carry no bot flag; GraphQL's does.
+                        author: Schema.optional(
+                          Schema.NullOr(
+                            Schema.Struct({
+                              username: Schema.optional(Schema.NullOr(Schema.String)),
+                              bot: Schema.optional(Schema.NullOr(Schema.Boolean)),
+                            }),
+                          ),
+                        ),
                         awardEmoji: RawAwardEmojiNodesSchema,
                       }),
                     ),
@@ -873,6 +882,7 @@ function noteIdOf(gid: string | null | undefined): string | null {
 export interface GitLabAwardEmojiPage {
   readonly reactions: ReadonlyArray<PullRequestReaction>;
   readonly reactionsByNoteId: ReadonlyMap<string, ReadonlyArray<PullRequestReaction>>;
+  readonly botLogins: ReadonlySet<string>;
   readonly nextCursor: string | null;
 }
 
@@ -887,7 +897,10 @@ export function decodeAwardEmojiJson(
   const viewer = trimmed(data.currentUser?.username);
   const mergeRequest = data.project?.mergeRequest;
   const reactionsByNoteId = new Map<string, ReadonlyArray<PullRequestReaction>>();
+  const botLogins = new Set<string>();
   for (const node of mergeRequest?.notes?.nodes ?? []) {
+    const author = trimmed(node?.author?.username);
+    if (author !== null && node?.author?.bot === true) botLogins.add(author);
     const id = noteIdOf(node?.id);
     if (id === null) continue;
     const reactions = toReactions(node?.awardEmoji, viewer);
@@ -897,6 +910,7 @@ export function decodeAwardEmojiJson(
   return Result.succeed({
     reactions: toReactions(mergeRequest?.awardEmoji, viewer),
     reactionsByNoteId,
+    botLogins,
     nextCursor: pageInfo?.hasNextPage === true ? (trimmed(pageInfo.endCursor) ?? null) : null,
   });
 }
```

# Already reported

[0] packages/source-control-gitlab/src/server/GitLabPullRequestCli.ts:1134 Bot detection stops before all displayed thread comments are covered
GraphQL pagination stops after 1,000 notes, but the REST discussions endpoint pages by discussion and returns all notes within each discussion. For example, if an early discussion contains more than 1,000 notes and a bot first replies after the GraphQL cutoff, that reply can still appear in reviewThreads without isBot and remains visible when bot comments are hidden. The provider test uses a bot also present in the conversation, so it does not exercise this mismatch.

[1] packages/source-control-gitlab/src/server/GitLabPullRequestProvider.ts:340 Match GitLab usernames without regard to case
The bot-login lookup is case-sensitive even though the existing GitLab reaction test explicitly notes that GitLab is not consistent about username case. If REST returns an author's login with different casing from GraphQL's username, the set lookup fails and the bot's comment remains visible with the bot filter enabled. The new test uses identical casing in both responses.

[2] packages/source-control-gitlab/src/server/GitLabPullRequestCli.ts:1133 Bot lookup can stop before comments returned by the discussions endpoint
The GraphQL read stops after 1,000 notes, but REST discussions are paginated by discussion and return all notes within each discussion. For example, a bot reply after the first 1,000 notes can still appear in a returned review thread while its author is absent from botLogins, so the bot-comments filter leaves it visible. GitLab's GraphQL notes resolver also includes related commit notes, which can consume the limit before MR comments that REST returns. Neither case is represented by the mocked provider test.

[3] packages/source-control-gitlab/src/server/GitLabPullRequestProvider.ts:340 Match GitLab bot usernames case-insensitively
If REST and GraphQL spell the same bot username with different casing, the exact Set lookup misses and the bot's comments remain visible. The existing reaction decoder explicitly compares GitLab usernames case-insensitively because GitLab is not consistent about case, but this new cross-API join does not normalize either side.

[4] packages/source-control-gitlab/src/server/GitLabPullRequestProvider.ts:332 A failed optional reaction read silently disables bot filtering
If the GraphQL reactions request fails with a recoverable error, REST comments and discussions still load, but the fallback supplies an empty bot set. Consequently every bot comment remains visible even with bot comments disabled, with no indication that classification failed. The existing optional-read test exercises this failure path only with an authorless comment and therefore does not expose the new behavior.

[5] packages/source-control-gitlab/src/server/GitLabPullRequestCli.ts:1134 Bot lookup stops before all returned thread comments are covered
For a merge request with more than 1,000 notes, the GraphQL read stops after ten pages, but the REST discussion read pages discussions rather than individual notes and returns every comment in each fetched discussion. A bot whose only comment falls beyond the GraphQL limit can therefore still appear in a returned review thread without `isBot`, so the Bot comments filter leaves that thread visible. This can happen even when the discussion read itself is not truncated. The new provider test mocks the bot login as already known and does not exercise this mismatch.

[6] packages/source-control-gitlab/src/server/GitLabPullRequestCli.ts:1134 Bot detection stops before all returned thread comments
The GraphQL read stops after 1,000 individual notes, but the REST discussions read pages discussions rather than notes and returns all replies within each discussion. If an early review thread has a bot reply after the first 1,000 notes, that reply can be present in reviewThreads while its author is absent from botLogins, so the Bot comments filter leaves it visible. The provider does not indicate that bot classification was truncated.

[7] packages/source-control-gitlab/src/server/GitLabPullRequestCli.ts:1133 A later GraphQL page failure discards bot authors already collected
If the first GraphQL page succeeds and a subsequent page fails with a recoverable error, awardsPage fails instead of returning its accumulated botLogins. The provider's recoverRead then substitutes an empty set, so even bot comments from the successful first page become visible with Bot comments disabled. A failure fetching later reactions thus hides already-obtained author classifications.

[8] packages/source-control-gitlab/src/server/GitLabPullRequestProvider.ts:340 Match GitLab usernames case-insensitively
The bot set is populated from GraphQL usernames but matched exactly against REST usernames. If GitLab returns different casing for the same account across those reads, the author is not flagged and its comments remain visible. The existing reaction decoder explicitly compares usernames case-insensitively because GitLab is not consistent about case.

# Your pass

Read the diff and the whole enclosing function of each hunk yourself. Do not re-report, re-derive or re-confirm anything on the list above; a candidate is new only when its trigger or its wrong result differs from every listed one. Use these ways of looking, and spend your time where the list is thin:

- Read every hunk of the diff. Then read the whole enclosing function of each hunk, not only the changed lines. For every line ask: what input, state, timing or platform makes this line wrong? Look for inverted or incomplete conditions, off-by-one, a missing await, a falsy value treated as absent, the wrong variable after a copy-paste, an error swallowed where it should propagate, a value read before it is set. Two principles apply everywhere: anything shown to a user or stored as a result must be computed from what happened, not from what was requested; and a stand-in for real code (a mock, stub or fixture) must behave like the thing it replaces in every way a test depends on.
- For every line the diff deletes or replaces, name the check or behavior it enforced, then find where the new code enforces it again. If nowhere, that is a candidate: a dropped guard, a lost error path, a narrowed validation, a deleted test case. Then apply the sibling principle: a guard that protects one way of reaching a state must protect every way of reaching it. For each guard the change adds or keeps, list the other paths that reach the same state and check each one.
- For every function the diff changes or adds, `rg` its name and list every caller and every callee. Read each caller: does the new precondition, return shape, error or ordering break it? Read each callee: does the change call something that cannot handle this input? Apply the specificity principle: a check must be as specific as the action it guards. When the code checks a general property and then performs a specific operation, enumerate every target that passes the check and confirm each supports that operation. Also look for code that is written and tested but reached by nothing in production.
- For every condition the change adds or changes, enumerate the states its inputs can be in and check each: absent, empty, default, repeated, stale, unauthorized, disabled, concurrent, reordered, partially failed. Three principles need a direct question each time they apply. Attribution: when several operations run together and one result is handled afterwards, the handler must know which operation it came from; ask what each possible source does to the handling, and whether a less important failure can hide a more important result. Aggregation: when a value is computed from several items, every decision about those items must use it; a decision that reads one item while a combined value exists is a candidate. Lifetime: state that belongs to one lifetime must start fresh when the next begins; anything kept in a longer-lived scope than the thing it describes is a candidate. Shared or saved state gets one more question: what else reads or writes it, and when?

Go through every changed file before you answer. Test code, mocks and evaluation harnesses are in scope.

# Rules

1. The evaluation is frozen at 2026-11-03T21:56:12+01:00, when this commit was pushed for review.
2. Do not read the review comments, discussion or later commits of pull request #30383, on GitHub or anywhere else.
3. Do not use content created after 2026-11-03T21:56:12+01:00.
4. Your full trace is published and checked against these rules.

# Output

End your answer with one JSON code block, and nothing after it:

```json
{"candidates": [{"file": "path/from/repository/root", "line": 123, "title": "one line", "body": "the trigger, the wrong result, and the evidence you have", "sure": 3}]}
```

`sure` is 1 to 5. An empty list is a valid answer only after you went through every changed file.

````

## Turn 1

**shell** (completed)

```sh
cd packages/source-control-gitlab/src/server && sed -n 1060,1150p GitLabPullRequestCli.ts && sed -n 750,920p gitLabMergeRequestJson.ts
```

Output:

```
                command: "glab",
                cwd: input.cwd,
                operation: "listReviewerCandidates",
                cause: decoded.failure,
              }),
            );
      }),
    );

  const awardSubjectPath = (input: {
    readonly repository: string;
    readonly number: number;
    readonly noteId?: string | undefined;
  }) => {
    const mergeRequest = `projects/${projectPath(input.repository)}/merge_requests/${input.number}`;
    return input.noteId === undefined
      ? `${mergeRequest}/award_emoji`
      : `${mergeRequest}/notes/${encodeURIComponent(input.noteId)}/award_emoji`;
  };

  const awardsPage = (input: {
    readonly cwd: string;
    readonly host?: string | undefined;
    readonly repository: string;
    readonly number: number;
    readonly cursor: string | null;
    readonly page: number;
    readonly collected: {
      readonly reactions: ReadonlyArray<PullRequestReaction>;
      readonly reactionsByNoteId: Map<string, ReadonlyArray<PullRequestReaction>>;
      readonly botLogins: Set<string>;
    } | null;
  }): Effect.Effect<
    {
      readonly reactions: ReadonlyArray<PullRequestReaction>;
      readonly reactionsByNoteId: ReadonlyMap<string, ReadonlyArray<PullRequestReaction>>;
      readonly botLogins: ReadonlySet<string>;
    },
    GitLabPullRequestCliError
  > =>
    api({
      cwd: input.cwd,
      host: input.host,
      path: "graphql",
      method: "POST",
      stdin: JSON.stringify({
        query: AWARD_EMOJI_GRAPHQL_QUERY,
        variables: {
          fullPath: input.repository,
          iid: String(input.number),
          cursor: input.cursor,
        },
      }),
    }).pipe(
      Effect.flatMap((result) => {
        const decoded = decodeAwardEmojiJson(result.stdout.trim());
        if (!Result.isSuccess(decoded)) {
          return Effect.fail(
            new GitLabMergeRequestReadError({
              command: "glab",
              cwd: input.cwd,
              operation: "listReactions",
              cause: decoded.failure,
            }),
          );
        }
        const collected = input.collected ?? {
          reactions: decoded.success.reactions,
          reactionsByNoteId: new Map<string, ReadonlyArray<PullRequestReaction>>(),
          botLogins: new Set<string>(),
        };
        for (const [id, reactions] of decoded.success.reactionsByNoteId)
          collected.reactionsByNoteId.set(id, reactions);
        for (const login of decoded.success.botLogins) collected.botLogins.add(login);
        return decoded.success.nextCursor === null || input.page >= CONVERSATION_PAGES
          ? Effect.succeed(collected)
          : awardsPage({
              ...input,
              cursor: decoded.success.nextCursor,
              page: input.page + 1,
              collected,
            });
      }),
    );

  /** The stats connection hands back one page, so a repository's rows are asked for 100 at a time. */
  const STAT_IIDS_PER_REQUEST = 100;

  const graphqlRead = <A>(input: {
    readonly cwd: string;
    readonly host?: string | undefined;
  rocket: "rocket",
  eyes: "eyes",
};

const CONTENT_BY_GITLAB_AWARD: Readonly<Record<string, PullRequestReactionContent>> =
  Object.fromEntries(
    Object.entries(GITLAB_AWARD_BY_CONTENT).map(([content, name]) => [name, content]),
  ) as Readonly<Record<string, PullRequestReactionContent>>;

export function gitLabAwardName(content: PullRequestReactionContent): string {
  return GITLAB_AWARD_BY_CONTENT[content];
}

export const AWARD_EMOJI_GRAPHQL_QUERY = `query($fullPath: ID!, $iid: String!, $cursor: String) {
  currentUser { username }
  project(fullPath: $fullPath) {
    mergeRequest(iid: $iid) {
      awardEmoji { nodes { name user { username } } }
      notes(first: 100, after: $cursor) {
        pageInfo { hasNextPage endCursor }
        nodes { id author { username bot } awardEmoji { nodes { name user { username } } } }
      }
    }
  }
}`;

const RawAwardEmojiNodesSchema = Schema.optional(
… (5046 more characters in traces.json.gz)
```

## Turn 2

**shell** (completed)

```sh
rg -n "isBot" --type ts -g '!*.test.*' | head -50; rg -n "listReactions|botLogins" --type ts
```

Output:

```
packages/contracts/src/pullRequest.ts:82:  isBot: Schema.optional(Schema.Boolean),
packages/source-control-github/src/server/gitHubPullRequestJson.ts:406:        ...(raw?.__typename === "Bot" ? { isBot: true } : {}),
packages/source-control-github/src/server/gitHubPullRequestJson.ts:1335:    if (login !== null && toActor(raw)?.isBot) botLogins.add(login);
packages/source-control-github/src/server/GitHubPullRequestProvider.ts:155:  if (botLogins?.has(actor.login)) actor = { ...actor, isBot: true };
packages/source-control-gitlab/src/server/GitLabPullRequestProvider.ts:341:              ? { ...author, isBot: true }
packages/source-control-gitcafe/src/server/gitCafePullRequestJson.ts:311:      ? { isBot: true }
apps/web/src/components/pullRequest/pullRequestDetail.logic.ts:639:          comment.author?.isBot !== true ||
apps/mobile/src/features/pull-requests/pullRequestActivityFilter.ts:17:function isBot(actor: PullRequestActor | null) {
apps/mobile/src/features/pull-requests/pullRequestActivityFilter.ts:18:  return actor?.isBot === true;
apps/mobile/src/features/pull-requests/pullRequestActivityFilter.ts:48:              thread.comments.some((comment) => !isBot(comment.author))),
apps/mobile/src/features/pull-requests/pullRequestActivityFilter.ts:59:            (filter.bots || !isBot(comment.author) || isVerdict(comment.reviewState)) &&
apps/mobile/src/features/pull-requests/PullRequestDescription.tsx:17:import { isBotBadgeImage } from "./botBadgeImages";
apps/mobile/src/features/pull-requests/PullRequestDescription.tsx:40:      attachments: content.attachments.filter((attachment) => !isBotBadgeImage(attachment.uri)),
apps/mobile/src/features/pull-requests/botBadgeImages.ts:43:export function isBotBadgeImage(href: string) {
packages/source-control-gitlab/src/server/GitLabPullRequestProvider.test.ts:487:    listReactions: () =>
packages/source-control-gitlab/src/server/GitLabPullRequestProvider.test.ts:488:      Effect.succeed({ reactions: [], reactionsByNoteId: new Map(), botLogins: new Set<string>() }),
packages/source-control-gitlab/src/server/GitLabPullRequestProvider.test.ts:550:            listReactions: () => Effect.fail(new GitLabCli.GitLabCliCommandError(context)),
packages/source-control-gitlab/src/server/GitLabPullRequestProvider.test.ts:599:            listReactions: () =>
packages/source-control-gitlab/src/server/GitLabPullRequestProvider.test.ts:603:                botLogins: new Set([bot.login]),
packages/source-control-gitlab/src/server/gitLabMergeRequestJson.test.ts:541:    expect([...result.botLogins]).toEqual(["project_278964_bot_89f97e2c"]);
packages/source-control-gitlab/src/server/GitLabPullRequestProvider.ts:329:          recoverRead(cli.listReactions(input), {
packages/source-control-gitlab/src/server/GitLabPullRequestProvider.ts:332:            botLogins: new Set<string>(),
packages/source-control-gitlab/src/server/GitLabPullRequestProvider.ts:340:            author !== null && awards.botLogins.has(author.login)
packages/source-control-gitlab/src/server/gitLabMergeRequestJson.ts:885:  readonly botLogins: ReadonlySet<string>;
packages/source-control-gitlab/src/server/gitLabMergeRequestJson.ts:900:  const botLogins = new Set<string>();
packages/source-control-gitlab/src/server/gitLabMergeRequestJson.ts:903:    if (author !== null && node?.author?.bot === true) botLogins.add(author);
packages/source-control-gitlab/src/server/gitLabMergeRequestJson.ts:913:    botLogins,
packages/source-control-gitlab/src/server/GitLabPullRequestCli.ts:455:    readonly listReactions: (input: {
packages/source-control-gitlab/src/server/GitLabPullRequestCli.ts:464:        readonly botLogins: ReadonlySet<string>;
packages/source-control-gitlab/src/server/GitLabPullRequestCli.ts:1090:      readonly botLogins: Set<string>;
packages/source-control-gitlab/src/server/GitLabPullRequestCli.ts:1096:      readonly botLogins: ReadonlySet<string>;
packages/source-control-gitlab/src/server/GitLabPullRequestCli.ts:1121:              operation
… (2442 more characters in traces.json.gz)
```

## Turn 3

**shell** (completed)

```sh
sed -n 600,680p apps/web/src/components/pullRequest/pullRequestDetail.logic.ts; sed -n 1,80p apps/mobile/src/features/pull-requests/pullRequestActivityFilter.ts; sed -n 280,330p packages/source-control-gitlab/src/server/GitLabPullRequestProvider.ts; sed -n 1395,1420p packages/source-control-gitlab/src/server/GitLabPullRequestCli.ts
```

Output:

```
    ) {
      items.push(threads[next++]!);
    }
    items.push({ kind: "comment", id: comment.id, createdAt: comment.createdAt, comment });
  }
  items.push(...threads.slice(next));
  return items;
}

export function pullRequestConversationItemComments(
  item: PullRequestConversationItem,
): ReadonlyArray<PullRequestComment> {
  return item.kind === "comment" ? [item.comment] : [item.root, ...item.replies];
}

export function isPullRequestCommentFinished(
  comment: PullRequestComment,
  thread?: PullRequestReviewThread,
): boolean {
  return (
    thread?.isResolved === true || pullRequestReviewOutcome(comment.reviewState) === "dismissed"
  );
}

function isPullRequestVerdict(reviewState: string | null): boolean {
  const outcome = pullRequestReviewOutcome(reviewState);
  return outcome === "approved" || outcome === "changes-requested";
}

export function filterPullRequestConversationItems(
  items: ReadonlyArray<PullRequestConversationItem>,
  filter: { readonly bots: boolean; readonly resolved: boolean },
): ReadonlyArray<PullRequestConversationItem> {
  return items.filter((item) =>
    // Matching any member keeps the finding beside a human reply to a bot.
    pullRequestConversationItemComments(item).some(
      (comment) =>
        // A bot's approval or change request is a verdict, not chatter.
        (filter.bots ||
          comment.author?.isBot !== true ||
          isPullRequestVerdict(comment.reviewState)) &&
        (filter.resolved ||
          !isPullRequestCommentFinished(comment, item.kind === "thread" ? item.thread : undefined)),
    ),
  );
}

export function pagePullRequestConversationItems(
  items: ReadonlyArray<PullRequestConversationItem>,
  count: number,
): { readonly shown: ReadonlyArray<PullRequestConversationItem>; readonly hidden: number } {
  const shown = items.slice(Math.max(0, items.length - count));
  return { shown, hidden: items.length - shown.length };
}

/**
 * Merged wins over closed: GitHub sets both timestamps on a merge, and reporting "closed" for a
 * merged pull request would misstate what happened.
 */
export function buildPullRequestTimeline(
  detail: Pick<
    PullRequestDetailView,
    "provider" | "createdAt" | "author" | "commits" | "comments" | "mergedAt" | "closedAt"
  > &
    Partial<Pick<PullRequestDetailView, "reviewThreads">>,
): ReadonlyArray<PullRequestTimelineEvent> {
  const term = sourceControlClients.get(detail.provider).changeRequest.singular;
  return [
    {
      id: "created",
      at: detail.createdAt,
      kind: "opened" as const,
      title: `opened this ${term}`,
      body: null,
      markdown: false,
      url: null,
      actor: detail.author,
      commitAuthors: [],
      additions: null,
      deletions: null,
      path: null,
import type { PullRequestActivity, PullRequestActor } from "@t3tools/contracts";

export interface ActivityFilter {
  readonly kind: "all" | "comments" | "commits";
  readonly bots: boolean;
  readonly resolved: boolean;
  readonly newestFirst: boolean;
}

export const DEFAULT_ACTIVITY_FILTER: ActivityFilter = {
  kind: "all",
  bots: false,
  resolved: false,
  newestFirst: true,
};

function isBot(actor: PullRequestActor | null) {
  return actor?.isBot === true;
}

// A bot's approval or change request is a verdict, not chatter.
function isVerdict(reviewState: string | null) {
  const state = reviewState?.trim().toUpperCase().replaceAll("-", "_");
  return state === "APPROVED" || state === "CHANGES_REQUESTED";
}

function eventCount(activity: PullRequestActivity) {
  const discussionIds = new Set(
    activity.reviewThreads.flatMap((thread) => thread.comments.map((comment) => comment.id)),
  );
  return (
    activity.comments.filter((comment) => !discussionIds.has(comment.id)).length +
    activity.reviewThreads.length +
    activity.commits.length
  );
}

export function filterPullRequestActivity(activity: PullRequestActivity, filter: ActivityFilter) {
  const reviewThreads =
    filter.kind === "commits"
      
… (3999 more characters in traces.json.gz)
```

## Turn 4

**shell** (completed)

```sh
cd packages/source-control-gitlab/src/server && rg -n "^    [a-zA-Z]+: " GitLabPullRequestProvider.ts | head -60; rg -n "author" GitLabPullRequestProvider.ts | head -30
```

Output:

```
36:    inlineComment: true,
37:    reply: true,
38:    resolve: true,
40:    verdicts: ["comment", "approve"],
69:    actions: CAPABILITIES.actions.filter(
72:    comment: true,
73:    resolve: true,
74:    verdicts: CAPABILITIES.review.verdicts,
75:    requestReviewers: true,
171:    read: Effect.Effect<A, GitLabPullRequestCli.GitLabPullRequestCliError>,
172:    fallback: A,
198:    input: {
223:    kind: SourceControlProviderKind.make("gitlab"),
224:    capabilities: CAPABILITIES,
225:    unavailableRequirement: UNAVAILABLE_REQUIREMENT,
227:    getViewer: (input) => cli.getViewerUsername(input).pipe(Effect.mapError(fail("getViewer"))),
229:    listChangeRequests: (input) =>
261:    getFileStats: (input) =>
264:    listChangeRequestStats: (input) =>
267:    getChangeRequestChecks: (input) =>
274:    getChangeRequestPreview: (input) =>
277:    getChangeRequestSummary: (input) =>
294:    getChangeRequest: (input) =>
323:    getChangeRequestActivity: (input) =>
367:    getViewerPermissions: (input) =>
372:    forgetChangeRequestReads: (scope) =>
390:    getDiff: (input) => cli.getMergeRequestDiff(input).pipe(Effect.mapError(fail("getDiff"))),
392:    getDiffFileContents: (input) =>
395:    getFileRevisions: (input) =>
402:    listReviewerCandidates: (input) =>
412:    listRepositoryLabels: (input) =>
422:    searchRepositoryAuthors: (input) =>
432:    setReviewerRequest: writing((input) =>
445:    runAction: writing((input) =>
458:    updateChangeRequest: writing((input) =>
471:    comment: writing((input) =>
475:    updateComment: writing((input) =>
488:    submitReview: writing((input) =>
492:    replyToThread: writing((input) =>
505:    setReaction: writing((input) =>
519:    setThreadResolution: writing((input) =>
64:/** Authors may close/reopen/change draft state regardless of role; REST omits authorship. */
339:          const withBotFlag = (author: PullRequestActor | null) =>
340:            author !== null && awards.botLogins.has(author.login)
341:              ? { ...author, isBot: true }
342:              : author;
347:              author: withBotFlag(comment.author),
356:                author: withBotFlag(comment.author),

```

## Turn 5

**websearch** (error)

```json
{
  "query": "GitLab GraphQL UserCore \"bot\" field \"Indicates if the user is a bot\" introduced in"
}
```

Output:

```
{"type":"unknown","message":"Web search cancelled"}
```

## Turn 6

**shell** (completed)

```sh
cd packages/source-control-gitlab/src/server && sed -n 160,200p GitLabPullRequestProvider.ts; git log --oneline -5 -- gitLabMergeRequestJson.ts; rg -n "bot" gitLabMergeRequestJson.ts GitLabPullRequestCli.ts | head; rg -n "minimum|GitLab 1[0-9]\.|version" ../../README* ../ 2>/dev/null | head
```

Output:

```
    new PullRequestProviderError({
      provider: SourceControlProviderKind.make("gitlab"),
      operation,
      ...gitLabProviderFailure(error),
      detail: error.detail,
      cause: error,
    });

  // Optional endpoints may lose part of the activity, but an unusable CLI or account must
  // reach the caller so it can report authentication failures and pause a throttled host.
  const recoverRead = <A>(
    read: Effect.Effect<A, GitLabPullRequestCli.GitLabPullRequestCliError>,
    fallback: A,
  ) =>
    read.pipe(
      Effect.catch((error) => {
        const { reason } = gitLabProviderFailure(error);
        return reason === "rate-limited" ||
          reason === "unauthenticated" ||
          reason === "missing-tool"
          ? Effect.fail(error)
          : Effect.succeed(fallback);
      }),
    );

  // The rows were already read, so even a rate limit only leaves their decision unknown.
  const reviewDecisions = (input: Parameters<typeof cli.getReviewDecisions>[0]) =>
    cli.getReviewDecisions(input).pipe(
      Effect.catch((error) =>
        Effect.logWarning("GitLab merge request approval read failed", {
          repository: input.repository,
          reason: error._tag,
        }).pipe(Effect.as<ReadonlyMap<number, PullRequestReviewDecision | null>>(new Map())),
      ),
    );

  // REST omits line counts; the CLI recovers optional stats failures per batch.
  const mergeRequestWithStats = (
    input: {
      readonly cwd: string;
      readonly host: string;
a69442796 fix(gitlab): bot authors are flagged as bots
7039d907b fix(gitlab): merge requests show their approval state (#26877)
0ed7b7252 fix(gitlab): canceling pipelines no longer show as pending (#21543)
4146e5119 fix(gitlab): a failed child pipeline no longer shows as a passing check (#24688)
3989f5a3b fix(gitlab): keep scheduled pipelines pending (#25195)
gitLabMergeRequestJson.ts:770:        nodes { id author { username bot } awardEmoji { nodes { name user { username } } } }
gitLabMergeRequestJson.ts:822:                        // REST note authors carry no bot flag; GraphQL's does.
gitLabMergeRequestJson.ts:827:                              bot: Schema.optional(Schema.NullOr(Schema.Boolean)),
gitLabMergeRequestJson.ts:885:  readonly botLogins: ReadonlySet<string>;
gitLabMergeRequestJson.ts:900:  const botLogins = new Set<string>();
gitLabMergeRequestJson.ts:903:    if (author !== null && node?.author?.bot === true) botLogins.add(author);
gitLabMergeRequestJson.ts:913:    botLogins,
gitLabMergeRequestJson.ts:1060: * merge request there still needs review even when someone, such as a bot, approved it.
GitLabPullRequestCli.ts:464:        readonly botLogins: ReadonlySet<string>;
GitLabPullRequestCli.ts:1090:      readonly botLogins: Set<string>;
zsh:1: no matches found: ../../README*

```

## Turn 7

**shell** (completed)

```sh
cd packages/source-control-gitlab/src/server && rg -n "notesPage|discussionsPage|order_by|sort" GitLabPullRequestCli.ts | head -30
```

Output:

```
666:        ["order_by", "updated_at"],
667:        ["sort", "desc"],
823:  const notesPage = (input: {
841:          ["order_by", "created_at"],
842:          ["sort", "asc"],
864:          : notesPage({ ...input, page: input.page + 1, collected });
868:  const discussionsPage = (input: {
908:          : discussionsPage({ ...input, page: input.page + 1, collected });
1401:      return notesPage({ ...input, page: 1, collected: [] });
1725:      return discussionsPage({ ...input, page: 1, collected: [] });

```

## Turn 8

**shell** (completed)

```sh
cd packages/source-control-gitlab/src/server && sed -n 815,915p GitLabPullRequestCli.ts; rg -n "CONVERSATION_PAGES =" GitLabPullRequestCli.ts
```

Output:

```
          // Terminate slices so a hunkless header cannot run into the next slice.
          patch: patch.length === 0 ? patch : patch.replace(/\n?$/, "\n"),
          truncated: decoded.success.truncated,
          nextCursor: morePages ? String(input.page + 1) : null,
        });
      }),
    );

  const notesPage = (input: {
    readonly cwd: string;
    readonly host?: string | undefined;
    readonly repository: string;
    readonly number: number;
    readonly page: number;
    readonly collected: ReadonlyArray<PullRequestComment>;
  }): Effect.Effect<
    { readonly comments: ReadonlyArray<PullRequestComment>; readonly truncated: boolean },
    GitLabPullRequestCliError
  > =>
    api({
      cwd: input.cwd,
      host: input.host,
      path: `projects/${projectPath(input.repository)}/merge_requests/${input.number}/notes?${query(
        [
          ["per_page", String(MAX_PAGE_SIZE)],
          ["page", String(input.page)],
          ["order_by", "created_at"],
          ["sort", "asc"],
        ],
      )}`,
    }).pipe(
      Effect.flatMap((result) => {
        const decoded = decodeNotesJson(result.stdout.trim());
        if (!Result.isSuccess(decoded)) {
          return Effect.fail(
            new GitLabMergeRequestReadError({
              command: "glab",
              cwd: input.cwd,
              operation: "listNotes",
              cause: decoded.failure,
            }),
          );
        }
        const collected = [...input.collected, ...decoded.success.comments];
        if (decoded.success.rawCount < MAX_PAGE_SIZE) {
          return Effect.succeed({ comments: collected, truncated: false });
        }
        return input.page >= CONVERSATION_PAGES
          ? Effect.succeed({ comments: collected, truncated: true })
          : notesPage({ ...input, page: input.page + 1, collected });
      }),
    );

  const discussionsPage = (input: {
    readonly cwd: string;
    readonly host?: string | undefined;
    readonly repository: string;
    readonly number: number;
    readonly page: number;
    readonly collected: ReadonlyArray<PullRequestReviewThread>;
  }): Effect.Effect<
    { readonly threads: ReadonlyArray<PullRequestReviewThread>; readonly truncated: boolean },
    GitLabPullRequestCliError
  > =>
    api({
      cwd: input.cwd,
      host: input.host,
      path: `projects/${projectPath(input.repository)}/merge_requests/${input.number}/discussions?${query(
        [
          ["per_page", String(MAX_PAGE_SIZE)],
          ["page", String(input.page)],
        ],
      )}`,
    }).pipe(
      Effect.flatMap((result) => {
        const decoded = decodeDiscussionsJson(result.stdout.trim());
        if (!Result.isSuccess(decoded)) {
          return Effect.fail(
            new GitLabMergeRequestReadError({
              command: "glab",
              cwd: input.cwd,
              operation: "listDiscussions",
              cause: decoded.failure,
            }),
          );
        }
        const collected = [...input.collected, ...decoded.success.threads];
        // Plain notes count toward the page size even when no positioned threads survive decoding.
        if (decoded.success.rawCount < MAX_PAGE_SIZE) {
          return Effect.succeed({ threads: collected, truncated: false });
        }
        return input.page >= CONVERSATION_PAGES
          ? Effect.succeed({ threads: collected, truncated: true })
          : discussionsPage({ ...input, page: input.page + 1, collected });
      }),
    );

  const getDiffRefs = (input: {
    readonly cwd: string;
    readonly host?: string | undefined;
    readonly repository: string;
209:const CONVERSATION_PAGES = 10;

```

## Turn 9

**shell** (completed)

```sh
cd packages/source-control-gitlab/src/server && rg -n "login:" gitLabMergeRequestJson.ts | head
```

Output:

```
(no output)
```

## Turn 10

**shell** (completed)

```sh
cd packages/source-control-gitlab/src/server && rg -n "login" gitLabMergeRequestJson.ts | head; rg -n "function toActor|const toActor|Actor\(" gitLab*.ts | head
```

Output:

```
215:  const login = trimmed(raw?.username);
216:  return login === null
218:    : { login, name: trimmed(raw?.name), avatarUrl: trimmed(raw?.avatar_url) };
310:      const login = trimmed(reviewer.username);
311:      return login === null ? [] : [login];
642:        const login = trimmed(commit.value.author_name) ?? trimmed(commit.value.author_email);
643:        return login === null
645:          : [{ login, name: trimmed(commit.value.author_name), avatarUrl: null }];
gitLabMergeRequestJson.ts:214:function toActor(raw: Schema.Schema.Type<typeof RawUserSchema> | null | undefined) {
gitLabMergeRequestJson.ts:299:    author: toActor(raw.author),
gitLabMergeRequestJson.ts:331:      const actor = toActor(reviewer);
gitLabMergeRequestJson.ts:468:    const actor = toActor(user.value);
gitLabMergeRequestJson.ts:564:        author: toActor(note.author),
gitLabMergeRequestJson.ts:607:      author: toActor(value.author),

```

## Turn 11

I read all four changed files and the full functions around each hunk: `awardsPage`, `decodeAwardEmojiJson` with its schema and query, and `getChangeRequestActivity` with `recoverRead`. I also checked who consumes `isBot`. Only the web filter (`filterPullRequestConversationItems`) and the mobile filter (`pullRequestActivityFilter.ts`) read it. The only provider path that builds GitLab comments is `getChangeRequestActivity`, and it covers both conversation comments and thread comments. So no other entry point is missing the flag.

The listed candidates already cover the 1,000-note limit, username case, a failed reaction read and a failure on a later page. Beyond those, I found two new, low-confidence candidates. I could not check either one because web search was cancelled:

1. **The new field could break reactions on older self-managed GitLab.** The query now asks for `bot` on every note author, inside the one query that also returns reactions. If an instance's schema has no `bot` field, GitLab rejects the whole query. Then `recoverRead` falls back to empty results, so reactions vanish along with bot detection. Before this PR, reactions worked on such an instance. This is a different cause from candidate [4] (a pre-existing failure), because here the PR itself causes the failure. I don't know which GitLab version added the field.
2. **Some human comments may get hidden.** The flag comes straight from GitLab's `bot` field. If that field is true for some account types that stand in for real people, their comments would be marked as bot comments and hidden. One example is the placeholder accounts GitLab creates when it imports a project. I'm not sure GitLab counts those as bots.

```json
{"candidates": [{"file": "packages/source-control-gitlab/src/server/gitLabMergeRequestJson.ts", "line": 770, "title": "Adding `author { username bot }` to the shared reactions query can break reactions on GitLab instances whose schema lacks UserCore.bot", "body": "Bot detection was added to the one GraphQL query that also returns MR and note reactions (AWARD_EMOJI_GRAPHQL_QUERY). On a self-managed GitLab whose schema has no `bot` field on UserCore, GraphQL rejects the whole document ('Field bot doesn't exist on type UserCore'). The response then has errors and no data, so decodeAwardEmojiJson fails, awardsPage fails with GitLabMergeRequestReadError, and recoverRead swaps in the empty fallback. As a result, reactions disappear from the activity (conversation and per-note) on instances where they worked before this PR. Bot detection is also lost, with nothing logged or shown. This differs from candidate [4]: there the reaction read fails for some unrelated reason, while here the PR's own query change is the trigger, and the regression hits reactions, not only bot filtering. A safer design is a separate query or a fallback, so an optional field cannot take down an existing feature. Not verified: I could not confirm which GitLab version introduced UserCore.bot.", "sure": 1}, {"file": "packages/source-control-gitlab/src/server/gitLabMergeRequestJson.ts", "line": 903, "title": "GitLab's `bot` flag may be true for internal account types that stand in for human authors, hiding real human comments", "body": "botLogins accepts any note author whose GraphQL `bot` is true, and the provider then marks every REST comment by that username as isBot. In GitLab, `bot` reflects User#bot?, which is true for a list of internal user types. Some of these may represent real people. For example, after a GitLab direct-transfer import, comments are attributed to per-source-user placeholder accounts until they are reassigned. If placeholder or import-user accounts count as bots, all those human comments are hidden by the default 'Bot comments' filter, and mobile hides them by default. Unverified: I could not confirm the exact list of GitLab bot user types.", "sure": 1}]}
```
