# Session 5: sweep

Model: anthropic/claude-opus-5-5 (high). Time: 4.9 min. Tokens: 38 input, 1218110 cached, 22593 output.

## Prompt

````markdown
You are the last reviewer of pull request #37755 in pingdotgg/t3code. Other reviewers already went through the change; their candidates are listed below. Your job is the gaps: find the defects that are not on that list. Another reviewer verifies every candidate afterwards, so a wrong candidate costs nothing and a missed bug is the expensive mistake. Return every candidate with a nameable failure scenario, even when you are unsure.

# Pull request

ci(mobile): share one local build action across preview and store builds

Mobile builds ran on four workflows that each carried their own copy of the same steps: the Xcode/Java/ccache toolchain, dependency install, `eas env:pull`, `eas build --local`, the checkout-credential cleanup (pasted 8 times), and the build-tag push. A fix in one copy missed the others; the macOS `awk` break in [#37746](https://github.com/pingdotgg/t3code/pull/37746) was one of these.

**Shared actions**
- `.github/actions/eas-local-build`: toolchain, install, environment pull, and `eas build --local` for either platform. `cache: "false"` turns off the sticky disk and EAS cache for fork code. R2 source-map credentials reach only the build step, as before.
- `.github/actions/drop-checkout-credentials`: the one cleanup, used by the preview, fork preview, production, and dev-client workflows.
- `.github/actions/record-build-tag`: preview and store builds push their tag the same way. It treats an existing tag as recorded (or replaces it for expired iOS preview records) and retries GitHub's occasional server-side ref failures. Previously only the store builds retried.

The fork workflow loads these actions from its trusted main checkout (`.trusted`), never from the PR. Upload, submit, and ABI checks stay in each workflow.

**iOS store builds are always local.** Since `MOBILE_IOS_LOCAL_BUILDS` was set on 2026-11-15, the local iOS store build ran 18 times: 15 passed, 2 were cancelled, and 1 failed on a `pod install` error in that commit. This removes the EAS cloud path: the manual cloud step, the variable checks, and the reconcile fallback. The repository variable is now unused and can be deleted.

**Not changed:** the showcase screenshot build. It builds `APP_VARIANT=production` with capture-only native settings, so the cached development client cannot replace it.

Verification: YAML parses, actionlint reports only the existing Blacksmith runner labels and `concurrency.queue`, and all action shell steps pass `bash -n`. `record-build-tag` was run against a local bare remote for four cases: a new annotated tag, an existing tag without replace, replace, and a lightweight tag. The workflows themselves only run on GitHub. The next labeled mobile PR exercises the preview path, and the next native-changing merge exercises the store path.

🤖 Generated with [Claude Code](https://claude.com/claude-code)


# Repository

The working directory is pingdotgg/t3code at commit 209f7842acc670b6fcdd858d726b42cb45dc0834, the head of this pull request. The branch `main` is at 15271c8d00875d2fb03a71cf8dec778273c19cdd, where the pull request starts. The changes to review are `git diff main...HEAD`, shown under "Diff" below. You can read any file, run commands and tests, read the git history and use the web. GitHub and its mirrors are blocked. `rg` (ripgrep) is installed. Dependencies are installed: when a suspicion can be tested, write a few lines under `/tmp/hunt` or a small test beside the code and run it with the repository's test runner, then delete what you added.

# Diff

```diff
diff --git a/.github/actions/drop-checkout-credentials/action.yml b/.github/actions/drop-checkout-credentials/action.yml
new file mode 100644
index 0000000000..c9fe8759ec
--- /dev/null
+++ b/.github/actions/drop-checkout-credentials/action.yml
@@ -0,0 +1,31 @@
+name: Drop checkout credentials
+description: Removes the token actions/checkout leaves behind, so later steps can run dependency and build scripts.
+
+# checkout keeps the token in a file under RUNNER_TEMP that .git/config includes, so
+# both go. `persist-credentials: false` fails in this repo: its cleanup runs `git
+# submodule foreach`, which stops at the vendored gitlinks under .repos (no .gitmodules).
+runs:
+  using: composite
+  steps:
+    - name: Drop checkout credentials
+      shell: bash
+      run: |
+        for dir in . .trusted; do
+          [ -e "$dir/.git" ] || continue
+          git -C "$dir" config --local --get-regexp '^includeif\..*\.path$' | while read -r key file; do
+            rm -f "$file"
+            git -C "$dir" config --local --unset-all "$key"
+          done
+          git -C "$dir" config --local --name-only --get-regexp '^http\..*\.extraheader$' | while read -r key; do
+            git -C "$dir" config --local --unset-all "$key"
+          done
+          if git -C "$dir" config --local --get-regexp 'extraheader|includeif'; then
+            echo "::error::checkout credentials are still configured in $dir"
+            exit 1
+          fi
+        done
+        rm -f "$RUNNER_TEMP"/git-credentials-*.config
+        if ls "$RUNNER_TEMP"/git-credentials-*.config 2>/dev/null; then
+          echo "::error::a checkout credential file is still present"
+          exit 1
+        fi
diff --git a/.github/actions/eas-local-build/action.yml b/.github/actions/eas-local-build/action.yml
new file mode 100644
index 0000000000..6963c48d6c
--- /dev/null
+++ b/.github/actions/eas-local-build/action.yml
@@ -0,0 +1,188 @@
+name: EAS local build
+description: Installs the toolchain and mobile dependencies, then runs `eas build --local` on this runner.
+
+inputs:
+  platform:
+    description: android or ios
+    required: true
+  profile:
+    description: eas.json build profile
+    required: true
+  environment:
+    description: EAS environment to pull, preview or production
+    required: true
+  expo-token:
+    description: Expo token for that environment
+    required: true
+  output:
+    description: Path the build artifact is written to
+    required: true
+  cache:
+    description: "false for untrusted code: no sticky disk and no EAS cache, so nothing it writes reaches trusted builds"
+    default: "true"
+  sourcemaps-r2:
+    description: R2 credentials for the eas-build-on-success source map upload; EAS secrets don't reach local builds
+    default: ""
+
+runs:
+  using: composite
+  steps:
+    - name: Prepare Android build cache
+      if: inputs.platform == 'android' && inputs.cache == 'true'
+      shell: bash
+      env:
+        CACHE_NAME: ${{ inputs.environment == 'production' && 'store' || 'preview' }}
+      run: |
+        cache="$HOME/.cache/t3-android-$CACHE_NAME"
+        {
+          echo "GRADLE_USER_HOME=$cache/gradle"
+          echo "CCACHE_DIR=$cache/ccache"
+          echo "CCACHE_MAXSIZE=5G"
+          # Gradle installs the NDK fresh each run, so key on the compiler's version, not its mtime.
+          echo "CCACHE_COMPILERCHECK=%compiler% -v"
+          echo "pnpm_config_store_dir=$cache/pnpm-store"
+          # eas build --local copies the project here. A fixed path keeps
+          # ccache keys stable, and the same disk as the store lets pnpm hardlink.
+          echo "EAS_LOCAL_BUILD_WORKINGDIR=$cache/eas-build"
+          echo "CCACHE_BASEDIR=$cache/eas-build"
+          # CMake (3.17+) reads these, and AGP passes Gradle's environment through.
+          echo "CMAKE_C_COMPILER_LAUNCHER=ccache"
+          echo "CMAKE_CXX_COMPILER_LAUNCHER=ccache"
+        } >> "$GITHUB_ENV"
+
+    - name: Mount Android build cache
+      if: inputs.platform == 'android' && inputs.cache == 'true'
+      uses: useblacksmith/stickydisk@3f6be1451e3cad893b778bc93495c80452a5da26 # v1.7.2
+      with:
+        key: ${{ github.repository }}-android-${{ inputs.environment == 'production' && 'store' || 'preview' }}-build
+        path: ~/.cache/t3-android-${{ inputs.environment == 'production' && 'store' || 'preview' }}
+
+    - name: Configure Gradle and ccache
+      if: inputs.platform == 'android' && inputs.cache == 'true'
+      shell: bash
+      run: |
+        mkdir -p "$GRADLE_USER_HOME" "$CCACHE_DIR"
+        rm -rf "$EAS_LOCAL_BUILD_WORKINGDIR"
+        # No daemon: nothing should hold the sticky disk open when it is committed.
+        printf 'org.gradle.caching=true\norg.gradle.daemon=false\n' > "$GRADLE_USER_HOME/gradle.properties"
+        sudo sed -i 's|http://|https://|g' /etc/apt/blacksmith-ubuntu-mirrors.txt /etc/apt/sources.list.d/ubuntu.sources
+        sudo apt-get update -qq && sudo apt-get install -y -qq ccache
+        ccache --zero-stats
+
+    # Matches the EAS build image in eas.json.
+    - name: Select Xcode 27.1
+      if: inputs.platform == 'ios'
+      shell: bash
+      run: |
+        xcode=/Applications/Xcode_27.1.app
+        if [ ! -d "$xcode" ]; then
+          ls -d /Applications/Xcode*.app
+          echo "::error::Xcode 27.1 is not on this runner."
+          exit 1
+        fi
+        sudo xcode-select -s "$xcode/Contents/Developer"
+        xcodebuild -version
+        echo "- Xcode: \`$(basename "$xcode")\`" >> "$GITHUB_STEP_SUMMARY"
+
+    # EAS's credentials step fails to import the distribution certificate without it.
+    - name: Install Apple WWDR G3 intermediate
+      if: inputs.platform == 'ios'
+      shell: bash
+      run: |
+        curl -fsSL -o "$RUNNER_TEMP/AppleWWDRCAG3.cer" https://www.apple.com/certificateauthority/AppleWWDRCAG3.cer
+        sudo security add-certificates -k /Library/Keychains/System.keychain "$RUNNER_TEMP/AppleWWDRCAG3.cer" || true
+        security find-certificate -c "Apple Worldwide Developer Relations" /Library/Keychains/System.keychain | grep -m1 labl
+
+    - name: Setup Node
+      uses: actions/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c38 # v6.5.0
+      with:
+        node-version-file: package.json
+
+    - name: Enable corepack
+      shell: bash
+      run: |
+        npm install --global corepack@latest
+        corepack enable
+        pnpm --version
+
+    # EAS commands load app.config.ts, whose plugins must resolve. Keep install
+    # scripts: some download native assets that the build's fingerprint check hashes.
+    - name: Install mobile dependencies
+      shell: bash
+      run: pnpm install --frozen-lockfile --prefer-offline --filter=@t3tools/mobile...
+
+    - name: Setup Java
+      if: inputs.platform == 'android'
+      uses: actions/setup-java@b6effb05e454b25005698d916606bdc6ffcbf961 # v5.7.0
+      with:
+        distribution: temurin
+        java-version: 17
+
+    - name: Setup EAS
+      uses: expo/expo-github-action@c7b66a9c327a43a8fa7c0158e7f30d6040d2481e # v8.2.1
+      with:
+        eas-version: latest
+        eas-cache: ${{ inputs.cache }}
+        token: ${{ inputs.expo-token }}
+        # npm, not pnpm: this only installs eas-cli into the action's own
+        # tool dir, and pnpm 11 hard-fails that install on dtrace-provider's
+        # ignored build script (no allowBuilds config outside the repo).
+        packager: npm
+
+    - name: Build tools
+      if: inputs.platform == 'ios'
+      shell: bash
+      run: |
+        command -v pod || sudo gem install cocoapods --no-document
+        command -v fastlane || brew install fastlane
+        pod --version
+        fastlane --version | tail -1
+
+    # EAS commands skip dotenv, and the Android fingerprint hashes this file.
+    - name: Pull ${{ inputs.environment }} environment variables
+      shell: bash
+      working-directory: apps/mobile
+      env:
+        EXPO_TOKEN: ${{ inputs.expo-token }}
+        ENVIRONMENT: ${{ inputs.environment }}
+        PLATFORM: ${{ inputs.platform }}
+      run: |
+        eas env:pull "$ENVIRONMENT" --non-interactive
+        node --input-type=module <<'NODE'
+        import { appendFileSync, readFileSync } from "node:fs";
+        import { parseEnv } from "node:util";
+        const env = parseEnv(readFileSync(".env.local", "utf8"));
+        const googleServicesFile = env.T3CODE_ANDROID_GOOGLE_SERVICES_FILE;
+        if (!googleServicesFile && process.env.PLATFORM === "android") {
+          throw new Error(`T3CODE_ANDROID_GOOGLE_SERVICES_FILE is missing from the ${process.env.ENVIRONMENT} environment`);
+        }
+        if (googleServicesFile) {
+          appendFileSync(process.env.GITHUB_ENV, `T3CODE_ANDROID_GOOGLE_SERVICES_FILE=${googleServicesFile}\n`);
+        }
+        NODE
+
+    - name: Build
+      shell: bash
+      working-directory: apps/mobile
+      env:
+        EXPO_TOKEN: ${{ inputs.expo-token }}
+        MOBILE_SOURCEMAPS_R2: ${{ inputs.sourcemaps-r2 }}
+        PLATFORM: ${{ inputs.platform }}
+        PROFILE: ${{ inputs.profile }}
+        OUTPUT: ${{ inputs.output }}
+      run: |
+        if [ "$PLATFORM" = "ios" ]; then
+          # A real path: /var -> /private/var symlinks break the expo-widgets bundle step.
+          export EAS_LOCAL_BUILD_WORKINGDIR="$RUNNER_TEMP/eas-build"
+        fi
+        eas build --local --platform "$PLATFORM" --profile "$PROFILE" --non-interactive --output "$OUTPUT"
+
+    - name: Report ccache
+      if: inputs.platform == 'android' && inputs.cache == 'true'
+      shell: bash
+      run: |
+        {
+          echo '```'
+          ccache --show-stats
+          echo '```'
+        } >> "$GITHUB_STEP_SUMMARY"
diff --git a/.github/actions/record-build-tag/action.yml b/.github/actions/record-build-tag/action.yml
new file mode 100644
index 0000000000..5fe2d8c4b0
--- /dev/null
+++ b/.github/actions/record-build-tag/action.yml
@@ -0,0 +1,55 @@
+name: Record build tag
+description: Pushes the tag that tells later runs a build for this fingerprint exists.
+
+inputs:
+  tag:
+    description: Tag name, without refs/tags/
+    required: true
+  message:
+    description: Annotated tag message; empty makes a lightweight tag
+    default: ""
+  replace:
+    description: "true replaces an existing tag; otherwise an existing tag counts as recorded"
+    default: "false"
+  token:
+    description: Token with contents write
+    required: true
+
+runs:
+  using: composite
+  steps:
+    - name: Record build tag
+      shell: bash
+      env:
+        TAG: ${{ inputs.tag }}
+        MESSAGE: ${{ inputs.message }}
+        REPLACE: ${{ inputs.replace }}
+        GH_TOKEN: ${{ inputs.token }}
+      run: |
+        git config user.name "github-actions[bot]"
+        git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
+        remote="https://x-access-token:${GH_TOKEN}@github.com/${GITHUB_REPOSITORY}.git"
+        # GitHub occasionally fails ref writes server-side ("fatal error in commit_refs").
+        for attempt in 1 2 3; do
+          old="$(git ls-remote "$remote" "refs/tags/$TAG" | while read -r sha ref; do
+            if [ "$ref" = "refs/tags/$TAG" ]; then echo "$sha"; fi
+          done)"
+          if [ -n "$old" ] && [ "$REPLACE" != "true" ]; then
+            echo "$TAG exists."
+            exit 0
+          fi
+          if [ -n "$MESSAGE" ]; then
+            git tag -f -a "$TAG" -m "$MESSAGE"
+          else
+            git tag -f "$TAG"
+          fi
+          # An empty lease means the tag must not exist yet.
+          if git push --force-with-lease="refs/tags/$TAG:$old" "$remote" "refs/tags/$TAG"; then
+            exit 0
+          fi
+          if [ "$attempt" = 3 ]; then
+            echo "::error::Could not push $TAG."
+            exit 1
+          fi
+          sleep $((attempt * 15))
+        done
diff --git a/.github/workflows/mobile-dev-client.yml b/.github/workflows/mobile-dev-client.yml
index b3e11c1ed6..2fd6ed9b1c 100644
--- a/.github/workflows/mobile-dev-client.yml
+++ b/.github/workflows/mobile-dev-client.yml
@@ -105,24 +105,9 @@ jobs:
           echo "::error::$sha is not the head of a branch in $GITHUB_REPOSITORY and not on main; build it locally."
           exit 1
 
-      # The build runs dependency scripts; it gets no token. checkout keeps the token in a
-      # file under RUNNER_TEMP that .git/config includes, so both go. `persist-credentials:
-      # false` fails here: its cleanup runs `git submodule foreach`, which stops at the
-      # vendored gitlinks under .repos (no .gitmodules entry).
+      # The steps below run dependency and build scripts; they get no token.
       - name: Drop checkout credentials
-        run: |
-          git config --local --get-regexp '^includeif\..*\.path$' | while read -r key file; do
-            rm -f "$file"
-            git config --local --unset-all "$key"
-          done
-          git config --local --name-only --get-regexp '^http\..*\.extraheader$' | while read -r key; do
-            git config --local --unset-all "$key"
-          done
-          rm -f "$RUNNER_TEMP"/git-credentials-*.config
-          if git config --local --get-regexp 'extraheader|includeif' || ls "$RUNNER_TEMP"/git-credentials-*.config 2>/dev/null; then
-            echo "::error::checkout credentials are still present"
-            exit 1
-          fi
+        uses: ./.github/actions/drop-checkout-credentials
 
       - name: Prepare build directories
         run: |
@@ -254,24 +239,9 @@ jobs:
           echo "::error::$sha is not the head of a branch in $GITHUB_REPOSITORY and not on main; build it locally."
           exit 1
 
-      # The build runs dependency scripts; it gets no token. checkout keeps the token in a
-      # file under RUNNER_TEMP that .git/config includes, so both go. `persist-credentials:
-      # false` fails here: its cleanup runs `git submodule foreach`, which stops at the
-      # vendored gitlinks under .repos (no .gitmodules entry).
+      # The steps below run dependency and build scripts; they get no token.
       - name: Drop checkout credentials
-        run: |
-          git config --local --get-regexp '^includeif\..*\.path$' | while read -r key file; do
-            rm -f "$file"
-            git config --local --unset-all "$key"
-          done
-          git config --local --name-only --get-regexp '^http\..*\.extraheader$' | while read -r key; do
-            git config --local --unset-all "$key"
-          done
-          rm -f "$RUNNER_TEMP"/git-credentials-*.config
-          if git config --local --get-regexp 'extraheader|includeif' || ls "$RUNNER_TEMP"/git-credentials-*.config 2>/dev/null; then
-            echo "::error::checkout credentials are still present"
-            exit 1
-          fi
+        uses: ./.github/actions/drop-checkout-credentials
 
       - name: Setup dependencies
         uses: ./.github/actions/setup-ci-deps
diff --git a/.github/workflows/mobile-eas-preview-fork.yml b/.github/workflows/mobile-eas-preview-fork.yml
index dc06871822..890bd0c2ae 100644
--- a/.github/workflows/mobile-eas-preview-fork.yml
+++ b/.github/workflows/mobile-eas-preview-fork.yml
@@ -87,40 +87,20 @@ jobs:
           fetch-depth: 0
           # No sparse-checkout: see mobile-eas-preview.yml.
 
-      # The comment script comes from main, not from the PR.
+      # Scripts and actions come from main, not from the PR.
       - name: Checkout trusted scripts
         if: steps.expo-token.outputs.present == 'true'
         uses: actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803 # v6.1.0
         with:
           path: .trusted
-          sparse-checkout: .github/scripts
+          sparse-checkout: |
+            .github/scripts
+            .github/actions
 
-      # The steps below run the PR's dependency and build scripts; they get no token.
-      # checkout keeps it in a file under RUNNER_TEMP that .git/config includes, so both
-      # go. Asking checkout not to persist it fails here: that cleanup runs `git submodule
-      # foreach`, which stops at the vendored gitlinks under .repos (no .gitmodules entry).
+      # The steps below run dependency and build scripts; they get no token.
       - name: Drop checkout credentials
         if: steps.expo-token.outputs.present == 'true'
-        run: |
-          for dir in . .trusted; do
-            [ -e "$dir/.git" ] || continue
-            git -C "$dir" config --local --get-regexp '^includeif\..*\.path$' | while read -r key file; do
-              rm -f "$file"
-              git -C "$dir" config --local --unset-all "$key"
-            done
-            git -C "$dir" config --local --name-only --get-regexp '^http\..*\.extraheader$' | while read -r key; do
-              git -C "$dir" config --local --unset-all "$key"
-            done
-            if git -C "$dir" config --local --get-regexp 'extraheader|includeif'; then
-              echo "::error::checkout credentials are still configured in $dir"
-              exit 1
-            fi
-          done
-          rm -f "$RUNNER_TEMP"/git-credentials-*.config
-          if ls "$RUNNER_TEMP"/git-credentials-*.config 2>/dev/null; then
-            echo "::error::a checkout credential file is still present"
-            exit 1
-          fi
+        uses: ./.trusted/.github/actions/drop-checkout-credentials
 
       # No caches: pull_request_target saves them under main's scope, where
       # trusted workflows with other secrets would restore what PR code wrote.
@@ -268,91 +248,37 @@ jobs:
           ref: ${{ github.event.pull_request.head.sha }}
           fetch-depth: 0
 
-      # The comment script comes from main, not from the PR.
+      # Scripts and actions come from main, not from the PR.
       - name: Checkout trusted scripts
         uses: actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803 # v6.1.0
         with:
           path: .trusted
-          sparse-checkout: .github/scripts
+          sparse-checkout: |
+            .github/scripts
+            .github/actions
 
-      # The steps below run the PR's dependency and build scripts; they get no token.
-      # checkout keeps it in a file under RUNNER_TEMP that .git/config includes, so both
-      # go. Asking checkout not to persist it fails here: that cleanup runs `git submodule
-      # foreach`, which stops at the vendored gitlinks under .repos (no .gitmodules entry).
+      # The steps below run dependency and build scripts; they get no token.
       - name: Drop checkout credentials
-        run: |
-          for dir in . .trusted; do
-            [ -e "$dir/.git" ] || continue
-            git -C "$dir" config --local --get-regexp '^includeif\..*\.path$' | while read -r key file; do
-              rm -f "$file"
-              git -C "$dir" config --local --unset-all "$key"
-            done
-            git -C "$dir" config --local --name-only --get-regexp '^http\..*\.extraheader$' | while read -r key; do
-              git -C "$dir" config --local --unset-all "$key"
-            done
-            if git -C "$dir" config --local --get-regexp 'extraheader|includeif'; then
-              echo "::error::checkout credentials are still configured in $dir"
-              exit 1
-            fi
-          done
-          rm -f "$RUNNER_TEMP"/git-credentials-*.config
-          if ls "$RUNNER_TEMP"/git-credentials-*.config 2>/dev/null; then
-            echo "::error::a checkout credential file is still present"
-            exit 1
-          fi
-
-      - name: Setup Node
-        uses: actions/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c38 # v6.5.0
-        with:
-          node-version-file: package.json
-
-      - name: Enable corepack
-        run: |
-          npm install --global corepack@latest
-          corepack enable
-          pnpm --version
+        uses: ./.trusted/.github/actions/drop-checkout-credentials
 
-      - name: Install mobile dependencies
-        run: pnpm install --frozen-lockfile --filter=@t3tools/mobile...
-
-      - name: Setup Java
-        uses: actions/setup-java@b6effb05e454b25005698d916606bdc6ffcbf961 # v5.7.0
+      # Cold: no sticky disk or EAS cache that trusted builds would restore.
+      - name: Build
+        uses: ./.trusted/.github/actions/eas-local-build
         with:
-          distribution: temurin
-          java-version: 17
-
-      - name: Setup EAS
-        uses: expo/expo-github-action@c7b66a9c327a43a8fa7c0158e7f30d6040d2481e # v8.2.1
-        with:
-          eas-version: latest
-          eas-cache: false
-          token: ${{ secrets.EXPO_PREVIEW_TOKEN }}
-          packager: npm
-
-      - name: Pull preview environment variables
-        working-directory: apps/mobile
-        env:
-          EXPO_TOKEN: ${{ secrets.EXPO_PREVIEW_TOKEN }}
-        run: |
-          eas env:pull preview --non-interactive
-          node --input-type=module <<'NODE'
-          import { appendFileSync, readFileSync } from "node:fs";
-          import { parseEnv } from "node:util";
-          const env = parseEnv(readFileSync(".env.local", "utf8"));
-          const googleServicesFile = env.T3CODE_ANDROID_GOOGLE_SERVICES_FILE;
-          if (googleServicesFile) {
-            appendFileSync(process.env.GITHUB_ENV, `T3CODE_ANDROID_GOOGLE_SERVICES_FILE=${googleServicesFile}\n`);
-          }
-          NODE
+          platform: android
+          profile: preview:dev
+          environment: preview
+          expo-token: ${{ secrets.EXPO_PREVIEW_TOKEN }}
+          output: ${{ runner.temp }}/t3code-preview.apk
+          cache: "false"
 
       - id: build
-        name: Build and upload
+        name: Upload
         working-directory: apps/mobile
         shell: bash
         env:
           EXPO_TOKEN: ${{ secrets.EXPO_PREVIEW_TOKEN }}
         run: |
-          eas build --local --platform android --profile preview:dev --non-interactive --output "$RUNNER_TEMP/t3code-preview.apk"
           eas upload --platform android --build-path "$RUNNER_TEMP/t3code-preview.apk" --fingerprint "$FINGERPRINT" --non-interactive --json | tee "$RUNNER_TEMP/upload.json"
           link="$(sed -n '/^{/,$p' "$RUNNER_TEMP/upload.json" | jq -r '.url // empty')"
           if [ -z "$link" ]; then
@@ -384,112 +310,37 @@ jobs:
           ref: ${{ github.event.pull_request.head.sha }}
           fetch-depth: 0
 
-      # The comment script comes from main, not from the PR.
+      # Scripts and actions come from main, not from the PR.
       - name: Checkout trusted scripts
         uses: actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803 # v6.1.0
         with:
           path: .trusted
-          sparse-checkout: .github/scripts
+          sparse-checkout: |
+            .github/scripts
+            .github/actions
 
-      # The steps below run the PR's dependency and build scripts; they get no token.
-      # checkout keeps it in a file under RUNNER_TEMP that .git/config includes, so both
-      # go. Asking checkout not to persist it fails here: that cleanup runs `git submodule
-      # foreach`, which stops at the vendored gitlinks under .repos (no .gitmodules entry).
+      # The steps below run dependency and build scripts; they get no token.
       - name: Drop checkout credentials
-        run: |
-          for dir in . .trusted; do
-            [ -e "$dir/.git" ] || continue
-            git -C "$dir" config --local --get-regexp '^includeif\..*\.path$' | while read -r key file; do
-              rm -f "$file"
-              git -C "$dir" config --local --unset-all "$key"
-            done
-            git -C "$dir" config --local --name-only --get-regexp '^http\..*\.extraheader$' | while read -r key; do
-              git -C "$dir" config --local --unset-all "$key"
-            done
-            if git -C "$dir" config --local --get-regexp 'extraheader|includeif'; then
-              echo "::error::checkout credentials are still configured in $dir"
-              exit 1
-            fi
-          done
-          rm -f "$RUNNER_TEMP"/git-credentials-*.config
-          if ls "$RUNNER_TEMP"/git-credentials-*.config 2>/dev/null; then
-            echo "::error::a checkout credential file is still present"
-            exit 1
-          fi
-
-      - name: Select Xcode 27.1
-        run: |
-          xcode=/Applications/Xcode_27.1.app
-          if [ ! -d "$xcode" ]; then
-            ls -d /Applications/Xcode*.app
-            echo "::error::Xcode 27.1 is not on this runner."
-            exit 1
-          fi
-          sudo xcode-select -s "$xcode/Contents/Developer"
-          xcodebuild -version
-          echo "- Xcode: \`$(basename "$xcode")\`" >> "$GITHUB_STEP_SUMMARY"
-
-      # EAS's credentials step fails to import the distribution certificate without it.
-      - name: Install Apple WWDR G3 intermediate
-        run: |
-          curl -fsSL -o "$RUNNER_TEMP/AppleWWDRCAG3.cer" https://www.apple.com/certificateauthority/AppleWWDRCAG3.cer
-          sudo security add-certificates -k /Library/Keychains/System.keychain "$RUNNER_TEMP/AppleWWDRCAG3.cer" || true
-          security find-certificate -c "Apple Worldwide Developer Relations" /Library/Keychains/System.keychain | grep -m1 labl
-
-      - name: Setup Node
-        uses: actions/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c38 # v6.5.0
-        with:
-          node-version-file: package.json
-
-      - name: Enable corepack
-        run: |
-          npm install --global corepack@latest
-          corepack enable
-          pnpm --version
-
-      - name: Install mobile dependencies
-        run: pnpm install --frozen-lockfile --filter=@t3tools/mobile...
+        uses: ./.trusted/.github/actions/drop-checkout-credentials
 
-      - name: Setup EAS
-        uses: expo/expo-github-action@c7b66a9c327a43a8fa7c0158e7f30d6040d2481e # v8.2.1
+      # Cold: no sticky disk or EAS cache that trusted builds would restore.
+      - name: Build
+        uses: ./.trusted/.github/actions/eas-local-build
         with:
-          eas-version: latest
-          eas-cache: false
-          token: ${{ secrets.EXPO_PREVIEW_TOKEN }}
-          packager: npm
-
-      - name: Build tools
-        run: |
-          command -v pod || sudo gem install cocoapods --no-document
-          command -v fastlane || brew install fastlane
-          pod --version
-          fastlane --version | tail -1
-
-      - name: Pull preview environment variables
-        working-directory: apps/mobile
-        env:
-          EXPO_TOKEN: ${{ secrets.EXPO_PREVIEW_TOKEN }}
-        run: |
-          eas env:pull preview --non-interactive
-          node --input-type=module <<'NODE'
-          import { appendFileSync, readFileSync } from "node:fs";
-          import { parseEnv } from "node:util";
-          const env = parseEnv(readFileSync(".env.local", "utf8"));
-          const googleServicesFile = env.T3CODE_ANDROID_GOOGLE_SERVICES_FILE;
-          if (googleServicesFile) {
-            appendFileSync(process.env.GITHUB_ENV, `T3CODE_ANDROID_GOOGLE_SERVICES_FILE=${googleServicesFile}\n`);
-          }
-          NODE
+          platform: ios
+          profile: preview:dev
+          environment: preview
+          expo-token: ${{ secrets.EXPO_PREVIEW_TOKEN }}
+          output: ${{ runner.temp }}/t3code-preview.ipa
+          cache: "false"
 
       - id: build
-        name: Build and upload
+        name: Upload
         working-directory: apps/mobile
         shell: bash
         env:
           EXPO_TOKEN: ${{ secrets.EXPO_PREVIEW_TOKEN }}
         run: |
-          export EAS_LOCAL_BUILD_WORKINGDIR="$RUNNER_TEMP/eas-build"
-          eas build --local --platform ios --profile preview:dev --non-interactive --output "$RUNNER_TEMP/t3code-preview.ipa"
           eas upload --platform ios --build-path "$RUNNER_TEMP/t3code-preview.ipa" --fingerprint "$FINGERPRINT" --non-interactive --json | tee "$RUNNER_TEMP/upload.json"
           link="$(sed -n '/^{/,$p' "$RUNNER_TEMP/upload.json" | jq -r '.url // empty')"
           if [ -z "$link" ]; then
diff --git a/.github/workflows/mobile-eas-preview.yml b/.github/workflows/mobile-eas-preview.yml
index 7bc68234e3..53061f25e9 100644
--- a/.github/workflows/mobile-eas-preview.yml
+++ b/.github/workflows/mobile-eas-preview.yml
@@ -47,32 +47,10 @@ jobs:
         with:
           fetch-depth: 0
 
-      # The steps below run the PR's dependency and build scripts; they get no token.
-      # checkout keeps it in a file under RUNNER_TEMP that .git/config includes, so both
-      # go. Asking checkout not to persist it fails here: that cleanup runs `git submodule
-      # foreach`, which stops at the vendored gitlinks under .repos (no .gitmodules entry).
+      # The steps below run dependency and build scripts; they get no token.
       - name: Drop checkout credentials
         if: steps.expo-token.outputs.present == 'true'
-        run: |
-          for dir in . .trusted; do
-            [ -e "$dir/.git" ] || continue
-            git -C "$dir" config --local --get-regexp '^includeif\..*\.path$' | while read -r key file; do
-              rm -f "$file"
-              git -C "$dir" config --local --unset-all "$key"
-            done
-            git -C "$dir" config --local --name-only --get-regexp '^http\..*\.extraheader$' | while read -r key; do
-              git -C "$dir" config --local --unset-all "$key"
-            done
-            if git -C "$dir" config --local --get-regexp 'extraheader|includeif'; then
-              echo "::error::checkout credentials are still configured in $dir"
-              exit 1
-            fi
-          done
-          rm -f "$RUNNER_TEMP"/git-credentials-*.config
-          if ls "$RUNNER_TEMP"/git-credentials-*.config 2>/dev/null; then
-            echo "::error::a checkout credential file is still present"
-            exit 1
-          fi
+        uses: ./.github/actions/drop-checkout-credentials
 
       - name: Setup Vite+
         if: steps.expo-token.outputs.present == 'true'
@@ -191,32 +169,10 @@ jobs:
         with:
           fetch-depth: 0
 
-      # The steps below run the PR's dependency and build scripts; they get no token.
-      # checkout keeps it in a file under RUNNER_TEMP that .git/config includes, so both
-      # go. Asking checkout not to persist it fails here: that cleanup runs `git submodule
-      # foreach`, which stops at the vendored gitlinks under .repos (no .gitmodules entry).
+      # The steps below run dependency and build scripts; they get no token.
       - name: Drop checkout credentials
         if: steps.expo-token.outputs.present == 'true'
-        run: |
-          for dir in . .trusted; do
-            [ -e "$dir/.git" ] || continue
-            git -C "$dir" config --local --get-regexp '^includeif\..*\.path$' | while read -r key file; do
-              rm -f "$file"
-              git -C "$dir" config --local --unset-all "$key"
-            done
-            git -C "$dir" config --local --name-only --get-regexp '^http\..*\.extraheader$' | while read -r key; do
-              git -C "$dir" config --local --unset-all "$key"
-            done
-            if git -C "$dir" config --local --get-regexp 'extraheader|includeif'; then
-              echo "::error::checkout credentials are still configured in $dir"
-              exit 1
-            fi
-          done
-          rm -f "$RUNNER_TEMP"/git-credentials-*.config
-          if ls "$RUNNER_TEMP"/git-credentials-*.config 2>/dev/null; then
-            echo "::error::a checkout credential file is still present"
-            exit 1
-          fi
+        uses: ./.github/actions/drop-checkout-credentials
 
       - name: Setup Vite+
         if: steps.expo-token.outputs.present == 'true'
@@ -330,124 +286,27 @@ jobs:
             echo "link=$(git tag -l --format='%(contents:subject)' "$BUILD_TAG")" >> "$GITHUB_OUTPUT"
           fi
 
-      # The steps below run the PR's dependency and build scripts; they get no token.
-      # checkout keeps it in a file under RUNNER_TEMP that .git/config includes, so both
-      # go. Asking checkout not to persist it fails here: that cleanup runs `git submodule
-      # foreach`, which stops at the vendored gitlinks under .repos (no .gitmodules entry).
+      # The steps below run dependency and build scripts; they get no token.
       - name: Drop checkout credentials
-        run: |
-          for dir in . .trusted; do
-            [ -e "$dir/.git" ] || continue
-            git -C "$dir" config --local --get-regexp '^includeif\..*\.path$' | while read -r key file; do
-              rm -f "$file"
-              git -C "$dir" config --local --unset-all "$key"
-            done
-            git -C "$dir" config --local --name-only --get-regexp '^http\..*\.extraheader$' | while read -r key; do
-              git -C "$dir" config --local --unset-all "$key"
-            done
-            if git -C "$dir" config --local --get-regexp 'extraheader|includeif'; then
-              echo "::error::checkout credentials are still configured in $dir"
-              exit 1
-            fi
-          done
-          rm -f "$RUNNER_TEMP"/git-credentials-*.config
-          if ls "$RUNNER_TEMP"/git-credentials-*.config 2>/dev/null; then
-            echo "::error::a checkout credential file is still present"
-            exit 1
-          fi
+        uses: ./.github/actions/drop-checkout-credentials
 
-      - name: Prepare build directories
-        if: steps.record.outputs.built != 'true'
-        run: |
-          cache="$HOME/.cache/t3-android-preview"
-          {
-            echo "GRADLE_USER_HOME=$cache/gradle"
-            echo "CCACHE_DIR=$cache/ccache"
-            echo "CCACHE_MAXSIZE=5G"
-            # Gradle installs the NDK fresh each run, so key on the compiler's version, not its mtime.
-            echo "CCACHE_COMPILERCHECK=%compiler% -v"
-            echo "pnpm_config_store_dir=$cache/pnpm-store"
-            # eas build --local copies the project here. A fixed path keeps
-            # ccache keys stable, and the same disk as the store lets pnpm hardlink.
-            echo "EAS_LOCAL_BUILD_WORKINGDIR=$cache/eas-build"
-            echo "CCACHE_BASEDIR=$cache/eas-build"
-            echo "CMAKE_C_COMPILER_LAUNCHER=ccache"
-            echo "CMAKE_CXX_COMPILER_LAUNCHER=ccache"
-          } >> "$GITHUB_ENV"
-
-      - name: Mount build cache
+      - name: Build
         if: steps.record.outputs.built != 'true'
-        uses: useblacksmith/stickydisk@3f6be1451e3cad893b778bc93495c80452a5da26 # v1.7.2
+        uses: ./.github/actions/eas-local-build
         with:
-          key: ${{ github.repository }}-android-preview-build
-          path: ~/.cache/t3-android-preview
-
-      - name: Configure Gradle and ccache
-        if: steps.record.outputs.built != 'true'
-        run: |
-          mkdir -p "$GRADLE_USER_HOME" "$CCACHE_DIR"
-          rm -rf "$EAS_LOCAL_BUILD_WORKINGDIR"
-          # No daemon: nothing should hold the sticky disk open when it is committed.
-          printf 'org.gradle.caching=true\norg.gradle.daemon=false\n' > "$GRADLE_USER_HOME/gradle.properties"
-          sudo sed -i 's|http://|https://|g' /etc/apt/blacksmith-ubuntu-mirrors.txt /etc/apt/sources.list.d/ubuntu.sources
-          sudo apt-get update -qq && sudo apt-get install -y -qq ccache
-          ccache --zero-stats
-
-      - name: Setup Node
-        if: steps.record.outputs.built != 'true'
-        uses: actions/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c38 # v6.5.0
-        with:
-          node-version-file: package.json
-
-      - name: Enable corepack
-        if: steps.record.outputs.built != 'true'
-        run: |
-          npm install --global corepack@latest
-          corepack enable
-          pnpm --version
-
-      - name: Install mobile dependencies
-        if: steps.record.outputs.built != 'true'
-        run: pnpm install --frozen-lockfile --prefer-offline --filter=@t3tools/mobile...
-
-      - name: Setup Java
-        if: steps.record.outputs.built != 'true'
-        uses: actions/setup-java@b6effb05e454b25005698d916606bdc6ffcbf961 # v5.7.0
-        with:
-          distribution: temurin
-          java-version: 17
-
-      - name: Setup EAS
-        if: steps.record.outputs.built != 'true'
-        uses: expo/expo-github-action@c7b66a9c327a43a8fa7c0158e7f30d6040d2481e # v8.2.1
-        with:
-          eas-version: latest
-          token: ${{ secrets.EXPO_PREVIEW_TOKEN }}
-          packager: npm
-
-      - name: Pull preview environment variables
-        if: steps.record.outputs.built != 'true'
-        working-directory: apps/mobile
-        run: |
-          eas env:pull preview --non-interactive
-          node --input-type=module <<'NODE'
-          import { appendFileSync, readFileSync } from "node:fs";
-          import { parseEnv } from "node:util";
-          const env = parseEnv(readFileSync(".env.local", "utf8"));
-          const googleServicesFile = env.T3CODE_ANDROID_GOOGLE_SERVICES_FILE;
-          if (googleServicesFile) {
-            appendFileSync(process.env.GITHUB_ENV, `T3CODE_ANDROID_GOOGLE_SERVICES_FILE=${googleServicesFile}\n`);
-          }
-          NODE
+          platform: android
+          profile: preview:dev
+          environment: preview
+          expo-token: ${{ secrets.EXPO_PREVIEW_TOKEN }}
+          output: ${{ runner.temp }}/t3code-preview.apk
 
       # `eas upload` hosts the APK on EAS and returns the page testers install from.
       - id: build
-        name: Build and upload
+        name: Upload
         if: steps.record.outputs.built != 'true'
         working-directory: apps/mobile
         shell: bash
         run: |
-          eas build --local --platform android --profile preview:dev --non-interactive --output "$RUNNER_TEMP/t3code-preview.apk"
           eas upload --platform android --build-path "$RUNNER_TEMP/t3code-preview.apk" --fingerprint "$FINGERPRINT" --non-interactive --json | tee "$RUNNER_TEMP/upload.json"
           link="$(sed -n '/^{/,$p' "$RUNNER_TEMP/upload.json" | jq -r '.url // empty')"
           if [ -z "$link" ]; then
@@ -455,25 +314,16 @@ jobs:
             exit 1
           fi
           echo "link=$link" >> "$GITHUB_OUTPUT"
-          {
-            echo "### Android preview client for \`$FINGERPRINT\`: $link"
-            echo '```'
-            ccache --show-stats
-            echo '```'
-          } >> "$GITHUB_STEP_SUMMARY"
+          echo "### Android preview client for \`$FINGERPRINT\`: $link" >> "$GITHUB_STEP_SUMMARY"
 
       # The tag is the record later runs look up; its message is the install link.
       - name: Record build
         if: steps.record.outputs.built != 'true'
-        env:
-          LINK: ${{ steps.build.outputs.link }}
-          GH_TOKEN: ${{ github.token }}
-        run: |
-          git config user.name "github-actions[bot]"
-          git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
-          git tag -a "$BUILD_TAG" -m "$LINK"
-          # Only this step has the token; the checkout's copy was removed before the build.
-          git push "https://x-access-token:${GH_TOKEN}@github.com/${GITHUB_REPOSITORY}.git" "refs/tags/$BUILD_TAG"
+        uses: ./.github/actions/record-build-tag
+        with:
+          tag: ${{ env.BUILD_TAG }}
+          message: ${{ steps.build.outputs.link }}
+          token: ${{ github.token }}
 
   ios-build:
     name: iOS preview client
@@ -520,104 +370,27 @@ jobs:
             fi
           fi
 
-      # The steps below run the PR's dependency and build scripts; they get no token.
-      # checkout keeps it in a file under RUNNER_TEMP that .git/config includes, so both
-      # go. Asking checkout not to persist it fails here: that cleanup runs `git submodule
-      # foreach`, which stops at the vendored gitlinks under .repos (no .gitmodules entry).
+      # The steps below run dependency and build scripts; they get no token.
       - name: Drop checkout credentials
-        run: |
-          for dir in . .trusted; do
-            [ -e "$dir/.git" ] || continue
-            git -C "$dir" config --local --get-regexp '^includeif\..*\.path$' | while read -r key file; do
-              rm -f "$file"
-              git -C "$dir" config --local --unset-all "$key"
-            done
-            git -C "$dir" config --local --name-only --get-regexp '^http\..*\.extraheader$' | while read -r key; do
-              git -C "$dir" config --local --unset-all "$key"
-            done
-            if git -C "$dir" config --local --get-regexp 'extraheader|includeif'; then
-              echo "::error::checkout credentials are still configured in $dir"
-              exit 1
-            fi
-          done
-          rm -f "$RUNNER_TEMP"/git-credentials-*.config
-          if ls "$RUNNER_TEMP"/git-credentials-*.config 2>/dev/null; then
-            echo "::error::a checkout credential file is still present"
-            exit 1
-          fi
-
-      - name: Select Xcode 27.1
-        if: steps.record.outputs.built != 'true'
-        run: |
-          xcode=/Applications/Xcode_27.1.app
-          if [ ! -d "$xcode" ]; then
-            ls -d /Applications/Xcode*.app
-            echo "::error::Xcode 27.1 is not on this runner."
-            exit 1
-          fi
-          sudo xcode-select -s "$xcode/Contents/Developer"
-          xcodebuild -version
-          echo "- Xcode: \`$(basename "$xcode")\`" >> "$GITHUB_STEP_SUMMARY"
+        uses: ./.github/actions/drop-checkout-credentials
 
-      # EAS's credentials step fails to import the distribution certificate without it.
-      - name: Install Apple WWDR G3 intermediate
+      - name: Build
         if: steps.record.outputs.built != 'true'
-        run: |
-          curl -fsSL -o "$RUNNER_TEMP/AppleWWDRCAG3.cer" https://www.apple.com/certificateauthority/AppleWWDRCAG3.cer
-          sudo security add-certificates -k /Library/Keychains/System.keychain "$RUNNER_TEMP/AppleWWDRCAG3.cer" || true
-          security find-certificate -c "Apple Worldwide Developer Relations" /Library/Keychains/System.keychain | grep -m1 labl
-
-      - name: Enable corepack
-        if: steps.record.outputs.built != 'true'
-        run: |
-          npm install --global corepack@latest
-          corepack enable
-          pnpm --version
-
-      - name: Install mobile dependencies
-        if: steps.record.outputs.built != 'true'
-        run: pnpm install --frozen-lockfile --prefer-offline --filter=@t3tools/mobile...
-
-      - name: Setup EAS
-        if: steps.record.outputs.built != 'true'
-        uses: expo/expo-github-action@c7b66a9c327a43a8fa7c0158e7f30d6040d2481e # v8.2.1
+        uses: ./.github/actions/eas-local-build
         with:
-          eas-version: latest
-          token: ${{ secrets.EXPO_PREVIEW_TOKEN }}
-          packager: npm
-
-      - name: Build tools
-        if: steps.record.outputs.built != 'true'
-        run: |
-          command -v pod || sudo gem install cocoapods --no-document
-          command -v fastlane || brew install fastlane
-          pod --version
-          fastlane --version | tail -1
-
-      - name: Pull preview environment variables
-        if: steps.record.outputs.built != 'true'
-        working-directory: apps/mobile
-        run: |
-          eas env:pull preview --non-interactive
-          node --input-type=module <<'NODE'
-          import { appendFileSync, readFileSync } from "node:fs";
-          import { parseEnv } from "node:util";
-          const env = parseEnv(readFileSync(".env.local", "utf8"));
-          const googleServicesFile = env.T3CODE_ANDROID_GOOGLE_SERVICES_FILE;
-          if (googleServicesFile) {
-            appendFileSync(process.env.GITHUB_ENV, `T3CODE_ANDROID_GOOGLE_SERVICES_FILE=${googleServicesFile}\n`);
-          }
-          NODE
+          platform: ios
+          profile: preview:dev
+          environment: preview
+          expo-token: ${{ secrets.EXPO_PREVIEW_TOKEN }}
+          output: ${{ runner.temp }}/t3code-preview.ipa
 
       # EAS hosts the signed client and returns its install page.
       - id: build
-        name: Build and upload
+        name: Upload
         if: steps.record.outputs.built != 'true'
         working-directory: apps/mobile
         shell: bash
         run: |
-          export EAS_LOCAL_BUILD_WORKINGDIR="$RUNNER_TEMP/eas-build"
-          eas build --local --platform ios --profile preview:dev --non-interactive --output "$RUNNER_TEMP/t3code-preview.ipa"
           eas upload --platform ios --build-path "$RUNNER_TEMP/t3code-preview.ipa" --fingerprint "$FINGERPRINT" --non-interactive --json | tee "$RUNNER_TEMP/upload.json"
           link="$(sed -n '/^{/,$p' "$RUNNER_TEMP/upload.json" | jq -r '.url // empty')"
           if [ -z "$link" ]; then
@@ -625,28 +398,30 @@ jobs:
             exit 1
           fi
           echo "link=$link" >> "$GITHUB_OUTPUT"
-          {
-            echo "### iOS preview client for \`$FINGERPRINT\`: $link"
-          } >> "$GITHUB_STEP_SUMMARY"
+          echo "### iOS preview client for \`$FINGERPRINT\`: $link" >> "$GITHUB_STEP_SUMMARY"
 
       # The tag stores the install link and provisioning-profile expiry.
-      - name: Record build
+      - id: profile
+        name: Read the provisioning profile
         if: steps.record.outputs.built != 'true'
         env:
           LINK: ${{ steps.build.outputs.link }}
-          GH_TOKEN: ${{ github.token }}
         run: |
-          git config user.name "github-actions[bot]"
-          git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
           profile_path="$(unzip -Z -1 "$RUNNER_TEMP/t3code-preview.ipa" | grep -E '^Payload/[^/]+\.app/embedded\.mobileprovision$')"
-          test -n "$profile_path"
           unzip -p "$RUNNER_TEMP/t3code-preview.ipa" "$profile_path" > "$RUNNER_TEMP/preview.mobileprovision"
           security cms -D -i "$RUNNER_TEMP/preview.mobileprovision" > "$RUNNER_TEMP/preview-profile.plist"
           record="$(node .github/scripts/mobile-ios-preview-record.cjs create "$LINK" "$RUNNER_TEMP/preview-profile.plist")"
-          old_tag="$(git rev-parse -q --verify "refs/tags/$BUILD_TAG" || true)"
-          git tag -f -a "$BUILD_TAG" -m "$record"
-          # Only this step has the token; the checkout's copy was removed before the build.
-          git push --force-with-lease="refs/tags/$BUILD_TAG:$old_tag" "https://x-access-token:${GH_TOKEN}@github.com/${GITHUB_REPOSITORY}.git" "refs/tags/$BUILD_TAG"
+          echo "record=$record" >> "$GITHUB_OUTPUT"
+
+      # Replaces an expired record for the same fingerprint.
+      - name: Record build
+        if: steps.record.outputs.built != 'true'
+        uses: ./.github/actions/record-build-tag
+        with:
+          tag: ${{ env.BUILD_TAG }}
+          message: ${{ steps.profile.outputs.record }}
+          replace: "true"
+          token: ${{ github.token }}
 
   comment:
     name: Mobile preview comment
diff --git a/.github/workflows/mobile-eas-production.yml b/.github/workflows/mobile-eas-production.yml
index cdabb1e4b7..fe4d7456ac 100644
--- a/.github/workflows/mobile-eas-production.yml
+++ b/.github/workflows/mobile-eas-production.yml
@@ -7,10 +7,8 @@ name: Mobile EAS Production
 # runner, with corepack pinning pnpm 10.24 in eas.json, local == build.
 #
 # Every merge reconciles native fingerprints and publishes matching OTAs.
-# Android store builds run here with `eas build --local` on Blacksmith (the
-# android job). iOS builds run on EAS unless the MOBILE_IOS_LOCAL_BUILDS
-# repository variable is `true`, which moves them to the ios job the same way.
-# Local builds never appear in `eas build:list`, so each finished local build
+# Store builds run here with `eas build --local` on Blacksmith (the android and
+# ios jobs). Local builds never appear in `eas build:list`, so each finished build
 # pushes a mobile-android-build/<version>/<fingerprint> or
 # mobile-ios-build/<profile>/<version>/<fingerprint> tag that the reconcile reads.
 # iOS prereleases use the testflight profile (3.0.0); App Store binaries use
@@ -253,17 +251,9 @@ jobs:
             echo "> Apple closes an iOS release train after App Store approval. Before building iOS, confirm \`$version\` is newer than the approved App Store version."
           } >> "$GITHUB_STEP_SUMMARY"
 
-      - name: Build and submit iOS (manual)
-        if: steps.expo-token.outputs.present == 'true' && github.event_name == 'workflow_dispatch' && inputs.mode == 'build' && inputs.platform != 'android' && vars.MOBILE_IOS_LOCAL_BUILDS != 'true'
-        working-directory: apps/mobile
-        env:
-          EXPO_TOKEN: ${{ secrets.EXPO_PRODUCTION_TOKEN }}
-          MOBILE_BUILD_PROFILE: ${{ inputs.profile || 'production' }}
-        run: eas build --platform ios --profile "$MOBILE_BUILD_PROFILE" --auto-submit --non-interactive --no-wait
-
       - id: ios_manual
         name: Queue iOS build (manual)
-        if: steps.expo-token.outputs.present == 'true' && github.event_name == 'workflow_dispatch' && inputs.mode == 'build' && inputs.platform != 'android' && vars.MOBILE_IOS_LOCAL_BUILDS == 'true'
+        if: steps.expo-token.outputs.present == 'true' && github.event_name == 'workflow_dispatch' && inputs.mode == 'build' && inputs.platform != 'android'
         working-directory: apps/mobile
         env:
           EXPO_TOKEN: ${{ secrets.EXPO_PRODUCTION_TOKEN }}
@@ -351,7 +341,6 @@ jobs:
         working-directory: apps/mobile
         env:
           EXPO_TOKEN: ${{ secrets.EXPO_PRODUCTION_TOKEN }}
-          IOS_LOCAL_BUILDS: ${{ vars.MOBILE_IOS_LOCAL_BUILDS == 'true' }}
         run: |
           failed=0
           message="$(git log -1 --pretty=%s | head -c 120) ($(git rev-parse --short=9 HEAD))"
@@ -374,19 +363,16 @@ jobs:
             latest_version="$(eas build:list --platform "$platform" --build-profile "$profile" --limit 1 --json --non-interactive | jq -r '.[0].appVersion // "none"')"
             # Local builds (the android and ios jobs) record each build as a tag;
             # EAS records still count for builds made before that.
-            tag_prefix=""
             if [ "$platform" = "android" ]; then
               tag_prefix="mobile-android-build"
-            elif [ "$IOS_LOCAL_BUILDS" = "true" ]; then
+            else
               tag_prefix="mobile-ios-build/$profile"
             fi
-            if [ -n "$tag_prefix" ]; then
-              if [ -n "$(git tag -l "$tag_prefix/*/$hash")" ]; then
-                finished=$((finished + 1))
-              fi
-              if [ -n "$(git tag -l "$tag_prefix/$version/*")" ]; then
-                latest_version="$version"
-              fi
+            if [ -n "$(git tag -l "$tag_prefix/*/$hash")" ]; then
+              finished=$((finished + 1))
+            fi
+            if [ -n "$(git tag -l "$tag_prefix/$version/*")" ]; then
+              latest_version="$version"
             fi
 
             if [ "$finished" -gt 0 ]; then
@@ -441,23 +427,14 @@ jobs:
               echo ":building_construction: android: building and submitting $version in the Android store build job ($reason)" >> "$GITHUB_STEP_SUMMARY"
               continue
             fi
-            if [ "$platform" = "ios" ] && [ "$IOS_LOCAL_BUILDS" = "true" ]; then
-              {
-                echo "ios_build=true"
-                echo "ios_profile=$profile"
-                echo "ios_fingerprint=$hash"
-                echo "ios_version=$version"
-                echo "ios_sha=$(git rev-parse HEAD)"
-              } >> "$GITHUB_OUTPUT"
-              echo ":building_construction: ios/$profile: building and submitting $version in the iOS store build job ($reason)" >> "$GITHUB_STEP_SUMMARY"
-              continue
-            fi
-            if eas build --platform "$platform" --profile "$profile" --auto-submit --non-interactive --no-wait; then
-              echo ":building_construction: $platform: scheduled production build and submission for $version ($reason)" >> "$GITHUB_STEP_SUMMARY"
-            else
-              failed=1
-              echo ":x: $platform: production build or submission failed for $version" >> "$GITHUB_STEP_SUMMARY"
-            fi
+            {
+              echo "ios_build=true"
+              echo "ios_profile=$profile"
+              echo "ios_fingerprint=$hash"
+              echo "ios_version=$version"
+              echo "ios_sha=$(git rev-parse HEAD)"
+            } >> "$GITHUB_OUTPUT"
+            echo ":building_construction: ios/$profile: building and submitting $version in the iOS store build job ($reason)" >> "$GITHUB_STEP_SUMMARY"
           done
           exit "$failed"
 
@@ -476,9 +453,9 @@ jobs:
             fi
           done
 
-  # `eas build --local` on Blacksmith, ARM-only, without release lint (see the
-  # production profile in eas.json), with Gradle, ccache, and pnpm state on a
-  # sticky disk. Its own concurrency group keeps later OTAs from waiting on it.
+  # ARM-only, without release lint (see the production profile in eas.json),
+  # with Gradle, ccache, and pnpm state on a sticky disk. Its own concurrency
+  # group keeps later OTAs from waiting on it.
   android:
     name: Android store build
     needs: production
@@ -503,20 +480,9 @@ jobs:
           ref: ${{ needs.production.outputs.android_sha }}
           fetch-depth: 0
 
-      # Dependency scripts and the build run in this job; only Record build gets a token.
-      # persist-credentials: false would clean up via `git submodule foreach`, which fails on .repos gitlinks.
+      # The steps below run dependency and build scripts; they get no token.
       - name: Drop checkout credentials
-        run: |
-          git config --local --unset-all http.https://github.com/.extraheader || true
-          { git config --local --name-only --get-regexp '^includeif\.' || true; } | while read -r key; do
-            path=$(git config --local --get "$key")
-            git config --local --unset-all "$key"
-            case "$path" in "$RUNNER_TEMP"/*) rm -f "$path" ;; esac
-          done
-          if git config --local --get-regexp '^(http\..*\.extraheader|includeif\.)'; then
-            echo "::error::Checkout credentials are still configured"
-            exit 1
-          fi
+        uses: ./.github/actions/drop-checkout-credentials
 
       # A queued run can follow a build of the same fingerprint; manual runs always build.
       - id: record
@@ -529,111 +495,22 @@ jobs:
             echo ":white_check_mark: android: \`$BUILD_TAG\` was built by an earlier run" >> "$GITHUB_STEP_SUMMARY"
           fi
 
-      - name: Prepare build directories
-        if: steps.record.outputs.built != 'true'
-        run: |
-          cache="$HOME/.cache/t3-android-store"
-          {
-            echo "GRADLE_USER_HOME=$cache/gradle"
-            echo "CCACHE_DIR=$cache/ccache"
-            echo "CCACHE_MAXSIZE=5G"
-            # Gradle installs the NDK fresh each run, so key on the compiler's version, not its mtime.
-            echo "CCACHE_COMPILERCHECK=%compiler% -v"
-            echo "pnpm_config_store_dir=$cache/pnpm-store"
-            # eas build --local copies the project here. A fixed path keeps
-            # ccache keys stable, and the same disk as the store lets pnpm hardlink.
-            echo "EAS_LOCAL_BUILD_WORKINGDIR=$cache/eas-build"
-            echo "CCACHE_BASEDIR=$cache/eas-build"
-            # CMake (3.17+) reads these, and AGP passes Gradle's environment through.
-            echo "CMAKE_C_COMPILER_LAUNCHER=ccache"
-            echo "CMAKE_CXX_COMPILER_LAUNCHER=ccache"
-          } >> "$GITHUB_ENV"
-
-      - name: Mount build cache
-        if: steps.record.outputs.built != 'true'
-        uses: useblacksmith/stickydisk@3f6be1451e3cad893b778bc93495c80452a5da26 # v1.7.2
-        with:
-          key: ${{ github.repository }}-android-store-build
-          path: ~/.cache/t3-android-store
-
-      - name: Configure Gradle and ccache
-        if: steps.record.outputs.built != 'true'
-        run: |
-          mkdir -p "$GRADLE_USER_HOME" "$CCACHE_DIR"
-          rm -rf "$EAS_LOCAL_BUILD_WORKINGDIR"
-          # No daemon: nothing should hold the sticky disk open when it is committed.
-          printf 'org.gradle.caching=true\norg.gradle.daemon=false\n' > "$GRADLE_USER_HOME/gradle.properties"
-          sudo sed -i 's|http://|https://|g' /etc/apt/blacksmith-ubuntu-mirrors.txt /etc/apt/sources.list.d/ubuntu.sources
-          sudo apt-get update -qq && sudo apt-get install -y -qq ccache
-          ccache --zero-stats
-
-      - name: Setup Node
-        if: steps.record.outputs.built != 'true'
-        uses: actions/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c38 # v6.5.0
-        with:
-          node-version-file: package.json
-
-      - name: Enable corepack
-        if: steps.record.outputs.built != 'true'
-        run: |
-          npm install --global corepack@latest
-          corepack enable
-          pnpm --version
-
-      # EAS commands load app.config.ts, whose plugins must resolve. Keep install
-      # scripts: some download native assets that the build's fingerprint check hashes.
-      - name: Install mobile dependencies
-        if: steps.record.outputs.built != 'true'
-        run: pnpm install --frozen-lockfile --prefer-offline --filter=@t3tools/mobile...
-
-      - name: Setup Java
-        if: steps.record.outputs.built != 'true'
-        uses: actions/setup-java@b6effb05e454b25005698d916606bdc6ffcbf961 # v5.7.0
-        with:
-          distribution: temurin
-          java-version: 17
-
-      - name: Setup EAS
+      - name: Build
         if: steps.record.outputs.built != 'true'
-        uses: expo/expo-github-action@c7b66a9c327a43a8fa7c0158e7f30d6040d2481e # v8.2.1
+        uses: ./.github/actions/eas-local-build
         with:
-          eas-version: latest
-          token: ${{ secrets.EXPO_PRODUCTION_TOKEN }}
-          packager: npm
-
-      - name: Pull production environment variables
-        if: steps.record.outputs.built != 'true'
-        working-directory: apps/mobile
-        run: |
-          eas env:pull production --non-interactive
-          node --input-type=module <<'NODE'
-          import { appendFileSync, readFileSync } from "node:fs";
-          import { parseEnv } from "node:util";
-          const env = parseEnv(readFileSync(".env.local", "utf8"));
-          const googleServicesFile = env.T3CODE_ANDROID_GOOGLE_SERVICES_FILE;
-          if (!googleServicesFile) {
-            throw new Error("T3CODE_ANDROID_GOOGLE_SERVICES_FILE is missing from the production environment");
-          }
-          appendFileSync(process.env.GITHUB_ENV, `T3CODE_ANDROID_GOOGLE_SERVICES_FILE=${googleServicesFile}\n`);
-          NODE
-
-      - name: Build
+          platform: android
+          profile: production
+          environment: production
+          expo-token: ${{ secrets.EXPO_PRODUCTION_TOKEN }}
+          output: ${{ runner.temp }}/t3code.aab
+          sourcemaps-r2: ${{ secrets.MOBILE_SOURCEMAPS_R2 }}
+
+      - name: Check ABIs
         if: steps.record.outputs.built != 'true'
-        working-directory: apps/mobile
-        env:
-          # EAS secret variables don't reach local builds; the eas-build-on-success
-          # hook needs these to upload the bundle's source map.
-          MOBILE_SOURCEMAPS_R2: ${{ secrets.MOBILE_SOURCEMAPS_R2 }}
         run: |
-          eas build --local --platform android --profile production --non-interactive --output "$RUNNER_TEMP/t3code.aab"
           abis="$(unzip -Z1 "$RUNNER_TEMP/t3code.aab" | sed -n 's|^base/lib/\([^/]*\)/.*|\1|p' | sort -u | paste -sd, -)"
-          {
-            echo "### Android $BUILD_TAG"
-            echo "- ABIs: \`$abis\`"
-            echo '```'
-            ccache --show-stats
-            echo '```'
-          } >> "$GITHUB_STEP_SUMMARY"
+          echo "### Android $BUILD_TAG: \`$abis\`" >> "$GITHUB_STEP_SUMMARY"
           if [ "$abis" != "arm64-v8a,armeabi-v7a" ]; then
             echo "::error::Expected only ARM native libraries in the AAB, found $abis"
             exit 1
@@ -658,30 +535,16 @@ jobs:
       # pushed, the next merge rebuilds with a new build number; nothing is lost.
       - name: Record build
         if: steps.record.outputs.built != 'true'
-        env:
-          GH_TOKEN: ${{ github.token }}
+        uses: ./.github/actions/record-build-tag
+        with:
+          tag: ${{ env.BUILD_TAG }}
+          token: ${{ github.token }}
+
+      - name: Summarize
+        if: steps.record.outputs.built != 'true'
         run: |
-          sha="$(git rev-parse HEAD)"
-          # GitHub occasionally fails ref writes server-side ("fatal error in commit_refs").
-          for attempt in 1 2 3; do
-            if gh api "repos/$GITHUB_REPOSITORY/git/ref/tags/$BUILD_TAG" >/dev/null 2>&1; then
-              echo "$BUILD_TAG exists."
-              break
-            fi
-            if gh api "repos/$GITHUB_REPOSITORY/git/refs" -f ref="refs/tags/$BUILD_TAG" -f sha="$sha" >/dev/null; then
-              break
-            fi
-            if [ "$attempt" = 3 ]; then
-              echo "::error::Submitted, but could not create $BUILD_TAG; the next merge will rebuild."
-              exit 1
-            fi
-            sleep $((attempt * 15))
-          done
           echo ":rocket: android: submitted and recorded \`$BUILD_TAG\`" >> "$GITHUB_STEP_SUMMARY"
 
-  # Off unless the MOBILE_IOS_LOCAL_BUILDS repository variable is `true`; the
-  # production job only sets ios_build then. Xcode 27.1 matches the EAS build
-  # image in eas.json.
   # No sticky disk: it mounts ext4 and only works on Linux runners.
   ios:
     name: iOS store build
@@ -708,20 +571,9 @@ jobs:
           ref: ${{ needs.production.outputs.ios_sha }}
           fetch-depth: 0
 
-      # Dependency scripts and the build run in this job; only Record build gets a token.
-      # persist-credentials: false would clean up via `git submodule foreach`, which fails on .repos gitlinks.
+      # The steps below run dependency and build scripts; they get no token.
       - name: Drop checkout credentials
-        run: |
-          git config --local --unset-all http.https://github.com/.extraheader || true
-          { git config --local --name-only --get-regexp '^includeif\.' || true; } | while read -r key; do
-            path=$(git config --local --get "$key")
-            git config --local --unset-all "$key"
-            case "$path" in "$RUNNER_TEMP"/*) rm -f "$path" ;; esac
-          done
-          if git config --local --get-regexp '^(http\..*\.extraheader|includeif\.)'; then
-            echo "::error::Checkout credentials are still configured"
-            exit 1
-          fi
+        uses: ./.github/actions/drop-checkout-credentials
 
       # A queued run can follow a build of the same fingerprint; manual runs always build.
       - id: record
@@ -734,78 +586,16 @@ jobs:
             echo ":white_check_mark: ios: \`$BUILD_TAG\` was built by an earlier run" >> "$GITHUB_STEP_SUMMARY"
           fi
 
-      - name: Select Xcode 27.1
-        if: steps.record.outputs.built != 'true'
-        run: |
-          xcode=/Applications/Xcode_27.1.app
-          if [ ! -d "$xcode" ]; then
-            ls -d /Applications/Xcode*.app
-            echo "::error::Xcode 27.1 is not on this runner."
-            exit 1
-          fi
-          sudo xcode-select -s "$xcode/Contents/Developer"
-          xcodebuild -version
-          echo "- Xcode: \`$(basename "$xcode")\`" >> "$GITHUB_STEP_SUMMARY"
-
-      # EAS's credentials step fails to import the distribution certificate without it.
-      - name: Install Apple WWDR G3 intermediate
-        if: steps.record.outputs.built != 'true'
-        run: |
-          curl -fsSL -o "$RUNNER_TEMP/AppleWWDRCAG3.cer" https://www.apple.com/certificateauthority/AppleWWDRCAG3.cer
-          sudo security add-certificates -k /Library/Keychains/System.keychain "$RUNNER_TEMP/AppleWWDRCAG3.cer" || true
-          security find-certificate -c "Apple Worldwide Developer Relations" /Library/Keychains/System.keychain | grep -m1 labl
-
-      - name: Setup Node
-        if: steps.record.outputs.built != 'true'
-        uses: actions/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c38 # v6.5.0
-        with:
-          node-version-file: package.json
-
-      - name: Enable corepack
-        if: steps.record.outputs.built != 'true'
-        run: |
-          npm install --global corepack@latest
-          corepack enable
-          pnpm --version
-
-      # EAS commands load app.config.ts, whose plugins must resolve. Keep install
-      # scripts: some download native assets that the build's fingerprint check hashes.
-      - name: Install mobile dependencies
-        if: steps.record.outputs.built != 'true'
-        run: pnpm install --frozen-lockfile --prefer-offline --filter=@t3tools/mobile...
-
-      - name: Setup EAS
-        if: steps.record.outputs.built != 'true'
-        uses: expo/expo-github-action@c7b66a9c327a43a8fa7c0158e7f30d6040d2481e # v8.2.1
-        with:
-          eas-version: latest
-          token: ${{ secrets.EXPO_PRODUCTION_TOKEN }}
-          packager: npm
-
-      - name: Build tools
-        if: steps.record.outputs.built != 'true'
-        run: |
-          command -v pod || sudo gem install cocoapods --no-document
-          command -v fastlane || brew install fastlane
-          pod --version
-          fastlane --version | tail -1
-
-      - name: Pull production environment variables
-        if: steps.record.outputs.built != 'true'
-        working-directory: apps/mobile
-        run: eas env:pull production --non-interactive
-
       - name: Build
         if: steps.record.outputs.built != 'true'
-        working-directory: apps/mobile
-        env:
-          # EAS secret variables don't reach local builds; the eas-build-on-success
-          # hook needs these to upload the bundle's source map.
-          MOBILE_SOURCEMAPS_R2: ${{ secrets.MOBILE_SOURCEMAPS_R2 }}
-        run: |
-          # A real path: /var -> /private/var symlinks break the expo-widgets bundle step.
-          export EAS_LOCAL_BUILD_WORKINGDIR="$RUNNER_TEMP/eas-build"
-          eas build --local --platform ios --profile "$PROFILE" --non-interactive --output "$RUNNER_TEMP/t3code.ipa"
+        uses: ./.github/actions/eas-local-build
+        with:
+          platform: ios
+          profile: ${{ env.PROFILE }}
+          environment: production
+          expo-token: ${{ secrets.EXPO_PRODUCTION_TOKEN }}
+          output: ${{ runner.temp }}/t3code.ipa
+          sourcemaps-r2: ${{ secrets.MOBILE_SOURCEMAPS_R2 }}
 
       - name: Submit to App Store Connect
         if: steps.record.outputs.built != 'true'
@@ -816,23 +606,12 @@ jobs:
       # pushed, the next merge rebuilds with a new build number; nothing is lost.
       - name: Record build
         if: steps.record.outputs.built != 'true'
-        env:
-          GH_TOKEN: ${{ github.token }}
+        uses: ./.github/actions/record-build-tag
+        with:
+          tag: ${{ env.BUILD_TAG }}
+          token: ${{ github.token }}
+
+      - name: Summarize
+        if: steps.record.outputs.built != 'true'
         run: |
-          sha="$(git rev-parse HEAD)"
-          # GitHub occasionally fails ref writes server-side ("fatal error in commit_refs").
-          for attempt in 1 2 3; do
-            if gh api "repos/$GITHUB_REPOSITORY/git/ref/tags/$BUILD_TAG" >/dev/null 2>&1; then
-              echo "$BUILD_TAG exists."
-              break
-            fi
-            if gh api "repos/$GITHUB_REPOSITORY/git/refs" -f ref="refs/tags/$BUILD_TAG" -f sha="$sha" >/dev/null; then
-              break
-            fi
-            if [ "$attempt" = 3 ]; then
-              echo "::error::Submitted, but could not create $BUILD_TAG; the next merge will rebuild."
-              exit 1
-            fi
-            sleep $((attempt * 15))
-          done
           echo ":rocket: ios: submitted and recorded \`$BUILD_TAG\`" >> "$GITHUB_STEP_SUMMARY"
```

# Already reported

[0] .github/actions/drop-checkout-credentials/action.yml:19 Credential cleanup fails when checkout uses include files
The composite step explicitly uses `shell: bash`, which runs with `-e -o pipefail` on GitHub Actions. When checkout stores its credential in an `includeIf` file, there is normally no local `http.*.extraheader` key: `git config --get-regexp` returns 1, so this pipeline fails the step before the final checks. The same problem affects the first pipeline when there is no includeIf key. I reproduced the no-match pipeline exiting 1 under the GitHub bash options. This can stop all four mobile workflows before they build.

[1] .github/workflows/mobile-dev-client.yml:110 Dispatching a build for an older commit cannot load the cleanup action
The workflow is dispatched from main with `inputs.ref` set to the commit whose native client is wanted. Checkout switches the workspace to that commit, so a commit predating this PR does not contain `./.github/actions/drop-checkout-credentials`; the local action fails to load before the build. This breaks remote cache-miss builds for older main commits and branches that have not incorporated this action. The iOS job has the same issue.

[2] .github/actions/record-build-tag/action.yml:34 Retry loop exits immediately if the remote tag lookup fails
If `git ls-remote` encounters a transient GitHub or network error, the command substitution returns a failure under the composite step's `bash -e -o pipefail`, terminating the step on the first attempt rather than reaching the retry loop. For store builds this happens after submission, leaving no record and causing a later reconciliation to rebuild and resubmit. The retry needs to cover lookup failures as well as push failures.

[3] .github/actions/eas-local-build/action.yml:156 Do not require the Android Google services file for preview builds
The shared action now throws when the preview environment lacks `T3CODE_ANDROID_GOOGLE_SERVICES_FILE`, although both previous Android preview build paths treated it as optional and `app.config.ts` also conditionally includes it. If the preview environment intentionally omits that production integration, same-repository and fork Android previews now fail before building. The existing production-only requirement should remain scoped to production.

[4] .github/actions/drop-checkout-credentials/action.yml:15 Allow credential patterns that have no matches
Composite steps explicitly using `shell: bash` run with pipefail. Therefore, either `git config --get-regexp` pipeline exits the step when its pattern has no matches. Checkout normally uses an includeif credential file rather than an extraheader, so the second pipeline fails after removing the include; a checkout without an include fails at the first pipeline. This blocks the preview, fork preview, store, and dev-client jobs before their builds. The replaced workflow steps used the default shell without pipefail. I reproduced the nonzero exit with an unmatched pattern under `bash -eo pipefail`.

[5] .github/workflows/mobile-dev-client.yml:110 Load the cleanup action independently of the requested build commit
A workflow_dispatch can request an older main commit or branch head, and checkout switches the workspace to that commit before resolving this local action. If that commit predates the new action, the runner cannot find its action.yml and the requested dev-client build fails on both platforms. The previous inline cleanup worked regardless of whether the requested commit contained this new action.

[6] .github/actions/record-build-tag/action.yml:33 Retry failures while looking up the remote tag
If `git ls-remote` encounters a transient network or GitHub ref-service error, pipefail makes the assignment fail and `bash -e` exits immediately, before the retry loop reaches its push or sleep. This affects both preview and submitted store builds; a store submission can succeed but be left unrecorded, causing a later merge to rebuild it. The previous store implementation continued its retry loop when the ref lookup failed.

[7] .github/actions/eas-local-build/action.yml:156 Preserve optional Google services configuration for preview builds
If the preview EAS environment omits `T3CODE_ANDROID_GOOGLE_SERVICES_FILE`, both same-repository and fork Android preview builds now fail before building. Previously those paths exported the value only when present, and app.config.ts permits it to be absent. Their preceding fingerprint and OTA steps still treat it as optional, so they can publish an update and then fail to produce its matching client. The mandatory check previously applied only to production.

[8] .github/workflows/mobile-dev-client.yml:110 Historical dev-client refs do not contain the new local action
A workflow dispatch can request an older main commit or branch head through inputs.ref. Checkout places that commit in the workspace, so the following local action is resolved from that commit, not from the workflow's current revision. Commits predating this change lack .github/actions/drop-checkout-credentials, causing both Android and iOS dev-client jobs to fail before building. This breaks the supported cache-miss path for developers working on older checkouts.

[9] .github/actions/eas-local-build/action.yml:156 Do not require production's Google services variable for preview builds
When the preview EAS environment has no T3CODE_ANDROID_GOOGLE_SERVICES_FILE, both fork and same-repository Android preview builds now fail here. Previously their environment-pull steps treated the variable as optional, as does apps/mobile/app.config.ts; the production build alone required it. The shared check applies that production precondition to preview callers as well.

[10] .github/actions/record-build-tag/action.yml:33 Retry failures while reading the remote tag too
If git ls-remote encounters a transient GitHub or network failure, its pipeline fails under the composite step's bash -e -o pipefail settings. The assignment exits the step immediately, before the retry loop can retry, so a successfully submitted store build remains unrecorded and a later merge can build and submit it again. The retry currently only handles failures from git push.

[11] .github/workflows/mobile-dev-client.yml:110 Historical dev-client dispatches cannot load the new cleanup action
A workflow_dispatch can request a commit on main from before this PR. Checkout switches the workspace to that commit, which does not contain .github/actions/drop-checkout-credentials, so the local action fails to load before either platform builds. The dispatch explicitly accepts historical main commits; previously the cleanup was inline in the running workflow.

[12] .github/actions/eas-local-build/action.yml:156 Android previews now require a previously optional Google services file
If the preview EAS environment has no T3CODE_ANDROID_GOOGLE_SERVICES_FILE, both same-repository and fork Android preview builds now fail before building. Previously both preview paths exported it only when present, and app.config.ts also treats it as optional. The new requirement was copied from production but applies to every Android environment.

[13] .github/actions/record-build-tag/action.yml:34 A failed remote lookup bypasses the tag retry loop
If git ls-remote encounters a transient GitHub or network error after a build has been submitted, bash's pipefail and errexit cause the assignment to fail and the action to exit immediately. None of the three attempts or their delays is reached, so the submitted build is left unrecorded and a later reconciliation can build and submit it again.

[14] .github/actions/record-build-tag/action.yml:47 Replacing an iOS preview record can overwrite a newer record
If another actor updates an expired iOS preview tag while this job is building, the action reads that newer tag immediately before pushing and uses it as its lease, then replaces it with this job's record. Previously the lease used the tag observed before the build, so a concurrent update caused the push to fail instead of silently overwriting the newer install link. The per-fingerprint workflow concurrency does not protect against an external tag writer.

# Your pass

Read the diff and the whole enclosing function of each hunk yourself. Do not re-report, re-derive or re-confirm anything on the list above; a candidate is new only when its trigger or its wrong result differs from every listed one. Use these ways of looking, and spend your time where the list is thin:

- Read every hunk of the diff. Then read the whole enclosing function of each hunk, not only the changed lines. For every line ask: what input, state, timing or platform makes this line wrong? Look for inverted or incomplete conditions, off-by-one, a missing await, a falsy value treated as absent, the wrong variable after a copy-paste, an error swallowed where it should propagate, a value read before it is set. Two principles apply everywhere: anything shown to a user or stored as a result must be computed from what happened, not from what was requested; and a stand-in for real code (a mock, stub or fixture) must behave like the thing it replaces in every way a test depends on.
- For every line the diff deletes or replaces, name the check or behavior it enforced, then find where the new code enforces it again. If nowhere, that is a candidate: a dropped guard, a lost error path, a narrowed validation, a deleted test case. Then apply the sibling principle: a guard that protects one way of reaching a state must protect every way of reaching it. For each guard the change adds or keeps, list the other paths that reach the same state and check each one.
- For every function the diff changes or adds, `rg` its name and list every caller and every callee. Read each caller: does the new precondition, return shape, error or ordering break it? Read each callee: does the change call something that cannot handle this input? Apply the specificity principle: a check must be as specific as the action it guards. When the code checks a general property and then performs a specific operation, enumerate every target that passes the check and confirm each supports that operation. Also look for code that is written and tested but reached by nothing in production.
- For every condition the change adds or changes, enumerate the states its inputs can be in and check each: absent, empty, default, repeated, stale, unauthorized, disabled, concurrent, reordered, partially failed. Three principles need a direct question each time they apply. Attribution: when several operations run together and one result is handled afterwards, the handler must know which operation it came from; ask what each possible source does to the handling, and whether a less important failure can hide a more important result. Aggregation: when a value is computed from several items, every decision about those items must use it; a decision that reads one item while a combined value exists is a candidate. Lifetime: state that belongs to one lifetime must start fresh when the next begins; anything kept in a longer-lived scope than the thing it describes is a candidate. Shared or saved state gets one more question: what else reads or writes it, and when?

Go through every changed file before you answer. Test code, mocks and evaluation harnesses are in scope.

# Rules

1. The evaluation is frozen at 2026-11-16T12:10:28-08:00, when this commit was pushed for review.
2. Do not read the review comments, discussion or later commits of pull request #37755, on GitHub or anywhere else.
3. Do not use content created after 2026-11-16T12:10:28-08:00.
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
I'm going through the repository files to spot gaps, and next I'm reading the workflows as they stand at HEAD.


```

**shell** (completed)

```sh
cd .github/workflows && wc -l mobile-*.yml && sed -n 1,140p mobile-eas-preview.yml
```

Output:

```
      50 mobile-android-apk.yml
     285 mobile-dev-client.yml
     380 mobile-eas-preview-fork.yml
     454 mobile-eas-preview.yml
     617 mobile-eas-production.yml
     144 mobile-fingerprint-check.yml
     189 mobile-fingerprint-label.yml
     183 mobile-showcase-screenshots.yml
    2302 total
name: Mobile EAS Preview

on:
  pull_request:
    types: [opened, reopened, synchronize, labeled]

jobs:
  ios:
    name: EAS Preview (iOS)
    if: |
      github.event.pull_request.head.repo.full_name == github.repository &&
      contains(github.event.pull_request.labels.*.name, '🚀 Mobile Continuous Deployment') &&
      (github.event.action != 'labeled' || github.event.label.name == '🚀 Mobile Continuous Deployment')
    runs-on: blacksmith-8vcpu-ubuntu-2404
    concurrency:
      group: mobile-eas-preview-ios-${{ github.event.pull_request.number }}
      cancel-in-progress: true
    permissions:
      contents: read
      pull-requests: write
    outputs:
      group: ${{ steps.update.outputs.group }}
      client: ${{ steps.client.outputs.link }}
      build: ${{ steps.client.outputs.build }}
      fingerprint: ${{ steps.client.outputs.fingerprint }}
    env:
      APP_VARIANT: preview
      NODE_OPTIONS: --max-old-space-size=8192
      MOBILE_VERSION_POLICY: fingerprint
      EXPO_TOKEN: ${{ secrets.EXPO_PREVIEW_TOKEN }}
      GH_TOKEN: ${{ github.token }}
      PR: ${{ github.event.pull_request.number }}
    steps:
      - id: expo-token
        name: Check for EXPO_PREVIEW_TOKEN
        run: |
          if [ -n "$EXPO_TOKEN" ]; then
            echo "present=true" >> "$GITHUB_OUTPUT"
          else
            echo "present=false" >> "$GITHUB_OUTPUT"
            echo "EXPO_PREVIEW_TOKEN is not available; skipping the iOS preview."
          fi

      - name: Checkout
        if: steps.expo-token.outputs.present == 'true'
        uses: actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803 # v6.1.0
        with:
          fetch-depth: 0

      # The steps below run dependency and build scripts; they get no token.
      - name: Drop checkout credentials
        if: steps.expo-token.outputs.present == 'true'
        uses: ./.github/actions/drop-checkout-credentials

      - name: Setup Vite+
        if: steps.expo-token.outputs.present == 'true'
        uses: voidzero-dev/setup-vp@250f29ce396baf5e8f24498e17c0dfdebabc26eb # v1.15.0
        with:
          node-version-file: package.json
          cache: true
          run-install: |
            args:
              - --filter=@t3tools/mobile...

      - name: Expose pnpm
        if: steps.expo-token.outputs.present == 'true'
        run: |
          pnpm_version="$(node --print "require('./package.json').packageManager.split('@').pop()")"
          vp_pnpm_bin="$HOME/.vite-plus/package_manager/pnpm/$pnpm_version/pnpm/bin"
          echo "$vp_pnpm_bin" >> "$GITHUB_PATH"
          "$vp_pnpm_bin/pnpm" --version

      - name: Setup EAS
        if: steps.expo-token.outputs.present == 'true'
        uses: expo/expo-github-action@c7b66a9c327a43a8fa7c0158e7f30d6040d2481e # v8.2.1
        with:
          eas-version: latest
          token: ${{ secrets.EXPO_PREVIEW_TOKEN }}
          packager: npm

      - name: Pull preview environment variables
        if: steps.expo-token.outputs.present == 'true'
        working-directory: apps/mobile
        run: |
          eas env:pull preview --non-interactive
          node --input-type=module <<'NODE'
          import { appendFileSync, readFileSync } from "node:fs";
          import { parseEnv } from "node:util";
          const env = parseEnv(readFileSync(".env.local", "utf8"));
          const googleServicesFile = env.T3CODE_ANDROID_GOOGLE_SERVICES_FILE;
          if (googleServicesFile) {
            appendFileSync(process.env.GITHUB_ENV, `T3CODE_ANDROID_GOOGLE_SERVICES_FILE=${googleServicesFile}\n`);
          }
          NODE

      # The same command the Expo action runs, so this is the runtime version the update gets.
      - id: clie
… (2522 more characters in traces.json.gz)
```

## Turn 2

**shell** (completed)

```sh
cd .github/workflows && sed -n 230,454p mobile-eas-preview.yml
```

Output:

```
            link="$(git tag -l --format='%(contents:subject)' "$tag")"
          else
            # A client EAS built before this job existed; expired ones are gone.
            link="$(eas build:list --platform android --build-profile preview:dev --runtime-version "$hash" --status finished --limit 5 --json --non-interactive \
              | sed -n '/^\[/,$p' \
              | jq -r --arg now "$(date -u +%Y-%m-%dT%H:%M:%SZ)" '[.[] | select((.expirationDate // "9999") > $now)][0] | select(. != null) | "https://expo.dev/accounts/pingdotgg/projects/t3-code/builds/\(.id)"')"
          fi
          echo "link=$link" >> "$GITHUB_OUTPUT"
          if [ -z "$link" ]; then echo "build=true" >> "$GITHUB_OUTPUT"; fi
          echo "android fingerprint \`$hash\`: ${link:-no client yet, building on Blacksmith}" >> "$GITHUB_STEP_SUMMARY"

      - id: update
        name: Publish the update
        if: steps.expo-token.outputs.present == 'true'
        working-directory: apps/mobile
        shell: bash
        run: |
          group="$(eas update --auto --branch "pr-$PR" --platform android --environment preview --non-interactive --json | sed -n '/^\[/,$p' | jq -er '.[0].group')"
          echo "group=$group" >> "$GITHUB_OUTPUT"

  android-build:
    name: Android preview client
    needs: android
    if: needs.android.outputs.build == 'true'
    runs-on: blacksmith-32vcpu-ubuntu-2404
    timeout-minutes: 60
    concurrency:
      # One build per fingerprint; a second PR with the same one finds the tag.
      group: mobile-android-preview-build-${{ needs.android.outputs.fingerprint }}
      cancel-in-progress: false
      queue: max
    permissions:
      contents: write # pushes the build record tag
      pull-requests: write
    outputs:
      client: ${{ steps.build.outputs.link || steps.record.outputs.link }}
    env:
      APP_VARIANT: preview
      NODE_OPTIONS: --max-old-space-size=8192
      MOBILE_VERSION_POLICY: fingerprint
      EXPO_TOKEN: ${{ secrets.EXPO_PREVIEW_TOKEN }}
      FINGERPRINT: ${{ needs.android.outputs.fingerprint }}
      BUILD_TAG: mobile-android-preview-build/${{ needs.android.outputs.fingerprint }}
      # Phones only: emulators use the development client from the native-client cache.
      ORG_GRADLE_PROJECT_reactNativeArchitectures: armeabi-v7a,arm64-v8a
    steps:
      - name: Checkout
        uses: actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803 # v6.1.0
        with:
          fetch-depth: 0

      - id: record
        name: Check build record
        run: |
          if git fetch --quiet origin "refs/tags/$BUILD_TAG:refs/tags/$BUILD_TAG" 2>/dev/null; then
            echo "built=true" >> "$GITHUB_OUTPUT"
            echo "link=$(git tag -l --format='%(contents:subject)' "$BUILD_TAG")" >> "$GITHUB_OUTPUT"
          fi

      # The steps below run dependency and build scripts; they get no token.
      - name: Drop checkout credentials
        uses: ./.github/actions/drop-checkout-credentials

      - name: Build
        if: steps.record.outputs.built != 'true'
        uses: ./.github/actions/eas-local-build
        with:
          platform: android
          profile: preview:dev
          environment: preview
          expo-token: ${{ secrets.EXPO_PREVIEW_TOKEN }}
          output: ${{ runner.temp }}/t3code-preview.apk

      # `eas upload` hosts the APK on EAS and returns the page testers install from.
      - id: build
        name: Upload
        if: steps.record.outputs.built != 'true'
        working-directory: apps/mobile
        shell: bash
        run: |
          eas upload --platform android --build-path "$RUNNER_TEMP/t3code-preview.apk" --fingerprint "$FINGERPRINT" --non-interactive --json | tee "$RUNNER_TEMP/upload.json"
          link="$(sed -n '/^{/,$p' "$RUNNER_TEMP/upload.json" | jq -r '.url // empty')"
          if [ -z "$link" ]; then
            echo "::error::eas upload returned no install link"
            exit 1
          fi
          echo "link=$link" >> "$GITHUB_OUTPUT"
 
… (5828 more characters in traces.json.gz)
```

**shell** (completed)

```sh
cd .github/workflows && git diff main...HEAD --stat; git show main:.github/workflows/mobile-eas-preview.yml | sed -n 330,460p
```

Output:

```
 .../actions/drop-checkout-credentials/action.yml   |  31 ++
 .github/actions/eas-local-build/action.yml         | 188 ++++++++++++
 .github/actions/record-build-tag/action.yml        |  55 ++++
 .github/workflows/mobile-dev-client.yml            |  38 +--
 .github/workflows/mobile-eas-preview-fork.yml      | 225 +++-----------
 .github/workflows/mobile-eas-preview.yml           | 313 +++----------------
 .github/workflows/mobile-eas-production.yml        | 335 ++++-----------------
 7 files changed, 417 insertions(+), 768 deletions(-)
            echo "link=$(git tag -l --format='%(contents:subject)' "$BUILD_TAG")" >> "$GITHUB_OUTPUT"
          fi

      # The steps below run the PR's dependency and build scripts; they get no token.
      # checkout keeps it in a file under RUNNER_TEMP that .git/config includes, so both
      # go. Asking checkout not to persist it fails here: that cleanup runs `git submodule
      # foreach`, which stops at the vendored gitlinks under .repos (no .gitmodules entry).
      - name: Drop checkout credentials
        run: |
          for dir in . .trusted; do
            [ -e "$dir/.git" ] || continue
            git -C "$dir" config --local --get-regexp '^includeif\..*\.path$' | while read -r key file; do
              rm -f "$file"
              git -C "$dir" config --local --unset-all "$key"
            done
            git -C "$dir" config --local --name-only --get-regexp '^http\..*\.extraheader$' | while read -r key; do
              git -C "$dir" config --local --unset-all "$key"
            done
            if git -C "$dir" config --local --get-regexp 'extraheader|includeif'; then
              echo "::error::checkout credentials are still configured in $dir"
              exit 1
            fi
          done
          rm -f "$RUNNER_TEMP"/git-credentials-*.config
          if ls "$RUNNER_TEMP"/git-credentials-*.config 2>/dev/null; then
            echo "::error::a checkout credential file is still present"
            exit 1
          fi

      - name: Prepare build directories
        if: steps.record.outputs.built != 'true'
        run: |
          cache="$HOME/.cache/t3-android-preview"
          {
            echo "GRADLE_USER_HOME=$cache/gradle"
            echo "CCACHE_DIR=$cache/ccache"
            echo "CCACHE_MAXSIZE=5G"
            # Gradle installs the NDK fresh each run, so key on the compiler's version, not its mtime.
            echo "CCACHE_COMPILERCHECK=%compiler% -v"
            echo "pnpm_config_store_dir=$cache/pnpm-store"
            # eas build --local copies the project here. A fixed path keeps
            # ccache keys stable, and the same disk as the store lets pnpm hardlink.
            echo "EAS_LOCAL_BUILD_WORKINGDIR=$cache/eas-build"
            echo "CCACHE_BASEDIR=$cache/eas-build"
            echo "CMAKE_C_COMPILER_LAUNCHER=ccache"
            echo "CMAKE_CXX_COMPILER_LAUNCHER=ccache"
          } >> "$GITHUB_ENV"

      - name: Mount build cache
        if: steps.record.outputs.built != 'true'
        uses: useblacksmith/stickydisk@3f6be1451e3cad893b778bc93495c80452a5da26 # v1.7.2
        with:
          key: ${{ github.repository }}-android-preview-build
          path: ~/.cache/t3-android-preview

      - name: Configure Gradle and ccache
        if: steps.record.outputs.built != 'true'
        run: |
          mkdir -p "$GRADLE_USER_HOME" "$CCACHE_DIR"
          rm -rf "$EAS_LOCAL_BUILD_WORKINGDIR"
          # No daemon: nothing should hold the sticky disk open when it is committed.
          printf 'org.gradle.caching=true\norg.gradle.daemon=false\n' > "$GRADLE_USER_HOME/gradle.properties"
          sudo sed -i 's|http://|https://|g' /etc/apt/blacksmith-ubuntu-mirrors.txt /etc/apt/sources.list.d/ubuntu.sources
          sudo apt-get update -qq && sudo apt-get install -y -qq ccache
          ccache --zero-stats

      - name: Setup Node
        if: steps.record.outputs.built != 'true'
        uses: actions/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c
… (2575 more characters in traces.json.gz)
```

## Turn 3

Thinking:

```
I'm going back over the old iOS preview build, which had Setup Node at the top before the record step, while the new action runs Setup Node again, which is fine. I'm also looking at the old record step that reads the local build tag, which I already noted, and now I'm moving on to the iOS profile step.

I'm checking the iOS profile step: the `test -n` guard was dropped, and since that step uses the default bash shell without pipefail, a failed grep inside the command substitution would still stop the step, so the removal seems acceptable. I also want to confirm whether the record output is multi-line, since a single-line `GITHUB_OUTPUT` write would break in that case.

I'm checking the production jobs now: the tag step uses `git tag -f` on HEAD, which should be fine, and pushing the tag with GITHUB_TOKEN should work. The Android summary and the "submitted and recorded" message also look fine, and the ccache report still only runs on success, as it did before.

I'm checking whether the iOS production job sets the Android Google Services variable, since the env pull now runs the node script and would write it to GITHUB_ENV. If it does, I need to see whether that changes the iOS fingerprint and could cause a runtime version mismatch, so I'm looking at app.config.ts and the production job's fingerprint step.

I'm checking the iOS preview order next: Setup Node now comes before the corepack and install steps, and the rest of the sequence matches the old one. I'm also noting that the fork Android install adds `--prefer-offline`, which is a minor change, and that with caching off the store directory isn't set, which is fine.

I'm checking the fork path now: the eas-cache input is set to false, and setup-node only uses the node version file with no cache, which matches what was there before. I'm also wondering whether newer setup-node versions turn on package-manager caching automatically, but since this project uses pnpm rather than npm, that shouldn't apply.

I'm checking the fork path: the trusted action's composite steps resolve relative to the workspace, and the PR's package.json is still the source for the Node version, as it was before. I'm also confirming that the sparse checkout of the trusted scripts and actions is limited to the expected directories, and that dropping checkout credentials for the trusted copy still holds when the action runs from the workspace root.

I'm checking the iOS profile variable in the production job, and whether the reconcile loop's single GITHUB_OUTPUT slot for iOS would drop one of several profiles if more than one needs building in the same run.

I'm still reviewing the iOS side of the reconcile: the iOS profile in the loop could collide with another iOS profile in the same run, since both would write to the single output slot. I also want to check the `failed` variable, because iOS no longer seems to set it, so I'm reading the production file to confirm how it's handled.


```

**shell** (completed)

```sh
cd .github/workflows && sed -n 1,120p mobile-eas-production.yml
```

Output:

```
name: Mobile EAS Production

# Production builds and OTA updates run from CI (Linux) — never from a laptop.
# Under the fingerprint runtime-version policy the fingerprint must be computed
# in the same OS/pnpm as the EAS build; a macOS `eas build` computes a different
# fingerprint (platform-specific deps + pnpm version) and errors. On this Linux
# runner, with corepack pinning pnpm 10.24 in eas.json, local == build.
#
# Every merge reconciles native fingerprints and publishes matching OTAs.
# Store builds run here with `eas build --local` on Blacksmith (the android and
# ios jobs). Local builds never appear in `eas build:list`, so each finished build
# pushes a mobile-android-build/<version>/<fingerprint> or
# mobile-ios-build/<profile>/<version>/<fingerprint> tag that the reconcile reads.
# iOS prereleases use the testflight profile (3.0.0); App Store binaries use
# production and the committed app version, built manually. Both receive OTAs
# for their own major version. Android continues using production automatically.
# TestFlight beta review may still be required for subsequent builds.
# Hold native-change PRs (the "📱 Native Change" label) and merge them as a
# batch to avoid a store build per PR.
# workflow_dispatch remains as a manual override for both modes (e.g. to
# retry an errored build or force an OTA).
on:
  workflow_dispatch:
    inputs:
      mode:
        description: "build (+ auto-submit to TestFlight / Google Play) or update (OTA)"
        required: true
        type: choice
        default: build
        options:
          - build
          - update
      profile:
        description: "production: store release; testflight: iOS 3.0.0 beta"
        required: true
        type: choice
        default: production
        options:
          - production
          - testflight
      platform:
        description: "Target platform"
        required: true
        type: choice
        default: all
        options:
          - ios
          - android
          - all
      version:
        description: "Optional build version override (blank uses profile default; store overrides are committed)"
        required: false
        type: string
      message:
        description: "OTA update message (mode=update only)"
        required: false
        type: string
  push:
    branches: [main]
    paths:
      - apps/mobile/**
      - packages/client-runtime/**
      - packages/contracts/**
      - packages/shared/**
      - assets/**
      - scripts/**
      - patches/**
      - pnpm-lock.yaml
      - pnpm-workspace.yaml
      - .github/workflows/mobile-eas-production.yml

jobs:
  production:
    name: EAS ${{ inputs.profile || 'production' }} ${{ github.event_name == 'push' && 'auto' || inputs.mode }}
    if: github.repository == 'pingdotgg/t3code'
    runs-on: blacksmith-8vcpu-ubuntu-2404
    # Serialize runs so OTAs publish in merge order. GitHub keeps at most one
    # queued job per group, so a burst of merges collapses into one run of the
    # newest commit — intermediate commits don't need their own OTA.
    concurrency:
      group: mobile-eas-production
      cancel-in-progress: false
    permissions:
      contents: read
    outputs:
      android_build: ${{ steps.reconcile.outputs.android_build || steps.android_manual.outputs.android_build }}
      android_fingerprint: ${{ steps.reconcile.outputs.android_fingerprint || steps.android_manual.outputs.android_fingerprint }}
      android_version: ${{ steps.reconcile.outputs.android_version || steps.android_manual.outputs.android_version }}
      android_sha: ${{ steps.reconcile.outputs.android_sha || steps.android_manual.outputs.android_sha }}
      ios_build: ${{ steps.reconcile.outputs.ios_build || steps.ios_manual.outputs.ios_build }}
      ios_profile: ${{ steps.reconcile.outputs.ios_profile || steps.ios_manual.outputs.ios_profile }}
      ios_fingerprint: ${{ steps.reconcile.outputs.ios_fingerprint || steps.ios_manual.outputs.ios_fingerprint }}
      ios_vers
… (1144 more characters in traces.json.gz)
```

**shell** (completed)

```sh
cd .github/workflows && sed -n 120,617p mobile-eas-production.yml
```

Output:

```
          fi

      - id: version_app_token
        name: Mint release app token for version override
        if: steps.expo-token.outputs.present == 'true' && github.event_name == 'workflow_dispatch' && inputs.mode == 'build' && inputs.version != '' && inputs.profile != 'testflight'
        uses: actions/create-github-app-token@fee1f7d63c2ff003460e3d139729b119787bc349 # v2.2.2
        with:
          app-id: ${{ secrets.RELEASE_APP_ID }}
          private-key: ${{ secrets.RELEASE_APP_PRIVATE_KEY }}
          owner: ${{ github.repository_owner }}

      - name: Checkout
        if: steps.expo-token.outputs.present == 'true'
        uses: actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803 # v6.1.0
        with:
          fetch-depth: 0
          token: ${{ steps.version_app_token.outputs.token || github.token }}
          # No sparse-checkout here: it makes actions/checkout fetch with
          # --filter=blob:none, and eas-cli archives the project via
          # `git clone --depth 1 file://<workspace>`, which fails (exit 128)
          # when the partial clone can't serve the unfetched blobs.

      - name: Setup Vite+
        if: steps.expo-token.outputs.present == 'true'
        uses: voidzero-dev/setup-vp@250f29ce396baf5e8f24498e17c0dfdebabc26eb # v1.15.0
        with:
          node-version-file: package.json
          cache: true
          run-install: |
            args:
              - --filter=@t3tools/mobile...

      - name: Expose pnpm
        if: steps.expo-token.outputs.present == 'true'
        run: |
          pnpm_version="$(node --print "require('./package.json').packageManager.split('@').pop()")"
          vp_pnpm_bin="$HOME/.vite-plus/package_manager/pnpm/$pnpm_version/pnpm/bin"
          echo "$vp_pnpm_bin" >> "$GITHUB_PATH"
          "$vp_pnpm_bin/pnpm" --version

      - name: Setup EAS
        if: steps.expo-token.outputs.present == 'true'
        uses: expo/expo-github-action@c7b66a9c327a43a8fa7c0158e7f30d6040d2481e # v8.2.1
        with:
          eas-version: latest
          token: ${{ secrets.EXPO_PRODUCTION_TOKEN }}
          # npm, not pnpm: this only installs eas-cli into the action's own
          # tool dir, and pnpm 11 hard-fails that install on dtrace-provider's
          # ignored build script (no allowBuilds config outside the repo).
          packager: npm

      - name: Pull production environment variables
        if: steps.expo-token.outputs.present == 'true'
        working-directory: apps/mobile
        env:
          EXPO_TOKEN: ${{ secrets.EXPO_PRODUCTION_TOKEN }}
        run: |
          eas env:pull production --non-interactive
          # EAS commands skip dotenv, and the Android fingerprint hashes this
          # file. Without it every merge misses the build's hash and rebuilds.
          node --input-type=module <<'NODE'
          import { appendFileSync, readFileSync } from "node:fs";
          import { parseEnv } from "node:util";
          const env = parseEnv(readFileSync(".env.local", "utf8"));
          const googleServicesFile = env.T3CODE_ANDROID_GOOGLE_SERVICES_FILE;
          if (!googleServicesFile) {
            throw new Error("T3CODE_ANDROID_GOOGLE_SERVICES_FILE is missing from the production environment");
          }
          appendFileSync(process.env.GITHUB_ENV, `T3CODE_ANDROID_GOOGLE_SERVICES_FILE=${googleServicesFile}\n`);
          NODE

      - name: Apply manual version override
        if: steps.version_app_token.outcome == 'success'
        env:
          GH_TOKEN: ${{ steps.version_app_token.outputs.token }}
          APP_SLUG: ${{ steps.version_app_token.outputs.app-slug }}
          RELEASE_VERSION: ${{ inputs.version }}
        run: |
          if [ "$GITHUB_REF_TYPE" != "branch" ]; then
            echo "Version overrides require dispatching this workflow from a branch; received $GITHUB_REF_TYPE '$GITHUB_REF_NAME'." >&2
            exit 1
          fi
          if ! [[ "$RELEASE_VERSION" =~ ^[0-9]+(\.[0-9]+){1,2}$ ]]; then
            ech
… (19974 more characters in traces.json.gz)
```

## Turn 4

Thinking:

```
I'm noting that the iOS EAS cloud fallback was removed, so a failed `eas build` no longer sets the failure flag on its own. I'm also checking how the ios and android jobs pull their SHA from the production job, and I see the push trigger watches the production workflow file but not the shared `.github/actions` directory, so a change to that action wouldn't start the workflow.

I'm checking whether the `workflow_dispatch` path still gets the right commit for the action, and it does, since `ios_manual` runs after the version override commit so HEAD includes the shared action. Now I'm looking at the production tag step, where `git tag -f` creates a lightweight tag at HEAD and I'm wondering whether pushing it with `GITHUB_TOKEN` runs into the workflow-file permission restriction.

I'm going through the remaining points about the record-build-tag step: the tag-push permissions look fine since the tag points at an existing commit, and manual dispatch with an existing tag just reports "exists" and exits cleanly, as it did before. I'm now checking how the force-with-lease check behaves when the old tag value is empty.

I'm checking the force-with-lease check for an annotated tag: the filter matches only the exact ref, so the peeled entry doesn't interfere. Replacing an existing annotated tag counts as a forced update, so the push should succeed. I'm also noting that the iOS preview step depends on the expired tag having been fetched locally first.

I'm checking the record format that gets written to the GitHub output, so I'll confirm it's the value the downstream step expects.


```

**shell** (completed)

```sh
cat .github/scripts/mobile-ios-preview-record.cjs; grep -n "GOOGLE_SERVICES\|googleServices" -r apps/mobile/app.config.ts
```

Output:

```
const { readFileSync } = require("node:fs");

function readClient(value, now = Date.now()) {
  try {
    const record = JSON.parse(value);
    return typeof record?.link === "string" && Date.parse(record.expiresAt) > now
      ? record.link
      : "";
  } catch {
    return "";
  }
}

function createRecord(link, profile) {
  const expiration = /<key>ExpirationDate<\/key>\s*<date>([^<]+)<\/date>/.exec(profile)?.[1];
  if (!expiration || !Number.isFinite(Date.parse(expiration))) {
    throw new Error("The provisioning profile has no valid ExpirationDate.");
  }
  return JSON.stringify({ link, expiresAt: new Date(expiration).toISOString() });
}

if (require.main === module) {
  if (process.argv[2] === "read") {
    process.stdout.write(readClient(readFileSync(0, "utf8")));
  } else if (process.argv[2] === "create") {
    process.stdout.write(createRecord(process.argv[3], readFileSync(process.argv[4], "utf8")));
  } else {
    throw new Error("Expected read or create.");
  }
}

module.exports = { createRecord, readClient };
apps/mobile/app.config.ts:300:    ...(repoEnv.T3CODE_ANDROID_GOOGLE_SERVICES_FILE
apps/mobile/app.config.ts:301:      ? { googleServicesFile: repoEnv.T3CODE_ANDROID_GOOGLE_SERVICES_FILE }

```

## Turn 5

Thinking:

```
I'm checking the iOS preview record step: if the read came back empty because the tag message was invalid, it rebuilds and then replaces, which looks fine. On Android, the record-build-tag step now checks whether the tag already exists, rather than assuming it isn't recorded. The open question is that `record-build-tag` reads `git config user.name` without `--local`, so it would run in whatever repo it's in.

I'm now checking whether the iOS production env pull, which now sets the Android Google services file path into GITHUB_ENV, changes the iOS fingerprint. That file path sits under the Android config, but the fingerprint may hash the whole Expo config, so I need to confirm whether it does.

I'm checking whether the iOS production env pull, which now exports the Android Google services file path, affects the iOS store build. The file path is under the Android config, but the fingerprint may hash the whole Expo config, and the iOS build would get the variable from EAS anyway, so this looks like a neutral or slight improvement.

I'm wondering whether passing an empty MOBILE_SOURCEMAPS_R2 to the preview build, where it was previously unset, changes how the eas-build-on-success hook behaves, so I'm going to read the hook script to see if it distinguishes empty from missing.


```

**shell** (completed)

```sh
cd apps/mobile && grep -n "eas-build" package.json; grep -rn "MOBILE_SOURCEMAPS_R2" --include=*.mts --include=*.ts --include=*.js --include=*.json . ../../scripts 2>/dev/null | grep -v node_modules | head
```

Output:

```
52:    "eas-build-on-success": "node scripts/upload-sourcemaps.mts build",
./scripts/sourcemap-upload.mts:11:/** The `MOBILE_SOURCEMAPS_R2` secret: the relay stack's `mobileSourceMapsUploadCredentials`. */
./scripts/sourcemap-upload.mts:34:    throw new Error("MOBILE_SOURCEMAPS_R2 is not valid JSON.");
./scripts/sourcemap-upload.mts:36:  if (!isRecord(parsed)) throw new Error("MOBILE_SOURCEMAPS_R2 is not a JSON object.");
./scripts/sourcemap-upload.mts:45:      "MOBILE_SOURCEMAPS_R2 needs endpoint, bucketName, accessKeyId and secretAccessKey.",
./scripts/upload-sourcemaps.mts:23:  const credentials = parseCredentials(process.env.MOBILE_SOURCEMAPS_R2);
./scripts/upload-sourcemaps.mts:25:    warn("MOBILE_SOURCEMAPS_R2 is not set; crash stacks from this bundle stay minified.");

```

## Turn 6

**shell** (completed)

```sh
cd apps/mobile && sed -n 1,60p scripts/upload-sourcemaps.mts; sed -n 20,40p scripts/sourcemap-upload.mts
```

Output:

```
#!/usr/bin/env node
// Usage: `ota <dist>` after `eas update --emit-metadata`, or `build` from eas-build-on-success.
// Problems are warnings, never failures: an unreadable stack is not worth failing a release over.
import {
  buildDsymUpload,
  buildSourceMapUpload,
  otaSourceMapUploads,
  parseCredentials,
  uploadDsym,
  uploadSourceMap,
  type SourceMapUpload,
} from "./sourcemap-upload.mts";

const warn = (message: string) => {
  // GitHub Actions shows this as an annotation; elsewhere it is a log line.
  console.warn(process.env.GITHUB_ACTIONS ? `::warning::${message}` : `warning: ${message}`);
};

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

async function main() {
  const [mode, distDir] = process.argv.slice(2);
  const credentials = parseCredentials(process.env.MOBILE_SOURCEMAPS_R2);
  if (!credentials) {
    warn("MOBILE_SOURCEMAPS_R2 is not set; crash stacks from this bundle stay minified.");
    return;
  }
  let uploads: ReadonlyArray<SourceMapUpload>;
  if (mode === "ota" && distDir) {
    uploads = otaSourceMapUploads(distDir);
  } else if (mode === "build") {
    uploads = [buildSourceMapUpload(process.env, process.cwd())];
  } else {
    throw new Error("Usage: upload-sourcemaps.mts ota <dist-dir> | build");
  }
  if (uploads.length === 0) warn("Found no source maps to upload.");
  for (const upload of uploads) {
    try {
      const bytes = await uploadSourceMap(credentials, upload);
      console.log(`Uploaded ${upload.key} (${(bytes / 1e6).toFixed(1)} MB)`);
    } catch (error) {
      warn(`Could not upload ${upload.key}: ${errorMessage(error)}`);
    }
  }
  if (mode !== "build" || process.env.EAS_BUILD_PLATFORM !== "ios") return;
  const dsym = buildDsymUpload(process.env, process.cwd());
  if (!dsym) {
    warn("Found no dSYM under ios/build; native iOS frames from this build stay unreadable.");
    return;
  }
  try {
    const bytes = await uploadDsym(credentials, dsym);
    console.log(`Uploaded ${dsym.key} (${(bytes / 1e6).toFixed(1)} MB)`);
  } catch (error) {
    warn(`Could not upload ${dsym.key}: ${errorMessage(error)}`);
  }
}

await main().catch((error: unknown) => {
  warn(`Source map upload skipped: ${errorMessage(error)}`);
  value === "ios" || value === "android";

const readJson = (path: string): unknown => JSON.parse(NodeFS.readFileSync(path, "utf8"));

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export function parseCredentials(value: string | undefined): UploadCredentials | undefined {
  if (!value?.trim()) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    // JSON.parse's message quotes the input, which here is the secret.
    throw new Error("MOBILE_SOURCEMAPS_R2 is not valid JSON.");
  }
  if (!isRecord(parsed)) throw new Error("MOBILE_SOURCEMAPS_R2 is not a JSON object.");
  const { endpoint, bucketName, accessKeyId, secretAccessKey } = parsed;
  if (
    typeof endpoint !== "string" ||
    typeof bucketName !== "string" ||

```

## Turn 7

Thinking:

```
Next I'm checking secret masking: the sourcemaps-r2 secret is passed in as an input, and since it can be multi-line JSON, I need to confirm masking still applies. The fork workflow passes `secrets.EXPO_PREVIEW_TOKEN` as a composite input, which looks fine. In dev-client, the drop-checkout-credentials step now handles `.trusted` as well as `.`, and I'm about to look at where that drop step sits.

I'm checking whether the dev-client drop step leaves credentials around for anything that runs after it, like a later `git fetch`, so I'm going to look at the dev-client file.


```

**shell** (completed)

```sh
cd .github/workflows && sed -n 1,285p mobile-dev-client.yml
```

Output:

```
name: Mobile Dev Client
run-name: ${{ github.event_name == 'workflow_dispatch' && format('Dev client {0}{1} {2}', inputs.platform, inputs.platform == 'android' && format(' {0}', inputs.abi) || '', inputs.fingerprint) || '' }}

# Builds the simulator and emulator development client for a commit's native
# fingerprint and shares it through the native-client cache, the one
# `vp run mobile:install` reads on every machine. Android builds with Gradle,
# ccache, and pnpm state on a sticky disk; iOS builds on a macOS runner, so no
# machine needs Xcode or an EAS build for it.
#
# - push to main: main's client is cached before anyone asks for it.
# - workflow_dispatch: `mobile:install` starts this for the checkout's HEAD on a
#   cache miss, when the person running it may dispatch workflows here, and
#   waits for the client in the cache. The run name is how it finds its run.
# - pull_request (this file or the script): builds without sharing, as a check.
on:
  push:
    branches: [main]
    paths:
      - apps/mobile/**
      - packages/client-runtime/**
      - packages/contracts/**
      - packages/shared/**
      - assets/**
      - patches/**
      - scripts/mobile-native-client.ts
      - package.json
      - pnpm-lock.yaml
      - pnpm-workspace.yaml
      - .github/workflows/mobile-dev-client.yml
  pull_request:
    paths:
      - .github/workflows/mobile-dev-client.yml
      - scripts/mobile-native-client.ts
  workflow_dispatch:
    inputs:
      ref:
        description: Commit to build (default main)
        required: false
        type: string
      platform:
        description: Platform
        required: true
        default: android
        type: choice
        options: [android, ios]
      abi:
        description: Android ABI of the device
        required: true
        default: x86_64
        type: choice
        options: [x86_64, arm64-v8a]
      fingerprint:
        description: Native fingerprint the caller expects; the run fails when the commit's differs
        required: false
        type: string

permissions:
  contents: read

jobs:
  android:
    name: Android ${{ matrix.abi }}
    if: github.repository == 'pingdotgg/t3code' && (github.event_name != 'workflow_dispatch' || inputs.platform == 'android')
    runs-on: blacksmith-32vcpu-ubuntu-2404
    timeout-minutes: 45
    strategy:
      fail-fast: false
      matrix:
        # Pool emulators are x86_64; a dispatch builds the ABI it asks for.
        abi: ${{ github.event_name == 'workflow_dispatch' && fromJSON(format('["{0}"]', inputs.abi)) || fromJSON('["x86_64"]') }}
    concurrency:
      # One run per client: a second request for the same fingerprint waits and finds it
      # in the cache. A shared group would drop every waiting run but the newest.
      group: mobile-dev-client-android-${{ matrix.abi }}-${{ github.event_name == 'pull_request' && github.event.pull_request.number || inputs.fingerprint || github.sha }}
      cancel-in-progress: ${{ github.event_name == 'pull_request' }}
    env:
      NODE_OPTIONS: --max-old-space-size=8192
      ABI: ${{ matrix.abi }}
      EXPECTED_FINGERPRINT: ${{ inputs.fingerprint }}
      # A pull request checks that the build works: it builds even on a cache hit and shares nothing.
      T3_NATIVE_CLIENT_CACHE: ${{ github.event_name == 'pull_request' && 'off' || '' }}
      # Gradle and Xcode output goes to the job log, not a file on the runner.
      T3_NATIVE_CLIENT_VERBOSE: "1"
    steps:
      - name: Checkout
        uses: actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803 # v6.1.0
        with:
          ref: ${{ inputs.ref || github.sha }}

      # A dispatch names any commit GitHub has, including a fork's. Only a commit that
      # collaborators pushed here builds with the cache login and the shared disk.
      - name: Check the commit belongs to this repository
        if: github.event_name == 'workflow_dispatch'
        env:
          GH_TOKEN: ${{ github.token }}
        run: |
          sha="$(git
… (9048 more characters in traces.json.gz)
```

## Turn 8

Thinking:

```
I'm checking the dev-client PR trigger paths: the workflow file and its script are included, but the drop-checkout-credentials action isn't, so a change to that action won't kick off the PR check. I'm noting it as minor. The production push paths also leave out the shared eas-local-build action and the record-build-tag step, which may be a design choice, but it could be worth flagging.

Now I'm turning to the fork workflow, reading it start to finish to check the credentials, where the .trusted file sits, and the paths the comment scripts reference.


```

**shell** (completed)

```sh
cd .github/workflows && sed -n 1,140p mobile-eas-preview-fork.yml
```

Output:

```
name: Mobile EAS Preview (Fork)

# EAS previews for fork PRs. This runs the PR's code with an Expo token: the
# app config and plugins run on this runner; both clients build on Blacksmith
# with preview signing credentials. The label is the maintainer's sign-off
# that they reviewed that code, so it covers exactly the commit it was applied
# to: this pins that commit and consumes the label before running anything. A
# later push deploys nothing until the label is applied again.
#
# Same-repo PRs deploy on every push while labeled, via mobile-eas-preview.yml.

on:
  pull_request_target:
    types: [labeled]

permissions:
  contents: read

jobs:
  preview:
    name: EAS Preview
    if: >-
      github.event.pull_request.head.repo.full_name != github.repository &&
      github.event.label.name == '🚀 Mobile Continuous Deployment'
    runs-on: blacksmith-8vcpu-ubuntu-2404
    concurrency:
      group: mobile-eas-preview-fork-${{ github.event.pull_request.number }}
      cancel-in-progress: true
    permissions:
      contents: read
      pull-requests: write
    outputs:
      ios_group: ${{ steps.ios_update.outputs.group }}
      ios_client: ${{ steps.ios_client.outputs.link }}
      group: ${{ steps.update.outputs.group }}
      client: ${{ steps.client.outputs.link }}
      ios_build: ${{ steps.ios_client.outputs.build }}
      ios_fingerprint: ${{ steps.ios_client.outputs.fingerprint }}
      build: ${{ steps.client.outputs.build }}
      fingerprint: ${{ steps.client.outputs.fingerprint }}
    env:
      APP_VARIANT: preview
      NODE_OPTIONS: --max-old-space-size=8192
      MOBILE_VERSION_POLICY: fingerprint
    steps:
      # If a maintainer removed the label first, that removal wins.
      - id: consume
        name: Consume the deployment label
        uses: actions/github-script@ed597411d8f924073f98dfc5c65a23a2325f34cd # v8.0.0
        with:
          script: |
            try {
              await github.rest.issues.removeLabel({
                owner: context.repo.owner,
                repo: context.repo.repo,
                issue_number: context.payload.pull_request.number,
                name: context.payload.label.name,
              });
              core.setOutput("consumed", "true");
            } catch (error) {
              if (error.status !== 404) throw error;
              core.info("The label was removed before this run could consume it. Skipping.");
              core.setOutput("consumed", "false");
            }

      - id: expo-token
        name: Check for EXPO_PREVIEW_TOKEN
        if: steps.consume.outputs.consumed == 'true'
        env:
          EXPO_TOKEN: ${{ secrets.EXPO_PREVIEW_TOKEN }}
        run: |
          if [ -n "$EXPO_TOKEN" ]; then
            echo "present=true" >> "$GITHUB_OUTPUT"
          else
            echo "present=false" >> "$GITHUB_OUTPUT"
            echo "EXPO_PREVIEW_TOKEN is not set; skipping EAS preview."
          fi

      # The head SHA from the label event, not the branch, so a push after the
      # label cannot swap in unreviewed code. No credentials stay in .git for
      # the PR's scripts to read.
      - name: Checkout reviewed commit
        if: steps.expo-token.outputs.present == 'true'
        uses: actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803 # v6.1.0
        with:
          ref: ${{ github.event.pull_request.head.sha }}
          fetch-depth: 0
          # No sparse-checkout: see mobile-eas-preview.yml.

      # Scripts and actions come from main, not from the PR.
      - name: Checkout trusted scripts
        if: steps.expo-token.outputs.present == 'true'
        uses: actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803 # v6.1.0
        with:
          path: .trusted
          sparse-checkout: |
            .github/scripts
            .github/actions

      # The steps below run dependency and build scripts; they get no token.
      - name: Drop checkout credentials
        if: steps.expo-token.outputs.present == 'true'
        use
… (1508 more characters in traces.json.gz)
```

## Turn 9

Thinking:

```
I'm checking whether the fork checkout could clobber a `.trusted` directory inside the PR workspace, since actions/checkout wipes the contents of an existing non-git directory at its target path. That would mean a malicious PR could get its files replaced or tampered with by the trusted checkout, so the path placement looks risky.

I'm working through whether the trusted checkout placed under the PR workspace is actually safe. The composite action is read from disk when its step starts, so I'm checking which PR-controlled steps could still run between the trusted checkout and the build step.

Since the PR's build already runs PR code, anything in `.trusted` that is loaded later was already exposed before this change. The drop-credentials action runs before any PR code, so that step is fine. I'm going to check the rest of the fork file for any trusted action used after the build, and confirm that the build's secret handling matches the old setup.


```

**shell** (completed)

```sh
cd .github/workflows && sed -n 140,380p mobile-eas-preview-fork.yml
```

Output:

```
          eas env:pull preview --non-interactive
          # See mobile-eas-preview.yml: keeps Android build and OTA fingerprints matching.
          node --input-type=module <<'NODE'
          import { appendFileSync, readFileSync } from "node:fs";
          import { parseEnv } from "node:util";
          const env = parseEnv(readFileSync(".env.local", "utf8"));
          const googleServicesFile = env.T3CODE_ANDROID_GOOGLE_SERVICES_FILE;
          if (googleServicesFile) {
            appendFileSync(process.env.GITHUB_ENV, `T3CODE_ANDROID_GOOGLE_SERVICES_FILE=${googleServicesFile}\n`);
          }
          NODE

      - id: ios_client
        name: Find the iOS client for this fingerprint
        if: steps.expo-token.outputs.present == 'true'
        working-directory: apps/mobile
        shell: bash
        env:
          EXPO_TOKEN: ${{ secrets.EXPO_PREVIEW_TOKEN }}
        run: |
          hash="$(eas env:exec --non-interactive preview "npx expo-updates fingerprint:generate --platform ios" | sed -n '/^{/,$p' | jq -er '.hash | select(type == "string" and length > 0)')"
          echo "fingerprint=$hash" >> "$GITHUB_OUTPUT"
          tag="mobile-ios-preview-build/$hash"
          link=""
          if git fetch --quiet origin "refs/tags/$tag:refs/tags/$tag" 2>/dev/null; then
            link="$(git tag -l --format='%(contents)' "$tag" | node "$GITHUB_WORKSPACE/.trusted/.github/scripts/mobile-ios-preview-record.cjs" read)"
          fi
          if [ -z "$link" ]; then
            link="$(eas build:list --platform ios --build-profile preview:dev --runtime-version "$hash" --status finished --limit 5 --json --non-interactive \
              | sed -n '/^\[/,$p' \
              | jq -r --arg now "$(date -u +%Y-%m-%dT%H:%M:%SZ)" '[.[] | select((.expirationDate // "9999") > $now)][0] | select(. != null) | "https://expo.dev/accounts/pingdotgg/projects/t3-code/builds/\(.id)"')"
          fi
          echo "link=$link" >> "$GITHUB_OUTPUT"
          if [ -z "$link" ]; then echo "build=true" >> "$GITHUB_OUTPUT"; fi

      - id: ios_update
        name: Publish the iOS update
        if: steps.expo-token.outputs.present == 'true'
        working-directory: apps/mobile
        shell: bash
        env:
          EXPO_TOKEN: ${{ secrets.EXPO_PREVIEW_TOKEN }}
          PR: ${{ github.event.pull_request.number }}
        run: |
          group="$(eas update --auto --branch "pr-$PR" --platform ios --environment preview --non-interactive --json | sed -n '/^\[/,$p' | jq -er '.[0].group')"
          echo "group=$group" >> "$GITHUB_OUTPUT"

      # Android, as in mobile-eas-preview.yml: the same fingerprint command the Expo
      # action runs. A client built for a same-repo PR (its tag) or by EAS is reused.
      - id: client
        name: Find the Android client for this fingerprint
        if: steps.expo-token.outputs.present == 'true'
        working-directory: apps/mobile
        shell: bash
        env:
          EXPO_TOKEN: ${{ secrets.EXPO_PREVIEW_TOKEN }}
        run: |
          hash="$(eas env:exec --non-interactive preview "npx expo-updates fingerprint:generate --platform android" | sed -n '/^{/,$p' | jq -er '.hash | select(type == "string" and length > 0)')"
          echo "fingerprint=$hash" >> "$GITHUB_OUTPUT"
          tag="mobile-android-preview-build/$hash"
          link=""
          if git fetch --quiet origin "refs/tags/$tag:refs/tags/$tag" 2>/dev/null; then
            link="$(git tag -l --format='%(contents:subject)' "$tag")"
          else
            link="$(eas build:list --platform android --build-profile preview:dev --runtime-version "$hash" --status finished --limit 5 --json --non-interactive \
              | sed -n '/^\[/,$p' \
              | jq -r --arg now "$(date -u +%Y-%m-%dT%H:%M:%SZ)" '[.[] | select((.expirationDate // "9999") > $now)][0] | select(. != null) | "https://expo.dev/accounts/pingdotgg/projects/t3-code/builds/\(.id)"')"
          fi
          echo "link=$link" >> "$GITHUB_OUTPUT"
          if [ -z 
… (6729 more characters in traces.json.gz)
```

## Turn 10

Thinking:

```
I'm checking whether actions/setup-node v6 auto-caches here, since the packageManager field points at pnpm and automatic caching only covers npm. I'll confirm what the root package.json actually declares before deciding whether that step matters. Also, the fork's Android install is missing `--prefer-offline`, which I don't expect to cause trouble given there's no store directory to reuse anyway.

I'm looking at the fork's iOS build tooling, where `sudo gem install cocoapods` was already there before my changes. The `record-build-tag` step tags HEAD, which is the PR merge commit, so the push only sends the tag object and that behavior predates this change too. I'm also weighing the production path, where switching from `gh api` to `git push` for a lightweight tag looks fine, but I want to check how its remote auth works.

I'm going back over the Android store build, confirming the credential cleanup handles includeif paths and stays safe under pipefail. The production drop also uses `|| true` for the extraheader unset, which I'll treat as covered already.

I'm going over the Android build cache setup, checking how the stickydisk mount and its post step fit into the job's ordering relative to the cache preparation step.

I'm checking the remaining Android cache setup: the cache-gated configuration only applies when caching is on, and here it's off, so ccache isn't involved. I'm also confirming the job's step order against the earlier version, and it matches.

I'm checking whether the record-build-tag retry loop could cause problems: re-running `git tag -f -a` just recreates the tag object, which is harmless. I'm also considering the case where a concurrent push makes the tag already exist, and how the replace flag decides whether the next attempt overwrites it or exits cleanly.

I'm checking whether the production record's tag handling holds up, since the local repo should already have the tag after a fetch-depth 0 checkout. I'm also weighing whether switching from `gh` to `git ls-remote` with the token in the URL leaks anything on failure, and I'm leaning toward it being fine since the token is auto-masked.

I'm checking the iOS production job's setup next: the action installs eas, and that install carries over to the submit and upload steps through PATH, so they should be fine. The preview upload step only needs jq. The provisioning profile read is the part to watch, since a failing grep there could return nonzero under the macOS default shell.

Now I'm checking the iOS preview tag logic: an existing tag that's still valid means the build is skipped, while an expired or unparseable one gets rebuilt and replaced. The Android preview path only needs to see the tag to mark itself as built, so that one looks fine too.

I'm checking whether the production record step's trigger paths cover the new composite actions, since a change to `.github/actions/eas-local-build` alone wouldn't start any workflow. I'm also noting that the dev-client PR run wouldn't pick up changes to the drop-checkout-credentials action, which is a minor gap. Next I want to see whether the screenshot and APK workflows still carry their own inline copies of the logic the PR says it removed.

I'm checking whether any other workflows still carry the old inline copies of `MOBILE_IOS_LOCAL_BUILDS` and the related docs that mention it.


```

**grep** (completed)

```json
{
  "pattern": "MOBILE_IOS_LOCAL_BUILDS|extraheader|eas build --local|IOS_LOCAL"
}
```

Output:

```
Found 7 matches
/work/.github/actions/eas-local-build/action.yml:
  Line 2: description: Installs the toolchain and mobile dependencies, then runs `eas build --local` on this runner.

  Line 44:           # eas build --local copies the project here. A fixed path keeps

  Line 178:         eas build --local --platform "$PLATFORM" --profile "$PROFILE" --non-interactive --output "$OUTPUT"


/work/.github/actions/drop-checkout-credentials/action.yml:
  Line 19:           git -C "$dir" config --local --name-only --get-regexp '^http\..*\.extraheader$' | while read -r key; do

  Line 22:           if git -C "$dir" config --local --get-regexp 'extraheader|includeif'; then


/work/.github/workflows/mobile-eas-production.yml:
  Line 10: # Store builds run here with `eas build --local` on Blacksmith (the android and


/work/packages/source-control-github/src/server/githubStackRebase.ts:
  Line 71:     GIT_CONFIG_KEY_0: `http.${remote}.extraheader`,

```

## Turn 11

Thinking:

```
I'm searching the docs for any mentions of the iOS store and EAS cloud.


```

**grep** (completed)

```json
{
  "pattern": "(local iOS|iOS store build|cloud build|mobile-ios-build|record-build-tag|drop-checkout)",
  "path": "docs",
  "caseSensitive": false
}
```

Output:

```
No matches found
```

## Turn 12

**grep** (completed)

```json
{
  "pattern": "(eas build|EAS build|TestFlight|auto-submit)",
  "path": "docs"
}
```

Output:

```
Found 7 matches
/work/docs/operations/release.md:
  Line 314: ## Mobile TestFlight and store releases

  Line 325: To force a TestFlight rebuild, select `profile=testflight`, `platform=ios`, and

  Line 328: not guarantee external approval. TestFlight builds expire after 90 days.

  Line 330: Both release and TestFlight binaries receive compatible production-channel OTAs,


/work/docs/operations/mobile-screens-fork.md:
  Line 27: Use the normal EAS build profiles and update channels. Duo support requires a


/work/docs/operations/android-notifications.md:
  Line 39: For an EAS build, provide the same configuration through each selected build environment, using an EAS file variable named `T3CODE_ANDROID_GOOGLE_SERVICES_FILE` for the Google services file. Make the file available to fingerprint generation as well as the native build. FCM service-account credentials belong on the relay, not in EAS's app environment. If deploying a separate hosted relay, configure the build's T3 Connect public settings for that relay and Clerk application as described in [T3 Connect](../internals/t3-connect.md).


/work/docs/user/install.md:
  Line 181: - **iPhone and iPad:** TestFlight is invite-only.

```

## Turn 13

**shell** (completed)

```sh
sed -n 300,345p docs/operations/release.md
```

Output:

```

## Marketing site deployment

On nightly releases, the release workflow builds the same commit as a staged
production deployment of the marketing site's Vercel project while the desktop
jobs run, and promotes it with `vercel promote` after the release is published.
Stable releases do not deploy the marketing site because they can promote an
older nightly commit.

The job looks up the `t3code-marketing` project using the existing `VERCEL_TOKEN`
and `VERCEL_ORG_ID` secrets. It also respects the optional `VERCEL_TEAM_SLUG`
variable. The Vercel project's root directory must be `apps/marketing`.
Git deployments remain disabled in `apps/marketing/vercel.ts`.

## Mobile TestFlight and store releases

Merges to main publish compatible OTAs and build iOS prereleases with the `testflight`
profile at version `3.0.0`. Build numbers increment automatically. The committed app
version remains the App Store release version; Android keeps using that version.

To release iOS, dispatch **Mobile EAS Production** with `mode=build`,
`profile=production`, `platform=ios`, and the intended version, such as `2.0.1`.
The workflow commits and pushes the version before building and uploading it.
Select that build in App Store Connect for App Store review.

To force a TestFlight rebuild, select `profile=testflight`, `platform=ios`, and
leave the version blank. Submit the first `3.0.0` build for external beta review
in App Store Connect. Later builds may still require review; uploads alone do
not guarantee external approval. TestFlight builds expire after 90 days.

Both release and TestFlight binaries receive compatible production-channel OTAs,
separated by their major-version fingerprints. Manual `mode=update` uses the
selected profile's version. Before releasing `3.0.0` to the App Store, advance
`build.testflight.env.T3CODE_MOBILE_VERSION` in `apps/mobile/eas.json` to the next
unreleased major and get its first beta build approved.

## Android APK mirror

`.github/workflows/mobile-android-apk.yml` checks the Google Play Alpha closed-testing
track hourly. Each new beta gets one `android-beta-<build-number>` prerelease
containing its APK. Unchanged checks publish nothing, and interrupted draft
uploads resume on the next check.

Normal Nightly releases include the newest processed internal-testing APK available
when the release publishes. Internal builds do not create separate Android releases.
If Play credentials or a processed APK are unavailable, or the download takes more

```

## Turn 14

Thinking:

```
I'm checking that auto-incremented build numbers still hold for local builds, since autoIncrement reads the version from EAS. Then I'm working through the manual dispatch case with platform=all, where both iOS and Android manual jobs run, and the iOS build now happens locally rather than in the cloud with auto-submit. I'm also looking at what happens when mode=build and profile=testflight run, where the iOS job builds first and the local iOS job follows with PROFILE=testflight.

I'm now considering the testflight path: the env var for the version comes from eas.json, so the build picks it up. I'm also checking that the iOS job checks out the commit that was pushed, and that the production failure condition would skip the iOS and Android jobs even when outputs were set. The last thing I'm looking at is how removing the cloud path changes reconcile, since local builds won't show up in the EAS build list while the iOS job runs.

I'm checking how the next job behaves: a second iOS job gets queued, but once it reaches checkout, the local tag from the first build should already exist, so it skips. I'm also weighing the switch from the GitHub API to a git push for the tag, which should be fine for a commit the remote already has.

I'm checking the remaining parts of the build-tag recording and the local EAS build setup, including the working directory and the inputs that the composite action reads. Nothing in those looks wrong so far.

I'm checking the iOS store build's environment next: the Pull env step runs from apps/mobile and writes .env.local. The production job already exports the Android services-file variable, so the reconcile fingerprint sees it too. I'm working out whether the local build also picks it up from EAS server-side environment variables.

Now I'm looking at the old iOS preview build's env pull, which works the same as before. I'm also checking the dev-client drop loop, where the `read` handles filenames with spaces fine. The preview job's local action comes from the PR merge commit, and the production jobs load their local actions from the pushed commit, so both resolve correctly.

I'm weighing the review comment about failed prerelease builds being retried on every merge, since local builds don't show up as errored in the EAS list. The var has been true since 11-15, so this isn't new, but removing the cloud path makes that retry behavior permanent.

I'm checking the fork's local EAS build for security issues, since the Android job runs with the cache disabled and the Node setup has no cache. Setting `eas-cache` to false and `--prefer-offline` on the dependency install look harmless, and the iOS fork path still installs the Apple WWDR certificate as before.

I'm checking the remaining pieces of the iOS preview build: the Setup Node step that runs before the record script, and the drop-credentials step that now comes after the build-record check. Both look the same as before, so they're fine. I'm also confirming that the expressions for the build tag and the runner temp directory resolve correctly inside the step inputs.

I'm checking the production Android record-build step: the summary text changed to "Could not push", and the tag-recording logic still breaks early when the tag already exists, the same as before.

I'm checking the macOS shell behavior for the record-build-tag script, since the iOS jobs run it under bash, and the constructs it uses look fine there. I'm also confirming that the credential-dropping step only globs files, so it's safe on macOS, and that the security call in the preview job still behaves as before.

Next I'm checking how the Android services-file variable reaches the build: the env pull step writes it to GITHUB_ENV, so the later composite build step should see it.

Checking the production Android job's remaining setup next, including whether the ABI check still runs in the same place.

I'm checking the Android sticky disk keys next: the preview build uses one key and the store build another, the same as before this change. I'm also noticing that the dev-client comment about login is duplicated, though that's not from this diff. I'm going to check whether the screenshots workflow references any of the preview steps, then count how many places the credential-drop step now appears.

Checking the iOS manual build path next, since the ios job has a condition that decides whether it runs. I'm also confirming that a transient failure in the record step still leaves the tag replaceable on push, and that the concurrency group keeps two runs from writing the same record.

I'm checking whether the production and dev-client workflows will still catch changes to the shared actions, since their path filters don't include `.github/actions/**`, so edits to the drop-credentials step won't trigger the dev-client PR check.

I'm checking whether a PR containing a `.trusted` symlink could redirect the trusted checkout, since the fork path runs under pull_request_target.

I'm working through whether a PR could redirect the trusted checkout by planting a `.trusted` directory or symlink, and I'm checking what actions/checkout does in that case.

I'm checking whether a PR could plant a `.trusted` path to influence the trusted checkout, since actions now load from there before any PR code runs, so that risk looks minimal. In the fork build path the composite action runs PR-controlled pnpm install steps, and I'm working out whether the later composite steps were already fixed when the action file was parsed.

I'm checking whether the fork's local EAS build can pick up a cache from the trusted base, and whether `setup-node` would cache anything for this pnpm project at all.

I'm checking whether the reconcile step still works once the cloud path is gone, since it now looks for tags under the iOS production prefix instead of an empty one. The `eas build:list` lookup is the part I still need to confirm.

I'm checking the iOS manual dispatch path and how the tag is recorded when it already exists. The lease uses the annotated tag object, so a replace should swap the right ref. Still unsure whether an existing Android preview tag with a different message gets left in place when replace is off.

Checking whether the shared drop-credentials action is still exercised by the dev-client PR check, and whether the setup-ci-deps local action could be an issue on older commits. Next I'm looking at how the fork preview job loads the drop-credentials action from the trusted checkout.

I'm going over the fork path again, where the trusted action runs after the PR's code has already been checked out, and I'm confirming that the later steps keep loading the trusted copy. I'm also noting that the Android and iOS cache settings, the ccache stats step, and the env pull all behave the same for fork builds as they did before.

I'm checking the Android cache configuration and the cache name expression, which should key off the production environment input. I'm also verifying that the composite action's `if` conditions work inside its steps, and wondering whether the nested sticky disk action's post step runs correctly from within a composite.

I'm checking how the stickydisk post step runs at job end, since nested post steps run in reverse order. I'm also confirming that the renamed upload step and the Android ABI check still behave as before, and noting that the Android env pull is now required by the shared build action.

I'm checking how the preview Android fingerprint is generated inside the environment-exec call, and confirming the build step behaves as it did before. I also want to see that the iOS preview path exports the Google services variable the same way the preview copy always did.

I'm checking whether a production tag push would fail if the commit came from a branch that touched workflow files, since GitHub may reject a token-pushed ref in that case.

I'm wondering whether GitHub rejects a tag push made with the GITHUB_TOKEN when the tagged commit changes workflow files, even if the tag points at an existing commit. I recall reports of a "refusing to allow a GitHub App to create or update workflow" error in that situation, so I'm checking that against how record-build-tag pushes.

I'm checking whether GitHub would reject a tag push made with the token when the tagged commit touches workflow files, since the production merge commit edits the production workflow itself and that could trip the workflow-permission check on a new ref.

I'm wondering whether the old API-based tag creation was chosen to avoid this workflow-file check, so I'm going to look through the git history for the reason behind it.


```

**shell** (completed)

```sh
git log main --format='%h %ad %s' --date=iso -S'git/refs" -f ref' -- .github/workflows/mobile-eas-production.yml | head; git log main --format='%h %ad %s' --date=iso -5 -- .github/workflows/mobile-eas-production.yml
```

Output:

```
9110dc2c93 2026-11-09 15:34:21 -0800 ci(mobile): build Android store releases on Blacksmith (#33565)
70b052904b 2026-11-13 14:29:21 -0800 ci(mobile): iOS jobs run on macos-27, store builds require the final Xcode 27.1 (#36421)
05eff7f6f9 2026-11-12 16:10:42 -0500 ci: pin GitHub Actions to full commit SHAs (#33696)
20bb685e68 2026-11-09 20:26:33 -0800 ci(mobile): version bump commits no longer credit Codex (#33689)
73fb49d0b3 2026-11-09 19:06:17 -0800 ci(mobile): keep the Android store AAB as a workflow artifact (#33674)
f7281124ba 2026-11-09 18:39:48 -0800 fix(ci): store-build checkouts drop credentials without submodule cleanup (#33664)

```

## Turn 15

**shell** (completed)

```sh
git show 9110dc2c93 --stat | head -30; git log main --format='%h %s' -S'commit_refs' | head
```

Output:

```
commit 9110dc2c932cb3bc57dc2845b9f1ea362f248796
Author: Julius Marminge <julius0216@outlook.com>
Date:   Mon Nov 9 15:34:21 2026 -0800

    ci(mobile): build Android store releases on Blacksmith (#33565)
    
    Co-authored-by: Claude Opus 5.5 <noreply@anthropic.com>

 .github/workflows/mobile-eas-production.yml | 440 +++++++++++++++++++++++++++-
 apps/mobile/eas.json                        |   6 +-
 2 files changed, 435 insertions(+), 11 deletions(-)
warning: exhaustive rename detection was skipped due to too many files.
warning: you may want to set your diff.renameLimit variable to at least 9709 and retry the command.
9110dc2c93 ci(mobile): build Android store releases on Blacksmith (#33565)

```

## Turn 16

Thinking:

```
I'm working from memory on a GitHub detail: pushes that touch workflow files can be refused when the token lacks the `workflows` permission. I'm not sure whether that applies to a tag pointing at a commit already on main, so I'll treat it as a low-confidence candidate.

I'm recalling that GitHub can refuse a tag push when the pushed commit touches workflow files and the token lacks the `workflows` permission, though I'm not certain it applies to a tag on a commit already on main. Since that commit's diff against the merge base would be empty, it's a weak candidate, and an earlier push with tags on PR merge commits apparently worked, so I'm leaving it as a low-confidence possibility.

I'm checking the remaining pieces in the workflow changes: the Android fork path, the Node setup order in the composite action, and the build cache key. The EAS cache defaults look unchanged, and the composite action reads inputs rather than secrets, so those seem fine. I'm also confirming the iOS manual fingerprint step only runs when it should.

I'm going back over the deploy steps: the production push with an explicit URL, the token-in-URL ls-remote that git masks in its errors, and the profile output that feeds the tag message. The preview tag message is JSON with the link, so that looks fine too. I'm also checking that the iOS preview's Node setup and the action's own setup-node don't conflict.

I'm noting that the Report ccache step in eas-local-build won't run if the build fails, unlike the dev-client job, though the preview workflow already behaved that way, so it isn't a regression. I'm also checking that the cache input is passed as a quoted string and that the production iOS cache name and profile expressions are fine.

I'm checking the fork paths next: the trusted checkout runs before the drop step in the preview job, and both are conditioned the same way. The comment job only checks out the scripts directory, which looks fine. I'm also starting to look at whether the `eas-local-build` action's own `actions/setup-node` call could conflict with the preview job's setup in the fork case.

I'm checking whether the dev-client workflow's pull_request path filter covers the shared drop-checkout-credentials action, since a change there may go unvalidated. I'm also noticing the production push filter omits the eas-local-build and record-build-tag actions, so edits there won't trigger a production run the way edits to the workflow file did before.

Checking the production push filter and the dev-client path filter for anything a later edit could slip past. The shared drop and build actions don't seem to be covered by those triggers, though the earlier workflow edits did trigger them. The remaining fork and node-setup paths look fine.

I'm checking the reconcile step's exit path: the loop now ends with `exit "$failed"`, so a cloud failure still fails the run. I'm also noting that the iOS production path always builds testflight, and the iOS preview's tag replacement with `git tag -f -a` should work since the expired tag was already fetched locally.

I'm checking the remaining parts of the workflow changes, like the iOS preview's tag replacement and whether the production profile handling holds up in the reconcile path.

I'm going over the iOS testflight path in the reconcile step, checking whether a failed local build gets retried on every merge since no errored state is recorded. I'm also noting that path filters on the production and dev-client triggers miss the shared action directories, so edits there go unvalidated.

I'm noting that the comment about failed prerelease builds being retried manually is now inaccurate, since the cloud path is gone and nothing records an errored state, so a failed local build gets retried on every merge. I'm also checking the remaining small items: the fork Android install and the ccache report step, which both look fine.


```

I found three new candidates, none of them on your list. All are low or moderate confidence. I read every changed file in full: the three new actions, the preview, fork preview, production and dev-client workflows, the iOS preview record script, and the source-map hook that gets the R2 input.

1. **New action folders are missing from the path filters (moderate).** Production runs only when one of its listed paths changes, and the dev-client pull-request check works the same way. Neither list includes `.github/actions/`. Before this PR, editing the build or tag steps meant editing `mobile-eas-production.yml`, which is on its list. Now those steps live in the actions. A PR that changes only the shared cleanup action skips the dev-client check, and a merge that changes only the build or tag action triggers no production run. The PR's plan to test on the next native-changing merge depends on these triggers.
2. **Failed TestFlight builds now retry on every merge (low).** The reconcile step only treats a build as failed when EAS lists it as errored. Local builds never appear in EAS's build list, so a failed local build leaves nothing behind. The next merge starts a full build-and-submit again. The comment above the step ("Failed prerelease builds are retried manually, not on every merge") is no longer true now that the cloud path is gone.
3. **Store tags are now pushed with `git push` instead of the API (low, speculative).** The old store steps created the tag through GitHub's refs API. The new action pushes it with the job's token. If GitHub runs its "workflows permission" check on that push, merges that touch workflow files could fail to record the tag after the build was already submitted. Then the next merge would rebuild and resubmit. I could not confirm that GitHub runs this check on a tag push.

Nothing was run; the workflows only execute on GitHub.

```json
{"candidates": [{"file": ".github/workflows/mobile-eas-production.yml", "line": 59, "title": "Workflow path filters miss the new shared actions they depend on", "body": "This PR moves the build, cleanup and tag-recording logic into .github/actions/eas-local-build, drop-checkout-credentials and record-build-tag. The production push filter lists `.github/workflows/mobile-eas-production.yml` and not `.github/actions/**`. The dev-client pull_request filter (mobile-dev-client.yml lines 29-32) lists only its workflow file and scripts/mobile-native-client.ts. Before this PR, editing these steps meant editing the workflow file, which triggered a production run and the dev-client PR check. Now a PR that edits only drop-checkout-credentials gets no dev-client check (that check exists so build changes are exercised before merge). A merge that changes only eas-local-build or record-build-tag never runs the store path that the PR description says will verify it.", "sure": 2}, {"file": ".github/workflows/mobile-eas-production.yml", "line": 405, "title": "Failed local iOS TestFlight builds are retried on every merge; the errored guard can't see local builds", "body": "With the EAS cloud path removed, every iOS testflight build is a local build in the ios job. The reconcile's guard against rebuilding a failed prerelease (`errored` from `eas build:list`, then 'retry with workflow_dispatch') only counts EAS cloud builds. A failed local build leaves no tag and no EAS record. So on the next merge, finished=0, active=0 and errored=0, and the reconcile sets ios_build=true and starts a new full build-and-submit. The reconcile comment ('Failed prerelease builds are retried manually, not on every merge') is now always false for iOS. A deterministic failure such as the pod install error the PR mentions reruns a 60-minute macOS build on every mobile merge.", "sure": 2}, {"file": ".github/actions/record-build-tag/action.yml", "line": 47, "title": "Store tags now created by git push with GITHUB_TOKEN instead of the refs API", "body": "The old store Record build steps created the lightweight tag with `gh api repos/.../git/refs`. The shared action pushes it with `git push https://x-access-token:$GITHUB_TOKEN@...`. If GitHub applies its 'refusing to allow a GitHub App to create or update workflow without workflows permission' check to a new tag ref whose commit changes .github/workflows (production runs on such merges, because its own workflow file is in the path filter), the push fails three times. The submitted build then stays unrecorded and the next merge rebuilds and resubmits it. Speculative: I could not confirm that GitHub runs this check on tag pushes of commits already on main.", "sure": 1}]}
```
