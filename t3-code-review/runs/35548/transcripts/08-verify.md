# Session 8: verify

Model: anthropic/claude-opus-5-5 (high). Time: 0.9 min. Tokens: 14 input, 86412 cached, 4916 output.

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

[10] apps/web/src/components/files/office/Spreadsheet.tsx:502 minimumTrackSize of 16px makes any touch of a narrow track's boundary enlarge it, and tracks can't be made narrower than 16px
Spreadsheets often have narrow spacer columns or short rows (for example ht=10 gives a 12px row; width=2 gives 19px). On pointermove the next size is clamped to at least 16, and the worker rejects anything under 16. Pressing on a 12px row's boundary and moving the pointer by any amount makes the row 16px, even with no net drag. Tracks below 16px can never be resized smaller, although Excel allows down to 0. The clamp should allow the track's current size, or a lower minimum.

[11] apps/web/src/components/files/office/Spreadsheet.tsx:528 A boundary click with any pointer movement resizes the track, because size is fractional and next is rounded
track.size is edge - offsets[i-1] taken from the engine grid, and that value is fractional (I confirmed a default column is 64.01172px and a narrow one 19.003906px). On any pointermove, resizing.next = Math.round(...), which is a whole number. So `track.next === track.size` is false even when the pointer moves away and comes back to its starting point. A press on a column boundary with slight jitter, or a drag returned to where it began, still sends a resize. On large sheets that is an edit transaction lasting seconds ('Resizing preview...'), during which other clicks are blocked, and the column ends up a little narrower (64.01 to 64).

[12] apps/web/src/components/files/office/Spreadsheet.tsx:531 A resize on a very large sheet can hit the RPC's 30s timeout and terminate the entire preview worker
engine.call('resize') uses the worker-rpc client, which runs fail() and terminates the worker after 30s ('This document took too long to preview'). The PR measures the edit transaction at seconds for 1M cells, and it grows with sheet size. Frames queued behind the resize also run on their own 30s timers. A resize on a large enough workbook therefore kills the whole preview instead of showing 'could not be resized'.

[13] apps/web/src/components/files/office/Spreadsheet.tsx:535 Switching sheets can cancel a completed resize gesture
If the worker is busy with a frame when the user releases a resize drag and immediately switches sheets, the resize request can still be queued. Unmounting the old grid aborts its controller, and worker-rpc removes that queued resize without applying it. Returning to the original sheet silently shows the old dimensions even though the user completed the drag.

[14] apps/web/src/components/files/office/Spreadsheet.tsx:539 After a resize, layout.chartWidth/chartHeight stay stale, so the scroll area may not reach a chart that moved
resizeArea bounds the scrollable area with Math.max(info.contentWidth, layout.chartWidth, ...). The resize handler updates info but not layout, and chartWidth/chartHeight were measured with cellPosition before the resize. Widening columns (up to 1790px each) or rows to the left of or above a chart that sits past the used range pushes the chart further out than the old chartWidth plus one viewport. The user can then no longer scroll to the chart's far edge until they switch sheets and back.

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
Let me take a look at the code.


```

**read** (completed)

```json
{
  "path": "apps/web/src/components/files/office/Spreadsheet.tsx",
  "offset": 150,
  "limit": 160
}
```

Output:

```
Read file apps/web/src/components/files/office/Spreadsheet.tsx, lines 150-309
150:           >
151:             {tab.name}
152:           </button>
153:         ))}
154:       </div>
155:     </div>
156:   );
157: }
158: 
159: function SpreadsheetGrid(props: {
160:   engine: Client;
161:   layout: SheetLayout;
162:   initialCell: CellAddr | undefined;
163:   onNavigate: (sheet: string, cell: CellAddr) => void;
164: }) {
165:   const { onNavigate, layout, engine, initialCell } = props;
166:   const scroller = useRef<HTMLDivElement>(null);
167:   const canvas = useRef<HTMLCanvasElement>(null);
168:   const spacer = useRef<HTMLDivElement>(null);
169:   const [notice, setNotice] = useState("");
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
240:    
… (2848 more characters in traces.json.gz)
```

**read** (completed)

```json
{
  "path": "apps/web/src/components/files/office/worker-rpc.ts"
}
```

Output:

```
Read file apps/web/src/components/files/office/worker-rpc.ts, lines 1-298
1: // Adapted from opencode (MIT). Copyright (c) 2025 opencode. See LICENSE.opencode.
2: // The engines run in a worker per open file, so no layout, recalculation or painting holds the window. These are the
3: // two ends of that worker's protocol: typed calls by method name, a key that lets a newer call replace a queued one
4: // (as the markdown worker's queue does), transferable payloads, and a worker that fails every pending call when it dies.
5: 
6: import * as Schema from "effect/Schema";
7: 
8: /** What one method takes and returns. */
9: export type Method<Input, Output> = { readonly input: Input; readonly output: Output };
10: 
11: /** A worker's methods by name. */
12: export type Methods = { readonly [name: string]: Method<unknown, unknown> };
13: 
14: type Request = {
15:   readonly id: number;
16:   readonly method: string;
17:   readonly key?: string | undefined;
18:   readonly input: unknown;
19: };
20: 
21: /** Withdraws a call whose caller aborted it. */
22: type Cancel = { readonly cancel: number };
23: 
24: type Response =
25:   /** `transferred` lists the objects the reply moved, so a reply nobody waits for can close its bitmaps. */
26:   | {
27:       readonly id: number;
28:       readonly ok: true;
29:       readonly value: unknown;
30:       readonly transferred: readonly Transferable[];
31:     }
32:   | {
33:       readonly id: number;
34:       readonly ok: false;
35:       readonly superseded: boolean;
36:       readonly message: string;
37:     };
38: 
39: /** A value a method returns with the buffers to move to the caller rather than copy. */
40: export class Transfer<T> {
41:   constructor(
42:     readonly value: T,
43:     readonly transfer: readonly Transferable[],
44:   ) {}
45: }
46: 
47: /** A call that a newer call with the same key replaced before it ran. */
48: export class SupersededError extends Schema.TaggedError<SupersededError>()("SupersededError", {
49:   message: Schema.String,
50: }) {}
51: 
52: /** A call made after the worker failed or was closed, or pending when that happened. */
53: class WorkerClosedError extends Schema.TaggedError<WorkerClosedError>()("WorkerClosedError", {
54:   message: Schema.String,
55: }) {}
56: 
57: type CallOptions = {
58:   /** A newer call with the same key replaces this one while it waits to run. */
59:   readonly key?: string;
60:   /** Buffers to move to the worker rather than copy, such as the file's bytes or a transferred canvas. */
61:   readonly transfer?: readonly Transferable[];
62:   /** Drops the reply and a call still queued; a call that has started sees its handler's signal abort. */
63:   readonly signal?: AbortSignal;
64: };
65: 
66: /** A call waiting for its reply. */
67: type Pending = {
68:   readonly settle: (response: Response) => void;
69:   readonly reject: (error: Error) => void;
70: };
71: 
72: /** The next call id, and why the worker stopped answering once it has. */
73: type ClientState = { next: number; failure: Error | undefined };
74: 
75: /** The window's end: starts the worker and calls its methods. */
76: export function createWorkerClient<M extends Methods>(worker: Worker) {
77:   const pending = new Map<number, Pending>();
78:   const state: ClientState = { next: 0, failure: undefined };
79: 
80:   const fail = (error: Error) => {
81:     state.failure ??= error;
82:     pending.forEach((call) => call.reject(error));
83:     pending.clear();
84:     worker.terminate();
85:   };
86: 
87:   worker.addEventListener("message", (event: MessageEvent<Response>) => {
88:     const call = pending.get(event.data.id);
89: 
90:     // A reply that crossed its call's cancel on the way: its bitmaps would hold their memory until collected.
91:     if (!call) {
92:       if (event.data.ok) closeBitmaps(event.data.transferred);
93: 
94:       return;
95:     }
96: 
97:     pending.delete(event.data.id);
98:     call.settle(event.data);
99:   });
100: 
101:  
… (7275 more characters in traces.json.gz)
```

## Turn 2

Thinking:

```
I'm checking whether switching sheets mid-frame could cancel a queued resize, since the controller's abort goes through the worker RPC. The resize handler is synchronous, so the only real question is whether the switch can happen while a resize is still pending, and the tabs sit outside the grid, so nothing seems to block it.

I'm working out whether the worker's setTimeout gap or a slow frame paint gives the cancel a window to hit a queued resize, which makes it timing-dependent. I also want to know if the sheet switch leaves the resize info stored per sheet, so I'm checking the worker for that.


```

**read** (completed)

```json
{
  "path": "apps/web/src/components/files/office/Spreadsheet.tsx",
  "offset": 40,
  "limit": 115
}
```

Output:

```
Read file apps/web/src/components/files/office/Spreadsheet.tsx, lines 40-154
40: const isSupersededError = Schema.is(SupersededError);
41: 
42: type Client = ReturnType<typeof createWorkerClient<SheetMethods>>;
43: type Opened = {
44:   engine: Client;
45:   tabs: readonly SheetTab[];
46:   layout: SheetLayout;
47:   target?: CellAddr | undefined;
48: };
49: export default function Spreadsheet(props: {
50:   bytes: ArrayBuffer;
51:   view: WorkbookView;
52:   onDetails: (text: string) => void;
53:   onError: (cause: unknown) => void;
54: }) {
55:   const { onError, bytes: source, onDetails, view } = props;
56:   const [opened, setOpened] = useState<Opened>();
57:   const [error, setError] = useState("");
58:   const picking = useRef<AbortController | null>(null);
59:   // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Open the workbook worker and cancel workbook and sheet requests when the source changes or unmounts.
60:   useEffect(() => {
61:     const controller = new AbortController();
62:     const worker = new Worker(new URL("./spreadsheet.worker.ts", import.meta.url), {
63:       type: "module",
64:     });
65:     const engine = createWorkerClient<SheetMethods>(worker);
66:     const fail = (cause: unknown) => {
67:       if (!controller.signal.aborted) onError(cause);
68:     };
69:     worker.addEventListener("error", fail);
70:     worker.addEventListener("messageerror", fail);
71:     const bytes = source.slice(0);
72:     void engine
73:       .call("open", { bytes, view }, { transfer: [bytes], signal: controller.signal })
74:       .then((value) => {
75:         if (!value) throw new Error("This workbook has no visible sheets.");
76:         setOpened({ ...value, engine });
77:         onDetails(`${value.tabs.length} sheet${value.tabs.length === 1 ? "" : "s"}`);
78:       })
79:       .catch(fail);
80:     return () => {
81:       controller.abort();
82:       picking.current?.abort();
83:       engine.close();
84:     };
85:   }, [source, view, onDetails, onError]);
86:   const show = (sheet: number, target?: CellAddr) => {
87:     if (!opened) return;
88:     picking.current?.abort();
89:     if (sheet === opened.layout.info.activeSheet) return;
90:     const controller = new AbortController();
91:     picking.current = controller;
92:     void opened.engine
93:       .call("show", { sheet }, { signal: controller.signal })
94:       .then((layout) => {
95:         setError("");
96:         setOpened({ ...opened, layout, target });
97:       })
98:       .catch(() => {
99:         if (!controller.signal.aborted) setError("This sheet could not be opened.");
100:       });
101:   };
102:   if (!opened) return <FileSurfaceLoading />;
103:   return (
104:     <div className="flex min-h-0 flex-1 flex-col">
105:       {error ? <FileSurfaceNotice>{error}</FileSurfaceNotice> : null}
106:       <SpreadsheetGrid
107:         key={opened.layout.info.activeSheet}
108:         engine={opened.engine}
109:         layout={opened.layout}
110:         initialCell={opened.target}
111:         onNavigate={(name, cell) => {
112:           const tab = opened.tabs.find((tab) => tab.name.toLowerCase() === name.toLowerCase());
113:           if (tab) show(tab.index, cell);
114:         }}
115:       />
116:       <div
117:         role="tablist"
118:         aria-label="Sheets"
119:         className="flex h-9 shrink-0 items-center gap-1 overflow-x-auto border-t border-border px-2"
120:         onKeyDown={(event) => {
121:           const current = opened.tabs.findIndex(
122:             (tab) => tab.index === opened.layout.info.activeSheet,
123:           );
124:           const next =
125:             event.key === "ArrowRight"
126:               ? (current + 1) % opened.tabs.length
127:               : event.key === "ArrowLeft"
128:                 ? (current + opened.tabs.length - 1) % opened.tabs.length
129:                 : event.key === "Home"
130:                   ? 0
131:                   : event.key === "End"

… (1059 more characters in traces.json.gz)
```

**read** (completed)

```json
{
  "path": "apps/web/src/components/files/office/spreadsheet.worker.ts"
}
```

Output:

```
Read file apps/web/src/components/files/office/spreadsheet.worker.ts, lines 1-350
1: // Adapted from opencode (MIT). Copyright (c) 2025 opencode. See LICENSE.opencode.
2: import {
3:   initWasm,
4:   openWorkbook,
5:   toTsv,
6:   type SheetInfo,
7:   type WorkbookHandle,
8:   type XlsxCellRead,
9:   type XlsxRangeTarget,
10: } from "@betteroffice/xlsx";
11: import type { CellRange } from "@betteroffice/xlsx/headless";
12: import { anchorRange, attempt, lastCell, parseRange, parseSpans } from "./sheet-cells";
13: import type { WorkbookView } from "../officePreviewProtocol";
14: import { chartFonts, drawFrame, paintFrame, withoutGridlines } from "./sheet-frame";
15: import { maximumTrackSize, minimumTrackSize } from "./sheet-sizing";
16: import { sheetFonts } from "./sheet-fonts";
17: import { frozenSize } from "./sheet-paint";
18: import type { SheetLayout, SheetMethods, SheetTab } from "./sheet-protocol";
19: import { serveWorker, Transfer } from "./worker-rpc";
20: 
21: // One worker holds one open workbook: its engine, recalculation, display lists and the painting of its cells. The
22: // window terminates the worker when the workbook closes, which is the only way the engine's memory is given back.
23: 
24: type Opened = {
25:   readonly workbook: WorkbookHandle;
26:   /** The active sheet's metadata; the engine draws only the active sheet. */
27:   info: SheetInfo;
28:   /** Where each sheet's last cell ends, by sheet and frozen panes' size; measured once, as it costs a frame. */
29:   readonly ends: Map<string, { readonly x: number; readonly y: number } | undefined>;
30:   /** The one canvas every frame paints on and hands over as a bitmap. */
31:   readonly surface: OffscreenCanvas;
32:   /** The sheets whose view hides gridlines, which the engine draws on every sheet. */
33:   readonly hiddenGridlines: ReadonlySet<number>;
34:   readonly themeFonts: WorkbookView["themeFonts"];
35: };
36: 
37: /** The workbook this worker opened, once it has. */
38: type State = { opened: Opened | undefined };
39: 
40: const state: State = { opened: undefined };
41: 
42: const loadFonts = sheetFonts();
43: 
44: serveWorker<SheetMethods>({
45:   open: async (input) => {
46:     if (state.opened) throw new Error("The worker already holds a workbook");
47: 
48:     await initWasm();
49: 
50:     const workbook = openWorkbook(new Uint8Array(input.bytes));
51:     const info = workbook.sheetInfo();
52: 
53:     state.opened = {
54:       workbook,
55:       info,
56:       ends: new Map(),
57:       surface: new OffscreenCanvas(1, 1),
58:       hiddenGridlines: new Set(input.view.hiddenGridlines),
59:       themeFonts: input.view.themeFonts,
60:     };
61: 
62:     const tabs = visibleTabs(workbook, info);
63:     // A workbook saved on a hidden sheet opens on the first visible one, as Excel does.
64:     const first = tabs.find((tab) => tab.index === info.activeSheet) ?? tabs[0];
65: 
66:     if (!first) return undefined;
67: 
68:     return { tabs, layout: show(state.opened, first.index) };
69:   },
70:   show: (input) => {
71:     const opened = required();
72:     const current = opened.info.activeSheet;
73:     const layout = attempt(() => show(opened, input.sheet));
74: 
75:     if (layout) return layout;
76: 
77:     // One sheet that fails to open leaves the others readable: go back to the sheet on show.
78:     attempt(() => show(opened, current));
79: 
80:     throw new Error(`Sheet ${input.sheet} could not open`);
81:   },
82:   resize: (input) => {
83:     const opened = active(input.sheet);
84:     if (
85:       !Number.isInteger(input.index) ||
86:       input.index < 0 ||
87:       input.index > (input.axis === "row" ? lastCell.row : lastCell.col) ||
88:       !Number.isFinite(input.size) ||
89:       input.size < minimumTrackSize ||
90:       input.size > maximumTrackSize[input.axis]
91:     )
92:       throw new Error("Invalid track size");
93:     const operation =
94:       input.axis === "column"
95:         ? { type: "se
… (9599 more characters in traces.json.gz)
```

## Turn 3

Thinking:

```
I'm tracing the sheet switch: show runs, setOpened fires, and the grid remounts with a new key, so its cleanup should abort the old controller. But setOpened only happens once show returns from the worker, and that call was queued after the resize, so the resize goes first.

I'm ruling out the cleanup path: the resize is queued before show, so it runs first, and the grid's abort can't land in time to cancel it. The other routes into show (hyperlink navigation, source change) don't change that, and the pointer-capture case doesn't break the ordering either. Now I'm weighing candidate 12, the 30-second resize timeout: it's a performance concern at most, since the same timeout already covers frame and open, and the queued frames' timers start when they're posted.

I'm settling candidate 12 as plausible: the 30-second resize timeout is a performance-style concern, though it's new enough that it could matter on large workbooks. Next I'm turning to candidate 10, where a 12px track pressed and nudged by 1px gets clamped up to the 16px minimum on pointerup, so merely touching a narrow track enlarges it. That looks like a real defect, separate from the rounding issue in candidate 11.

I'm confirming candidate 10 as a real defect: a narrow track can be enlarged just by touching it, since the 16px minimum clamps a small resize up. I'm also checking candidate 11 next, starting with whether the engine's default column width is fractional.

Now I'm checking candidate 11: the default column width works out to a fractional pixel size, about 64.01px, so rounding the new size means that any pointer move and return still produces a different value and sends a resize request. That looks confirmed, and it also blocks further clicks while the resize is pending. Next I'm looking at candidate 14, where the chart width may be stale because the layout isn't updated alongside the info.

I'm working through whether the scroll extent feeds back into itself: the area is the larger of the content width and the current scroll position plus the viewport, plus the viewport again. So as the user scrolls toward the right edge, that position term grows and the computed width grows with it, which looks like a feedback loop.

I'm ruling out candidate 14 as well: the scroll area keeps growing as the user scrolls, because the left-plus-viewport term feeds back into the width, so the stale chart width never blocks reaching the far end. Next I'm checking the line numbers for the pointer-move clamp and the early return on an unchanged track size.


```

**grep** (completed)

```json
{
  "pattern": "minimumTrackSize,|track.next === track.size|resizing.next = Math.round",
  "path": "apps/web/src/components/files/office/Spreadsheet.tsx"
}
```

Output:

```
Found 3 matches
/work/apps/web/src/components/files/office/Spreadsheet.tsx:
  Line 500:         resizing.next = Math.round(

  Line 502:             minimumTrackSize,

  Line 528:         if (track.next === track.size) return;

```

## Turn 4

Thinking:

```
I'm checking that the grid offsets are fractional, which matches the engine output rather than the candidate's claimed measurement. The default column width of 8.43 characters works out to about 64.01 pixels, which is fine. For the 10-point row, the offset is actually about 13.33 pixels rather than 12, but either way the track stays under 16, so that's confirmed.


```

I checked all five candidates against the code. Two are confirmed, one is plausible and two are refuted.

- **Candidate 10 (confirmed).** If a track is narrower than 16px, any pointer movement while resizing snaps it up to 16px, because the `pointerMove` clamp (`Math.max(minimumTrackSize, …)`, line 502) uses that floor. On release the new size differs from the old one, so a resize is sent and the track grows even though the user meant no change. The fix is to let the clamp go down to the track's current size.
- **Candidate 11 (confirmed).** The starting size comes from the engine's grid and is fractional (Excel's default column width of 8.43 characters is about 64.01px). The new size is rounded to a whole number, so the "nothing changed" check on line 528 (`if (track.next === track.size) return;`) fails after any movement, even a drag that returns to where it started. The resize then runs, blocks other clicks while it is pending, and makes the column slightly narrower.
- **Candidate 12 (plausible).** Every worker call has a 30-second timer that shuts down the whole worker, and a resize call has one too. Whether a resize actually takes 30 seconds depends on how fast the engine applies the edit on huge workbooks, which the code can't show. Timing `applyOps` with `setColWidth` on a workbook of several million cells would settle it.
- **Candidate 13 (refuted).** The worker handles calls one at a time, in the order they arrive. A sheet switch only removes the old grid, and cancels its pending calls, after the worker answers the "show" request. That request is queued behind the resize, so the resize has already been applied by then.
- **Candidate 14 (refuted).** The scrollable width includes `left + root.clientWidth` plus one more viewport, so the area grows each time the user scrolls to its edge. It is capped only by the sheet's last cell, so a stale chart width never stops the user from reaching a chart that moved.

```json
{"verdicts": [{"candidate": 10, "verdict": "confirmed", "file": "apps/web/src/components/files/office/Spreadsheet.tsx", "line": 502, "title": "Touching the boundary of a track narrower than 16px enlarges it to 16px", "body": "For a track whose grid size is below 16px (e.g. a row with ht=10 -> ~13px, or a 2-character spacer column), resizeHit captures size ≈13. On any pointermove, `resizing.next = Math.round(Math.max(minimumTrackSize, Math.min(maximumTrackSize[resizing.axis], resizing.size + point - resizing.start)))` yields at least 16 even when the pointer has net zero movement. On pointerup `track.next === track.size` is false, so `engine.call(\"resize\", …size: 16)` is sent and the track grows although the user did not drag it bigger. The fix is to let the clamp go down to the track's current size, e.g. Math.min(minimumTrackSize, size).", "reason": "Clamp floor exceeds current size, so a no-op gesture becomes an enlarging resize"}, {"candidate": 11, "verdict": "confirmed", "file": "apps/web/src/components/files/office/Spreadsheet.tsx", "line": 528, "title": "Any pointer jitter on a boundary sends a resize because fractional size is compared to a rounded size", "body": "track.size is `edge - offsets[i - 1]` from the engine grid, which is fractional (Excel's default width of 8.43 characters is 8.43*7+5 ≈ 64.01px). pointerMove sets `resizing.next = Math.round(...)`, an integer, so after any pointermove (even one returning to the start) next = 64 while size = 64.01. The guard `if (track.next === track.size) return;` then fails, so a resize call runs, sets resizingPending, which blocks other clicks, shows 'Resizing preview...', and narrows the column from 64.01 to 64px. Fix: compare against Math.round(size), or skip the call when the pointer's net movement is zero.", "reason": "Equality guard between rounded next and fractional size never matches after a move"}, {"candidate": 12, "verdict": "plausible", "file": "apps/web/src/components/files/office/Spreadsheet.tsx", "line": 531, "title": "Slow resize on huge workbooks could hit the RPC 30s timeout and kill the worker", "body": "worker-rpc's call() arms `setTimeout(() => fail(new WorkerClosedError({ message: \"This document took too long to preview...\" })), 30_000)`, and fail() terminates the worker. The new `resize` call has no special handling, so if `workbook.applyOps([setColWidth])` takes over 30s on a very large sheet, the entire preview dies instead of showing 'could not be resized'. Whether applyOps reaches 30s depends on engine performance that can't be determined from the code. Timing a resize on a workbook with millions of cells would confirm it.", "reason": "Mechanism is real, but whether the engine edit takes 30s cannot be determined from code"}, {"candidate": 13, "verdict": "refuted", "same_as": null, "reason": "The worker serves calls one at a time, in order. The grid only unmounts and aborts its controller after `opened.engine.call(\"show\", …).then((layout) => setOpened(...))` resolves, and that show request is queued after the resize, so the resize has already run when the cancel arrives."}, {"candidate": 14, "verdict": "refuted", "same_as": null, "reason": "resizeArea uses `Math.max(info.contentWidth, layout.chartWidth, reachX, left + root.clientWidth) + root.clientWidth`. Because `left + root.clientWidth` is included, the scroll area grows by one viewport each time the user scrolls to its edge, capped only by `end` (the sheet's last cell), so a stale chartWidth never blocks reaching a moved chart."}]}
```
