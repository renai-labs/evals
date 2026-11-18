# Comparing rounded resize dimensions against fractional original sizes submits unintended resizes.

opencode: `apps/web/src/components/files/office/Spreadsheet.tsx:528` Any pointer jitter on a boundary sends a resize because a fractional size is compared to a rounded one

Fixed by the t3code authors in [b9ead1b0c2b](https://github.com/pingdotgg/t3code/commit/b9ead1b0c2b) (same pull request).

`resizing.next = Math.round(Math.max(minimumTrackSize, Math.min(..., resizing.size + point - resizing.start)))` became `resizing.delta = Math.round(point - resizing.start);` and `if (track.next === track.size) return;` became `if (track.delta === 0) return;` (with the resize call now sending `delta: track.delta`). The fractional size is no longer compared, so a pointer that ends back at its start (net movement zero after rounding) skips the resize call entirely.
