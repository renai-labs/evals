# A failed remote tag lookup triggers errexit and bypasses the tag-recording retry loop.

opencode: `.github/actions/record-build-tag/action.yml:34` A failed remote tag lookup ends the step without retrying

Fixed by the t3code authors in [7f84ddac88e](https://github.com/pingdotgg/t3code/commit/7f84ddac88e) (same pull request).

`-          old="$(git ls-remote "$remote" "refs/tags/$TAG" | while read -r sha ref; do` was replaced by `+          if refs="$(git ls-remote "$remote" "refs/tags/$TAG")"; then` / `+            old="$(printf '%s\n' "$refs" | while read -r sha ref; do`, with the tag and push code moved inside that if. Because the lookup is now an if condition, errexit doesn't fire when it fails, so the loop falls through to the attempt check and sleep and retries instead of ending the step on attempt 1.
