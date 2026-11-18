# Session 1: find

Model: openai/gpt-6.1-terra (high). Time: 1.0 min. Tokens: 147923 input, 204800 cached, 1843 output.

## Prompt

````markdown
You are one of several reviewers of pull request #37755 in pingdotgg/t3code. Each reviewer has one job. Yours is below under "Your pass". Another reviewer verifies every candidate afterwards, so a wrong candidate costs nothing and a missed bug is the expensive mistake. Return every candidate with a nameable failure scenario, even when you are unsure.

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

The folder `.review-history/` has notes on the past of the changed files, from main before 2026-11-09: earlier fixes, the tests that they added, and earlier bot review comments with their outcome. Each note is at the path of its source file plus `.md`. `.review-history/INDEX.md` lists them. Before you finish with a changed file, read its note. Check if this change breaks an earlier fix again or makes the same mistake in new code. Use the test names as edge cases to check. A note is a lead, not a finding: report only what the current code shows.

# Your pass

Read every hunk of the diff. Then read the whole enclosing function of each hunk, not only the changed lines. For every line ask: what input, state, timing or platform makes this line wrong? Look for inverted or incomplete conditions, off-by-one, a missing await, a falsy value treated as absent, the wrong variable after a copy-paste, an error swallowed where it should propagate, a value read before it is set. Two principles apply everywhere: anything shown to a user or stored as a result must be computed from what happened, not from what was requested; and a stand-in for real code (a mock, stub or fixture) must behave like the thing it replaces in every way a test depends on.

Go through every changed file before you answer. Do not stop after the first candidate. Test code, mocks and evaluation harnesses are in scope: a mock that behaves differently from the real implementation, or an assertion that cannot fail, is a bug.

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
**Reading files and notes**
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
5: - .github/workflows/mobile-eas-production.yml.md: 6 past fixes, 3 past bot comments.
6: - .github/workflows/mobile-eas-preview.yml.md: 2 past fixes, 2 past bot comments.
```

**read** (completed)

```json
{
  "path": ".github/workflows/mobile-eas-preview.yml"
}
```

Output:

```
Read file .github/workflows/mobile-eas-preview.yml, lines 1-454
1: name: Mobile EAS Preview
2: 
3: on:
4:   pull_request:
5:     types: [opened, reopened, synchronize, labeled]
6: 
7: jobs:
8:   ios:
9:     name: EAS Preview (iOS)
10:     if: |
11:       github.event.pull_request.head.repo.full_name == github.repository &&
12:       contains(github.event.pull_request.labels.*.name, '🚀 Mobile Continuous Deployment') &&
13:       (github.event.action != 'labeled' || github.event.label.name == '🚀 Mobile Continuous Deployment')
14:     runs-on: blacksmith-8vcpu-ubuntu-2404
15:     concurrency:
16:       group: mobile-eas-preview-ios-${{ github.event.pull_request.number }}
17:       cancel-in-progress: true
18:     permissions:
19:       contents: read
20:       pull-requests: write
21:     outputs:
22:       group: ${{ steps.update.outputs.group }}
23:       client: ${{ steps.client.outputs.link }}
24:       build: ${{ steps.client.outputs.build }}
25:       fingerprint: ${{ steps.client.outputs.fingerprint }}
26:     env:
27:       APP_VARIANT: preview
28:       NODE_OPTIONS: --max-old-space-size=8192
29:       MOBILE_VERSION_POLICY: fingerprint
30:       EXPO_TOKEN: ${{ secrets.EXPO_PREVIEW_TOKEN }}
31:       GH_TOKEN: ${{ github.token }}
32:       PR: ${{ github.event.pull_request.number }}
33:     steps:
34:       - id: expo-token
35:         name: Check for EXPO_PREVIEW_TOKEN
36:         run: |
37:           if [ -n "$EXPO_TOKEN" ]; then
38:             echo "present=true" >> "$GITHUB_OUTPUT"
39:           else
40:             echo "present=false" >> "$GITHUB_OUTPUT"
41:             echo "EXPO_PREVIEW_TOKEN is not available; skipping the iOS preview."
42:           fi
43: 
44:       - name: Checkout
45:         if: steps.expo-token.outputs.present == 'true'
46:         uses: actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803 # v6.1.0
47:         with:
48:           fetch-depth: 0
49: 
50:       # The steps below run dependency and build scripts; they get no token.
51:       - name: Drop checkout credentials
52:         if: steps.expo-token.outputs.present == 'true'
53:         uses: ./.github/actions/drop-checkout-credentials
54: 
55:       - name: Setup Vite+
56:         if: steps.expo-token.outputs.present == 'true'
57:         uses: voidzero-dev/setup-vp@250f29ce396baf5e8f24498e17c0dfdebabc26eb # v1.15.0
58:         with:
59:           node-version-file: package.json
60:           cache: true
61:           run-install: |
62:             args:
63:               - --filter=@t3tools/mobile...
64: 
65:       - name: Expose pnpm
66:         if: steps.expo-token.outputs.present == 'true'
67:         run: |
68:           pnpm_version="$(node --print "require('./package.json').packageManager.split('@').pop()")"
69:           vp_pnpm_bin="$HOME/.vite-plus/package_manager/pnpm/$pnpm_version/pnpm/bin"
70:           echo "$vp_pnpm_bin" >> "$GITHUB_PATH"
71:           "$vp_pnpm_bin/pnpm" --version
72: 
73:       - name: Setup EAS
74:         if: steps.expo-token.outputs.present == 'true'
75:         uses: expo/expo-github-action@c7b66a9c327a43a8fa7c0158e7f30d6040d2481e # v8.2.1
76:         with:
77:           eas-version: latest
78:           token: ${{ secrets.EXPO_PREVIEW_TOKEN }}
79:           packager: npm
80: 
81:       - name: Pull preview environment variables
82:         if: steps.expo-token.outputs.present == 'true'
83:         working-directory: apps/mobile
84:         run: |
85:           eas env:pull preview --non-interactive
86:           node --input-type=module <<'NODE'
87:           import { appendFileSync, readFileSync } from "node:fs";
88:           import { parseEnv } from "node:util";
89:           const env = parseEnv(readFileSync(".env.local", "utf8"));
90:           const googleServicesFile = env.T3CODE_ANDROID_GOOGLE_SERVICES_FILE;
91:           if (googleServicesFile) {
92:             appendFileSync(process.env.GITHUB_ENV, `T3CODE_ANDROID_GOOGLE_SERVICES_FILE=${googleServicesFile}\n`);
93:           }
… (17964 more characters in traces.json.gz)
```

**read** (completed)

```json
{
  "path": ".github/workflows/mobile-eas-preview-fork.yml"
}
```

Output:

```
Read file .github/workflows/mobile-eas-preview-fork.yml, lines 1-380
1: name: Mobile EAS Preview (Fork)
2: 
3: # EAS previews for fork PRs. This runs the PR's code with an Expo token: the
4: # app config and plugins run on this runner; both clients build on Blacksmith
5: # with preview signing credentials. The label is the maintainer's sign-off
6: # that they reviewed that code, so it covers exactly the commit it was applied
7: # to: this pins that commit and consumes the label before running anything. A
8: # later push deploys nothing until the label is applied again.
9: #
10: # Same-repo PRs deploy on every push while labeled, via mobile-eas-preview.yml.
11: 
12: on:
13:   pull_request_target:
14:     types: [labeled]
15: 
16: permissions:
17:   contents: read
18: 
19: jobs:
20:   preview:
21:     name: EAS Preview
22:     if: >-
23:       github.event.pull_request.head.repo.full_name != github.repository &&
24:       github.event.label.name == '🚀 Mobile Continuous Deployment'
25:     runs-on: blacksmith-8vcpu-ubuntu-2404
26:     concurrency:
27:       group: mobile-eas-preview-fork-${{ github.event.pull_request.number }}
28:       cancel-in-progress: true
29:     permissions:
30:       contents: read
31:       pull-requests: write
32:     outputs:
33:       ios_group: ${{ steps.ios_update.outputs.group }}
34:       ios_client: ${{ steps.ios_client.outputs.link }}
35:       group: ${{ steps.update.outputs.group }}
36:       client: ${{ steps.client.outputs.link }}
37:       ios_build: ${{ steps.ios_client.outputs.build }}
38:       ios_fingerprint: ${{ steps.ios_client.outputs.fingerprint }}
39:       build: ${{ steps.client.outputs.build }}
40:       fingerprint: ${{ steps.client.outputs.fingerprint }}
41:     env:
42:       APP_VARIANT: preview
43:       NODE_OPTIONS: --max-old-space-size=8192
44:       MOBILE_VERSION_POLICY: fingerprint
45:     steps:
46:       # If a maintainer removed the label first, that removal wins.
47:       - id: consume
48:         name: Consume the deployment label
49:         uses: actions/github-script@ed597411d8f924073f98dfc5c65a23a2325f34cd # v8.0.0
50:         with:
51:           script: |
52:             try {
53:               await github.rest.issues.removeLabel({
54:                 owner: context.repo.owner,
55:                 repo: context.repo.repo,
56:                 issue_number: context.payload.pull_request.number,
57:                 name: context.payload.label.name,
58:               });
59:               core.setOutput("consumed", "true");
60:             } catch (error) {
61:               if (error.status !== 404) throw error;
62:               core.info("The label was removed before this run could consume it. Skipping.");
63:               core.setOutput("consumed", "false");
64:             }
65: 
66:       - id: expo-token
67:         name: Check for EXPO_PREVIEW_TOKEN
68:         if: steps.consume.outputs.consumed == 'true'
69:         env:
70:           EXPO_TOKEN: ${{ secrets.EXPO_PREVIEW_TOKEN }}
71:         run: |
72:           if [ -n "$EXPO_TOKEN" ]; then
73:             echo "present=true" >> "$GITHUB_OUTPUT"
74:           else
75:             echo "present=false" >> "$GITHUB_OUTPUT"
76:             echo "EXPO_PREVIEW_TOKEN is not set; skipping EAS preview."
77:           fi
78: 
79:       # The head SHA from the label event, not the branch, so a push after the
80:       # label cannot swap in unreviewed code. No credentials stay in .git for
81:       # the PR's scripts to read.
82:       - name: Checkout reviewed commit
83:         if: steps.expo-token.outputs.present == 'true'
84:         uses: actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803 # v6.1.0
85:         with:
86:           ref: ${{ github.event.pull_request.head.sha }}
87:           fetch-depth: 0
88:           # No sparse-checkout: see mobile-eas-preview.yml.
89: 
90:       # Scripts and actions come from main, not from the PR.
91:       - name: Checkout trusted scripts
92:         if: step
… (14048 more characters in traces.json.gz)
```

**read** (completed)

```json
{
  "path": ".github/workflows/mobile-eas-production.yml"
}
```

Output:

```
Read file .github/workflows/mobile-eas-production.yml, lines 1-617
1: name: Mobile EAS Production
2: 
3: # Production builds and OTA updates run from CI (Linux) — never from a laptop.
4: # Under the fingerprint runtime-version policy the fingerprint must be computed
5: # in the same OS/pnpm as the EAS build; a macOS `eas build` computes a different
6: # fingerprint (platform-specific deps + pnpm version) and errors. On this Linux
7: # runner, with corepack pinning pnpm 10.24 in eas.json, local == build.
8: #
9: # Every merge reconciles native fingerprints and publishes matching OTAs.
10: # Store builds run here with `eas build --local` on Blacksmith (the android and
11: # ios jobs). Local builds never appear in `eas build:list`, so each finished build
12: # pushes a mobile-android-build/<version>/<fingerprint> or
13: # mobile-ios-build/<profile>/<version>/<fingerprint> tag that the reconcile reads.
14: # iOS prereleases use the testflight profile (3.0.0); App Store binaries use
15: # production and the committed app version, built manually. Both receive OTAs
16: # for their own major version. Android continues using production automatically.
17: # TestFlight beta review may still be required for subsequent builds.
18: # Hold native-change PRs (the "📱 Native Change" label) and merge them as a
19: # batch to avoid a store build per PR.
20: # workflow_dispatch remains as a manual override for both modes (e.g. to
21: # retry an errored build or force an OTA).
22: on:
23:   workflow_dispatch:
24:     inputs:
25:       mode:
26:         description: "build (+ auto-submit to TestFlight / Google Play) or update (OTA)"
27:         required: true
28:         type: choice
29:         default: build
30:         options:
31:           - build
32:           - update
33:       profile:
34:         description: "production: store release; testflight: iOS 3.0.0 beta"
35:         required: true
36:         type: choice
37:         default: production
38:         options:
39:           - production
40:           - testflight
41:       platform:
42:         description: "Target platform"
43:         required: true
44:         type: choice
45:         default: all
46:         options:
47:           - ios
48:           - android
49:           - all
50:       version:
51:         description: "Optional build version override (blank uses profile default; store overrides are committed)"
52:         required: false
53:         type: string
54:       message:
55:         description: "OTA update message (mode=update only)"
56:         required: false
57:         type: string
58:   push:
59:     branches: [main]
60:     paths:
61:       - apps/mobile/**
62:       - packages/client-runtime/**
63:       - packages/contracts/**
64:       - packages/shared/**
65:       - assets/**
66:       - scripts/**
67:       - patches/**
68:       - pnpm-lock.yaml
69:       - pnpm-workspace.yaml
70:       - .github/workflows/mobile-eas-production.yml
71: 
72: jobs:
73:   production:
74:     name: EAS ${{ inputs.profile || 'production' }} ${{ github.event_name == 'push' && 'auto' || inputs.mode }}
75:     if: github.repository == 'pingdotgg/t3code'
76:     runs-on: blacksmith-8vcpu-ubuntu-2404
77:     # Serialize runs so OTAs publish in merge order. GitHub keeps at most one
78:     # queued job per group, so a burst of merges collapses into one run of the
79:     # newest commit — intermediate commits don't need their own OTA.
80:     concurrency:
81:       group: mobile-eas-production
82:       cancel-in-progress: false
83:     permissions:
84:       contents: read
85:     outputs:
86:       android_build: ${{ steps.reconcile.outputs.android_build || steps.android_manual.outputs.android_build }}
87:       android_fingerprint: ${{ steps.reconcile.outputs.android_fingerprint || steps.android_manual.outputs.android_fingerprint }}
88:       android_version: ${{ steps.reconcile.outputs.android_version || steps.android_manual.outputs.android_version }}
89:       android_sha:
… (28148 more characters in traces.json.gz)
```

**read** (completed)

```json
{
  "path": ".github/workflows/mobile-dev-client.yml"
}
```

Output:

```
Read file .github/workflows/mobile-dev-client.yml, lines 1-285
1: name: Mobile Dev Client
2: run-name: ${{ github.event_name == 'workflow_dispatch' && format('Dev client {0}{1} {2}', inputs.platform, inputs.platform == 'android' && format(' {0}', inputs.abi) || '', inputs.fingerprint) || '' }}
3: 
4: # Builds the simulator and emulator development client for a commit's native
5: # fingerprint and shares it through the native-client cache, the one
6: # `vp run mobile:install` reads on every machine. Android builds with Gradle,
7: # ccache, and pnpm state on a sticky disk; iOS builds on a macOS runner, so no
8: # machine needs Xcode or an EAS build for it.
9: #
10: # - push to main: main's client is cached before anyone asks for it.
11: # - workflow_dispatch: `mobile:install` starts this for the checkout's HEAD on a
12: #   cache miss, when the person running it may dispatch workflows here, and
13: #   waits for the client in the cache. The run name is how it finds its run.
14: # - pull_request (this file or the script): builds without sharing, as a check.
15: on:
16:   push:
17:     branches: [main]
18:     paths:
19:       - apps/mobile/**
20:       - packages/client-runtime/**
21:       - packages/contracts/**
22:       - packages/shared/**
23:       - assets/**
24:       - patches/**
25:       - scripts/mobile-native-client.ts
26:       - package.json
27:       - pnpm-lock.yaml
28:       - pnpm-workspace.yaml
29:       - .github/workflows/mobile-dev-client.yml
30:   pull_request:
31:     paths:
32:       - .github/workflows/mobile-dev-client.yml
33:       - scripts/mobile-native-client.ts
34:   workflow_dispatch:
35:     inputs:
36:       ref:
37:         description: Commit to build (default main)
38:         required: false
39:         type: string
40:       platform:
41:         description: Platform
42:         required: true
43:         default: android
44:         type: choice
45:         options: [android, ios]
46:       abi:
47:         description: Android ABI of the device
48:         required: true
49:         default: x86_64
50:         type: choice
51:         options: [x86_64, arm64-v8a]
52:       fingerprint:
53:         description: Native fingerprint the caller expects; the run fails when the commit's differs
54:         required: false
55:         type: string
56: 
57: permissions:
58:   contents: read
59: 
60: jobs:
61:   android:
62:     name: Android ${{ matrix.abi }}
63:     if: github.repository == 'pingdotgg/t3code' && (github.event_name != 'workflow_dispatch' || inputs.platform == 'android')
64:     runs-on: blacksmith-32vcpu-ubuntu-2404
65:     timeout-minutes: 45
66:     strategy:
67:       fail-fast: false
68:       matrix:
69:         # Pool emulators are x86_64; a dispatch builds the ABI it asks for.
70:         abi: ${{ github.event_name == 'workflow_dispatch' && fromJSON(format('["{0}"]', inputs.abi)) || fromJSON('["x86_64"]') }}
71:     concurrency:
72:       # One run per client: a second request for the same fingerprint waits and finds it
73:       # in the cache. A shared group would drop every waiting run but the newest.
74:       group: mobile-dev-client-android-${{ matrix.abi }}-${{ github.event_name == 'pull_request' && github.event.pull_request.number || inputs.fingerprint || github.sha }}
75:       cancel-in-progress: ${{ github.event_name == 'pull_request' }}
76:     env:
77:       NODE_OPTIONS: --max-old-space-size=8192
78:       ABI: ${{ matrix.abi }}
79:       EXPECTED_FINGERPRINT: ${{ inputs.fingerprint }}
80:       # A pull request checks that the build works: it builds even on a cache hit and shares nothing.
81:       T3_NATIVE_CLIENT_CACHE: ${{ github.event_name == 'pull_request' && 'off' || '' }}
82:       # Gradle and Xcode output goes to the job log, not a file on the runner.
83:       T3_NATIVE_CLIENT_VERBOSE: "1"
84:     steps:
85:       - name: Checkout
86:         uses: actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803 # v6.1.0
87:         with:
88:           r
… (10427 more characters in traces.json.gz)
```

**read** (completed)

```json
{
  "path": ".github/actions/eas-local-build/action.yml"
}
```

Output:

```
Read file .github/actions/eas-local-build/action.yml, lines 1-188
1: name: EAS local build
2: description: Installs the toolchain and mobile dependencies, then runs `eas build --local` on this runner.
3: 
4: inputs:
5:   platform:
6:     description: android or ios
7:     required: true
8:   profile:
9:     description: eas.json build profile
10:     required: true
11:   environment:
12:     description: EAS environment to pull, preview or production
13:     required: true
14:   expo-token:
15:     description: Expo token for that environment
16:     required: true
17:   output:
18:     description: Path the build artifact is written to
19:     required: true
20:   cache:
21:     description: "false for untrusted code: no sticky disk and no EAS cache, so nothing it writes reaches trusted builds"
22:     default: "true"
23:   sourcemaps-r2:
24:     description: R2 credentials for the eas-build-on-success source map upload; EAS secrets don't reach local builds
25:     default: ""
26: 
27: runs:
28:   using: composite
29:   steps:
30:     - name: Prepare Android build cache
31:       if: inputs.platform == 'android' && inputs.cache == 'true'
32:       shell: bash
33:       env:
34:         CACHE_NAME: ${{ inputs.environment == 'production' && 'store' || 'preview' }}
35:       run: |
36:         cache="$HOME/.cache/t3-android-$CACHE_NAME"
37:         {
38:           echo "GRADLE_USER_HOME=$cache/gradle"
39:           echo "CCACHE_DIR=$cache/ccache"
40:           echo "CCACHE_MAXSIZE=5G"
41:           # Gradle installs the NDK fresh each run, so key on the compiler's version, not its mtime.
42:           echo "CCACHE_COMPILERCHECK=%compiler% -v"
43:           echo "pnpm_config_store_dir=$cache/pnpm-store"
44:           # eas build --local copies the project here. A fixed path keeps
45:           # ccache keys stable, and the same disk as the store lets pnpm hardlink.
46:           echo "EAS_LOCAL_BUILD_WORKINGDIR=$cache/eas-build"
47:           echo "CCACHE_BASEDIR=$cache/eas-build"
48:           # CMake (3.17+) reads these, and AGP passes Gradle's environment through.
49:           echo "CMAKE_C_COMPILER_LAUNCHER=ccache"
50:           echo "CMAKE_CXX_COMPILER_LAUNCHER=ccache"
51:         } >> "$GITHUB_ENV"
52: 
53:     - name: Mount Android build cache
54:       if: inputs.platform == 'android' && inputs.cache == 'true'
55:       uses: useblacksmith/stickydisk@3f6be1451e3cad893b778bc93495c80452a5da26 # v1.7.2
56:       with:
57:         key: ${{ github.repository }}-android-${{ inputs.environment == 'production' && 'store' || 'preview' }}-build
58:         path: ~/.cache/t3-android-${{ inputs.environment == 'production' && 'store' || 'preview' }}
59: 
60:     - name: Configure Gradle and ccache
61:       if: inputs.platform == 'android' && inputs.cache == 'true'
62:       shell: bash
63:       run: |
64:         mkdir -p "$GRADLE_USER_HOME" "$CCACHE_DIR"
65:         rm -rf "$EAS_LOCAL_BUILD_WORKINGDIR"
66:         # No daemon: nothing should hold the sticky disk open when it is committed.
67:         printf 'org.gradle.caching=true\norg.gradle.daemon=false\n' > "$GRADLE_USER_HOME/gradle.properties"
68:         sudo sed -i 's|http://|https://|g' /etc/apt/blacksmith-ubuntu-mirrors.txt /etc/apt/sources.list.d/ubuntu.sources
69:         sudo apt-get update -qq && sudo apt-get install -y -qq ccache
70:         ccache --zero-stats
71: 
72:     # Matches the EAS build image in eas.json.
73:     - name: Select Xcode 27.1
74:       if: inputs.platform == 'ios'
75:       shell: bash
76:       run: |
77:         xcode=/Applications/Xcode_27.1.app
78:         if [ ! -d "$xcode" ]; then
79:           ls -d /Applications/Xcode*.app
80:           echo "::error::Xcode 27.1 is not on this runner."
81:           exit 1
82:         fi
83:         sudo xcode-select -s "$xcode/Contents/Developer"
84:         xcodebuild -version
85:         echo "- Xcode: \`$(basename "$xcode")\`" >> "$GITHUB_STEP_SUMMARY"
86: 
87:     # EAS's credentials step fails to
… (4550 more characters in traces.json.gz)
```

**read** (completed)

```json
{
  "path": ".github/actions/record-build-tag/action.yml"
}
```

Output:

```
Read file .github/actions/record-build-tag/action.yml, lines 1-55
1: name: Record build tag
2: description: Pushes the tag that tells later runs a build for this fingerprint exists.
3: 
4: inputs:
5:   tag:
6:     description: Tag name, without refs/tags/
7:     required: true
8:   message:
9:     description: Annotated tag message; empty makes a lightweight tag
10:     default: ""
11:   replace:
12:     description: "true replaces an existing tag; otherwise an existing tag counts as recorded"
13:     default: "false"
14:   token:
15:     description: Token with contents write
16:     required: true
17: 
18: runs:
19:   using: composite
20:   steps:
21:     - name: Record build tag
22:       shell: bash
23:       env:
24:         TAG: ${{ inputs.tag }}
25:         MESSAGE: ${{ inputs.message }}
26:         REPLACE: ${{ inputs.replace }}
27:         GH_TOKEN: ${{ inputs.token }}
28:       run: |
29:         git config user.name "github-actions[bot]"
30:         git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
31:         remote="https://x-access-token:${GH_TOKEN}@github.com/${GITHUB_REPOSITORY}.git"
32:         # GitHub occasionally fails ref writes server-side ("fatal error in commit_refs").
33:         for attempt in 1 2 3; do
34:           old="$(git ls-remote "$remote" "refs/tags/$TAG" | while read -r sha ref; do
35:             if [ "$ref" = "refs/tags/$TAG" ]; then echo "$sha"; fi
36:           done)"
37:           if [ -n "$old" ] && [ "$REPLACE" != "true" ]; then
38:             echo "$TAG exists."
39:             exit 0
40:           fi
41:           if [ -n "$MESSAGE" ]; then
42:             git tag -f -a "$TAG" -m "$MESSAGE"
43:           else
44:             git tag -f "$TAG"
45:           fi
46:           # An empty lease means the tag must not exist yet.
47:           if git push --force-with-lease="refs/tags/$TAG:$old" "$remote" "refs/tags/$TAG"; then
48:             exit 0
49:           fi
50:           if [ "$attempt" = 3 ]; then
51:             echo "::error::Could not push $TAG."
52:             exit 1
53:           fi
54:           sleep $((attempt * 15))
55:         done
```

**read** (completed)

```json
{
  "path": ".github/actions/drop-checkout-credentials/action.yml"
}
```

Output:

```
Read file .github/actions/drop-checkout-credentials/action.yml, lines 1-31
1: name: Drop checkout credentials
2: description: Removes the token actions/checkout leaves behind, so later steps can run dependency and build scripts.
3: 
4: # checkout keeps the token in a file under RUNNER_TEMP that .git/config includes, so
5: # both go. `persist-credentials: false` fails in this repo: its cleanup runs `git
6: # submodule foreach`, which stops at the vendored gitlinks under .repos (no .gitmodules).
7: runs:
8:   using: composite
9:   steps:
10:     - name: Drop checkout credentials
11:       shell: bash
12:       run: |
13:         for dir in . .trusted; do
14:           [ -e "$dir/.git" ] || continue
15:           git -C "$dir" config --local --get-regexp '^includeif\..*\.path$' | while read -r key file; do
16:             rm -f "$file"
17:             git -C "$dir" config --local --unset-all "$key"
18:           done
19:           git -C "$dir" config --local --name-only --get-regexp '^http\..*\.extraheader$' | while read -r key; do
20:             git -C "$dir" config --local --unset-all "$key"
21:           done
22:           if git -C "$dir" config --local --get-regexp 'extraheader|includeif'; then
23:             echo "::error::checkout credentials are still configured in $dir"
24:             exit 1
25:           fi
26:         done
27:         rm -f "$RUNNER_TEMP"/git-credentials-*.config
28:         if ls "$RUNNER_TEMP"/git-credentials-*.config 2>/dev/null; then
29:           echo "::error::a checkout credential file is still present"
30:           exit 1
31:         fi
```

## Turn 2

Thinking:

```
**Confirming pipefail cleanup bug**
```

**read** (completed)

```json
{
  "path": ".review-history/.github/workflows/mobile-eas-production.yml.md"
}
```

Output:

```
Read file .review-history/.github/workflows/mobile-eas-production.yml.md, lines 1-16
1: # .github/workflows/mobile-eas-production.yml
2: 
3: This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.
4: 
5: Past fixes, newest first:
6: - 2026-10-28. Android merges stop cutting a new Play Store build every time.
7: - 2026-10-19. Skip production workflows in forks.
8: - 2026-10-16. Android fingerprint covers Expo native modules again.
9: - 2026-10-15. Separate TestFlight and store release versions.
10: - 2026-10-02. Production OTAs no longer reach the previous major's store binaries.
11: - 2026-08-11. Guard App Store release versions.
12: 
13: Past bot comments:
14: - Lines changed later. Major. Apply the fingerprint guard to manual production updates. Reply: The check now lives in its own `Verify fingerprints hash Expo native modules` step that runs before both `Publish OTA update (manual)` and the push reconcile, for every platform the run targets, and f...
15: - Lines not changed. Minor. Declare and assign `T3CODE_MOBILE_VERSION` separately. Reply: All three lookups now assign before exporting.
16: - Lines changed later. Minor. Pass `inputs.message` through an environment variable.
```

**read** (completed)

```json
{
  "path": ".review-history/.github/workflows/mobile-eas-preview.yml.md"
}
```

Output:

```
Read file .review-history/.github/workflows/mobile-eas-preview.yml.md, lines 1-11
1: # .github/workflows/mobile-eas-preview.yml
2: 
3: This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.
4: 
5: Past fixes, newest first:
6: - 2026-10-01. Pin eas-cli so mobile PR previews deploy again.
7: - 2026-07-30. Drop sparse-checkout from EAS workflows.
8: 
9: Past bot comments:
10: - Lines changed later. Medium. Line 25 interpolates `${{ secrets.EXPO_TOKEN }}` directly into the shell script, so if the token contains shell metacharacters (e.g., backticks, `$()`, semicolons), the shell executes them as commands rather than treating the token as literal data.
11: - Lines not changed. High. Line 70 pins the `continuous-deploy-fingerprint` action to `@main`, a mutable branch.
```

**read** (completed)

```json
{
  "path": ".github/scripts/mobile-ios-preview-record.cjs"
}
```

Output:

```
Read file .github/scripts/mobile-ios-preview-record.cjs, lines 1-32
1: const { readFileSync } = require("node:fs");
2: 
3: function readClient(value, now = Date.now()) {
4:   try {
5:     const record = JSON.parse(value);
6:     return typeof record?.link === "string" && Date.parse(record.expiresAt) > now
7:       ? record.link
8:       : "";
9:   } catch {
10:     return "";
11:   }
12: }
13: 
14: function createRecord(link, profile) {
15:   const expiration = /<key>ExpirationDate<\/key>\s*<date>([^<]+)<\/date>/.exec(profile)?.[1];
16:   if (!expiration || !Number.isFinite(Date.parse(expiration))) {
17:     throw new Error("The provisioning profile has no valid ExpirationDate.");
18:   }
19:   return JSON.stringify({ link, expiresAt: new Date(expiration).toISOString() });
20: }
21: 
22: if (require.main === module) {
23:   if (process.argv[2] === "read") {
24:     process.stdout.write(readClient(readFileSync(0, "utf8")));
25:   } else if (process.argv[2] === "create") {
26:     process.stdout.write(createRecord(process.argv[3], readFileSync(process.argv[4], "utf8")));
27:   } else {
28:     throw new Error("Expected read or create.");
29:   }
30: }
31: 
32: module.exports = { createRecord, readClient };
```

**shell** (completed)

```sh
git status --short
```

Output:

```
 D .repos/alchemy-effect/packages/cloudflare-runtime/src/rolldown/test/fixtures/cloudflare-imports/node_modules/@fixtures/cloudflare-builtins/index.js
 D .repos/alchemy-effect/packages/cloudflare-runtime/src/rolldown/test/fixtures/cloudflare-imports/node_modules/@fixtures/cloudflare-builtins/package.json
 D .repos/alchemy-effect/packages/cloudflare-runtime/src/rolldown/test/fixtures/module-resolution/node_modules/@fixtures/legacy-main-fields-package/browser.js
 D .repos/alchemy-effect/packages/cloudflare-runtime/src/rolldown/test/fixtures/module-resolution/node_modules/@fixtures/legacy-main-fields-package/main.js
 D .repos/alchemy-effect/packages/cloudflare-runtime/src/rolldown/test/fixtures/module-resolution/node_modules/@fixtures/legacy-main-fields-package/module.js
 D .repos/alchemy-effect/packages/cloudflare-runtime/src/rolldown/test/fixtures/module-resolution/node_modules/@fixtures/legacy-main-fields-package/package.json
 D .repos/alchemy-effect/packages/cloudflare-runtime/src/rolldown/test/fixtures/module-resolution/node_modules/@fixtures/module-resolution-package/feature.js
 D .repos/alchemy-effect/packages/cloudflare-runtime/src/rolldown/test/fixtures/module-resolution/node_modules/@fixtures/module-resolution-package/index.js
 D .repos/alchemy-effect/packages/cloudflare-runtime/src/rolldown/test/fixtures/module-resolution/node_modules/@fixtures/module-resolution-package/package.json
?? .review-history/

```

**shell** (completed)

```sh
git show main:.github/workflows/mobile-eas-preview.yml | sed -n '480,530p'
```

Output:

```
    needs: ios
    if: needs.ios.outputs.build == 'true'
    runs-on: blacksmith-12vcpu-macos-27
    timeout-minutes: 60
    concurrency:
      # One build per fingerprint; a second PR with the same one finds the tag.
      group: mobile-ios-preview-build-${{ needs.ios.outputs.fingerprint }}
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
      FINGERPRINT: ${{ needs.ios.outputs.fingerprint }}
      BUILD_TAG: mobile-ios-preview-build/${{ needs.ios.outputs.fingerprint }}
    steps:
      - name: Checkout
        uses: actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803 # v6.1.0
        with:
          fetch-depth: 0

      - name: Setup Node
        uses: actions/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c38 # v6.5.0
        with:
          node-version-file: package.json

      - id: record
        name: Check build record
        run: |
          if git fetch --quiet origin "refs/tags/$BUILD_TAG:refs/tags/$BUILD_TAG" 2>/dev/null; then
            link="$(git tag -l --format='%(contents)' "$BUILD_TAG" | node .github/scripts/mobile-ios-preview-record.cjs read)"
            if [ -n "$link" ]; then
              echo "built=true" >> "$GITHUB_OUTPUT"
              echo "link=$link" >> "$GITHUB_OUTPUT"
            fi
          fi

      # The steps below run the PR's dependency and build scripts; they get no token.
      # checkout keeps it in a file under RUNNER_TEMP that .git/config includes, so both
      # go. Asking checkout not to persist it fails here: that cleanup runs `git submodule
      # foreach`, which stops at the vendored gitlinks under .repos (no .gitmodules entry).
      - name: Drop checkout credentials
        run: |
          for dir in . .trusted; do
            [ -e "$dir/.git" ] || continue

```

**shell** (completed)

```sh
git diff --stat main...HEAD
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

```

## Turn 3

Thinking:

```
**Checking pipeline failure**
```

Thinking:

```
**Verifying checkout failures**
```

Thinking:

```
**Inspecting preview config**
```

**grep** (completed)

```json
{
  "pattern": "T3CODE_ANDROID_GOOGLE_SERVICES_FILE",
  "path": "apps/mobile"
}
```

Output:

```
Found 2 matches
/work/apps/mobile/app.config.ts:
  Line 300:     ...(repoEnv.T3CODE_ANDROID_GOOGLE_SERVICES_FILE

  Line 301:       ? { googleServicesFile: repoEnv.T3CODE_ANDROID_GOOGLE_SERVICES_FILE }

```

**grep** (completed)

```json
{
  "pattern": "workflow_dispatch|--ref|fingerprint",
  "path": "scripts/mobile-native-client.ts",
  "limit": 30
}
```

Output:

```
Found 30 matches
/work/scripts/mobile-native-client.ts:
  Line 23: const NativeClientRecord = Schema.Struct({ fingerprint: Schema.String, binary: Schema.String });

  Line 48:   fingerprint: string,

  Line 54:   return record.fingerprint === fingerprint ? "compatible" : "stale";

  Line 61:   fingerprint: Effect.Effect<string, E, R>;

  Line 64:   install: (fingerprint: string) => Effect.Effect<ArtifactSource, E, R>;

  Line 67:   const fingerprint = yield* operations.fingerprint;

  Line 69:     fingerprint,

  Line 74:     return { status, installed: false, fingerprint };

  Line 76:   const source = yield* operations.install(fingerprint);

  Line 82:   yield* operations.saveRecord({ fingerprint, binary });

  Line 83:   return { status: "compatible" as const, installed: true, source, fingerprint };

  Line 254: const fingerprint = Effect.fn("nativeClient.fingerprint")(function* (platform: NativePlatform) {

  Line 259:     `const f = require('expo/fingerprint'); f.createFingerprintAsync(process.cwd(), { platforms: [process.argv[1]], silent: true, ignorePaths: ['android/**', 'ios/**'], sourceSkips: f.DEFAULT_SOURCE_SKIPS | f.SourceSkips.ExpoConfigExtraSection }).then(fp => console.log('T3_NATIVE_FINGERPRINT=' + fp.hash)).catch(e => { console.error(e); process.exitCode = 1; });`,

  Line 267:     return yield* new NativeClientError({ message: "Expo did not return a native fingerprint." });

  Line 652:   // A concurrent ensure may have published the same fingerprint first; either copy is valid.

  Line 778:     // Native edits during the build would publish this binary under a fingerprint it doesn't match.

  Line 779:     if ((yield* fingerprint(platform)) !== expected)

  Line 790: /** Keep the newest few fingerprints per platform; each artifact is a few hundred megabytes. */

  Line 835: export const buildRunTitle = (platform: NativePlatform, abi: string | null, fingerprint: string) =>

  Line 836:   `Dev client ${platform}${abi ? ` ${abi}` : ""} ${fingerprint}`;

  Line 863:  * not have (the workflow rejects a fingerprint it does not compute), or a failed run.

  Line 870:     fingerprint: string,

  Line 895:     const title = buildRunTitle(platform, abi, fingerprint);

  Line 907:           "workflow_dispatch",

  Line 932:           "--ref",

  Line 941:           `fingerprint=${fingerprint}`,

  Line 982:   fingerprint: string,

  Line 986:   const key = `${platform}/${abi ? `development-${abi}` : "development"}/${fingerprint}`;

  Line 1007:       yield* prune(path.dirname(directory), fingerprint);

  Line 1011:   if (remote && (yield* buildOnBlacksmith(remote, platform, abi, fingerprint, key, directory))) {


(Results are truncated: showing first 30 results. Consider using a more specific path or pattern.)
```

**glob** (completed)

```json
{
  "pattern": "**/*.md",
  "path": ".review-history/.github"
}
```

Output:

```
/work/.review-history/.github/workflows/mobile-eas-production.yml.md
/work/.review-history/.github/workflows/mobile-eas-preview.yml.md
```

## Turn 4

Thinking:

```
**Confirming local cleanup**
```

**shell** (completed)

```sh
bash --noprofile --norc -eo pipefail -c 'git config --local --name-only --get-regexp "^http\\..*\\.extraheader$" | while read -r key; do :; done; echo reached'
```

Output:

```
(no output)Exit code: 1
```

## Turn 5

Thinking:

```
**Inspecting workflow dispatch**
```

**read** (completed)

```json
{
  "path": "scripts/mobile-native-client.ts",
  "offset": 900,
  "limit": 54
}
```

Output:

```
Read file scripts/mobile-native-client.ts, lines 900-953
900:           "run",
901:           "list",
902:           "--repo",
903:           repository,
904:           "--workflow",
905:           buildWorkflow,
906:           "--event",
907:           "workflow_dispatch",
908:           "--limit",
909:           "30",
910:           "--json",
911:           "displayTitle,status,conclusion,createdAt",
912:         ],
913:         false,
914:         repo,
915:       ).pipe(
916:         Effect.flatMap(decodeWorkflowRuns),
917:         Effect.map((runs) => remoteBuildState(runs, title, sinceMs)),
918:         // A failed listing says nothing about the build; keep waiting on the cache.
919:         Effect.orElseSucceed((): RemoteBuildState => "none"),
920:       );
921:     const started = yield* Clock.currentTimeMillis;
922:     const joined = (yield* state(started - remoteBuildJoinMs)) === "running";
923:     if (!joined) {
924:       const dispatched = yield* command(
925:         "gh",
926:         [
927:           "workflow",
928:           "run",
929:           buildWorkflow,
930:           "--repo",
931:           repository,
932:           "--ref",
933:           "main",
934:           "-f",
935:           `ref=${sha}`,
936:           "-f",
937:           `platform=${platform}`,
938:           "-f",
939:           `abi=${abi ?? "x86_64"}`,
940:           "-f",
941:           `fingerprint=${fingerprint}`,
942:         ],
943:         false,
944:         repo,
945:       ).pipe(
946:         Effect.as(true),
947:         Effect.orElseSucceed(() => false),
948:       );
949:       if (!dispatched) return false;
950:     }
951:     yield* Console.error(
952:       `${joined ? "A Blacksmith build of" : "Building"} ${key} ${joined ? "is already running" : "on Blacksmith"}; waiting for it in the shared cache...`,
953:     );
[Output truncated. Continue reading with offset: 954]
```

## Turn 6

Thinking:

```
**Checking preview Firebase configuration**
```

```json
{"candidates":[{"file":".github/actions/drop-checkout-credentials/action.yml","line":19,"title":"Credential cleanup fails when checkout uses include files","body":"The composite step explicitly uses `shell: bash`, which runs with `-e -o pipefail` on GitHub Actions. When checkout stores its credential in an `includeIf` file, there is normally no local `http.*.extraheader` key: `git config --get-regexp` returns 1, so this pipeline fails the step before the final checks. The same problem affects the first pipeline when there is no includeIf key. I reproduced the no-match pipeline exiting 1 under the GitHub bash options. This can stop all four mobile workflows before they build.","sure":5},{"file":".github/workflows/mobile-dev-client.yml","line":110,"title":"Dispatching a build for an older commit cannot load the cleanup action","body":"The workflow is dispatched from main with `inputs.ref` set to the commit whose native client is wanted. Checkout switches the workspace to that commit, so a commit predating this PR does not contain `./.github/actions/drop-checkout-credentials`; the local action fails to load before the build. This breaks remote cache-miss builds for older main commits and branches that have not incorporated this action. The iOS job has the same issue.","sure":5},{"file":".github/actions/record-build-tag/action.yml","line":34,"title":"Retry loop exits immediately if the remote tag lookup fails","body":"If `git ls-remote` encounters a transient GitHub or network error, the command substitution returns a failure under the composite step's `bash -e -o pipefail`, terminating the step on the first attempt rather than reaching the retry loop. For store builds this happens after submission, leaving no record and causing a later reconciliation to rebuild and resubmit. The retry needs to cover lookup failures as well as push failures.","sure":5},{"file":".github/actions/eas-local-build/action.yml","line":156,"title":"Do not require the Android Google services file for preview builds","body":"The shared action now throws when the preview environment lacks `T3CODE_ANDROID_GOOGLE_SERVICES_FILE`, although both previous Android preview build paths treated it as optional and `app.config.ts` also conditionally includes it. If the preview environment intentionally omits that production integration, same-repository and fork Android previews now fail before building. The existing production-only requirement should remain scoped to production.","sure":4}]}
```
