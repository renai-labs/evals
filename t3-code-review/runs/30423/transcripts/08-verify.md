# Session 8: verify

Model: anthropic/claude-opus-5-5 (high). Time: 1.2 min. Tokens: 36 input, 543877 cached, 5992 output.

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

[10] packages/source-control-gitlab/src/server/GitLabPullRequestProvider.ts:350 Cached detail and fresh discussions can describe different diffs
If a push occurs after the detail was cached but before activity is read, the discussions contain positions from the new diff while the comparison uses the old cached refs. Threads whose lines survived are marked outdated, while a thread left on the old diff can be marked current. The resulting activity is itself cached, so the incorrect classification can persist beyond the detail cache's expiration.

[11] packages/source-control-gitlab/src/server/GitLabPullRequestProvider.ts:350 Fresh discussion positions can be compared against stale cached refs
If a push arrives after the detail has been cached but before the next activity read, listDiscussions fetches positions on the new diff while mergeRequestDetail can return the previous diff's refs for up to a minute. Surviving current threads are then marked outdated, while threads left on the old diff can be marked current. The activity result has its own cache, so the incorrect classification can persist beyond the detail-cache mismatch. On mobile, falsely outdated threads are also omitted from the diff.

[12] packages/source-control-gitlab/src/server/GitLabPullRequestProvider.ts:350 Compare fresh discussions against fresh merge request refs
If an external push lands while the one-minute detail cache still contains the previous diff refs, discussions are fetched fresh but compared with the old refs. Threads whose lines survive and move onto the new diff are marked outdated, while threads left behind on the old diff are marked current. On mobile, the incorrectly outdated threads are also omitted from the diff. The cached detail and fresh discussions do not necessarily describe the same diff.

[13] packages/source-control-gitlab/src/server/GitLabPullRequestProvider.ts:350 Activity reads now trigger a full, expensive detail read when the detail cache is cold
mergeRequestDetail goes through cli.getMergeRequestDetail with downstreamChecks on by default. That sends include_diverged_commits_count=true, which the decoder comments call expensive, plus a pipeline bridges request whenever a head pipeline exists, only to read diff_refs. Any activity read not paired with a detail read within the minute pays for both: review-guide generation, activity-only refreshes, or a merged MR whose activity is cached 10 minutes while the provider detail cache expires after 1. This contradicts the PR's 'no new request in practice'. A plain getDiffRefs read, which already exists in the CLI, or downstreamChecks: false would avoid the bridges and divergence work.

[14] packages/source-control-gitlab/src/server/GitLabPullRequestProvider.ts:368 Outdated GitLab threads keep their stale line, so the web code tab pins them to unrelated lines of the current diff
Trigger: a push inserts or removes lines above a commented line and also changes that line, so GitLab leaves the thread on the old diff. Wrong result: the adapter now sets isOutdated: true but still returns the position's new_line/old_line, which count lines in the old diff. PullRequestCodeTab.placedThreadIds only checks `thread.line !== null && isLineInFileDiff(...)`, so the outdated thread is drawn at that line number in the current diff, next to code it was never about. GitHub sets `line: null` for outdated threads (gitHubPullRequestJson.ts:1305 maps GitHub's null line), so they are listed separately and never anchored. The PR claims parity with GitHub, but the adapter should drop the line for outdated threads (or the web should skip them, as mobile pullRequestDiffComments.ts:76 does). Web and mobile now also disagree on where the same thread appears.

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

**grep** (completed)

```json
{
  "pattern": "mergeRequestDetail|activityCache|Cache\\.|timeToLive|getDiffRefs|downstreamChecks",
  "path": "packages/source-control-gitlab/src/server/GitLabPullRequestProvider.ts"
}
```

Output:

```
Found 14 matches
/work/packages/source-control-gitlab/src/server/GitLabPullRequestProvider.ts:
  Line 116:   const mergeRequestDetails = yield* Cache.makeWith(

  Line 123:       timeToLive: (exit) => (Exit.isSuccess(exit) ? MERGE_REQUEST_DETAIL_TTL : Duration.zero),

  Line 126:   const projectMergeCapabilities = yield* Cache.makeWith(

  Line 133:       timeToLive: (exit) => (Exit.isSuccess(exit) ? PROJECT_MERGE_CAPABILITIES_TTL : Duration.zero),

  Line 143:   const mergeRequestDetail = (input: {

  Line 148:   }) => Cache.get(mergeRequestDetails, detailKey(input));

  Line 166:       const invalidate = Cache.invalidate(mergeRequestDetails, detailKey(input));

  Line 279:       mergeRequestDetail(input).pipe(

  Line 308:           mergeRequestWithStats(input, mergeRequestDetail(input)),

  Line 309:           Cache.get(

  Line 350:             mergeRequestDetail(input).pipe(Effect.map((mergeRequest) => mergeRequest.diffRefs)),

  Line 383:         .getMergeRequestDetail({ ...input, downstreamChecks: false })

  Line 387:       Cache.keys(mergeRequestDetails).pipe(

  Line 398:             (key) => Cache.invalidate(mergeRequestDetails, key),

```

## Turn 2

**read** (completed)

```json
{
  "path": "packages/source-control-gitlab/src/server/GitLabPullRequestProvider.ts",
  "offset": 100,
  "limit": 320
}
```

Output:

```
Read file packages/source-control-gitlab/src/server/GitLabPullRequestProvider.ts, lines 100-419
100: // GitLab keeps a thread on the latest diff while its line survives, so older refs mean the code moved.
101: const isOutdated = (
102:   thread: GitLabDiffRefs | undefined,
103:   current: GitLabDiffRefs | undefined,
104: ): boolean =>
105:   thread !== undefined &&
106:   current !== undefined &&
107:   (thread.baseSha !== current.baseSha ||
108:     thread.startSha !== current.startSha ||
109:     thread.headSha !== current.headSha);
110: 
111: export const make = Effect.gen(function* () {
112:   const cli = yield* GitLabPullRequestCli.GitLabPullRequestCli;
113: 
114:   // Keyed on the checkout as well: `glab` picks the host and the account to answer as from the
115:   // checkout's remote and config, so two checkouts may read the same project as different people.
116:   const mergeRequestDetails = yield* Cache.makeWith(
117:     (key: string) => {
118:       const [cwd, repository, number, host] = JSON.parse(key) as [string, string, number, string];
119:       return cli.getMergeRequestDetail({ cwd, repository, number, host });
120:     },
121:     {
122:       capacity: READ_CACHE_CAPACITY,
123:       timeToLive: (exit) => (Exit.isSuccess(exit) ? MERGE_REQUEST_DETAIL_TTL : Duration.zero),
124:     },
125:   );
126:   const projectMergeCapabilities = yield* Cache.makeWith(
127:     (key: string) => {
128:       const [cwd, repository, host] = JSON.parse(key) as [string, string, string];
129:       return cli.getProjectMergeCapabilities({ cwd, repository, host });
130:     },
131:     {
132:       capacity: READ_CACHE_CAPACITY,
133:       timeToLive: (exit) => (Exit.isSuccess(exit) ? PROJECT_MERGE_CAPABILITIES_TTL : Duration.zero),
134:     },
135:   );
136: 
137:   const detailKey = (input: {
138:     readonly cwd: string;
139:     readonly host: string;
140:     readonly repository: string;
141:     readonly number: number;
142:   }) => JSON.stringify([input.cwd, input.repository, input.number, input.host]);
143:   const mergeRequestDetail = (input: {
144:     readonly cwd: string;
145:     readonly host: string;
146:     readonly repository: string;
147:     readonly number: number;
148:   }) => Cache.get(mergeRequestDetails, detailKey(input));
149: 
150:   // Dropped on both sides, as the service does with its own reads: a read that starts while the
151:   // write is in flight must not outlive it.
152:   const writing =
153:     <
154:       I extends {
155:         readonly cwd: string;
156:         readonly host: string;
157:         readonly repository: string;
158:         readonly number: number;
159:       },
160:       A,
161:       E,
162:     >(
163:       write: (input: I) => Effect.Effect<A, E>,
164:     ) =>
165:     (input: I): Effect.Effect<A, E> => {
166:       const invalidate = Cache.invalidate(mergeRequestDetails, detailKey(input));
167:       return invalidate.pipe(Effect.andThen(write(input)), Effect.ensuring(invalidate));
168:     };
169: 
170:   const fail = (operation: string) => (error: GitLabPullRequestCli.GitLabPullRequestCliError) =>
171:     new PullRequestProviderError({
172:       provider: SourceControlProviderKind.make("gitlab"),
173:       operation,
174:       ...gitLabProviderFailure(error),
175:       detail: error.detail,
176:       cause: error,
177:     });
178: 
179:   // Optional endpoints may lose part of the activity, but an unusable CLI or account must
180:   // reach the caller so it can report authentication failures and pause a throttled host.
181:   const recoverRead = <A>(
182:     read: Effect.Effect<A, GitLabPullRequestCli.GitLabPullRequestCliError>,
183:     fallback: A,
184:   ) =>
185:     read.pipe(
186:       Effect.catch((error) => {
187:         const { reason } = gitLabProviderFailure(error);
188:         return reason === "rate-limited" ||
189:           reason === "unauthenticated" ||
190:           reason === "missing-tool"
191:           ? Effect.fail(error)

… (9371 more characters in traces.json.gz)
```

## Turn 3

**grep** (completed)

```json
{
  "pattern": "MERGE_REQUEST_DETAIL_TTL =|forgetChangeRequestReads",
  "path": ".",
  "include": "*.ts"
}
```

Output:

```
Found 10 matches
/work/packages/source-control-gitlab/src/server/GitLabPullRequestProvider.test.ts:
  Line 355:     const forget = provider.forgetChangeRequestReads;


/work/packages/source-control-gitlab/src/server/GitLabPullRequestProvider.ts:
  Line 83:  * a refresh or a finished turn drops it sooner through `forgetChangeRequestReads`.

  Line 85: const MERGE_REQUEST_DETAIL_TTL = Duration.minutes(1);

  Line 386:     forgetChangeRequestReads: (scope) =>


/work/packages/source-control-core/src/server/PullRequestProvider.ts:
  Line 373:   readonly forgetChangeRequestReads?: (scope?: {


/work/apps/server/src/pullRequest/PullRequestService.ts:
  Line 542:     ...(api.forgetChangeRequestReads === undefined

  Line 544:       : { forgetChangeRequestReads: api.forgetChangeRequestReads }),

  Line 3477:       (kind) => registry.get(kind)?.forgetChangeRequestReads?.(scope) ?? Effect.void,


/work/apps/server/src/pullRequest/PullRequestService.test.ts:
  Line 2280:           forgetChangeRequestReads: (scope) => Effect.sync(() => void forgotten.push(scope)),

  Line 2322:           forgetChangeRequestReads: () =>

```

## Turn 4

**read** (completed)

```json
{
  "path": "packages/source-control-gitlab/src/server/GitLabPullRequestProvider.ts",
  "offset": 75,
  "limit": 15
}
```

Output:

```
Read file packages/source-control-gitlab/src/server/GitLabPullRequestProvider.ts, lines 75-89
75:     requestReviewers: true,
76:     ...(input.viewerCanMerge ? { updateMethods: CAPABILITIES.updateMethods } : {}),
77:   };
78: }
79: 
80: /**
81:  * One page view asks for the detail and then its checks within a second, and the poll that
82:  * follows asks again. A minute keeps those to one `glab` call without hiding a pipeline for long;
83:  * a refresh or a finished turn drops it sooner through `forgetChangeRequestReads`.
84:  */
85: const MERGE_REQUEST_DETAIL_TTL = Duration.minutes(1);
86: /** A project's merge methods change in its settings, which nobody does between page views. */
87: const PROJECT_MERGE_CAPABILITIES_TTL = Duration.minutes(15);
88: const READ_CACHE_CAPACITY = 256;
89: 
[Output truncated. Continue reading with offset: 90]
```

**read** (completed)

```json
{
  "path": "apps/server/src/pullRequest/PullRequestService.ts",
  "offset": 3440,
  "limit": 60
}
```

Output:

```
Read file apps/server/src/pullRequest/PullRequestService.ts, lines 3440-3499
3440:   )(function* (input: PullRequestListStatsInput) {
3441:     if (input.refs.length === 0) return { stats: [] };
3442:     const now = yield* Clock.currentTimeMillis;
3443:     const held: PullRequestDiffStat[] = [];
3444:     const missing = new Map<string, PullRequestRef>();
3445:     for (const ref of input.refs) {
3446:       const key = statsCacheKey(refCacheKey(ref));
3447:       const cached = recentStats.get(key);
3448:       if (cached !== undefined && now - cached.at < Duration.toMillis(LIST_STATS_CACHE_TTL)) {
3449:         held.push(cached.value);
3450:       } else {
3451:         missing.set(key, ref);
3452:       }
3453:     }
3454:     if (missing.size === 0) return { stats: held };
3455:     const key = statsBatchKey(missing.values());
3456:     const { result, at } = yield* Cache.get(listStatsCache, key).pipe(
3457:       Effect.catchCauseIf(
3458:         (cause) => Cause.hasInterruptsOnly(cause),
3459:         (_cause) => Cache.get(listStatsCache, key),
3460:       ),
3461:     );
3462:     for (const [key, ref] of missing) {
3463:       const stat = result.stats.find(
3464:         (stat) =>
3465:           stat.projectId === ref.projectId &&
3466:           stat.repository.toLowerCase() === ref.repository.toLowerCase() &&
3467:           stat.number === ref.number,
3468:       );
3469:       if (stat !== undefined) recordStats(key, stat, at);
3470:     }
3471:     return { stats: [...held, ...result.stats] };
3472:   });
3473: 
3474:   const forgetProviderReads = (scope?: { readonly repository: string; readonly number?: number }) =>
3475:     Effect.forEach(
3476:       registry.kinds,
3477:       (kind) => registry.get(kind)?.forgetChangeRequestReads?.(scope) ?? Effect.void,
3478:       { discard: true },
3479:     );
3480: 
3481:   const invalidate: PullRequestService["Service"]["invalidate"] = Effect.fn(
3482:     "PullRequestService.invalidate",
3483:   )(function* (input, options) {
3484:     const reference = input.reference;
3485:     if (input.filesViewedOnly === true) {
3486:       return yield* reference === undefined
3487:         ? Cache.invalidateAll(filesViewedCache)
3488:         : canonicalRef(reference).pipe(
3489:             Effect.flatMap((ref) => Effect.sync(() => bumpFilesViewedEpoch(ref))),
3490:             Effect.ignore,
3491:           );
3492:     }
3493:     if (reference !== undefined) {
3494:       yield* canonicalRef(reference).pipe(
3495:         Effect.flatMap((ref) =>
3496:           forgetProviderReads({ repository: ref.repository, number: ref.number }).pipe(
3497:             Effect.andThen(readCache.invalidate(refScope(ref))),
3498:             Effect.andThen(Effect.sync(() => bumpRefEpoch(ref))),
3499:           ),
[Output truncated. Continue reading with offset: 3500]
```

## Turn 5

**grep** (completed)

```json
{
  "pattern": "getChangeRequestActivity|ACTIVITY.*TTL|activityTtl|ttlFor",
  "path": "apps/server/src/pullRequest/PullRequestService.ts"
}
```

Output:

```
Found 2 matches
/work/apps/server/src/pullRequest/PullRequestService.ts:
  Line 567:     getChangeRequestActivity: wrap("getChangeRequestActivity", api.getChangeRequestActivity),

  Line 1851:           .getChangeRequestActivity({

```

## Turn 6

**read** (completed)

```json
{
  "path": "apps/server/src/pullRequest/PullRequestService.ts",
  "offset": 1790,
  "limit": 120
}
```

Output:

```
Read file apps/server/src/pullRequest/PullRequestService.ts, lines 1790-1909
1790:             checks: changeRequest.checks,
1791:             mergeCapabilities: changeRequest.mergeCapabilities,
1792:             viewerPermissions: changeRequest.viewerPermissions,
1793:             ...(viewer === null || viewer.trim().length === 0 ? {} : { viewer }),
1794:             ...(changeRequest.baseComparison === undefined
1795:               ? {}
1796:               : { baseComparison: changeRequest.baseComparison }),
1797:             ...(changeRequest.behindBy === undefined ? {} : { behindBy: changeRequest.behindBy }),
1798:             ...(changeRequest.autoMergeEnabled === undefined
1799:               ? {}
1800:               : { autoMergeEnabled: changeRequest.autoMergeEnabled }),
1801:             ...(changeRequest.autoMergeMethod === undefined
1802:               ? {}
1803:               : { autoMergeMethod: changeRequest.autoMergeMethod }),
1804:             ...(changeRequest.maintainerCanModify === undefined
1805:               ? {}
1806:               : { maintainerCanModify: changeRequest.maintainerCanModify }),
1807:             ...(changeRequest.workflowApprovalsRequired === undefined
1808:               ? {}
1809:               : { workflowApprovalsRequired: changeRequest.workflowApprovalsRequired }),
1810:           })),
1811:         ),
1812:       ),
1813:     );
1814: 
1815:   const previewFields = (value: PullRequestPreview): PullRequestPreview => ({
1816:     projectId: value.projectId,
1817:     repository: value.repository,
1818:     number: value.number,
1819:     title: value.title,
1820:     url: value.url,
1821:     author: value.author,
1822:     state: value.state,
1823:     isDraft: value.isDraft,
1824:     createdAt: value.createdAt,
1825:   });
1826:   const previewUncached: PullRequestService["Service"]["preview"] = (input) =>
1827:     requireProject(input).pipe(
1828:       Effect.flatMap((project) =>
1829:         (project.api.getChangeRequestPreview ?? project.api.getChangeRequest)({
1830:           cwd: project.project.workspaceRoot,
1831:           repository: project.repository,
1832:           host: project.host,
1833:           number: input.number,
1834:         }).pipe(
1835:           Effect.mapError(toPullRequestError("preview")),
1836:           Effect.map((value) =>
1837:             previewFields({
1838:               ...value,
1839:               projectId: project.project.id,
1840:               repository: project.repository,
1841:             }),
1842:           ),
1843:         ),
1844:       ),
1845:     );
1846: 
1847:   const activityUncached: PullRequestService["Service"]["activity"] = (input) =>
1848:     requireProject(input).pipe(
1849:       Effect.flatMap((project) =>
1850:         project.api
1851:           .getChangeRequestActivity({
1852:             cwd: project.project.workspaceRoot,
1853:             repository: project.repository,
1854:             host: project.host,
1855:             number: input.number,
1856:           })
1857:           .pipe(
1858:             Effect.mapError(toPullRequestError("activity")),
1859:             Effect.map((activity): PullRequestActivity => ({
1860:               ...(activity.author === undefined ? {} : { author: activity.author }),
1861:               ...(activity.reviewers === undefined ? {} : { reviewers: activity.reviewers }),
1862:               comments: activity.comments,
1863:               commentCount: activity.commentCount,
1864:               commentsTruncated: activity.commentsTruncated,
1865:               ...(activity.reviewThreadsTruncated === undefined
1866:                 ? {}
1867:                 : { reviewThreadsTruncated: activity.reviewThreadsTruncated }),
1868:               reviewThreads: activity.reviewThreads,
1869:               commits: activity.commits,
1870:               ...(activity.reactions === undefined ? {} : { reactions: activity.reactions }),
1871:             })),
1872:           ),
1873:
… (1573 more characters in traces.json.gz)
```

## Turn 7

**grep** (completed)

```json
{
  "pattern": "activityUncached|activity:.*ttl|ACTIVITY",
  "path": "apps/server/src/pullRequest"
}
```

Output:

```
Found 2 matches
/work/apps/server/src/pullRequest/PullRequestService.ts:
  Line 1847:   const activityUncached: PullRequestService["Service"]["activity"] = (input) =>

  Line 3255:       return activityUncached(refOfCacheKey(key));

```

## Turn 8

**read** (completed)

```json
{
  "path": "apps/server/src/pullRequest/PullRequestService.ts",
  "offset": 3180,
  "limit": 130
}
```

Output:

```
Read file apps/server/src/pullRequest/PullRequestService.ts, lines 3180-3309
3180:         observedAt: next.observedAt,
3181:       });
3182:       return (current?.state !== next.state || current?.isDraft !== next.isDraft) &&
3183:         ref.host !== undefined
3184:         ? PubSub.publish(stateChanges, {
3185:             host: ref.host,
3186:             repository: ref.repository,
3187:             number: ref.number,
3188:           })
3189:         : Effect.void;
3190:     });
3191:   // Keep routed reports separate; unverified reports must not outrank this environment's reads.
3192:   const reportedStates = new Map<
3193:     string,
3194:     {
3195:       readonly state: PullRequestState;
3196:       readonly isDraft: boolean | undefined;
3197:       readonly atMs: number;
3198:     }
3199:   >();
3200:   const reportState: PullRequestService["Service"]["reportState"] = ({
3201:     reference,
3202:     state,
3203:     isDraft,
3204:   }) =>
3205:     Effect.all([canonicalRef(reference), Clock.currentTimeMillis]).pipe(
3206:       Effect.flatMap(([ref, nowMs]) =>
3207:         Effect.suspend(() => {
3208:           const scope = refScope(ref);
3209:           const reported = reportedStates.get(scope);
3210:           if (
3211:             reported?.state === state &&
3212:             reported.isDraft === isDraft &&
3213:             nowMs - reported.atMs < REPORTED_STATE_DEDUPE_MS
3214:           )
3215:             return Effect.void;
3216:           reportedStates.delete(scope);
3217:           if (reportedStates.size >= REF_EPOCH_CAPACITY) {
3218:             const oldest = reportedStates.keys().next().value;
3219:             if (oldest !== undefined) reportedStates.delete(oldest);
3220:           }
3221:           reportedStates.set(scope, { state, isDraft, atMs: nowMs });
3222:           return ref.host === undefined
3223:             ? Effect.void
3224:             : PubSub.publish(stateChanges, {
3225:                 host: ref.host,
3226:                 repository: ref.repository,
3227:                 number: ref.number,
3228:               });
3229:         }),
3230:       ),
3231:     );
3232:   const detail: PullRequestService["Service"]["detail"] = (input) => {
3233:     const key = refCacheKey(input);
3234:     // Skip reads older than strict summaries; caching them would preserve regressions without asking the host again.
3235:     const read = Cache.get(detailCache, key).pipe(
3236:       Effect.tap((value) => {
3237:         if (value.state === "merged") noteMerged(input);
3238:         const summary = summaryFromDetail(value, lastGoodSummary.peek(key));
3239:         return noteDetailReading(input, summary).pipe(
3240:           Effect.andThen(
3241:             shouldReplaceHeldSummary(key, summary)
3242:               ? lastGoodSummary.record(key, summary)
3243:               : Effect.void,
3244:           ),
3245:         );
3246:       }),
3247:     );
3248:     return input.allowStale === false
3249:       ? read.pipe(Effect.tap((value) => lastGoodDetail.record(key, value)))
3250:       : lastGoodDetail.serveHeld(key, read);
3251:   };
3252: 
3253:   const activityCache = yield* Cache.makeWith(
3254:     (key: string) => {
3255:       return activityUncached(refOfCacheKey(key));
3256:     },
3257:     {
3258:       capacity: DETAIL_CACHE_CAPACITY,
3259:       timeToLive: (exit, key) =>
3260:         Exit.isSuccess(exit) ? detailTimeToLive(lastGoodSummary.peek(key)?.state) : Duration.zero,
3261:     },
3262:   );
3263: 
3264:   const changeBreakdownCache = yield* Cache.makeWith(
3265:     (key: string) => {
3266:       const ref = refOfCacheKey(key);
3267:       return requireProject(ref).pipe(
3268:         Effect.flatMap((project) => {
3269:           const read = project.api.getFileStats;
3270:           if (read === undefined) return Effect.succeed(null);
3271:           return read({
3272:             cwd: project.project.workspaceRoot,
3273:             repository: project.reposito
… (1350 more characters in traces.json.gz)
```

## Turn 9

**grep** (completed)

```json
{
  "pattern": "const detailTimeToLive|DETAIL_TTL|MERGED.*TTL|OPEN.*TTL",
  "path": "apps/server/src/pullRequest/PullRequestService.ts"
}
```

Output:

```
Found 3 matches
/work/apps/server/src/pullRequest/PullRequestService.ts:
  Line 126: const MERGED_DETAIL_CACHE_TTL = Duration.minutes(10);

  Line 127: const detailTimeToLive = (state: PullRequestState | undefined) =>

  Line 128:   state === "merged" ? MERGED_DETAIL_CACHE_TTL : DETAIL_CACHE_TTL;

```

## Turn 10

**read** (completed)

```json
{
  "path": "apps/server/src/pullRequest/PullRequestService.ts",
  "offset": 110,
  "limit": 25
}
```

Output:

```
Read file apps/server/src/pullRequest/PullRequestService.ts, lines 110-134
110: function supersedesReading(current: PullRequestReading | undefined, next: PullRequestReading) {
111:   if (current === undefined) return true;
112:   if (current.state === "merged" && next.state !== "merged") return false;
113:   if (next.updatedAt !== current.updatedAt) return next.updatedAt > current.updatedAt;
114:   return (next.observedAt ?? -Infinity) >= (current.observedAt ?? -Infinity);
115: }
116: 
117: // Providers request one extra row; 99 stays within GitHub/GitLab's 100-row API limit.
118: const DEFAULT_REPOSITORY_LIST_LIMIT = 99;
119: const REPOSITORY_CONCURRENCY = 12;
120: const REPOSITORY_SEARCH_CHUNK = 100;
121: const FILTERED_LIST_READS = 5;
122: 
123: // Host reads spawn CLIs and hit low quotas; briefly share results and identical in-flight reads.
124: const LIST_CACHE_TTL = Duration.seconds(30);
125: const DETAIL_CACHE_TTL = Duration.seconds(60);
126: const MERGED_DETAIL_CACHE_TTL = Duration.minutes(10);
127: const detailTimeToLive = (state: PullRequestState | undefined) =>
128:   state === "merged" ? MERGED_DETAIL_CACHE_TTL : DETAIL_CACHE_TTL;
129: const CHECKS_CACHE_TTL = Duration.seconds(15);
130: const REPORTED_STATE_DEDUPE_MS = 5 * 60 * 1_000;
131: const DIFF_CACHE_TTL = Duration.seconds(60);
132: const COMMIT_DIFF_CACHE_TTL = Duration.minutes(10);
133: const LIST_STATS_CACHE_TTL = Duration.seconds(60);
134: const FILES_VIEWED_CACHE_TTL = Duration.seconds(15);
[Output truncated. Continue reading with offset: 135]
```

## Turn 11

**grep** (completed)

```json
{
  "pattern": "downstreamChecks|include_diverged_commits_count|getDiffRefs",
  "path": "packages/source-control-gitlab/src/server/GitLabPullRequestCli.ts"
}
```

Output:

```
Found 10 matches
/work/packages/source-control-gitlab/src/server/GitLabPullRequestCli.ts:
  Line 115:     return `GitLab CLI failed in getDiffRefs: ${this.detail}`;

  Line 260:       readonly downstreamChecks?: boolean;

  Line 919:   const getDiffRefs = (input: {

  Line 937:               operation: "getDiffRefs",

  Line 1006:         ["include_diverged_commits_count", "true"],

  Line 1289:       : getDiffRefs(input).pipe(

  Line 1369:         if (input.downstreamChecks === false || detail.headPipeline === undefined) return detail;

  Line 1503:         ? getDiffRefs(input)

  Line 1681:           const refs = yield* getDiffRefs(input);

  Line 1739:         const refs = yield* getDiffRefs(input);

```

## Turn 12

**grep** (completed)

```json
{
  "pattern": "isOutdated",
  "path": "apps"
}
```

Output:

```
Found 21 matches
/work/apps/server/src/pullRequest/pullRequestReviewGuideInput.ts:
  Line 16:     .filter((thread) => thread.isResolved || thread.isOutdated)


/work/apps/server/src/provider/providerMaintenanceRunner.ts:
  Line 277: function isOutdatedProvider(provider: ServerProvider | undefined): boolean {

  Line 591:               verifiedProviders.some((verifiedProvider) => isOutdatedProvider(verifiedProvider));


/work/apps/server/src/orchestration-v2/runtimeLayer.test.ts:
  Line 4196:                             isOutdated: false,


/work/apps/mobile/src/features/pull-requests/PullRequestDiscussionScreen.tsx:
  Line 189:                   {thread.isOutdated ? " · Outdated" : ""}


/work/apps/mobile/src/features/pull-requests/PullRequestTimeline.tsx:
  Line 253:               {thread.isOutdated ? " · Outdated" : ""} ·{" "}


/work/apps/mobile/src/features/pull-requests/pullRequestActivityFilter.test.ts:
  Line 35:       isOutdated: false,


/work/apps/mobile/src/features/pull-requests/pullRequestDiffComments.test.ts:
  Line 23:   isOutdated: false,

  Line 57:         { ...thread, isOutdated: true },


/work/apps/mobile/src/features/pull-requests/pullRequestDiffComments.ts:
  Line 76:     if (thread.isOutdated) continue;


/work/apps/web/src/components/pullRequest/pullRequestDetail.logic.ts:
  Line 481:     Pick<PullRequestReviewThread, "path" | "line" | "isResolved" | "isOutdated">,

  Line 708:           isOutdated: item.thread.isOutdated,


/work/apps/web/src/components/pullRequest/PullRequestTimelineTab.tsx:
  Line 415:         {thread.isOutdated ? <span className="shrink-0 font-medium">Outdated</span> : null}


/work/apps/web/src/components/pullRequest/PullRequestReviewAnnotation.tsx:
  Line 235:         {thread.isOutdated ? <span>outdated</span> : null}


/work/apps/web/src/components/pullRequest/pullRequestDetail.logic.test.ts:
  Line 486:     isOutdated: true,

  Line 505:         isOutdated: true,

  Line 640:       isOutdated: false,

  Line 763:           isOutdated: false,

  Line 798:     isOutdated: false,


/work/apps/web/src/components/pullRequest/PullRequestCodeTab.tsx:
  Line 659:                       thread.isOutdated ? "o" : ""


/work/apps/web/src/components/pullRequest/PullRequestSummaryTab.tsx:
  Line 147:       {thread?.isOutdated ? <span className="shrink-0">Outdated</span> : null}

```

**grep** (completed)

```json
{
  "pattern": "placedThreadIds",
  "path": "apps/web/src"
}
```

Output:

```
Found 3 matches
/work/apps/web/src/components/pullRequest/PullRequestCodeTab.tsx:
  Line 589:   const placedThreadIds = (() => {

  Line 623:       if (thread.line === null || !placedThreadIds.has(thread.id)) continue;

  Line 1448:   const orphanThreads = detail.reviewThreads.filter((thread) => !placedThreadIds.has(thread.id));

```

## Turn 13

**read** (completed)

```json
{
  "path": "apps/web/src/components/pullRequest/PullRequestCodeTab.tsx",
  "offset": 580,
  "limit": 90
}
```

Output:

```
Read file apps/web/src/components/pullRequest/PullRequestCodeTab.tsx, lines 580-669
580:   const filePaths = files.map((file) => resolveFileDiffPath(file));
581:   const omittedFileStats = new Map(
582:     loadedSlices.flatMap((slice) =>
583:       slice.omittedFileStats.map((file) => [file.path, file] as const),
584:     ),
585:   );
586:   const fileTreeEntries = diffFileTreeEntries(files);
587:   const threadsByPath = reviewThreadsByPath(detail.reviewThreads);
588:   // File membership does not guarantee a rendered hunk for the thread.
589:   const placedThreadIds = (() => {
590:     const placed = new Set<string>();
591:     // Commit diffs use different line coordinates; list conversations separately.
592:     if (commit !== null) return placed;
593:     for (const file of files) {
594:       for (const thread of threadsByPath.get(resolveFileDiffPath(file)) ?? []) {
595:         if (thread.line !== null && isLineInFileDiff(file, thread.side, thread.line)) {
596:           placed.add(thread.id);
597:         }
598:       }
599:     }
600:     return placed;
601:   })();
602: 
603:   const annotatedFiles = files.map((fileDiff) => {
604:     const fileKey = buildFileDiffRenderKey(fileDiff);
605:     const path = resolveFileDiffPath(fileDiff);
606:     const groups = new Map<string, MutableAnnotationGroup>();
607:     const groupAt = (side: PullRequestDiffSide, line: number) => {
608:       const key = `${side}:${line}`;
609:       const existing = groups.get(key);
610:       if (existing) return existing;
611:       const created: MutableAnnotationGroup = {
612:         side,
613:         line,
614:         threads: [],
615:         pending: [],
616:         draft: false,
617:       };
618:       groups.set(key, created);
619:       return created;
620:     };
621: 
622:     for (const thread of threadsByPath.get(path) ?? []) {
623:       if (thread.line === null || !placedThreadIds.has(thread.id)) continue;
624:       groupAt(thread.side, thread.line).threads.push(thread);
625:     }
626:     if (commit === null) {
627:       for (const comment of pendingComments) {
628:         if (comment.path !== path) continue;
629:         const anchor = getReviewPositionAnchor(comment.position);
630:         groupAt(anchor.side, anchor.line).pending.push(comment);
631:       }
632:     }
633:     if (draft?.fileKey === fileKey) {
634:       const anchor = getReviewPositionAnchor(draft.position);
635:       groupAt(anchor.side, anchor.line).draft = true;
636:     }
637: 
638:     const annotations: ReviewAnnotation[] = [...groups.values()].map((group) => ({
639:       side: toViewerSide(group.side),
640:       lineNumber: group.line,
641:       metadata: { threads: group.threads, pending: group.pending, draft: group.draft },
642:     }));
643:     return {
644:       fileKey,
645:       path,
646:       fileDiff,
647:       annotations,
648:       // The viewer redraws annotations only when their version changes.
649:       annotationsVersion: fnv1a32(
650:         annotations
651:           .map(
652:             ({ side, lineNumber, metadata }) =>
653:               `${side}:${lineNumber}:${metadata.draft ? "d" : ""}:${metadata.pending
654:                 .map((comment) => `${comment.id}:${comment.body}`)
655:                 .join(",")}:${metadata.threads
656:                 .map(
657:                   (thread) =>
658:                     `${thread.id}:${thread.isResolved ? "r" : ""}:${
659:                       thread.isOutdated ? "o" : ""
660:                     }:${thread.comments
661:                       .map(
662:                         (comment) =>
663:                           `${comment.id}:${comment.author?.login ?? ""}:${comment.createdAt}:${comment.body}:${(
664:                             comment.reactions ?? []
665:                           )
666:                             .map((r) => `${r.content}:${r.count}:${r.viewerHasReacted ? "v" : ""}`)
667:                             .join(",")}`,
668:            
… (107 more characters in traces.json.gz)
```

## Turn 14

**shell** (completed)

```sh
git show main:packages/source-control-gitlab/src/server/gitLabMergeRequestJson.ts | grep -n "isOutdated\|line:" | head; git show main:packages/source-control-gitlab/src/server/GitLabPullRequestProvider.ts | grep -n "isOutdated"
```

Output:

```
46:  downstream_pipeline: Schema.optional(Schema.NullOr(RawPipelineSchema)),
71:  head_pipeline: Schema.optional(Schema.NullOr(RawPipelineSchema)),
114:        new_line: Schema.optional(Schema.NullOr(Schema.Int)),
115:        old_line: Schema.optional(Schema.NullOr(Schema.Int)),
347:      : { headPipeline: { id: raw.head_pipeline.id, projectId: raw.head_pipeline.project_id } }),
558:      line: typeof line === "number" && line > 0 ? line : null,
561:      isOutdated: false,
633:      messageHeadline: commit.value.title ?? "",
Exited with code 1
```

## Turn 15

I checked all five candidates against the code. Candidate 10 is a real defect, 11 and 12 report the same defect, and 13 and 14 are refuted.

**Candidate 10 (confirmed): stale cached diff refs vs. fresh discussions.**
- `getChangeRequestActivity` always fetches discussions fresh with `cli.listDiscussions(input)`. It gets the current diff refs from `mergeRequestDetail(input)`, which is `Cache.get(mergeRequestDetails, …)` and lives for `MERGE_REQUEST_DETAIL_TTL = Duration.minutes(1)`.
- The checks poll keeps that cache filled through `getChangeRequestChecks → mergeRequestDetail(input)`.
- Pushes made outside T3 Code (a collaborator, CI, the terminal) don't clear it. Only a refresh or a finished turn calls `forgetChangeRequestReads`.
- **Trigger:** such a push lands after the detail cache was filled, and an activity read runs inside that minute.
- **Wrong result:** threads whose lines survived now carry the new diff's refs and get compared to the old cached refs. They are marked outdated, and mobile hides them from the diff because of `if (thread.isOutdated) continue;`. Threads GitLab left on the old diff match the stale refs and show as current.
- The result is then held in the service's `activityCache` for 60s, or 10 minutes for merged MRs, so the wrong flags can outlive the detail cache.
- Before this PR every GitLab thread was `isOutdated: false`, so the PR introduces this.
- **Fix:** read the current refs fresh, alongside the discussions.

**Candidates 11 and 12:** the same trigger, wrong result and fix as 10.

**Candidate 13 (refuted): extra request cost.** The mechanism is real. A cold cache does trigger a full detail read, with the divergence count and possibly a bridges request. But that is about one extra read per activity read, at most once a minute per MR. It's bounded and not a hot path, so it falls under the performance exclusion.

**Candidate 14 (refuted): outdated threads drawn at stale lines on web.** This already happened before the PR. On `main`, GitLab threads had `isOutdated: false` and the same position line. The web code tab placed them using only `thread.line !== null && isLineInFileDiff(...)`. The PR doesn't change `line` or the web placement. It only adds the outdated flag, which makes mobile skip those threads.

```json
{"verdicts": [{"candidate": 10, "verdict": "confirmed", "file": "packages/source-control-gitlab/src/server/GitLabPullRequestProvider.ts", "line": 350, "title": "Outdated flag compares freshly fetched discussion positions against diff refs from a 1-minute provider cache", "body": "getChangeRequestActivity fetches discussions fresh (`recoverRead(cli.listDiscussions(input), ...)`) but takes the MR's current diff refs from the provider's shared detail cache: `mergeRequestDetail(input).pipe(Effect.map((mergeRequest) => mergeRequest.diffRefs))`, where `mergeRequestDetail` is `Cache.get(mergeRequestDetails, detailKey(input))` with `MERGE_REQUEST_DETAIL_TTL = Duration.minutes(1)`. The checks poll keeps that entry warm through `getChangeRequestChecks -> mergeRequestDetail(input)`, and only a refresh or a finished turn invalidates it through forgetChangeRequestReads. Trigger: a push from outside T3 Code (a collaborator, CI or the terminal) lands after the detail entry was cached, and an activity read happens within the TTL. Wrong result: discussions whose lines survived carry the new diff's base/start/head SHAs, so `isOutdated(discussions.diffRefsByThreadId.get(thread.id), diffRefs)` (line 368) marks them outdated against the stale refs, and mobile drops them from the diff (`if (thread.isOutdated) continue;`). Threads GitLab left on the old diff match the stale refs and show as current. The service's activityCache then holds the result for 60s, or 10 minutes for merged MRs, beyond the detail cache's mismatch. Before this PR every GitLab thread was `isOutdated: false`. Fix: read the current diff refs fresh, for example with cli.getDiffRefs, alongside the discussions.", "reason": "Fresh discussions are compared against diff refs that can be up to a minute stale, so the outdated flags invert after an external push."}, {"candidate": 11, "verdict": "confirmed", "same_as": 10, "reason": "Same stale cached refs vs fresh discussions defect as candidate 10."}, {"candidate": 12, "verdict": "confirmed", "same_as": 10, "reason": "Same stale cached refs vs fresh discussions defect as candidate 10."}, {"candidate": 13, "verdict": "refuted", "same_as": null, "reason": "Performance only: on a cold provider cache an activity read adds one full detail read (`recoverRead(mergeRequestDetail(input)...)`), which is then cached for a minute. That is bounded and not a hot path, so the performance exclusion applies."}, {"candidate": 14, "verdict": "refuted", "same_as": null, "reason": "Pre-existing: on main, decodeDiscussionsJson already returned the position's line with `isOutdated: false`, and PullRequestCodeTab placed threads using only `thread.line !== null && isLineInFileDiff(file, thread.side, thread.line)`, so threads left on an old diff were already drawn at stale lines. The PR does not change `line` or the web placement; it only adds the flag."}]}
```
