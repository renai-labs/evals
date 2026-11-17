# Session 9: verify

Model: anthropic/claude-opus-5-5 (high). Time: 0.7 min. Tokens: 14 input, 86694 cached, 3691 output.

## Prompt

````markdown
You verify candidate bugs that other reviewers found in pull request #30423 in pingdotgg/t3code ("fix(gitlab): threads on changed code show as outdated"). You get a few candidates, so check each one properly in the code before you decide.

# Repository

The working directory is pingdotgg/t3code at commit 2b8444e2e6ec7edc691847032f4ec3ba571afbc9, the head of this pull request. The branch `main` is at b183048a823815175fd6991691f2acec456ea176. The changes under review are `git diff main...HEAD`, shown under "Diff" below. You can read any file and run read-only commands such as `rg`, `git` and `sed`. Do not write files and do not run tests: decide each candidate from the code. Other verifiers work in the same checkout at the same time.

# Diff

```diff
diff --git a/packages/source-control-gitlab/src/server/GitLabPullRequestCli.test.ts b/packages/source-control-gitlab/src/server/GitLabPullRequestCli.test.ts
index c750c6465..a2842aec4 100644
--- a/packages/source-control-gitlab/src/server/GitLabPullRequestCli.test.ts
+++ b/packages/source-control-gitlab/src/server/GitLabPullRequestCli.test.ts
@@ -853,6 +853,9 @@ layer("GitLabPullRequestCli.layer", (it) => {
                       old_path: "src/a.ts",
                       new_line: 12,
                       old_line: null,
+                      base_sha: "base",
+                      start_sha: "start",
+                      head_sha: "head",
                     },
                   },
                   {
@@ -870,13 +873,16 @@ layer("GitLabPullRequestCli.layer", (it) => {
       );
       const cli = yield* GitLabPullRequestCli.GitLabPullRequestCli;
 
-      const { threads } = yield* cli.listDiscussions({
+      const { threads, diffRefsByThreadId } = yield* cli.listDiscussions({
         cwd: "/w",
         repository: "acme/web",
         number: 7,
       });
 
       assert.strictEqual(threads.length, 1);
+      expect([...diffRefsByThreadId]).toEqual([
+        ["abc123", { baseSha: "base", startSha: "start", headSha: "head" }],
+      ]);
       expect(threads[0]).toMatchObject({
         id: "abc123",
         path: "src/a.ts",
diff --git a/packages/source-control-gitlab/src/server/GitLabPullRequestCli.ts b/packages/source-control-gitlab/src/server/GitLabPullRequestCli.ts
index ba8710f82..c39e43a76 100644
--- a/packages/source-control-gitlab/src/server/GitLabPullRequestCli.ts
+++ b/packages/source-control-gitlab/src/server/GitLabPullRequestCli.ts
@@ -212,6 +212,12 @@ const DIFF_TIMEOUT_MS = 60_000;
 const isVcsProcessExitError = Schema.is(VcsProcessExitError);
 const DIFF_FILE_MAX_OUTPUT_BYTES = 1024 * 1024;
 
+export interface GitLabDiscussionThreads {
+  readonly threads: ReadonlyArray<PullRequestReviewThread>;
+  readonly diffRefsByThreadId: ReadonlyMap<string, GitLabDiffRefs>;
+  readonly truncated: boolean;
+}
+
 export interface GitLabMergeRequestListBatch {
   readonly items: ReadonlyArray<GitLabMergeRequestListItem>;
   readonly truncated: boolean;
@@ -419,10 +425,7 @@ export class GitLabPullRequestCli extends Context.Service<
       readonly host?: string | undefined;
       readonly repository: string;
       readonly number: number;
-    }) => Effect.Effect<
-      { readonly threads: ReadonlyArray<PullRequestReviewThread>; readonly truncated: boolean },
-      GitLabPullRequestCliError
-    >;
+    }) => Effect.Effect<GitLabDiscussionThreads, GitLabPullRequestCliError>;
 
     readonly submitReview: (input: {
       readonly cwd: string;
@@ -871,10 +874,8 @@ export const make = Effect.gen(function* () {
     readonly number: number;
     readonly page: number;
     readonly collected: ReadonlyArray<PullRequestReviewThread>;
-  }): Effect.Effect<
-    { readonly threads: ReadonlyArray<PullRequestReviewThread>; readonly truncated: boolean },
-    GitLabPullRequestCliError
-  > =>
+    readonly collectedDiffRefs: ReadonlyMap<string, GitLabDiffRefs>;
+  }): Effect.Effect<GitLabDiscussionThreads, GitLabPullRequestCliError> =>
     api({
       cwd: input.cwd,
       host: input.host,
@@ -898,13 +899,20 @@ export const make = Effect.gen(function* () {
           );
         }
         const collected = [...input.collected, ...decoded.success.threads];
+        const collectedDiffRefs = new Map([
+          ...input.collectedDiffRefs,
+          ...decoded.success.diffRefsByThreadId,
+        ]);
+        const read = (truncated: boolean) => ({
+          threads: collected,
+          diffRefsByThreadId: collectedDiffRefs,
+          truncated,
+        });
         // Plain notes count toward the page size even when no positioned threads survive decoding.
-        if (decoded.success.rawCount < MAX_PAGE_SIZE) {
-          return Effect.succeed({ threads: collected, truncated: false });
-        }
+        if (decoded.success.rawCount < MAX_PAGE_SIZE) return Effect.succeed(read(false));
         return input.page >= CONVERSATION_PAGES
-          ? Effect.succeed({ threads: collected, truncated: true })
-          : discussionsPage({ ...input, page: input.page + 1, collected });
+          ? Effect.succeed(read(true))
+          : discussionsPage({ ...input, page: input.page + 1, collected, collectedDiffRefs });
       }),
     );
 
@@ -1717,7 +1725,7 @@ export const make = Effect.gen(function* () {
     }),
 
     listDiscussions: Effect.fn("GitLabPullRequestCli.listDiscussions")(function (input) {
-      return discussionsPage({ ...input, page: 1, collected: [] });
+      return discussionsPage({ ...input, page: 1, collected: [], collectedDiffRefs: new Map() });
     }),
 
     submitReview: Effect.fn("GitLabPullRequestCli.submitReview")(function* (input) {
diff --git a/packages/source-control-gitlab/src/server/GitLabPullRequestProvider.test.ts b/packages/source-control-gitlab/src/server/GitLabPullRequestProvider.test.ts
index dbf25b531..8b0ef3ae5 100644
--- a/packages/source-control-gitlab/src/server/GitLabPullRequestProvider.test.ts
+++ b/packages/source-control-gitlab/src/server/GitLabPullRequestProvider.test.ts
@@ -480,11 +480,40 @@ describe("optional activity reads", () => {
     messageHeadline: "Keep this commit",
     committedDate: "2026-07-01T00:00:00Z",
   };
+  const currentRefs = { baseSha: "base2", startSha: "start2", headSha: "head2" };
   const reads = {
     listNotes: () => Effect.succeed({ comments: [comment], truncated: false }),
     listCommits: () => Effect.succeed([commit]),
-    listDiscussions: () => Effect.succeed({ threads: [], truncated: false }),
+    listDiscussions: () =>
+      Effect.succeed({ threads: [], diffRefsByThreadId: new Map(), truncated: false }),
     listReactions: () => Effect.succeed({ reactions: [], reactionsByNoteId: new Map() }),
+    getMergeRequestDetail: () =>
+      Effect.succeed({
+        number: 7,
+        title: "Merge request 7",
+        url: "https://gitlab.com/acme/web/-/merge_requests/7",
+        author: null,
+        headBranch: "feat/page",
+        baseBranch: "main",
+        state: "open" as const,
+        isDraft: false,
+        mergeability: "mergeable" as const,
+        additions: 0,
+        deletions: 0,
+        createdAt: "2026-07-01T00:00:00Z",
+        updatedAt: "2026-07-02T00:00:00Z",
+        reviewRequestLogins: [],
+        labels: [],
+        body: "",
+        changedFiles: 1,
+        mergedAt: null,
+        closedAt: null,
+        reviewers: [],
+        checks: [],
+        viewerCanMerge: true,
+        reviewerIds: [],
+        diffRefs: currentRefs,
+      }),
   };
   const context = {
     operation: "execute" as const,
@@ -531,6 +560,43 @@ describe("optional activity reads", () => {
       }),
   );
 
+  it.effect("marks a thread outdated once the merge request's diff moves past it", () =>
+    Effect.gen(function* () {
+      const thread = (id: string) => ({
+        id,
+        path: "src/a.ts",
+        line: 3,
+        side: "right" as const,
+        isResolved: false,
+        isOutdated: false,
+        comments: [],
+      });
+      const provider = yield* make.pipe(
+        Effect.provide(
+          Layer.mock(GitLabPullRequestCli.GitLabPullRequestCli)({
+            ...reads,
+            listDiscussions: () =>
+              Effect.succeed({
+                threads: [thread("current"), thread("moved"), thread("unplaced")],
+                diffRefsByThreadId: new Map([
+                  ["current", currentRefs],
+                  ["moved", { ...currentRefs, headSha: "head1" }],
+                ]),
+                truncated: false,
+              }),
+          }),
+        ),
+      );
+
+      const { reviewThreads } = yield* provider.getChangeRequestActivity(reference);
+      expect(reviewThreads.map(({ id, isOutdated }) => [id, isOutdated])).toEqual([
+        ["current", false],
+        ["moved", true],
+        ["unplaced", false],
+      ]);
+    }),
+  );
+
   it.effect("keeps comments and commits when optional discussions and reactions fail", () =>
     Effect.gen(function* () {
       const provider = yield* make.pipe(
diff --git a/packages/source-control-gitlab/src/server/GitLabPullRequestProvider.ts b/packages/source-control-gitlab/src/server/GitLabPullRequestProvider.ts
index 9935bf17a..906c88f7d 100644
--- a/packages/source-control-gitlab/src/server/GitLabPullRequestProvider.ts
+++ b/packages/source-control-gitlab/src/server/GitLabPullRequestProvider.ts
@@ -11,6 +11,7 @@ import type {
 } from "@t3tools/contracts";
 
 import * as GitLabPullRequestCli from "./GitLabPullRequestCli.ts";
+import type { GitLabDiffRefs } from "./gitLabMergeRequestJson.ts";
 import {
   PullRequestProviderError,
   type PullRequestProviderFailure,
@@ -96,6 +97,17 @@ function gitLabProviderFailure(
   return { reason: "failed" };
 }
 
+// GitLab keeps a thread on the latest diff while its line survives, so older refs mean the code moved.
+const isOutdated = (
+  thread: GitLabDiffRefs | undefined,
+  current: GitLabDiffRefs | undefined,
+): boolean =>
+  thread !== undefined &&
+  current !== undefined &&
+  (thread.baseSha !== current.baseSha ||
+    thread.startSha !== current.startSha ||
+    thread.headSha !== current.headSha);
+
 export const make = Effect.gen(function* () {
   const cli = yield* GitLabPullRequestCli.GitLabPullRequestCli;
 
@@ -324,32 +336,44 @@ export const make = Effect.gen(function* () {
         [
           recoverRead(cli.listNotes(input), { comments: [], truncated: true }),
           recoverRead(cli.listCommits(input), []),
-          recoverRead(cli.listDiscussions(input), { threads: [], truncated: true }),
+          recoverRead(cli.listDiscussions(input), {
+            threads: [],
+            diffRefsByThreadId: new Map(),
+            truncated: true,
+          }),
           recoverRead(cli.listReactions(input), {
             reactions: [] as ReadonlyArray<PullRequestReaction>,
             reactionsByNoteId: new Map<string, ReadonlyArray<PullRequestReaction>>(),
           }),
+          // Usually cached by the detail read beside this one.
+          recoverRead(
+            mergeRequestDetail(input).pipe(Effect.map((mergeRequest) => mergeRequest.diffRefs)),
+            undefined,
+          ),
         ],
-        { concurrency: 4 },
+        { concurrency: 5 },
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
+        Effect.map(
+          ([notes, commits, discussions, awards, diffRefs]): ProviderChangeRequestActivity => ({
+            reactions: awards.reactions,
+            comments: notes.comments.map((comment) => ({
               ...comment,
               reactions: awards.reactionsByNoteId.get(comment.id) ?? [],
             })),
-          })),
-          commits,
-        })),
+            commentCount: notes.comments.length,
+            commentsTruncated: notes.truncated || discussions.truncated,
+            reviewThreads: discussions.threads.map((thread) => ({
+              ...thread,
+              isOutdated: isOutdated(discussions.diffRefsByThreadId.get(thread.id), diffRefs),
+              comments: thread.comments.map((comment) => ({
+                ...comment,
+                reactions: awards.reactionsByNoteId.get(comment.id) ?? [],
+              })),
+            })),
+            commits,
+          }),
+        ),
       ),
 
     // Straight from the host, never the shared read: this is what a write is refused or let
diff --git a/packages/source-control-gitlab/src/server/gitLabMergeRequestJson.test.ts b/packages/source-control-gitlab/src/server/gitLabMergeRequestJson.test.ts
index 371c2e3f3..637083b87 100644
--- a/packages/source-control-gitlab/src/server/gitLabMergeRequestJson.test.ts
+++ b/packages/source-control-gitlab/src/server/gitLabMergeRequestJson.test.ts
@@ -178,6 +178,18 @@ describe("decodeMergeRequestDetailJson", () => {
     expect(headSha({ sha: "  " })).toBeUndefined();
   });
 
+  it("reads the diff refs threads are placed against", () => {
+    const diffRefs = (entry: Record<string, unknown>) =>
+      expectSuccess(decodeMergeRequestDetailJson(detailJson(entry))).diffRefs;
+
+    expect(diffRefs({ diff_refs: { base_sha: "b", start_sha: "s", head_sha: "h" } })).toEqual({
+      baseSha: "b",
+      startSha: "s",
+      headSha: "h",
+    });
+    expect(diffRefs({ diff_refs: null })).toBeUndefined();
+  });
+
   it("reads either auto-merge field, and says nothing where GitLab named neither", () => {
     const armed = (entry: Record<string, unknown>) =>
       expectSuccess(decodeMergeRequestDetailJson(detailJson(entry))).autoMergeEnabled;
diff --git a/packages/source-control-gitlab/src/server/gitLabMergeRequestJson.ts b/packages/source-control-gitlab/src/server/gitLabMergeRequestJson.ts
index 79ab379ff..6e5873488 100644
--- a/packages/source-control-gitlab/src/server/gitLabMergeRequestJson.ts
+++ b/packages/source-control-gitlab/src/server/gitLabMergeRequestJson.ts
@@ -46,6 +46,12 @@ const RawTriggerJobSchema = Schema.Struct({
   downstream_pipeline: Schema.optional(Schema.NullOr(RawPipelineSchema)),
 });
 
+const RawDiffRefs = Schema.Struct({
+  base_sha: Schema.String,
+  head_sha: Schema.String,
+  start_sha: Schema.String,
+});
+
 const RawMergeRequestSchema = Schema.Struct({
   iid: Schema.Int,
   title: Schema.String,
@@ -78,6 +84,7 @@ const RawMergeRequestSchema = Schema.Struct({
   squash: Schema.optional(Schema.NullOr(Schema.Boolean)),
   /** Only detail reads with include_diverged_commits_count return this expensive count. */
   diverged_commits_count: Schema.optional(Schema.NullOr(Schema.Int)),
+  diff_refs: Schema.optional(Schema.NullOr(RawDiffRefs)),
 });
 
 const RawNoteSchema = Schema.Struct({
@@ -113,6 +120,9 @@ const RawDiscussionNoteSchema = Schema.Struct({
         old_path: Schema.optional(Schema.NullOr(Schema.String)),
         new_line: Schema.optional(Schema.NullOr(Schema.Int)),
         old_line: Schema.optional(Schema.NullOr(Schema.Int)),
+        base_sha: Schema.optional(Schema.NullOr(Schema.String)),
+        start_sha: Schema.optional(Schema.NullOr(Schema.String)),
+        head_sha: Schema.optional(Schema.NullOr(Schema.String)),
       }),
     ),
   ),
@@ -124,15 +134,7 @@ const RawDiscussionSchema = Schema.Struct({
 });
 
 const RawDiffRefsSchema = Schema.Struct({
-  diff_refs: Schema.optional(
-    Schema.NullOr(
-      Schema.Struct({
-        base_sha: Schema.String,
-        head_sha: Schema.String,
-        start_sha: Schema.String,
-      }),
-    ),
-  ),
+  diff_refs: Schema.optional(Schema.NullOr(RawDiffRefs)),
 });
 
 const RawCommitSchema = Schema.Struct({
@@ -207,6 +209,7 @@ export interface GitLabMergeRequestDetail extends GitLabMergeRequestListItem {
   /** Absent means not counted, not up to date. */
   readonly divergedCommits?: number;
   readonly headSha?: string;
+  readonly diffRefs?: GitLabDiffRefs;
   /** On a fork the pipeline often belongs to the source project, not the target. */
   readonly headPipeline?: { readonly id: number; readonly projectId: number };
 }
@@ -342,6 +345,7 @@ function toDetail(raw: Schema.Schema.Type<typeof RawMergeRequestSchema>): GitLab
       : {}),
     ...(raw.diverged_commits_count == null ? {} : { divergedCommits: raw.diverged_commits_count }),
     ...(headSha === null ? {} : { headSha }),
+    ...(raw.diff_refs ? { diffRefs: toDiffRefs(raw.diff_refs) } : {}),
     ...(raw.head_pipeline?.id == null || raw.head_pipeline.project_id == null
       ? {}
       : { headPipeline: { id: raw.head_pipeline.id, projectId: raw.head_pipeline.project_id } }),
@@ -530,9 +534,15 @@ export interface GitLabDiffRefs {
 
 export interface GitLabDiscussions {
   readonly threads: ReadonlyArray<PullRequestReviewThread>;
+  /** GitLab moves a thread onto each new diff that still has its line; this is the last one. */
+  readonly diffRefsByThreadId: ReadonlyMap<string, GitLabDiffRefs>;
   readonly rawCount: number;
 }
 
+function toDiffRefs(raw: Schema.Schema.Type<typeof RawDiffRefs>): GitLabDiffRefs {
+  return { baseSha: raw.base_sha, headSha: raw.head_sha, startSha: raw.start_sha };
+}
+
 export function decodeDiscussionsJson(
   raw: string,
 ): Result.Result<GitLabDiscussions, DecodeFailure> {
@@ -541,6 +551,7 @@ export function decodeDiscussionsJson(
     return Result.fail(decoded.failure);
   }
   const threads: PullRequestReviewThread[] = [];
+  const diffRefsByThreadId = new Map<string, GitLabDiffRefs>();
   for (const entry of decoded.success) {
     const discussion = decodeDiscussionEntry(entry);
     if (!Exit.isSuccess(discussion)) continue;
@@ -552,6 +563,13 @@ export function decodeDiscussionsJson(
     const path = trimmed(side === "left" ? position.old_path : position.new_path);
     const line = side === "left" ? position.old_line : position.new_line;
     if (path === null) continue;
+    if (position.base_sha && position.start_sha && position.head_sha) {
+      diffRefsByThreadId.set(discussion.value.id, {
+        baseSha: position.base_sha,
+        startSha: position.start_sha,
+        headSha: position.head_sha,
+      });
+    }
     threads.push({
       id: discussion.value.id,
       path,
@@ -568,7 +586,7 @@ export function decodeDiscussionsJson(
       })),
     });
   }
-  return Result.succeed({ threads, rawCount: decoded.success.length });
+  return Result.succeed({ threads, diffRefsByThreadId, rawCount: decoded.success.length });
 }
 
 export function decodeDiffRefsJson(
@@ -577,9 +595,7 @@ export function decodeDiffRefsJson(
   const decoded = decodeDiffRefs(raw);
   if (!Result.isSuccess(decoded)) return Result.fail(decoded.failure);
   const refs = decoded.success.diff_refs;
-  return Result.succeed(
-    refs ? { baseSha: refs.base_sha, headSha: refs.head_sha, startSha: refs.start_sha } : null,
-  );
+  return Result.succeed(refs ? toDiffRefs(refs) : null);
 }
 
 export function decodeNotesJson(
```

# Candidates

[15] packages/source-control-gitlab/src/server/GitLabPullRequestProvider.ts:368 Comments left on a single commit's diff are reported outdated at once, and their line uses that commit's numbering
In GitLab's MR Changes tab a user can select one commit and comment there. The position's base/start/head_sha are that commit's parent and the commit, never the MR diff_refs, so the new comparison marks the thread outdated immediately even though nothing changed. Its new_line/old_line count lines in that commit's diff, yet the web code tab still places it on the full MR diff (see the stale-line candidate). Both results come from the root position alone, without telling a commit-specific thread apart from a thread on an older version.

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

1. The evaluation is frozen at 2026-11-03T22:56:51+01:00. Do not read the review comments, discussion or later commits of pull request #30423. Do not use content created after 2026-11-03T22:56:51+01:00.
2. Your full trace is published.

# Output

End your answer with one JSON code block, and nothing after it. Give every candidate index once:

```json
{"verdicts": [{"candidate": 0, "verdict": "confirmed", "file": "path", "line": 123, "title": "one line", "body": "the trigger, the wrong result, and the quoted line", "reason": "short"}, {"candidate": 1, "verdict": "refuted", "same_as": null, "reason": "short, with the quoted line or guard"}]}
```

````

## Turn 1

**shell** (completed)

```sh
cd packages/source-control-gitlab/src/server; sed -n 95,135p gitLabMergeRequestJson.ts; sed -n 540,600p gitLabMergeRequestJson.ts; git diff main...HEAD --stat; rg -n "isOutdated" ../../../../apps/web/src ../../../../packages --type ts -l | head -30
```

Output:

```
  system: Schema.optional(Schema.Boolean),
  type: Schema.optional(Schema.NullOr(Schema.String)),
  position: Schema.optional(
    Schema.NullOr(
      Schema.Struct({
        new_path: Schema.optional(Schema.NullOr(Schema.String)),
        old_path: Schema.optional(Schema.NullOr(Schema.String)),
      }),
    ),
  ),
});

const RawDiscussionNoteSchema = Schema.Struct({
  id: Schema.Int,
  body: Schema.optional(Schema.NullOr(Schema.String)),
  author: Schema.optional(Schema.NullOr(RawUserSchema)),
  created_at: Schema.String,
  system: Schema.optional(Schema.Boolean),
  resolvable: Schema.optional(Schema.Boolean),
  resolved: Schema.optional(Schema.NullOr(Schema.Boolean)),
  position: Schema.optional(
    Schema.NullOr(
      Schema.Struct({
        position_type: Schema.optional(Schema.NullOr(Schema.String)),
        new_path: Schema.optional(Schema.NullOr(Schema.String)),
        old_path: Schema.optional(Schema.NullOr(Schema.String)),
        new_line: Schema.optional(Schema.NullOr(Schema.Int)),
        old_line: Schema.optional(Schema.NullOr(Schema.Int)),
        base_sha: Schema.optional(Schema.NullOr(Schema.String)),
        start_sha: Schema.optional(Schema.NullOr(Schema.String)),
        head_sha: Schema.optional(Schema.NullOr(Schema.String)),
      }),
    ),
  ),
});

const RawDiscussionSchema = Schema.Struct({
  id: Schema.String,
  notes: Schema.optional(Schema.NullOr(Schema.Array(RawDiscussionNoteSchema))),
});

}

function toDiffRefs(raw: Schema.Schema.Type<typeof RawDiffRefs>): GitLabDiffRefs {
  return { baseSha: raw.base_sha, headSha: raw.head_sha, startSha: raw.start_sha };
}

export function decodeDiscussionsJson(
  raw: string,
): Result.Result<GitLabDiscussions, DecodeFailure> {
  const decoded = decodeUnknownList(raw);
  if (!Result.isSuccess(decoded)) {
    return Result.fail(decoded.failure);
  }
  const threads: PullRequestReviewThread[] = [];
  const diffRefsByThreadId = new Map<string, GitLabDiffRefs>();
  for (const entry of decoded.success) {
    const discussion = decodeDiscussionEntry(entry);
    if (!Exit.isSuccess(discussion)) continue;
    const notes = (discussion.value.notes ?? []).filter((note) => note.system !== true);
    const root = notes[0];
    const position = root?.position;
    if (root === undefined || !position || position.position_type !== "text") continue;
    const side = position.new_line === null || position.new_line === undefined ? "left" : "right";
    const path = trimmed(side === "left" ? position.old_path : position.new_path);
    const line = side === "left" ? position.old_line : position.new_line;
    if (path === null) continue;
    if (position.base_sha && position.start_sha && position.head_sha) {
      diffRefsByThreadId.set(discussion.value.id, {
        baseSha: position.base_sha,
        startSha: position.start_sha,
        headSha: position.head_sha,
      });
    }
    threads.push({
      id: discussion.value.id,
      path,
      line: typeof line === "number" && line > 0 ? line : null,
      side,
      isResolved: root.resolved === true,
      isOutdated: false,
      comments: notes.map((note) => ({
        id: String(note.id),
        author: toActor(note.author),
        body: note.body ?? "",
        createdAt: note.created_at,
        url: null,
      })),
    });
  }
  return Result.succeed({ threads, diffRefsByThreadId, rawCount: decoded.success.length });
}

export function decodeDiffRefsJson(
  raw: string,
): Result.Result<GitLabDiffRefs | null, DecodeFailure> {
  const decoded = decodeDiffRefs(raw);
  if (!Result.isSuccess(decoded)) return Result.fail(decoded.failure);
  const refs = decoded.success.diff_refs;
  return Result.succeed(refs ? toDiffRefs(refs) : null);
}

 .../src/server/GitLabPullRequestCli.test.ts        |  8 ++-
 .../src/server/GitLabPullRequestCli.ts             | 36 +++++++-----
 .../src/server/GitLabPullRequestProvider.test.ts   | 68 +++++++++++++++++++++-
 .../src/server/GitLabPullRequestProvider.ts        | 56 +++++++++++
… (1527 more characters in traces.json.gz)
```

## Turn 2

**shell** (completed)

```sh
cd apps/web/src/components/pullRequest; rg -n "isOutdated" PullRequestCodeTab.tsx pullRequestDetail.logic.ts PullRequestReviewAnnotation.tsx PullRequestTimelineTab.tsx PullRequestSummaryTab.tsx
```

Output:

```
PullRequestTimelineTab.tsx:415:        {thread.isOutdated ? <span className="shrink-0 font-medium">Outdated</span> : null}
PullRequestReviewAnnotation.tsx:235:        {thread.isOutdated ? <span>outdated</span> : null}
PullRequestSummaryTab.tsx:147:      {thread?.isOutdated ? <span className="shrink-0">Outdated</span> : null}
pullRequestDetail.logic.ts:481:    Pick<PullRequestReviewThread, "path" | "line" | "isResolved" | "isOutdated">,
pullRequestDetail.logic.ts:708:          isOutdated: item.thread.isOutdated,
PullRequestCodeTab.tsx:659:                      thread.isOutdated ? "o" : ""

```

## Turn 3

**shell** (completed)

```sh
cd apps/web/src/components/pullRequest; sed -n 470,510p pullRequestDetail.logic.ts; sed -n 645,670p PullRequestCodeTab.tsx
```

Output:

```
  readonly thread?: PullRequestTimelineThread;
}

export interface PullRequestReplyAvailability {
  readonly moreReplies: number;
  readonly hasMoreReplies: boolean;
  readonly url: string | null;
}

export interface PullRequestTimelineThread
  extends
    Pick<PullRequestReviewThread, "path" | "line" | "isResolved" | "isOutdated">,
    PullRequestReplyAvailability {
  readonly replies: ReadonlyArray<PullRequestTimelineEvent>;
}

export type PullRequestTimelineRow =
  | { readonly kind: "event"; readonly event: PullRequestTimelineEvent }
  | { readonly kind: "comments"; readonly events: ReadonlyArray<PullRequestTimelineEvent> };

export function groupPullRequestTimelineConversations(
  events: ReadonlyArray<PullRequestTimelineEvent>,
): ReadonlyArray<PullRequestTimelineRow> {
  const rows: PullRequestTimelineRow[] = [];
  for (const event of events) {
    if (
      (event.kind === "comment" || event.kind === "review") &&
      event.thread === undefined &&
      pullRequestReviewOutcome(event.reviewState) === null
    ) {
      const last = rows.at(-1);
      if (last?.kind === "comments") {
        rows[rows.length - 1] = { kind: "comments", events: [...last.events, event] };
      } else {
        rows.push({ kind: "comments", events: [event] });
      }
    } else {
      rows.push({ kind: "event", event });
    }
  }
  return rows;
      path,
      fileDiff,
      annotations,
      // The viewer redraws annotations only when their version changes.
      annotationsVersion: fnv1a32(
        annotations
          .map(
            ({ side, lineNumber, metadata }) =>
              `${side}:${lineNumber}:${metadata.draft ? "d" : ""}:${metadata.pending
                .map((comment) => `${comment.id}:${comment.body}`)
                .join(",")}:${metadata.threads
                .map(
                  (thread) =>
                    `${thread.id}:${thread.isResolved ? "r" : ""}:${
                      thread.isOutdated ? "o" : ""
                    }:${thread.comments
                      .map(
                        (comment) =>
                          `${comment.id}:${comment.author?.login ?? ""}:${comment.createdAt}:${comment.body}:${(
                            comment.reactions ?? []
                          )
                            .map((r) => `${r.content}:${r.count}:${r.viewerHasReacted ? "v" : ""}`)
                            .join(",")}`,
                      )
                      .join(";")}`,
                )

```

## Turn 4

**Candidate 15: confirmed (outdated label only).** The PR now marks commit-specific threads as outdated as soon as they're created, though no code has moved. Before the PR, the decoder always set `isOutdated: false`, so this is new.

**Trigger.** A user opens a merge request with two or more commits, picks an earlier commit in the Changes tab, and comments on a line there. GitLab saves that thread's position against the commit's own diff, not the merge request's diff:
- `base_sha` and `start_sha` are the commit's parent.
- `head_sha` is the commit itself.

**Cause.** The new decoder in `gitLabMergeRequestJson.ts` copies those three SHAs from the first note's position for every thread. It doesn't read `commit_id`, so it can't tell a commit thread from a thread left on an older version of the diff. Then the new check in `GitLabPullRequestProvider.ts` runs:

```ts
isOutdated: isOutdated(discussions.diffRefsByThreadId.get(thread.id), diffRefs),
```

which compares against the merge request's current refs:

```ts
(thread.baseSha !== current.baseSha || thread.startSha !== current.startSha || thread.headSha !== current.headSha)
```

The commit's `head_sha` differs from the merge request's head, so the thread gets `isOutdated: true` immediately.

**Wrong result.** "Outdated" appears in `PullRequestTimelineTab.tsx:415`, `PullRequestSummaryTab.tsx:147` and `PullRequestReviewAnnotation.tsx:235`. From memory of GitLab's source (not checked here), GitLab's own outdated check, `DiffNote#active?`, returns true early for commit notes. The PR's comment ("GitLab keeps a thread on the latest diff while its line survives, so older refs mean the code moved") doesn't hold for these threads.

**Fix.** Decode the note's `commit_id` and skip the outdated comparison for commit threads.

**Not counted:** the candidate's second point, that such a thread's line uses the commit's numbering but is placed on the full merge request diff, is a separate problem and was already there before this PR. The decoder's `line`/`side` logic didn't change, and the code tab doesn't use `isOutdated` to place anything.

```json
{"verdicts": [{"candidate": 15, "verdict": "confirmed", "file": "packages/source-control-gitlab/src/server/GitLabPullRequestProvider.ts", "line": 368, "title": "Threads left on a single commit's diff are labelled Outdated as soon as they are created", "body": "Trigger: in a GitLab MR with several commits, a user picks an earlier commit in the Changes tab and comments on a line. GitLab stores that thread's position against the commit's own diff (base_sha/start_sha = the commit's parent, head_sha = the commit), not the MR's diff_refs. decodeDiscussionsJson copies those SHAs into diffRefsByThreadId for every text thread and does not read commit_id, so it cannot tell a commit thread from one on an older version of the diff. The provider then sets `isOutdated: isOutdated(discussions.diffRefsByThreadId.get(thread.id), diffRefs)`, and `thread.headSha !== current.headSha` is true, so the thread is labelled \"Outdated\" in the timeline, summary and code annotations even though nothing changed. GitLab's own DiffNote#active? returns true early for commit notes (recalled from GitLab's source, not checked here). Before this PR isOutdated was always false. Fix: decode the note's commit_id and skip the outdated comparison for commit threads. The candidate's second point (the line uses the commit's numbering on the full MR diff) is a separate problem that already existed and is not counted here.", "reason": "The new SHA comparison ignores that commit-specific positions never carry the MR diff_refs, so these threads are marked outdated at once."}]}
```
