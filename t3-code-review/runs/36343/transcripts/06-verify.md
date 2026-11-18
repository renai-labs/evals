# Session 6: verify

Model: anthropic/claude-opus-5-5 (high). Time: 1.0 min. Tokens: 12 input, 40819 cached, 6144 output.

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

[0] apps/server/src/vcs/GitVcsDriver.ts:1011 New git operation label resolveTurnStart is missing from the metrics allowlist
resolveTurnStart runs git with operation 'GitVcsDriver.checkpoints.resolveTurnStart'. VcsProcess.ts only records git metric operation labels that appear in the gitMetricOperations set, and this name is not in it. The extra `git log` that now runs on every diffCheckpoints and listAuthoredPaths call, including once per CheckpointDiffQuery path batch, is therefore not visible under its own label. That makes the extra cost the PR description mentions hard to monitor.

[1] apps/server/src/vcs/GitVcsDriver.ts:1432 Do not assume reflog entries with the same second are contiguous
The cursor counts every scanned entry with the marked timestamp, then locates the mark by subtracting that count from the last matching entry. If the system clock moves backwards and forwards between Git operations, entries with the same timestamp can be separated by entries from another second. The computed position can then refer to a different reflog entry: the HEAD check may reject a valid mark and leave branch-switch noise in the diff, or accept the wrong entry when the OID repeats and replay the wrong switches.

[2] apps/server/src/vcs/GitVcsDriver.ts:1439 Turn's own commits are erased from its diff when it switches away and back to them
The replay treats every `checkout: moving from` reflog entry since the mark as a switch and gives each changed path the destination's version. When the turn itself commits and later checks that commit out again, the replay copies the turn's own committed content into the synthetic turn start. Trigger: the previous checkpoint is on main. The turn runs `git checkout -b feature`, edits README.md, commits, runs `git checkout main`, then `git checkout feature`. The replay applies feature->main and then main->feature, so the start tree equals the feature commit (the turn's work). landedOn is that same commit, so listAuthoredPaths gets startHead === endHead and returns null, and diffCheckpoints compares two identical trees. I confirmed this with a temporary test in CheckpointStore.test.ts: diffCheckpoints/listAuthoredPaths returned { patch: '', authored: null }. On main the README edit is reported. The same happens when the turn commits on A, checks out B (optionally commits there), and returns to A: every path its A commit touched that differs from B is hidden. A switch whose source or destination is a commit made after the mark is the turn's own work and should not be replayed.

[3] apps/server/src/vcs/GitVcsDriver.ts:1469 Forced checkout hides discarded local edits
If a turn runs `git checkout -f` or `git switch --discard-changes` with local edits on a path that differs between branches, Git discards those edits. The replay treats every checkout as a safe switch and replaces that path in the turn-start tree with the destination version. Consequently the resulting diff omits the discarded edits, even though the turn destroyed them. The assumption that a switch succeeds only on unmodified paths does not hold for forced switches.

[4] apps/server/src/vcs/GitVcsDriver.ts:1473 Excluding all gitlink changes makes branch-only submodule additions appear authored
When the destination branch adds or removes a submodule, checkout changes the superproject's gitlink even though it does not update the submodule's own checkout. The replay filter discards the gitlink addition or deletion, while the captured index contains the destination gitlink. The resulting turn diff therefore reports the submodule as added or deleted despite no turn edit. The same problem applies to file-to-submodule transitions.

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
I'm going to check each candidate against the code, starting with candidate 0, the metrics allowlist in VcsProcess.ts.


```

**grep** (completed)

```json
{
  "pattern": "gitMetricOperations|CHECKPOINT_CAPTURE_OPERATION|GitVcsDriver.checkpoints",
  "path": "apps/server/src/vcs/VcsProcess.ts"
}
```

Output:

```
Found 14 matches
/work/apps/server/src/vcs/VcsProcess.ts:
  Line 75: export const CHECKPOINT_CAPTURE_OPERATION = "GitVcsDriver.checkpoints.captureCheckpoint";

  Line 78: const gitMetricOperations = new Set([

  Line 79:   CHECKPOINT_CAPTURE_OPERATION,

  Line 80:   "GitVcsDriver.checkpoints.deleteCheckpointRefs",

  Line 81:   "GitVcsDriver.checkpoints.diffCheckpoints",

  Line 82:   "GitVcsDriver.checkpoints.hasHeadCommit",

  Line 83:   "GitVcsDriver.checkpoints.listAuthoredPaths",

  Line 84:   "GitVcsDriver.checkpoints.resolveCheckpointCommit",

  Line 85:   "GitVcsDriver.checkpoints.resolveGitCommonDir",

  Line 86:   "GitVcsDriver.checkpoints.resolveHeadCommit",

  Line 87:   "GitVcsDriver.checkpoints.restoreCheckpoint",

  Line 291:               operation: gitMetricOperations.has(input.operation) ? input.operation : "other",

  Line 313:       input.operation === CHECKPOINT_CAPTURE_OPERATION &&

  Line 383:       input.operation === CHECKPOINT_CAPTURE_OPERATION &&

```

## Turn 2

Thinking:

```
I'm weighing whether the "other" metrics label is actually a defect or just a minor observability gap. The allowlist pattern lists every checkpoint operation, so leaving this one out looks like an inconsistency, which pushes me toward calling it a defect. I want to check lines 70-95 and the context around line 291 before deciding.


```

**read** (completed)

```json
{
  "path": "apps/server/src/vcs/VcsProcess.ts",
  "offset": 70,
  "limit": 30
}
```

Output:

```
Read file apps/server/src/vcs/VcsProcess.ts, lines 70-99
70: 
71: /** Shown to users when a Git command fails because another process holds the index lock. */
72: export const GIT_INDEX_LOCKED_DETAIL =
73:   "Git's index is locked. Wait for other Git operations to finish, then try again.";
74: 
75: export const CHECKPOINT_CAPTURE_OPERATION = "GitVcsDriver.checkpoints.captureCheckpoint";
76: 
77: // Caller operations are diagnostic strings; only known labels may become metric attributes.
78: const gitMetricOperations = new Set([
79:   CHECKPOINT_CAPTURE_OPERATION,
80:   "GitVcsDriver.checkpoints.deleteCheckpointRefs",
81:   "GitVcsDriver.checkpoints.diffCheckpoints",
82:   "GitVcsDriver.checkpoints.hasHeadCommit",
83:   "GitVcsDriver.checkpoints.listAuthoredPaths",
84:   "GitVcsDriver.checkpoints.resolveCheckpointCommit",
85:   "GitVcsDriver.checkpoints.resolveGitCommonDir",
86:   "GitVcsDriver.checkpoints.resolveHeadCommit",
87:   "GitVcsDriver.checkpoints.restoreCheckpoint",
88:   "GitVcsDriver.detectRepository",
89:   "GitVcsDriver.filterIgnoredPaths",
90:   "GitVcsDriver.initRepository",
91:   "GitVcsDriver.isInsideWorkTree",
92:   "GitVcsDriver.listRemotes",
93:   "GitVcsDriver.listWorkspaceFiles",
94:   "GitVcsDriver.resolveGitCommonDir",
95: ]);
96: 
97: /**
98:  * Append after inherited entries without changing argv or the user's config.
99:  * Windows env keys ignore case: read the last spelling of the count so command overrides win,
[Output truncated. Continue reading with offset: 100]
```

**read** (completed)

```json
{
  "path": "apps/server/src/vcs/GitVcsDriver.ts",
  "offset": 1040,
  "limit": 80
}
```

Output:

```
Read file apps/server/src/vcs/GitVcsDriver.ts, lines 1040-1119
1040:         "sparse.expectFilesOutsideOfPatterns=false",
1041:         "-c",
1042:         "core.splitIndex=false",
1043:         "-c",
1044:         "splitIndex.sharedIndexExpire=never",
1045:       ];
1046:       const { gitCommonDir, indexPath, prefix, headExists, head } = yield* resolveCaptureRepository(
1047:         input.cwd,
1048:       );
1049:       // Read before the snapshot and pinned to the same HEAD: a switch that lands while files are
1050:       // being staged then belongs to the next checkpoint instead of being applied to this one.
1051:       const headMoves = head === undefined ? [] : yield* readHeadMoves(input.cwd);
1052:       const lastMove = headMoves.at(0);
1053:       // Moves share a second, so the mark also counts how many of that second it has seen.
1054:       const headMark =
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
1116:             // with no stat 
… (242 more characters in traces.json.gz)
```

## Turn 3

Thinking:

```
I'm checking whether the metrics labeled "other" are a real gap. Every other checkpoint operation is listed, and the comment says only known labels should become metric attributes, so the new operation's metrics landing under "other" looks like an inconsistency. I'm leaning toward this being a plausible finding, though the git log on the hot path isn't visible to metrics either.

I'm working through the reflog candidate now. If the clock goes backward, the timestamp-based position lookup could land on the wrong entry, though the later head-check mostly guards against that, so it looks like an edge case at best.

Still checking the reflog edge cases: a backwards clock or the 512-entry scan limit just yields null, which is handled cleanly. I'm leaning toward calling the clock skew a plausible but rare robustness issue. Next I'm tracing a branch-switch scenario, where a checkout to a feature branch, a commit, and two switches back and forth would replay the diffs in reverse order to build the start tree.

I'm working through the scenario where a turn commits on a feature branch and then checks out main. The replay would rebuild the start tree with the main version of the README, so the start and end trees match and the turn's edit gets hidden on that branch, while main still shows the change in its diff. I'm treating that as a real defect, and an even simpler version of it, with checkouts back and forth, seems to reproduce it the same way.

I'm checking a forced checkout over uncommitted edits: if the replay sets the file to the destination version, the start and end trees match and the discarded local edit disappears from the diff, while a plain diff from the previous checkpoint would still show it.

I'm weighing whether a forced checkout that wipes local edits should count as a defect, since the diff would hide that the turn discarded the user's work. If the edits were made during the turn itself, discarding them seems fine, but if they predate the checkpoint, the diff would mask the loss.

I'm settling on whether the forced checkout case is a real defect: the diff hides that the turn discarded uncommitted edits, though restore still works through the checkpoint refs. Next I'm checking the submodule case, where the filter drops lines whose mode is 160000.

I'm checking how the capture step treats the submodule: the unpopulated gitlink should stay in the index, so the captured tree would include it while the replayed start tree leaves it out, making the diff show it as newly added.

I'm looking at the submodule case now: the filter drops gitlink changes, and that seems deliberate, since a switch leaves a submodule's own checkout where it was. On capture, a populated submodule records its actual HEAD, which is still the old commit, so excluding those modifications is the right call.

I'm now looking at the submodule deletion case: when the branch removes a submodule, the checkout drops the gitlink but leaves the populated directory behind, so the capture step may record it as an embedded repo instead of a gitlink.

I'm weighing the submodule addition case against the pre-PR behavior: the switch would already have shown that path as added before this change, so the filter isn't making it worse. I'm leaning toward treating it as an incomplete fix rather than a regression, and I'm now checking how the authored-path listing compares the start and end heads.

I'm concluding the submodule addition is not a regression: the switch already showed that path as added before this change, so the replay's output for it is unchanged. Since the authored-path check would return null here, the diff still shows the submodule as before. On the metrics question, I'm deciding this is an observability gap rather than a defect, since each new operation label just needs to be added to the allowlist.

I'm settling on the metrics finding: the new operation's metrics fall into "other" because it isn't on the allowlist, so it's a minor but legitimate gap rather than a big defect. Next I'm double-checking the line references for the earlier candidates in the diff.


```

I checked all five candidates against the code. Two are real bugs in the new branch-switch replay (2 and 3), one is a small metrics gap (0), one depends on the system clock (1), and one is behaviour that already existed before this PR (4).

- **Candidate 0 (confirmed):** `VcsProcess.ts` only labels metrics for operations listed in `gitMetricOperations` (lines 78–95). The new `"GitVcsDriver.checkpoints.resolveTurnStart"` is not in that list, so its `git log`, which runs on every diff and authored-paths call, is counted under `"other"`.
- **Candidate 1 (plausible):** The lookup does assume all reflog entries from the marked second sit next to each other. Only a clock that steps backwards between Git operations can break that. The check `headMoves[since]?.to !== previousHead` catches most of the bad positions, but not all.
- **Candidate 2 (confirmed):** The replay treats every `checkout: moving from` entry since the mark as a branch switch, including switches between commits the turn made itself. If the turn goes feature → main → feature after committing, the turn-start tree ends up equal to the turn's own commit. Its README edit then disappears from both the diff and the authored paths.
- **Candidate 3 (confirmed):** `git checkout -f` and `git switch --discard-changes` write the same reflog message as a normal switch. The replay assumes a switch only replaces unmodified files. A forced switch discards uncommitted edits from the previous checkpoint, and the diff no longer shows that the turn destroyed them.
- **Candidate 4 (refuted):** Before this PR, the diff from the previous checkpoint already showed a branch-only submodule addition. Now the replay skips that path, so it shows exactly as before. On top of that, `listAuthoredPaths` returns `null` because both checkpoints now record the same HEAD. So this is an incomplete cleanup, not a regression.

```json
{"verdicts": [{"candidate": 0, "verdict": "confirmed", "file": "apps/server/src/vcs/GitVcsDriver.ts", "line": 1011, "title": "resolveTurnStart git operation label is not in the gitMetricOperations allowlist", "body": "resolveTurnStart runs `execute({ operation: \"GitVcsDriver.checkpoints.resolveTurnStart\", ... })` on every diffCheckpoints and listAuthoredPaths call. VcsProcess.ts records metrics with `operation: gitMetricOperations.has(input.operation) ? input.operation : \"other\"`. Every other checkpoint operation (diffCheckpoints, listAuthoredPaths, resolveCheckpointCommit, and so on) is in that set, but this one was not added. The extra git log the PR adds to the diff path is therefore counted under \"other\" and cannot be monitored separately. Fix: add the label to gitMetricOperations.", "reason": "New operation label missing from the allowlist, so its metrics fall into \"other\""}, {"candidate": 1, "verdict": "plausible", "same_as": null, "file": "apps/server/src/vcs/GitVcsDriver.ts", "line": 1432, "title": "Mark position assumes entries from the same second are contiguous in the reflog", "body": "`const oldestMarked = headMoves.findLastIndex((move) => move.at === markedAt); const since = ... oldestMarked - Number(markedCount) + 1;` only finds the right entry if every reflog entry with markedAt sits in one contiguous run. If the wall clock steps backwards between Git operations, entries from the same second can be split up, and `since` points at the wrong entry. The guard `if (headMoves[since]?.to !== previousHead) return null;` rejects most bad positions but not those whose OID repeats. Confirming it needs a reflog with non-monotonic timestamps, which depends on the system clock.", "reason": "Mechanism is real but needs a non-monotonic clock"}, {"candidate": 2, "verdict": "confirmed", "file": "apps/server/src/vcs/GitVcsDriver.ts", "line": 1439, "title": "Turn's own commits are hidden from its diff when it switches away and back", "body": "Trigger: the previous checkpoint is on main at M. The turn runs `git checkout -b feature`, edits README.md, commits F, then runs `git checkout main` and `git checkout feature`. The replay keeps every entry with `move.reason.startsWith(\"checkout: moving from \") && move.from !== move.to`, so switches = [F->M, M->F]. It applies both to the previous tree with `update-index --index-info`, so README takes F's content. `landedOn = switches.at(-1)?.to` = F, and the start commit is created with `-p landedOn`. In listAuthoredPaths, startHead = F = endHead, so `startHead === endHead` returns null. diffCheckpoints compares the start tree, which already contains the README edit, with the captured tree, which is identical. Result: the turn's README change disappears from the diff and authored paths, while main reports it. Switches whose source or destination is a commit the turn made after the mark should not be replayed.", "reason": "Replaying switches between the turn's own commits erases the turn's work"}, {"candidate": 3, "verdict": "confirmed", "file": "apps/server/src/vcs/GitVcsDriver.ts", "line": 1469, "title": "Forced checkout hides the uncommitted edits it discarded", "body": "Trigger: the previous checkpoint has an uncommitted edit to X, and X differs between branches a and b. The turn runs `git checkout -f b` or `git switch --discard-changes b`. Both write the reflog reason `checkout: moving from a to b`, so the filter keeps it. The replay rests on the comment `A switch succeeds only where the files it replaces were unmodified, so each changed path takes the destination's version`. It writes b's X into the turn-start tree, and the captured tree also has b's X. The diff therefore shows nothing for X, even though the turn destroyed the previous edit; before the PR the diff showed the edit being lost.", "reason": "The unmodified-path assumption fails for forced switches"}, {"candidate": 4, "verdict": "refuted", "same_as": null, "reason": "Before the PR, the diff from the previous checkpoint already showed the branch-only submodule addition, along with the rest of the switch. The filter `!/^:(?:160000 |[0-7]{6} 160000 )/.test(line)` leaves that path exactly as it was. listAuthoredPaths now returns null because startHead === endHead (landedOn). So this is a pre-existing gap the change does not worsen, not a new 'appears authored' regression."}]}
```
