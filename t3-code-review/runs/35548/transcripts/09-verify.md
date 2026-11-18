# Session 9: verify

Model: anthropic/claude-opus-5-5 (high). Time: 0.6 min. Tokens: 10 input, 5762 cached, 3070 output.

## Prompt

````markdown
You verify candidate bugs that other reviewers found in pull request #35548 in pingdotgg/t3code ("feat(web): resize rows and columns in spreadsheet previews"). You get a few candidates, so check each one properly in the code before you decide.

# Repository

The working directory is pingdotgg/t3code at commit 387485bd33a8dbeb548a9225569c59fa680f40a7, the head of this pull request. The branch `main` is at a7779fc558e0f567384a05fb589b02cc520630d5. The changes under review are `git diff main...HEAD`, shown under "Diff" below. You can read any file and run read-only commands such as `rg`, `git` and `sed`. Do not write files and do not run tests: decide each candidate from the code. Other verifiers work in the same checkout at the same time.

# Diff

```diff
diff --git a/apps/web/src/components/files/office/Spreadsheet.tsx b/apps/web/src/components/files/office/Spreadsheet.tsx
index 88e7d085b..e507d9f3c 100644
--- a/apps/web/src/components/files/office/Spreadsheet.tsx
+++ b/apps/web/src/components/files/office/Spreadsheet.tsx
@@ -34,6 +34,8 @@ import {
   type Painted,
 } from "./sheet-paint";
 import { externalUrl } from "./links";
+import { maximumTrackSize, minimumTrackSize } from "./sheet-sizing";
+import { bufferedViewport, cachedViewport } from "./sheet-viewport";
 
 const isSupersededError = Schema.is(SupersededError);
 
@@ -181,7 +183,7 @@ function SpreadsheetGrid(props: {
     const context = target.getContext("2d");
     if (!context) return;
     const controller = new AbortController();
-    const info = layout.info;
+    let info = layout.info;
     const sheet = info.activeSheet;
     const frozen = { rows: info.frozenRows, cols: info.frozenCols };
     const headers = { width: 44, height: headerHeight };
@@ -193,11 +195,23 @@ function SpreadsheetGrid(props: {
     let sent = 0;
     let received = 0;
     let drag = false;
+    let resizing:
+      | {
+          axis: "row" | "column";
+          index: number;
+          start: number;
+          size: number;
+          edge: number;
+          next: number;
+        }
+      | undefined;
+    let resizingPending = false;
     let header: "row" | "column" | "all" | undefined;
     let pressed: { row: number; col: number } | undefined;
     let end: { x: number; y: number } | undefined;
     let left = info.initialScrollX;
     let top = info.initialScrollY;
+    let drawn = { x: left, y: top };
     let reachX = 0;
     let reachY = 0;
     let readController: AbortController | undefined;
@@ -236,6 +250,8 @@ function SpreadsheetGrid(props: {
       left = root.scrollLeft;
       top = root.scrollTop;
       resizeArea();
+      const viewport = { x: left, y: top, ...size };
+      drawn = painted ? cachedViewport(painted.frame.viewport, viewport) : viewport;
       const input: SheetFrameRequest = {
         sheet,
         x: left,
@@ -243,10 +259,18 @@ function SpreadsheetGrid(props: {
         ...size,
         ratio,
         offset: { x: 0, y: 0 },
-        wider: undefined,
+        wider: bufferedViewport(viewport),
       };
       const key = JSON.stringify(input);
-      if (key !== requested) {
+      const needsFrame =
+        !painted ||
+        requested === "" ||
+        drawn.x !== left ||
+        drawn.y !== top ||
+        painted.request.width !== size.width ||
+        painted.request.height !== size.height ||
+        painted.request.ratio !== ratio;
+      if (needsFrame && key !== requested) {
         requested = key;
         sent += 1;
         const order = sent;
@@ -287,12 +311,12 @@ function SpreadsheetGrid(props: {
         context.fillRect(0, 0, target.width, target.height);
         return;
       }
-      paintCells(context, painted, { ratio, headers, x: left, y: top, ...size });
+      paintCells(context, painted, { ratio, headers, ...drawn, ...size });
       grid =
         painted.frame.grid &&
         shiftGrid(painted.frame.grid, frozen, painted.frame.frozen, {
-          x: painted.frame.viewport.x - left,
-          y: painted.frame.viewport.y - top,
+          x: painted.frame.viewport.x - drawn.x,
+          y: painted.frame.viewport.y - drawn.y,
         });
       if (!grid) return;
       const anchor = selection.anchor;
@@ -308,6 +332,24 @@ function SpreadsheetGrid(props: {
         ),
       });
       paintHeaders(context, { grid, ratio, headers, width, height, selected: range() });
+      if (resizing) {
+        const edge = resizing.edge + resizing.next - resizing.size;
+        context.save();
+        context.setTransform(ratio, 0, 0, ratio, 0, 0);
+        context.strokeStyle = "#217346";
+        context.lineWidth = 1;
+        context.setLineDash([4, 3]);
+        context.beginPath();
+        if (resizing.axis === "column") {
+          context.moveTo(edge + headers.width, 0);
+          context.lineTo(edge + headers.width, height);
+        } else {
+          context.moveTo(0, edge + headers.height);
+          context.lineTo(width, edge + headers.height);
+        }
+        context.stroke();
+        context.restore();
+      }
     };
     const read = () => {
       const focus = selection.focus;
@@ -382,8 +424,8 @@ function SpreadsheetGrid(props: {
       const frame = painted?.frame;
       if (
         frame &&
-        ((x >= frame.frozen.width && x < frame.frozen.width + frame.viewport.x - left) ||
-          (y >= frame.frozen.height && y < frame.frozen.height + frame.viewport.y - top))
+        ((x >= frame.frozen.width && x < frame.frozen.width + frame.viewport.x - drawn.x) ||
+          (y >= frame.frozen.height && y < frame.frozen.height + frame.viewport.y - drawn.y))
       )
         return;
       const cell = cellAtPoint(
@@ -393,8 +435,44 @@ function SpreadsheetGrid(props: {
       );
       return cell ? { cell, x, y } : undefined;
     };
+    const resizeHit = (event: PointerEvent) => {
+      if (!grid || resizingPending) return;
+      const rect = target.getBoundingClientRect();
+      const x = event.clientX - rect.left - headers.width;
+      const y = event.clientY - rect.top - headers.height;
+      const axis: "row" | "column" | undefined =
+        x >= 0 && y < 0 ? "column" : y >= 0 && x < 0 ? "row" : undefined;
+      if (!axis) return;
+      const offsets = axis === "column" ? grid.colOffsets : grid.rowOffsets;
+      const indices = axis === "column" ? grid.colIndices : grid.rowIndices;
+      const start = axis === "column" ? grid.startCol : grid.startRow;
+      const point = axis === "column" ? x : y;
+      for (let i = 1; i < offsets.length; i++) {
+        const edge = offsets[i]!;
+        const size = edge - offsets[i - 1]!;
+        if (edge > 0 && size > 0 && Math.abs(point - edge) <= 4)
+          return {
+            axis,
+            index: indices?.[i - 1] ?? start + i - 1,
+            start: axis === "column" ? event.clientX : event.clientY,
+            size,
+            next: size,
+            edge,
+          } satisfies NonNullable<typeof resizing>;
+      }
+    };
     const pointerDown = (event: PointerEvent) => {
-      if (event.button !== 0) return;
+      if (event.button !== 0 || resizingPending) return;
+      const track = resizeHit(event);
+      if (track) {
+        event.preventDefault();
+        root.focus({ preventScroll: true });
+        root.setPointerCapture(event.pointerId);
+        resizing = track;
+        pressed = undefined;
+        schedule();
+        return;
+      }
       const found = hit(event);
       if (!found) return;
       root.focus({ preventScroll: true });
@@ -417,6 +495,19 @@ function SpreadsheetGrid(props: {
       else select(event.shiftKey ? extendTo(selection, found.cell) : at(found.cell));
     };
     const pointerMove = (event: PointerEvent) => {
+      if (resizing) {
+        const point = resizing.axis === "column" ? event.clientX : event.clientY;
+        resizing.next = Math.round(
+          Math.max(
+            minimumTrackSize,
+            Math.min(maximumTrackSize[resizing.axis], resizing.size + point - resizing.start),
+          ),
+        );
+        schedule();
+        return;
+      }
+      const hovered = resizeHit(event);
+      root.style.cursor = hovered ? (hovered.axis === "column" ? "col-resize" : "row-resize") : "";
       if (!drag) return;
       const found = hit(event);
       if (found && header !== "all")
@@ -428,6 +519,38 @@ function SpreadsheetGrid(props: {
         );
     };
     const pointerUp = (event: PointerEvent) => {
+      if (resizing) {
+        const track = resizing;
+        resizing = undefined;
+        root.style.cursor = "";
+        root.releasePointerCapture(event.pointerId);
+        schedule();
+        if (track.next === track.size) return;
+        resizingPending = true;
+        setNotice("Resizing preview...");
+        void engine
+          .call(
+            "resize",
+            { sheet, axis: track.axis, index: track.index, size: track.next },
+            { signal: controller.signal },
+          )
+          .then((nextInfo) => {
+            if (controller.signal.aborted) return;
+            info = nextInfo;
+            sent += 1;
+            received = sent;
+            requested = "";
+            end = undefined;
+            schedule();
+          })
+          .catch(() => {
+            if (!controller.signal.aborted) setNotice("This row or column could not be resized.");
+          })
+          .finally(() => {
+            resizingPending = false;
+          });
+        return;
+      }
       drag = false;
       const found = hit(event);
       if (!found || !pressed || found.cell.row !== pressed.row || found.cell.col !== pressed.col)
@@ -480,6 +603,13 @@ function SpreadsheetGrid(props: {
         });
     };
     const key = (event: KeyboardEvent) => {
+      if (event.key === "Escape" && resizing) {
+        event.preventDefault();
+        resizing = undefined;
+        root.style.cursor = "";
+        schedule();
+        return;
+      }
       const command = event.ctrlKey || event.metaKey;
       if (command && event.key.toLowerCase() === "c") {
         event.preventDefault();
@@ -505,6 +635,13 @@ function SpreadsheetGrid(props: {
     };
     const cancel = () => {
       drag = false;
+      pressed = undefined;
+      resizing = undefined;
+      root.style.cursor = "";
+      schedule();
+    };
+    const leave = () => {
+      if (!drag && !resizing) root.style.cursor = "";
     };
     root.addEventListener("scroll", schedule);
     root.addEventListener("keydown", key);
@@ -512,6 +649,8 @@ function SpreadsheetGrid(props: {
     root.addEventListener("pointermove", pointerMove);
     root.addEventListener("pointerup", pointerUp);
     root.addEventListener("pointercancel", cancel);
+    root.addEventListener("lostpointercapture", cancel);
+    root.addEventListener("pointerleave", leave);
     const unobserve = observeResize(root, schedule);
     window.addEventListener("resize", schedule);
     resizeArea();
@@ -535,6 +674,8 @@ function SpreadsheetGrid(props: {
       root.removeEventListener("pointermove", pointerMove);
       root.removeEventListener("pointerup", pointerUp);
       root.removeEventListener("pointercancel", cancel);
+      root.removeEventListener("lostpointercapture", cancel);
+      root.removeEventListener("pointerleave", leave);
     };
   }, [engine, layout, initialCell]);
   return (
@@ -558,7 +699,7 @@ function SpreadsheetGrid(props: {
           className="pointer-events-none absolute left-0 top-0"
         />
         <div aria-hidden="true" className="sticky left-0 top-0 h-0 w-0">
-          <canvas ref={canvas} className="absolute left-0 top-0 block" />
+          <canvas ref={canvas} className="absolute left-0 top-0 block touch-none" />
         </div>
         <div className="sr-only">
           {[...new Set(reader.map((cell) => cell.row))].map((row) => (
diff --git a/apps/web/src/components/files/office/sheet-paint.ts b/apps/web/src/components/files/office/sheet-paint.ts
index 89daa57e9..46a553a34 100644
--- a/apps/web/src/components/files/office/sheet-paint.ts
+++ b/apps/web/src/components/files/office/sheet-paint.ts
@@ -104,17 +104,18 @@ export function paintCells(
     columns.forEach((column) => {
       if (row.end <= row.start || column.end <= column.start) return;
 
-      const left = Math.round(origin.x + column.start * ratio);
-      const top = Math.round(origin.y + row.start * ratio);
+      // A shifted bitmap's frozen pixels must never enter a scrolling pane.
+      const left = Math.round(
+        origin.x + Math.max(column.start, column.start + column.shift) * ratio,
+      );
+      const top = Math.round(origin.y + Math.max(row.start, row.start + row.shift) * ratio);
+      const right = Math.round(origin.x + column.end * ratio);
+      const bottom = Math.round(origin.y + row.end * ratio);
+      if (left >= right || top >= bottom) return;
 
       context.save();
       context.beginPath();
-      context.rect(
-        left,
-        top,
-        Math.round(origin.x + column.end * ratio) - left,
-        Math.round(origin.y + row.end * ratio) - top,
-      );
+      context.rect(left, top, right - left, bottom - top);
       context.clip();
       // Whole device pixels, so a frame at its own position lands exactly where the worker painted its cells.
       context.drawImage(
diff --git a/apps/web/src/components/files/office/sheet-protocol.ts b/apps/web/src/components/files/office/sheet-protocol.ts
index fd66ef9f7..dc4096663 100644
--- a/apps/web/src/components/files/office/sheet-protocol.ts
+++ b/apps/web/src/components/files/office/sheet-protocol.ts
@@ -76,6 +76,16 @@ export type SheetMethods = {
   >;
   /** Makes a sheet the active one; rejects, leaving the sheet before it active, when it cannot open. */
   readonly show: Method<{ readonly sheet: number }, SheetLayout>;
+  /** Preview-only sizes in CSS pixels; the source file is never saved. */
+  readonly resize: Method<
+    {
+      readonly sheet: number;
+      readonly axis: "row" | "column";
+      readonly index: number;
+      readonly size: number;
+    },
+    SheetInfo
+  >;
   /** Paints a frame; undefined when even its smallest tiles cannot be drawn. */
   readonly frame: Method<SheetFrameRequest, SheetFrame | undefined>;
   /** Where a cell starts and where the cell past it starts, to scroll it into view. */
diff --git a/apps/web/src/components/files/office/sheet-resize.browser.test.ts b/apps/web/src/components/files/office/sheet-resize.browser.test.ts
new file mode 100644
index 000000000..564b53fb1
--- /dev/null
+++ b/apps/web/src/components/files/office/sheet-resize.browser.test.ts
@@ -0,0 +1,73 @@
+import { expect, it } from "vite-plus/test";
+import JSZip from "jszip";
+import { createWorkerClient } from "./worker-rpc";
+import type { SheetMethods } from "./sheet-protocol";
+import { maximumTrackSize } from "./sheet-sizing";
+
+it.each([false, true])(
+  "reflows preview tracks through sheet switches, frozen and hidden tracks: %s",
+  async (frozen) => {
+    const archive = new JSZip();
+    archive.file(
+      "xl/workbook.xml",
+      '<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Budget" sheetId="1" r:id="rId1"/><sheet name="Other" sheetId="2" r:id="rId2"/></sheets></workbook>',
+    );
+    archive.file(
+      "xl/_rels/workbook.xml.rels",
+      '<Relationships><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/></Relationships>',
+    );
+    for (const sheet of [1, 2])
+      archive.file(
+        `xl/worksheets/sheet${sheet}.xml`,
+        `<worksheet>${frozen ? '<sheetViews><sheetView workbookViewId="0"><pane xSplit="1" ySplit="1" state="frozen" topLeftCell="B2"/></sheetView></sheetViews><cols><col min="2" max="2" width="0" hidden="1"/></cols>' : ""}<sheetData><row r="1"><c r="A1"><v>42</v></c></row>${frozen ? '<row r="2" ht="0" hidden="1"/>' : ""}</sheetData>${frozen ? '<mergeCells><mergeCell ref="A1:C1"/></mergeCells>' : ""}</worksheet>`,
+      );
+    const bytes = await archive.generateAsync({ type: "arraybuffer" });
+    const client = createWorkerClient<SheetMethods>(
+      new Worker(new URL("./spreadsheet.worker.ts", import.meta.url), { type: "module" }),
+    );
+    try {
+      await client.call("open", {
+        bytes,
+        view: { hiddenGridlines: [], themeFonts: { major: "Calibri Light", minor: "Calibri" } },
+      });
+      const other = await client.call("position", { sheet: 1, cell: { row: 0, col: 0 } });
+      await client.call("resize", { sheet: 0, axis: "column", index: 0, size: 145 });
+      await client.call("resize", { sheet: 0, axis: "row", index: 0, size: 60 });
+      await expect(
+        client.call("resize", { sheet: 0, axis: "row", index: 0, size: maximumTrackSize.row + 1 }),
+      ).rejects.toThrow("Invalid track size");
+      expect(await client.call("position", { sheet: 1, cell: { row: 0, col: 0 } })).toEqual(other);
+      await client.call("show", { sheet: 1 });
+      await client.call("show", { sheet: 0 });
+      const position = await client.call("position", { sheet: 0, cell: { row: 0, col: 0 } });
+      if (!frozen) {
+        expect(position!.next.x - position!.start.x).toBeCloseTo(145, 0);
+        expect(position!.next.y - position!.start.y).toBeCloseTo(60, 0);
+      }
+      expect(
+        await client.call("cells", { sheet: 0, range: { top: 0, bottom: 0, left: 0, right: 0 } }),
+      ).toEqual([["42"]]);
+      const frame = await client.call("frame", {
+        sheet: 0,
+        x: 0,
+        y: 0,
+        width: 400,
+        height: 200,
+        ratio: 1,
+        offset: { x: 0, y: 0 },
+        wider: undefined,
+      });
+      expect(frame?.grid?.colOffsets[1]).toBeCloseTo(145, 0);
+      expect(frame?.grid?.rowOffsets[1]).toBeCloseTo(60, 0);
+      if (frozen) {
+        expect(frame?.frozen.width).toBeCloseTo(145, 0);
+        expect(frame?.frozen.height).toBeCloseTo(60, 0);
+        expect(frame?.grid?.colIndices).not.toContain(1);
+        expect(frame?.grid?.rowIndices).not.toContain(1);
+      }
+      frame?.bitmap.close();
+    } finally {
+      client.close();
+    }
+  },
+);
diff --git a/apps/web/src/components/files/office/sheet-sizing.ts b/apps/web/src/components/files/office/sheet-sizing.ts
new file mode 100644
index 000000000..ee799d2d9
--- /dev/null
+++ b/apps/web/src/components/files/office/sheet-sizing.ts
@@ -0,0 +1,3 @@
+// Excel's 255-character column width and 409.5-point row height, in the renderer's CSS pixels.
+export const maximumTrackSize = { column: 255 * 7 + 5, row: (409.5 * 4) / 3 };
+export const minimumTrackSize = 16;
diff --git a/apps/web/src/components/files/office/sheet-viewport.test.ts b/apps/web/src/components/files/office/sheet-viewport.test.ts
new file mode 100644
index 000000000..f9645360d
--- /dev/null
+++ b/apps/web/src/components/files/office/sheet-viewport.test.ts
@@ -0,0 +1,35 @@
+import { expect, it } from "vite-plus/test";
+import { bufferedViewport, cachedViewport } from "./sheet-viewport";
+
+it.each([
+  { x: 150, y: 400, expected: { x: 150, y: 400 } },
+  { x: 50, y: 100, expected: { x: 100, y: 300 } },
+  { x: 500, y: 1000, expected: { x: 300, y: 700 } },
+])("keeps a viewport at ($x, $y) inside the cached bitmap", ({ x, y, expected }) => {
+  expect(
+    cachedViewport({ x: 100, y: 300, width: 800, height: 1000 }, { x, y, width: 600, height: 600 }),
+  ).toEqual(expected);
+});
+
+it("keeps the cache origin when a resized viewport is larger than the bitmap", () => {
+  expect(
+    cachedViewport(
+      { x: 100, y: 300, width: 400, height: 400 },
+      { x: 50, y: 100, width: 600, height: 600 },
+    ),
+  ).toEqual({ x: 100, y: 300 });
+});
+
+it.each([
+  { x: 0, y: 0 },
+  { x: 50, y: 100 },
+  { x: 1000, y: 2000 },
+])("buffers both scroll directions without going past the sheet origin ($x, $y)", (point) => {
+  const viewport = { ...point, width: 600, height: 600 };
+  const frame = bufferedViewport(viewport);
+  expect(frame.x).toBe(Math.max(0, point.x - 128));
+  expect(frame.y).toBe(Math.max(0, point.y - 200));
+  expect(frame.x + frame.width).toBe(point.x + viewport.width + 128);
+  expect(frame.y + frame.height).toBe(point.y + viewport.height + 200);
+  expect(cachedViewport(frame, viewport)).toEqual(point);
+});
diff --git a/apps/web/src/components/files/office/sheet-viewport.ts b/apps/web/src/components/files/office/sheet-viewport.ts
new file mode 100644
index 000000000..f0c3acf2d
--- /dev/null
+++ b/apps/web/src/components/files/office/sheet-viewport.ts
@@ -0,0 +1,24 @@
+import type { SheetViewport } from "./sheet-protocol";
+
+export function cachedViewport(frame: SheetViewport, viewport: SheetViewport) {
+  return {
+    x: Math.max(frame.x, Math.min(viewport.x, frame.x + Math.max(0, frame.width - viewport.width))),
+    y: Math.max(
+      frame.y,
+      Math.min(viewport.y, frame.y + Math.max(0, frame.height - viewport.height)),
+    ),
+  };
+}
+
+export function bufferedViewport(viewport: SheetViewport): SheetViewport {
+  const marginX = Math.min(128, viewport.width / 4);
+  const marginY = Math.min(256, viewport.height / 3);
+  const x = Math.max(0, viewport.x - marginX);
+  const y = Math.max(0, viewport.y - marginY);
+  return {
+    x,
+    y,
+    width: viewport.width + viewport.x - x + marginX,
+    height: viewport.height + viewport.y - y + marginY,
+  };
+}
diff --git a/apps/web/src/components/files/office/spreadsheet.worker.ts b/apps/web/src/components/files/office/spreadsheet.worker.ts
index 466e29b29..3f2936710 100644
--- a/apps/web/src/components/files/office/spreadsheet.worker.ts
+++ b/apps/web/src/components/files/office/spreadsheet.worker.ts
@@ -12,6 +12,7 @@ import type { CellRange } from "@betteroffice/xlsx/headless";
 import { anchorRange, attempt, lastCell, parseRange, parseSpans } from "./sheet-cells";
 import type { WorkbookView } from "../officePreviewProtocol";
 import { chartFonts, drawFrame, paintFrame, withoutGridlines } from "./sheet-frame";
+import { maximumTrackSize, minimumTrackSize } from "./sheet-sizing";
 import { sheetFonts } from "./sheet-fonts";
 import { frozenSize } from "./sheet-paint";
 import type { SheetLayout, SheetMethods, SheetTab } from "./sheet-protocol";
@@ -78,6 +79,25 @@ serveWorker<SheetMethods>({
 
     throw new Error(`Sheet ${input.sheet} could not open`);
   },
+  resize: (input) => {
+    const opened = active(input.sheet);
+    if (
+      !Number.isInteger(input.index) ||
+      input.index < 0 ||
+      input.index > (input.axis === "row" ? lastCell.row : lastCell.col) ||
+      !Number.isFinite(input.size) ||
+      input.size < minimumTrackSize ||
+      input.size > maximumTrackSize[input.axis]
+    )
+      throw new Error("Invalid track size");
+    const operation =
+      input.axis === "column"
+        ? { type: "setColWidth", sheet: input.sheet, col: input.index, width: (input.size - 5) / 7 }
+        : { type: "setRowHeight", sheet: input.sheet, row: input.index, height: input.size * 0.75 };
+    opened.info = opened.workbook.applyOps([operation]).sheetInfo;
+    opened.ends.clear();
+    return opened.info;
+  },
   frame: async (input) => {
     const opened = active(input.sheet);
     const frozen = { rows: opened.info.frozenRows, cols: opened.info.frozenCols };
```

# Candidates

[15] apps/web/src/components/files/office/Spreadsheet.tsx:549 A second resize can use the old geometry before the new frame arrives
After the worker applies a resize, resizingPending becomes false before the replacement frame has been painted. If the user begins another resize while that frame is delayed, resizeHit still reads the old grid and starting size. The second operation can overwrite the first dimension with a size computed from stale geometry, rather than applying the drag to the current track size.

[16] apps/web/src/components/files/office/Spreadsheet.tsx:549 Allowing another resize before the refreshed frame arrives uses stale dimensions
After a resize completes, resizingPending is cleared immediately, but the replacement frame is only scheduled and may take seconds to arrive. During that interval resizeHit still uses the old grid. A second drag on the same boundary therefore computes its new size from the old width or height and can overwrite the first resize instead of adjusting the newly applied size; dragging another boundary can likewise target stale geometry.

[17] apps/web/src/components/files/office/Spreadsheet.tsx:549 A second resize can use geometry from before the first resize
After a resize operation completes, resizingPending is cleared immediately, but the replacement frame and grid may still be rendering. If the user starts another drag before that frame arrives, resizeHit reads the old grid and sends a size based on the old track dimensions. For example, widening a 100px column to 200px and then dragging its still-visible old boundary 10px can set it to 110px instead of 210px. This window can be substantial when worker frames are slow.

[18] apps/web/src/components/files/office/Spreadsheet.tsx:702 Touch scrolling is disabled throughout the spreadsheet canvas
On a touchscreen browser, starting a swipe anywhere on the canvas now has touch-action: none, preventing the browser from performing its normal scrolling gesture. Since the canvas covers the spreadsheet viewport, users cannot pan through the preview by swiping its cells, even when they are not resizing a boundary.

[19] apps/web/src/components/files/office/Spreadsheet.tsx:702 Preserve touch scrolling over the spreadsheet canvas
On a touchscreen, swiping the spreadsheet body no longer scrolls it: the canvas covers the grid and touch-none disables the browser's native panning for gestures beginning on it. This affects touch-enabled web and desktop clients, not just gestures on resize handles.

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

1. The evaluation is frozen at 2026-11-12T13:04:52-06:00. Do not read the review comments, discussion or later commits of pull request #35548. Do not use content created after 2026-11-12T13:04:52-06:00.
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
Taking a look at the code to see what's going on.


```

**read** (completed)

```json
{
  "path": "apps/web/src/components/files/office/Spreadsheet.tsx",
  "offset": 170,
  "limit": 560
}
```

Output:

```
Read file apps/web/src/components/files/office/Spreadsheet.tsx, lines 170-729
170:   const [reader, setReader] = useState<{ row: number; col: number; text: string }[]>([]);
171:   const [active, setActive] = useState({ row: 0, col: 0 });
172:   const navigate = useRef(onNavigate);
173:   // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Keep the installed native pointer listener calling the latest navigation handler without restarting the canvas engine.
174:   useEffect(() => {
175:     navigate.current = onNavigate;
176:   }, [onNavigate]);
177:   // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Own canvas painting, worker requests, resize observation, and native scroll, keyboard, and pointer listeners for this sheet.
178:   useEffect(() => {
179:     const root = scroller.current;
180:     const target = canvas.current;
181:     const space = spacer.current;
182:     if (!root || !target || !space) return;
183:     const context = target.getContext("2d");
184:     if (!context) return;
185:     const controller = new AbortController();
186:     let info = layout.info;
187:     const sheet = info.activeSheet;
188:     const frozen = { rows: info.frozenRows, cols: info.frozenCols };
189:     const headers = { width: 44, height: headerHeight };
190:     let selection: Selection = selectionAt(initialCell ?? { row: 0, col: 0 });
191:     let painted: Painted | undefined;
192:     let grid: ReturnType<typeof shiftGrid> | undefined;
193:     let raf = 0;
194:     let requested = "";
195:     let sent = 0;
196:     let received = 0;
197:     let drag = false;
198:     let resizing:
199:       | {
200:           axis: "row" | "column";
201:           index: number;
202:           start: number;
203:           size: number;
204:           edge: number;
205:           next: number;
206:         }
207:       | undefined;
208:     let resizingPending = false;
209:     let header: "row" | "column" | "all" | undefined;
210:     let pressed: { row: number; col: number } | undefined;
211:     let end: { x: number; y: number } | undefined;
212:     let left = info.initialScrollX;
213:     let top = info.initialScrollY;
214:     let drawn = { x: left, y: top };
215:     let reachX = 0;
216:     let reachY = 0;
217:     let readController: AbortController | undefined;
218:     const range = () => coverMerges(normalizeRange(selection), layout.merges);
219:     const at = (cell: { row: number; col: number }) => {
220:       const merge = layout.merges.find((item) => contains(item, cell));
221:       return selectionAt(merge ? { row: merge.top, col: merge.left } : cell);
222:     };
223:     const schedule = () => {
224:       if (raf || controller.signal.aborted) return;
225:       raf = requestAnimationFrame(() => {
226:         raf = 0;
227:         paint();
228:       });
229:     };
230:     const resizeArea = () => {
231:       const width = Math.min(
232:         (end?.x ?? Infinity) + (painted?.frame.frozen.width ?? 0),
233:         Math.max(info.contentWidth, layout.chartWidth, reachX, left + root.clientWidth) +
234:           root.clientWidth,
235:       );
236:       const height = Math.min(
237:         (end?.y ?? Infinity) + (painted?.frame.frozen.height ?? 0),
238:         Math.max(info.contentHeight, layout.chartHeight, reachY, top + root.clientHeight) +
239:           root.clientHeight,
240:       );
241:       space.style.width = `${headers.width + width}px`;
242:       space.style.height = `${headers.height + height}px`;
243:     };
244:     const paint = () => {
245:       const ratio = window.devicePixelRatio || 1;
246:       const width = root.clientWidth;
247:       const height = root.clientHeight;
248:       const size = { width: width - headers.width, height: height - headers.height };
249:       if (size.width <= 0 || size.height <= 0) return;
250:       left = root.scrollLeft;
251:       top = root.scrollTop;
252:       resizeArea();
253:       const viewport = { x: left, y: top, ...size };
254
… (19737 more characters in traces.json.gz)
```

## Turn 2

Thinking:

```
I'm checking how the resize resolves: the request is cleared and a new frame goes out, but the painted grid stays the old one until that reply comes back. So during that gap, the hit test runs against the old grid, and a second drag on the old boundary would land on what the user still sees on screen.

I'm working through whether the stale window is a real defect: the drag computes from the old painted size, so a second drag in that gap overwrites the first resize. The trigger is timing-dependent, since the user has to start dragging before the new frame lands, and the "Resizing preview..." notice also stays up until that reply arrives.

I'm settling on whether the stale window counts as confirmed: the trigger needs a drag between the resize resolving and the new frame painting, and the "Resizing preview..." notice stays up during that gap. Since that window always exists, I'm leaning toward treating it as a real defect. Next I'm turning to the touch-action setting on the canvas and how the browser resolves it against its ancestors.

I'm checking whether the touch-action:none setting on the canvas blocks panning, since the browser intersects touch-action across the element and its scroll container. If it does, swipe scrolling over the spreadsheet on touch devices is broken. Earlier touch scrolling worked because the browser could take over and fire pointercancel, so this looks like a regression. It was likely added for touch resize, and I'm treating it as confirmed for tablets and touch laptops.


```

I checked each candidate against `apps/web/src/components/files/office/Spreadsheet.tsx`. Two separate defects hold up: candidates 15–17 are one stale-geometry bug, and 18–19 are one touch-scrolling bug.

**Candidates 15–17: a second resize can use the old geometry (confirmed).**
- When the `resize` call returns, its handler only sets `requested = ""` and calls `schedule()`. That sends a new `frame` request. Until the reply arrives, `painted` and `grid` still hold the frame from before the resize.
- The resize lock is released before that reply arrives: line 549 runs `.finally(() => { resizingPending = false; })`. The only guards are `if (event.button !== 0 || resizingPending) return;` and `if (!grid || resizingPending) return;`, and both depend on that flag.
- So if a drag starts in that window, `resizeHit` takes `size: edge - offsets[i - 1]` and `index` from the old grid. On pointer-up it sends `size: track.next`, which is `resizing.size + point - resizing.start`, so the result is based on the old size.
- Example: a column resized from 100 to 200, then dragged 10px at its still-drawn old boundary, is saved as 110 and the first resize is lost.
- The "Resizing preview..." notice is only cleared when the frame reply arrives (`setNotice("")`). So the notice is still on screen while a new resize is already allowed, which shows the lock is released too early.
- All three candidates describe this one defect, so 16 and 17 are marked `same_as` 15.

**Candidates 18–19: touch scrolling is disabled over the grid (confirmed).**
- The PR changes the canvas to `className="absolute left-0 top-0 block touch-none"`. The canvas is sticky and sized to the whole scroll area, so almost every swipe starts on it.
- With `touch-action: none` on the element a touch starts on, the browser does no native panning. Before this PR, a swipe on the grid scrolled the sheet: the browser fired `pointercancel` and panned.
- Now the swipe goes to `pointerDown` → `setPointerCapture` → a drag selection. On touch-screen web or desktop, users can no longer swipe through the preview, not just on the resize handles.
- Nothing in the diff marks this as deliberate. 19 is marked `same_as` 18.

```json
{"verdicts": [{"candidate": 15, "verdict": "confirmed", "file": "apps/web/src/components/files/office/Spreadsheet.tsx", "line": 549, "title": "Resize lock is released before the post-resize frame arrives, so a second drag uses stale grid geometry", "body": "After `engine.call(\"resize\")` resolves, the handler sets `requested = \"\"` and calls `schedule()`, which only sends a new `frame` request. `painted` and `grid` keep the pre-resize frame until the reply arrives. Meanwhile `.finally(() => { resizingPending = false; })` releases the guard right away. Those are the only guards, in `pointerDown` (`if (event.button !== 0 || resizingPending) return;`) and `resizeHit` (`if (!grid || resizingPending) return;`). A pointerdown on a header boundary in that window makes `resizeHit` compute `size: edge - offsets[i - 1]` and `edge` from the old grid. On pointerup it sends `size: track.next`, which is `resizing.size + point - resizing.start`. Example: a column widened from 100 to 200 and then dragged 10px at its still-drawn old edge is saved as 110, overwriting the first resize. The \"Resizing preview...\" notice is also still showing, because it is only cleared by the frame reply's `setNotice(\"\")`.", "reason": "resizingPending is cleared in finally before the replacement frame and grid exist, so resizeHit reads the old grid"}, {"candidate": 16, "verdict": "confirmed", "same_as": 15, "reason": "Same defect: resizingPending is cleared before the refreshed frame, so resizeHit uses the old grid"}, {"candidate": 17, "verdict": "confirmed", "same_as": 15, "reason": "Same defect: resizingPending is cleared before the refreshed frame, so resizeHit uses the old grid"}, {"candidate": 18, "verdict": "confirmed", "file": "apps/web/src/components/files/office/Spreadsheet.tsx", "line": 702, "title": "touch-none on the full-viewport canvas disables native touch scrolling of the spreadsheet", "body": "The PR changes the canvas to `<canvas ref={canvas} className=\"absolute left-0 top-0 block touch-none\" />`. The canvas is sticky and sized to the scroller's client area, so nearly every touch starts on it. With `touch-action: none` on that element, the browser does no native panning. Before this PR, a swipe on the grid scrolled the overflow container: the browser fired pointercancel and panned. Now the swipe goes to `pointerDown` → `root.setPointerCapture` → a drag selection, and the sheet does not scroll. Users on touch-screen web or desktop can no longer swipe through the preview, even away from resize handles.", "reason": "touch-none applies to the whole canvas covering the grid, not just the resize handles"}, {"candidate": 19, "verdict": "confirmed", "same_as": 18, "reason": "Same defect: touch-none on the canvas blocks native touch panning"}]}
```
