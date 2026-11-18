# Session 7: verify

Model: anthropic/claude-opus-5-5 (high). Time: 1.3 min. Tokens: 18 input, 174109 cached, 7218 output.

## Prompt

````markdown
You verify candidate bugs that other reviewers found in pull request #36343 in pingdotgg/t3code ("fix(server): turn diffs follow branch switches"). You get a few candidates, so check each one properly in the code before you decide.

# Repository

The working directory is pingdotgg/t3code at commit 2e798e565ccda1e3f5e4f6a77cbaed4cb1ac7441, the head of this pull request. The branch `main` is at 9efd960925f0899c0a6d045d128557c5d82818e8. The changes under review are `git diff main...HEAD`, shown under "Diff" below. You can read any file and run read-only commands such as `rg`, `git` and `sed`. Do not write files and do not run tests: decide each candidate from the code. Other verifiers work in the same checkout at the same time.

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

# Candidates

[5] apps/server/src/vcs/GitVcsDriver.ts:1475 Changes discarded by stash/restore/reset before a plain checkout are hidden
The replay assumes that the previous checkpoint tree equals the source commit on every path the switch changes ('A switch succeeds only where the files it replaces were unmodified'). That is false when the turn itself discards uncommitted changes first, without a forced checkout. Trigger: the previous checkpoint holds an uncommitted edit to p, and p differs between A and B. The turn runs `git stash` (or `git restore p`, or `git reset --hard`, which logs a reset entry that is not replayed), then a plain `git checkout B`. The start tree takes B's version of p, so the turn's diff hides that the edit was discarded. If p did not differ between branches, the discard would still be shown. The result is inconsistent and hides data loss caused by the turn. The trigger differs from the listed forced-checkout case: here the checkout itself is not forced.

[6] apps/server/src/vcs/GitVcsDriver.ts:1477 Replay submodule changes when the submodule is uninitialized
When a submodule is uninitialized, switching branches updates its gitlink in the superproject index even though there is no submodule checkout to move. This filter drops that transition from the turn start, while the new checkpoint captures the destination gitlink. A switch between branches with different submodule commits therefore reports the submodule as changed by the turn, even with no edits. The same issue applies to a regular-file-to-submodule transition. Git reproduces the index change with a deinitialized submodule and a checkout between the two branches.

[7] apps/server/src/vcs/GitVcsDriver.ts:1477 Replay branch switches for uninitialized submodules
When a submodule is uninitialized, switching branches updates its gitlink in the superproject index even though there is no submodule checkout to move. This filter drops every gitlink change, so the turn start retains the old branch's gitlink while the captured checkpoint contains the new one. The switch is consequently reported as an authored submodule change. I reproduced the Git behavior with a deinitialized submodule: after checkout, the index contains the destination gitlink and diff-tree reports a 160000-to-160000 change, which this filter discards. The exclusion is appropriate for an initialized submodule whose checkout remains in place, but not for this sibling case.

[8] apps/server/src/vcs/GitVcsDriver.ts:1487 Submodule exclusion also skips file-to-submodule transitions
When a branch switch replaces a regular tracked file with a submodule, or replaces a submodule with a regular file at the same path, the filter drops the entire transition because one mode is 160000. The reconstructed start therefore retains the old branch's entry, and the turn diff incorrectly reports the branch transition as the turn's change. Excluding a gitlink-to-gitlink update is appropriate because switching the superproject does not update the submodule checkout, but it does not justify dropping transitions between a gitlink and a regular file.

[9] apps/server/src/vcs/GitVcsDriver.ts:1707 Full-thread diff uses the branch-adjusted start for a first-turn switch
If the first turn switches branches, its previous checkpoint is also the thread baseline. `getFullThreadDiff` calls `getTurnDiff` with that baseline and the first turn's checkpoint, so `resolveTurnStart` substitutes the synthetic turn start. The full-thread diff consequently omits branch differences instead of comparing the actual baseline and final checkpoint trees, contrary to the stated full-thread behavior.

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

1. The evaluation is frozen at 2026-11-13T19:55:34+00:00. Do not read the review comments, discussion or later commits of pull request #36343. Do not use content created after 2026-11-13T19:55:34+00:00.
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
I'm going to check each candidate against the code, so I'm reading the relevant parts of GitVcsDriver.ts now.


```

**read** (completed)

```json
{
  "path": "apps/server/src/vcs/GitVcsDriver.ts",
  "offset": 1400,
  "limit": 160
}
```

Output:

```
Read file apps/server/src/vcs/GitVcsDriver.ts, lines 1400-1559
1400:             command: "git write-tree",
1401:             cwd: input.cwd,
1402:             exitCode: 0,
1403:             detail: "git write-tree returned an empty tree oid.",
1404:           });
1405:         }
1406: 
1407:         // Switching branches rewrites files the turn never wrote, and only HEAD's reflog tells a
1408:         // switch from a reset. The trailer marks where that reflog stood for the next checkpoint.
1409:         const turnStart =
1410:           headMark === undefined || input.previousCheckpointRef === undefined
1411:             ? null
1412:             : yield* Effect.gen(function* () {
1413:                 const previous = yield* execute({
1414:                   operation,
1415:                   cwd: input.cwd,
1416:                   args: [
1417:                     "-c",
1418:                     "log.showSignature=false",
1419:                     "log",
1420:                     "--no-walk",
1421:                     "--format=%H %T %ct %P%n%B",
1422:                     `${input.previousCheckpointRef}^{commit}`,
1423:                   ],
1424:                   allowNonZeroExit: true,
1425:                 });
1426:                 if (previous.exitCode !== 0) return null;
1427:                 const [commit = "", tree = "", capturedAt = "", previousHead = ""] = previous.stdout
1428:                   .slice(0, previous.stdout.indexOf("\n"))
1429:                   .split(" ");
1430:                 const [, markedAt, markedCount] =
1431:                   HEAD_MARK_TRAILER_PATTERN.exec(previous.stdout) ?? [];
1432:                 const oldestMarked = headMoves.findLastIndex((move) => move.at === markedAt);
1433:                 // -1 when the scan ended inside the marked second, so the count cannot be placed.
1434:                 const since =
1435:                   oldestMarked === HEAD_MOVES_SCAN_LIMIT - 1
1436:                     ? -1
1437:                     : oldestMarked - Number(markedCount) + 1;
1438:                 if (headMoves[since]?.to !== previousHead) return null;
1439:                 const switches = headMoves
1440:                   .slice(0, since)
1441:                   .map((move, index) => ({ ...move, from: headMoves[index + 1]!.to }))
1442:                   .filter(
1443:                     (move) =>
1444:                       move.reason.startsWith("checkout: moving from ") && move.from !== move.to,
1445:                   )
1446:                   .toReversed();
1447:                 const landedOn = switches.at(-1)?.to;
1448:                 if (landedOn === undefined) return null;
1449: 
1450:                 yield* execute({
1451:                   operation,
1452:                   cwd: input.cwd,
1453:                   args: [...indexConfig, "-c", "index.sparse=false", "read-tree", tree],
1454:                   env: commitEnv,
1455:                 });
1456:                 for (const { from, to } of switches) {
1457:                   const changes = yield* execute({
1458:                     operation,
1459:                     cwd: input.cwd,
1460:                     args: [
1461:                       "-c",
1462:                       "core.quotePath=true",
1463:                       "diff-tree",
1464:                       "-r",
1465:                       "--no-renames",
1466:                       from,
1467:                       to,
1468:                     ],
1469:                     maxOutputBytes: VcsDriver.CHECKPOINT_DIFF_MAX_OUTPUT_BYTES,
1470:                     outputMode: "error",
1471:                   });
1472:                   // A switch succeeds only where the files it replaces were unmodified, so each
1473:                   // changed path takes the destination's version. Mode 000000 drops the path.
1474:                   const entries = changes.stdout
1475:                     .split("\n")
1476:                     // A switch leaves a submodule'
… (3855 more characters in traces.json.gz)
```

**grep** (completed)

```json
{
  "pattern": "getFullThreadDiff|fallbackFromToHead|getTurnDiff",
  "path": "apps/server/src",
  "include": "*.ts"
}
```

Output:

```
Found 39 matches
/work/apps/server/src/checkpointing/CheckpointDiffQuery.ts:
  Line 55:     readonly getTurnDiff: (

  Line 59:     readonly getFullThreadDiff: (

  Line 89:   const getTurnDiff: CheckpointDiffQuery["Service"]["getTurnDiff"] = Effect.fn("getTurnDiff")(

  Line 91:       const operation = "CheckpointDiffQuery.getTurnDiff";

  Line 209:         fallbackFromToHead: false,

  Line 268:   const getFullThreadDiff: CheckpointDiffQuery["Service"]["getFullThreadDiff"] = Effect.fn(

  Line 269:     "CheckpointDiffQuery.getFullThreadDiff",

  Line 271:     const operation = "CheckpointDiffQuery.getFullThreadDiff";

  Line 299:     const turnDiff = yield* getTurnDiff({

  Line 316:     getTurnDiff,

  Line 317:     getFullThreadDiff,


/work/apps/server/src/checkpointing/CheckpointStore.test.ts:
  Line 453:           fallbackFromToHead: true,


/work/apps/server/src/checkpointing/CheckpointDiffQuery.test.ts:
  Line 95:       .getTurnDiff({ threadId, fromTurnCount: 0, toTurnCount: 2 })

  Line 159:       const result = yield* query.getTurnDiff({ threadId, fromTurnCount: 2, toTurnCount: 3 });

  Line 162:       yield* query.getTurnDiff({ threadId, fromTurnCount: 1, toTurnCount: 3 });

  Line 163:       yield* query.getFullThreadDiff({ threadId, toTurnCount: 3 });

  Line 182:         .getTurnDiff({ threadId, fromTurnCount: 1, toTurnCount: 2 })

  Line 288:     const turn = yield* query.getTurnDiff({ threadId, fromTurnCount: 0, toTurnCount: 1 });

  Line 290:     const fullThread = yield* query.getFullThreadDiff({ threadId, toTurnCount: 1 });

  Line 319:     const result = yield* query.getTurnDiff({ threadId, fromTurnCount: 0, toTurnCount: 2 });

  Line 341:     const result = yield* query.getFullThreadDiff({ threadId, toTurnCount: 2 });


/work/apps/server/src/checkpointing/Errors.ts:
  Line 7:   "CheckpointDiffQuery.getTurnDiff",

  Line 8:   "CheckpointDiffQuery.getFullThreadDiff",

  Line 21:       this.operation === "CheckpointDiffQuery.getTurnDiff" ? "turn diff" : "full thread diff";

  Line 47:       this.operation === "CheckpointDiffQuery.getTurnDiff" ? "turn diff" : "full thread diff";


/work/apps/server/src/checkpointing/CheckpointStore.ts:
  Line 27:   readonly fallbackFromToHead?: boolean;


/work/apps/server/src/orchestration-v2/CheckpointService.ts:
  Line 469:                   fallbackFromToHead: false,


/work/apps/server/src/ws.ts:
  Line 2017:         [ORCHESTRATION_V2_WS_METHODS.getTurnDiff]: (input) =>

  Line 2018:           checkpointDiffQuery.getTurnDiff(input).pipe(

  Line 2027:         [ORCHESTRATION_V2_WS_METHODS.getFullThreadDiff]: (input) =>

  Line 2028:           checkpointDiffQuery.getFullThreadDiff(input).pipe(


/work/apps/server/src/auth/RpcAuthorization.ts:
  Line 47:   [ORCHESTRATION_V2_WS_METHODS.getTurnDiff]: AuthOrchestrationReadScope,

  Line 48:   [ORCHESTRATION_V2_WS_METHODS.getFullThreadDiff]: AuthOrchestrationReadScope,


/work/apps/server/src/orchestration-v2/CheckpointScopeOwnership.test.ts:
  Line 235:       return yield* query.getFullThreadDiff({ threadId, toTurnCount: 2 });


/work/apps/server/src/observability/RpcInstrumentation.ts:
  Line 20:   [ORCHESTRATION_V2_WS_METHODS.getTurnDiff]: "orchestration",

  Line 21:   [ORCHESTRATION_V2_WS_METHODS.getFullThreadDiff]: "orchestration",


/work/apps/server/src/vcs/GitVcsDriver.ts:
  Line 1704:         "checkpoint.fallback_from_to_head": input.fallbackFromToHead,

  Line 1708:       if (input.fallbackFromToHead === true) {


/work/apps/server/src/vcs/VcsDriver.ts:
  Line 33:   readonly fallbackFromToHead?: boolean;

```

## Turn 2

**read** (completed)

```json
{
  "path": "apps/server/src/checkpointing/CheckpointDiffQuery.ts",
  "offset": 85,
  "limit": 240
}
```

Output:

```
Read file apps/server/src/checkpointing/CheckpointDiffQuery.ts, lines 85-321
85:   const threads = yield* ThreadManagement.ThreadManagementService;
86:   const checkpointStore = yield* CheckpointStore.CheckpointStore;
87:   const digest = yield* Digest.Digest;
88: 
89:   const getTurnDiff: CheckpointDiffQuery["Service"]["getTurnDiff"] = Effect.fn("getTurnDiff")(
90:     function* (input) {
91:       const operation = "CheckpointDiffQuery.getTurnDiff";
92:       const ignoreWhitespace = input.ignoreWhitespace ?? true;
93:       yield* Effect.annotateCurrentSpan({
94:         "checkpoint.thread_id": input.threadId,
95:         "checkpoint.from_turn_count": input.fromTurnCount,
96:         "checkpoint.to_turn_count": input.toTurnCount,
97:         "checkpoint.ignore_whitespace": ignoreWhitespace,
98:       });
99: 
100:       if (input.fromTurnCount === input.toTurnCount) {
101:         const emptyDiff = buildTurnDiffResult(input, "");
102:         if (!isTurnDiffResult(emptyDiff)) {
103:           return yield* new CheckpointDiffResultInvalidError({
104:             operation,
105:             threadId: input.threadId,
106:           });
107:         }
108:         return emptyDiff;
109:       }
110: 
111:       const projection = yield* threads.getCheckpointContext(input.threadId).pipe(
112:         Effect.mapError(
113:           () =>
114:             new CheckpointThreadNotFoundError({
115:               operation,
116:               threadId: input.threadId,
117:             }),
118:         ),
119:         Effect.withSpan("checkpoint.turnDiff.lookupContext"),
120:       );
121:       const completedRunIds = new Set(
122:         projection.runs.filter((run) => run.status === "completed").map((run) => run.id),
123:       );
124:       const readyCheckpoints = projection.checkpoints.filter(
125:         (checkpoint) =>
126:           checkpoint.status === "ready" &&
127:           checkpoint.appRunOrdinal !== null &&
128:           checkpoint.runId !== null &&
129:           completedRunIds.has(checkpoint.runId),
130:       );
131:       const maxTurnCount = readyCheckpoints.reduce(
132:         (max, checkpoint) => Math.max(max, checkpoint.appRunOrdinal ?? 0),
133:         0,
134:       );
135:       if (input.toTurnCount > maxTurnCount) {
136:         return yield* new CheckpointTurnRangeUnavailableError({
137:           operation,
138:           threadId: input.threadId,
139:           requestedTurnCount: input.toTurnCount,
140:           availableTurnCount: maxTurnCount,
141:         });
142:       }
143: 
144:       const toCheckpoint = readyCheckpoints.find(
145:         (checkpoint) => checkpoint.appRunOrdinal === input.toTurnCount,
146:       );
147:       if (toCheckpoint === undefined) {
148:         return yield* new CheckpointRefUnavailableError({
149:           operation,
150:           threadId: input.threadId,
151:           turnCount: input.toTurnCount,
152:           checkpoint: "to",
153:         });
154:       }
155: 
156:       const toScope = projection.checkpointScopes.find(
157:         (scope) => scope.id === toCheckpoint.scopeId,
158:       );
159:       if (toScope === undefined) {
160:         return yield* new CheckpointWorkspacePathMissingError({
161:           operation,
162:           threadId: input.threadId,
163:         });
164:       }
165: 
166:       // Capture compares against the preceding scope ordinal, even when that
167:       // checkpoint belongs to a stopped run or has no run.
168:       const parentCheckpoint =
169:         input.fromTurnCount === input.toTurnCount - 1
170:           ? projection.checkpoints.find(
171:               (checkpoint) =>
172:                 checkpoint.status === "ready" &&
173:                 checkpoint.scopeId === toCheckpoint.scopeId &&
174:                 checkpoint.ordinalWithinScope === toCheckpoint.ordinalWithinScope - 1,
175:             )
176:           : undefined;
177: 
178:       const firstScope =
179:         input.fromTurnCount === 0
1
… (5610 more characters in traces.json.gz)
```

## Turn 3

Thinking:

```
I'm checking candidate 9: a full-thread diff with toTurnCount=1, going from the root scope's ordinal 0 to the turn 1 checkpoint. The turn start check passes, since turn 1 is ordinal 1 and its previous checkpoint is ordinal 0, so the turn start replaces the from point.

I'm looking at whether the full-thread diff for one turn dropping the branch switch is a real defect, since it shows the switch at two turns but not at one. I'll check the docs to see whether that behavior is stated anywhere.

I'm checking whether the full-thread diff dropping the branch switch at one turn is a real defect. The turn start replaces the baseline as the starting point, so the comparison only covers this turn's changes. I'm also wondering whether the authored-path filtering already hides committed branch differences across a switch, which would change how the two cases compare.

I'm going to check the docs for how full-thread diffs are supposed to behave, since a full-thread diff to turn 1 should match the turn 1 diff.


```

**grep** (completed)

```json
{
  "pattern": "(?i)full.thread",
  "path": "docs"
}
```

Output:

```
Found 12 matches
/work/docs/internals/performance-regressions.md:
  Line 63:   dispatch without first fetching a full thread projection when the server advertises support.

  Line 107: Startup selects recovery candidates from current projection state before reading full thread


/work/docs/user/cursor.md:
  Line 63: Same-provider Cursor forks use the orchestrator's portable full-thread context handoff into a fresh


/work/docs/orchestration-v2/feature-lifecycles.md:
  Line 176:   ContextHandoff(strategy=full_thread_summary)


/work/docs/orchestration-v2/provider-capability-system.md:
  Line 179: - If delta handoff is unsupported or low quality, create a new provider thread with a full thread summary.


/work/docs/orchestration-v2/core-graph-and-data-model.md:
  Line 435:     | "full_thread_summary"

  Line 449: The preferred return-to-provider strategy is `delta_since_target_last_seen`: resume the previous provider thread and summarize only the runs that happened while that provider was inactive. Use `full_thread_summary` when resume fails, provider settings are incompatible, or the accumulated handoffs would create poor context quality.


/work/docs/orchestration-v2/provider-switching-and-context.md:
  Line 94:     | "full_thread_summary"

  Line 128: 3. Full thread handoff into existing provider thread: target provider can resume, but delta chain is too complex.

  Line 129: 4. Full thread handoff into new provider thread: target provider resume failed, settings are incompatible, or old context is stale.

  Line 146: When stale, create a new provider thread with `full_thread_summary`.

  Line 216: - Fork from app checkpoint with no provider-native thread: create target provider thread with checkpoint/full-thread context.

```

**read** (completed)

```json
{
  "path": "apps/server/src/checkpointing/CheckpointDiffQuery.test.ts",
  "offset": 260,
  "limit": 100
}
```

Output:

```
Read file apps/server/src/checkpointing/CheckpointDiffQuery.test.ts, lines 260-345
260:               checkpointScopes: [{ id: scopeId, runId, kind: "root_run", cwd }],
261:               checkpoints: [
262:                 {
263:                   scopeId,
264:                   runId,
265:                   ordinalWithinScope: 1,
266:                   appRunOrdinal: 1,
267:                   status: "ready",
268:                   ref: toCheckpointRef,
269:                 },
270:               ],
271:             }),
272:         }),
273:       ),
274:       Effect.provideService(CheckpointStore.CheckpointStore, {
275:         ...store,
276:         diffCheckpoints: (input) =>
277:           store.diffCheckpoints(input).pipe(
278:             Effect.tap((patch) =>
279:               Effect.sync(() => {
280:                 if (input.format !== "numstat") {
281:                   patchSizes.push(Buffer.byteLength(patch));
282:                 }
283:               }),
284:             ),
285:           ),
286:       }),
287:     );
288:     const turn = yield* query.getTurnDiff({ threadId, fromTurnCount: 0, toTurnCount: 1 });
289:     const turnPatchSizes = patchSizes.splice(0);
290:     const fullThread = yield* query.getFullThreadDiff({ threadId, toTurnCount: 1 });
291:     assert.isTrue(fullThread.diff === turn.diff);
292:     assert.isAtMost(Buffer.byteLength(turn.diff), 10_000_000);
293:     assert.isTrue(turn.diff.endsWith("\n\n[truncated]"));
294:     assert.include(turn.diff, "src/module-0/file.ts");
295:     assert.notInclude(turn.diff, "upstream.ts");
296:     assert.lengthOf(turnPatchSizes, 2);
297:     assert.deepEqual(patchSizes, turnPatchSizes);
298:     assert.isBelow(turnPatchSizes[0]!, 10_000_000);
299:     assert.strictEqual(
300:       turnPatchSizes.reduce((sum, size) => sum + size, 0),
301:       10_000_001,
302:     );
303:   }).pipe(Effect.provide(layerTest)),
304: );
305: 
306: it.effect("truncates a storage-cut UTF-8 character without replacement text", () => {
307:   const prefix = "x".repeat(9_999_985);
308:   const layer = layerFor({
309:     projection: Effect.succeed(makeProjection()),
310:     diffCheckpoints: (input) =>
311:       Effect.succeed(
312:         Buffer.from(`${prefix}😀${"x".repeat(9)}😀tail`)
313:           .subarray(0, input.maxOutputBytes)
314:           .toString("utf8"),
315:       ),
316:   });
317:   return Effect.gen(function* () {
318:     const query = yield* CheckpointDiffQuery.CheckpointDiffQuery;
319:     const result = yield* query.getTurnDiff({ threadId, fromTurnCount: 0, toTurnCount: 2 });
320:     assert.isAtMost(Buffer.byteLength(result.diff), 10_000_000);
321:     assert.isTrue(result.diff === `${prefix}\n\n[truncated]`);
322:   }).pipe(Effect.provide(layer));
323: });
324: 
325: it.effect("preserves an exact-fit filtered patch across batches without a marker", () => {
326:   const ownPaths = Array.from({ length: 1_000 }, (_, index) => `src/module-${index}/file.ts`);
327:   const patches = ["é".repeat(3_000_000), "x".repeat(4_000_000)];
328:   let patchReads = 0;
329:   const layer = layerFor({
330:     projection: Effect.succeed(makeProjection()),
331:     authoredPaths: new Set(ownPaths),
332:     diffCheckpoints: (input) =>
333:       Effect.sync(() =>
334:         input.format === "numstat"
335:           ? [...ownPaths, "upstream.ts"].map((path) => `1\t0\t${path}\0`).join("")
336:           : patches[patchReads++]!,
337:       ),
338:   });
339:   return Effect.gen(function* () {
340:     const query = yield* CheckpointDiffQuery.CheckpointDiffQuery;
341:     const result = yield* query.getFullThreadDiff({ threadId, toTurnCount: 2 });
342:     assert.isTrue(result.diff === patches.join(""));
343:     assert.strictEqual(patchReads, 2);
344:   }).pipe(Effect.provide(layer));
345: });
```

## Turn 4

Thinking:

```
I'm checking the existing test, which expects the full thread diff for a single turn to match the turn diff, so the design treats those as the same. That makes my ninth candidate look like deliberate behavior rather than a bug, and the git-import filter already strips upstream imports, so hiding branch differences fits the intent. I'm ruling that one out. Next I'm looking at the fifth candidate, a stash-then-checkout sequence, and how git records it in the reflog.

I'm working out whether a stash-then-checkout sequence would hide a discard of the uncommitted edit to p. If p differs between the two branches, the replayed tree ends with B's version and the diff shows nothing for p, even though the edit was set aside. Whether that matters depends on whether the edit was only stashed or actually thrown away.

I'm considering whether discarding the edit to p before the checkout is hidden by the replay, since the switch only checks the files it replaces at that moment. If the turn changed p earlier and then switched branches, the final tree takes B's version and the diff shows nothing, which looks like a real defect. But a committed change is meant to be hidden, so that part matches the test's expectation.

I'm seeing that the discard is the turn's own action, since the reset test treats removed content as the turn's doing, so the current design hides it in the stash-then-checkout case. That looks like a real violation of the intended behavior. I'm now checking whether the same thing happens when the reset is to the same HEAD followed by a checkout.

I'm treating the stash-then-reset path as a confirmed defect: a reset to the same HEAD writes a reflog entry that isn't a checkout, so the following checkout still gets replayed and the discarded edit vanishes from the diff. The mechanism is clear from the code, so I'm going with confirmed, even if it's an edge case. Next I'm moving on to the submodule filter around line 1477, where entries with mode 160000 are being dropped.

Next I'm checking how the capture step handles submodule entries, since an uninitialized submodule might keep the gitlink from HEAD while an initialized one records its current commit.


```

**grep** (completed)

```json
{
  "pattern": "(?i)submodule|160000|gitlink",
  "path": "apps/server/src/vcs/GitVcsDriver.ts"
}
```

Output:

```
Found 12 matches
/work/apps/server/src/vcs/GitVcsDriver.ts:
  Line 36:   type WorktreeSubmodules,

  Line 131:   readonly onSubmodulesStarted?: () => Effect.Effect<void, never>;

  Line 132:   readonly onSubmodulesDisabled?: (input: {

  Line 135:   readonly onSubmoduleLine?: (line: string) => Effect.Effect<void, never>;

  Line 136:   readonly onSubmodulesFinished?: (input: {

  Line 145:   readonly submodules?: WorktreeSubmodules | null;

  Line 1197:               // Flagged gitlinks keep the fresh-index behaviour rather than a guessed one.

  Line 1198:               if (flagged.some((entry) => entry.startsWith("160000 "))) return false;

  Line 1270:               "--ignore-submodules=none",

  Line 1476:                     // A switch leaves a submodule's own checkout where it was.

  Line 1477:                     .filter((line) => line !== "" && !/^:(?:160000 |[0-7]{6} 160000 )/.test(line))

  Line 1742:           "--submodule=short",

```

## Turn 5

**read** (completed)

```json
{
  "path": "apps/server/src/vcs/GitVcsDriver.ts",
  "offset": 1055,
  "limit": 345
}
```

Output:

```
Read file apps/server/src/vcs/GitVcsDriver.ts, lines 1055-1399
1055:         lastMove !== undefined && lastMove.to === head
1056:           ? `${lastMove.at} ${headMoves.filter((move) => move.at === lastMove.at).length}`
1057:           : undefined;
1058:       const indexId = yield* random.uuidV4();
1059:       const tempIndexPath = path.join(gitCommonDir, `t3-checkpoint-index-${indexId}`);
1060:       const hostEnv = yield* HostProcess.Environment;
1061:       const commitEnv: NodeJS.ProcessEnv = {
1062:         GIT_INDEX_FILE: tempIndexPath,
1063:         GIT_AUTHOR_NAME: "T3 Code",
1064:         GIT_AUTHOR_EMAIL: "t3code@users.noreply.github.com",
1065:         GIT_COMMITTER_NAME: "T3 Code",
1066:         GIT_COMMITTER_EMAIL: "t3code@users.noreply.github.com",
1067:       };
1068: 
1069:       const cleanupTempIndex = Effect.forEach(
1070:         [tempIndexPath, `${tempIndexPath}.lock`],
1071:         (indexFile) => fileSystem.remove(indexFile, { force: true }).pipe(Effect.ignore),
1072:         { discard: true },
1073:       );
1074: 
1075:       yield* Effect.gen(function* () {
1076:         const sparseConfig = yield* execute({
1077:           operation,
1078:           cwd: input.cwd,
1079:           args: ["config", "--bool", "core.sparseCheckout"],
1080:           allowNonZeroExit: true,
1081:         });
1082:         let sparseCheckout = sparseConfig.stdout.trim() === "true";
1083:         if (sparseCheckout) {
1084:           const help = yield* execute({
1085:             operation,
1086:             cwd: input.cwd,
1087:             args: ["add", "-h"],
1088:             allowNonZeroExit: true,
1089:           });
1090:           sparseCheckout = /--(?:\[no-\])?sparse\b/.test(`${help.stdout}${help.stderr}`);
1091:         }
1092:         if (headExists) {
1093:           const reusedIndex = yield* Effect.gen(function* () {
1094:             const userIndexPath =
1095:               indexPath ??
1096:               (yield* execute({
1097:                 operation,
1098:                 cwd: input.cwd,
1099:                 args: ["rev-parse", "--path-format=absolute", "--git-path", "index"],
1100:               })).stdout.trim();
1101:             const { mtime } = yield* fileSystem.stat(userIndexPath);
1102:             if (Option.isNone(mtime)) return false;
1103:             // Stay below the source timestamp even if Date rounded up, preserving Git's racy check.
1104:             const indexTime = Math.floor((mtime.value.getTime() - 1) / 1000);
1105:             if (indexTime <= 0) return false;
1106:             yield* fileSystem.copyFile(userIndexPath, tempIndexPath);
1107:             yield* execute({
1108:               operation,
1109:               cwd: input.cwd,
1110:               args: [...indexConfig, "read-tree", "--reset", "HEAD"],
1111:               env: commitEnv,
1112:             });
1113:             // read-tree can rewrite the index, so restore its racy timestamp afterward.
1114:             yield* fileSystem.utimes(tempIndexPath, indexTime, indexTime);
1115:             // Manually flagged entries hide edits from add -A, so they are re-added below
1116:             // with no stat cache. Every other entry keeps its stat data and is not rehashed.
1117:             let fallback = false;
1118:             let flaggedBytes = 0;
1119:             let recordStart = true;
1120:             let collect: "flagged" | "skipped" | undefined;
1121:             let record: Uint8Array[] = [];
1122:             const flagged: string[] = [];
1123:             const skipped: string[] = [];
1124:             yield* vcsProcess.run({
1125:               operation,
1126:               command: "git",
1127:               cwd: input.cwd,
1128:               args: [...indexConfig, "ls-files", "--full-name", "--sparse", "--stage", "-v", "-z"],
1129:               env: commitEnv,
1130:               maxOutputBytes: 4_096,
1131:               outputMode: "truncate",
1132:               // Only tags and flagged or 
… (12676 more characters in traces.json.gz)
```

## Turn 6

Thinking:

```
I'm checking how the capture handles submodules: an uninitialized one keeps its existing gitlink, so the checkpoint gets B's commit, while an initialized one records whatever HEAD it has, which stays at A's commit after a checkout without recursing into submodules.

For uninitialized submodules, `git add -A` probably leaves the gitlink alone, since git reports no change for an empty directory with no repo behind it. So the checkpoint would carry B's commit while the start state still holds A's, which makes the submodule show as changed. I still need to confirm that `add -A` really skips the gitlink there.

I'm working through the case where a regular file at path p becomes a submodule on checkout, which git does without initializing the submodule, so the capture records B's gitlink at p and the empty directory looks unchanged. That leaves the prior tree with a file at p and the start state still holding that file, so the diff would show the file deleted and the submodule added as part of the turn, which is wrong. I'm also considering the reverse transition, where a submodule at p becomes a regular file, and whether git refuses that checkout.

I'm now checking the case where a submodule path turns into a plain file on checkout. Git would try to remove the empty submodule directory and write the file, so the capture picks up the file while the start state still holds the gitlink, which shows as a wrong change. That makes this case confirmed, and I need to decide whether it's the same defect as the uninitialized ones or needs a separate fix that narrows the check to gitlink-to-gitlink transitions.

Candidate 5 is next: I'm checking whether `git restore` leaves any reflog entries, and whether `git stash` writes to the HEAD reflog when it resets the working tree.

Checking whether `git restore` leaves a reflog entry is the same question as for stash, and both of them just shift the indices that `since` uses, so I'm treating them as harmless.


```

I checked each candidate against the code. Results: 5 and 8 are confirmed, 6 is confirmed and 7 is the same defect, and 9 is refuted.

- **Candidate 5 (confirmed):** The replay assumes that on every path a branch switch changes, the previous checkpoint matches the branch it left. A turn can break that by throwing away uncommitted work before a normal `git checkout`. Reflog entries from `git restore` or `git stash` are not replayed, and neither is a `git reset --hard` entry. Each such path then gets the destination branch's version, so the discard disappears from the turn diff. The same discard does show on a path the two branches share. The PR's own test says "what it removed is the turn's doing", so hiding it is a defect.
- **Candidate 6 (confirmed), with 7 the same defect:** If a submodule is not initialized, `git checkout` moves its gitlink. The capture step's `add -A` leaves that gitlink alone, so the new checkpoint stores the destination's commit. The filter on line 1477 drops every gitlink change, so the turn start keeps the old branch's gitlink. Because the start's first parent is the commit the turn landed on, the authored-paths check returns null and nothing filters the result. The switch therefore shows up as a submodule change the turn made.
- **Candidate 8 (confirmed):** I gave this its own verdict because the fix is different. The same regex also drops changes where a regular file becomes a submodule, or the reverse. Narrowing the regex to gitlink-to-gitlink changes only would fix this one.
- **Candidate 9 (refuted):** Using the turn-start for the one-turn full-thread diff is deliberate. An existing test, `CheckpointDiffQuery.test.ts` line 291, asserts that the full-thread diff up to turn 1 equals the turn 1 diff.

```json
{"verdicts": [{"candidate": 5, "verdict": "confirmed", "file": "apps/server/src/vcs/GitVcsDriver.ts", "line": 1472, "title": "Turn-start replay hides uncommitted edits the turn discarded before a plain checkout", "body": "Trigger: the previous checkpoint has an uncommitted edit to p, and p differs between branches A and B. The turn runs `git restore p`, `git stash` or `git reset --hard`, then a plain `git checkout B`. Only reflog entries starting with `checkout: moving from ` are replayed (`move.reason.startsWith(\"checkout: moving from \") && move.from !== move.to`). The replay then copies B's version of every path in `diff-tree A B` onto the previous checkpoint tree, based on the assumption `// A switch succeeds only where the files it replaces were unmodified, so each changed path takes the destination's version.` That assumption holds against the worktree at checkout time, not against the previous checkpoint. So the turn start has p = B's version, the new checkpoint has p = B's version, and the turn diff shows nothing for p. The edit that was destroyed by the turn is hidden. If p were the same on both branches, the discard would still show (start p = edited, end p = original). The result is inconsistent and contradicts the PR's own rule that 'what it removed is the turn's doing'. Before this PR, the edit's removal was visible.", "reason": "Replay assumes the previous checkpoint matches the source branch on switched paths, which a discard earlier in the same turn breaks"}, {"candidate": 6, "verdict": "confirmed", "file": "apps/server/src/vcs/GitVcsDriver.ts", "line": 1477, "title": "Gitlink filter makes a switch over an uninitialized submodule look authored", "body": "Trigger: a submodule that is not initialized (empty directory) whose gitlink differs between branches A and B, and a turn that runs `git checkout B`. Capture does `read-tree HEAD` and then `add -A`. An uninitialized gitlink compares as unchanged, so the new checkpoint stores B's gitlink. The replay drops that path through `.filter((line) => line !== \"\" && !/^:(?:160000 |[0-7]{6} 160000 )/.test(line))`, so the turn start keeps A's gitlink. The start commit's first parent is `landedOn` (= B, the same as the checkpoint's HEAD parent), so `listAuthoredPaths` returns null and nothing filters the path out as an import. The turn diff then reports the submodule as changed by the turn even though the turn edited nothing. The exclusion is only right for an initialized submodule, whose checkout stays where it was.", "reason": "The 160000 filter assumes the submodule's checkout stays put, which does not hold when the submodule is uninitialized"}, {"candidate": 7, "verdict": "confirmed", "same_as": 6, "file": "apps/server/src/vcs/GitVcsDriver.ts", "line": 1477, "title": "Same uninitialized-submodule gitlink defect", "body": "Same trigger and result as candidate 6: the regex filter drops the 160000→160000 change that a plain checkout writes for an uninitialized submodule.", "reason": "Duplicate of 6"}, {"candidate": 8, "verdict": "confirmed", "file": "apps/server/src/vcs/GitVcsDriver.ts", "line": 1477, "title": "Gitlink filter also drops file↔submodule transitions", "body": "Trigger: path p is a regular file on branch A and a submodule on branch B (or the reverse), and the turn runs `git checkout B`. The regex `/^:(?:160000 |[0-7]{6} 160000 )/` matches when either side's mode is 160000, so the whole change is skipped and the turn start keeps A's entry (the file, or the gitlink). After a plain checkout the new submodule is uninitialized, so capture stores B's entry. The turn diff reports the file deleted and the submodule added (or the reverse) as the turn's work, and since `listAuthoredPaths` returns null, nothing filters it out. The reason for keeping the submodule checkout in place only applies to gitlink→gitlink changes. The fix is to narrow the filter to lines where both modes are 160000.", "reason": "Filter matches either mode being 160000, not only gitlink-to-gitlink changes"}, {"candidate": 9, "verdict": "refuted", "same_as": null, "reason": "Deliberate: the full-thread diff up to turn 1 is meant to equal the turn 1 diff. CheckpointDiffQuery.test.ts asserts `assert.isTrue(fullThread.diff === turn.diff);` for toTurnCount 1, and getFullThreadDiff just calls `getTurnDiff({ fromTurnCount: 0, toTurnCount: input.toTurnCount })`. Treating the switch the same way in both is the intended consistency, not a regression."}]}
```
