# Session 4: find

Model: openai/gpt-6.1-terra (high). Time: 1.1 min. Tokens: 94456 input, 185600 cached, 2137 output.

## Prompt

````markdown
You are one of several reviewers of pull request #35295 in pingdotgg/t3code. Each reviewer has one job. Yours is below under "Your pass". Another reviewer verifies every candidate afterwards, so a wrong candidate costs nothing and a missed bug is the expensive mistake. Return every candidate with a nameable failure scenario, even when you are unsure.

# Pull request

perf(azure-devops): PR Code tab loads a page's files in one az run instead of two per file

## Problem

The Azure DevOps Code tab reads both sides of every changed file with its own `az devops invoke`. Each one pays about a second for Python startup, `--detect` and resource lookups. On a real org, a 14-file pull request took 11 s, an 84-file one took 51 s, and a 259-file one took 156 s. Issue #27329 shows the extreme case, where the first page never finishes within the client's 60 s timeout.

## Change

Each diff page now gets its files' contents from Azure's [Blobs API](https://learn.microsoft.com/en-us/rest/api/azure/devops/git/blobs/get-blobs-zip): one `az devops invoke` (POST, `application/zip`) per 100 files, keyed by the blob ids that the iteration's change list already carries (`originalObjectId` / `objectId`).

```text
getDiff page
  for each run of 100 changes:  readBlobs  -> one az process, one zip
  per side: blob present and faithful?  yes -> use it
                                        no  -> readItemContent (unchanged per-file az read)
```

- **Sign-in is unchanged.** Everything still goes through `az`, so PAT (`az devops login`), keyring and `az login` setups all work, and nothing is sent anywhere `az` doesn't already go.
- **Contents are taken only when they match the per-file read exactly.** A blob is used when it is valid UTF-8 (a leading BOM is stripped, as `items` does) or contains a NUL byte (binary, as `items` flags it).
- **Everything else falls back to today's per-file read:** UTF-16, other encodings such as Windows-1252, entries over 4 MiB, ids missing from the zip, and a failed batch.
- **Archive handling:** Azure streams the zip with data descriptors, so entry sizes are read from the central directory, and entries are inflated with `node:zlib`. Zip64 is rejected, and archives over 64 MiB are skipped.
- **Iteration caching:** an iteration's commits and change list never change, so later pages reuse what the first page listed instead of spawning two more `az` runs.

This complements #34673, which moves review reads to REST with an `az login` Entra token. That path can't help PAT-only setups, which then keep one `az` process per file side. This PR reduces the Code tab's process count for every sign-in type.

## Scope

A performance bug: #27329 (the Code tab never loading on large pull requests; also the subject of #27331). This replaces the per-file process loop with a batch, so pages finish in seconds and no time budget is needed.

## Verification

**Unit tests** (`packages/source-control-azure-devops`, 109 pass):
- A real streamed deflate zip built the way Azure returns it: plain UTF-8, a BOM stripped, binary flagged, Windows-1252 and UTF-16 left to the fallback, a stored entry, an unrequested entry ignored, and `ids.json` deduplicated with invalid ids dropped.
- A page reads its files in one batch and reads per file only what the batch missed, including add and delete sides.
- A new batch starts after 100 files.
- A later page reuses the iteration and change list from the first one.

**Fidelity on a real org** (WSL2, azure-cli 2.89.1, azure-devops extension 1.0.6, PAT sign-in):
- I compared every side of 5 real pull requests: the blob decoded with the branch's own `readBlobZip` / `blobContent` against the per-file `items` read that T3 makes today.
- 855 sides in all (849 text, 6 binary): **0 mismatches** and 0 fallbacks.
- This includes two pull requests whose merge base is not the target head, 34 renames, 98 delete sides, at least 81 UTF-8 BOM sides and a 714 KB file.
- No file in that org is UTF-16 or non-UTF-8, so the fallback path is covered only by the unit tests.

**End-to-end in the app:**
- Before = `f419698aea`, after = this branch. 3 cold `vp run dev` runs per pull request per build.
- Wall-clock is from clicking **Code** to the last `/api/pull-requests/diff` response.
- Code tab total = sum of `AzureDevOpsPullRequestProvider.getDiff` spans.
- Values are the median [min–max] in seconds.

| Pull request | Pages | Wall-clock before | Wall-clock after | Speed-up | Code tab total before | after |
|---|---|---|---|---|---|---|
| 14 files | 1 | 11.48 [11.13–14.62] | 5.22 [3.25–5.57] | 2.2× | 11.21 | 4.55 |
| 84 files | 1 | 51.01 [48.85–51.08] | 5.57 [3.25–6.35] | 9.2× | 50.29 | 4.53 |
| 259 files | 4 | 156.06 [155.74–156.10] | 9.38 [7.54–9.76] | 16.6× | 154.63 | 7.90 |

`az` calls per Code tab load:

| Pull request | `readItemContent` before → after | `readBlobs` after | `listIterationChanges` before → after |
|---|---|---|---|
| 14 files | 22 → 0 | 1 | 2 → 1 |
| 84 files | 130 → 0 | 1 | 2 → 1 |
| 259 files | 438 → 0 | 4 | 5 → 1 |

- **No regressions in the runs.** Every "after" run was faster than every "before" run.
- **Batch call cost:** a `readBlobs` call took 0.9–1.5 s, about the same as a single per-file read.
- **Pages in the 259-file pull request:**
  - Before, each page took 20–50 s.
  - After, the first page took 3–5 s (it also waits for the pull request and iteration lookups), and later pages took about 1 s each.
- **Overview not affected.** It makes the same calls in both builds. Its median was the same or faster for two pull requests and 0.6 s slower for the 84-file one, which lined up with a concurrent `listPullRequests` sweep.
- **Diff parity.** For each pull request, I fetched every page of `/api/pull-requests/diff` after every run. The patches were byte-identical across all 6 runs (3 before, 3 after): the same files, order, hunks and binary markers.

**Unrelated bug found while testing.** Deleted files never appear in the Code tab in either build. For deletes, Azure returns `item.path: null`, and `decodeIterationChangesJson` skips those entries. That is a separate fix, so it is not in this PR.

`vp run check:changed` passes.

Written by Claude Opus 5.5 in Claude Code (via T3 Code). Claude Opus 5.5 also ran the benchmark on a second machine.

🤖 Generated with [Claude Code](https://claude.com/claude-code)


# Repository

The working directory is pingdotgg/t3code at commit d9c2d466991971dddfb91c2f6e0f90f97283cfcc, the head of this pull request. The branch `main` is at 3ffd38ef7f67439eaaf17d2ffc1a71ee7cf4f33f, where the pull request starts. The changes to review are `git diff main...HEAD`, shown under "Diff" below. You can read any file, run commands and tests, read the git history and use the web. GitHub and its mirrors are blocked. `rg` (ripgrep) is installed. Dependencies are installed: when a suspicion can be tested, write a few lines under `/tmp/hunt` or a small test beside the code and run it with the repository's test runner, then delete what you added.

# Diff

```diff
diff --git a/packages/source-control-azure-devops/src/server/AzureDevOpsPullRequestCli.test.ts b/packages/source-control-azure-devops/src/server/AzureDevOpsPullRequestCli.test.ts
index 9bbe1468f..75c754e05 100644
--- a/packages/source-control-azure-devops/src/server/AzureDevOpsPullRequestCli.test.ts
+++ b/packages/source-control-azure-devops/src/server/AzureDevOpsPullRequestCli.test.ts
@@ -1,3 +1,8 @@
+// @effect-diagnostics nodeBuiltinImport:off -- Builds the zip Azure returns and stands in for az writing it.
+import * as NodeFS from "node:fs";
+import * as NodeZlib from "node:zlib";
+
+import * as NodeServices from "@effect/platform-node/NodeServices";
 import { afterEach, assert, expect, it, vi } from "@effect/vitest";
 import * as Effect from "effect/Effect";
 import * as Layer from "effect/Layer";
@@ -16,6 +21,7 @@ const layer = it.layer(
         execute: mockedExecute,
       }),
     ),
+    Layer.provide(NodeServices.layer),
   ),
 );
 
@@ -81,6 +87,52 @@ function pullRequests(count: number, firstNumber: number): string {
   return JSON.stringify(pullRequestRows(count, firstNumber));
 }
 
+/** Entries as Azure streams them: data descriptors, with sizes only in the central directory. */
+function streamedZip(
+  entries: ReadonlyArray<{
+    readonly name: string;
+    readonly data: Uint8Array;
+    readonly stored?: true;
+  }>,
+): Buffer {
+  const parts: Buffer[] = [];
+  const directory: Buffer[] = [];
+  let offset = 0;
+  for (const entry of entries) {
+    const name = Buffer.from(entry.name);
+    const method = entry.stored ? 0 : 8;
+    const body = entry.stored ? Buffer.from(entry.data) : NodeZlib.deflateRawSync(entry.data);
+    const local = Buffer.alloc(30);
+    local.writeUInt32LE(0x04034b50, 0);
+    local.writeUInt16LE(0x0008, 6);
+    local.writeUInt16LE(method, 8);
+    local.writeUInt16LE(name.length, 26);
+    const descriptor = Buffer.alloc(16);
+    descriptor.writeUInt32LE(0x08074b50, 0);
+    descriptor.writeUInt32LE(body.length, 8);
+    descriptor.writeUInt32LE(entry.data.length, 12);
+    const central = Buffer.alloc(46);
+    central.writeUInt32LE(0x02014b50, 0);
+    central.writeUInt16LE(0x0008, 8);
+    central.writeUInt16LE(method, 10);
+    central.writeUInt32LE(body.length, 20);
+    central.writeUInt32LE(entry.data.length, 24);
+    central.writeUInt16LE(name.length, 28);
+    central.writeUInt32LE(offset, 42);
+    parts.push(local, name, body, descriptor);
+    directory.push(central, name);
+    offset += local.length + name.length + body.length + descriptor.length;
+  }
+  const centralDirectory = Buffer.concat(directory);
+  const end = Buffer.alloc(22);
+  end.writeUInt32LE(0x06054b50, 0);
+  end.writeUInt16LE(entries.length, 8);
+  end.writeUInt16LE(entries.length, 10);
+  end.writeUInt32LE(centralDirectory.length, 12);
+  end.writeUInt32LE(offset, 16);
+  return Buffer.concat([...parts, centralDirectory, end]);
+}
+
 function argsOfCall(index: number): ReadonlyArray<string> {
   const call = mockedExecute.mock.calls[index];
   assert.isDefined(call);
@@ -850,6 +902,54 @@ layer("AzureDevOpsPullRequestCli.layer", (it) => {
     }),
   );
 
+  it.effect(
+    "reads a batch of files from one blobs zip, keeping only what Azure's read would say",
+    () =>
+      Effect.gen(function* () {
+        const id = (digit: string) => digit.repeat(40);
+        const utf8 = (text: string) => new TextEncoder().encode(text);
+        let sent = "";
+        mockedExecute.mockImplementationOnce((input) =>
+          Effect.sync(() => {
+            const flag = (name: string) => input.args[input.args.indexOf(name) + 1] ?? "";
+            sent = NodeFS.readFileSync(flag("--in-file"), "utf8");
+            NodeFS.writeFileSync(
+              flag("--out-file"),
+              streamedZip([
+                { name: id("a"), data: utf8("plain text\n") },
+                { name: id("b"), data: utf8("\uFEFFcafé ✓\n") },
+                { name: id("c"), data: Uint8Array.of(0x89, 0x50, 0x00, 0x01) },
+                // Windows-1252 "café" and UTF-16: Azure decodes these itself.
+                { name: id("d"), data: Uint8Array.of(0x63, 0x61, 0x66, 0xe9) },
+                { name: id("e"), data: Uint8Array.of(0xff, 0xfe, 0x68, 0x00) },
+                { name: id("f"), data: utf8("stored\n"), stored: true },
+                { name: id("9"), data: utf8("never asked for\n") },
+              ]),
+            );
+            return output("");
+          }),
+        );
+        const cli = yield* AzureDevOpsPullRequestCli.AzureDevOpsPullRequestCli;
+
+        const blobs = yield* cli.readBlobs({
+          cwd: "/w",
+          location: { project: "platform", repository: "web" },
+          objectIds: [id("A"), id("b"), id("C"), id("d"), id("e"), id("f"), id("a"), "../etc"],
+        });
+
+        expect(JSON.parse(sent)).toEqual([id("A"), id("b"), id("C"), id("d"), id("e"), id("f")]);
+        expect(argsOfCall(0)).toEqual(
+          expect.arrayContaining(["blobs", "POST", "application/zip", "project=platform"]),
+        );
+        expect(Object.fromEntries(blobs)).toEqual({
+          [id("a")]: { contents: "plain text\n", isBinary: false },
+          [id("b")]: { contents: "café ✓\n", isBinary: false },
+          [id("c")]: { contents: "", isBinary: true },
+          [id("f")]: { contents: "stored\n", isBinary: false },
+        });
+      }),
+  );
+
   it.effect("escapes characters in a file path that would cut the query string", () =>
     Effect.gen(function* () {
       mockedExecute.mockReturnValueOnce(Effect.succeed(output(json({ content: "x" }))));
diff --git a/packages/source-control-azure-devops/src/server/AzureDevOpsPullRequestCli.ts b/packages/source-control-azure-devops/src/server/AzureDevOpsPullRequestCli.ts
index 81c9b2e68..e3dbf76ce 100644
--- a/packages/source-control-azure-devops/src/server/AzureDevOpsPullRequestCli.ts
+++ b/packages/source-control-azure-devops/src/server/AzureDevOpsPullRequestCli.ts
@@ -1,5 +1,6 @@
 import * as Context from "effect/Context";
 import * as Effect from "effect/Effect";
+import * as FileSystem from "effect/FileSystem";
 import * as Layer from "effect/Layer";
 import * as Result from "effect/Result";
 import * as Schema from "effect/Schema";
@@ -12,6 +13,7 @@ import type {
 } from "@t3tools/contracts";
 
 import * as AzureDevOpsCli from "./AzureDevOpsCli.ts";
+import { blobContent, readBlobZip } from "./azureDevOpsBlobZip.ts";
 import {
   decodeItemContentJson,
   decodeIterationChangesJson,
@@ -108,6 +110,11 @@ const PULL_REQUEST_LIST_MAX_OUTPUT_BYTES = 16 * 1024 * 1024;
 const CHANGE_ENTRIES_MAX_OUTPUT_BYTES = 8 * 1024 * 1024;
 /** JSON escaping and base64 can exceed the decoded file's size. */
 const ITEM_CONTENT_MAX_OUTPUT_BYTES = 4 * 1024 * 1024;
+/** A larger batch is left to per-file reads rather than held in memory at once. */
+const BLOB_ARCHIVE_MAX_BYTES = 64 * 1024 * 1024;
+/** Matches what a per-file read could carry. */
+const BLOB_MAX_BYTES = ITEM_CONTENT_MAX_OUTPUT_BYTES;
+const BLOB_ID = /^[0-9a-f]{40}$/i;
 /** Review history is unpaged and independent of diff size. */
 const REVIEW_HISTORY_MAX_OUTPUT_BYTES = 8 * 1024 * 1024;
 
@@ -184,6 +191,19 @@ export class AzureDevOpsPullRequestCli extends Context.Service<
       readonly commit: string;
     }) => Effect.Effect<AzureDevOpsItemContent, AzureDevOpsPullRequestCliError>;
 
+    /**
+     * Many files in one `az` run, by blob id, keyed by lowercase id. A blob only Azure's item read
+     * decodes faithfully, or one too large to carry, is left out.
+     */
+    readonly readBlobs: (input: {
+      readonly cwd: string;
+      readonly location: AzureDevOpsRepositoryLocation;
+      readonly objectIds: ReadonlyArray<string>;
+    }) => Effect.Effect<
+      ReadonlyMap<string, AzureDevOpsItemContent>,
+      AzureDevOpsPullRequestCliError
+    >;
+
     readonly runPullRequestAction: (input: {
       readonly cwd: string;
       readonly number: number;
@@ -276,6 +296,7 @@ function isReviewerName(value: string): boolean {
 /** @public */
 export const make = Effect.gen(function* () {
   const azure = yield* AzureDevOpsCli.AzureDevOpsCli;
+  const fileSystem = yield* FileSystem.FileSystem;
 
   // Let `az` parse all three remote formats.
   const detectArgs = ["--detect", "true"] as const;
@@ -596,6 +617,78 @@ export const make = Effect.gen(function* () {
       },
     ),
 
+    readBlobs: Effect.fn("AzureDevOpsPullRequestCli.readBlobs")(function* (input) {
+      const requested = new Map<string, string>();
+      // Azure states ids in uppercase and names entries in lowercase.
+      for (const id of input.objectIds) {
+        const key = id.toLowerCase();
+        if (BLOB_ID.test(id) && !requested.has(key)) requested.set(key, id);
+      }
+      if (requested.size === 0) return new Map<string, AzureDevOpsItemContent>();
+      const readFailure = (cause: unknown) =>
+        new AzureDevOpsPullRequestReadError({
+          command: "az",
+          cwd: input.cwd,
+          operation: "readBlobs",
+          cause,
+        });
+      return yield* Effect.scoped(
+        Effect.gen(function* () {
+          const directory = yield* fileSystem
+            .makeTempDirectoryScoped({ prefix: "t3-azure-blobs-" })
+            .pipe(Effect.mapError(readFailure));
+          const request = `${directory}/ids.json`;
+          // invoke refuses to overwrite its output, so the archive gets a name nothing holds yet.
+          const archive = `${directory}/blobs.zip`;
+          yield* fileSystem
+            .writeFileString(
+              request,
+              `[${[...requested.values()].map((id) => `"${id}"`).join(",")}]`,
+            )
+            .pipe(Effect.mapError(readFailure));
+          yield* azure.execute({
+            cwd: input.cwd,
+            args: [
+              "devops",
+              "invoke",
+              ...detectArgs,
+              "--area",
+              "git",
+              "--resource",
+              "blobs",
+              "--api-version",
+              REST_API_VERSION,
+              "--route-parameters",
+              ...repositoryRoute(input.location),
+              "--http-method",
+              "POST",
+              "--in-file",
+              request,
+              "--accept-media-type",
+              "application/zip",
+              "--out-file",
+              archive,
+              "--only-show-errors",
+            ],
+          });
+          const size = yield* fileSystem.stat(archive).pipe(
+            Effect.map((info) => Number(info.size)),
+            Effect.mapError(readFailure),
+          );
+          const contents = new Map<string, AzureDevOpsItemContent>();
+          if (size > BLOB_ARCHIVE_MAX_BYTES) return contents;
+          const zip = yield* fileSystem.readFile(archive).pipe(Effect.mapError(readFailure));
+          const entries = readBlobZip(zip, BLOB_MAX_BYTES);
+          if (entries === null) return yield* readFailure("Azure returned an unreadable archive.");
+          for (const [id, bytes] of entries) {
+            const content = requested.has(id) ? blobContent(bytes) : null;
+            if (content !== null) contents.set(id, content);
+          }
+          return contents;
+        }),
+      );
+    }),
+
     readItemContent: Effect.fn("AzureDevOpsPullRequestCli.readItemContent")(function (input) {
       return invoke({
         cwd: input.cwd,
diff --git a/packages/source-control-azure-devops/src/server/AzureDevOpsPullRequestProvider.test.ts b/packages/source-control-azure-devops/src/server/AzureDevOpsPullRequestProvider.test.ts
index 345d74de8..70f17f286 100644
--- a/packages/source-control-azure-devops/src/server/AzureDevOpsPullRequestProvider.test.ts
+++ b/packages/source-control-azure-devops/src/server/AzureDevOpsPullRequestProvider.test.ts
@@ -4,6 +4,7 @@ import * as Layer from "effect/Layer";
 
 import * as AzureDevOpsPullRequestCli from "./AzureDevOpsPullRequestCli.ts";
 import {
+  BLOB_BATCH_FILES,
   LOCATION_CACHE_CAPACITY,
   make,
   MAX_DIFF_SPAWNS,
@@ -46,6 +47,9 @@ function change(
   return { path, oldPath: path, changeKind, objectId: "8f80", originalObjectId: "0ca4" };
 }
 
+/** A batch that returns nothing, so every file takes the per-file read. */
+const NO_BLOBS = { readBlobs: () => Effect.succeed(new Map()) };
+
 function side(prefix: string, lines: number, width: number): string {
   const pad = "z".repeat(width);
   return `${Array.from({ length: lines }, (_, line) => `${prefix} ${line} ${pad}`).join("\n")}\n`;
@@ -69,6 +73,7 @@ const readSlice = (input: {
     const provider = yield* make.pipe(
       Effect.provide(
         Layer.mock(AzureDevOpsPullRequestCli.AzureDevOpsPullRequestCli)({
+          ...NO_BLOBS,
           getPullRequest: () => Effect.succeed(PULL_REQUEST),
           listIterations: () => Effect.succeed([ITERATION]),
           listIterationChanges: () =>
@@ -199,6 +204,7 @@ describe("getDiff reads", () => {
       const provider = yield* make.pipe(
         Effect.provide(
           Layer.mock(AzureDevOpsPullRequestCli.AzureDevOpsPullRequestCli)({
+            ...NO_BLOBS,
             getPullRequest: () => Effect.succeed(PULL_REQUEST),
             listIterations: () => Effect.succeed([ITERATION]),
             listIterationChanges: () =>
@@ -226,6 +232,165 @@ describe("getDiff reads", () => {
     }),
   );
 
+  it.effect("reads a slice's files in one blob batch, and per file only what it missed", () =>
+    Effect.gen(function* () {
+      const paths = ["a.ts", "b.ts", "c.ts", "gone.ts", "added.ts"];
+      const changes = [
+        ...["a.ts", "b.ts", "c.ts"].map((path) => ({
+          ...change(path),
+          objectId: `${path.toUpperCase()}-NEW`,
+          originalObjectId: `${path.toUpperCase()}-OLD`,
+        })),
+        { ...change("gone.ts", "deleted"), objectId: null, originalObjectId: "GONE-OLD" },
+        { ...change("added.ts", "new"), objectId: "ADDED-NEW", originalObjectId: null },
+      ];
+      const batches: ReadonlyArray<string>[] = [];
+      const reads: string[] = [];
+
+      const provider = yield* make.pipe(
+        Effect.provide(
+          Layer.mock(AzureDevOpsPullRequestCli.AzureDevOpsPullRequestCli)({
+            getPullRequest: () => Effect.succeed(PULL_REQUEST),
+            listIterations: () => Effect.succeed([ITERATION]),
+            listIterationChanges: () => Effect.succeed({ changes, truncated: false }),
+            readBlobs: (input) =>
+              Effect.sync(() => {
+                batches.push(input.objectIds);
+                // Azure left one side of b.ts out, as it does for a file only it can decode.
+                return new Map(
+                  input.objectIds
+                    .filter((id) => id !== "B.TS-OLD")
+                    .map((id) => [
+                      id.toLowerCase(),
+                      {
+                        contents: side(id.endsWith("NEW") ? "new" : "old", 2, 4),
+                        isBinary: false,
+                      },
+                    ]),
+                );
+              }),
+            readItemContent: (item) =>
+              Effect.sync(() => {
+                reads.push(`${item.commit}:${item.path}`);
+                return {
+                  contents: side(item.commit === ITERATION.headCommit ? "new" : "old", 2, 4),
+                  isBinary: false,
+                };
+              }),
+          }),
+        ),
+      );
+
+      const slice = yield* provider.getDiff({
+        cwd: "/w",
+        repository: "acme/web",
+        host: "dev.azure.com",
+        number: 7,
+      });
+
+      expect(patchedPaths(slice.patch)).toEqual(paths);
+      expect(slice.patch.match(/^@@ /gmu)).toHaveLength(paths.length);
+      expect(batches).toEqual([
+        [
+          "A.TS-OLD",
+          "A.TS-NEW",
+          "B.TS-OLD",
+          "B.TS-NEW",
+          "C.TS-OLD",
+          "C.TS-NEW",
+          "GONE-OLD",
+          "ADDED-NEW",
+        ],
+      ]);
+      expect(reads.toSorted()).toEqual(["base:b.ts", "head:b.ts"]);
+    }),
+  );
+
+  it.effect("starts a new blob batch where the last one's files run out", () =>
+    Effect.gen(function* () {
+      const paths = Array.from({ length: BLOB_BATCH_FILES + 3 }, (_, at) => `f${at}.ts`);
+      const batchSizes: number[] = [];
+
+      const provider = yield* make.pipe(
+        Effect.provide(
+          Layer.mock(AzureDevOpsPullRequestCli.AzureDevOpsPullRequestCli)({
+            getPullRequest: () => Effect.succeed(PULL_REQUEST),
+            listIterations: () => Effect.succeed([ITERATION]),
+            listIterationChanges: () =>
+              Effect.succeed({
+                changes: paths.map((path) => ({
+                  ...change(path),
+                  objectId: `${path}-new`,
+                  originalObjectId: `${path}-old`,
+                })),
+                truncated: false,
+              }),
+            readBlobs: (input) =>
+              Effect.sync(() => {
+                batchSizes.push(input.objectIds.length);
+                return new Map(
+                  input.objectIds.map((id) => [id, { contents: "same\n", isBinary: false }]),
+                );
+              }),
+          }),
+        ),
+      );
+
+      const slice = yield* provider.getDiff({
+        cwd: "/w",
+        repository: "acme/web",
+        host: "dev.azure.com",
+        number: 7,
+      });
+
+      expect(patchedPaths(slice.patch)).toHaveLength(paths.length);
+      expect(batchSizes).toEqual([2 * BLOB_BATCH_FILES, 6]);
+    }),
+  );
+
+  it.effect("serves a later slice from the iteration and change list the first one read", () =>
+    Effect.gen(function* () {
+      const paths = ["a.ts", "b.ts", "c.ts", "d.ts", "e.ts", "f.ts"];
+      let iterationReads = 0;
+      let changeReads = 0;
+
+      const provider = yield* make.pipe(
+        Effect.provide(
+          Layer.mock(AzureDevOpsPullRequestCli.AzureDevOpsPullRequestCli)({
+            ...NO_BLOBS,
+            getPullRequest: () => Effect.succeed(PULL_REQUEST),
+            listIterations: () => Effect.sync(() => ((iterationReads += 1), [ITERATION])),
+            listIterationChanges: () =>
+              Effect.sync(() => {
+                changeReads += 1;
+                return { changes: paths.map((path) => change(path)), truncated: false };
+              }),
+            readItemContent: (item) =>
+              Effect.succeed({
+                contents: side(item.commit === ITERATION.headCommit ? "new" : "old", 100, 900),
+                isBinary: false,
+              }),
+          }),
+        ),
+      );
+      const readDiff = (cursor?: string) =>
+        provider.getDiff({
+          cwd: "/w",
+          repository: "acme/web",
+          host: "dev.azure.com",
+          number: 7,
+          ...(cursor === undefined ? {} : { cursor }),
+        });
+
+      const first = yield* readDiff();
+      const second = yield* readDiff(first.nextCursor ?? undefined);
+
+      expect(patchedPaths(second.patch)).toEqual(["c.ts", "d.ts"]);
+      expect(iterationReads).toBe(1);
+      expect(changeReads).toBe(1);
+    }),
+  );
+
   it.effect("leaves a run of files it could not diff at all for the next slice", () =>
     Effect.gen(function* () {
       const paths = Array.from({ length: MAX_DIFF_SLICE_FILES + 20 }, (_, at) => `gen/a${at}.bin`);
@@ -321,6 +486,7 @@ describe("what one diff slice spends", () => {
       const provider = yield* make.pipe(
         Effect.provide(
           Layer.mock(AzureDevOpsPullRequestCli.AzureDevOpsPullRequestCli)({
+            ...NO_BLOBS,
             getPullRequest: (input) =>
               Effect.sync(() => {
                 readsOf.set(input.number, (readsOf.get(input.number) ?? 0) + 1);
diff --git a/packages/source-control-azure-devops/src/server/AzureDevOpsPullRequestProvider.ts b/packages/source-control-azure-devops/src/server/AzureDevOpsPullRequestProvider.ts
index dbd9ae948..52d149413 100644
--- a/packages/source-control-azure-devops/src/server/AzureDevOpsPullRequestProvider.ts
+++ b/packages/source-control-azure-devops/src/server/AzureDevOpsPullRequestProvider.ts
@@ -35,7 +35,7 @@ import type {
 } from "./azureDevOpsPullRequestJson.ts";
 import { definition } from "../shared/definition.ts";
 
-/** Each file pays for two Python startups. */
+/** A file the blob batch missed pays for two Python startups. */
 const DIFF_FILE_CONCURRENCY = 4;
 
 /** Readers share a spawn budget across requests. */
@@ -43,6 +43,42 @@ export const MAX_DIFF_SPAWNS = 2 * DIFF_FILE_CONCURRENCY;
 
 export const LOCATION_CACHE_CAPACITY = 128;
 
+/** A version's change list can run to thousands of paths. */
+const CHANGES_CACHE_CAPACITY = 32;
+
+/**
+ * Files whose contents one `az` run fetches. The run costs about the same for 10 blobs as for
+ * 100, and a slice rarely spends this many before its budgets close it.
+ */
+export const BLOB_BATCH_FILES = 100;
+
+/** Least recently used goes first. */
+function remember<V>(cache: Map<string, V>, capacity: number, key: string, value: V): V {
+  cache.delete(key);
+  if (cache.size >= capacity) {
+    const oldest = cache.keys().next().value;
+    if (oldest !== undefined) cache.delete(oldest);
+  }
+  cache.set(key, value);
+  return value;
+}
+
+function recall<V>(cache: Map<string, V>, key: string): V | undefined {
+  const held = cache.get(key);
+  if (held !== undefined) remember(cache, Number.POSITIVE_INFINITY, key, held);
+  return held;
+}
+
+/** The blobs a file's two sides need, as the change list names them. */
+function blobIdsOf(change: AzureDevOpsChangeEntry): ReadonlyArray<string> {
+  const ids: string[] = [];
+  if (change.changeKind !== "new" && change.originalObjectId !== null) {
+    ids.push(change.originalObjectId);
+  }
+  if (change.changeKind !== "deleted" && change.objectId !== null) ids.push(change.objectId);
+  return ids;
+}
+
 const CAPABILITIES: PullRequestCapabilities = {
   diff: true,
   comment: false,
@@ -137,6 +173,8 @@ export const make = Effect.gen(function* () {
   const diffSpawns = yield* Semaphore.make(MAX_DIFF_SPAWNS);
   const readItemContent = (input: Parameters<typeof cli.readItemContent>[0]) =>
     diffSpawns.withPermits(1)(cli.readItemContent(input));
+  const readBlobs = (input: Parameters<typeof cli.readBlobs>[0]) =>
+    diffSpawns.withPermits(1)(cli.readBlobs(input));
 
   const fail =
     (operation: string) => (error: AzureDevOpsPullRequestCli.AzureDevOpsPullRequestCliError) =>
@@ -162,43 +200,67 @@ export const make = Effect.gen(function* () {
 
   // PR locations are immutable; caching avoids full PR reads for viewed-file checks.
   const locations = new Map<string, AzureDevOpsRepositoryLocation>();
+  // A pushed iteration never changes, so neither do its commits nor its change list.
+  const knownIterations = new Map<string, ReadonlyArray<AzureDevOpsIteration>>();
+  const iterationChanges = new Map<string, AzureDevOpsPullRequestCli.AzureDevOpsIterationChanges>();
 
   const locationOf = (input: { readonly cwd: string; readonly number: number }) => {
     const key = `${input.cwd} ${input.number}`;
-    const held = locations.get(key);
-    if (held !== undefined) {
-      locations.delete(key);
-      locations.set(key, held);
-      return Effect.succeed(held);
-    }
-    return cli.getPullRequest({ cwd: input.cwd, number: input.number }).pipe(
-      Effect.map((pullRequest) => {
-        const location = pullRequest.location;
-        if (location === null) return null;
-        if (locations.size >= LOCATION_CACHE_CAPACITY) {
-          const oldest = locations.keys().next().value;
-          if (oldest !== undefined) locations.delete(oldest);
-        }
-        locations.set(key, location);
-        return location;
-      }),
-    );
+    const held = recall(locations, key);
+    if (held !== undefined) return Effect.succeed(held);
+    return cli
+      .getPullRequest({ cwd: input.cwd, number: input.number })
+      .pipe(
+        Effect.map((pullRequest) =>
+          pullRequest.location === null
+            ? null
+            : remember(locations, LOCATION_CACHE_CAPACITY, key, pullRequest.location),
+        ),
+      );
   };
 
+  /** A later slice names its iteration, which the list it was cut from already holds. */
   const diffScope = Effect.fn("AzureDevOpsPullRequestProvider.diffScope")(function* (input: {
     readonly cwd: string;
     readonly number: number;
+    readonly iterationId?: number;
   }) {
     const location = yield* locationOf(input);
     if (location === null) return null;
+    const key = `${input.cwd} ${input.number}`;
+    const held = recall(knownIterations, key);
+    if (
+      input.iterationId !== undefined &&
+      held?.some((iteration) => iteration.id === input.iterationId)
+    ) {
+      return { location, iterations: held };
+    }
     const iterations = yield* cli.listIterations({
       cwd: input.cwd,
       location,
       number: input.number,
     });
+    remember(knownIterations, LOCATION_CACHE_CAPACITY, key, iterations);
     return { location, iterations };
   });
 
+  const changesOf = (input: {
+    readonly cwd: string;
+    readonly location: AzureDevOpsRepositoryLocation;
+    readonly number: number;
+    readonly iterationId: number;
+  }) => {
+    const key = `${input.cwd} ${input.number} ${input.iterationId}`;
+    const held = recall(iterationChanges, key);
+    return held !== undefined
+      ? Effect.succeed(held)
+      : cli
+          .listIterationChanges(input)
+          .pipe(
+            Effect.map((listed) => remember(iterationChanges, CHANGES_CACHE_CAPACITY, key, listed)),
+          );
+  };
+
   const EMPTY_ITEM: AzureDevOpsItemContent = { contents: "", isBinary: false };
 
   /** Azure fails reads of absent files. */
@@ -249,7 +311,7 @@ export const make = Effect.gen(function* () {
           changes: [],
           truncated: false,
         } as AzureDevOpsPullRequestCli.AzureDevOpsIterationChanges)
-      : cli.listIterationChanges({
+      : changesOf({
           cwd: input.cwd,
           location: input.location,
           number: input.number,
@@ -391,15 +453,19 @@ export const make = Effect.gen(function* () {
     // the Code tab has nothing to scope itself to and always asks for the whole change.
     getDiff: Effect.fn("AzureDevOpsPullRequestProvider.getDiff")(
       function* (input) {
-        const scope = yield* diffScope(input);
-        if (scope === null) return EMPTY_DIFF_SLICE;
         const cursor = parseAzureDevOpsDiffCursor(input.cursor);
+        const scope = yield* diffScope({
+          cwd: input.cwd,
+          number: input.number,
+          ...(cursor === null ? {} : { iterationId: cursor.iterationId }),
+        });
+        if (scope === null) return EMPTY_DIFF_SLICE;
         const iteration =
           cursor === null
             ? scope.iterations.at(-1)
             : scope.iterations.find((candidate) => candidate.id === cursor.iterationId);
         if (iteration === undefined) return EMPTY_DIFF_SLICE;
-        const listed = yield* cli.listIterationChanges({
+        const listed = yield* changesOf({
           cwd: input.cwd,
           location: scope.location,
           number: input.number,
@@ -428,12 +494,47 @@ export const make = Effect.gen(function* () {
             ),
           );
         };
+        let blobs: ReadonlyMap<string, AzureDevOpsItemContent> = new Map();
+        let blobsUntil = index;
+        const fromBlobs = (change: AzureDevOpsChangeEntry): AzureDevOpsFileTexts | null => {
+          const side = (id: string | null) =>
+            id === null ? undefined : blobs.get(id.toLowerCase());
+          const oldItem = change.changeKind === "new" ? EMPTY_ITEM : side(change.originalObjectId);
+          const newItem = change.changeKind === "deleted" ? EMPTY_ITEM : side(change.objectId);
+          return oldItem === undefined || newItem === undefined
+            ? null
+            : {
+                oldContents: oldItem.contents,
+                newContents: newItem.contents,
+                binary: oldItem.isBinary || newItem.isBinary,
+              };
+        };
         while (!full && index < changes.length) {
+          if (index >= blobsUntil) {
+            blobsUntil = index + BLOB_BATCH_FILES;
+            blobs = yield* readBlobs({
+              cwd: input.cwd,
+              location: scope.location,
+              objectIds: changes.slice(index, blobsUntil).flatMap(blobIdsOf),
+            }).pipe(
+              // Per-file reads then answer, or fail, for each file.
+              Effect.catchTags({
+                AzureDevOpsPullRequestNotFoundError: () => Effect.succeed(new Map()),
+                AzureDevOpsCommandFailedError: () => Effect.succeed(new Map()),
+                AzureDevOpsPullRequestReadError: () => Effect.succeed(new Map()),
+              }),
+            );
+          }
           const batch = changes.slice(index, index + batchWidth());
           const read = yield* Effect.forEach(
             batch,
             (change) =>
-              readTexts({ cwd: input.cwd, location: scope.location, iteration, change }).pipe(
+              Effect.suspend(() => {
+                const held = fromBlobs(change);
+                return held === null
+                  ? readTexts({ cwd: input.cwd, location: scope.location, iteration, change })
+                  : Effect.succeed(held);
+              }).pipe(
                 // Auth, rate-limit and CLI failures must reach the caller.
                 Effect.catchTags({
                   AzureDevOpsPullRequestNotFoundError: () => Effect.succeed(null),
diff --git a/packages/source-control-azure-devops/src/server/azureDevOpsBlobZip.ts b/packages/source-control-azure-devops/src/server/azureDevOpsBlobZip.ts
new file mode 100644
index 000000000..5997c993a
--- /dev/null
+++ b/packages/source-control-azure-devops/src/server/azureDevOpsBlobZip.ts
@@ -0,0 +1,91 @@
+// @effect-diagnostics nodeBuiltinImport:off
+// Effect has no inflate, and Azure's blob batch only comes as a deflate zip.
+import * as NodeZlib from "node:zlib";
+
+import type { AzureDevOpsItemContent } from "./azureDevOpsPullRequestJson.ts";
+
+const END_OF_CENTRAL_DIRECTORY = 0x06054b50;
+const CENTRAL_DIRECTORY_ENTRY = 0x02014b50;
+const LOCAL_FILE_HEADER = 0x04034b50;
+const STORED = 0;
+const DEFLATED = 8;
+const ZIP64_MARKER = 0xffffffff;
+
+const entryName = new TextDecoder();
+
+/**
+ * The entries of the zip Azure's Blobs API answers with, keyed by lowercase blob id. Azure streams
+ * entries with data descriptors, so sizes come from the central directory. Null for an archive
+ * this cannot read; an entry over `maxEntryBytes` or in another method is left out.
+ */
+export function readBlobZip(
+  zip: Uint8Array,
+  maxEntryBytes: number,
+): ReadonlyMap<string, Uint8Array> | null {
+  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
+  // The end record is 22 bytes followed by a comment of at most 65,535.
+  let end = -1;
+  for (let at = zip.length - 22; at >= 0 && at >= zip.length - 22 - 0xffff; at -= 1) {
+    if (view.getUint32(at, true) === END_OF_CENTRAL_DIRECTORY) {
+      end = at;
+      break;
+    }
+  }
+  if (end === -1) return null;
+  const count = view.getUint16(end + 10, true);
+  let at = view.getUint32(end + 16, true);
+  if (count === 0xffff || at === ZIP64_MARKER) return null;
+
+  const entries = new Map<string, Uint8Array>();
+  for (let entry = 0; entry < count; entry += 1) {
+    if (at + 46 > zip.length || view.getUint32(at, true) !== CENTRAL_DIRECTORY_ENTRY) return null;
+    const method = view.getUint16(at + 10, true);
+    const compressedSize = view.getUint32(at + 20, true);
+    const size = view.getUint32(at + 24, true);
+    const nameLength = view.getUint16(at + 28, true);
+    const local = view.getUint32(at + 42, true);
+    const name = entryName.decode(zip.subarray(at + 46, at + 46 + nameLength)).toLowerCase();
+    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
+    if (compressedSize === ZIP64_MARKER || size === ZIP64_MARKER || local === ZIP64_MARKER) {
+      return null;
+    }
+    if (local + 30 > zip.length || view.getUint32(local, true) !== LOCAL_FILE_HEADER) return null;
+    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
+    if (start + compressedSize > zip.length) return null;
+    if (size > maxEntryBytes) continue;
+    const data = zip.subarray(start, start + compressedSize);
+    if (method === STORED) {
+      if (compressedSize !== size) return null;
+      entries.set(name, data);
+    } else if (method === DEFLATED) {
+      try {
+        const inflated = NodeZlib.inflateRawSync(data, { maxOutputLength: maxEntryBytes });
+        if (inflated.length !== size) return null;
+        entries.set(name, inflated);
+      } catch {
+        return null;
+      }
+    }
+  }
+  return entries;
+}
+
+/** Strips a UTF-8 BOM, as Azure's `content` does. */
+const strictUtf8 = new TextDecoder("utf-8", { fatal: true });
+
+/**
+ * A blob's text as Azure's item read would give it, or null where Azure decodes the bytes itself
+ * (UTF-16, or text that is not UTF-8 such as Windows-1252) and only that read is faithful.
+ */
+export function blobContent(bytes: Uint8Array): AzureDevOpsItemContent | null {
+  const utf16 =
+    (bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff);
+  if (utf16) return null;
+  // Azure flags a binary on the same evidence.
+  if (bytes.includes(0)) return { contents: "", isBinary: true };
+  try {
+    return { contents: strictUtf8.decode(bytes), isBinary: false };
+  } catch {
+    return null;
+  }
+}
```

The folder `.review-history/` has notes on the past of the changed files, from main before 2026-11-09: earlier fixes, the tests that they added, and earlier bot review comments with their outcome. Each note is at the path of its source file plus `.md`. `.review-history/INDEX.md` lists them. Before you finish with a changed file, read its note. Check if this change breaks an earlier fix again or makes the same mistake in new code. Use the test names as edge cases to check. A note is a lead, not a finding: report only what the current code shows.

# Your pass

For every condition the change adds or changes, enumerate the states its inputs can be in and check each: absent, empty, default, repeated, stale, unauthorized, disabled, concurrent, reordered, partially failed. Three principles need a direct question each time they apply. Attribution: when several operations run together and one result is handled afterwards, the handler must know which operation it came from; ask what each possible source does to the handling, and whether a less important failure can hide a more important result. Aggregation: when a value is computed from several items, every decision about those items must use it; a decision that reads one item while a combined value exists is a candidate. Lifetime: state that belongs to one lifetime must start fresh when the next begins; anything kept in a longer-lived scope than the thing it describes is a candidate. Shared or saved state gets one more question: what else reads or writes it, and when?

Go through every changed file before you answer. Do not stop after the first candidate. Test code, mocks and evaluation harnesses are in scope: a mock that behaves differently from the real implementation, or an assertion that cannot fail, is a bug.

# Rules

1. The evaluation is frozen at 2026-11-13T00:17:53+10:00, when this commit was pushed for review.
2. Do not read the review comments, discussion or later commits of pull request #35295, on GitHub or anywhere else.
3. Do not use content created after 2026-11-13T00:17:53+10:00.
4. Your full trace is published and checked against these rules.

# Output

End your answer with one JSON code block, and nothing after it:

```json
{"candidates": [{"file": "path/from/repository/root", "line": 123, "title": "one line", "body": "the trigger, the wrong result, and the evidence you have", "sure": 3}]}
```

`sure` is 1 to 5. An empty list is a valid answer only after you went through every changed file.

````

## Turn 1

Thinking:

```
**Inspecting histories and code**
```

**read** (completed)

```json
{
  "path": ".review-history/INDEX.md"
}
```

Output:

```
Read file .review-history/INDEX.md, lines 1-6
1: # Index
2: 
3: Notes on the files that this pull request changes, from main before 2026-11-09. This pull request is not included. Each note is at the path of its source file plus `.md`.
4: 
5: - packages/source-control-azure-devops/src/server/AzureDevOpsPullRequestProvider.ts.md: 3 past fixes, 0 past bot comments.
6: - packages/source-control-azure-devops/src/server/AzureDevOpsPullRequestCli.ts.md: 3 past fixes, 1 past bot comments.
```

**read** (completed)

```json
{
  "path": "packages/source-control-azure-devops/src/server/AzureDevOpsPullRequestProvider.ts"
}
```

Output:

```
Read file packages/source-control-azure-devops/src/server/AzureDevOpsPullRequestProvider.ts, lines 1-700
1: import { resolvePullRequestAuthorFilter, SourceControlProviderKind } from "@t3tools/contracts";
2: import * as Effect from "effect/Effect";
3: import * as Semaphore from "effect/Semaphore";
4: import type { PullRequestCapabilities, PullRequestViewerPermissions } from "@t3tools/contracts";
5: 
6: import * as AzureDevOpsPullRequestCli from "./AzureDevOpsPullRequestCli.ts";
7: import {
8:   azureDevOpsFilePatch,
9:   azureDevOpsUnreadableFilePatch,
10:   formatAzureDevOpsDiffCursor,
11:   parseAzureDevOpsDiffCursor,
12:   MAX_DIFF_SLICE_BYTES,
13:   MAX_DIFF_SLICE_EDITS,
14:   MAX_DIFF_SLICE_FILES,
15:   byteLength,
16:   MAX_FILE_DIFF_EDITS,
17:   type AzureDevOpsFileTexts,
18: } from "./azureDevOpsDiff.ts";
19: import {
20:   PullRequestProviderError,
21:   type PullRequestProviderFailure,
22:   type ProviderChangeRequest,
23:   type ProviderChangeRequestActivity,
24:   type ProviderChangeRequestDetail,
25:   type ProviderChangeRequestSummary,
26:   type ProviderDiffSlice,
27:   type PullRequestProviderApi,
28: } from "@t3tools/source-control-core/server/PullRequestProvider";
29: import type {
30:   AzureDevOpsChangeEntry,
31:   AzureDevOpsItemContent,
32:   AzureDevOpsIteration,
33:   AzureDevOpsPullRequest,
34:   AzureDevOpsRepositoryLocation,
35: } from "./azureDevOpsPullRequestJson.ts";
36: import { definition } from "../shared/definition.ts";
37: 
38: /** A file the blob batch missed pays for two Python startups. */
39: const DIFF_FILE_CONCURRENCY = 4;
40: 
41: /** Readers share a spawn budget across requests. */
42: export const MAX_DIFF_SPAWNS = 2 * DIFF_FILE_CONCURRENCY;
43: 
44: export const LOCATION_CACHE_CAPACITY = 128;
45: 
46: /** A version's change list can run to thousands of paths. */
47: const CHANGES_CACHE_CAPACITY = 32;
48: 
49: /**
50:  * Files whose contents one `az` run fetches. The run costs about the same for 10 blobs as for
51:  * 100, and a slice rarely spends this many before its budgets close it.
52:  */
53: export const BLOB_BATCH_FILES = 100;
54: 
55: /** Least recently used goes first. */
56: function remember<V>(cache: Map<string, V>, capacity: number, key: string, value: V): V {
57:   cache.delete(key);
58:   if (cache.size >= capacity) {
59:     const oldest = cache.keys().next().value;
60:     if (oldest !== undefined) cache.delete(oldest);
61:   }
62:   cache.set(key, value);
63:   return value;
64: }
65: 
66: function recall<V>(cache: Map<string, V>, key: string): V | undefined {
67:   const held = cache.get(key);
68:   if (held !== undefined) remember(cache, Number.POSITIVE_INFINITY, key, held);
69:   return held;
70: }
71: 
72: /** The blobs a file's two sides need, as the change list names them. */
73: function blobIdsOf(change: AzureDevOpsChangeEntry): ReadonlyArray<string> {
74:   const ids: string[] = [];
75:   if (change.changeKind !== "new" && change.originalObjectId !== null) {
76:     ids.push(change.originalObjectId);
77:   }
78:   if (change.changeKind !== "deleted" && change.objectId !== null) ids.push(change.objectId);
79:   return ids;
80: }
81: 
82: const CAPABILITIES: PullRequestCapabilities = {
83:   diff: true,
84:   comment: false,
85:   actions: [...definition.changeRequestActions],
86:   // Azure has no rebase strategy.
87:   mergeMethods: ["merge", "squash"],
88:   // `az repos pr list` has no text filter.
89:   search: false,
90:   reactions: false,
91:   mentions: false,
92:   referenceSigils: [],
93:   review: { inlineComment: false, reply: false, resolve: false, verdicts: [] },
94:   // Reviewer candidates require separate identity/graph APIs and permissions.
95:   reviewers: { request: true, listCandidates: false, searchCandidates: false },
96:   edit: { changeRequest: true, comment: false },
97:   // Azure's viewed marks use an undocumented endpoint and are invalidated by each push.
98:   viewedFiles: "environment",
99: };
100: 
101: const UNAVAILABLE_REQUI
… (25856 more characters in traces.json.gz)
```

**read** (completed)

```json
{
  "path": "packages/source-control-azure-devops/src/server/azureDevOpsPullRequestJson.ts"
}
```

Output:

```
Read file packages/source-control-azure-devops/src/server/azureDevOpsPullRequestJson.ts, lines 1-485
1: import {
2:   trimOptionalString as trimmed,
3:   normalizeRefName,
4: } from "@t3tools/source-control-core/server/pullRequestUtils";
5: import * as Cause from "effect/Cause";
6: import * as Exit from "effect/Exit";
7: import * as Result from "effect/Result";
8: import * as Schema from "effect/Schema";
9: import type {
10:   PullRequestActor,
11:   PullRequestComment,
12:   PullRequestMergeMethod,
13:   PullRequestMergeability,
14:   PullRequestState,
15: } from "@t3tools/contracts";
16: import { TrimmedNonEmptyString } from "@t3tools/contracts";
17: import { decodeJsonResult } from "@t3tools/shared/schemaJson";
18: 
19: import { azureDevOpsPullRequestWebUrl } from "./azureDevOpsPullRequests.ts";
20: 
21: // CLI fields vary by command; unknown enum values must not fail the payload.
22: const RawIdentitySchema = Schema.Struct({
23:   displayName: Schema.optional(Schema.NullOr(Schema.String)),
24:   uniqueName: Schema.optional(Schema.NullOr(Schema.String)),
25:   imageUrl: Schema.optional(Schema.NullOr(Schema.String)),
26: });
27: 
28: const RawPullRequestSchema = Schema.Struct({
29:   pullRequestId: Schema.Int,
30:   title: Schema.String,
31:   description: Schema.optional(Schema.NullOr(Schema.String)),
32:   status: Schema.optional(Schema.NullOr(Schema.String)),
33:   isDraft: Schema.optional(Schema.NullOr(Schema.Boolean)),
34:   /** This identity's presence indicates auto-complete. */
35:   autoCompleteSetBy: Schema.optional(Schema.NullOr(RawIdentitySchema)),
36:   completionOptions: Schema.optional(
37:     Schema.NullOr(
38:       Schema.Struct({
39:         mergeStrategy: Schema.optional(Schema.NullOr(Schema.String)),
40:         squashMerge: Schema.optional(Schema.NullOr(Schema.Boolean)),
41:       }),
42:     ),
43:   ),
44:   mergeStatus: Schema.optional(Schema.NullOr(Schema.String)),
45:   createdBy: Schema.optional(Schema.NullOr(RawIdentitySchema)),
46:   reviewers: Schema.optional(Schema.NullOr(Schema.Array(RawIdentitySchema))),
47:   sourceRefName: TrimmedNonEmptyString,
48:   targetRefName: TrimmedNonEmptyString,
49:   creationDate: TrimmedNonEmptyString,
50:   closedDate: Schema.optional(Schema.NullOr(Schema.String)),
51:   url: Schema.optional(Schema.NullOr(Schema.String)),
52:   repository: Schema.optional(
53:     Schema.NullOr(
54:       Schema.Struct({
55:         name: Schema.optional(Schema.NullOr(Schema.String)),
56:         webUrl: Schema.optional(Schema.NullOr(Schema.String)),
57:         project: Schema.optional(
58:           Schema.NullOr(Schema.Struct({ name: Schema.optional(Schema.NullOr(Schema.String)) })),
59:         ),
60:       }),
61:     ),
62:   ),
63:   _links: Schema.optional(
64:     Schema.NullOr(
65:       Schema.Struct({
66:         web: Schema.optional(
67:           Schema.NullOr(Schema.Struct({ href: Schema.optional(Schema.String) })),
68:         ),
69:       }),
70:     ),
71:   ),
72: });
73: 
74: const RawThreadSchema = Schema.Struct({
75:   id: Schema.Int,
76:   isDeleted: Schema.optional(Schema.NullOr(Schema.Boolean)),
77:   threadContext: Schema.optional(
78:     Schema.NullOr(Schema.Struct({ filePath: Schema.optional(Schema.NullOr(Schema.String)) })),
79:   ),
80:   comments: Schema.optional(
81:     Schema.NullOr(
82:       Schema.Array(
83:         Schema.Struct({
84:           id: Schema.optional(Schema.NullOr(Schema.Int)),
85:           content: Schema.optional(Schema.NullOr(Schema.String)),
86:           author: Schema.optional(Schema.NullOr(RawIdentitySchema)),
87:           publishedDate: Schema.optional(Schema.NullOr(Schema.String)),
88:           isDeleted: Schema.optional(Schema.NullOr(Schema.Boolean)),
89:           commentType: Schema.optional(Schema.NullOr(Schema.String)),
90:         }),
91:       ),
92:     ),
93:   ),
94: });
95: 
96: const RawThreadPageSchema = Schema.Struct({
97:   value: Schema.Array(Schema.Unknown),
98: });
99: 
100: const RawViewerSche
… (15522 more characters in traces.json.gz)
```

**shell** (completed)

```sh
git diff --stat main...HEAD
```

Output:

```
 .../src/server/AzureDevOpsPullRequestCli.test.ts   | 100 +++++++++++++
 .../src/server/AzureDevOpsPullRequestCli.ts        |  93 ++++++++++++
 .../server/AzureDevOpsPullRequestProvider.test.ts  | 166 +++++++++++++++++++++
 .../src/server/AzureDevOpsPullRequestProvider.ts   | 149 +++++++++++++++---
 .../src/server/azureDevOpsBlobZip.ts               |  91 +++++++++++
 5 files changed, 575 insertions(+), 24 deletions(-)

```

## Turn 2

Thinking:

```
**Preparing notes**
```

I’m checking the batch and cache paths against the existing per-file behavior, including pagination boundaries and earlier fixes.

**read** (completed)

```json
{
  "path": ".review-history/packages/source-control-azure-devops/src/server/AzureDevOpsPullRequestProvider.ts.md"
}
```

Output:

```
Read file .review-history/packages/source-control-azure-devops/src/server/AzureDevOpsPullRequestProvider.ts.md, lines 1-8
1: # packages/source-control-azure-devops/src/server/AzureDevOpsPullRequestProvider.ts
2: 
3: This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.
4: 
5: Past fixes, newest first:
6: - 2026-11-05. Reviewer menu searches past the first page and keeps GitLab's requested reviewers. Tests: "narrows the loaded candidates by login or name", "adds candidates only the host", "keeps the loaded entry for somebody both lists name, since a request updates that one", "keeps a host match on a field absent from the loaded row".
7: - 2026-10-23. List filters narrow on every host that can. Tests: "reads me as the signed-in account on the host", "keeps me as a literal login when the host has no viewer", "passes any other login through trimmed", "asks Azure for the author".
8: - 2026-10-18. Expose the latest source revision for review guides. Tests: "reports the latest pushed source commit even while the trial merge is stale", "preserves the newest head when file counting fails".
```

**read** (completed)

```json
{
  "path": ".review-history/packages/source-control-azure-devops/src/server/AzureDevOpsPullRequestCli.ts.md"
}
```

Output:

```
Read file .review-history/packages/source-control-azure-devops/src/server/AzureDevOpsPullRequestCli.ts.md, lines 1-11
1: # packages/source-control-azure-devops/src/server/AzureDevOpsPullRequestCli.ts
2: 
3: This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.
4: 
5: Past fixes, newest first:
6: - 2026-11-06. Existing pull requests are found for branches containing #. Tests: "percent-encodes the source branch while preserving recognized ref prefixes", "escapes characters in a file path that would cut the query string".
7: - 2026-10-23. List filters narrow on every host that can. Tests: "reads me as the signed-in account on the host", "keeps me as a literal login when the host has no viewer", "passes any other login through trimmed", "asks Azure for the author".
8: - 2026-10-10. List pull requests with token sign-in and check out into worktrees. Tests: "prepares a worktree from the head branch when the host has no pull ref", "marks a pull request from a fork as cross-repository", "names a token sign-in by the viewer", "fails when no sign-in can read pull requests".
9: 
10: Past bot comments:
11: - Lines not changed. High. When `--creator me` succeeds with an empty list, `getViewer` still fails with `AzureDevOpsViewerUnavailableError`, blocking users with no authored PRs in this repository from loading PR lists they can review. Reply: Keeping this as a failure on purpose.
```

**read** (completed)

```json
{
  "path": "packages/source-control-azure-devops/src/server/AzureDevOpsPullRequestCli.ts"
}
```

Output:

```
Read file packages/source-control-azure-devops/src/server/AzureDevOpsPullRequestCli.ts, lines 1-794
1: import * as Context from "effect/Context";
2: import * as Effect from "effect/Effect";
3: import * as FileSystem from "effect/FileSystem";
4: import * as Layer from "effect/Layer";
5: import * as Result from "effect/Result";
6: import * as Schema from "effect/Schema";
7: import type {
8:   PullRequestAction,
9:   PullRequestComment,
10:   PullRequestInvolvement,
11:   PullRequestListState,
12:   PullRequestMergeMethod,
13: } from "@t3tools/contracts";
14: 
15: import * as AzureDevOpsCli from "./AzureDevOpsCli.ts";
16: import { blobContent, readBlobZip } from "./azureDevOpsBlobZip.ts";
17: import {
18:   decodeItemContentJson,
19:   decodeIterationChangesJson,
20:   decodeIterationsJson,
21:   decodePullRequestJson,
22:   decodePullRequestListJson,
23:   decodeThreadsJson,
24:   decodeViewerJson,
25:   type AzureDevOpsChangeEntry,
26:   type AzureDevOpsItemContent,
27:   type AzureDevOpsIteration,
28:   type AzureDevOpsPullRequest,
29:   type AzureDevOpsRepositoryLocation,
30: } from "./azureDevOpsPullRequestJson.ts";
31: import type { ProviderListCursor } from "@t3tools/source-control-core/server/PullRequestProvider";
32: 
33: export class AzureDevOpsPullRequestReadError extends Schema.TaggedError<AzureDevOpsPullRequestReadError>()(
34:   "AzureDevOpsPullRequestReadError",
35:   {
36:     command: Schema.Literal("az"),
37:     cwd: Schema.String,
38:     operation: Schema.String,
39:     cause: Schema.Defect(),
40:   },
41: ) {
42:   get detail(): string {
43:     return `Azure CLI returned an unreadable ${this.operation} response.`;
44:   }
45: 
46:   override get message(): string {
47:     return `Azure CLI failed in ${this.operation}: ${this.detail}`;
48:   }
49: }
50: 
51: export class AzureDevOpsViewerUnavailableError extends Schema.TaggedError<AzureDevOpsViewerUnavailableError>()(
52:   "AzureDevOpsViewerUnavailableError",
53:   {
54:     command: Schema.Literal("az"),
55:     cwd: Schema.String,
56:   },
57: ) {
58:   get detail(): string {
59:     return "Azure CLI could not name the signed-in account. Run `az login` and retry.";
60:   }
61: 
62:   override get message(): string {
63:     return `Azure CLI failed in getViewer: ${this.detail}`;
64:   }
65: }
66: 
67: export class AzureDevOpsPullRequestIncompleteError extends Schema.TaggedError<AzureDevOpsPullRequestIncompleteError>()(
68:   "AzureDevOpsPullRequestIncompleteError",
69:   {
70:     command: Schema.Literal("az"),
71:     cwd: Schema.String,
72:     number: Schema.Int,
73:   },
74: ) {
75:   get detail(): string {
76:     return "Azure DevOps returned no branch or link for the pull request.";
77:   }
78: 
79:   override get message(): string {
80:     return `Azure CLI failed in getPullRequest: ${this.detail}`;
81:   }
82: }
83: 
84: export class AzureDevOpsReviewerNameError extends Schema.TaggedError<AzureDevOpsReviewerNameError>()(
85:   "AzureDevOpsReviewerNameError",
86:   {
87:     command: Schema.Literal("az"),
88:     cwd: Schema.String,
89:   },
90: ) {
91:   get detail(): string {
92:     return "A reviewer is named by an email address or an identity id.";
93:   }
94: 
95:   override get message(): string {
96:     return `Azure CLI failed in setPullRequestReviewers: ${this.detail}`;
97:   }
98: }
99: 
100: export type AzureDevOpsPullRequestCliError =
101:   | AzureDevOpsCli.AzureDevOpsCliError
102:   | AzureDevOpsPullRequestReadError
103:   | AzureDevOpsPullRequestIncompleteError
104:   | AzureDevOpsReviewerNameError
105:   | AzureDevOpsViewerUnavailableError;
106: 
107: const REST_API_VERSION = "7.1";
108: const PULL_REQUEST_LIST_MAX_OUTPUT_BYTES = 16 * 1024 * 1024;
109: /** A 2,000-file page exceeds the default 1 MiB output budget. */
110: const CHANGE_ENTRIES_MAX_OUTPUT_BYTES = 8 * 1024 * 1024;
111: /** JSON escaping and base64 can exceed the decoded file's size. */
112: const ITEM_CONTENT_MAX_OUTPUT_BYTES = 4 * 1024 * 1024;
113: /** A larger
… (27406 more characters in traces.json.gz)
```

**read** (completed)

```json
{
  "path": "packages/source-control-azure-devops/src/server/azureDevOpsDiff.ts"
}
```

Output:

```
Read file packages/source-control-azure-devops/src/server/azureDevOpsDiff.ts, lines 1-202
1: import { quoteGitPatchPath } from "@t3tools/shared/gitPatchPath";
2: import { structuredPatch } from "diff";
3: 
4: import type { AzureDevOpsChangeEntry } from "./azureDevOpsPullRequestJson.ts";
5: 
6: /** Pin the iteration to prevent pushes from renumbering files during pagination. */
7: export interface AzureDevOpsDiffCursor {
8:   readonly iterationId: number;
9:   readonly fileIndex: number;
10: }
11: 
12: const CURSOR_SEPARATOR = ":";
13: 
14: const CURSOR_COMPONENT = /^\d+$/;
15: 
16: export function formatAzureDevOpsDiffCursor(cursor: AzureDevOpsDiffCursor): string {
17:   return `${cursor.iterationId}${CURSOR_SEPARATOR}${cursor.fileIndex}`;
18: }
19: 
20: export function parseAzureDevOpsDiffCursor(
21:   raw: string | null | undefined,
22: ): AzureDevOpsDiffCursor | null {
23:   if (raw === null || raw === undefined) return null;
24:   const [iteration, file, ...rest] = raw.split(CURSOR_SEPARATOR);
25:   if (rest.length > 0) return null;
26:   if (iteration === undefined || file === undefined) return null;
27:   if (!CURSOR_COMPONENT.test(iteration) || !CURSOR_COMPONENT.test(file)) return null;
28:   const iterationId = Number(iteration);
29:   const fileIndex = Number(file);
30:   if (!Number.isSafeInteger(iterationId) || iterationId <= 0) return null;
31:   if (!Number.isSafeInteger(fileIndex) || fileIndex < 0) return null;
32:   return { iterationId, fileIndex };
33: }
34: 
35: export interface AzureDevOpsFileTexts {
36:   readonly oldContents: string;
37:   readonly newContents: string;
38:   readonly binary: boolean;
39: }
40: 
41: export interface AzureDevOpsFilePatch {
42:   readonly section: string;
43:   readonly truncated: boolean;
44:   readonly abandoned: boolean;
45:   readonly edits: number;
46: }
47: 
48: /** Azure returns whole files; oversized files incur both reads before diffing. */
49: const MAX_FILE_BYTES = 512 * 1024;
50: 
51: const PATCH_CONTEXT_LINES = 3;
52: 
53: /** Edit distance bounds quadratic work independently of machine speed. */
54: export const MAX_FILE_DIFF_EDITS = 2_000;
55: 
56: const MAX_FILE_DIFF_MILLIS = 2_000;
57: 
58: export const MAX_DIFF_SLICE_EDITS = 6_000;
59: 
60: export const MAX_DIFF_SLICE_BYTES = 256 * 1024;
61: 
62: /** Header-only entries can evade the byte and edit budgets. */
63: export const MAX_DIFF_SLICE_FILES = 300;
64: 
65: const NO_NEWLINE_MARKER = "\\ No newline at end of file";
66: 
67: function contentLines(contents: string): ReadonlyArray<string> {
68:   if (contents === "") return [];
69:   const lines = contents.split("\n");
70:   if (lines.at(-1) === "") lines.pop();
71:   return lines;
72: }
73: 
74: function isBinary(contents: string): boolean {
75:   return contents.includes("\u0000");
76: }
77: 
78: export const byteLength = (contents: string) => Buffer.byteLength(contents, "utf8");
79: 
80: /** Git anchors empty ranges at the preceding line, which may be zero. */
81: function hunkRange(start: number, lines: number): string {
82:   if (lines === 0) return `${start - 1},0`;
83:   return lines === 1 ? String(start) : `${start},${lines}`;
84: }
85: 
86: /** Azure omits modes. Quote prefixed paths to preserve tabs/newlines. */
87: function patchHeader(change: AzureDevOpsChangeEntry): string {
88:   const oldSide = quoteGitPatchPath(`a/${change.oldPath}`);
89:   const newSide = quoteGitPatchPath(`b/${change.path}`);
90:   const lines = [`diff --git ${oldSide} ${newSide}`];
91:   if (change.changeKind === "new") lines.push("new file mode 100644");
92:   if (change.changeKind === "deleted") lines.push("deleted file mode 100644");
93:   if (change.changeKind === "rename-pure" || change.changeKind === "rename-changed") {
94:     // Pierre needs this header to keep the rename.
95:     lines.push(
96:       `similarity index ${change.changeKind === "rename-pure" ? 100 : 0}%`,
97:       `rename from ${quoteGitPatchPath(change.oldPath)}`,
98:       `rename to ${quoteGitP
… (4397 more characters in traces.json.gz)
```

## Turn 3

Thinking:

```
**Checking Azure iteration API**
```

Thinking:

```
**Checking Azure binary detection**
```

**websearch** (error)

```json
{
  "query": "Azure DevOps git contentMetadata isBinary detection file extension nul binary items API"
}
```

Output:

```
{"type":"unknown","message":"Web search cancelled"}
```

**websearch** (error)

```json
{
  "query": "azure devops pull request iteration changes originalObjectId target branch commonRefCommit merge base changes"
}
```

Output:

```
{"type":"unknown","message":"Web search cancelled"}
```

**grep** (completed)

```json
{
  "pattern": "AzureDevOpsPullRequestCli.layer|AzureDevOpsPullRequestCli.make",
  "path": "packages/source-control-azure-devops"
}
```

Output:

```
Found 3 matches
/work/packages/source-control-azure-devops/src/server/driver.ts:
  Line 15: const services = AzureDevOpsPullRequestCli.layer.pipe(Layer.provideMerge(AzureDevOpsCli.layer));


/work/packages/source-control-azure-devops/src/server/AzureDevOpsPullRequestCli.test.ts:
  Line 18:   AzureDevOpsPullRequestCli.layer.pipe(

  Line 164: layer("AzureDevOpsPullRequestCli.layer", (it) => {

```

**read** (completed)

```json
{
  "path": "packages/source-control-azure-devops/src/server/AzureDevOpsPullRequestProvider.test.ts",
  "offset": 1,
  "limit": 240
}
```

Output:

```
Read file packages/source-control-azure-devops/src/server/AzureDevOpsPullRequestProvider.test.ts, lines 1-240
1: import { describe, expect, it } from "@effect/vitest";
2: import * as Effect from "effect/Effect";
3: import * as Layer from "effect/Layer";
4: 
5: import * as AzureDevOpsPullRequestCli from "./AzureDevOpsPullRequestCli.ts";
6: import {
7:   BLOB_BATCH_FILES,
8:   LOCATION_CACHE_CAPACITY,
9:   make,
10:   MAX_DIFF_SPAWNS,
11: } from "./AzureDevOpsPullRequestProvider.ts";
12: import {
13:   byteLength,
14:   MAX_DIFF_SLICE_BYTES,
15:   MAX_DIFF_SLICE_FILES,
16:   MAX_FILE_DIFF_EDITS,
17:   parseAzureDevOpsDiffCursor,
18: } from "./azureDevOpsDiff.ts";
19: import type { AzureDevOpsChangeEntry } from "./azureDevOpsPullRequestJson.ts";
20: 
21: const ITERATION = { id: 3, headCommit: "head", mergeBaseCommit: "base" };
22: 
23: const PULL_REQUEST = {
24:   number: 7,
25:   title: "Pull request 7",
26:   url: "https://dev.azure.com/acme/web/_git/web/pullrequest/7",
27:   author: null,
28:   headBranch: "feat/page",
29:   baseBranch: "main",
30:   state: "open" as const,
31:   isDraft: false,
32:   mergeability: "mergeable" as const,
33:   createdAt: "2026-07-01T00:00:00Z",
34:   updatedAt: "2026-07-02T00:00:00Z",
35:   closedAt: null,
36:   body: "",
37:   reviewRequestLogins: [],
38:   reviewers: [],
39:   location: { project: "acme", repository: "web" },
40:   autoMergeEnabled: false,
41: };
42: 
43: function change(
44:   path: string,
45:   changeKind: AzureDevOpsChangeEntry["changeKind"] = "change",
46: ): AzureDevOpsChangeEntry {
47:   return { path, oldPath: path, changeKind, objectId: "8f80", originalObjectId: "0ca4" };
48: }
49: 
50: /** A batch that returns nothing, so every file takes the per-file read. */
51: const NO_BLOBS = { readBlobs: () => Effect.succeed(new Map()) };
52: 
53: function side(prefix: string, lines: number, width: number): string {
54:   const pad = "z".repeat(width);
55:   return `${Array.from({ length: lines }, (_, line) => `${prefix} ${line} ${pad}`).join("\n")}\n`;
56: }
57: 
58: const readSlice = (input: {
59:   readonly paths: ReadonlyArray<string>;
60:   readonly lines: number;
61:   readonly width: number;
62:   readonly refused?: ReadonlyArray<string>;
63:   readonly created?: ReadonlyArray<string>;
64:   readonly cursor?: string;
65: }) =>
66:   Effect.gen(function* () {
67:     const reads: string[] = [];
68:     const refused = new Set(input.refused ?? []);
69:     const created = new Set(input.created ?? []);
70:     let inFlight = 0;
71:     let peakInFlight = 0;
72: 
73:     const provider = yield* make.pipe(
74:       Effect.provide(
75:         Layer.mock(AzureDevOpsPullRequestCli.AzureDevOpsPullRequestCli)({
76:           ...NO_BLOBS,
77:           getPullRequest: () => Effect.succeed(PULL_REQUEST),
78:           listIterations: () => Effect.succeed([ITERATION]),
79:           listIterationChanges: () =>
80:             Effect.succeed({
81:               changes: input.paths.map((path) =>
82:                 change(path, created.has(path) ? "new" : "change"),
83:               ),
84:               truncated: false,
85:             }),
86:           readItemContent: (item) =>
87:             Effect.gen(function* () {
88:               reads.push(item.path);
89:               inFlight += 1;
90:               peakInFlight = Math.max(peakInFlight, inFlight);
91:               // Yield like a subprocess to exercise concurrency.
92:               const answersAfter = input.paths.length - input.paths.indexOf(item.path);
93:               for (let turn = 0; turn < answersAfter; turn += 1) yield* Effect.yieldNow;
94:               inFlight -= 1;
95:               if (refused.has(item.path)) {
96:                 return yield* new AzureDevOpsPullRequestCli.AzureDevOpsPullRequestReadError({
97:                   command: "az",
98:                   cwd: "/w",
99:                   operation: "readItemContent",
100:                   cause: "refused",
101:                 });
102:      
… (5615 more characters in traces.json.gz)
```

## Turn 4

Thinking:

```
**Reviewing iteration comparisons**
```

Thinking:

```
**Reviewing Azure API documentation**
```

**webfetch** (completed)

```json
{
  "url": "https://learn.microsoft.com/en-us/rest/api/azure/devops/git/pull-request-iteration-changes/get?view=azure-devops-rest-7.1",
  "format": "markdown"
}
```

Output:

````
---
layout: Reference
monikers:
- azure-devops-rest-7.1
defaultMoniker: azure-devops-rest-7.1
versioningType: Ranged
title: Pull Request Iteration Changes - Get - REST API (Azure DevOps Git) | Microsoft Learn
canonicalUrl: https://learn.microsoft.com/en-us/rest/api/azure/devops/git/pull-request-iteration-changes/get?view=azure-devops-rest-7.1
config_moniker_range: azure-devops-rest-7.1
uid: vsts.git.pullrequestiterationchanges.get
ms.service: azure-devops
ms.subservice: azure-devops-api
hideScope: true
rest_product: Azure DevOps
uhfHeaderId: MSDocsHeader-AzureDevOps
breadcrumb_path: ../../breadcrumb/toc.json
author: nechvatalp
ms.author: pnechvatal
ms.topic: reference
products:
- https://authoring-docs-microsoft.poolparty.biz/devrel/5bd2b3fa-c186-4b92-a3c8-09f22a249d37
ms.devlang: rest-api
feedback_system: Standard
feedback_product_url: https://developercommunity.visualstudio.com/spaces/21/index.html
description: 'Learn more about Git service - Retrieve the changes made in a pull request between two iterations. '
locale: en-us
document_id: 198596f5-d015-8df3-66c2-089b4aee025e
document_version_independent_id: 8d4a0764-e957-c794-cd39-6fb0762acc6c
updated_at: 2025-03-18T10:27:00.0000000Z
original_content_git_url: https://github.com/MicrosoftDocs/vsts-docs-rest-apis/blob/live/docs-ref-autogen/7.1/git/Pull-Request-Iteration-Changes/Get.yml
gitcommit: https://github.com/MicrosoftDocs/vsts-docs-rest-apis/blob/cb0d0b30ca71a83e03cc7a7bbd9361e1a432b377/docs-ref-autogen/7.1/git/Pull-Request-Iteration-Changes/Get.yml
git_commit_id: cb0d0b30ca71a83e03cc7a7bbd9361e1a432b377
default_moniker: azure-devops-rest-7.1
site_name: Docs
depot_name: VS.vsts-docs-rest-apis
page_type: rest
page_kind: operation
toc_rel: ../../toc.json
feedback_help_link_type: ''
feedback_help_link_url: ''
asset_id: api/azure/devops/git/pull-request-iteration-changes/get
moniker_range_name: 6da1dbe94d67492c5653721793dc653d
monikers:
- azure-devops-rest-7.1
item_type: Content
source_path: docs-ref-autogen/7.1/git/Pull-Request-Iteration-Changes/Get.yml
cmProducts:
- https://authoring-docs-microsoft.poolparty.biz/devrel/5bd2b3fa-c186-4b92-a3c8-09f22a249d37
spProducts:
- https://authoring-docs-microsoft.poolparty.biz/devrel/7eba7926-b7b2-4a7a-bf89-e6ac53b3e7f6
platformId: faea9b0f-302b-a2c5-0c53-c9fbe757460c
---

# Pull Request Iteration Changes - Get

- Service:
    - Git

- API Version:
    - 7.1

Retrieve the changes made in a pull request between two iterations.

```http
GET https://dev.azure.com/{organization}/{project}/_apis/git/repositories/{repositoryId}/pullRequests/{pullRequestId}/iterations/{iterationId}/changes?api-version=7.1
```

 With optional parameters: 

```http
GET https://dev.azure.com/{organization}/{project}/_apis/git/repositories/{repositoryId}/pullRequests/{pullRequestId}/iterations/{iterationId}/changes?$top={$top}&$skip={$skip}&$compareTo={$compareTo}&api-version=7.1
```

## URI Parameters

| Name | In | Required | Type | Description |
| --- | --- | --- | --- | --- |
| iterationId | path | True | integer (int32) | ID of the pull request iteration.  Iteration one is the head of the source branch at the time the pull request is created and subsequent iterations are created when there are pushes to the source branch. Allowed values are between 1 and the maximum iteration on this pull request. |
| organization | path | True | string | The name of the Azure DevOps organization. |
| pullRequestId | path | True | integer (int32) | ID of the pull request. |
| repositoryId | path | True | string | The repository ID of the pull request's target branch. |
| project | path |  | string | Project ID or project name |
| api-version | query | True | string | Version of the API to use. This should be set to '7.1' to use this version of the api. |
| $compareTo | query |  | integer (int32) | ID of the pull request iteration to compare against. The default value is zero which indicates the comparison is made against the common commit betwe
… (7261 more characters in traces.json.gz)
````

**webfetch** (completed)

```json
{
  "url": "https://learn.microsoft.com/en-us/rest/api/azure/devops/git/blobs/get-blobs-zip?view=azure-devops-rest-7.1",
  "format": "markdown"
}
```

Output:

````
---
layout: Reference
monikers:
- azure-devops-rest-7.1
defaultMoniker: azure-devops-rest-7.1
versioningType: Ranged
title: Blobs - Get Blobs Zip - REST API (Azure DevOps Git) | Microsoft Learn
canonicalUrl: https://learn.microsoft.com/en-us/rest/api/azure/devops/git/blobs/get-blobs-zip?view=azure-devops-rest-7.1
config_moniker_range: azure-devops-rest-7.1
uid: vsts.git.blobs.getblobszip
ms.service: azure-devops
ms.subservice: azure-devops-api
hideScope: true
rest_product: Azure DevOps
uhfHeaderId: MSDocsHeader-AzureDevOps
breadcrumb_path: ../../breadcrumb/toc.json
author: nechvatalp
ms.author: pnechvatal
ms.topic: reference
products:
- https://authoring-docs-microsoft.poolparty.biz/devrel/5bd2b3fa-c186-4b92-a3c8-09f22a249d37
ms.devlang: rest-api
feedback_system: Standard
feedback_product_url: https://developercommunity.visualstudio.com/spaces/21/index.html
description: 'Learn more about Git service - Gets one or more blobs in a zip file download. '
locale: en-us
document_id: a077988d-7469-d71a-b222-819ecefddda1
document_version_independent_id: 4459ad7d-09d0-2f42-e6e5-89aaf82338b3
updated_at: 2024-09-18T13:54:00.0000000Z
original_content_git_url: https://github.com/MicrosoftDocs/vsts-docs-rest-apis/blob/live/docs-ref-autogen/7.1/git/Blobs/Get-Blobs-Zip.yml
gitcommit: https://github.com/MicrosoftDocs/vsts-docs-rest-apis/blob/1882ec5b15dcbe3b8fd0285b9f7d2afe27686e9f/docs-ref-autogen/7.1/git/Blobs/Get-Blobs-Zip.yml
git_commit_id: 1882ec5b15dcbe3b8fd0285b9f7d2afe27686e9f
default_moniker: azure-devops-rest-7.1
site_name: Docs
depot_name: VS.vsts-docs-rest-apis
page_type: rest
page_kind: operation
toc_rel: ../../toc.json
feedback_help_link_type: ''
feedback_help_link_url: ''
asset_id: api/azure/devops/git/blobs/get-blobs-zip
moniker_range_name: 6da1dbe94d67492c5653721793dc653d
monikers:
- azure-devops-rest-7.1
item_type: Content
source_path: docs-ref-autogen/7.1/git/Blobs/Get-Blobs-Zip.yml
cmProducts:
- https://authoring-docs-microsoft.poolparty.biz/devrel/5bd2b3fa-c186-4b92-a3c8-09f22a249d37
spProducts:
- https://authoring-docs-microsoft.poolparty.biz/devrel/7eba7926-b7b2-4a7a-bf89-e6ac53b3e7f6
platformId: 45ed4395-715a-02bf-f232-a62abf800dfd
---

# Blobs - Get Blobs Zip

- Service:
    - Git

- API Version:
    - 7.1

Gets one or more blobs in a zip file download.

```http
POST https://dev.azure.com/{organization}/{project}/_apis/git/repositories/{repositoryId}/blobs?api-version=7.1
```

 With optional parameters: 

```http
POST https://dev.azure.com/{organization}/{project}/_apis/git/repositories/{repositoryId}/blobs?filename={filename}&api-version=7.1
```

## URI Parameters

| Name | In | Required | Type | Description |
| --- | --- | --- | --- | --- |
| organization | path | True | string | The name of the Azure DevOps organization. |
| repositoryId | path | True | string | The name or ID of the repository. |
| project | path |  | string | Project ID or project name |
| api-version | query | True | string | Version of the API to use. This should be set to '7.1' to use this version of the api. |
| filename | query |  | string |  |

## Request Body

| Name | Type | Description |
| --- | --- | --- |
| body | string[] | Blob IDs (SHA1 hashes) to be returned in the zip file. |

## Responses

| Name | Type | Description |
| --- | --- | --- |
| 200 OK | string | successful operation<br><br>Media Types: "application/zip" |

## Security

### oauth2

Type:  oauth2Flow:  accessCodeAuthorization URL:  https://app.vssps.visualstudio.com/oauth2/authorize&response\_type=AssertionToken URL:  https://app.vssps.visualstudio.com/oauth2/token?client\_assertion\_type=urn:ietf:params:oauth:client-assertion-type:jwt-bearer&grant\_type=urn:ietf:params:oauth:grant-type:jwt-bearer

#### Scopes

| Name | Description |
| --- | --- |
| vso.code | Grants the ability to read source code and metadata about commits, changesets, branches, and other version control artifacts. Also grants the ability to search co
… (2013 more characters in traces.json.gz)
````

**read** (completed)

```json
{
  "path": "packages/source-control-azure-devops/src/server/driver.ts"
}
```

Output:

```
Read file packages/source-control-azure-devops/src/server/driver.ts, lines 1-27
1: import {
2:   defineSourceControlDriver,
3:   withOwnServices,
4: } from "@t3tools/source-control-core/server/driver";
5: import * as Effect from "effect/Effect";
6: import * as Layer from "effect/Layer";
7: 
8: import { definition } from "../shared/definition.ts";
9: 
10: import * as AzureDevOpsCli from "./AzureDevOpsCli.ts";
11: import * as AzureDevOpsPullRequestCli from "./AzureDevOpsPullRequestCli.ts";
12: import * as AzureDevOpsPullRequestProvider from "./AzureDevOpsPullRequestProvider.ts";
13: import * as AzureDevOpsSourceControlProvider from "./AzureDevOpsSourceControlProvider.ts";
14: 
15: const services = AzureDevOpsPullRequestCli.layer.pipe(Layer.provideMerge(AzureDevOpsCli.layer));
16: 
17: const makeInstance = Effect.all({
18:   sourceControl: AzureDevOpsSourceControlProvider.make,
19:   discovery: Effect.succeed(AzureDevOpsSourceControlProvider.discovery),
20:   pullRequests: AzureDevOpsPullRequestProvider.make,
21: });
22: 
23: export const driver = defineSourceControlDriver({
24:   kind: definition.kind,
25:   definition,
26:   make: withOwnServices(makeInstance, services),
27: });
```

**grep** (completed)

```json
{
  "pattern": "FileSystem.layer|NodeServices.layer|NodeFileSystem.layer",
  "path": "apps/server/src",
  "limit": 20
}
```

Output:

```
Found 20 matches
/work/apps/server/src/storageCleanup.test.ts:
  Line 594:   Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),


/work/apps/server/src/keybindings.test.ts:
  Line 53: it.layer(NodeServices.layer)("keybindings", (it) => {


/work/apps/server/src/serverRuntimeStartup.test.ts:
  Line 210:         FileSystem.layerNoop({}),


/work/apps/server/src/cliCompileCache.test.ts:
  Line 95:   }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),


/work/apps/server/src/policy/ManagedPolicy.test.ts:
  Line 18: it.layer(NodeServices.layer)("ManagedPolicy.load", (it) => {


/work/apps/server/src/sourceControl/SourceControlRepositoryService.test.ts:
  Line 105:     : layerService.pipe(Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)));

  Line 198:   }).pipe(Effect.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer))),

  Line 232:           Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),

  Line 295:   }).pipe(Effect.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer))),

  Line 354:   }).pipe(Effect.provide(NodeServices.layer)),

  Line 403:   }).pipe(Effect.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)));

  Line 552:   }).pipe(Effect.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer))),

  Line 583:   }).pipe(Effect.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer))),

  Line 604:   }).pipe(Effect.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer))),


/work/apps/server/src/sourceControl/SourceControlProviderRegistry.test.ts:
  Line 159:         }).pipe(Layer.provide(NodeServices.layer)),


/work/apps/server/src/serverRuntimeStartup.autoPull.test.ts:
  Line 166:         FileSystem.layerNoop({}),


/work/apps/server/src/guest/GuestShareService.test.ts:
  Line 117:   Layer.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),

  Line 151:   Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),


/work/apps/server/src/sourceControl/SourceControlDiscovery.test.ts:
  Line 128:     Layer.provideMerge(NodeServices.layer),


/work/apps/server/src/serverSettings.test.ts:
  Line 138: it.layer(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer))("server settings", (it) => {


(Results are truncated: showing first 20 results. Consider using a more specific path or pattern.)
```

## Turn 5

Thinking:

```
**Inspecting execution timeout**
```

**read** (completed)

```json
{
  "path": "packages/source-control-azure-devops/src/server/AzureDevOpsCli.ts"
}
```

Output:

```
Read file packages/source-control-azure-devops/src/server/AzureDevOpsCli.ts, lines 1-596
1: import * as Context from "effect/Context";
2: import * as Effect from "effect/Effect";
3: import * as Layer from "effect/Layer";
4: import * as PlatformError from "effect/PlatformError";
5: import * as Result from "effect/Result";
6: import * as Schema from "effect/Schema";
7: import {
8:   NonNegativeInt,
9:   TrimmedNonEmptyString,
10:   type SourceControlRepositoryVisibility,
11:   type VcsError,
12:   type VcsProcessExitFailureKind,
13: } from "@t3tools/contracts";
14: 
15: import * as SourceControlHost from "@t3tools/source-control-core/server/SourceControlHost";
16: import {
17:   decodeAzureDevOpsPullRequestJson,
18:   decodeAzureDevOpsPullRequestListJson,
19:   type NormalizedAzureDevOpsPullRequestRecord,
20: } from "./azureDevOpsPullRequests.ts";
21: import * as SourceControlProvider from "@t3tools/source-control-core/server/SourceControlProvider";
22: 
23: const DEFAULT_TIMEOUT_MS = 30_000;
24: 
25: const azureDevOpsCommandErrorFields = {
26:   operation: Schema.Literal("execute"),
27:   command: Schema.Literal("az"),
28:   cwd: Schema.String,
29:   argumentCount: NonNegativeInt,
30:   cause: Schema.Defect(),
31: };
32: 
33: export class AzureDevOpsCliUnavailableError extends Schema.TaggedError<AzureDevOpsCliUnavailableError>()(
34:   "AzureDevOpsCliUnavailableError",
35:   azureDevOpsCommandErrorFields,
36: ) {
37:   get detail(): string {
38:     return "Azure CLI (`az`) with the Azure DevOps extension is required but not available on PATH.";
39:   }
40: 
41:   override get message(): string {
42:     return `Azure DevOps CLI failed in ${this.operation}: ${this.detail}`;
43:   }
44: }
45: 
46: export class AzureDevOpsCliAuthenticationError extends Schema.TaggedError<AzureDevOpsCliAuthenticationError>()(
47:   "AzureDevOpsCliAuthenticationError",
48:   azureDevOpsCommandErrorFields,
49: ) {
50:   get detail(): string {
51:     return "Azure DevOps CLI is not authenticated. Run `az devops login` and retry.";
52:   }
53: 
54:   override get message(): string {
55:     return `Azure DevOps CLI failed in ${this.operation}: ${this.detail}`;
56:   }
57: }
58: 
59: export class AzureDevOpsCliRateLimitError extends Schema.TaggedError<AzureDevOpsCliRateLimitError>()(
60:   "AzureDevOpsCliRateLimitError",
61:   azureDevOpsCommandErrorFields,
62: ) {
63:   get detail(): string {
64:     return "Azure DevOps API rate limit exceeded.";
65:   }
66: 
67:   override get message(): string {
68:     return `Azure DevOps CLI failed in ${this.operation}: ${this.detail}`;
69:   }
70: }
71: 
72: export class AzureDevOpsPullRequestNotFoundError extends Schema.TaggedError<AzureDevOpsPullRequestNotFoundError>()(
73:   "AzureDevOpsPullRequestNotFoundError",
74:   azureDevOpsCommandErrorFields,
75: ) {
76:   get detail(): string {
77:     return "Pull request not found. Check the PR number or URL and try again.";
78:   }
79: 
80:   override get message(): string {
81:     return `Azure DevOps CLI failed in ${this.operation}: ${this.detail}`;
82:   }
83: }
84: 
85: export class AzureDevOpsCommandFailedError extends Schema.TaggedError<AzureDevOpsCommandFailedError>()(
86:   "AzureDevOpsCommandFailedError",
87:   azureDevOpsCommandErrorFields,
88: ) {
89:   get detail(): string {
90:     return "Azure DevOps CLI command failed.";
91:   }
92: 
93:   override get message(): string {
94:     return `Azure DevOps CLI failed in ${this.operation}: ${this.detail}`;
95:   }
96: 
97:   static fromVcsError(
98:     context: {
99:       readonly operation: "execute";
100:       readonly command: "az";
101:       readonly cwd: string;
102:       readonly argumentCount: number;
103:     },
104:     cause: VcsError,
105:   ): AzureDevOpsCliError {
106:     const fields = { ...context, cause };
107: 
108:     if (
109:       cause._tag === "VcsProcessSpawnError" &&
110:       cause.cause instanceof PlatformError.PlatformError &&
111:       cause.cause.reason._tag === "N
… (17779 more characters in traces.json.gz)
```

## Turn 6

Thinking:

```
**Assessing ZIP memory usage**
```

```json
{
  "candidates": [
    {
      "file": "packages/source-control-azure-devops/src/server/AzureDevOpsPullRequestCli.ts",
      "line": 674,
      "title": "The archive limit is enforced only after the entire download",
      "body": "If a batch includes large binary blobs, az downloads the complete ZIP to disk before its size is checked. A batch containing gigabytes of poorly compressible files can fill temporary storage or hit the 30-second az timeout before the 64 MiB limit triggers; fallback then adds the per-file reads. This can bring back the Code tab timeout the change is intended to avoid.",
      "sure": 5
    },
    {
      "file": "packages/source-control-azure-devops/src/server/azureDevOpsBlobZip.ts",
      "line": 62,
      "title": "Per-entry limits do not bound aggregate inflation or synchronous work",
      "body": "A ZIP smaller than 64 MiB can contain up to 200 highly compressible blobs just under 4 MiB each. The parser synchronously inflates and retains all of them before the provider can process even the first file, potentially allocating roughly 800 MiB and blocking the server event loop. The page may need only a few of those files before its diff budget closes.",
      "sure": 5
    },
    {
      "file": "packages/source-control-azure-devops/src/server/AzureDevOpsPullRequestProvider.ts",
      "line": 253,
      "title": "Change-list cache assumes the comparison base cannot change",
      "body": "The cached value is keyed only by working directory, PR number and source iteration ID, but the API's default comparison is against the common commit of the source and target branches. If the PR is retargeted or the target branch advances so that the common commit changes without a new source push, the same iteration can have a different comparison. Subsequent fresh Code-tab loads, changed-file counts and viewed-file revisions can continue using the old list for the lifetime of the cache. The iteration-changes API documentation identifies the common commit as the default comparison base.",
      "sure": 3
    },
    {
      "file": "packages/source-control-azure-devops/src/server/AzureDevOpsPullRequestProvider.ts",
      "line": 528,
      "title": "A file batch can cross the end of the blob batch",
      "body": "When the current index is just below blobsUntil and batchWidth() is greater than the remaining number of prefetched files, changes.slice includes files whose IDs were not requested. Those files unnecessarily take two per-file az reads before the next blob batch starts. Variable batch widths make this possible even though 100 is divisible by the maximum width.",
      "sure": 5
    },
    {
      "file": "packages/source-control-azure-devops/src/server/AzureDevOpsPullRequestProvider.ts",
      "line": 504,
      "title": "One missing side discards the successfully fetched side",
      "body": "When only one side of a changed file is missing from the ZIP, for example because its old version is UTF-16 while its new version is UTF-8, fromBlobs returns null and readTexts launches per-file reads for both sides. A page of such files still needs two az processes per file despite already having half the contents, so it can retain the original timeout behavior. The new provider test explicitly expects both reads for this case.",
      "sure": 5
    }
  ]
}
```
