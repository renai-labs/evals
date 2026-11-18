# The minimum-size clamp enlarges existing tracks smaller than 16px without an enlarging drag.

opencode: `apps/web/src/components/files/office/Spreadsheet.tsx:502` Touching the boundary of a track narrower than 16px enlarges it to 16px

Fixed by the t3code authors in [b9ead1b0c2b](https://github.com/pingdotgg/t3code/commit/b9ead1b0c2b) (same pull request).

`resizing.next = Math.round(Math.max(minimumTrackSize, ...))` became `resizing.delta = Math.round(point - resizing.start);`, and `if (track.next === track.size) return;` became `if (track.delta === 0) return;` with the resize call now sending `delta: track.delta`. The client no longer applies the 16px floor, so touching a boundary without dragging gives delta 0 and no resize is sent.
