# Session 9: verify

Model: anthropic/claude-opus-5-5 (high). Time: 0.9 min. Tokens: 16 input, 188645 cached, 4867 output.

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

[15] .github/workflows/mobile-dev-client.yml:110 Historical dev-client dispatches cannot load the new cleanup action
A workflow_dispatch can request a commit on main from before this PR. Checkout switches the workspace to that commit, which does not contain .github/actions/drop-checkout-credentials, so the local action fails to load before either platform builds. The dispatch explicitly accepts historical main commits; previously the cleanup was inline in the running workflow.

[16] .github/workflows/mobile-eas-production.yml:59 Workflow path filters miss the new shared actions they depend on
This PR moves the build, cleanup and tag-recording logic into .github/actions/eas-local-build, drop-checkout-credentials and record-build-tag. The production push filter lists `.github/workflows/mobile-eas-production.yml` and not `.github/actions/**`. The dev-client pull_request filter (mobile-dev-client.yml lines 29-32) lists only its workflow file and scripts/mobile-native-client.ts. Before this PR, editing these steps meant editing the workflow file, which triggered a production run and the dev-client PR check. Now a PR that edits only drop-checkout-credentials gets no dev-client check (that check exists so build changes are exercised before merge). A merge that changes only eas-local-build or record-build-tag never runs the store path that the PR description says will verify it.

[17] .github/workflows/mobile-eas-production.yml:405 Failed local iOS TestFlight builds are retried on every merge; the errored guard can't see local builds
With the EAS cloud path removed, every iOS testflight build is a local build in the ios job. The reconcile's guard against rebuilding a failed prerelease (`errored` from `eas build:list`, then 'retry with workflow_dispatch') only counts EAS cloud builds. A failed local build leaves no tag and no EAS record. So on the next merge, finished=0, active=0 and errored=0, and the reconcile sets ios_build=true and starts a new full build-and-submit. The reconcile comment ('Failed prerelease builds are retried manually, not on every merge') is now always false for iOS. A deterministic failure such as the pod install error the PR mentions reruns a 60-minute macOS build on every mobile merge.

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
I'm going through the code for each candidate one at a time.


```

**read** (completed)

```json
{
  "path": ".github/workflows/mobile-dev-client.yml",
  "limit": 130
}
```

Output:

```
Read file .github/workflows/mobile-dev-client.yml, lines 1-130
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
… (2225 more characters in traces.json.gz)
```

**read** (completed)

```json
{
  "path": ".github/workflows/mobile-eas-production.yml",
  "offset": 20,
  "limit": 450
}
```

Output:

```
Read file .github/workflows/mobile-eas-production.yml, lines 20-469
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
89:       android_sha: ${{ steps.reconcile.outputs.android_sha || steps.android_manual.outputs.android_sha }}
90:       ios_build: ${{ steps.reconcile.outputs.ios_build || steps.ios_manual.outputs.ios_build }}
91:       ios_profile: ${{ steps.reconcile.outputs.ios_profile || steps.ios_manual.outputs.ios_profile }}
92:       ios_fingerprint: ${{ steps.reconcile.outputs.ios_fingerprint || steps.ios_manual.outputs.ios_fingerprint }}
93:       ios_version: ${{ steps.reconcile.outputs.ios_version || steps.ios_manual.outputs.ios_version }}
94:       ios_sha: ${{ steps.reconcile.outputs.ios_sha || steps.ios_manual.outputs.ios_sha }}
95:     env:
96:       APP_VARIANT: production
97:       NODE_OPTIONS: --max-old-space-size=8192
98:     steps:
99:       - name: Validate TestFlight inputs
100:         if: github.event_name == 'workflow_dispatch' && inputs.profile == 'testflight'
101:         env:
102:           PLATFORM: ${{ inputs.platform }}
103:           VERSION: ${{ inputs.version }}
104:         run: |
105:           if [ "$PLATFORM" != "ios" ] || [ -n "$VERSION" ]; then
106:             echo "::error::TestFlight uses platform=ios and its fixed version. Use production for a committed store version."
107:             exit 1
108:           fi
109: 
110:       - id: expo-token
111:         name: 
… (19917 more characters in traces.json.gz)
```

## Turn 2

Thinking:

```
I'm checking candidate 15, a dev-client dispatch that runs against a historical main commit. The checkout switches to that ref, so the local `drop-checkout-credentials` action may not exist there, and the dispatch is triggered by `mobile:install` using whatever HEAD the checkout lands on. I'm also noting that the remaining steps rely on `setup-ci-deps`.

I'm checking whether the other steps, like `setup-ci-deps`, already existed at older commits, since a historical checkout might predate them. I'm also looking at whether the android job used local actions that may not have been there historically.


```

**grep** (completed)

```json
{
  "pattern": "uses: \\./|ref:|run: .*mobile",
  "path": ".github/workflows/mobile-dev-client.yml"
}
```

Output:

```
Found 7 matches
/work/.github/workflows/mobile-dev-client.yml:
  Line 36:       ref:

  Line 88:           ref: ${{ inputs.ref || github.sha }}

  Line 110:         uses: ./.github/actions/drop-checkout-credentials

  Line 147:         uses: ./.github/actions/setup-ci-deps

  Line 222:           ref: ${{ inputs.ref || github.sha }}

  Line 244:         uses: ./.github/actions/drop-checkout-credentials

  Line 247:         uses: ./.github/actions/setup-ci-deps

```

**shell** (completed)

```sh
git log --oneline -3 main -- .github/actions/setup-ci-deps; git log --oneline main -5 -- .github/workflows/mobile-dev-client.yml; rg -n "workflow|dispatch|ref" scripts/mobile-native-client.ts | head -40
```

Output:

```
05eff7f6f9 ci: pin GitHub Actions to full commit SHAs (#33696)
b90e554e0a ci(release): macOS arm64 stops compressing a pnpm store it cannot save (#31955)
9899b4724d ci: stacked PRs stop evicting the shared pnpm cache (#31937)
70b052904b ci(mobile): iOS jobs run on macos-27, store builds require the final Xcode 27.1 (#36421)
05eff7f6f9 ci: pin GitHub Actions to full commit SHAs (#33696)
83862afe74 ci(mobile): dev clients build on Blacksmith, and mobile:install starts that build (#33617)
557:    prefix: ".download-",
606:    const directory = yield* fs.makeTempDirectoryScoped({ prefix: "t3-native-upload-" });
732:    prefix: ".build-",
738:      const output = yield* fs.makeTempDirectoryScoped({ prefix: "t3-native-client-" });
834:/** The workflow names each run after the client it builds, which is how a waiting machine finds it. */
856:/** A run this recent for the same client is joined instead of dispatching a second one. */
860: * Build the client for HEAD in the `mobile-dev-client.yml` workflow (Blacksmith runners with warm
862: * instead": no `gh`, no permission to dispatch, HEAD not on GitHub, native edits that HEAD does
863: * not have (the workflow rejects a fingerprint it does not compute), or a failed run.
875:    // The workflow itself runs this script: it must build, never dispatch.
904:          "--workflow",
907:          "workflow_dispatch",
924:      const dispatched = yield* command(
927:          "workflow",
932:          "--ref",
935:          `ref=${sha}`,
949:      if (!dispatched) return false;
1024:    // The Blacksmith workflow exists to share the client: there a failed upload fails the run.

```

## Turn 3

Thinking:

```
Before this PR, setup-ci-deps had been around a long time, so any commit could be dispatched successfully. Now older commits, including branch heads and main commits that predate the merge, fail. The fallback is that mobile:install builds locally after a failed run, which works but is slow, so this is still a regression for dispatches against pre-PR commits. I also need to check the ref at line 88 that the checkout uses.

I'm checking whether the setup-ci-deps action is missing in the checked-out tree for old commits, and it is, so a new step that references a new file will break there too. Next I'm looking at the production push path filters, which don't include the actions directory, so editing only the composite action won't trigger a production run.

I'm looking at the production path filters and seeing they omit the actions directory, though the production part looks weak since reconciliation would only rebuild if the fingerprint changed. The dev-client pull_request filter covers the workflow file and the mobile-native-client script, but not the setup and checkout actions, so a PR touching only drop-checkout-credentials wouldn't trigger it. Now I'm checking whether the preview workflow's path filters would cover that action change instead.


```

**shell** (completed)

```sh
sed -n 1,45p .github/workflows/mobile-eas-preview.yml; sed -n 1,40p .github/workflows/mobile-eas-preview-fork.yml
```

Output:

```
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

```

## Turn 4

Thinking:

```
I'm looking at candidate 16, which is about CI trigger coverage rather than a real defect. A merge touching only eas-local-build wouldn't kick off the production workflow, and the store build only runs when the fingerprint is unbuilt, so that path wouldn't get exercised either. The dev-client side already leaves setup-ci-deps out of the filter, as it did before, and the preview workflow with its label covers the action through the PR.

I'm weighing whether candidate 16 is a defect or just coverage, and I'm leaning toward the latter. Candidate 17 is the errored guard: before this change, local builds were already skipping that record, so the question is whether MOBILE_IOS_LOCAL_BUILDS was ever actually true. If it wasn't, the cloud path handled failures and now the guard is gone, so I need to check what the iOS job records on failure.


```

**read** (completed)

```json
{
  "path": ".github/workflows/mobile-eas-production.yml",
  "offset": 1,
  "limit": 20
}
```

Output:

```
Read file .github/workflows/mobile-eas-production.yml, lines 1-20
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
[Output truncated. Continue reading with offset: 21]
```

**read** (completed)

```json
{
  "path": ".github/workflows/mobile-eas-production.yml",
  "offset": 540,
  "limit": 80
}
```

Output:

```
Read file .github/workflows/mobile-eas-production.yml, lines 540-617
540:           tag: ${{ env.BUILD_TAG }}
541:           token: ${{ github.token }}
542: 
543:       - name: Summarize
544:         if: steps.record.outputs.built != 'true'
545:         run: |
546:           echo ":rocket: android: submitted and recorded \`$BUILD_TAG\`" >> "$GITHUB_STEP_SUMMARY"
547: 
548:   # No sticky disk: it mounts ext4 and only works on Linux runners.
549:   ios:
550:     name: iOS store build
551:     needs: production
552:     # Skipped when the production job failed: no store build after a failed OTA.
553:     if: needs.production.outputs.ios_build == 'true'
554:     runs-on: blacksmith-12vcpu-macos-27
555:     timeout-minutes: 60
556:     concurrency:
557:       group: mobile-ios-store-build
558:       cancel-in-progress: false
559:     permissions:
560:       contents: write # pushes the build record tag
561:     env:
562:       APP_VARIANT: production
563:       NODE_OPTIONS: --max-old-space-size=8192
564:       EXPO_TOKEN: ${{ secrets.EXPO_PRODUCTION_TOKEN }}
565:       PROFILE: ${{ needs.production.outputs.ios_profile }}
566:       BUILD_TAG: mobile-ios-build/${{ needs.production.outputs.ios_profile }}/${{ needs.production.outputs.ios_version }}/${{ needs.production.outputs.ios_fingerprint }}
567:     steps:
568:       - name: Checkout
569:         uses: actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803 # v6.1.0
570:         with:
571:           ref: ${{ needs.production.outputs.ios_sha }}
572:           fetch-depth: 0
573: 
574:       # The steps below run dependency and build scripts; they get no token.
575:       - name: Drop checkout credentials
576:         uses: ./.github/actions/drop-checkout-credentials
577: 
578:       # A queued run can follow a build of the same fingerprint; manual runs always build.
579:       - id: record
580:         name: Check build record
581:         env:
582:           FORCE: ${{ github.event_name == 'workflow_dispatch' }}
583:         run: |
584:           if [ "$FORCE" != "true" ] && [ -n "$(git tag -l "$BUILD_TAG")" ]; then
585:             echo "built=true" >> "$GITHUB_OUTPUT"
586:             echo ":white_check_mark: ios: \`$BUILD_TAG\` was built by an earlier run" >> "$GITHUB_STEP_SUMMARY"
587:           fi
588: 
589:       - name: Build
590:         if: steps.record.outputs.built != 'true'
591:         uses: ./.github/actions/eas-local-build
592:         with:
593:           platform: ios
594:           profile: ${{ env.PROFILE }}
595:           environment: production
596:           expo-token: ${{ secrets.EXPO_PRODUCTION_TOKEN }}
597:           output: ${{ runner.temp }}/t3code.ipa
598:           sourcemaps-r2: ${{ secrets.MOBILE_SOURCEMAPS_R2 }}
599: 
600:       - name: Submit to App Store Connect
601:         if: steps.record.outputs.built != 'true'
602:         working-directory: apps/mobile
603:         run: eas submit --platform ios --profile "$PROFILE" --path "$RUNNER_TEMP/t3code.ipa" --non-interactive
604: 
605:       # The tag means "delivered", so it follows the submit. If it can't be
606:       # pushed, the next merge rebuilds with a new build number; nothing is lost.
607:       - name: Record build
608:         if: steps.record.outputs.built != 'true'
609:         uses: ./.github/actions/record-build-tag
610:         with:
611:           tag: ${{ env.BUILD_TAG }}
612:           token: ${{ github.token }}
613: 
614:       - name: Summarize
615:         if: steps.record.outputs.built != 'true'
616:         run: |
617:           echo ":rocket: ios: submitted and recorded \`$BUILD_TAG\`" >> "$GITHUB_STEP_SUMMARY"
```

## Turn 5

Thinking:

```
I'm checking whether the cloud-path removal makes the local path's behavior newly reachable. The local path already did this when the variable was true, and Android has a similar retry pattern, so it's unclear whether that's intentional. I can't tell from the code whether the variable is set, which decides whether this change matters.

I'm weighing whether the iOS retry-on-every-merge behavior is a real regression, since the comment says failed prerelease builds are retried manually. Android already accepts that same pattern for its local builds, so the design may have tolerated it. Whether this change actually opens a new path depends on whether the repository variable was set, which I can't determine from the code alone.

I'm settling on this as confirmed: a failed local TestFlight build would retry on the next mobile merge, since the guard sees no active or errored builds and sets the iOS build flag. That's the opposite of what the comment at line 337 claims, and it would hit the default configuration, so I'll call it a real issue.


```

I checked all three candidates against the code: one is confirmed, one is confirmed with a caveat, and one is refuted.

- **15 – confirmed.** When the dev-client workflow is dispatched, it checks out the requested commit (`ref: ${{ inputs.ref || github.sha }}`, line 88). It then loads the cleanup step from that checkout (`uses: ./.github/actions/drop-checkout-credentials`, line 110; line 244 for iOS). Any commit from before this PR, on `main` or a branch head, doesn't have that file, so the job fails before it builds anything. `mobile:install` then falls back to a slow local build. Before this PR the cleanup was written into the workflow itself. The other local action it uses, `setup-ci-deps`, has existed for a long time, so this new file is what breaks old commits.
- **16 – refuted.** This is about which changes trigger CI, not a runtime bug. The dev-client trigger list already left out `setup-ci-deps`, an action that workflow uses, so this pattern was there before. Same-repo PRs carrying the deploy label run the shared actions through `mobile-eas-preview.yml`, which has no path filter. On the production side, editing the workflow file before this PR started a run, but the reconcile only starts a store build when the fingerprint has no build tag. So the store path was never re-tested just because the workflow changed.
- **17 – confirmed, with one caveat.** The PR removes the EAS cloud path, so every iOS TestFlight build now runs locally. A failed local build pushes no tag (tagging only happens after the submit step) and leaves no record in `eas build:list`. On the next mobile merge, `finished`, `active` and `errored` are all 0, so the `errored` guard at line 402 is skipped and a new 60-minute macOS build starts. The comment at line 337 ("Failed prerelease builds are retried manually, not on every merge") no longer holds. The caveat: if the `MOBILE_IOS_LOCAL_BUILDS` repository variable was already `true`, the same gap existed before. The code's default was the cloud path, though, so the PR makes it the default behaviour.

```json
{"verdicts": [{"candidate": 15, "verdict": "confirmed", "file": ".github/workflows/mobile-dev-client.yml", "line": 110, "title": "Dev-client dispatches for commits before this PR fail to load the new cleanup action", "body": "A workflow_dispatch (which `mobile:install` sends for the checkout's HEAD on a cache miss) can name any commit on main or any branch head here. Checkout switches the workspace to that commit (`ref: ${{ inputs.ref || github.sha }}`, line 88). The next step loads a local action from that workspace: `uses: ./.github/actions/drop-checkout-credentials` (line 110, and line 244 for iOS). A commit from before this PR has no such file, so the step fails to load and neither platform builds. Before this PR the cleanup was written inline in the workflow, which always comes from main. The other local action it uses, setup-ci-deps, has existed for a long time, so this new action is what breaks old commits.", "reason": "The local action is loaded from the checked-out commit, and commits before this PR don't have it."}, {"candidate": 16, "verdict": "refuted", "same_as": null, "reason": "This is CI trigger coverage, not a runtime defect. The dev-client trigger list already left out the local setup-ci-deps action it uses (`uses: ./.github/actions/setup-ci-deps`), so the gap was there before. Same-repo PRs with the deploy label run the shared actions through mobile-eas-preview.yml, which has no path filter. A production run caused by editing the workflow file never started a store build anyway unless the fingerprint had no build tag."}, {"candidate": 17, "verdict": "confirmed", "file": ".github/workflows/mobile-eas-production.yml", "line": 402, "title": "Failed local iOS TestFlight builds rebuild on every mobile merge; the errored guard only sees EAS cloud builds", "body": "With the EAS cloud path removed, the reconcile always sends ios:testflight to the local ios job. If that job fails (build or submit), the tag is not pushed, because the tag is only recorded after submit, and nothing appears in `eas build:list`. On the next mobile merge, finished=0, active=0 and errored=0, so `if [ \"$errored\" -gt 0 ]; then ... retry with workflow_dispatch` is skipped and `reason=\"native fingerprint \\`$hash\\` has no build\"` sets ios_build=true. A failure that happens every time therefore reruns a 60-minute macOS build and submit on every mobile merge. That contradicts the comment 'Failed prerelease builds are retried manually, not on every merge'. Before this PR the default (MOBILE_IOS_LOCAL_BUILDS unset) used EAS cloud builds, where the errored guard worked.", "reason": "The guard only counts EAS cloud records, and the PR makes local iOS builds the only path."}]}
```
