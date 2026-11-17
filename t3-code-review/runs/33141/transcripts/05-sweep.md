# Session 5: sweep

Model: anthropic/claude-opus-5-5 (high). Time: 1.3 min. Tokens: 12 input, 81650 cached, 7701 output.

## Prompt

````markdown
You are the last reviewer of pull request #33141 in pingdotgg/t3code. Other reviewers already went through the change; their candidates are listed below. Your job is the gaps: find the defects that are not on that list. Another reviewer verifies every candidate afterwards, so a wrong candidate costs nothing and a missed bug is the expensive mistake. Return every candidate with a nameable failure scenario, even when you are unsure.

# Pull request

ci(release): scheduled nightly checks read 10 KB instead of 28 MB

## Problem

The half-hourly nightly check lists every release through REST, with all assets and no retries. Today that is about 28.6 MB over 795 releases. Four scheduled runs failed on a 500 or 504 from that list, for example [this run](https://github.com/pingdotgg/t3code/actions/runs/42057337624/job/127349211758). In a 14-day sample, 578 of 660 scheduled checks started inside the six-hour cooldown, so most of that download decided nothing.

## Change

- `findLatestNightly` reads only `tagName`, `isDraft`, and `publishedAt` through GraphQL, 100 releases per page.
- A scheduled check stops at the first page that shows a published nightly inside the six-hour gap. Any nightly inside the gap means the newest one is too, so the skip is exact.
- Otherwise it reads every page and picks the newest nightly by `publishedAt`. Release order follows the tagged commit date, not publication, so there is no other safe early stop. Stable promotion always reads every page.
- Release, compare, and commit reads retry 5xx and network errors (Octokit reports these as 500) three times with 2s, 5s, and 10s waits. Then the job fails, so the release does not run. 401, 403, 404, 422, and GraphQL query errors fail at once.
- `release.yml` `resolve_commit` only passes `core` to two calls so retry warnings show in the log.

Unchanged: the six-hour rule, legacy `nightly-v` tags, draft exclusion, the compare and default-branch checks, the dispatch-from-main rule, and the runner size (that is [#28304](https://github.com/pingdotgg/t3code/pull/28304)).

## Scope and approval

Maintainer-requested release CI work by Theo (`t3dotgg`, listed in `.github/TRIAGE_EXEMPTIONS.td` on `main`). This is one of two separate PRs. The other removes the full checkout from the hosted web alias job and does not touch these files.

## Verification

- `node --test .github/scripts/check-nightly-release.test.cjs`: 25 pass. The same tests against `main`'s script: 20 fail. New cases cover 504 and 500 then success, exhausted retries, no retry for 401, 422, and query errors, a retry on page 2, the exact six-hour boundary, early stop on page 1, full scan across pages, and stable promotion across pages.
- Read-only run against live `pingdotgg/t3code` data with the new script:
  - 2h after the last nightly: skip after 1 page, 9.6 KB.
  - Gap passed: 8 pages, 77 KB, then compare.
  - Stable: `v0.1.8-nightly.20261108.4380`, the same tag the old REST scan picks from 28.6 MB.
- `vp run check:changed`: all pass.

Created with Claude Opus 5.5 in Claude Code.

🤖 Generated with [Claude Code](https://claude.com/claude-code)


# Repository

The working directory is pingdotgg/t3code at commit 026f1dcf95c46db3174ba4788274f2a6d5717a25, the head of this pull request. The branch `main` is at 521ac7c218b3faa74281fb72fc36ce74a0951fb3, where the pull request starts. The changes to review are `git diff main...HEAD`, shown under "Diff" below. You can read any file, run commands and tests, read the git history and use the web. GitHub and its mirrors are blocked. `rg` (ripgrep) is installed. Dependencies are installed: when a suspicion can be tested, write a few lines under `/tmp/hunt` or a small test beside the code and run it with the repository's test runner, then delete what you added.

# Diff

```diff
diff --git a/.github/scripts/check-nightly-release.cjs b/.github/scripts/check-nightly-release.cjs
index 943bf1169..0d8879bad 100644
--- a/.github/scripts/check-nightly-release.cjs
+++ b/.github/scripts/check-nightly-release.cjs
@@ -1,4 +1,23 @@
 const MINIMUM_RELEASE_GAP_MS = 6 * 60 * 60 * 1000;
+// Waits before each retry of a read that failed with a 5xx or a network error.
+const RETRY_DELAYS_MS = [2_000, 5_000, 10_000];
+
+const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
+
+// Octokit reports network failures as status 500, so this also covers resets.
+// Auth, permission, validation, and GraphQL query errors fail at once.
+async function withRetry(label, request, { core, sleep = defaultSleep } = {}) {
+  for (let attempt = 0; ; attempt++) {
+    try {
+      return await request();
+    } catch (error) {
+      const delay = RETRY_DELAYS_MS[attempt];
+      if (delay === undefined || !(error?.status >= 500)) throw error;
+      core?.warning(`${label} failed with status ${error.status}. Retrying in ${delay / 1000}s.`);
+      await sleep(delay);
+    }
+  }
+}
 
 function repositoryDefaultBranch(context) {
   const branch = context.payload.repository?.default_branch;
@@ -8,13 +27,14 @@ function repositoryDefaultBranch(context) {
   return branch;
 }
 
-async function assertCommitOnDefaultBranch({ github, context, sha }) {
+async function assertCommitOnDefaultBranch({ github, context, core, sleep, sha }) {
   const defaultBranch = repositoryDefaultBranch(context);
-  const { data: comparison } = await github.rest.repos.compareCommitsWithBasehead({
-    ...context.repo,
-    basehead: `${sha}...${defaultBranch}`,
-    per_page: 1,
-  });
+  const basehead = `${sha}...${defaultBranch}`;
+  const { data: comparison } = await withRetry(
+    `Compare ${basehead}`,
+    () => github.rest.repos.compareCommitsWithBasehead({ ...context.repo, basehead, per_page: 1 }),
+    { core, sleep },
+  );
   if (comparison.status !== "ahead" && comparison.status !== "identical") {
     throw new Error(
       `Release commit ${sha} is not contained in ${defaultBranch} (${comparison.status}).`,
@@ -22,7 +42,7 @@ async function assertCommitOnDefaultBranch({ github, context, sha }) {
   }
 }
 
-async function assertReleaseSource({ github, context, releaseChannel }) {
+async function assertReleaseSource({ github, context, core, sleep, releaseChannel }) {
   if (releaseChannel === "preview") return;
   if (releaseChannel !== "stable" && releaseChannel !== "nightly") {
     throw new Error(`Unsupported release channel: ${releaseChannel}`);
@@ -35,58 +55,92 @@ async function assertReleaseSource({ github, context, releaseChannel }) {
     );
   }
 
-  await assertCommitOnDefaultBranch({ github, context, sha: context.sha });
+  await assertCommitOnDefaultBranch({ github, context, core, sleep, sha: context.sha });
 }
 
 const isNightlyTag = (tag) => /^v.*-nightly\./.test(tag) || tag.startsWith("nightly-v");
 
-async function findLatestNightly({ github, context }) {
-  const releases = await github.paginate(github.rest.repos.listReleases, {
-    ...context.repo,
-    per_page: 100,
-  });
-  return releases
-    .filter((release) => !release.draft && release.published_at && isNightlyTag(release.tag_name))
-    .sort((a, b) => Date.parse(b.published_at) - Date.parse(a.published_at))[0];
+// Only the three fields the gate reads. The REST list also returns every asset,
+// which made a full scan tens of megabytes.
+const RELEASES_QUERY = `
+  query ($owner: String!, $repo: String!, $cursor: String) {
+    repository(owner: $owner, name: $repo) {
+      releases(first: 100, after: $cursor, orderBy: { field: CREATED_AT, direction: DESC }) {
+        pageInfo { hasNextPage endCursor }
+        nodes { tagName isDraft publishedAt }
+      }
+    }
+  }
+`;
+
+// Returns the nightly with the newest publishedAt. Release order follows the
+// tagged commit date, not publication, so every page is read unless `isSettled`
+// says the newest nightly seen so far already decides the caller's answer.
+async function findLatestNightly({ github, context, core, sleep, isSettled = () => false }) {
+  let latest;
+  let cursor = null;
+  do {
+    const { repository } = await withRetry(
+      "List releases",
+      () => github.graphql(RELEASES_QUERY, { ...context.repo, cursor }),
+      { core, sleep },
+    );
+    const { nodes, pageInfo } = repository.releases;
+    for (const release of nodes) {
+      if (release.isDraft || !release.publishedAt || !isNightlyTag(release.tagName)) continue;
+      if (!latest || Date.parse(release.publishedAt) > Date.parse(latest.publishedAt)) {
+        latest = release;
+      }
+    }
+    if (latest && isSettled(latest)) return latest;
+    cursor = pageInfo.hasNextPage ? pageInfo.endCursor : null;
+  } while (cursor);
+  return latest;
 }
 
-async function shouldReleaseNightly({ github, context, core, now = Date.now() }) {
-  const lastNightly = await findLatestNightly({ github, context });
+async function shouldReleaseNightly({ github, context, core, sleep, now = Date.now() }) {
+  const isInGap = (release) => now - Date.parse(release.publishedAt) < MINIMUM_RELEASE_GAP_MS;
+  // Any nightly inside the gap means the newest one is too, so stop reading.
+  const lastNightly = await findLatestNightly({ github, context, core, sleep, isSettled: isInGap });
 
   if (!lastNightly) {
     core.info("No published nightly found. Proceeding with release.");
     return true;
   }
 
-  if (now - Date.parse(lastNightly.published_at) < MINIMUM_RELEASE_GAP_MS) {
-    core.info(`Nightly ${lastNightly.tag_name} was published less than six hours ago. Skipping.`);
+  const tag = lastNightly.tagName;
+  if (isInGap(lastNightly)) {
+    core.info(`Nightly ${tag} was published less than six hours ago. Skipping.`);
     return false;
   }
 
-  const { data: comparison } = await github.rest.repos.compareCommitsWithBasehead({
-    ...context.repo,
-    basehead: `${lastNightly.tag_name}...${context.sha}`,
-    per_page: 1,
-  });
+  const basehead = `${tag}...${context.sha}`;
+  const { data: comparison } = await withRetry(
+    `Compare ${basehead}`,
+    () => github.rest.repos.compareCommitsWithBasehead({ ...context.repo, basehead, per_page: 1 }),
+    { core, sleep },
+  );
   if (comparison.status !== "ahead") {
-    core.info(
-      `Candidate commit is ${comparison.status} relative to ${lastNightly.tag_name}. Skipping.`,
-    );
+    core.info(`Candidate commit is ${comparison.status} relative to ${tag}. Skipping.`);
     return false;
   }
 
-  core.info(`New commits since ${lastNightly.tag_name}, and the six-hour gap has passed.`);
+  core.info(`New commits since ${tag}, and the six-hour gap has passed.`);
   return true;
 }
 
-async function resolveLatestNightlyCommit({ github, context, core }) {
-  const lastNightly = await findLatestNightly({ github, context });
+async function resolveLatestNightlyCommit({ github, context, core, sleep }) {
+  const lastNightly = await findLatestNightly({ github, context, core, sleep });
   if (!lastNightly) {
     throw new Error("No published nightly found. Stable releases build the latest nightly commit.");
   }
 
-  const tag = lastNightly.tag_name;
-  const { data: commit } = await github.rest.repos.getCommit({ ...context.repo, ref: tag });
+  const tag = lastNightly.tagName;
+  const { data: commit } = await withRetry(
+    `Read commit ${tag}`,
+    () => github.rest.repos.getCommit({ ...context.repo, ref: tag }),
+    { core, sleep },
+  );
   const version = /^(?:nightly-)?v(\d+\.\d+\.\d+)-nightly\./.exec(tag)?.[1];
   if (!version) {
     throw new Error(`Cannot derive a stable version from nightly tag ${tag}.`);
diff --git a/.github/scripts/check-nightly-release.test.cjs b/.github/scripts/check-nightly-release.test.cjs
index f55d29c10..b06ace76f 100644
--- a/.github/scripts/check-nightly-release.test.cjs
+++ b/.github/scripts/check-nightly-release.test.cjs
@@ -9,11 +9,12 @@ const {
 const now = Date.parse("2026-09-05T12:00:00Z");
 const hour = 60 * 60 * 1000;
 const nightly = (hoursAgo, overrides = {}) => ({
-  tag_name: "v1.0.1-nightly.20260905.123",
-  draft: false,
-  published_at: new Date(now - hoursAgo * hour).toISOString(),
+  tagName: "v1.0.1-nightly.20260905.123",
+  isDraft: false,
+  publishedAt: new Date(now - hoursAgo * hour).toISOString(),
   ...overrides,
 });
+const httpError = (status) => Object.assign(new Error(`HTTP ${status}`), { status });
 
 function releaseSourceFixture({
   comparisonStatus = "ahead",
@@ -73,26 +74,49 @@ for (const comparisonStatus of ["behind", "diverged"]) {
   });
 }
 
-function fixture({ releases = [nightly(7)], comparisonStatus = "ahead" } = {}) {
+// `pages` holds the GraphQL release pages; `releases` is shorthand for one page.
+// `failures` are thrown, in order, before the listed pages are served.
+function fixture({
+  releases = [nightly(7)],
+  pages = [releases],
+  failures = [],
+  comparisonStatus = "ahead",
+} = {}) {
   const calls = [];
+  const cursors = [];
+  const sleeps = [];
   return {
     calls,
+    cursors,
+    sleeps,
     options: {
       now,
+      sleep: async (ms) => sleeps.push(ms),
       context: { repo: { owner: "example", repo: "app" }, sha: "new" },
-      core: { info() {} },
+      core: { info() {}, warning() {} },
       github: {
         rest: {
           repos: {
-            listReleases() {},
             async compareCommitsWithBasehead(params) {
               calls.push(params);
               return { data: { status: comparisonStatus } };
             },
           },
         },
-        async paginate() {
-          return releases;
+        async graphql(_query, { owner, repo, cursor }) {
+          assert.deepEqual({ owner, repo }, { owner: "example", repo: "app" });
+          cursors.push(cursor);
+          if (failures.length > 0) throw failures.shift();
+          const index = cursor === null ? 0 : Number(cursor);
+          const hasNextPage = index + 1 < pages.length;
+          return {
+            repository: {
+              releases: {
+                nodes: pages[index],
+                pageInfo: { hasNextPage, endCursor: hasNextPage ? String(index + 1) : null },
+              },
+            },
+          };
         },
       },
     },
@@ -101,31 +125,120 @@ function fixture({ releases = [nightly(7)], comparisonStatus = "ahead" } = {}) {
 
 test("releases the first nightly when no nightly is published", async () => {
   const { options } = fixture({
-    releases: [nightly(0, { tag_name: "v1.0.0" }), nightly(0, { draft: true })],
+    releases: [nightly(0, { tagName: "v1.0.0" }), nightly(0, { isDraft: true })],
   });
   assert.equal(await shouldReleaseNightly(options), true);
 });
 
 test("uses publication time, not release order or the tagged commit date", async () => {
   const { options } = fixture({
-    releases: [nightly(10), nightly(1), nightly(20, { tag_name: "nightly-v0.9.0" })],
+    releases: [nightly(10), nightly(1), nightly(20, { tagName: "nightly-v0.9.0" })],
+  });
+  assert.equal(await shouldReleaseNightly(options), false);
+});
+
+test("the six-hour gap ends exactly six hours after publication", async () => {
+  const atBoundary = fixture({ releases: [nightly(6)] });
+  assert.equal(await shouldReleaseNightly(atBoundary.options), true);
+  const justInside = fixture({ releases: [nightly(6 - 1 / 3_600_000)] });
+  assert.equal(await shouldReleaseNightly(justInside.options), false);
+  assert.equal(justInside.calls.length, 0);
+});
+
+test("stops reading releases once a nightly inside the gap is seen", async () => {
+  const { options, cursors } = fixture({ pages: [[nightly(10), nightly(2)], [nightly(30)]] });
+  assert.equal(await shouldReleaseNightly(options), false);
+  assert.deepEqual(cursors, [null]);
+});
+
+test("reads every page when no nightly seen so far settles the gap", async () => {
+  const { options, cursors, calls } = fixture({
+    pages: [
+      [nightly(10), nightly(0, { tagName: "v1.0.0" })],
+      [nightly(1, { tagName: "nightly-v0.9.0" })],
+    ],
   });
   assert.equal(await shouldReleaseNightly(options), false);
+  assert.deepEqual(cursors, [null, "1"]);
+  assert.equal(calls.length, 0);
+});
+
+test("compares against the newest nightly across pages once the gap has passed", async () => {
+  const { options, calls } = fixture({
+    pages: [[nightly(10, { tagName: "v1.0.1-nightly.20260905.100" })], [nightly(8)]],
+  });
+  assert.equal(await shouldReleaseNightly(options), true);
+  assert.deepEqual(
+    calls.map((call) => call.basehead),
+    ["v1.0.1-nightly.20260905.123...new"],
+  );
 });
 
 test("ignores stable releases and drafts when checking the gap", async () => {
   const { options } = fixture({
-    releases: [nightly(0, { tag_name: "v1.0.0" }), nightly(0, { draft: true }), nightly(7)],
+    releases: [nightly(0, { tagName: "v1.0.0" }), nightly(0, { isDraft: true }), nightly(7)],
+  });
+  assert.equal(await shouldReleaseNightly(options), true);
+});
+
+test("retries transient release list failures with bounded backoff", async () => {
+  const { options, sleeps } = fixture({ failures: [httpError(504), httpError(500)] });
+  assert.equal(await shouldReleaseNightly(options), true);
+  assert.deepEqual(sleeps, [2_000, 5_000]);
+});
+
+test("fails instead of releasing when transient failures outlast the retries", async () => {
+  const failures = [500, 504, 502, 503].map(httpError);
+  const { options, cursors, sleeps } = fixture({ failures });
+  await assert.rejects(shouldReleaseNightly(options), /HTTP 503/);
+  assert.equal(cursors.length, 4);
+  assert.deepEqual(sleeps, [2_000, 5_000, 10_000]);
+});
+
+for (const failure of [httpError(401), httpError(422), new Error("GraphQL query error")]) {
+  test(`fails at once without retrying: ${failure.message}`, async () => {
+    const { options, cursors } = fixture({ failures: [failure] });
+    await assert.rejects(shouldReleaseNightly(options), failure);
+    assert.equal(cursors.length, 1);
+  });
+}
+
+test("retries a transient failure on a later page without losing earlier pages", async () => {
+  const { options, cursors, calls } = fixture({
+    pages: [[nightly(10)], [nightly(8, { tagName: "v1.0.1-nightly.20260905.200" })]],
   });
+  const graphql = options.github.graphql;
+  let failed = false;
+  options.github.graphql = async (query, variables) => {
+    if (variables.cursor === "1" && !failed) {
+      failed = true;
+      cursors.push(variables.cursor);
+      throw httpError(502);
+    }
+    return graphql(query, variables);
+  };
   assert.equal(await shouldReleaseNightly(options), true);
+  assert.deepEqual(cursors, [null, "1", "1"]);
+  assert.deepEqual(
+    calls.map((call) => call.basehead),
+    ["v1.0.1-nightly.20260905.200...new"],
+  );
 });
 
-test("fails instead of releasing when GitHub cannot supply release state", async () => {
-  const { options } = fixture();
-  options.github.paginate = async () => {
-    throw new Error("GitHub unavailable");
+test("retries a transient comparison failure", async () => {
+  const { options, calls, sleeps } = fixture();
+  const compare = options.github.rest.repos.compareCommitsWithBasehead;
+  let failed = false;
+  options.github.rest.repos.compareCommitsWithBasehead = async (params) => {
+    if (!failed) {
+      failed = true;
+      throw httpError(500);
+    }
+    return compare(params);
   };
-  await assert.rejects(shouldReleaseNightly(options), /GitHub unavailable/);
+  assert.equal(await shouldReleaseNightly(options), true);
+  assert.equal(calls.length, 1);
+  assert.deepEqual(sleeps, [2_000]);
 });
 
 for (const status of ["behind", "diverged"]) {
@@ -137,9 +250,9 @@ for (const status of ["behind", "diverged"]) {
 
 const { resolveLatestNightlyCommit } = require("./check-nightly-release.cjs");
 
-function nightlyCommitFixture({ releases, commitSha = "abc123" }) {
+function nightlyCommitFixture({ releases, pages, commitSha = "abc123" }) {
   const refs = [];
-  const { options } = fixture({ releases });
+  const { options } = fixture({ releases, pages });
   options.github.rest.repos.getCommit = async ({ ref }) => {
     refs.push(ref);
     return { data: { sha: commitSha } };
@@ -150,10 +263,10 @@ function nightlyCommitFixture({ releases, commitSha = "abc123" }) {
 test("stable releases resolve the commit of the newest published nightly", async () => {
   const { options, refs } = nightlyCommitFixture({
     releases: [
-      nightly(10, { tag_name: "v1.0.1-nightly.20260905.100" }),
-      nightly(1, { tag_name: "v1.0.1-nightly.20260905.123" }),
-      nightly(0, { tag_name: "v1.0.0" }),
-      nightly(0, { draft: true, tag_name: "v1.0.1-nightly.20260905.999" }),
+      nightly(10, { tagName: "v1.0.1-nightly.20260905.100" }),
+      nightly(1, { tagName: "v1.0.1-nightly.20260905.123" }),
+      nightly(0, { tagName: "v1.0.0" }),
+      nightly(0, { isDraft: true, tagName: "v1.0.1-nightly.20260905.999" }),
     ],
     commitSha: "deadbeef",
   });
@@ -167,7 +280,23 @@ test("stable releases resolve the commit of the newest published nightly", async
 
 test("stable releases derive the version from legacy nightly tags", async () => {
   const { options } = nightlyCommitFixture({
-    releases: [nightly(1, { tag_name: "nightly-v0.9.0-nightly.20260905.5" })],
+    releases: [nightly(1, { tagName: "nightly-v0.9.0-nightly.20260905.5" })],
   });
   assert.equal((await resolveLatestNightlyCommit(options)).version, "0.9.0");
 });
+
+test("stable releases read every page, even after a recent nightly", async () => {
+  const { options, refs } = nightlyCommitFixture({
+    pages: [
+      [nightly(2, { tagName: "v1.0.1-nightly.20260905.100" })],
+      [nightly(1, { tagName: "v1.0.1-nightly.20260905.123" })],
+    ],
+  });
+  assert.equal((await resolveLatestNightlyCommit(options)).tag, "v1.0.1-nightly.20260905.123");
+  assert.deepEqual(refs, ["v1.0.1-nightly.20260905.123"]);
+});
+
+test("stable releases fail when no nightly is published", async () => {
+  const { options } = nightlyCommitFixture({ releases: [nightly(1, { tagName: "v1.0.0" })] });
+  await assert.rejects(resolveLatestNightlyCommit(options), /No published nightly found/);
+});
diff --git a/.github/workflows/release.yml b/.github/workflows/release.yml
index 9df801c10..15863c9cf 100644
--- a/.github/workflows/release.yml
+++ b/.github/workflows/release.yml
@@ -84,14 +84,14 @@ jobs:
                 ? dispatchChannel
                 : 'stable';
 
-            await assertReleaseSource({ github, context, releaseChannel });
+            await assertReleaseSource({ github, context, core, releaseChannel });
 
             if (context.eventName === 'schedule') {
               core.setOutput('has_changes', await shouldReleaseNightly({ github, context, core }));
               core.setOutput('ref', context.sha);
             } else if (context.eventName === 'workflow_dispatch' && dispatchChannel === 'stable') {
               const { tag, sha, version } = await resolveLatestNightlyCommit({ github, context, core });
-              await assertCommitOnDefaultBranch({ github, context, sha });
+              await assertCommitOnDefaultBranch({ github, context, core, sha });
               core.notice(`Stable release builds ${sha}, the commit shipped by ${tag}.`);
               core.setOutput('ref', sha);
               core.setOutput('nightly_version', version);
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

1. The evaluation is frozen at 2026-11-08T16:58:16-08:00, when this commit was pushed for review.
2. Do not read the review comments, discussion or later commits of pull request #33141, on GitHub or anywhere else.
3. Do not use content created after 2026-11-08T16:58:16-08:00.
4. Your full trace is published and checked against these rules.

# Output

End your answer with one JSON code block, and nothing after it:

```json
{"candidates": [{"file": "path/from/repository/root", "line": 123, "title": "one line", "body": "the trigger, the wrong result, and the evidence you have", "sure": 3}]}
```

`sure` is 1 to 5. An empty list is a valid answer only after you went through every changed file.

````

## Turn 1

**grep** (completed)

```json
{
  "pattern": "check-nightly-release|findLatestNightly|shouldReleaseNightly|resolveLatestNightlyCommit|assertCommitOnDefaultBranch|assertReleaseSource",
  "path": "."
}
```

Output:

```
Found 50 matches
/work/.github/scripts/check-nightly-release.test.cjs:
  Line 4:   assertCommitOnDefaultBranch,

  Line 5:   assertReleaseSource,

  Line 6:   shouldReleaseNightly,

  Line 7: } = require("./check-nightly-release.cjs");

  Line 52:   await assertReleaseSource({ ...options, releaseChannel: "preview" });

  Line 60:       assertReleaseSource({ ...options, releaseChannel }),

  Line 71:       assertCommitOnDefaultBranch({ ...options, sha: "release-commit" }),

  Line 130:   assert.equal(await shouldReleaseNightly(options), true);

  Line 137:   assert.equal(await shouldReleaseNightly(options), false);

  Line 142:   assert.equal(await shouldReleaseNightly(atBoundary.options), true);

  Line 144:   assert.equal(await shouldReleaseNightly(justInside.options), false);

  Line 150:   assert.equal(await shouldReleaseNightly(options), false);

  Line 161:   assert.equal(await shouldReleaseNightly(options), false);

  Line 170:   assert.equal(await shouldReleaseNightly(options), true);

  Line 181:   assert.equal(await shouldReleaseNightly(options), true);

  Line 186:   assert.equal(await shouldReleaseNightly(options), true);

  Line 193:   await assert.rejects(shouldReleaseNightly(options), /HTTP 503/);

  Line 201:     await assert.rejects(shouldReleaseNightly(options), failure);

  Line 220:   assert.equal(await shouldReleaseNightly(options), true);

  Line 239:   assert.equal(await shouldReleaseNightly(options), true);

  Line 247:     assert.equal(await shouldReleaseNightly(options), false);

  Line 251: const { resolveLatestNightlyCommit } = require("./check-nightly-release.cjs");

  Line 273:   assert.deepEqual(await resolveLatestNightlyCommit(options), {

  Line 285:   assert.equal((await resolveLatestNightlyCommit(options)).version, "0.9.0");

  Line 295:   assert.equal((await resolveLatestNightlyCommit(options)).tag, "v1.0.1-nightly.20260905.123");

  Line 301:   await assert.rejects(resolveLatestNightlyCommit(options), /No published nightly found/);


/work/.github/scripts/check-nightly-release.cjs:
  Line 30: async function assertCommitOnDefaultBranch({ github, context, core, sleep, sha }) {

  Line 45: async function assertReleaseSource({ github, context, core, sleep, releaseChannel }) {

  Line 58:   await assertCommitOnDefaultBranch({ github, context, core, sleep, sha: context.sha });

  Line 79: async function findLatestNightly({ github, context, core, sleep, isSettled = () => false }) {

  Line 101: async function shouldReleaseNightly({ github, context, core, sleep, now = Date.now() }) {

  Line 104:   const lastNightly = await findLatestNightly({ github, context, core, sleep, isSettled: isInGap });

  Line 132: async function resolveLatestNightlyCommit({ github, context, core, sleep }) {

  Line 133:   const lastNightly = await findLatestNightly({ github, context, core, sleep });

  Line 154:   assertCommitOnDefaultBranch,

  Line 155:   assertReleaseSource,

  Line 156:   shouldReleaseNightly,

  Line 157:   resolveLatestNightlyCommit,


/work/.review-history/.github/scripts/check-nightly-release.cjs.md:
  Line 1: # .github/scripts/check-nightly-release.cjs


/work/.review-history/INDEX.md:
  Line 5: - .github/scripts/check-nightly-release.cjs.md: 2 past fixes, 1 past bot comments.


/work/.github/workflows/ci.yml:
  Line 296:         run: node --test .github/scripts/check-nightly-release.test.cjs .github/scripts/vercel-deployment-output.test.cjs


/work/.github/workflows/release.yml:
  Line 74:               assertCommitOnDefaultBranch,

  Line 75:               assertReleaseSource,

  Line 76:               shouldReleaseNightly,

  Line 77:               resolveLatestNightlyCommit,

  Line 78:             } = require('./.github/scripts/check-nightly-release.cjs');

  Line 87:             await assertReleaseSource({ github, context, core, releaseChannel });

  Line 90:               core.setOutput('has_changes', await shouldReleaseNightly({ github, context, core }));

  Line 93:               const {
… (177 more characters in traces.json.gz)
```

**read** (completed)

```json
{
  "path": ".github/scripts/check-nightly-release.cjs"
}
```

Output:

```
Read file .github/scripts/check-nightly-release.cjs, lines 1-158
1: const MINIMUM_RELEASE_GAP_MS = 6 * 60 * 60 * 1000;
2: // Waits before each retry of a read that failed with a 5xx or a network error.
3: const RETRY_DELAYS_MS = [2_000, 5_000, 10_000];
4: 
5: const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
6: 
7: // Octokit reports network failures as status 500, so this also covers resets.
8: // Auth, permission, validation, and GraphQL query errors fail at once.
9: async function withRetry(label, request, { core, sleep = defaultSleep } = {}) {
10:   for (let attempt = 0; ; attempt++) {
11:     try {
12:       return await request();
13:     } catch (error) {
14:       const delay = RETRY_DELAYS_MS[attempt];
15:       if (delay === undefined || !(error?.status >= 500)) throw error;
16:       core?.warning(`${label} failed with status ${error.status}. Retrying in ${delay / 1000}s.`);
17:       await sleep(delay);
18:     }
19:   }
20: }
21: 
22: function repositoryDefaultBranch(context) {
23:   const branch = context.payload.repository?.default_branch;
24:   if (!branch) {
25:     throw new Error("GitHub did not provide the repository default branch.");
26:   }
27:   return branch;
28: }
29: 
30: async function assertCommitOnDefaultBranch({ github, context, core, sleep, sha }) {
31:   const defaultBranch = repositoryDefaultBranch(context);
32:   const basehead = `${sha}...${defaultBranch}`;
33:   const { data: comparison } = await withRetry(
34:     `Compare ${basehead}`,
35:     () => github.rest.repos.compareCommitsWithBasehead({ ...context.repo, basehead, per_page: 1 }),
36:     { core, sleep },
37:   );
38:   if (comparison.status !== "ahead" && comparison.status !== "identical") {
39:     throw new Error(
40:       `Release commit ${sha} is not contained in ${defaultBranch} (${comparison.status}).`,
41:     );
42:   }
43: }
44: 
45: async function assertReleaseSource({ github, context, core, sleep, releaseChannel }) {
46:   if (releaseChannel === "preview") return;
47:   if (releaseChannel !== "stable" && releaseChannel !== "nightly") {
48:     throw new Error(`Unsupported release channel: ${releaseChannel}`);
49:   }
50: 
51:   const defaultBranch = repositoryDefaultBranch(context);
52:   if (context.eventName === "workflow_dispatch" && context.ref !== `refs/heads/${defaultBranch}`) {
53:     throw new Error(
54:       `${releaseChannel} releases must be dispatched from ${defaultBranch}; selected ${context.ref}. Use the preview channel for branch builds.`,
55:     );
56:   }
57: 
58:   await assertCommitOnDefaultBranch({ github, context, core, sleep, sha: context.sha });
59: }
60: 
61: const isNightlyTag = (tag) => /^v.*-nightly\./.test(tag) || tag.startsWith("nightly-v");
62: 
63: // Only the three fields the gate reads. The REST list also returns every asset,
64: // which made a full scan tens of megabytes.
65: const RELEASES_QUERY = `
66:   query ($owner: String!, $repo: String!, $cursor: String) {
67:     repository(owner: $owner, name: $repo) {
68:       releases(first: 100, after: $cursor, orderBy: { field: CREATED_AT, direction: DESC }) {
69:         pageInfo { hasNextPage endCursor }
70:         nodes { tagName isDraft publishedAt }
71:       }
72:     }
73:   }
74: `;
75: 
76: // Returns the nightly with the newest publishedAt. Release order follows the
77: // tagged commit date, not publication, so every page is read unless `isSettled`
78: // says the newest nightly seen so far already decides the caller's answer.
79: async function findLatestNightly({ github, context, core, sleep, isSettled = () => false }) {
80:   let latest;
81:   let cursor = null;
82:   do {
83:     const { repository } = await withRetry(
84:       "List releases",
85:       () => github.graphql(RELEASES_QUERY, { ...context.repo, cursor }),
86:       { core, sleep },
87:     );
88:     const { nodes, pageInfo } = repository.releases;
89:     for (const release of nodes) {
90:       if (release.isDraft || !re
… (2751 more characters in traces.json.gz)
```

## Turn 2

**read** (completed)

```json
{
  "path": ".review-history/.github/scripts/check-nightly-release.cjs.md"
}
```

Output:

```
Read file .review-history/.github/scripts/check-nightly-release.cjs.md, lines 1-10
1: # .github/scripts/check-nightly-release.cjs
2: 
3: This note comes from main before 2026-10-27. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.
4: 
5: Past fixes, newest first:
6: - 2026-09-15. Restrict stable channels to main. Tests: "allows preview releases from any branch without consulting main", "rejects a manual ${releaseChannel} release from a feature branch", "allows a manual ${releaseChannel} release from main", "rejects a release commit that is ${comparisonStatus} from main".
7: - 2026-09-06. Space automatic nightlies at least six hours apart. Tests: "releases the first nightly when no nightly is published", "waits six hours after publication, including manual nightlies", "releases new commits at six hours and after an idle period", "skips unchanged commits after the gap".
8: 
9: Past bot comments:
10: - Lines changed later. High. The check returns `true` for any different SHA, so it can publish a nightly from a scheduled commit that predates or diverges from `lastNightly.tag_name`. Reply: The check now compares the nightly tag with the candidate SHA and proceeds only when GitHub reports `ahead`.
```

**read** (completed)

```json
{
  "path": ".github/workflows/release.yml",
  "limit": 130
}
```

Output:

```
Read file .github/workflows/release.yml, lines 1-130
1: name: Release
2: 
3: on:
4:   push:
5:     tags:
6:       - "v*.*.*"
7:       - "!v*-nightly.*"
8:       - "!v*-preview.*"
9:   schedule:
10:     # Avoid minute zero, when GitHub scheduled jobs are busiest.
11:     - cron: "8,38 * * * *"
12:   workflow_dispatch:
13:     inputs:
14:       channel:
15:         description: "Release channel"
16:         required: false
17:         default: preview
18:         type: choice
19:         options:
20:           - preview
21:           - stable
22:           - nightly
23:       version:
24:         description: "Stable version override (for example 1.2.3). Defaults to the version the latest nightly previewed."
25:         required: false
26:         type: string
27: 
28: # Serialize nightlies (scheduled and manual) so overlapping runs cannot build
29: # the same commit twice or publish out of order. Stable tag releases get their
30: # own group so a nightly never blocks them. Running publishers are never
31: # canceled, and queue: max keeps every pending run instead of the default
32: # newest-wins single slot, so a queued stable tag can never be silently
33: # dropped. Automatic nightlies recheck the release gap after leaving the queue.
34: concurrency:
35:   group: release-${{ (github.event_name == 'schedule' || inputs.channel == 'nightly' || inputs.channel == 'preview') && 'nightly' || 'stable' }}
36:   cancel-in-progress: false
37:   queue: max
38: 
39: permissions:
40:   # The Windows desktop jobs read this run's artifact list to wait for the
41:   # Linux CLI archive they embed (see release-desktop.yml).
42:   actions: read
43:   contents: read
44:   id-token: none
45: 
46: jobs:
47:   # Picks the commit every later job builds. Nightlies and tag pushes build the
48:   # triggering commit. Manual stable releases build the commit of the latest
49:   # published nightly, so stable only ever ships a build that nightly users
50:   # have already run. Scheduled runs also decide here whether a nightly is due.
51:   resolve_commit:
52:     name: Resolve release commit
53:     if: github.repository == 'pingdotgg/t3code'
54:     runs-on: blacksmith-8vcpu-ubuntu-2404
55:     timeout-minutes: 5
56:     outputs:
57:       ref: ${{ steps.resolve.outputs.ref }}
58:       nightly_version: ${{ steps.resolve.outputs.nightly_version }}
59:       has_changes: ${{ steps.resolve.outputs.has_changes }}
60:     steps:
61:       - name: Checkout
62:         uses: actions/checkout@v6
63:         with:
64:           sparse-checkout: .github/scripts
65: 
66:       - id: resolve
67:         name: Resolve release commit
68:         uses: actions/github-script@v8
69:         env:
70:           DISPATCH_CHANNEL: ${{ inputs.channel }}
71:         with:
72:           script: |
73:             const {
74:               assertCommitOnDefaultBranch,
75:               assertReleaseSource,
76:               shouldReleaseNightly,
77:               resolveLatestNightlyCommit,
78:             } = require('./.github/scripts/check-nightly-release.cjs');
79: 
80:             const dispatchChannel = process.env.DISPATCH_CHANNEL || 'preview';
81:             const releaseChannel = context.eventName === 'schedule'
82:               ? 'nightly'
83:               : context.eventName === 'workflow_dispatch'
84:                 ? dispatchChannel
85:                 : 'stable';
86: 
87:             await assertReleaseSource({ github, context, core, releaseChannel });
88: 
89:             if (context.eventName === 'schedule') {
90:               core.setOutput('has_changes', await shouldReleaseNightly({ github, context, core }));
91:               core.setOutput('ref', context.sha);
92:             } else if (context.eventName === 'workflow_dispatch' && dispatchChannel === 'stable') {
93:               const { tag, sha, version } = await resolveLatestNightlyCommit({ github, context, core });
94:               await assertCommitOnDefaultBranch({ github, context, core, sha });
95
… (1685 more characters in traces.json.gz)
```

## Turn 3

I went through all three changed files: the script, its tests, and `release.yml`. The early stop is correct: if any published nightly is inside the six-hour gap, the newest one is too. The retry wiring and the fixture's page and cursor handling also look right. Every caller of the changed functions is in `release.yml` or the test file, and none breaks with the new arguments or the GraphQL field names.

That leaves four low-confidence candidates:

1. **GraphQL errors are never retried.** When GitHub's GraphQL endpoint fails inside an HTTP 200 response, Octokit raises an error with no `status`. A timeout ("Something went wrong while executing your query…") or a rate-limit error is transient, yet the job fails on the first attempt. I could not confirm which HTTP status GitHub uses for those timeouts.
2. **Worst-case retries can outlast the job's 5-minute timeout.** Each page and each compare gets its own 17 s of waits plus four slow requests. During a GitHub outage, a full scan of about 8 pages can exceed 5 minutes. GitHub then cancels the job instead of failing it with a clear error. No release runs either way, so the risk is only a confusing failure.
3. **Ties in the sort order might break paging.** Releases are paged by `CREATED_AT`, and a stable release and its nightly share a tagged commit, so they can share that value. If GitHub's cursor doesn't break ties, a full scan could skip a release at a page boundary and pick the wrong newest nightly.
4. **The test fakes don't match the real errors.** The "query error" test uses a plain `Error`, and the retry tests only use plain objects with a numeric `status`. Neither is the error type Octokit actually throws, so candidate 1 can't fail any test.

```json
{"candidates": [{"file": ".github/scripts/check-nightly-release.cjs", "line": 15, "title": "Transient GraphQL failures delivered as GraphQL errors (no HTTP status) are not retried", "body": "Trigger: the scheduled check now reads releases through github.graphql. When GitHub's GraphQL endpoint times out or hits an internal error, it can answer with an `errors` array (for example \"Something went wrong while executing your query. This may be the result of a timeout\" or a RATE_LIMITED error) in a response that @octokit/graphql turns into a GraphqlResponseError. That error has no `status` field, so `!(error?.status >= 500)` rethrows on the first attempt. Wrong result: the resolve_commit job fails on exactly the kind of transient server problem the PR meant to absorb, and scheduled nightlies keep failing intermittently. The comment on line 8 treats all GraphQL query errors as permanent, and the test 'fails at once without retrying: GraphQL query error' locks that in. Evidence: from reading the @octokit/graphql behavior (an errors payload throws GraphqlResponseError with no status). I could not confirm whether GitHub currently sends these timeouts with HTTP 200 or 502.", "sure": 2}, {"file": ".github/scripts/check-nightly-release.cjs", "line": 3, "title": "Retry budget per request can exceed the resolve_commit job's 5-minute timeout, so failures show up as cancellations", "body": "Trigger: GitHub is degraded and returns slow 504s (about 10 s each) during a full scan once the gap has passed (about 8 pages today, growing with every release), on a stable promotion, or on the compare calls. Each page and each compare gets a fresh budget: 2+5+10 s of waits plus 4 requests, close to 1 minute in the worst case. assertReleaseSource compare + 8 pages + final compare can add up to more than `timeout-minutes: 5` on resolve_commit in release.yml. Wrong result: GitHub cancels the job instead of failing it with the error the PR describes ('Then the job fails'), and the log ends mid-retry with no final error message. No release runs (preflight needs result == 'success'), so the impact is diagnostic, but the bound is not enforced and grows as the release count grows.", "sure": 1}, {"file": ".github/scripts/check-nightly-release.cjs", "line": 68, "title": "Cursor paging over CREATED_AT, where many releases share a value, may skip releases at page boundaries", "body": "Trigger: release createdAt follows the tagged commit's date, and several releases can share it (a stable release promoted from a nightly tags the same commit, and nightlies from one commit). The query pages with `orderBy: {field: CREATED_AT}` and `after: endCursor`. If GitHub's cursor does not break ties deterministically, a release that straddles a page boundary can be skipped. Wrong result: the full scan (shouldReleaseNightly once the gap has passed, or resolveLatestNightlyCommit) misses the actual newest nightly. Stable promotion then builds an older nightly's commit, or the gap check compares against an older tag and releases inside six hours. The old REST paginate path did not depend on this ordering. Unverified, low confidence.", "sure": 1}, {"file": ".github/scripts/check-nightly-release.test.cjs", "line": 198, "title": "Test fakes do not use Octokit's real error types, so the retry decision is never checked against them", "body": "The no-retry case uses `new Error(\"GraphQL query error\")`, and the retry cases use plain errors with a numeric `status`. Neither is the RequestError or GraphqlResponseError that github.graphql actually throws. A GraphQL timeout or rate-limit error arriving as GraphqlResponseError without `status` (candidate 1) cannot fail any test, and the suite claims retry coverage the real client does not get. The fake does not behave like the thing it replaces in the one way the retry tests depend on: the shape of the error.", "sure": 1}]}
```
