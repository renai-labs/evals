# Session 6: verify

Model: anthropic/claude-opus-5-5 (high). Time: 0.8 min. Tokens: 10 input, 5762 cached, 4481 output.

## Prompt

````markdown
You verify candidate bugs that other reviewers found in pull request #35295 in pingdotgg/t3code ("perf(azure-devops): PR Code tab loads a page's files in one az run instead of two per file"). You get a few candidates, so check each one properly in the code before you decide.

# Repository

The working directory is pingdotgg/t3code at commit d9c2d466991971dddfb91c2f6e0f90f97283cfcc, the head of this pull request. The branch `main` is at 3ffd38ef7f67439eaaf17d2ffc1a71ee7cf4f33f. The changes under review are `git diff main...HEAD`, shown under "Diff" below. You can read any file and run read-only commands such as `rg`, `git` and `sed`. Do not write files and do not run tests: decide each candidate from the code. Other verifiers work in the same checkout at the same time.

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

# Candidates

[0] packages/source-control-azure-devops/src/server/azureDevOpsBlobZip.ts:62 The archive limit does not bound decompressed batch memory
A valid archive under 64 MiB can contain 200 highly compressible blobs just under 4 MiB each. readBlobZip synchronously inflates and retains all of them, potentially allocating nearly 800 MiB for one request before converting them to strings; concurrent requests can multiply that and stall or exhaust the server. Previously only a few file sides were in flight at once, and most of these large files will ultimately be rejected by the 512 KiB diff limit.

[1] packages/source-control-azure-devops/src/server/azureDevOpsBlobZip.ts:62 Per-entry limits do not bound aggregate inflation or synchronous work
A ZIP smaller than 64 MiB can contain up to 200 highly compressible blobs just under 4 MiB each. The parser synchronously inflates and retains all of them before the provider can process even the first file, potentially allocating roughly 800 MiB and blocking the server event loop. The page may need only a few of those files before its diff budget closes.

[2] packages/source-control-azure-devops/src/server/azureDevOpsBlobZip.ts:63 A deflated entry with zero compressed bytes (empty blob) makes the whole archive unreadable
For method 8, readBlobZip calls NodeZlib.inflateRawSync(data). With an empty `data` this throws 'unexpected end of file' (checked locally with node), and the catch returns null for the entire archive. readBlobs then fails with 'unreadable archive', and every file in the 100-file batch falls back to two per-file az runs. Empty files (for example __init__.py, .gitkeep, the empty blob e69de29…) are common in PRs. If the server marks a zero-length entry as deflated with compressedSize 0, one empty file undoes the whole optimisation. A zero-length deflated entry should be treated as empty content instead of failing the archive.

[3] packages/source-control-azure-devops/src/server/azureDevOpsBlobZip.ts:64 Bound the total inflated batch, not only each entry
A PR with many highly compressible large files can produce an archive well below 64 MiB while its 200 requested blob sides inflate to hundreds of MiB. readBlobZip synchronously inflates and retains every entry before any slice budget is applied; readBlobs then also decodes them into strings. This can block the server event loop or exhaust memory even when the first file would fill the diff page. The 4 MiB per-entry and 64 MiB compressed-archive limits do not bound the total inflated data.

[4] packages/source-control-azure-devops/src/server/azureDevOpsBlobZip.ts:65 Bound the total inflated batch size, not just each entry
A batch can contain 200 distinct blobs, each just under the 4 MiB entry limit. Highly compressible files can keep the ZIP below 64 MiB while this synchronous loop inflates and retains nearly 800 MiB, before blobContent creates the decoded strings. A PR containing large generated text files can therefore block the server event loop or exhaust its memory even though the diff renderer would truncate these files at 512 KiB.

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

1. The evaluation is frozen at 2026-11-13T00:17:53+10:00. Do not read the review comments, discussion or later commits of pull request #35295. Do not use content created after 2026-11-13T00:17:53+10:00.
2. Your full trace is published.

# Output

End your answer with one JSON code block, and nothing after it. Give every candidate index once:

```json
{"verdicts": [{"candidate": 0, "verdict": "confirmed", "file": "path", "line": 123, "title": "one line", "body": "the trigger, the wrong result, and the quoted line", "reason": "short"}, {"candidate": 1, "verdict": "refuted", "same_as": null, "reason": "short, with the quoted line or guard"}]}
```

````

## Turn 1

Thinking:

```
I'm checking whether the aggregate inflation is actually a defect. Each entry is capped at 4 MiB and a batch tops out at 200 entries, though readBlobs filters to the requested ids, and I still need to see whether readBlobZip inflates everything it reads.

The archive cap and the per-entry limit don't stop the aggregate from being large: 200 entries at 4 MiB each is about 800 MiB, and a compressed 64 MiB archive could plausibly hold that. Concurrent batches under the eight-permit semaphore could stack that several times over, and the synchronous inflate would block the event loop while it runs.

Still weighing whether the aggregate inflate is a real problem. Before I settle on it, I want to check the code for the per-entry handling and the old per-file path.

Checking how .NET's ZipArchive writes an empty deflated entry, since that decides whether candidate 2 is real.

Next I want to check whether .NET's ZipArchive writes empty deflated entries with zero compressed bytes, and whether Node's inflateRawSync throws on an empty buffer. The method check is the open question here: if the entry is stored, a zero size works fine, but if it's marked deflated with zero compressed size, the read would fail. I can't settle that from the code alone, so I'll test the Node behavior directly and look at the relevant files.


```

**shell** (completed)

```sh
node -e 'const z=require("zlib");try{console.log(z.inflateRawSync(Buffer.alloc(0),{maxOutputLength:4194304}).length)}catch(e){console.log("throws",e.message)};console.log(z.deflateRawSync(Buffer.alloc(0)))'; grep -n "maxDiff\|512\|MAX_DIFF\|BLOB_BATCH_FILES\|batchWidth\|full =" packages/source-control-azure-devops/src/server/AzureDevOpsPullRequestProvider.ts | head -40
```

Output:

```
throws unexpected end of file
<Buffer 03 00>
12:  MAX_DIFF_SLICE_BYTES,
13:  MAX_DIFF_SLICE_EDITS,
14:  MAX_DIFF_SLICE_FILES,
42:export const MAX_DIFF_SPAWNS = 2 * DIFF_FILE_CONCURRENCY;
53:export const BLOB_BATCH_FILES = 100;
173:  const diffSpawns = yield* Semaphore.make(MAX_DIFF_SPAWNS);
481:        let full = false;
483:        const batchWidth = () => {
491:              MAX_DIFF_SLICE_FILES - sections.length,
492:              admits(MAX_DIFF_SLICE_BYTES - bytes, bytes),
493:              admits(MAX_DIFF_SLICE_EDITS - MAX_FILE_DIFF_EDITS - edits, edits),
514:            blobsUntil = index + BLOB_BATCH_FILES;
528:          const batch = changes.slice(index, index + batchWidth());
562:              bytes >= MAX_DIFF_SLICE_BYTES ||
563:              edits + MAX_FILE_DIFF_EDITS > MAX_DIFF_SLICE_EDITS ||
564:              sections.length >= MAX_DIFF_SLICE_FILES ||
567:              full = true;

```

## Turn 2

Thinking:

```
I'm checking whether Azure might emit a deflated entry with zero compressed bytes, since standard deflate of empty input gives 2 bytes. I'm also wondering how .NET's ZipArchive writes a never-written entry with zero uncompressed size, probably as a stored entry.

I'm going over the .NET side: an entry that was never written gets stored with method 0, so the zero-byte deflate case may not come up at all. Whether Azure produces that shape is the open question, and I can't settle it from here. I'm also weighing the aggregate inflation memory, since 100 files at up to 4 MiB each comes to roughly 800 MiB, synchronous on the event loop, and I'm asking how realistic highly compressible inputs of that size are.

I'm weighing whether the aggregate inflation is a real problem: up to 200 blobs under 4 MiB each could reach about 800 MB, and decoding that into strings might push Node toward its heap limit. Inflating that much synchronously would also block the event loop for seconds on a shared server path. Large, highly compressible generated files could plausibly trigger this, so I'm treating it as a confirmed regression and leaving the other candidates as the same issue.


```

I checked all five candidates against the code. Candidates 0, 1, 3 and 4 are the same defect, and I'm confirming it. Candidate 2 is plausible: the code fails on an empty deflated entry, but whether Azure ever sends one can't be settled from the code.

**Candidates 0, 1, 3, 4: memory and blocking are capped per file and per archive, but not for the batch as a whole (confirmed)**
- **Trigger:** a PR where the first 100 changed files include large, highly compressible text files (generated lockfiles, snapshots, minified JSON). Those files carry up to 200 blob sides, each just under 4 MiB, but the archive Azure returns stays under 64 MiB.
- **Code path:** the provider asks for `changes.slice(index, blobsUntil).flatMap(blobIdsOf)` with `blobsUntil = index + BLOB_BATCH_FILES` (100). `readBlobs` only checks the compressed archive size (`if (size > BLOB_ARCHIVE_MAX_BYTES) return contents;`). Then `readBlobZip` runs `NodeZlib.inflateRawSync(data, { maxOutputLength: maxEntryBytes })` for every entry in one loop and keeps the result in `entries`. After that, `blobContent` turns every entry into a JS string.
- **Wrong result:** one Code tab request can inflate and hold close to 800 MiB, then build strings on top of that. All of it happens synchronously on the server's event loop, before the slice's file, byte and edit budgets get a chance to stop early. Concurrent requests multiply the cost. Before this PR, only up to 8 per-file reads of at most 4 MiB each were in flight.
- **Fix:** cap the total inflated bytes across the batch, or inflate lazily per file as the slice needs it.

**Candidate 2: an empty blob sent as a deflated entry with zero compressed bytes fails the whole archive (plausible)**
- **Mechanism:** I ran it locally. `inflateRawSync(Buffer.alloc(0))` throws "unexpected end of file", and the `catch { return null; }` around `const inflated = NodeZlib.inflateRawSync(...)` turns that into a null archive. `readBlobs` then fails with "Azure returned an unreadable archive", and every file in the batch falls back to two per-file `az` runs.
- **Why not confirmed:** a normal deflate of empty input is 2 bytes (`03 00`), which inflates fine. Many zip writers, including .NET's, store empty entries with the stored method instead, and that path works. It only breaks if Azure sends an empty entry as deflated with zero bytes.
- **What would confirm it:** a real Azure Blobs zip response that includes the empty blob `e69de29…`.

```json
{"verdicts": [{"candidate": 0, "verdict": "confirmed", "file": "packages/source-control-azure-devops/src/server/azureDevOpsBlobZip.ts", "line": 62, "title": "Blob batch inflates up to ~800 MiB synchronously with no aggregate bound", "body": "Trigger: a PR whose first 100 changed files include large, highly compressible text files (generated lockfiles, snapshots, minified JSON). The provider requests `changes.slice(index, blobsUntil).flatMap(blobIdsOf)` with BLOB_BATCH_FILES = 100, so up to 200 blob sides. readBlobs only checks the compressed archive size (`if (size > BLOB_ARCHIVE_MAX_BYTES) return contents;`). readBlobZip then runs `const inflated = NodeZlib.inflateRawSync(data, { maxOutputLength: maxEntryBytes });` for every entry in one synchronous loop and keeps each result. Each entry may be just under 4 MiB, so the batch can reach about 800 MiB, and blobContent then decodes all of it into strings. Wrong result: one Code tab request blocks the server event loop and can exhaust memory, all before the slice's file/byte/edit budgets (or the 512 KiB per-file diff limit) can stop early; concurrent requests multiply it. Before this PR, at most 8 per-file reads of at most 4 MiB each were in flight. Fix: cap total inflated bytes per batch, or inflate lazily as the slice consumes files.", "reason": "No aggregate bound on synchronous inflation; the 64 MiB compressed limit doesn't bound the inflated total"}, {"candidate": 1, "verdict": "confirmed", "same_as": 0, "reason": "Same defect: no aggregate bound on synchronous batch inflation"}, {"candidate": 2, "verdict": "plausible", "file": "packages/source-control-azure-devops/src/server/azureDevOpsBlobZip.ts", "line": 63, "title": "A zero-byte deflated entry fails the whole blob archive", "body": "If Azure sends an empty blob as method 8 with compressedSize 0, `NodeZlib.inflateRawSync(data, ...)` throws 'unexpected end of file' (checked locally) and `catch { return null; }` makes the whole archive unreadable. readBlobs then fails and all files in the batch fall back to per-file reads. A normal deflate of empty input is 2 bytes (03 00), which inflates fine, and many zip writers store empty entries with the stored method, which also works. What would confirm it: a real Azure Blobs zip response that includes the empty blob e69de29….", "reason": "The failure is real in the code, but whether Azure sends empty entries this way can't be settled from the code"}, {"candidate": 3, "verdict": "confirmed", "same_as": 0, "reason": "Same defect as 0"}, {"candidate": 4, "verdict": "confirmed", "same_as": 0, "reason": "Same defect as 0"}]}
```
