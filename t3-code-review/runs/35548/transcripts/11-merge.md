# Session 11: merge

Model: anthropic/claude-opus-5-5 (high). Time: 0.5 min. Tokens: 8 input, 5857 cached, 3272 output.

## Prompt

````markdown
You prepare the final review of pull request #35548 in pingdotgg/t3code ("feat(web): resize rows and columns in spreadsheet previews"). Several verifiers each checked a few candidates and confirmed the findings below. Because they worked separately, one defect can appear more than once, and one finding can describe more than one defect.

# Repository

The working directory is pingdotgg/t3code at commit 387485bd33a8dbeb548a9225569c59fa680f40a7, the head of this pull request. The branch `main` is at a7779fc558e0f567384a05fb589b02cc520630d5. The changes under review are `git diff main...HEAD`, shown under "Diff" below. You can read any file and use `rg`. Do not edit files.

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

# Confirmed findings

[0] apps/web/src/components/files/office/Spreadsheet.tsx:273 A frame requested before scrolling back into the cache replaces the correct cache when it arrives
Trigger: scroll past the buffered frame so that drawn.x !== left, which sends a frame request for the distant viewport. Then scroll back inside the current painted.frame.viewport before the worker replies. Now drawn equals (left, top) and needsFrame is false, so `if (needsFrame && key !== requested)` sends nothing, and the 'frame' key never replaces the outstanding call. When it resolves, `order < received` is false, so `painted = { request: input, frame: reply }` swaps in the distant bitmap. On the next paint, `drawn = cachedViewport(painted.frame.viewport, viewport)` clamps to the edge of the distant frame. Cells, headers and hit testing show the wrong area and no longer match the scrollbar until another frame arrives. Before this PR, every change of the scroll key sent a new request, so the newer request replaced the older one.

[1] apps/web/src/components/files/office/Spreadsheet.tsx:336 Scrolling during a resize drag puts the guide and the applied size out of line with the track
Trigger: start a column-edge drag, then scroll the sheet horizontally with the wheel (wheel events still scroll root while the pointer is captured) or with arrow keys that call reveal(). The guide is drawn at `const edge = resizing.edge + resizing.next - resizing.size;`, where resizing.edge is the grid offset captured at pointerdown. The size comes from pointer travel: `resizing.size + point - resizing.start`, with start being clientX/clientY at pointerdown. After the scroll, the track's start has moved on screen but neither value accounts for it. On release, the track's new edge sits at a different screen position than the dashed guide showed, so the user gets a different width than the one they lined up.

[2] apps/web/src/components/files/office/Spreadsheet.tsx:452 Resizing a track partly behind a frozen pane uses only its visible size
Frames are now requested with `wider: bufferedViewport(viewport)`, so their position differs from `drawn` and `shiftGrid` is called with a non-zero shift. For frozen panes, shiftGrid clamps the moved offsets with `Math.max(edge, offset + by)`, so a track that starts behind the pane has its leading offset clamped to the pane edge. resizeHit then measures `const size = edge - offsets[i - 1]!;`, which is only the visible part. Example: freeze column A (64px), column B is 100px, scroll right by 50. B's shifted offsets are [64, 114], so size is 50. Dragging B's right edge 5px to the right sends resize with size 55, and B shrinks from 100 to 55 instead of growing to 105. Rows below a frozen pane behave the same way.

[3] apps/web/src/components/files/office/Spreadsheet.tsx:502 Touching the boundary of a track narrower than 16px enlarges it to 16px
For a track whose grid size is below 16px (e.g. a row with ht=10 -> ~13px, or a 2-character spacer column), resizeHit captures size ≈13. On any pointermove, `resizing.next = Math.round(Math.max(minimumTrackSize, Math.min(maximumTrackSize[resizing.axis], resizing.size + point - resizing.start)))` yields at least 16 even when the pointer has net zero movement. On pointerup `track.next === track.size` is false, so `engine.call("resize", …size: 16)` is sent and the track grows although the user did not drag it bigger. The fix is to let the clamp go down to the track's current size, e.g. Math.min(minimumTrackSize, size).

[4] apps/web/src/components/files/office/Spreadsheet.tsx:528 Any pointer jitter on a boundary sends a resize because fractional size is compared to a rounded size
track.size is `edge - offsets[i - 1]` from the engine grid, which is fractional (Excel's default width of 8.43 characters is 8.43*7+5 ≈ 64.01px). pointerMove sets `resizing.next = Math.round(...)`, an integer, so after any pointermove (even one returning to the start) next = 64 while size = 64.01. The guard `if (track.next === track.size) return;` then fails, so a resize call runs, sets resizingPending, which blocks other clicks, shows 'Resizing preview...', and narrows the column from 64.01 to 64px. Fix: compare against Math.round(size), or skip the call when the pointer's net movement is zero.

[5] apps/web/src/components/files/office/Spreadsheet.tsx:531 Slow resize on huge workbooks could hit the RPC 30s timeout and kill the worker
worker-rpc's call() arms `setTimeout(() => fail(new WorkerClosedError({ message: "This document took too long to preview..." })), 30_000)`, and fail() terminates the worker. The new `resize` call has no special handling, so if `workbook.applyOps([setColWidth])` takes over 30s on a very large sheet, the entire preview dies instead of showing 'could not be resized'. Whether applyOps reaches 30s depends on engine performance that can't be determined from the code. Timing a resize on a workbook with millions of cells would confirm it.

[6] apps/web/src/components/files/office/Spreadsheet.tsx:549 Resize lock is released before the post-resize frame arrives, so a second drag uses stale grid geometry
After `engine.call("resize")` resolves, the handler sets `requested = ""` and calls `schedule()`, which only sends a new `frame` request. `painted` and `grid` keep the pre-resize frame until the reply arrives. Meanwhile `.finally(() => { resizingPending = false; })` releases the guard right away. Those are the only guards, in `pointerDown` (`if (event.button !== 0 || resizingPending) return;`) and `resizeHit` (`if (!grid || resizingPending) return;`). A pointerdown on a header boundary in that window makes `resizeHit` compute `size: edge - offsets[i - 1]` and `edge` from the old grid. On pointerup it sends `size: track.next`, which is `resizing.size + point - resizing.start`. Example: a column widened from 100 to 200 and then dragged 10px at its still-drawn old edge is saved as 110, overwriting the first resize. The "Resizing preview..." notice is also still showing, because it is only cleared by the frame reply's `setNotice("")`.

[7] apps/web/src/components/files/office/Spreadsheet.tsx:702 touch-none on the full-viewport canvas disables native touch scrolling of the spreadsheet
The PR changes the canvas to `<canvas ref={canvas} className="absolute left-0 top-0 block touch-none" />`. The canvas is sticky and sized to the scroller's client area, so nearly every touch starts on it. With `touch-action: none` on that element, the browser does no native panning. Before this PR, a swipe on the grid scrolled the overflow container: the browser fired pointercancel and panned. Now the swipe goes to `pointerDown` → `root.setPointerCapture` → a drag selection, and the sheet does not scroll. Users on touch-screen web or desktop can no longer swipe through the preview, even away from resize handles.

[8] apps/web/src/components/files/office/Spreadsheet.tsx:702 touch-action: none on the viewport-sized canvas disables touch scrolling of the spreadsheet
The canvas is sized to the full visible area of the scroller (paint sets target.style.width/height from root.clientWidth/clientHeight) and receives pointer events. The PR adds `<canvas ref={canvas} className="absolute left-0 top-0 block touch-none" />`, so the browser no longer pans the overflow-auto scroller when a touch gesture starts on the canvas. Nothing in the office components scrolls by touch or wheel itself. Trigger: on a touchscreen browser or touch-enabled desktop, swipe anywhere on the sheet. Wrong result: the preview does not scroll. Before this PR it did.

[9] apps/web/src/components/files/office/spreadsheet.worker.ts:97 Preview resize runs a recalculating workbook edit, so volatile formula values change
resize calls `opened.info = opened.workbook.applyOps([operation]).sheetInfo;`, which runs a full edit transaction. The library's EditResult docs say `changed` lists "the dependents the recalc pass recomputed". The engine also has a nowSerial/randSeed calculation context, which the worker never supplies, and a recalculated_since_open state. That suggests the file's stored values are shown until the first edit. Trigger: open an xlsx with RAND()/NOW() cells and drag a column or row border. Wrong result: those cells show new values in a read-only preview, unrelated to the resize. Before this PR the preview never edited the workbook. The engine is compiled WebAssembly, so this rests on its docs and type definitions plus the reviewer's Node run.

# Task

Produce the review with exactly one finding per distinct defect. A defect is one root cause: one code change fixes it. The author reads every finding, so the same root cause must not appear twice.

- Findings with the same root cause become one finding, even when they describe different triggers, symptoms, files or lines. Read the code to decide: when one change fixes both, merge them. Keep the location where the fix belongs, and list each symptom and the other locations in the body.
- A finding that describes several defects with different fixes becomes one finding per defect.
- Keep every defect. Do not drop a finding because it looks minor or because you doubt it; the verifiers already decided that. Do not add defects that are not in the list.

# Rules

1. The evaluation is frozen at 2026-11-12T13:04:52-06:00. Do not read the review comments, discussion or later commits of pull request #35548. Do not use content created after 2026-11-12T13:04:52-06:00.
2. Your full trace is published.

# Output

End your answer with one JSON code block, and nothing after it. List in `sources` the indexes of the confirmed findings each one comes from; every index appears at least once:

```json
{"findings": [{"file": "path", "line": 123, "title": "one line", "body": "the trigger, the wrong result, and the quoted line", "sources": [0, 3]}]}
```

````

## Turn 1

Thinking:

```
I'm checking whether two duplicate issues share one root cause: both come from the guard comparing the next size against the current one after clamping and rounding. One candidate fix, skipping the call when the pointer's net movement is zero, only partly covers them, since a track with zero net movement can still grow from the minimum clamp.

Fix 3 needs a clamp change in the track logic and also a worker change, since the worker rejects sizes under 16 anyway, so I'll keep it separate from fix 4, which is just comparing the rounded size.


```

I found 9 distinct defects in the 10 confirmed findings. Findings 7 and 8 describe the same problem: the `touch-none` class on the canvas. Removing that class fixes both, so I merged them.

I kept 3 and 4 apart even though both send a resize when the user didn't really change the track. They come from different expressions and need different fixes:
- **3:** the `minimumTrackSize` floor makes tracks narrower than 16px grow. The fix is to let the floor go down to the track's current size, and the worker would also need to accept those sizes.
- **4:** an integer is compared with a fractional size. The fix is to compare against the rounded size, or to skip the call when the pointer's net movement is zero.

Findings 0 (a stale frame replacing the correct cache) and 6 (the resize lock released too early) are both about frame timing. They are different paths with different fixes, so they stay separate. So do 1 (scrolling during a drag) and 2 (frozen-pane clamping).

I took the line numbers from the verifiers' findings and didn't re-check them against the files.

```json
{"findings": [
{"file": "apps/web/src/components/files/office/Spreadsheet.tsx", "line": 273, "title": "An outstanding frame request for a distant viewport replaces the correct cache after scrolling back", "body": "Scroll past the buffered frame so that drawn.x !== left. That sends a frame request for the distant viewport. Then scroll back inside painted.frame.viewport before the worker replies. Now needsFrame is false, so `if (needsFrame && key !== requested)` sends nothing and the outstanding call is never superseded. When it resolves, `order < received` is false, so `painted = { request: input, frame: reply }` swaps in the distant bitmap. `drawn = cachedViewport(painted.frame.viewport, viewport)` then clamps to that frame's edge. Cells, headers and hit testing show the wrong area and no longer match the scrollbar until another frame arrives. Before this PR, every change of the scroll key sent a new request, so the newer request replaced the older one.", "sources": [0]},
{"file": "apps/web/src/components/files/office/Spreadsheet.tsx", "line": 336, "title": "Scrolling during a resize drag puts the guide and the applied size out of line with the track", "body": "Start a column-edge drag, then scroll with the wheel (root still scrolls while the pointer is captured) or with arrow keys that call reveal(). The guide is drawn at `const edge = resizing.edge + resizing.next - resizing.size;`, where `edge` was captured at pointerdown. The size comes from pointer travel: `resizing.size + point - resizing.start`. Neither value accounts for the scroll offset that changed in between. On release, the track's new edge sits somewhere other than where the dashed guide showed, so the user gets a different size than the one they lined up.", "sources": [1]},
{"file": "apps/web/src/components/files/office/Spreadsheet.tsx", "line": 452, "title": "Resizing a track partly behind a frozen pane uses only its visible size", "body": "Frames are now requested with `wider: bufferedViewport(viewport)`, so shiftGrid gets a non-zero shift. It clamps frozen-pane offsets with `Math.max(edge, offset + by)`. For a track that starts behind the pane, resizeHit's `const size = edge - offsets[i - 1]!;` measures only the visible part. Example: freeze column A (64px), column B is 100px, scroll right by 50. B's size is computed as 50. Dragging its right edge 5px right sends size 55, so B shrinks from 100 to 55 instead of growing to 105. Rows below a frozen pane behave the same way.", "sources": [2]},
{"file": "apps/web/src/components/files/office/Spreadsheet.tsx", "line": 502, "title": "Touching the boundary of a track narrower than 16px enlarges it to 16px", "body": "For a track whose grid size is below 16px (e.g. a row with ht=10, about 13px), any pointermove computes `resizing.next = Math.round(Math.max(minimumTrackSize, Math.min(maximumTrackSize[resizing.axis], resizing.size + point - resizing.start)))`. That is at least 16 even with zero net movement. On pointerup, `track.next === track.size` is false, so resize is sent with size 16 and the track grows although the user did not drag it bigger. Let the floor go down to the track's current size (e.g. Math.min(minimumTrackSize, size)).", "sources": [3]},
{"file": "apps/web/src/components/files/office/Spreadsheet.tsx", "line": 528, "title": "Any pointer jitter on a boundary sends a resize because a fractional size is compared to a rounded one", "body": "track.size comes from the engine grid and is fractional (the default column is 8.43*7+5, about 64.01px). pointerMove sets an integer `resizing.next = Math.round(...)`, so after any pointermove, even one back to the start, `if (track.next === track.size) return;` fails. A resize call then runs: it sets resizingPending (which blocks clicks), shows 'Resizing preview...', and changes the column from 64.01 to 64px. Compare against Math.round(size), or skip the call when the pointer's net movement is zero.", "sources": [4]},
{"file": "apps/web/src/components/files/office/Spreadsheet.tsx", "line": 531, "title": "A slow resize on a huge workbook could hit the 30s RPC timeout and kill the preview worker", "body": "worker-rpc's call() arms a 30_000ms timeout that fails with WorkerClosedError ('This document took too long to preview...'), and fail() terminates the worker. The new `engine.call(\"resize\", ...)` has no special handling. If `workbook.applyOps([setColWidth])` takes longer than 30s on a very large sheet, the whole preview dies instead of showing 'This row or column could not be resized.'", "sources": [5]},
{"file": "apps/web/src/components/files/office/Spreadsheet.tsx", "line": 549, "title": "The resize lock is released before the post-resize frame arrives, so a second drag uses stale grid geometry", "body": "After resize resolves, the handler sets `requested = \"\"` and calls schedule(), but `painted` and `grid` keep the pre-resize frame until the reply arrives. Meanwhile `.finally(() => { resizingPending = false; })` releases the only guards in pointerDown and resizeHit. A pointerdown on a boundary in that window computes `size` and `edge` from the old grid. Example: a column widened from 100 to 200, then dragged 10px at its still-drawn old edge, is saved as 110, overwriting the first resize. 'Resizing preview...' also stays visible, because only the frame reply clears it.", "sources": [6]},
{"file": "apps/web/src/components/files/office/Spreadsheet.tsx", "line": 702, "title": "touch-none on the viewport-sized canvas disables native touch scrolling of the spreadsheet", "body": "The canvas is sticky and sized to the scroller's client area, so nearly every touch starts on it. `<canvas ref={canvas} className=\"absolute left-0 top-0 block touch-none\" />` sets touch-action: none, so the browser no longer pans the overflow container. A swipe now goes to pointerDown -> root.setPointerCapture -> a drag selection instead of scrolling. Nothing in the office components scrolls by touch itself. On touch-screen web or desktop, swiping anywhere on the sheet, even away from resize handles, no longer scrolls the preview. Before this PR it did.", "sources": [7, 8]},
{"file": "apps/web/src/components/files/office/spreadsheet.worker.ts", "line": 97, "title": "A preview resize runs a recalculating workbook edit, so volatile formula values change", "body": "resize calls `opened.info = opened.workbook.applyOps([operation]).sheetInfo;`. That is a full edit transaction with a recalc pass, and the worker never supplies the nowSerial/randSeed context. Open an xlsx with RAND()/NOW() cells and drag a row or column border: those cells show new values in a read-only preview, unrelated to the resize. Before this PR the preview never edited the workbook.", "sources": [9]}
]}
```
