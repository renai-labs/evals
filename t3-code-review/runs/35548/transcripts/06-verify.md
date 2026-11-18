# Session 6: verify

Model: anthropic/claude-opus-5-5 (high). Time: 0.9 min. Tokens: 14 input, 75140 cached, 4598 output.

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

[0] apps/web/src/components/files/office/Spreadsheet.tsx:262 Every frame now first asks for a larger wider display list, adding worker work on each frame
wider used to be undefined; now every frame request carries bufferedViewport(viewport), and drawFrame always calls untruncated(workbook, wider) before falling back. For panes near the display-list cell limit (many narrow columns), the larger display list is built and then refused on every frame, and the exact viewport is built again. Where it succeeds, the worker paints and transfers a bitmap up to about 2x the size ((w+256)x(h+512) device pixels times ratio squared). Each scroll frame costs more worker CPU and GPU memory, which goes against the repo's performance rule.

[1] apps/web/src/components/files/office/Spreadsheet.tsx:265 Supersede an outstanding frame when scrolling back into the cache
Scroll outside the cached viewport to request a distant frame, then scroll back inside the existing cache before that request completes. needsFrame becomes false, so the distant request remains outstanding. When it finishes, its bitmap replaces the correct cached frame and the displayed content jumps to the distant cached viewport until another worker frame completes, even though the scrollbar is back at the original position.

[2] apps/web/src/components/files/office/Spreadsheet.tsx:265 Buffered frame is only re-requested after the viewport has left it, so slow scrolling freezes at every buffer edge
needsFrame is false while cachedViewport(painted.frame.viewport, viewport) still equals (left, top), so no frame request goes out while the user scrolls through the 128px/256px margin. The next request goes out only once the viewport has already passed the cached bitmap. At that point drawn is clamped to the cache edge, so cells, headers and hit testing stop moving while the scrollbar keeps going, until the worker replies. Scrolling slowly and continuously therefore stalls each time it crosses a buffer edge, and the worker sits idle while the buffer is used up. The margin cuts down the number of requests but never hides worker latency, which is what the PR description says it does. A fix would request a recentred frame once the viewport gets near the buffer edge, not only after leaving it.

[3] apps/web/src/components/files/office/Spreadsheet.tsx:273 A pending frame can replace a valid cache after scrolling back
Scroll beyond the buffered frame to request another frame, then scroll back into the existing cache before the worker replies. needsFrame becomes false, so no newer request supersedes the outstanding one. When its reply arrives, it replaces the still-valid cached frame, and cachedViewport clamps the display to the distant reply's viewport. The sheet visibly jumps away from the scrollbar position until another worker frame arrives; clicks during that interval target the displayed, wrong location.

[4] apps/web/src/components/files/office/Spreadsheet.tsx:336 Resize guide and size are tied to screen coordinates captured at drag start, so scrolling during a drag misplaces them
resizing.edge is a grid offset captured at pointerdown, and resizing.start is a clientX/clientY value. If the sheet scrolls during the drag (wheel, keyboard arrows that call reveal(), or a newly arrived frame that moves drawn after a clamped stale frame), the track moves on screen but the dashed guide stays at the old screen position. The size is still worked out from pointer travel, not from where the track now sits under the pointer. The guide no longer lines up with the track being resized, and the size applied differs from what the user lined up visually.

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
  "offset": 175,
  "limit": 370
}
```

Output:

```
Read file apps/web/src/components/files/office/Spreadsheet.tsx, lines 175-544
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
254:       drawn = painted ? cachedViewport(painted.frame.viewport, viewport) : viewport;
255:       const input: SheetFrameRequest = {
256:         sheet,
257:         x: left,
258:         y: top,
259:         ...size,
260:         ratio,
261:         offset: { x: 0, y: 0 },
262:         wider: bufferedViewport(viewport),
263:       };
264:       const key = JSON.stringify(input);
265:       const needsFrame =
266: 
… (11621 more characters in traces.json.gz)
```

## Turn 2

Thinking:

```
I'm checking how the worker frame method and drawFrame behave more broadly, and whether calling with the same "frame" key supersedes the earlier call. My guess is that it does, aborting the previous request with a SupersededError. That means if scrolling returns to a cached position, no new request goes out, so the outstanding distant one finishes and replaces what's painted, and the drawn output becomes the cached viewport built from that distant result.

Next I'm checking how the cached viewport gets clamped and whether a distant frame that's still in flight would leave the display stuck on clamped content. If the current position falls outside that distant frame's buffer, a new request is needed, but until it lands the painted output stays clamped. I also want to see whether the reply's painted request differs, so I'll look at worker-rpc.


```

**grep** (completed)

```json
{
  "pattern": "wider|untruncated",
  "path": "apps/web/src/components/files/office"
}
```

Output:

```
Found 16 matches
/work/apps/web/src/components/files/office/sheet-resize.browser.test.ts:
  Line 58:         wider: undefined,


/work/apps/web/src/components/files/office/word-glyphs.ts:
  Line 10:  * canvas shapes their text whole and marks join their letters. A run wider than the room the engine left it shrinks


/work/apps/web/src/components/files/office/sheet-protocol.ts:
  Line 50:   readonly wider: SheetViewport | undefined;

  Line 57:   /** The viewport the bitmap shows: the requested one, or a wider one with the margin. */


/work/apps/web/src/components/files/office/sheet-frame.ts:
  Line 44:  * The cells of one viewport, as the engine draws them; `undefined` when even its smallest tiles fail. A `wider`

  Line 51:   wider?: SheetViewport,

  Line 53:   const around = wider && untruncated(workbook, wider);

  Line 55:   if (wider && around)

  Line 59:       viewport: wider,

  Line 62:   const whole = untruncated(workbook, viewport);

  Line 69:   const columns = untruncated(workbook, { ...viewport, height: 1 })?.grid;

  Line 70:   const rows = untruncated(workbook, { ...viewport, width: 1 })?.grid;

  Line 226:       const list = untruncated(workbook, {

  Line 255: function untruncated(workbook: WorkbookHandle, viewport: SheetViewport) {


/work/apps/web/src/components/files/office/spreadsheet.worker.ts:
  Line 105:     const frame = drawFrame(opened.workbook, viewport, frozen, input.wider);


/work/apps/web/src/components/files/office/Spreadsheet.tsx:
  Line 262:         wider: bufferedViewport(viewport),

```

**shell** (completed)

```sh
cat apps/web/src/components/files/office/worker-rpc.ts | head -150; git diff main...HEAD --stat
```

Output:

```
// Adapted from opencode (MIT). Copyright (c) 2025 opencode. See LICENSE.opencode.
// The engines run in a worker per open file, so no layout, recalculation or painting holds the window. These are the
// two ends of that worker's protocol: typed calls by method name, a key that lets a newer call replace a queued one
// (as the markdown worker's queue does), transferable payloads, and a worker that fails every pending call when it dies.

import * as Schema from "effect/Schema";

/** What one method takes and returns. */
export type Method<Input, Output> = { readonly input: Input; readonly output: Output };

/** A worker's methods by name. */
export type Methods = { readonly [name: string]: Method<unknown, unknown> };

type Request = {
  readonly id: number;
  readonly method: string;
  readonly key?: string | undefined;
  readonly input: unknown;
};

/** Withdraws a call whose caller aborted it. */
type Cancel = { readonly cancel: number };

type Response =
  /** `transferred` lists the objects the reply moved, so a reply nobody waits for can close its bitmaps. */
  | {
      readonly id: number;
      readonly ok: true;
      readonly value: unknown;
      readonly transferred: readonly Transferable[];
    }
  | {
      readonly id: number;
      readonly ok: false;
      readonly superseded: boolean;
      readonly message: string;
    };

/** A value a method returns with the buffers to move to the caller rather than copy. */
export class Transfer<T> {
  constructor(
    readonly value: T,
    readonly transfer: readonly Transferable[],
  ) {}
}

/** A call that a newer call with the same key replaced before it ran. */
export class SupersededError extends Schema.TaggedError<SupersededError>()("SupersededError", {
  message: Schema.String,
}) {}

/** A call made after the worker failed or was closed, or pending when that happened. */
class WorkerClosedError extends Schema.TaggedError<WorkerClosedError>()("WorkerClosedError", {
  message: Schema.String,
}) {}

type CallOptions = {
  /** A newer call with the same key replaces this one while it waits to run. */
  readonly key?: string;
  /** Buffers to move to the worker rather than copy, such as the file's bytes or a transferred canvas. */
  readonly transfer?: readonly Transferable[];
  /** Drops the reply and a call still queued; a call that has started sees its handler's signal abort. */
  readonly signal?: AbortSignal;
};

/** A call waiting for its reply. */
type Pending = {
  readonly settle: (response: Response) => void;
  readonly reject: (error: Error) => void;
};

/** The next call id, and why the worker stopped answering once it has. */
type ClientState = { next: number; failure: Error | undefined };

/** The window's end: starts the worker and calls its methods. */
export function createWorkerClient<M extends Methods>(worker: Worker) {
  const pending = new Map<number, Pending>();
  const state: ClientState = { next: 0, failure: undefined };

  const fail = (error: Error) => {
    state.failure ??= error;
    pending.forEach((call) => call.reject(error));
    pending.clear();
    worker.terminate();
  };

  worker.addEventListener("message", (event: MessageEvent<Response>) => {
    const call = pending.get(event.data.id);

    // A reply that crossed its call's cancel on the way: its bitmaps would hold their memory until collected.
    if (!call) {
      if (event.data.ok) closeBitmaps(event.data.transferred);

      return;
    }

    pending.delete(event.data.id);
    call.settle(event.data);
  });

  worker.addEventListener("error", (event) =>
    fail(new WorkerClosedError({ message: event.message || "The Office engine stopped" })),
  );
  worker.addEventListener("messageerror", () =>
    fail(new WorkerClosedError({ message: "The Office engine sent an unreadable reply" })),
  );

  return {
    call<K extends keyof M & string>(
      method: K,
      input: M[K]["input"],
      options: CallOptions = {},
    ): Promise<M[K]["output"]> {
      if (state.failure
… (1817 more characters in traces.json.gz)
```

## Turn 3

Thinking:

```
I'm checking whether this candidate holds: with no frame pending but a request still out, the distant frame would replace the painted one, and the next paint would trigger another request.

I'm working through whether the introduced regression holds up: the new frame-replacement path does trigger an extra request on the next paint, and since every scroll used to supersede, this is a real change in behavior. Before moving on, I'm checking whether the in-flight reply still arrives, which it does, since only queued calls get superseded. Next I want to look at the performance candidate and whether its wider buffer stays bounded, then trace drawFrame to see what the fallback costs.


```

**read** (completed)

```json
{
  "path": "apps/web/src/components/files/office/sheet-frame.ts",
  "offset": 40,
  "limit": 40
}
```

Output:

```
Read file apps/web/src/components/files/office/sheet-frame.ts, lines 40-79
40:   readonly viewport: SheetViewport;
41: };
42: 
43: /**
44:  * The cells of one viewport, as the engine draws them; `undefined` when even its smallest tiles fail. A `wider`
45:  * viewport around it is drawn instead when the engine takes it whole.
46:  */
47: export function drawFrame(
48:   workbook: WorkbookHandle,
49:   viewport: SheetViewport,
50:   frozen: { readonly rows: number; readonly cols: number },
51:   wider?: SheetViewport,
52: ): Frame | undefined {
53:   const around = wider && untruncated(workbook, wider);
54: 
55:   if (wider && around)
56:     return {
57:       list: around,
58:       tiles: [{ list: around, x: 0, y: 0, clipX: 0, clipY: 0 }],
59:       viewport: wider,
60:     };
61: 
62:   const whole = untruncated(workbook, viewport);
63: 
64:   if (whole)
65:     return { list: whole, tiles: [{ list: whole, x: 0, y: 0, clipX: 0, clipY: 0 }], viewport };
66: 
67:   // The engine refuses a viewport with too many cells, as a wide pane of narrow columns has. One row and one column of
68:   // the frame give its tracks, and so where its frozen panes end.
69:   const columns = untruncated(workbook, { ...viewport, height: 1 })?.grid;
70:   const rows = untruncated(workbook, { ...viewport, width: 1 })?.grid;
71: 
72:   if (!columns || !rows) return undefined;
73: 
74:   const grid = {
75:     startRow: rows.startRow,
76:     ...(rows.rowIndices ? { rowIndices: rows.rowIndices } : {}),
77:     rowOffsets: rows.rowOffsets,
78:     startCol: columns.startCol,
79:     ...(columns.colIndices ? { colIndices: columns.colIndices } : {}),
[Output truncated. Continue reading with offset: 80]
```

**shell** (completed)

```sh
git log --oneline -3; git log main --oneline -1 -- apps/web/src/components/files/office/sheet-frame.ts; git diff main...HEAD -- apps/web/src/components/files/office/sheet-frame.ts | head; sed -n 250,275p apps/web/src/components/files/office/sheet-frame.ts
```

Output:

```
387485bd3 Merge remote-tracking branch 'origin/main' into t3/resizable-xlsx-preview
2ab3491d7 feat(web): resize rows and columns in spreadsheet previews
a7779fc55 fix(web): a focused folder New thread button no longer draws over the hidden-thread count (#35499)
c8e8b58ee fix(web): improve Excel spreadsheet previews (#34429)

  return tiled(workbook, viewport, panes, grid, split + 1);
}

/** A viewport's display list, or undefined where the engine refuses it or cuts it short at its cell limit. */
function untruncated(workbook: WorkbookHandle, viewport: SheetViewport) {
  const list = attempt(() => workbook.displayList(viewport));

  return list?.truncated ? undefined : list;
}

/** Even spans of a side, the first holding the frozen panes whole; a seam inside them is dropped. */
function segments(size: number, panes: number, split: number) {
  const starts = Array.from({ length: split }, (_, part) =>
    Math.round((part * size) / split),
  ).filter((start, part) => part === 0 || (start >= panes + seamOverlap && start < size));

  return starts.map((start, part) => ({ start, end: starts[part + 1] ?? size }));
}

```

## Turn 4

Thinking:

```
I'm weighing the first candidate as a performance trade-off rather than an unbounded cost: the wider design is intentional, since the protocol already supports it, and the change actually cuts request count because frames already in cache aren't requested again, so I'm setting that one aside. Next I'm testing the second candidate, asking whether the prefetch-at-edge behavior is really a defect, since the frame request should only fire when the drawn position differs from the left position, and once the viewport passes the buffer edge the drawn position clamps and the display stalls.

I'm checking whether the old behavior was any better: before the change, every scroll requested a frame and the old bitmap was shifted, leaving blank areas where nothing was drawn. Now the content clamps and stalls at the buffer edge while the scrollbar keeps moving, so the question is whether that freeze is a real defect or just the latency cost of the design.

I'm turning to the fourth candidate, scrolling during a drag: the pointer is captured on the root, so a wheel event during the drag scrolls the root, and the resize guide is drawn at the grid offset recorded at pointerdown, which may no longer line up once the scroll happens.

I'm checking the resize-during-scroll case now: if the wheel scrolls the track mid-drag, the guide stays at its pointerdown screen position while the column shifts, so on release the width lands somewhere other than where the guide showed. Scrolling with the button held looks like an uncommon edge case, but the mechanism is real, so it's a genuine defect rather than an intentional trade-off.

I'm checking whether the guide really misleads: since its position is the original edge plus the pointer's travel, it ends up tracking the pointer on screen, so the visible mismatch is smaller than I first assumed. The scroll still moves the track, so the final width can differ from where the guide sat, which keeps this a minor, real issue rather than a clear defect.

I'm now settling on the mismatch: the guide tracks the pointer, but the column's edge after the resize lands at the moved track start plus the size, so it ends up off from where the guide showed. That makes it a real defect for the scroll-during-drag case, even if it's a minor one.


```

I checked all five candidates against the code. Two confirmed defects came out of it: candidates 1 and 3 describe the same scroll-back bug, and candidate 4 is a separate resize-drag bug. I refuted candidates 0 and 2.

- **Candidates 1 and 3: confirmed, same defect.** A frame request is now sent only when `needsFrame` is true. Scrolling back into the cached area after a distant request has gone out sends nothing new, so the distant request is never replaced. When its reply lands, it replaces the cache that was still correct. The sheet then shows the edge of the distant frame until another frame arrives, and clicks in that window hit the wrong cells. Before this PR, every scroll sent a new request, so the newer request replaced the older one.
- **Candidate 4: confirmed.** The dashed guide and the new size both come from pointer travel since pointerdown, measured in screen coordinates. If the sheet scrolls during the drag (wheel, arrow keys, or a newly arrived frame), the track moves but the guide and the size don't account for it. On release, the track's new edge doesn't land where the guide was.
- **Candidate 0: refuted.** It is a performance concern, and the cost is bounded: the extra margin is at most 128px wide and 256px tall. The fallback when the larger request is too big was already in `drawFrame`. Requests that stay inside the cache are now skipped altogether.
- **Candidate 2: refuted.** Re-requesting only after the cache runs out is the intended design. The unit test "keeps a viewport at ($x, $y) inside the cached bitmap" checks the clamping. Requesting a new frame before reaching the edge would be an improvement, not a fix.

```json
{"verdicts": [{"candidate": 0, "verdict": "refuted", "same_as": null, "reason": "Performance concern with a bounded cost: the margin is capped at Math.min(128, w/4) x Math.min(256, h/3), and drawFrame's fallback to the exact viewport after `const around = wider && untruncated(workbook, wider)` already existed. Requests that stay inside the cache are now skipped, so nothing here is unbounded or blocks a hot path."}, {"candidate": 1, "verdict": "confirmed", "file": "apps/web/src/components/files/office/Spreadsheet.tsx", "line": 273, "title": "A frame requested before scrolling back into the cache replaces the correct cache when it arrives", "body": "Trigger: scroll past the buffered frame so that drawn.x !== left, which sends a frame request for the distant viewport. Then scroll back inside the current painted.frame.viewport before the worker replies. Now drawn equals (left, top) and needsFrame is false, so `if (needsFrame && key !== requested)` sends nothing, and the 'frame' key never replaces the outstanding call. When it resolves, `order < received` is false, so `painted = { request: input, frame: reply }` swaps in the distant bitmap. On the next paint, `drawn = cachedViewport(painted.frame.viewport, viewport)` clamps to the edge of the distant frame. Cells, headers and hit testing show the wrong area and no longer match the scrollbar until another frame arrives. Before this PR, every change of the scroll key sent a new request, so the newer request replaced the older one.", "reason": "needsFrame suppresses the newer request that used to replace the stale one, so a stale reply overwrites a still-valid cache"}, {"candidate": 2, "verdict": "refuted", "same_as": null, "reason": "Re-requesting only after the cache runs out is the intended design. sheet-viewport.test.ts asserts the clamping ('keeps a viewport at ($x, $y) inside the cached bitmap'). Requesting a recentred frame before the edge would be a latency improvement, not a correctness fix."}, {"candidate": 3, "verdict": "confirmed", "same_as": 1, "reason": "Same defect as candidate 1: a stale distant frame replaces the valid cache after scrolling back"}, {"candidate": 4, "verdict": "confirmed", "file": "apps/web/src/components/files/office/Spreadsheet.tsx", "line": 336, "title": "Scrolling during a resize drag puts the guide and the applied size out of line with the track", "body": "Trigger: start a column-edge drag, then scroll the sheet horizontally with the wheel (wheel events still scroll root while the pointer is captured) or with arrow keys that call reveal(). The guide is drawn at `const edge = resizing.edge + resizing.next - resizing.size;`, where resizing.edge is the grid offset captured at pointerdown. The size comes from pointer travel: `resizing.size + point - resizing.start`, with start being clientX/clientY at pointerdown. After the scroll, the track's start has moved on screen but neither value accounts for it. On release, the track's new edge sits at a different screen position than the dashed guide showed, so the user gets a different width than the one they lined up.", "reason": "The guide and the size are fixed to screen coordinates from pointerdown and ignore scrolling during the drag"}]}
```
