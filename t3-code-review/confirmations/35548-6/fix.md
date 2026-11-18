# The resize lock is released before refreshed geometry arrives, allowing another drag using stale dimensions.

opencode: `apps/web/src/components/files/office/Spreadsheet.tsx:549` The resize lock is released before the post-resize frame arrives, so a second drag uses stale grid geometry

Fixed by the t3code authors in [9221210d36e](https://github.com/pingdotgg/t3code/commit/9221210d36e) (same pull request).

Added to the resize .then handler: `painted?.frame.bitmap.close(); painted = undefined; grid = undefined;` — the pre-resize frame and grid are discarded once the resize resolves, so a pointerdown before the new frame arrives can no longer read size/edge from the old geometry and overwrite the first resize.
