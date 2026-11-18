# Session 7: verify

Model: anthropic/claude-opus-5-5 (high). Time: 0.7 min. Tokens: 12 input, 55045 cached, 3718 output.

## Prompt

````markdown
You verify candidate bugs that other reviewers found in pull request #37755 in pingdotgg/t3code ("ci(mobile): share one local build action across preview and store builds"). You get a few candidates, so check each one properly in the code before you decide.

# Repository

The working directory is pingdotgg/t3code at commit 209f7842acc670b6fcdd858d726b42cb45dc0834, the head of this pull request. The branch `main` is at 15271c8d00875d2fb03a71cf8dec778273c19cdd. The changes under review are `git diff main...HEAD`, shown under "Diff" below. You can read any file and run read-only commands such as `rg`, `git` and `sed`. Do not write files and do not run tests: decide each candidate from the code. Other verifiers work in the same checkout at the same time.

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

# Candidates

[5] .github/actions/eas-local-build/action.yml:156 Android previews now require a previously optional Google services file
If the preview EAS environment has no T3CODE_ANDROID_GOOGLE_SERVICES_FILE, both same-repository and fork Android preview builds now fail before building. Previously both preview paths exported it only when present, and app.config.ts also treats it as optional. The new requirement was copied from production but applies to every Android environment.

[6] .github/actions/record-build-tag/action.yml:33 Retry failures while looking up the remote tag
If `git ls-remote` encounters a transient network or GitHub ref-service error, pipefail makes the assignment fail and `bash -e` exits immediately, before the retry loop reaches its push or sleep. This affects both preview and submitted store builds; a store submission can succeed but be left unrecorded, causing a later merge to rebuild it. The previous store implementation continued its retry loop when the ref lookup failed.

[7] .github/actions/record-build-tag/action.yml:33 Retry failures while reading the remote tag too
If git ls-remote encounters a transient GitHub or network failure, its pipeline fails under the composite step's bash -e -o pipefail settings. The assignment exits the step immediately, before the retry loop can retry, so a successfully submitted store build remains unrecorded and a later merge can build and submit it again. The retry currently only handles failures from git push.

[8] .github/actions/record-build-tag/action.yml:34 Retry loop exits immediately if the remote tag lookup fails
If `git ls-remote` encounters a transient GitHub or network error, the command substitution returns a failure under the composite step's `bash -e -o pipefail`, terminating the step on the first attempt rather than reaching the retry loop. For store builds this happens after submission, leaving no record and causing a later reconciliation to rebuild and resubmit. The retry needs to cover lookup failures as well as push failures.

[9] .github/actions/record-build-tag/action.yml:34 A failed remote lookup bypasses the tag retry loop
If git ls-remote encounters a transient GitHub or network error after a build has been submitted, bash's pipefail and errexit cause the assignment to fail and the action to exit immediately. None of the three attempts or their delays is reached, so the submitted build is left unrecorded and a later reconciliation can build and submit it again.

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

1. The evaluation is frozen at 2026-11-16T12:10:28-08:00. Do not read the review comments, discussion or later commits of pull request #37755. Do not use content created after 2026-11-16T12:10:28-08:00.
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
I'm going through the candidates now, starting with the one where the action throws on Android when the Google services file is missing. Previously preview builds were lenient about that file, so the open question is whether the preview environment actually lacks it. The code alone can't settle that, so I'll check app.config.ts. Whether the trigger is real depends on the external EAS preview setup, and the PR seems to have made the file required on purpose, since the action explicitly throws for Android.

I'm now checking the composite shell steps. With bash run under pipefail, a failing `git ls-remote` inside the command substitution makes the assignment exit nonzero, so the step aborts, and that holds inside the for loop. Unlike the earlier store version, which tolerated failure in an `if` condition, this new code regresses on transient network errors, so the retry loop's purpose is in question.

I'm settling on the composite shell finding as confirmed: a failing `git ls-remote` under pipefail aborts the step, unlike the earlier store version that tolerated it in an `if` condition. The retry comment is about server-side write failures, not lookups, so this is a regression. Now I'll check app.config.ts for the Android Google services candidate.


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

**shell** (completed)

```sh
git log --oneline main..HEAD; git show HEAD --stat | head -30
```

Output:

```
209f7842ac ci(mobile): share one local build action across preview and store builds
commit 209f7842acc670b6fcdd858d726b42cb45dc0834
Author: Julius Marminge <51714798+juliusmarminge@users.noreply.github.com>
Date:   Mon Nov 16 12:10:28 2026 -0800

    ci(mobile): share one local build action across preview and store builds
    
    Preview, fork preview, and store builds each carried their own copy of the
    toolchain setup, credential cleanup, and tag push. They now call three local
    actions. iOS store builds always run locally; the EAS cloud path behind
    MOBILE_IOS_LOCAL_BUILDS is gone.
    
    Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

 .../actions/drop-checkout-credentials/action.yml   |  31 ++
 .github/actions/eas-local-build/action.yml         | 188 ++++++++++++
 .github/actions/record-build-tag/action.yml        |  55 ++++
 .github/workflows/mobile-dev-client.yml            |  38 +--
 .github/workflows/mobile-eas-preview-fork.yml      | 225 +++-----------
 .github/workflows/mobile-eas-preview.yml           | 313 +++----------------
 .github/workflows/mobile-eas-production.yml        | 335 ++++-----------------
 7 files changed, 417 insertions(+), 768 deletions(-)

```

## Turn 2

Thinking:

```
I'm considering whether the preview environment has the file, since the code alone doesn't say. The old code made it optional in preview but the new code requires it on Android everywhere, which looks like a behavior change. The commit message doesn't mention it, so I want to check app.config.ts around line 290 and the eas.json preview profile to see if it was deliberate.


```

**read** (completed)

```json
{
  "path": "apps/mobile/app.config.ts",
  "offset": 280,
  "limit": 30
}
```

Output:

```
Read file apps/mobile/app.config.ts, lines 280-309
280:       NSPhotoLibraryAddUsageDescription: "Allow T3 Code to save images to your photo library.",
281:       // System picture in picture needs background audio to start and survive outside the app.
282:       UIBackgroundModes: ["audio"],
283:       ITSAppUsesNonExemptEncryption: false,
284:       // Capture builds disable multitasking because iPadOS otherwise ignores orientation requests.
285:       ...(process.env.T3_SHOWCASE_CAPTURE_BUILD === "1"
286:         ? {
287:             "UISupportedInterfaceOrientations~ipad": [
288:               "UIInterfaceOrientationPortrait",
289:               "UIInterfaceOrientationPortraitUpsideDown",
290:               "UIInterfaceOrientationLandscapeLeft",
291:               "UIInterfaceOrientationLandscapeRight",
292:             ],
293:           }
294:         : {}),
295:     },
296:   },
297:   android: {
298:     icon: variant.assets.appIcon,
299:     package: variant.androidPackage,
300:     ...(repoEnv.T3CODE_ANDROID_GOOGLE_SERVICES_FILE
301:       ? { googleServicesFile: repoEnv.T3CODE_ANDROID_GOOGLE_SERVICES_FILE }
302:       : {}),
303:     adaptiveIcon: {
304:       backgroundColor: variant.assets.androidAdaptiveBackgroundColor,
305:       ...(variant.assets.androidAdaptiveBackgroundImage
306:         ? { backgroundImage: variant.assets.androidAdaptiveBackgroundImage }
307:         : {}),
308:       foregroundImage: variant.assets.androidAdaptiveForeground,
309:       monochromeImage: variant.assets.androidMonochromeIcon,
[Output truncated. Continue reading with offset: 310]
```

**grep** (completed)

```json
{
  "pattern": "GOOGLE_SERVICES|google-services",
  "path": ".",
  "include": "*.{md,yml,json,ts}"
}
```

Output:

```
Found 18 matches
/work/.github/actions/eas-local-build/action.yml:
  Line 155:         const googleServicesFile = env.T3CODE_ANDROID_GOOGLE_SERVICES_FILE;

  Line 157:           throw new Error(`T3CODE_ANDROID_GOOGLE_SERVICES_FILE is missing from the ${process.env.ENVIRONMENT} environment`);

  Line 160:           appendFileSync(process.env.GITHUB_ENV, `T3CODE_ANDROID_GOOGLE_SERVICES_FILE=${googleServicesFile}\n`);


/work/.github/workflows/mobile-eas-production.yml:
  Line 184:           const googleServicesFile = env.T3CODE_ANDROID_GOOGLE_SERVICES_FILE;

  Line 186:             throw new Error("T3CODE_ANDROID_GOOGLE_SERVICES_FILE is missing from the production environment");

  Line 188:           appendFileSync(process.env.GITHUB_ENV, `T3CODE_ANDROID_GOOGLE_SERVICES_FILE=${googleServicesFile}\n`);


/work/.github/workflows/mobile-eas-preview.yml:
  Line 90:           const googleServicesFile = env.T3CODE_ANDROID_GOOGLE_SERVICES_FILE;

  Line 92:             appendFileSync(process.env.GITHUB_ENV, `T3CODE_ANDROID_GOOGLE_SERVICES_FILE=${googleServicesFile}\n`);

  Line 212:           const googleServicesFile = env.T3CODE_ANDROID_GOOGLE_SERVICES_FILE;

  Line 214:             appendFileSync(process.env.GITHUB_ENV, `T3CODE_ANDROID_GOOGLE_SERVICES_FILE=${googleServicesFile}\n`);


/work/.github/workflows/mobile-eas-preview-fork.yml:
  Line 146:           const googleServicesFile = env.T3CODE_ANDROID_GOOGLE_SERVICES_FILE;

  Line 148:             appendFileSync(process.env.GITHUB_ENV, `T3CODE_ANDROID_GOOGLE_SERVICES_FILE=${googleServicesFile}\n`);


/work/docs/operations/android-notifications.md:
  Line 26: 2. Download `google-services.json`. Set `T3CODE_ANDROID_GOOGLE_SERVICES_FILE` to its path when running Expo prebuild and building the app. The JSON must contain the selected variant's package identifier.

  Line 35: T3CODE_ANDROID_GOOGLE_SERVICES_FILE=/absolute/path/google-services.json \

  Line 39: For an EAS build, provide the same configuration through each selected build environment, using an EAS file variable named `T3CODE_ANDROID_GOOGLE_SERVICES_FILE` for the Google services file. Make the file available to fingerprint generation as well as the native build. FCM service-account credentials belong on the relay, not in EAS's app environment. If deploying a separate hosted relay, configure the build's T3 Connect public settings for that relay and Clerk application as described in [T3 Connect](../internals/t3-connect.md).

  Line 121: For deployment through GitHub Actions, add `FCM_SERVICE_ACCOUNT` to the `production` environment's secrets. The relay workflow passes it to Alchemy. The maintainer must also supply `google-services.json` for the production Android package in the native build environment; changing the relay secret alone cannot move an installed app to another Firebase project.


/work/apps/mobile/app.config.ts:
  Line 300:     ...(repoEnv.T3CODE_ANDROID_GOOGLE_SERVICES_FILE

  Line 301:       ? { googleServicesFile: repoEnv.T3CODE_ANDROID_GOOGLE_SERVICES_FILE }

```

## Turn 3

Thinking:

```
I'm checking whether the preview fingerprint jobs still treat the setting as optional while the build job now requires it. Whether the preview environment actually has it is a configuration question, so I'll mark the behavior change as plausible rather than confirmed.

I'm working through the composite shell steps now. Since the bash shell runs with pipefail, a failing `ls-remote` inside that command substitution should propagate up and trip the parent's errexit, which differs from the earlier `if`-guarded version that just kept looping.

So the store builds lose their retry if the tag lookup fails transiently: with pipefail and errexit in the composite step, a failing `ls-remote` exits the step rather than looping. The old code treated a failed `gh api` lookup as "doesn't exist" and retried the create, so this is a confirmed regression. I'll count candidates 7, 8 and 9 as the same as 6.


```

**Summary:** I rated candidate 5 plausible, confirmed candidate 6, and marked 7, 8 and 9 as the same defect as 6.

**Candidate 5 — Android preview builds now require the Google services file: plausible.**
- The shared build action now fails every Android build, preview included, when the file isn't set. The check is `if (!googleServicesFile && process.env.PLATFORM === "android") { throw ... }`.
- Before this change, the same-repo preview build and the fork preview build only exported the file when it was present. Only the production build required it.
- `apps/mobile/app.config.ts:300` still treats the file as optional. So do the preview fingerprint jobs that this PR doesn't touch (`mobile-eas-preview.yml:90` and `:212`).
- The commit message doesn't say this new requirement is intended.
- Whether builds actually fail depends on whether the EAS `preview` environment defines `T3CODE_ANDROID_GOOGLE_SERVICES_FILE`, and I can't see that from the code. Checking that environment's variables would settle it.

**Candidate 6 — a failed remote tag lookup skips the retry loop: confirmed.**
- A composite step with `shell: bash` runs under `bash -e -o pipefail`.
- Inside the retry loop, the line `old="$(git ls-remote "$remote" "refs/tags/$TAG" | while read -r sha ref; do ...; done)"` fails as a whole when `git ls-remote` fails, because `pipefail` passes the failure up. Errexit then ends the step on the first attempt. No retry, no sleep, no push.
- The old store code did the lookup with `if gh api .../git/ref/tags/$BUILD_TAG ...; then`, which doesn't trigger errexit, so it kept retrying.
- So a temporary GitHub or network error after an Android or iOS store submission now leaves `BUILD_TAG` unpushed. The next reconciliation won't find the tag and will build and submit the same fingerprint again.
- The fix is to handle a failed lookup inside the retry loop, for example with `if ! out=$(git ls-remote ...); then sleep and continue`.

**Candidates 7, 8 and 9:** same trigger, line and fix as candidate 6.

```json
{"verdicts": [{"candidate": 5, "verdict": "plausible", "file": ".github/actions/eas-local-build/action.yml", "line": 156, "title": "Android preview builds now fail when the preview environment has no Google services file", "body": "The shared action throws for every Android environment: `if (!googleServicesFile && process.env.PLATFORM === \"android\") { throw new Error(...) }`. Before this PR, the same-repo and fork preview builds only exported T3CODE_ANDROID_GOOGLE_SERVICES_FILE when it was present. app.config.ts:300 still treats it as optional (`...(repoEnv.T3CODE_ANDROID_GOOGLE_SERVICES_FILE ? {...} : {})`), and so do the unchanged preview fingerprint jobs (mobile-eas-preview.yml:90/212). If the EAS `preview` environment lacks the variable, every Android preview build now fails before `eas build`.", "reason": "The behavior change is real, but whether the EAS preview environment defines the variable is configuration that can't be seen from the code. Checking that environment would confirm it."}, {"candidate": 6, "verdict": "confirmed", "file": ".github/actions/record-build-tag/action.yml", "line": 34, "title": "A failed remote tag lookup ends the step without retrying", "body": "A composite `shell: bash` step runs under `bash -e -o pipefail`. Inside the retry loop, `old=\"$(git ls-remote \"$remote\" \"refs/tags/$TAG\" | while read -r sha ref; do ... done)\"` returns ls-remote's nonzero status through pipefail, and the assignment's failure triggers errexit. A temporary GitHub or network error during the lookup therefore ends the step on attempt 1, with no sleep, retry or push. For store builds this runs after submission, so BUILD_TAG is never recorded and a later reconcile rebuilds and resubmits the same fingerprint. The old store code ran the lookup inside an `if gh api ...; then` condition, so a failed lookup didn't end the step and the loop kept retrying.", "reason": "A lookup failure exits through errexit before the retry loop can retry; the old store implementation retried."}, {"candidate": 7, "verdict": "confirmed", "same_as": 6, "reason": "Same defect: a git ls-remote failure under pipefail/errexit skips the retry loop."}, {"candidate": 8, "verdict": "confirmed", "same_as": 6, "reason": "Same defect as candidate 6."}, {"candidate": 9, "verdict": "confirmed", "same_as": 6, "reason": "Same defect as candidate 6."}]}
```
