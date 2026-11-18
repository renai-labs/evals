# Session 8: verify

Model: anthropic/claude-opus-5-5 (high). Time: 1.0 min. Tokens: 18 input, 216245 cached, 4385 output.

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

[10] .github/actions/record-build-tag/action.yml:47 Replacing an iOS preview record can overwrite a newer record
If another actor updates an expired iOS preview tag while this job is building, the action reads that newer tag immediately before pushing and uses it as its lease, then replaces it with this job's record. Previously the lease used the tag observed before the build, so a concurrent update caused the push to fail instead of silently overwriting the newer install link. The per-fingerprint workflow concurrency does not protect against an external tag writer.

[11] .github/actions/record-build-tag/action.yml:47 Store tags now created by git push with GITHUB_TOKEN instead of the refs API
The old store Record build steps created the lightweight tag with `gh api repos/.../git/refs`. The shared action pushes it with `git push https://x-access-token:$GITHUB_TOKEN@...`. If GitHub applies its 'refusing to allow a GitHub App to create or update workflow without workflows permission' check to a new tag ref whose commit changes .github/workflows (production runs on such merges, because its own workflow file is in the path filter), the push fails three times. The submitted build then stays unrecorded and the next merge rebuilds and resubmits it. Speculative: I could not confirm that GitHub runs this check on tag pushes of commits already on main.

[12] .github/workflows/mobile-dev-client.yml:110 Dispatching a build for an older commit cannot load the cleanup action
The workflow is dispatched from main with `inputs.ref` set to the commit whose native client is wanted. Checkout switches the workspace to that commit, so a commit predating this PR does not contain `./.github/actions/drop-checkout-credentials`; the local action fails to load before the build. This breaks remote cache-miss builds for older main commits and branches that have not incorporated this action. The iOS job has the same issue.

[13] .github/workflows/mobile-dev-client.yml:110 Load the cleanup action independently of the requested build commit
A workflow_dispatch can request an older main commit or branch head, and checkout switches the workspace to that commit before resolving this local action. If that commit predates the new action, the runner cannot find its action.yml and the requested dev-client build fails on both platforms. The previous inline cleanup worked regardless of whether the requested commit contained this new action.

[14] .github/workflows/mobile-dev-client.yml:110 Historical dev-client refs do not contain the new local action
A workflow dispatch can request an older main commit or branch head through inputs.ref. Checkout places that commit in the workspace, so the following local action is resolved from that commit, not from the workflow's current revision. Commits predating this change lack .github/actions/drop-checkout-credentials, causing both Android and iOS dev-client jobs to fail before building. This breaks the supported cache-miss path for developers working on older checkouts.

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
I'm going to check the code to confirm which candidates hold up, starting with the mobile-dev-client.yml file.


```

**shell** (completed)

```sh
sed -n 1,140p .github/workflows/mobile-dev-client.yml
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
… (2039 more characters in traces.json.gz)
```

## Turn 2

Thinking:

```
I'm checking whether the iOS job's setup-ci-deps action was already being used before this change. Since the new action only lands with this PR's commit, I need to see if dispatching against an earlier commit would break.

I'm checking whether older commits would break: the new action only exists from this PR onward, so dispatching against a pre-PR branch HEAD would fail. I also want to confirm whether the android job uses setup-ci-deps too.


```

**shell** (completed)

```sh
grep -n "uses: ./" .github/workflows/mobile-dev-client.yml; git log --oneline --diff-filter=A -- .github/actions/setup-ci-deps/action.yml | tail -2; grep -n "dispatch\|--ref\|ref=" scripts/mobile-native-client.ts | head -30
```

Output:

```
110:        uses: ./.github/actions/drop-checkout-credentials
147:        uses: ./.github/actions/setup-ci-deps
244:        uses: ./.github/actions/drop-checkout-credentials
247:        uses: ./.github/actions/setup-ci-deps
f6ad94d05c ci: cache pnpm packages on Blacksmith sticky disks (#19634)
856:/** A run this recent for the same client is joined instead of dispatching a second one. */
862: * instead": no `gh`, no permission to dispatch, HEAD not on GitHub, native edits that HEAD does
875:    // The workflow itself runs this script: it must build, never dispatch.
907:          "workflow_dispatch",
924:      const dispatched = yield* command(
932:          "--ref",
935:          `ref=${sha}`,
949:      if (!dispatched) return false;

```

## Turn 3

Thinking:

```
I'm checking whether setup-ci-deps already uses this pattern, which it does, though that code is older. The new action is the only part that's new, so commits from before this PR could break when dispatched. I'm asking whether that's intentional, and so far nothing visible says it is. I'm also wondering whether an older commit, such as a developer branch running mobile:install with a cache miss, would now fail where it used to work, and whether the script has any fallback.

I'm checking whether the run falls back to a local build when it fails, since that would decide whether older commits actually break.


```

**shell** (completed)

```sh
sed -n 850,1010p scripts/mobile-native-client.ts
```

Output:

```
  if (run.status !== "completed") return "running";
  return run.conclusion === "success" ? "succeeded" : "failed";
};

const remoteBuildPollMs = 20_000;
const remoteBuildTimeoutMs = 25 * 60_000;
/** A run this recent for the same client is joined instead of dispatching a second one. */
const remoteBuildJoinMs = 30 * 60_000;

/**
 * Build the client for HEAD in the `mobile-dev-client.yml` workflow (Blacksmith runners with warm
 * Gradle and ccache state) and download it from the shared cache. False means "build here
 * instead": no `gh`, no permission to dispatch, HEAD not on GitHub, native edits that HEAD does
 * not have (the workflow rejects a fingerprint it does not compute), or a failed run.
 */
const buildOnBlacksmith = Effect.fn("nativeClient.buildOnBlacksmith")(
  function* (
    remote: RemoteCache,
    platform: NativePlatform,
    abi: string | null,
    fingerprint: string,
    key: string,
    directory: string,
  ) {
    const environment = yield* HostProcess.Environment;
    // The workflow itself runs this script: it must build, never dispatch.
    if (environment.GITHUB_ACTIONS === "true" || environment.T3_NATIVE_CLIENT_BUILD === "local")
      return false;
    if (!(yield* isCommandAvailable("gh"))) return false;
    const repository = environment.T3_NATIVE_CLIENT_REPOSITORY ?? "pingdotgg/t3code";
    const { repo } = yield* roots;
    const sha = yield* command("git", ["rev-parse", "HEAD"], false, repo);
    const pushed = yield* command(
      "gh",
      ["api", `repos/${repository}/commits/${sha}`, "--jq", ".sha"],
      false,
      repo,
    ).pipe(
      Effect.map((found) => found === sha),
      Effect.orElseSucceed(() => false),
    );
    if (!pushed) {
      yield* Console.error(`HEAD ${sha.slice(0, 10)} is not on GitHub yet; building here.`);
      return false;
    }
    const title = buildRunTitle(platform, abi, fingerprint);
    const state = (sinceMs: number) =>
      command(
        "gh",
        [
          "run",
          "list",
          "--repo",
          repository,
          "--workflow",
          buildWorkflow,
          "--event",
          "workflow_dispatch",
          "--limit",
          "30",
          "--json",
          "displayTitle,status,conclusion,createdAt",
        ],
        false,
        repo,
      ).pipe(
        Effect.flatMap(decodeWorkflowRuns),
        Effect.map((runs) => remoteBuildState(runs, title, sinceMs)),
        // A failed listing says nothing about the build; keep waiting on the cache.
        Effect.orElseSucceed((): RemoteBuildState => "none"),
      );
    const started = yield* Clock.currentTimeMillis;
    const joined = (yield* state(started - remoteBuildJoinMs)) === "running";
    if (!joined) {
      const dispatched = yield* command(
        "gh",
        [
          "workflow",
          "run",
          buildWorkflow,
          "--repo",
          repository,
          "--ref",
          "main",
          "-f",
          `ref=${sha}`,
          "-f",
          `platform=${platform}`,
          "-f",
          `abi=${abi ?? "x86_64"}`,
          "-f",
          `fingerprint=${fingerprint}`,
        ],
        false,
        repo,
      ).pipe(
        Effect.as(true),
        Effect.orElseSucceed(() => false),
      );
      if (!dispatched) return false;
    }
    yield* Console.error(
      `${joined ? "A Blacksmith build of" : "Building"} ${key} ${joined ? "is already running" : "on Blacksmith"}; waiting for it in the shared cache...`,
    );
    const since = joined ? started - remoteBuildJoinMs : started - 60_000;
    const fetched = download(remote, platform, key, directory).pipe(
      Effect.orElseSucceed(() => false),
    );
    while ((yield* Clock.currentTimeMillis) - started < remoteBuildTimeoutMs) {
      yield* Effect.sleep(remoteBuildPollMs);
      if (yield* fetched) return true;
      const now = yield* state(since);
      if (now === "failed" || (now === "succeeded" && !(yield* fetched))) {
        yield* Console.error
… (2091 more characters in traces.json.gz)
```

## Turn 4

Thinking:

```
A failed run here just falls back to a local build, so the real cost is slower performance rather than a broken build. Still, the remote build path is genuinely regressed by this PR, and I've confirmed that. The workflow also pins "main" for both the workflow file and the checked-out ref. Setup-ci-deps already follows a similar pattern, but this new action introduces a fresh cutoff, so commits since #19634 that previously worked are now affected.

I'm going through the remaining candidate, the iOS preview record. The old tag comes from a local rev-parse at checkout, while the new version uses ls-remote right before the push, so I'm checking whether anything else writes to that record and whether the ios-build concurrency group matters.


```

**shell** (completed)

```sh
sed -n 325,375p .github/workflows/mobile-eas-preview.yml; grep -n "concurrency" -A3 .github/workflows/mobile-eas-preview.yml .github/workflows/mobile-eas-preview-fork.yml; grep -rn "mobile-ios-preview\|BUILD_TAG:" .github/workflows/*.yml | head -20
```

Output:

```
          message: ${{ steps.build.outputs.link }}
          token: ${{ github.token }}

  ios-build:
    name: iOS preview client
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

      # The steps below run dependency and build scripts; they get no token.
      - name: Drop checkout credentials
        uses: ./.github/actions/drop-checkout-credentials
.github/workflows/mobile-eas-preview.yml:15:    concurrency:
.github/workflows/mobile-eas-preview.yml-16-      group: mobile-eas-preview-ios-${{ github.event.pull_request.number }}
.github/workflows/mobile-eas-preview.yml-17-      cancel-in-progress: true
.github/workflows/mobile-eas-preview.yml-18-    permissions:
--
.github/workflows/mobile-eas-preview.yml:137:    concurrency:
.github/workflows/mobile-eas-preview.yml-138-      group: mobile-eas-preview-android-${{ github.event.pull_request.number }}
.github/workflows/mobile-eas-preview.yml-139-      cancel-in-progress: true
.github/workflows/mobile-eas-preview.yml-140-    permissions:
--
.github/workflows/mobile-eas-preview.yml:256:    concurrency:
.github/workflows/mobile-eas-preview.yml-257-      # One build per fingerprint; a second PR with the same one finds the tag.
.github/workflows/mobile-eas-preview.yml-258-      group: mobile-android-preview-build-${{ needs.android.outputs.fingerprint }}
.github/workflows/mobile-eas-preview.yml-259-      cancel-in-progress: false
--
.github/workflows/mobile-eas-preview.yml:334:    concurrency:
.github/workflows/mobile-eas-preview.yml-335-      # One build per fingerprint; a second PR with the same one finds the tag.
.github/workflows/mobile-eas-preview.yml-336-      group: mobile-ios-preview-build-${{ needs.ios.outputs.fingerprint }}
.github/workflows/mobile-eas-preview.yml-337-      cancel-in-progress: false
--
.github/workflows/mobile-eas-preview.yml:431:    concurrency:
.github/workflows/mobile-eas-preview.yml-432-      group: mobile-preview-comment-${{ github.event.pull_request.number }}
.github/workflows/mobile-eas-preview.yml-433-      cancel-in-progress: false
.github/workflows/mobile-eas-preview.yml-434-    permissions:
--
.github/workflows/mobile-eas-preview-fork.yml:26:    concurrency:
.github/workflows/mobile-eas-preview-fork.yml-27-      group: mobile-eas-preview-fork-${{ github.event.pull_request.number }}
.github/workflows/mobile-eas-preview-fork.yml-28-      cancel-in-progress: true
.github/workflows/mobile-eas-preview-fork.yml-29
… (2761 more characters in traces.json.gz)
```

## Turn 5

Thinking:

```
I'm checking who else writes the mobile-ios-preview-build tags. Only the ios-build job in mobile-eas-preview.yml seems to write them, and grep showed the fork workflow only reads them. The concurrency group already serializes runs per fingerprint, so I don't see an external writer in the code. The old lease relied on a local tag from `git fetch`, while the new one checks with ls-remote right before the push, and I'm weighing whether that changes the race.

I'm checking whether the fork's iOS build also writes the tag, since my grep only showed it reading them. The lease is weaker now, because the old local-tag check could pass on an absent tag, but with the concurrency group serializing runs I don't see a reachable trigger. Still, I want to confirm the fork doesn't write `record-build-tag` before I call this settled.


```

**shell** (completed)

```sh
grep -rn "record-build-tag\|git push\|git/refs" .github/ | grep -v "^.github/actions/record-build-tag"; grep -n "paths" -A20 .github/workflows/mobile-eas-production.yml | head -30; grep -n "permissions" -A3 .github/workflows/mobile-eas-production.yml
```

Output:

```
.github/workflows/release.yml:1542:            if git push origin HEAD:main; then
.github/workflows/mobile-eas-preview.yml:322:        uses: ./.github/actions/record-build-tag
.github/workflows/mobile-eas-preview.yml:419:        uses: ./.github/actions/record-build-tag
.github/workflows/mobile-eas-production.yml:232:          git push origin "HEAD:refs/heads/${GITHUB_REF_NAME}"
.github/workflows/mobile-eas-production.yml:538:        uses: ./.github/actions/record-build-tag
.github/workflows/mobile-eas-production.yml:609:        uses: ./.github/actions/record-build-tag
60:    paths:
61-      - apps/mobile/**
62-      - packages/client-runtime/**
63-      - packages/contracts/**
64-      - packages/shared/**
65-      - assets/**
66-      - scripts/**
67-      - patches/**
68-      - pnpm-lock.yaml
69-      - pnpm-workspace.yaml
70-      - .github/workflows/mobile-eas-production.yml
71-
72-jobs:
73-  production:
74-    name: EAS ${{ inputs.profile || 'production' }} ${{ github.event_name == 'push' && 'auto' || inputs.mode }}
75-    if: github.repository == 'pingdotgg/t3code'
76-    runs-on: blacksmith-8vcpu-ubuntu-2404
77-    # Serialize runs so OTAs publish in merge order. GitHub keeps at most one
78-    # queued job per group, so a burst of merges collapses into one run of the
79-    # newest commit — intermediate commits don't need their own OTA.
80-    concurrency:
83:    permissions:
84-      contents: read
85-    outputs:
86-      android_build: ${{ steps.reconcile.outputs.android_build || steps.android_manual.outputs.android_build }}
--
469:    permissions:
470-      contents: write # pushes the build record tag
471-    env:
472-      APP_VARIANT: production
--
559:    permissions:
560-      contents: write # pushes the build record tag
561-    env:
562-      APP_VARIANT: production

```

## Turn 6

Thinking:

```
I'm checking whether GitHub rejects tag pushes that point at commits touching workflow files when the token lacks the workflows permission. I know that error fires for new commits that change workflows, but I'm not sure it applies to tags on commits already in the repo, and I'm still working through how GITHUB_TOKEN fits in.

I'm now recalling that the same workflow-file rejection has been reported for tags pushed with GITHUB_TOKEN, and that GitHub App tokens can hit it too, which makes me wonder whether the preview workflow's existing tag pushes on PR merge commits would have tripped it before.

I'm considering whether the preview workflow's existing tag push to the merge commit could have hit the workflow-file check, and whether the API ref creation path is subject to it as well. I can't confirm either from what I have, so it stays plausible rather than established. I'm also setting aside candidate 10, since the concurrency group means no other process writes these tags, so I'm ruling it out.


```

I checked all five candidates against the code. One defect is confirmed, one is plausible and one is refuted. Candidates 13 and 14 describe the same defect as 12.

- **12 (confirmed; 13 and 14 are duplicates):** the dev-client workflow now fails for commits made before this PR.
  - `scripts/mobile-native-client.ts` starts the workflow from `main` with `-f ref=${sha}`, the developer's HEAD commit.
  - `actions/checkout` then puts that commit in the workspace (`ref: ${{ inputs.ref || github.sha }}`).
  - The step `uses: ./.github/actions/drop-checkout-credentials` is looked up in that workspace. Older commits don't contain this action, so both the Android and iOS jobs fail before they build.
  - The old inline script worked for any commit. The `setup-ci-deps` action already had this dependency on the checked-out commit, but it has been in the repo since #19634; the new action is only in commits from this PR on.
  - The script then builds on the developer's machine, so nothing is lost, but the remote build no longer works for those commits.
- **10 (refuted):** I found no second writer. Only the `ios-build` job in `mobile-eas-preview.yml` uses `record-build-tag` on `mobile-ios-preview-build/*` tags. The fork workflow only reads them. Runs for the same fingerprint wait their turn under the group `mobile-ios-preview-build-${{ needs.ios.outputs.fingerprint }}` with `cancel-in-progress: false`. Moving where the lease is read only matters if some other writer exists, so this is lost hardening, not a defect.
- **11 (plausible):** the code really did switch from creating the tag with `gh api repos/.../git/refs` to `git push ... "refs/tags/$TAG"` with the workflow token. Whether GitHub's "workflows permission" check rejects pushing a tag to a commit already on `main` that changes `.github/workflows` is GitHub's behaviour, and the code can't tell us. A run of the store build on a merge that changes `.github/workflows/mobile-eas-production.yml` would settle it.

```json
{"verdicts": [{"candidate": 10, "verdict": "refuted", "same_as": null, "reason": "No other writer exists: only the mobile-eas-preview.yml ios-build job writes mobile-ios-preview-build/<fingerprint> tags, and `concurrency: group: mobile-ios-preview-build-${{ needs.ios.outputs.fingerprint }}` with `cancel-in-progress: false` runs them one at a time. Reading the lease later only matters against an outside writer that isn't there, so this is lost hardening, not a reachable defect."}, {"candidate": 11, "verdict": "plausible", "same_as": null, "file": ".github/actions/record-build-tag/action.yml", "line": 47, "title": "Store build tags now pushed with git push using GITHUB_TOKEN instead of the refs API", "body": "The store Record build steps now go through `git push --force-with-lease=\"refs/tags/$TAG:$old\" \"$remote\" \"refs/tags/$TAG\"` with `remote=\"https://x-access-token:${GH_TOKEN}@github.com/...\"` instead of `gh api repos/$GITHUB_REPOSITORY/git/refs`. If GitHub's workflows-permission check rejects a GitHub App token pushing a tag to a commit that changes .github/workflows (production runs on such merges because its own file is in the path filter), all three attempts fail, the submitted build stays unrecorded, and the next merge rebuilds and resubmits it. To confirm: run the store build on a merge that changes .github/workflows/mobile-eas-production.yml and check whether the tag push is rejected.", "reason": "The transport change is real, but whether GitHub rejects the push depends on its server-side check, which the code can't show."}, {"candidate": 12, "verdict": "confirmed", "same_as": null, "file": ".github/workflows/mobile-dev-client.yml", "line": 110, "title": "Dev-client builds for commits made before this PR can't load the new local action", "body": "scripts/mobile-native-client.ts starts mobile-dev-client.yml from main with `-f ref=${sha}` (the developer's HEAD). Checkout runs with `ref: ${{ inputs.ref || github.sha }}`, so the workspace holds that commit, and `uses: ./.github/actions/drop-checkout-credentials` (lines 110 and 244) is looked up there. Any commit made before this PR lacks that action.yml, so both the Android and iOS jobs fail before building, where the old inline script worked for any commit. The script then reports 'The Blacksmith build failed ...; building here.' and builds on the developer's machine, so the remote cache-miss build no longer works for those commits.", "reason": "Workspace-local action is resolved from the requested older commit, which doesn't contain it."}, {"candidate": 13, "verdict": "confirmed", "same_as": 12, "reason": "Same defect as 12."}, {"candidate": 14, "verdict": "confirmed", "same_as": 12, "reason": "Same defect as 12."}]}
```
