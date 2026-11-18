# Session 8: merge

Model: anthropic/claude-opus-5-5 (high). Time: 0.7 min. Tokens: 10 input, 6480 cached, 4445 output.

## Prompt

````markdown
You prepare the final review of pull request #36343 in pingdotgg/t3code ("fix(server): turn diffs follow branch switches"). Several verifiers each checked a few candidates and confirmed the findings below. Because they worked separately, one defect can appear more than once, and one finding can describe more than one defect.

# Repository

The working directory is pingdotgg/t3code at commit 2e798e565ccda1e3f5e4f6a77cbaed4cb1ac7441, the head of this pull request. The branch `main` is at 9efd960925f0899c0a6d045d128557c5d82818e8. The changes under review are `git diff main...HEAD`, shown under "Diff" below. You can read any file and use `rg`. Do not edit files.

# Diff

```diff
diff --git a/apps/server/src/checkpointing/CheckpointStore.test.ts b/apps/server/src/checkpointing/CheckpointStore.test.ts
index 62c764b53..235052e6b 100644
--- a/apps/server/src/checkpointing/CheckpointStore.test.ts
+++ b/apps/server/src/checkpointing/CheckpointStore.test.ts
@@ -546,6 +546,72 @@ it.layer(layerTest)("CheckpointStore.layer", (it) => {
       }),
     );
 
+    it.effect.each([{ committed: "before the turn" }, { committed: "during the turn" }])(
+      "starts a turn that switched branches from the branch it landed on (committed $committed)",
+      ({ committed }) =>
+        Effect.gen(function* () {
+          const tmp = yield* makeTmpDir();
+          yield* initRepoWithCommit(tmp);
+          const checkpointStore = yield* CheckpointStore.CheckpointStore;
+          const threadId = ThreadId.make("checkpoint-branch-switch");
+          const [first, second, third] = [0, 1, 2].map((turn) =>
+            checkpointRefForThreadTurn(threadId, turn),
+          ) as [CheckpointRef, CheckpointRef, CheckpointRef];
+          const changedSince = (fromCheckpointRef: CheckpointRef, toCheckpointRef: CheckpointRef) =>
+            Effect.gen(function* () {
+              const refs = { cwd: tmp, fromCheckpointRef, toCheckpointRef };
+              return {
+                patch: yield* checkpointStore.diffCheckpoints({ ...refs, ignoreWhitespace: false }),
+                authored: yield* checkpointStore.listAuthoredPaths(refs),
+              };
+            });
+          const commitOnA = git(tmp, ["commit", "-am", "work on a"]);
+
+          yield* git(tmp, ["branch", "b"]);
+          yield* git(tmp, ["checkout", "-b", "a"]);
+          yield* writeTextFile(NodePath.join(tmp, "a.txt"), "a\n");
+          yield* writeTextFile(NodePath.join(tmp, "README.md"), "# on a\n");
+          yield* git(tmp, ["add", "."]);
+          if (committed === "before the turn") yield* commitOnA;
+          yield* checkpointStore.captureCheckpoint({ cwd: tmp, checkpointRef: first });
+
+          if (committed === "during the turn") yield* commitOnA;
+          yield* git(tmp, ["checkout", "b"]);
+          yield* writeTextFile(NodePath.join(tmp, "README.md"), "# on b\n");
+          yield* writeTextFile(NodePath.join(tmp, "b.txt"), "b\n");
+          yield* checkpointStore.captureCheckpoint({
+            cwd: tmp,
+            checkpointRef: second,
+            previousCheckpointRef: first,
+          });
+
+          const switched = yield* changedSince(first, second);
+          expect(switched.patch).not.toContain("a.txt");
+          expect(switched.patch).toContain("-# test\n+# on b\n");
+          expect(switched.patch).toContain("b/b.txt");
+          expect(switched.authored).toBeNull();
+
+          // A reset also moves HEAD off a commit, and what it removed is the turn's doing.
+          yield* git(tmp, ["add", "."]);
+          yield* git(tmp, ["commit", "-m", "work on b"]);
+          yield* checkpointStore.captureCheckpoint({
+            cwd: tmp,
+            checkpointRef: second,
+            previousCheckpointRef: first,
+          });
+          yield* git(tmp, ["reset", "--hard", "HEAD~1"]);
+          yield* checkpointStore.captureCheckpoint({
+            cwd: tmp,
+            checkpointRef: third,
+            previousCheckpointRef: second,
+          });
+
+          const reset = yield* changedSince(second, third);
+          expect(reset.patch).toContain("--- a/b.txt\n+++ /dev/null");
+          expect(reset.authored).toEqual(new Set(["README.md", "b.txt"]));
+        }),
+    );
+
     it.effect("keeps paths from signed commits under log.showSignature", () =>
       Effect.gen(function* () {
         const tmp = yield* makeTmpDir();
diff --git a/apps/server/src/checkpointing/CheckpointStore.ts b/apps/server/src/checkpointing/CheckpointStore.ts
index e5d300656..8eadf2b53 100644
--- a/apps/server/src/checkpointing/CheckpointStore.ts
+++ b/apps/server/src/checkpointing/CheckpointStore.ts
@@ -10,6 +10,8 @@ import * as VcsDriverRegistry from "../vcs/VcsDriverRegistry.ts";
 export interface CaptureCheckpointInput {
   readonly cwd: string;
   readonly checkpointRef: CheckpointRef;
+  /** The checkpoint this one follows, so a turn that switched branches starts where it landed. */
+  readonly previousCheckpointRef?: CheckpointRef;
 }
 
 export interface RestoreCheckpointInput {
diff --git a/apps/server/src/orchestration-v2/CheckpointService.ts b/apps/server/src/orchestration-v2/CheckpointService.ts
index c37b206f3..3e0fbe95e 100644
--- a/apps/server/src/orchestration-v2/CheckpointService.ts
+++ b/apps/server/src/orchestration-v2/CheckpointService.ts
@@ -410,6 +410,7 @@ export const layer: Layer.Layer<
             .captureCheckpoint({
               cwd: input.scope.cwd,
               checkpointRef,
+              ...(input.ordinalWithinScope > 0 ? { previousCheckpointRef } : {}),
             })
             .pipe(
               Effect.as("ready" as const),
diff --git a/apps/server/src/vcs/GitVcsDriver.test.ts b/apps/server/src/vcs/GitVcsDriver.test.ts
index 89580e093..7c48936aa 100644
--- a/apps/server/src/vcs/GitVcsDriver.test.ts
+++ b/apps/server/src/vcs/GitVcsDriver.test.ts
@@ -861,6 +861,63 @@ it.effect.each([1_700_000_000, 1_700_000_000.9999])(
     }).pipe(Effect.scoped, Effect.provide(layerGitContract)),
 );
 
+it.effect("a branch switch landing after the snapshot belongs to the next checkpoint", () =>
+  Effect.gen(function* () {
+    const fileSystem = yield* FileSystem.FileSystem;
+    const path = yield* Path.Path;
+    const liveProcess = yield* VcsProcess.VcsProcess;
+    const driver = yield* GitVcsDriver.makeVcsDriverShape();
+    const cwd = yield* fileSystem.makeTempDirectoryScoped({ prefix: "t3-checkpoint-switch-race-" });
+    const git = (args: ReadonlyArray<string>) =>
+      driver.execute({ operation: "checkpoint-test", cwd, args });
+    yield* git(["init"]);
+    yield* git(["config", "user.name", "Test"]);
+    yield* git(["config", "user.email", "test@test.com"]);
+    yield* fileSystem.writeFileString(path.join(cwd, "f.txt"), "A\n");
+    yield* git(["add", "."]);
+    yield* git(["commit", "-m", "a"]);
+    yield* git(["checkout", "-b", "b"]);
+    yield* fileSystem.writeFileString(path.join(cwd, "f.txt"), "B\n");
+    yield* git(["commit", "-am", "b"]);
+    yield* git(["checkout", "-"]);
+    const [first, second, third] = ["1", "2", "3"].map((turn) =>
+      CheckpointRef.make(`refs/t3/checkpoints/switch-race/${turn}`),
+    ) as [CheckpointRef, CheckpointRef, CheckpointRef];
+    const racedDriver = yield* GitVcsDriver.makeVcsDriverShape().pipe(
+      Effect.provideService(VcsProcess.VcsProcess, {
+        run: Effect.fn(function* (input: VcsProcess.VcsProcessInput) {
+          const result = yield* liveProcess.run(input);
+          if (input.args.includes("write-tree")) yield* git(["checkout", "b"]).pipe(Effect.orDie);
+          return result;
+        }),
+      }),
+    );
+    const changedSince = (fromCheckpointRef: CheckpointRef, toCheckpointRef: CheckpointRef) =>
+      Effect.gen(function* () {
+        const refs = { cwd, fromCheckpointRef, toCheckpointRef };
+        return {
+          patch: yield* driver.checkpoints.diffCheckpoints({ ...refs, ignoreWhitespace: false }),
+          authored: yield* driver.checkpoints.listAuthoredPaths(refs),
+        };
+      });
+
+    yield* driver.checkpoints.captureCheckpoint({ cwd, checkpointRef: first });
+    yield* racedDriver.checkpoints.captureCheckpoint({
+      cwd,
+      checkpointRef: second,
+      previousCheckpointRef: first,
+    });
+    yield* driver.checkpoints.captureCheckpoint({
+      cwd,
+      checkpointRef: third,
+      previousCheckpointRef: second,
+    });
+
+    assert.deepEqual(yield* changedSince(first, second), { patch: "", authored: null });
+    assert.deepEqual(yield* changedSince(second, third), { patch: "", authored: null });
+  }).pipe(Effect.scoped, Effect.provide(layerGitContract)),
+);
+
 it.effect("checkpoint capture preserves racy edits made after resetting the index", () =>
   Effect.gen(function* () {
     const fileSystem = yield* FileSystem.FileSystem;
@@ -1051,6 +1108,7 @@ it.effect.each(["committed", "unborn"] as const)(
 
       assert.deepStrictEqual(commands, [
         "rev-parse",
+        ...(head === "committed" ? ["log"] : []),
         "config",
         ...(head === "committed" ? ["read-tree", "ls-files"] : []),
         "add",
diff --git a/apps/server/src/vcs/GitVcsDriver.ts b/apps/server/src/vcs/GitVcsDriver.ts
index ff0eac7c0..5018bfa3d 100644
--- a/apps/server/src/vcs/GitVcsDriver.ts
+++ b/apps/server/src/vcs/GitVcsDriver.ts
@@ -585,6 +585,10 @@ const gitCommand = Effect.fn("GitVcsDriver.gitCommand")(
     }),
 );
 
+const HEAD_MOVES_SCAN_LIMIT = 512;
+const HEAD_MARK_TRAILER = "T3-Head-Moved-At";
+const HEAD_MARK_TRAILER_PATTERN = new RegExp(`^${HEAD_MARK_TRAILER}: (\\d+) (\\d+)$`, "m");
+
 export const makeVcsDriverShape = Effect.fn("makeGitVcsDriverShape")(function* () {
   const fileSystem = yield* FileSystem.FileSystem;
   const path = yield* Path.Path;
@@ -922,13 +926,14 @@ export const makeVcsDriverShape = Effect.fn("makeGitVcsDriverShape")(function* (
     const headExists = result.exitCode === 0;
     const headChecked = headExists || result.exitCode === 1;
     const lines = result.stdout.split("\n");
-    const [gitCommonDir = "", indexPath = "", prefix = ""] = lines;
+    const [gitCommonDir = "", indexPath = "", prefix = "", head = ""] = lines;
     if (headChecked && lines.length === (headExists ? 5 : 4) && lines.at(-1) === "") {
       return {
         gitCommonDir: gitCommonDir.trim(),
         indexPath: indexPath.trim(),
         prefix,
         headExists,
+        head: headExists ? head : undefined,
       };
     }
     // Git before 2.31 echoes --path-format, and a path containing a newline spans lines.
@@ -944,6 +949,7 @@ export const makeVcsDriverShape = Effect.fn("makeGitVcsDriverShape")(function* (
       indexPath: undefined,
       prefix: prefixResult.stdout.replace(/\n$/, ""),
       headExists: headChecked ? headExists : yield* hasHeadCommit(cwd),
+      head: undefined,
     };
   });
 
@@ -965,6 +971,64 @@ export const makeVcsDriverShape = Effect.fn("makeGitVcsDriverShape")(function* (
   // core.longpaths is disabled in the user's Git configuration.
   const longPaths = hostPlatform === "win32" ? ["-c", "core.longpaths=true"] : [];
 
+  // Newest first: the commit each HEAD move landed on, when, and Git's reason for it.
+  const readHeadMoves = (cwd: string) =>
+    execute({
+      operation: VcsProcess.CHECKPOINT_CAPTURE_OPERATION,
+      cwd,
+      args: [
+        "-c",
+        "log.showSignature=false",
+        "log",
+        "--walk-reflogs",
+        "-n",
+        String(HEAD_MOVES_SCAN_LIMIT),
+        "--date=unix",
+        "--format=%H %gd %gs",
+        "HEAD",
+        "--",
+      ],
+      allowNonZeroExit: true,
+    }).pipe(
+      Effect.map((result) =>
+        result.exitCode !== 0
+          ? []
+          : result.stdout.split("\n").flatMap((line) => {
+              const [, to, at, reason] = /^([0-9a-f]+) HEAD@\{(\d+)\} (.*)$/.exec(line) ?? [];
+              return to === undefined || at === undefined || reason === undefined
+                ? []
+                : [{ to, at, reason }];
+            }),
+      ),
+      Effect.orElseSucceed(() => []),
+    );
+
+  // A checkpoint taken after a branch switch has a second parent: the checkpoint before it with
+  // the switch applied, which is where that turn started. Other ranges start at `from` itself.
+  const resolveTurnStart = (input: VcsDriver.VcsListAuthoredPathsInput) =>
+    execute({
+      operation: "GitVcsDriver.checkpoints.resolveTurnStart",
+      cwd: input.cwd,
+      args: [
+        "-c",
+        "log.showSignature=false",
+        "log",
+        "--no-walk=unsorted",
+        "--format=%H %P",
+        `${input.fromCheckpointRef}^{commit}`,
+        `${input.toCheckpointRef}^2`,
+      ],
+      allowNonZeroExit: true,
+    }).pipe(
+      Effect.map((result): string => {
+        const [fromLine = "", startLine = ""] = result.stdout.trimEnd().split("\n");
+        const [start = "", , startedFrom] = startLine.split(" ");
+        return result.exitCode === 0 && startedFrom === fromLine.split(" ")[0]
+          ? start
+          : input.fromCheckpointRef;
+      }),
+    );
+
   const checkpoints: VcsDriver.VcsCheckpointOps = {
     captureCheckpoint: Effect.fn("GitVcsDriver.checkpoints.captureCheckpoint")(function* (input) {
       const operation = VcsProcess.CHECKPOINT_CAPTURE_OPERATION;
@@ -979,9 +1043,18 @@ export const makeVcsDriverShape = Effect.fn("makeGitVcsDriverShape")(function* (
         "-c",
         "splitIndex.sharedIndexExpire=never",
       ];
-      const { gitCommonDir, indexPath, prefix, headExists } = yield* resolveCaptureRepository(
+      const { gitCommonDir, indexPath, prefix, headExists, head } = yield* resolveCaptureRepository(
         input.cwd,
       );
+      // Read before the snapshot and pinned to the same HEAD: a switch that lands while files are
+      // being staged then belongs to the next checkpoint instead of being applied to this one.
+      const headMoves = head === undefined ? [] : yield* readHeadMoves(input.cwd);
+      const lastMove = headMoves.at(0);
+      // Moves share a second, so the mark also counts how many of that second it has seen.
+      const headMark =
+        lastMove !== undefined && lastMove.to === head
+          ? `${lastMove.at} ${headMoves.filter((move) => move.at === lastMove.at).length}`
+          : undefined;
       const indexId = yield* random.uuidV4();
       const tempIndexPath = path.join(gitCommonDir, `t3-checkpoint-index-${indexId}`);
       const hostEnv = yield* HostProcess.Environment;
@@ -1331,8 +1404,137 @@ export const makeVcsDriverShape = Effect.fn("makeGitVcsDriverShape")(function* (
           });
         }
 
-        const message = `t3 checkpoint ref=${input.checkpointRef}`;
-        // HEAD is the parent so listAuthoredPaths can see how HEAD moved between checkpoints.
+        // Switching branches rewrites files the turn never wrote, and only HEAD's reflog tells a
+        // switch from a reset. The trailer marks where that reflog stood for the next checkpoint.
+        const turnStart =
+          headMark === undefined || input.previousCheckpointRef === undefined
+            ? null
+            : yield* Effect.gen(function* () {
+                const previous = yield* execute({
+                  operation,
+                  cwd: input.cwd,
+                  args: [
+                    "-c",
+                    "log.showSignature=false",
+                    "log",
+                    "--no-walk",
+                    "--format=%H %T %ct %P%n%B",
+                    `${input.previousCheckpointRef}^{commit}`,
+                  ],
+                  allowNonZeroExit: true,
+                });
+                if (previous.exitCode !== 0) return null;
+                const [commit = "", tree = "", capturedAt = "", previousHead = ""] = previous.stdout
+                  .slice(0, previous.stdout.indexOf("\n"))
+                  .split(" ");
+                const [, markedAt, markedCount] =
+                  HEAD_MARK_TRAILER_PATTERN.exec(previous.stdout) ?? [];
+                const oldestMarked = headMoves.findLastIndex((move) => move.at === markedAt);
+                // -1 when the scan ended inside the marked second, so the count cannot be placed.
+                const since =
+                  oldestMarked === HEAD_MOVES_SCAN_LIMIT - 1
+                    ? -1
+                    : oldestMarked - Number(markedCount) + 1;
+                if (headMoves[since]?.to !== previousHead) return null;
+                const switches = headMoves
+                  .slice(0, since)
+                  .map((move, index) => ({ ...move, from: headMoves[index + 1]!.to }))
+                  .filter(
+                    (move) =>
+                      move.reason.startsWith("checkout: moving from ") && move.from !== move.to,
+                  )
+                  .toReversed();
+                const landedOn = switches.at(-1)?.to;
+                if (landedOn === undefined) return null;
+
+                yield* execute({
+                  operation,
+                  cwd: input.cwd,
+                  args: [...indexConfig, "-c", "index.sparse=false", "read-tree", tree],
+                  env: commitEnv,
+                });
+                for (const { from, to } of switches) {
+                  const changes = yield* execute({
+                    operation,
+                    cwd: input.cwd,
+                    args: [
+                      "-c",
+                      "core.quotePath=true",
+                      "diff-tree",
+                      "-r",
+                      "--no-renames",
+                      from,
+                      to,
+                    ],
+                    maxOutputBytes: VcsDriver.CHECKPOINT_DIFF_MAX_OUTPUT_BYTES,
+                    outputMode: "error",
+                  });
+                  // A switch succeeds only where the files it replaces were unmodified, so each
+                  // changed path takes the destination's version. Mode 000000 drops the path.
+                  const entries = changes.stdout
+                    .split("\n")
+                    // A switch leaves a submodule's own checkout where it was.
+                    .filter((line) => line !== "" && !/^:(?:160000 |[0-7]{6} 160000 )/.test(line))
+                    .map((line) =>
+                      line.replace(
+                        /^:[0-7]{6} ([0-7]{6}) [0-9a-f]+ ([0-9a-f]+) [A-Z]\t/,
+                        "$1 $2\t",
+                      ),
+                    );
+                  if (entries.length === 0) continue;
+                  yield* execute({
+                    operation,
+                    cwd: input.cwd,
+                    args: [
+                      ...indexConfig,
+                      "-c",
+                      "index.sparse=false",
+                      "update-index",
+                      "--index-info",
+                    ],
+                    stdin: `${entries.join("\n")}\n`,
+                    env: commitEnv,
+                  });
+                }
+                const startTree = (yield* execute({
+                  operation,
+                  cwd: input.cwd,
+                  args: [...indexConfig, ...durableWrite, "write-tree"],
+                  env: commitEnv,
+                })).stdout.trim();
+                if (startTree === "" || startTree === tree) return null;
+                const startCommit = yield* execute({
+                  operation,
+                  cwd: input.cwd,
+                  args: [
+                    ...durableWrite,
+                    "commit-tree",
+                    startTree,
+                    "-p",
+                    landedOn,
+                    "-p",
+                    commit,
+                    "-m",
+                    `t3 checkpoint turn start ref=${input.checkpointRef}`,
+                  ],
+                  // listAuthoredPaths reads commits newer than the start as the turn's own.
+                  env: { ...commitEnv, GIT_COMMITTER_DATE: `${capturedAt} +0000` },
+                });
+                return startCommit.stdout.trim() || null;
+              }).pipe(
+                Effect.catch((cause) =>
+                  Effect.logWarning("checkpoint branch switch turn start failed", {
+                    cwd: input.cwd,
+                    checkpointRef: input.checkpointRef,
+                    cause: String(cause),
+                  }).pipe(Effect.as(null)),
+                ),
+              );
+
+        const message = `t3 checkpoint ref=${input.checkpointRef}${
+          headMark === undefined ? "" : `\n\n${HEAD_MARK_TRAILER}: ${headMark}`
+        }`;
+        // HEAD is the first parent so listAuthoredPaths can see how HEAD moved between checkpoints.
         const commitTreeResult = yield* execute({
           operation,
           cwd: input.cwd,
@@ -1340,7 +1542,8 @@ export const makeVcsDriverShape = Effect.fn("makeGitVcsDriverShape")(function* (
             ...durableWrite,
             "commit-tree",
             treeOid,
-            ...(headExists ? ["-p", "HEAD"] : []),
+            ...(headExists ? ["-p", head ?? "HEAD"] : []),
+            ...(turnStart === null ? [] : ["-p", turnStart]),
             "-m",
             message,
           ],
@@ -1501,15 +1704,13 @@ export const makeVcsDriverShape = Effect.fn("makeGitVcsDriverShape")(function* (
         "checkpoint.fallback_from_to_head": input.fallbackFromToHead,
       });
 
-      let fromRevision: string = input.fromCheckpointRef;
+      let fromRevision = yield* resolveTurnStart(input);
       if (input.fallbackFromToHead === true) {
         const resolvedFromCommit = yield* resolveCheckpointCommit(
           input.cwd,
           input.fromCheckpointRef,
         );
-        if (resolvedFromCommit) {
-          fromRevision = resolvedFromCommit;
-        } else {
+        if (!resolvedFromCommit) {
           const headCommit = yield* resolveHeadCommit(input.cwd);
           if (!headCommit) {
             return yield* new VcsProcessExitError({
@@ -1568,20 +1769,21 @@ export const makeVcsDriverShape = Effect.fn("makeGitVcsDriverShape")(function* (
 
     listAuthoredPaths: Effect.fn("GitVcsDriver.checkpoints.listAuthoredPaths")(function* (input) {
       const operation = "GitVcsDriver.checkpoints.listAuthoredPaths";
+      const turnStart = yield* resolveTurnStart(input);
       const heads = yield* execute({
         operation,
         cwd: input.cwd,
         args: [
           "log",
           "--no-walk=unsorted",
-          "--format=%P %ct",
-          `${input.fromCheckpointRef}^{commit}`,
+          "--format=%ct %P",
+          `${turnStart}^{commit}`,
           `${input.toCheckpointRef}^{commit}`,
         ],
       });
       const [fromLine = "", toLine = ""] = heads.stdout.trimEnd().split("\n");
-      const [startHead = "", capturedAt = ""] = fromLine.split(" ");
-      const [endHead = ""] = toLine.split(" ");
+      const [capturedAt = "", startHead = ""] = fromLine.split(" ");
+      const [, endHead = ""] = toLine.split(" ");
       if (startHead === "" || endHead === "" || startHead === endHead) {
         return null;
       }
@@ -1608,7 +1810,7 @@ export const makeVcsDriverShape = Effect.fn("makeGitVcsDriverShape")(function* (
       // Remerge diffs retain merge conflict fixes while excluding clean upstream changes.
       const pathLists = yield* Effect.all(
         [
-          listPaths(["diff", startHead, `${input.fromCheckpointRef}^{commit}`]),
+          listPaths(["diff", startHead, `${turnStart}^{commit}`]),
           listPaths(["diff", endHead, `${input.toCheckpointRef}^{commit}`]),
           listPaths(["log", "--format=", "--diff-merges=remerge", `${endHead}..${startHead}`]),
           listPaths([
diff --git a/apps/server/src/vcs/VcsDriver.ts b/apps/server/src/vcs/VcsDriver.ts
index b382922c5..383db4302 100644
--- a/apps/server/src/vcs/VcsDriver.ts
+++ b/apps/server/src/vcs/VcsDriver.ts
@@ -14,6 +14,8 @@ import * as VcsProcess from "./VcsProcess.ts";
 export interface VcsCaptureCheckpointInput {
   readonly cwd: string;
   readonly checkpointRef: CheckpointRef;
+  /** The checkpoint this one follows, so a turn that switched branches starts where it landed. */
+  readonly previousCheckpointRef?: CheckpointRef;
 }
 
 export interface VcsRestoreCheckpointInput {
```

# Confirmed findings

[0] apps/server/src/vcs/GitVcsDriver.ts:1011 resolveTurnStart git operation label is not in the gitMetricOperations allowlist
resolveTurnStart runs `execute({ operation: "GitVcsDriver.checkpoints.resolveTurnStart", ... })` on every diffCheckpoints and listAuthoredPaths call. VcsProcess.ts records metrics with `operation: gitMetricOperations.has(input.operation) ? input.operation : "other"`. Every other checkpoint operation (diffCheckpoints, listAuthoredPaths, resolveCheckpointCommit, and so on) is in that set, but this one was not added. The extra git log the PR adds to the diff path is therefore counted under "other" and cannot be monitored separately. Fix: add the label to gitMetricOperations.

[1] apps/server/src/vcs/GitVcsDriver.ts:1432 Mark position assumes entries from the same second are contiguous in the reflog
`const oldestMarked = headMoves.findLastIndex((move) => move.at === markedAt); const since = ... oldestMarked - Number(markedCount) + 1;` only finds the right entry if every reflog entry with markedAt sits in one contiguous run. If the wall clock steps backwards between Git operations, entries from the same second can be split up, and `since` points at the wrong entry. The guard `if (headMoves[since]?.to !== previousHead) return null;` rejects most bad positions but not those whose OID repeats. Confirming it needs a reflog with non-monotonic timestamps, which depends on the system clock.

[2] apps/server/src/vcs/GitVcsDriver.ts:1439 Turn's own commits are hidden from its diff when it switches away and back
Trigger: the previous checkpoint is on main at M. The turn runs `git checkout -b feature`, edits README.md, commits F, then runs `git checkout main` and `git checkout feature`. The replay keeps every entry with `move.reason.startsWith("checkout: moving from ") && move.from !== move.to`, so switches = [F->M, M->F]. It applies both to the previous tree with `update-index --index-info`, so README takes F's content. `landedOn = switches.at(-1)?.to` = F, and the start commit is created with `-p landedOn`. In listAuthoredPaths, startHead = F = endHead, so `startHead === endHead` returns null. diffCheckpoints compares the start tree, which already contains the README edit, with the captured tree, which is identical. Result: the turn's README change disappears from the diff and authored paths, while main reports it. Switches whose source or destination is a commit the turn made after the mark should not be replayed.

[3] apps/server/src/vcs/GitVcsDriver.ts:1469 Forced checkout hides the uncommitted edits it discarded
Trigger: the previous checkpoint has an uncommitted edit to X, and X differs between branches a and b. The turn runs `git checkout -f b` or `git switch --discard-changes b`. Both write the reflog reason `checkout: moving from a to b`, so the filter keeps it. The replay rests on the comment `A switch succeeds only where the files it replaces were unmodified, so each changed path takes the destination's version`. It writes b's X into the turn-start tree, and the captured tree also has b's X. The diff therefore shows nothing for X, even though the turn destroyed the previous edit; before the PR the diff showed the edit being lost.

[4] apps/server/src/vcs/GitVcsDriver.ts:1472 Turn-start replay hides uncommitted edits the turn discarded before a plain checkout
Trigger: the previous checkpoint has an uncommitted edit to p, and p differs between branches A and B. The turn runs `git restore p`, `git stash` or `git reset --hard`, then a plain `git checkout B`. Only reflog entries starting with `checkout: moving from ` are replayed (`move.reason.startsWith("checkout: moving from ") && move.from !== move.to`). The replay then copies B's version of every path in `diff-tree A B` onto the previous checkpoint tree, based on the assumption `// A switch succeeds only where the files it replaces were unmodified, so each changed path takes the destination's version.` That assumption holds against the worktree at checkout time, not against the previous checkpoint. So the turn start has p = B's version, the new checkpoint has p = B's version, and the turn diff shows nothing for p. The edit that was destroyed by the turn is hidden. If p were the same on both branches, the discard would still show (start p = edited, end p = original). The result is inconsistent and contradicts the PR's own rule that 'what it removed is the turn's doing'. Before this PR, the edit's removal was visible.

[5] apps/server/src/vcs/GitVcsDriver.ts:1477 Gitlink filter makes a switch over an uninitialized submodule look authored
Trigger: a submodule that is not initialized (empty directory) whose gitlink differs between branches A and B, and a turn that runs `git checkout B`. Capture does `read-tree HEAD` and then `add -A`. An uninitialized gitlink compares as unchanged, so the new checkpoint stores B's gitlink. The replay drops that path through `.filter((line) => line !== "" && !/^:(?:160000 |[0-7]{6} 160000 )/.test(line))`, so the turn start keeps A's gitlink. The start commit's first parent is `landedOn` (= B, the same as the checkpoint's HEAD parent), so `listAuthoredPaths` returns null and nothing filters the path out as an import. The turn diff then reports the submodule as changed by the turn even though the turn edited nothing. The exclusion is only right for an initialized submodule, whose checkout stays where it was.

[6] apps/server/src/vcs/GitVcsDriver.ts:1477 Gitlink filter also drops file↔submodule transitions
Trigger: path p is a regular file on branch A and a submodule on branch B (or the reverse), and the turn runs `git checkout B`. The regex `/^:(?:160000 |[0-7]{6} 160000 )/` matches when either side's mode is 160000, so the whole change is skipped and the turn start keeps A's entry (the file, or the gitlink). After a plain checkout the new submodule is uninitialized, so capture stores B's entry. The turn diff reports the file deleted and the submodule added (or the reverse) as the turn's work, and since `listAuthoredPaths` returns null, nothing filters it out. The reason for keeping the submodule checkout in place only applies to gitlink→gitlink changes. The fix is to narrow the filter to lines where both modes are 160000.

# Task

Produce the review with exactly one finding per distinct defect. A defect is one root cause: one code change fixes it. The author reads every finding, so the same root cause must not appear twice.

- Findings with the same root cause become one finding, even when they describe different triggers, symptoms, files or lines. Read the code to decide: when one change fixes both, merge them. Keep the location where the fix belongs, and list each symptom and the other locations in the body.
- A finding that describes several defects with different fixes becomes one finding per defect.
- Keep every defect. Do not drop a finding because it looks minor or because you doubt it; the verifiers already decided that. Do not add defects that are not in the list.

# Rules

1. The evaluation is frozen at 2026-11-13T19:55:34+00:00. Do not read the review comments, discussion or later commits of pull request #36343. Do not use content created after 2026-11-13T19:55:34+00:00.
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
I'm deciding which findings to merge and which to keep separate. The metrics allowlist and the mark position contiguity are each standalone issues. The replay of switches that involve commits made after the mark is also its own problem, with its own fix. The forced checkout that hides discarded edits looks like a different root cause again, tied to applying the destination's version to the previous checkpoint tree instead of the worktree.

I'm checking whether the forced-checkout finding and the discard-before-checkout finding share a root cause. Both come from replaying the destination's version onto paths in the previous tree even when an uncommitted edit there was lost. Restricting the replay to paths that still match the source branch would keep those edits, and that one fix covers both, so I'll merge them.

I'm weighing whether the uninitialized-submodule finding and the file-to-submodule transition finding can share one fix. Narrowing the gitlink filter to both-160000 only addresses the second, so I'll keep them separate. I also want to check the line numbers for the metrics allowlist finding, probably in VcsProcess.ts.


```

**grep** (completed)

```json
{
  "pattern": "gitMetricOperations|resolveTurnStart\"|A switch succeeds only|160000|findLastIndex|checkout: moving from",
  "path": "apps/server/src/vcs"
}
```

Output:

```
Found 12 matches
/work/apps/server/src/vcs/gitIndexStat.ts:
  Line 28: const MODE_GITLINK = 0o160000;


/work/apps/server/src/vcs/worktreeRemoval.ts:
  Line 130:       if (!entry.startsWith("160000 ")) continue;


/work/apps/server/src/vcs/GitVcsDriver.ts:
  Line 1010:       operation: "GitVcsDriver.checkpoints.resolveTurnStart",

  Line 1198:               if (flagged.some((entry) => entry.startsWith("160000 "))) return false;

  Line 1432:                 const oldestMarked = headMoves.findLastIndex((move) => move.at === markedAt);

  Line 1444:                       move.reason.startsWith("checkout: moving from ") && move.from !== move.to,

  Line 1472:                   // A switch succeeds only where the files it replaces were unmodified, so each

  Line 1477:                     .filter((line) => line !== "" && !/^:(?:160000 |[0-7]{6} 160000 )/.test(line))


/work/apps/server/src/vcs/GitVcsDriver.test.ts:
  Line 212:       `160000 commit ${nestedHead}\tcommitted\n`,


/work/apps/server/src/vcs/VcsProcess.ts:
  Line 78: const gitMetricOperations = new Set([

  Line 291:               operation: gitMetricOperations.has(input.operation) ? input.operation : "other",


/work/apps/server/src/vcs/GitVcsDriverCore.test.ts:
  Line 5784:         yield* git(cwd, ["update-index", "--add", "--cacheinfo", `160000,${gitlink},missing`]);

```

## Turn 2

Thinking:

```
I'm deciding which of these points should be merged. Items 0, 1 and 2 each stand alone, with item 2's fix being to stop replaying switches that touch commits made during the turn. Items 3 and 4 share a cause: I assumed replaying the destination version onto the previous checkpoint tree was safe because the files hadn't changed, and I'm working out where that assumption breaks down.

I'm folding items 3 and 4 into one merge, since both come from replaying the destination version onto the previous checkpoint tree without confirming that the previous entry matched the source. Items 5 and 6 sit on the same filter line, but the fix for 5 needs an initialization check that narrowing to mode 160000 wouldn't provide, so I'm leaning toward keeping them separate.

I'm keeping items 5 and 6 separate, since 6 only needs the filter narrowed while 5 needs an initialization check. For the metric fix, the code belongs in VcsProcess.ts at line 78, but I'll anchor the comment to GitVcsDriver.ts line 1010 since that's the part of the diff it can attach to.


```

I read the relevant code and ended up with six distinct defects from the seven findings.

- **Merged:** findings 3 and 4 have the same root cause. The branch-switch replay copies the destination branch's version of every changed path onto the previous checkpoint's tree, assuming the file still held the source branch's content. That assumption fails when the turn discarded an uncommitted edit first, whether through a forced checkout or a `git restore`, `git stash` or `git reset --hard` before a plain checkout. One fix covers both: only take the destination's version where the previous tree matches the source branch.
- **Kept separate:** findings 5 and 6 point at the same submodule filter line, but they need different fixes. Finding 6 is fixed by narrowing the regex to lines where both sides are submodules. That does not fix finding 5, which is a submodule-to-submodule change where the submodule was never initialized; that one needs a check on whether the submodule is initialized.
- **Unchanged:** findings 0, 1 and 2 each stand alone with their own fix. For finding 0, the fix belongs in `apps/server/src/vcs/VcsProcess.ts:78`, but the finding stays on the changed line in `GitVcsDriver.ts` that uses the label.

```json
{"findings": [{"file": "apps/server/src/vcs/GitVcsDriver.ts", "line": 1010, "title": "resolveTurnStart operation label is missing from the gitMetricOperations allowlist", "body": "resolveTurnStart runs `execute({ operation: \"GitVcsDriver.checkpoints.resolveTurnStart\", ... })` on every diffCheckpoints and listAuthoredPaths call. VcsProcess.ts:291 records metrics with `operation: gitMetricOperations.has(input.operation) ? input.operation : \"other\"`. The other checkpoint operations (diffCheckpoints, listAuthoredPaths, resolveCheckpointCommit, and so on) are in the set at apps/server/src/vcs/VcsProcess.ts:78, but this label was not added. The extra `git log` this PR adds to the diff path is therefore counted under \"other\" and cannot be monitored on its own. Fix: add the label to gitMetricOperations.", "sources": [0]}, {"file": "apps/server/src/vcs/GitVcsDriver.ts", "line": 1432, "title": "Mark position assumes all reflog entries from one second sit together", "body": "`const oldestMarked = headMoves.findLastIndex((move) => move.at === markedAt);` followed by `since = oldestMarked - Number(markedCount) + 1` finds the marked entry only if every reflog entry stamped with `markedAt` forms one unbroken run. If the system clock steps backwards between Git operations, entries from the same second can be split apart, and `since` then points at the wrong reflog entry. The guard `if (headMoves[since]?.to !== previousHead) return null;` rejects most wrong positions, but not one whose commit OID happens to match, for example when HEAD returned to the same commit. The replay then starts from the wrong point. This only happens when the reflog timestamps are out of order.", "sources": [1]}, {"file": "apps/server/src/vcs/GitVcsDriver.ts", "line": 1444, "title": "A turn's own commits disappear from its diff when it switches away and back", "body": "Trigger: the previous checkpoint is on main at M. The turn runs `git checkout -b feature`, edits README.md, commits F, then runs `git checkout main` and `git checkout feature`. The filter `move.reason.startsWith(\"checkout: moving from \") && move.from !== move.to` keeps every switch, so switches = [F->M, M->F]. Replaying both onto the previous tree gives README F's content, and `landedOn = switches.at(-1)?.to` = F becomes the start commit's first parent. In listAuthoredPaths, startHead = F = endHead, so the `startHead === endHead` check returns null. diffCheckpoints compares a start tree that already contains the README edit with an identical captured tree. The turn's README change vanishes from both the diff and the authored paths, while main reports it. Fix: do not replay switches whose source or destination is a commit the turn made after the mark.", "sources": [2]}, {"file": "apps/server/src/vcs/GitVcsDriver.ts", "line": 1472, "title": "Branch-switch replay hides uncommitted edits the turn discarded", "body": "The replay copies the destination branch's version of every path in `diff-tree from to` onto the previous checkpoint's tree, based on `// A switch succeeds only where the files it replaces were unmodified, so each changed path takes the destination's version.` That holds for the worktree at the moment of checkout, not for the previous checkpoint. Trigger 1: the previous checkpoint has an uncommitted edit to X, X differs between branches a and b, and the turn runs `git checkout -f b` or `git switch --discard-changes b`. Both log `checkout: moving from a to b`, so the filter keeps the move. Trigger 2 (line 1444 filter): the turn first runs `git restore p`, `git stash` or `git reset --hard`, then a plain `git checkout B`. In both cases the turn start and the new checkpoint both hold the destination's version, so the turn diff shows nothing for that path, even though the turn destroyed the edit. Before this PR the loss was visible. The result is also inconsistent: if the path were the same on both branches, the discard would still show. It contradicts the PR's own rule that what a turn removes is the turn's doing. Fix: only take the destination's version for paths whose entry in the previous checkpoint tree equals the source branch's entry. Otherwise keep the previous entry so the discard shows.", "sources": [3, 4]}, {"file": "apps/server/src/vcs/GitVcsDriver.ts", "line": 1477, "title": "Submodule filter makes a switch over an uninitialized submodule look like the turn's work", "body": "Trigger: an uninitialized submodule (empty directory) whose gitlink differs between branches A and B, and a turn that runs `git checkout B`. Capture runs `read-tree HEAD` then `add -A`. An uninitialized gitlink compares as unchanged, so the new checkpoint stores B's gitlink. The replay drops the path through `.filter((line) => line !== \"\" && !/^:(?:160000 |[0-7]{6} 160000 )/.test(line))`, so the turn start keeps A's gitlink. The start commit's first parent is `landedOn` (B), the same as the checkpoint's HEAD parent, so listAuthoredPaths returns null and nothing filters the path out as an import. The turn diff reports the submodule as changed by the turn although the turn edited nothing. Skipping the path is only right for an initialized submodule, whose checkout stays where it was. Fix: apply the destination gitlink when the submodule is not initialized.", "sources": [5]}, {"file": "apps/server/src/vcs/GitVcsDriver.ts", "line": 1477, "title": "Submodule filter also drops changes between a file and a submodule", "body": "Trigger: path p is a regular file on branch A and a submodule on branch B (or the reverse), and the turn runs `git checkout B`. The regex `/^:(?:160000 |[0-7]{6} 160000 )/` matches when either side's mode is 160000, so the whole change is skipped and the turn start keeps A's entry. After a plain checkout the new submodule is uninitialized, so capture stores B's entry. The turn diff reports the file deleted and the submodule added (or the reverse) as the turn's work, and because listAuthoredPaths returns null, nothing filters it out. The reason for skipping, that a submodule's checkout stays where it was, only applies when both sides are submodules. Fix: narrow the filter to lines where both modes are 160000.", "sources": [6]}]}
```
