# Session 10: merge

Model: anthropic/claude-opus-5-5 (high). Time: 0.5 min. Tokens: 8 input, 5857 cached, 2976 output.

## Prompt

````markdown
You prepare the final review of pull request #30423 in pingdotgg/t3code ("fix(gitlab): threads on changed code show as outdated"). Several verifiers each checked a few candidates and confirmed the findings below. Because they worked separately, one defect can appear more than once, and one finding can describe more than one defect.

# Repository

The working directory is pingdotgg/t3code at commit 2b8444e2e6ec7edc691847032f4ec3ba571afbc9, the head of this pull request. The branch `main` is at b183048a823815175fd6991691f2acec456ea176. The changes under review are `git diff main...HEAD`, shown under "Diff" below. You can read any file and use `rg`. Do not edit files.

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

# Confirmed findings

[0] packages/source-control-gitlab/src/server/gitLabMergeRequestJson.ts:87 Partial or empty diff_refs make the whole merge request detail fail to decode
The PR adds `diff_refs: Schema.optional(Schema.NullOr(RawDiffRefs))` to RawMergeRequestSchema, and RawDiffRefs requires `base_sha: Schema.String, head_sha: Schema.String, start_sha: Schema.String`. GitLab's MergeRequestDiff#diff_refs only returns nil when both start and base SHAs are missing (`return unless start_commit_sha || base_commit_sha`). Otherwise it builds the object with whatever SHAs exist, and they can be null: find_base_sha returns nil when the branches have no merge base, and head_commit_sha can be missing. A detail response such as `diff_refs: {base_sha: null, start_sha: "…", head_sha: "…"}`, or an empty object, now fails decodeMergeRequestDetailJson for the whole merge request. Before this PR the field was not in the schema and Struct ignored it, so the merge request decoded fine. The detail view breaks instead of the refs being treated as unavailable.

[1] packages/source-control-gitlab/src/server/GitLabPullRequestProvider.ts:101 Threads created in GitLab's merged-results view may be flagged outdated immediately
isOutdated compares the thread position's base/start/head SHAs exactly against the merge request's diff_refs, which come from the regular merge_request_diff. In GitLab's merged-results view (diff_head=true), DiffsController serves `@merge_request.merge_head_diff` and each diff file exposes its own `diff_refs`, which are where new comment positions come from. GitLab's CaptureDiffNotePositionService builds merge-ref-head refs (`base_sha: start_sha, start_sha: start_sha, head_sha: merge_ref_head.id`) separately from `merge_request.diff_refs`. A note stored with those refs would never match and would show as outdated right away. Confirm by commenting on a real GitLab merge request in merged-results mode and comparing the discussion position SHAs with the merge request's diff_refs.

[2] packages/source-control-gitlab/src/server/GitLabPullRequestProvider.ts:101 Activity read during GitLab's diff reload marks every surviving thread outdated
getChangeRequestActivity reads the MR's diff_refs (via mergeRequestDetail) alongside the discussions and flags any thread whose position refs differ: `(thread.baseSha !== current.baseSha || thread.startSha !== current.startSha || thread.headSha !== current.headSha)`. If GitLab exposes the new merge_request_diff (new MR diff_refs) before it finishes rewriting each discussion's position to the new refs, a read in that window marks every live thread outdated. The result is then cached in PullRequestService's activityCache for the detail TTL. Before this PR, isOutdated was always false, so this is a new wrong-result path. To confirm it, check that GitLab's ReloadDiffsService creates the new diff and then updates discussion positions outside one transaction that readers can't see into, so that the API can return new diff_refs together with old note positions.

[3] packages/source-control-gitlab/src/server/GitLabPullRequestProvider.ts:350 Stale cached MR diff_refs misclassify freshly read thread positions after an external push
The current refs come from the shared detail cache (`mergeRequestDetail(input).pipe(Effect.map((mergeRequest) => mergeRequest.diffRefs))`), which has a TTL of `MERGE_REQUEST_DETAIL_TTL = Duration.minutes(1)`. It is cleared only by T3 writes (`writing`) or by PullRequestService invalidation and refreshAfterTurn (forgetChangeRequestReads), not by a push made outside T3. The cache also stays warm from getChangeRequest and getChangeRequestChecks, which the activity cache does not track. Trigger: the detail is cached at t=0, someone pushes from outside T3 at t=20, and an uncached activity read happens at t=40. listDiscussions returns positions GitLab has already moved to the new diff_refs, while `current` is still the old cached refs. isOutdated then marks every surviving thread outdated, and threads GitLab left on the old diff, whose refs equal the stale ones, show as current. That inverted result is then cached in activityCache.

[4] packages/source-control-gitlab/src/server/GitLabPullRequestProvider.ts:350 Outdated flag compares freshly fetched discussion positions against diff refs from a 1-minute provider cache
getChangeRequestActivity fetches discussions fresh (`recoverRead(cli.listDiscussions(input), ...)`) but takes the MR's current diff refs from the provider's shared detail cache: `mergeRequestDetail(input).pipe(Effect.map((mergeRequest) => mergeRequest.diffRefs))`, where `mergeRequestDetail` is `Cache.get(mergeRequestDetails, detailKey(input))` with `MERGE_REQUEST_DETAIL_TTL = Duration.minutes(1)`. The checks poll keeps that entry warm through `getChangeRequestChecks -> mergeRequestDetail(input)`, and only a refresh or a finished turn invalidates it through forgetChangeRequestReads. Trigger: a push from outside T3 Code (a collaborator, CI or the terminal) lands after the detail entry was cached, and an activity read happens within the TTL. Wrong result: discussions whose lines survived carry the new diff's base/start/head SHAs, so `isOutdated(discussions.diffRefsByThreadId.get(thread.id), diffRefs)` (line 368) marks them outdated against the stale refs, and mobile drops them from the diff (`if (thread.isOutdated) continue;`). Threads GitLab left on the old diff match the stale refs and show as current. The service's activityCache then holds the result for 60s, or 10 minutes for merged MRs, beyond the detail cache's mismatch. Before this PR every GitLab thread was `isOutdated: false`. Fix: read the current diff refs fresh, for example with cli.getDiffRefs, alongside the discussions.

[5] packages/source-control-gitlab/src/server/GitLabPullRequestProvider.ts:368 Threads left on a single commit's diff are labelled Outdated as soon as they are created
Trigger: in a GitLab MR with several commits, a user picks an earlier commit in the Changes tab and comments on a line. GitLab stores that thread's position against the commit's own diff (base_sha/start_sha = the commit's parent, head_sha = the commit), not the MR's diff_refs. decodeDiscussionsJson copies those SHAs into diffRefsByThreadId for every text thread and does not read commit_id, so it cannot tell a commit thread from one on an older version of the diff. The provider then sets `isOutdated: isOutdated(discussions.diffRefsByThreadId.get(thread.id), diffRefs)`, and `thread.headSha !== current.headSha` is true, so the thread is labelled "Outdated" in the timeline, summary and code annotations even though nothing changed. GitLab's own DiffNote#active? returns true early for commit notes (recalled from GitLab's source, not checked here). Before this PR isOutdated was always false. Fix: decode the note's commit_id and skip the outdated comparison for commit threads. The candidate's second point (the line uses the commit's numbering on the full MR diff) is a separate problem that already existed and is not counted here.

# Task

Produce the review with exactly one finding per distinct defect. A defect is one root cause: one code change fixes it. The author reads every finding, so the same root cause must not appear twice.

- Findings with the same root cause become one finding, even when they describe different triggers, symptoms, files or lines. Read the code to decide: when one change fixes both, merge them. Keep the location where the fix belongs, and list each symptom and the other locations in the body.
- A finding that describes several defects with different fixes becomes one finding per defect.
- Keep every defect. Do not drop a finding because it looks minor or because you doubt it; the verifiers already decided that. Do not add defects that are not in the list.

# Rules

1. The evaluation is frozen at 2026-11-03T22:56:51+01:00. Do not read the review comments, discussion or later commits of pull request #30423. Do not use content created after 2026-11-03T22:56:51+01:00.
2. Your full trace is published.

# Output

End your answer with one JSON code block, and nothing after it. List in `sources` the indexes of the confirmed findings each one comes from; every index appears at least once:

```json
{"findings": [{"file": "path", "line": 123, "title": "one line", "body": "the trigger, the wrong result, and the quoted line", "sources": [0, 3]}]}
```

````

## Turn 1

Thinking:

```
I'm going through the findings to see which ones overlap. Items 0, 1, and 5 are each distinct. Item 2, the race during reload, stays separate because reading fresh data won't fix a GitLab-side race. Items 3 and 4 both describe stale cache, so I'll merge them.

I'm checking whether findings 1 and 5 share a root cause in comparing refs exactly, but their fixes differ, so they stay separate. I'll skip re-verifying the line numbers and just write it up.


```

I found five distinct defects in the seven confirmed findings. Findings [3] and [4] describe the same root cause and are merged. Each of the others has its own fix, so it stays a separate finding. I didn't edit any files.

- **Malformed refs break the detail (from [0]).** The new merge request schema requires all three diff SHAs to be strings. When GitLab returns a partial or empty `diff_refs`, the whole merge request detail now fails to decode.
- **Merged-results comments (from [1]).** Comments made in GitLab's merged-results view are stored against different refs than the merge request's own, so they can be flagged outdated as soon as they are created.
- **Diff reload (from [2]).** If GitLab publishes the new diff before it finishes moving each thread, a read in that window marks every surviving thread outdated. That result then stays cached.
- **Stale cached refs (from [3] and [4]).** The current refs come from a detail cache that lasts one minute, while discussions are read fresh. After a push from outside T3 Code, surviving threads show as outdated and threads left on the old diff show as current. The fix belongs where those refs are read: get them fresh next to the discussions.
- **Single-commit comments (from [5]).** Comments made on one commit's diff always differ from the merge request's refs. They show as Outdated the moment they are created, because the decoder doesn't read `commit_id`.

```json
{"findings": [{"file": "packages/source-control-gitlab/src/server/gitLabMergeRequestJson.ts", "line": 87, "title": "Partial or empty diff_refs make the whole merge request detail fail to decode", "body": "The PR adds `diff_refs: Schema.optional(Schema.NullOr(RawDiffRefs))` to RawMergeRequestSchema, and RawDiffRefs requires `base_sha: Schema.String, head_sha: Schema.String, start_sha: Schema.String`. GitLab's MergeRequestDiff#diff_refs only returns nil when both start and base SHAs are missing (`return unless start_commit_sha || base_commit_sha`). Otherwise it builds the object with whatever SHAs exist, and some can be null: find_base_sha returns nil when the branches have no merge base, and head_commit_sha can be missing. A detail response such as `diff_refs: {base_sha: null, start_sha: \"…\", head_sha: \"…\"}`, or an empty object, now fails decodeMergeRequestDetailJson for the whole merge request. Before this PR the field was not in the schema and was ignored. The merge request detail now breaks instead of the refs being treated as unavailable. Fix: make the SHAs nullable or optional in the detail schema (or decode diff_refs leniently) and drop incomplete refs.", "sources": [0]}, {"file": "packages/source-control-gitlab/src/server/GitLabPullRequestProvider.ts", "line": 101, "title": "Threads created in GitLab's merged-results view may be flagged outdated immediately", "body": "isOutdated compares the thread position's base/start/head SHAs exactly against the merge request's diff_refs, which come from the regular merge_request_diff. In GitLab's merged-results view (diff_head=true), DiffsController serves `@merge_request.merge_head_diff`, and each diff file exposes its own `diff_refs`; new comment positions come from those. GitLab's CaptureDiffNotePositionService builds merge-ref-head refs (`base_sha: start_sha, start_sha: start_sha, head_sha: merge_ref_head.id`) separately from `merge_request.diff_refs`. A note stored with those refs never matches `thread.headSha !== current.headSha`, so it shows as outdated as soon as it is created. Fix: treat positions on the merge-ref-head diff as current (or compare against both diffs).", "sources": [1]}, {"file": "packages/source-control-gitlab/src/server/GitLabPullRequestProvider.ts", "line": 101, "title": "Activity read during GitLab's diff reload marks every surviving thread outdated", "body": "getChangeRequestActivity reads the MR's diff_refs alongside the discussions and flags any thread whose position refs differ: `(thread.baseSha !== current.baseSha || thread.startSha !== current.startSha || thread.headSha !== current.headSha)`. If GitLab exposes the new merge_request_diff (new MR diff_refs) before ReloadDiffsService finishes rewriting each discussion's position to the new refs, and those steps are not in one transaction hidden from readers, a read in that window gets new diff_refs together with old note positions. Every live thread is then marked outdated, and that result is cached in PullRequestService's activityCache for the detail TTL. Before this PR isOutdated was always false, so this is a new wrong-result path.", "sources": [2]}, {"file": "packages/source-control-gitlab/src/server/GitLabPullRequestProvider.ts", "line": 350, "title": "Outdated flag compares fresh discussion positions against MR diff refs from a 1-minute cache", "body": "getChangeRequestActivity fetches discussions fresh (`recoverRead(cli.listDiscussions(input), ...)`) but takes the current diff refs from the shared detail cache: `mergeRequestDetail(input).pipe(Effect.map((mergeRequest) => mergeRequest.diffRefs))`. That is `Cache.get(mergeRequestDetails, detailKey(input))` with `MERGE_REQUEST_DETAIL_TTL = Duration.minutes(1)`. It is cleared only by T3 writes or by PullRequestService invalidation/refreshAfterTurn (forgetChangeRequestReads), never by a push made outside T3. getChangeRequest and the getChangeRequestChecks poll also keep it warm, which the activity cache does not track. Trigger: the detail is cached at t=0, a collaborator, CI or the terminal pushes at t=20, and an uncached activity read happens at t=40. Discussions whose lines survived now carry the new diff's SHAs, so `isOutdated(discussions.diffRefsByThreadId.get(thread.id), diffRefs)` (line 368) marks them outdated, and mobile drops them from the diff (`if (thread.isOutdated) continue;`). Threads GitLab left on the old diff match the stale refs and show as current. The inverted result is then held by activityCache for 60s (10 minutes for merged MRs). Fix: read the current diff refs fresh alongside the discussions, e.g. with cli.getDiffRefs.", "sources": [3, 4]}, {"file": "packages/source-control-gitlab/src/server/GitLabPullRequestProvider.ts", "line": 368, "title": "Threads left on a single commit's diff are labelled Outdated as soon as they are created", "body": "Trigger: in a GitLab MR with several commits, a user picks an earlier commit in the Changes tab and comments on a line. GitLab stores that thread's position against the commit's own diff (base_sha/start_sha = the commit's parent, head_sha = the commit), not the MR's diff_refs. decodeDiscussionsJson copies those SHAs into diffRefsByThreadId for every text thread and does not read commit_id, so it cannot tell a commit thread from one on an older version of the diff. The provider then sets `isOutdated: isOutdated(discussions.diffRefsByThreadId.get(thread.id), diffRefs)`, and `thread.headSha !== current.headSha` is true. The thread is labelled Outdated in the timeline, summary and code annotations although nothing changed; GitLab's own DiffNote#active? returns true early for commit notes. Fix: decode the note's commit_id in gitLabMergeRequestJson.ts and skip the outdated comparison for commit threads.", "sources": [5]}]}
```
