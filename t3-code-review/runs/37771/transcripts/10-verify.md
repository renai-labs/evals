# Session 10: verify

Model: anthropic/claude-opus-5-5 (high). Time: 0.6 min. Tokens: 12 input, 48793 cached, 1893 output.

## Prompt

````markdown
You verify candidate bugs that other reviewers found in pull request #37771 in pingdotgg/t3code ("feat(web): copy snapshots into another composer"). You get a few candidates, so check each one properly in the code before you decide.

# Repository

The working directory is pingdotgg/t3code at commit 020e9db18ec40aa74de664f32c1d58b580efe8f6, the head of this pull request. The branch `main` is at 959f422d457bc7c5845cb531996da7a398dd95a3. The changes under review are `git diff main...HEAD`, shown under "Diff" below. You can read any file and run read-only commands such as `rg`, `git` and `sed`. Do not write files and do not run tests: decide each candidate from the code. Other verifiers work in the same checkout at the same time.

# Diff

```diff
diff --git a/apps/mobile/src/lib/composerContextClipboard.test.ts b/apps/mobile/src/lib/composerContextClipboard.test.ts
index 77305cce84..41cdcf3078 100644
--- a/apps/mobile/src/lib/composerContextClipboard.test.ts
+++ b/apps/mobile/src/lib/composerContextClipboard.test.ts
@@ -73,6 +73,13 @@ const image = {
   mimeType: "image/png",
   sizeBytes: 7,
   attachmentId: "source-file",
+  source: {
+    kind: "snap-shot" as const,
+    capturedAt: "2026-01-01T00:00:00.000Z",
+    appName: "Finder",
+    windowTitle: "Downloads",
+    accessibleText: "Downloads",
+  },
 };
 const terminal = {
   version: 1 as const,
@@ -146,7 +153,11 @@ describe("mobile context clipboard imports", () => {
     const signal = { aborted: false } as AbortSignal;
     const result = await importComposerContextClipboard(clipboard, 0, signal);
     expect(result?.failures).toEqual([]);
-    expect(result?.attachments[0]).toMatchObject({ fileUri: "file:///owned.png", sizeBytes: 42 });
+    expect(result?.attachments[0]).toMatchObject({
+      fileUri: "file:///owned.png",
+      sizeBytes: 42,
+      source: image.source,
+    });
     expect(result?.context.records[0]).toMatchObject({
       contextId: "import-1",
       attachmentId: result?.attachments[0]?.id,
diff --git a/apps/mobile/src/lib/composerContextClipboard.ts b/apps/mobile/src/lib/composerContextClipboard.ts
index 8c5a31cdb7..e744a2cbbf 100644
--- a/apps/mobile/src/lib/composerContextClipboard.ts
+++ b/apps/mobile/src/lib/composerContextClipboard.ts
@@ -253,6 +253,11 @@ async function persistImportedAttachment(
     sizeBytes: new File(fileUri).size,
   };
   return record.kind === "image"
-    ? { ...common, type: "image", previewUri: fileUri }
+    ? {
+        ...common,
+        type: "image",
+        previewUri: fileUri,
+        ...(record.source ? { source: record.source } : {}),
+      }
     : { ...common, type: "file" };
 }
diff --git a/apps/web/src/components/chat/ChatComposer.tsx b/apps/web/src/components/chat/ChatComposer.tsx
index be3144efb4..a5eb2c1eaa 100644
--- a/apps/web/src/components/chat/ChatComposer.tsx
+++ b/apps/web/src/components/chat/ChatComposer.tsx
@@ -1,3 +1,4 @@
+import { copySnapshot } from "./copySnapshot";
 import { VoiceInputSetup } from "./VoiceInputSetup";
 import { useComposerTypingGuard } from "./useComposerTypingGuard";
 import { insertAttachmentReferencesForDraft } from "./composerAttachmentReferences";
@@ -148,6 +149,7 @@ import {
   type TerminalContextSelection,
 } from "../../lib/terminalContext";
 import {
+  formatComposerContextReference,
   threadContextRecord,
   toKindScopedComposerContextId,
 } from "@t3tools/shared/composerContextReferences";
@@ -717,7 +719,7 @@ export const ChatComposer = memo(function ChatComposer(props: ChatComposerProps)
     cwd: gitCwd ?? undefined,
     projectId: activeProjectId ?? undefined,
     expandImage: (imageId: string) => {
-      const preview = buildExpandedImagePreview(composerImages, imageId);
+      const preview = buildExpandedImagePreview(composerImages, imageId, copyComposerSnapshot);
       if (preview) onExpandImage(preview);
     },
     openFile: setPreviewFileId,
@@ -1334,7 +1336,11 @@ export const ChatComposer = memo(function ChatComposer(props: ChatComposerProps)
               : null);
           if (!record) return [];
           if (attachment.file) copiedFiles.set(record.attachmentId, attachment.file);
-          return [record];
+          return [
+            record.kind === "image" && attachment.type === "image" && attachment.source
+              ? { ...record, source: attachment.source }
+              : record,
+          ];
         }),
     ];
     if (records.length === 0) return null;
@@ -1346,6 +1352,18 @@ export const ChatComposer = memo(function ChatComposer(props: ChatComposerProps)
     if (fragment) rememberCopiedComposerAttachments(environmentId, copiedFiles);
     return fragment;
   };
+  const copyComposerSnapshot = async (imageId: string) => {
+    const image = composerImages.find((candidate) => candidate.id === imageId);
+    if (!image) throw new Error("Snapshot is no longer available.");
+    const contextId = toKindScopedComposerContextId("image", image.id);
+    const fragment = buildContextClipboardFragment([contextId]);
+    if (!fragment || !image.previewUrl) throw new Error("The snapshot is not ready to copy.");
+    await copySnapshot(
+      image.previewUrl,
+      formatComposerContextReference({ kind: "image", contextId, label: image.name }),
+      fragment,
+    );
+  };
   const buildContextClipboardFragmentStable = useStableCallback(buildContextClipboardFragment);
   const {
     loadThreadTranscript,
@@ -2416,6 +2434,7 @@ export const ChatComposer = memo(function ChatComposer(props: ChatComposerProps)
         allImages={composerImages}
         resolvedTheme={resolvedTheme}
         onExpandImage={onExpandImage}
+        onCopySnapshot={copyComposerSnapshot}
         onShowMore={expandMobileComposer}
       />
     ) : null;
@@ -3315,6 +3334,7 @@ export const ChatComposer = memo(function ChatComposer(props: ChatComposerProps)
         environmentId={environmentId}
         attachmentDraftTarget={attachmentDraftTarget}
         canOperateThread={canOperateThread}
+        onCopySnapshot={copyComposerSnapshot}
         onExpandImage={onExpandImage}
         onFileOpen={onFileOpen}
         onRemoveImage={removeComposerImage}
diff --git a/apps/web/src/components/chat/ComposerAttachmentStrip.tsx b/apps/web/src/components/chat/ComposerAttachmentStrip.tsx
index ca98b4d2f6..59115804e4 100644
--- a/apps/web/src/components/chat/ComposerAttachmentStrip.tsx
+++ b/apps/web/src/components/chat/ComposerAttachmentStrip.tsx
@@ -149,6 +149,7 @@ export function ComposerAttachmentMediaRow({
   attachmentDraftTarget,
   canOperateThread,
   onExpandImage,
+  onCopySnapshot,
   onFileOpen,
   onRemoveImage,
   onRemoveFile,
@@ -167,6 +168,7 @@ export function ComposerAttachmentMediaRow({
   readonly environmentId: EnvironmentId;
   readonly attachmentDraftTarget: ScopedThreadRef | DraftId;
   readonly canOperateThread: boolean;
+  readonly onCopySnapshot: (imageId: string) => Promise<void>;
   readonly onExpandImage: (preview: ExpandedImagePreview) => void;
   readonly onFileOpen: (attachment: ChatFileAttachment) => void;
   readonly onRemoveImage: (imageId: string) => void;
@@ -224,7 +226,7 @@ export function ComposerAttachmentMediaRow({
                   aria-label={`Preview ${image.name}`}
                   disabled={!ready}
                   onClick={() => {
-                    const preview = buildExpandedImagePreview(images, image.id);
+                    const preview = buildExpandedImagePreview(images, image.id, onCopySnapshot);
                     if (!preview) return;
                     onExpandImage(preview);
                   }}
@@ -254,6 +256,7 @@ export function ComposerAttachmentMediaRow({
               {source?.kind === "snap-shot" ? (
                 <SnapShotAttachmentDetails
                   source={source}
+                  onCopySnapshot={ready ? () => onCopySnapshot(ready.id) : undefined}
                   className={cn(
                     upload?.status === "uploading" && "bottom-4",
                     upload?.status === "failed" && "bottom-8",
@@ -586,11 +589,13 @@ export function ComposerRestingImagePreviews({
   allImages,
   resolvedTheme,
   onExpandImage,
+  onCopySnapshot,
   onShowMore,
 }: {
   readonly images: ReadonlyArray<ComposerImageAttachment>;
   readonly allImages: ReadonlyArray<ComposerImageAttachment>;
   readonly resolvedTheme: "light" | "dark";
+  readonly onCopySnapshot: (imageId: string) => Promise<void>;
   readonly onExpandImage: (preview: ExpandedImagePreview) => void;
   readonly onShowMore: () => void;
 }) {
@@ -606,7 +611,7 @@ export function ComposerRestingImagePreviews({
           aria-label={`Preview ${image.name}`}
           onPointerDown={(event) => event.preventDefault()}
           onClick={() => {
-            const preview = buildExpandedImagePreview(allImages, image.id);
+            const preview = buildExpandedImagePreview(allImages, image.id, onCopySnapshot);
             if (preview) onExpandImage(preview);
           }}
         >
diff --git a/apps/web/src/components/chat/ExpandedImageDialog.tsx b/apps/web/src/components/chat/ExpandedImageDialog.tsx
index 2d70c5f2ef..a539994d01 100644
--- a/apps/web/src/components/chat/ExpandedImageDialog.tsx
+++ b/apps/web/src/components/chat/ExpandedImageDialog.tsx
@@ -18,6 +18,7 @@ import { MediaVideoPlayer } from "../media/MediaVideoPlayer";
 import { isContextMenuOpen } from "../../contextMenuFallback";
 import {
   SnapShotAccessibilityData,
+  SnapShotCopyButton,
   SnapShotContentsButton,
   snapShotAccessibilityDetails,
 } from "./SnapShotAttachmentDetails";
@@ -277,6 +278,11 @@ export const ExpandedImageDialog = memo(function ExpandedImageDialog({
               ) : item.source ? (
                 <SnapShotContentsButton source={item.source} side="top" />
               ) : null}
+              {item.onCopySnapshot && (
+                <div className="-my-1.5">
+                  <SnapShotCopyButton onCopy={item.onCopySnapshot} />
+                </div>
+              )}
             </div>
           </div>
         </MediaActions>
diff --git a/apps/web/src/components/chat/ExpandedImagePreview.tsx b/apps/web/src/components/chat/ExpandedImagePreview.tsx
index 0eec6753f8..ddd2990000 100644
--- a/apps/web/src/components/chat/ExpandedImagePreview.tsx
+++ b/apps/web/src/components/chat/ExpandedImagePreview.tsx
@@ -27,6 +27,7 @@ export interface ExpandedImageItem {
   /** Revoke this owned object URL; other blob URLs belong to the timeline. */
   ownsSrc?: boolean;
   source?: SnapShotSource;
+  onCopySnapshot?: (() => Promise<void>) | undefined;
   autoPlay?: boolean;
   originalUrl?: string;
   srcFragment?: string;
@@ -162,6 +163,7 @@ export function attachVideoThumbnail(video: HTMLVideoElement, file: File): () =>
 export function buildExpandedImagePreview(
   images: ReadonlyArray<ChatImageAttachment | ComposerFileAttachment>,
   selectedImageId: string,
+  onCopySnapshot?: (id: string) => Promise<void>,
 ): ExpandedImagePreview | null {
   const selected = images.find((image) => image.id === selectedImageId);
   if (selected?.type === "file" && selected.file && isVideoAttachment(selected)) {
@@ -202,7 +204,12 @@ export function buildExpandedImagePreview(
       src: image.src,
       name: image.name,
       mimeType: image.mimeType,
-      ...(image.source?.kind === "snap-shot" ? { source: image.source } : {}),
+      ...(image.source?.kind === "snap-shot"
+        ? {
+            source: image.source,
+            onCopySnapshot: onCopySnapshot ? () => onCopySnapshot(image.id) : undefined,
+          }
+        : {}),
     })),
     index: selectedIndex,
   };
diff --git a/apps/web/src/components/chat/SnapShotAttachmentDetails.tsx b/apps/web/src/components/chat/SnapShotAttachmentDetails.tsx
index 07f16c8794..826b335469 100644
--- a/apps/web/src/components/chat/SnapShotAttachmentDetails.tsx
+++ b/apps/web/src/components/chat/SnapShotAttachmentDetails.tsx
@@ -1,6 +1,6 @@
 import type { SnapShotSource } from "@t3tools/contracts";
-import { ImageIcon, TextIcon } from "lucide-react";
-import { Suspense } from "react";
+import { CheckIcon, CopyIcon, ImageIcon, TextIcon } from "lucide-react";
+import { Suspense, useRef, useState } from "react";
 
 import { useRenderedAppearance } from "../../hooks/useTheme";
 import { cn } from "../../lib/utils";
@@ -8,6 +8,10 @@ import { RenderErrorBoundary } from "../RenderErrorBoundary";
 import { Button } from "../ui/button";
 import { Popover, PopoverPopup, PopoverTitle, PopoverTrigger } from "../ui/popover";
 import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
+import {
+  ANCHORED_COPY_TOAST_TIMEOUT_MS,
+  showAnchoredCopyErrorToast,
+} from "../ui/anchoredCopyToast";
 import { HighlightedTokens } from "./HighlightedTokens";
 
 export const SNAP_SHOT_ATTACHMENT_FRAME_CLASS =
@@ -71,14 +75,64 @@ function snapShotIncludesAccessibility(source: SnapShotSource): boolean {
   return Boolean(source.accessibility || source.accessibleText?.trim());
 }
 
+export function SnapShotCopyButton({
+  onCopy,
+  side = "top",
+}: {
+  onCopy: () => Promise<void>;
+  side?: "top" | "right" | "bottom" | "left";
+}) {
+  const ref = useRef<HTMLButtonElement>(null);
+  const [copied, setCopied] = useState(false);
+
+  return (
+    <Tooltip>
+      <TooltipTrigger
+        render={
+          <Button
+            ref={ref}
+            aria-label="Copy snapshot"
+            disabled={copied}
+            onClick={(event) => {
+              event.stopPropagation();
+              void onCopy().then(
+                () => {
+                  setCopied(true);
+                  setTimeout(() => setCopied(false), ANCHORED_COPY_TOAST_TIMEOUT_MS);
+                },
+                (error: unknown) =>
+                  showAnchoredCopyErrorToast(
+                    ref,
+                    error instanceof Error ? error : new Error(String(error)),
+                  ),
+              );
+            }}
+            size="xs"
+            variant="ghost-muted"
+          />
+        }
+      >
+        {copied ? (
+          <CheckIcon className="size-3 text-primary" aria-hidden="true" />
+        ) : (
+          <CopyIcon className="size-3" aria-hidden="true" />
+        )}
+      </TooltipTrigger>
+      <TooltipPopup side={side}>Copy snapshot</TooltipPopup>
+    </Tooltip>
+  );
+}
+
 export function SnapShotContentsButton({
   source,
   className,
   side = "top",
+  onCopySnapshot,
 }: {
   source: SnapShotSource;
   className?: string;
   side?: "top" | "right" | "bottom" | "left";
+  onCopySnapshot?: (() => Promise<void>) | undefined;
 }) {
   const includesAccessibility = snapShotIncludesAccessibility(source);
   const ContentsIcon = includesAccessibility ? TextIcon : ImageIcon;
@@ -111,7 +165,14 @@ export function SnapShotContentsButton({
       </Tooltip>
       <PopoverPopup side={side} align="center" width="md">
         <div className="max-h-[min(28rem,70vh)] space-y-2 overflow-y-auto">
-          <PopoverTitle>Accessibility data</PopoverTitle>
+          <div className="flex items-center justify-between gap-2">
+            <PopoverTitle>Accessibility data</PopoverTitle>
+            {onCopySnapshot && (
+              <div className="-my-1.5">
+                <SnapShotCopyButton onCopy={onCopySnapshot} side={side} />
+              </div>
+            )}
+          </div>
           {accessibilityDetails ? (
             <SnapShotAccessibilityData
               details={accessibilityDetails}
@@ -135,9 +196,11 @@ export function SnapShotContentsButton({
 
 export function SnapShotAttachmentDetails({
   source,
+  onCopySnapshot,
   className,
 }: {
   source: SnapShotSource;
+  onCopySnapshot?: (() => Promise<void>) | undefined;
   className?: string;
 }) {
   return (
@@ -157,7 +220,11 @@ export function SnapShotAttachmentDetails({
       <div className="min-w-0 flex-1">
         <div className="flex min-w-0 items-center gap-1.5 text-2xs font-medium leading-3.5 text-white">
           <span className="truncate">{source.appName}</span>
-          <SnapShotContentsButton source={source} className="pointer-events-auto" />
+          <SnapShotContentsButton
+            source={source}
+            className="pointer-events-auto"
+            onCopySnapshot={onCopySnapshot}
+          />
         </div>
         <div className="truncate text-3xs leading-3.5 text-white/70">
           {source.windowTitle || "Captured window"}
diff --git a/apps/web/src/components/chat/TimelineUserMessageRow.tsx b/apps/web/src/components/chat/TimelineUserMessageRow.tsx
index 163635a9b6..7cd57ed18c 100644
--- a/apps/web/src/components/chat/TimelineUserMessageRow.tsx
+++ b/apps/web/src/components/chat/TimelineUserMessageRow.tsx
@@ -1,3 +1,4 @@
+import { copySnapshot as copySnapshotToClipboard } from "./copySnapshot";
 import { InlineAudioPreview } from "../files/InlineAudioPreview";
 import { filePreviewKind } from "@t3tools/shared/filePreview";
 import {
@@ -597,6 +598,25 @@ function UserTimelineRow({ row }: { row: Extract<TimelineRow, { kind: "message"
         });
   const copyText =
     resolvedContext.text || mediaCopyRecords.map(formatComposerContextReference).join("\n");
+  const copySnapshot = async (id: string) => {
+    const image = userImages.find((candidate) => candidate.id === id);
+    const record = resolvedContext.records
+      .map(asKnownContextRecord)
+      .find((candidate) => candidate?.kind === "image" && candidate.attachmentId === id);
+    if (!image?.previewUrl || record?.kind !== "image")
+      throw new Error("Snapshot is no longer available.");
+    const fragment = encodeComposerContextFragment({
+      version: 1,
+      source: { environmentId: ctx.activeThreadEnvironmentId, messageId: row.message.id },
+      records: [{ ...record, ...(image.source ? { source: image.source } : {}) }],
+    });
+    if (!fragment) throw new Error("The snapshot is too large to copy.");
+    await copySnapshotToClipboard(
+      image.previewUrl,
+      formatComposerContextReference(record),
+      fragment,
+    );
+  };
   const onBodyCopyCapture = (event: React.ClipboardEvent<HTMLDivElement>) => {
     if (resolvedContext.records.length === 0 || !event.clipboardData) return;
     const selection = window.getSelection();
@@ -661,7 +681,7 @@ function UserTimelineRow({ row }: { row: Extract<TimelineRow, { kind: "message"
           annotationImage={annotationImage}
           attachment={attachment}
           onExpandImage={(image) => {
-            const preview = buildExpandedImagePreview(userImages, image.id);
+            const preview = buildExpandedImagePreview(userImages, image.id, copySnapshot);
             if (preview) onImageExpand(preview);
           }}
           onOpenFile={onFileOpen}
@@ -737,7 +757,7 @@ function UserTimelineRow({ row }: { row: Extract<TimelineRow, { kind: "message"
                 className="block h-full w-full cursor-zoom-in"
                 aria-label={`Preview ${image.name}`}
                 onClick={() => {
-                  const preview = buildExpandedImagePreview(regularImages, image.id);
+                  const preview = buildExpandedImagePreview(regularImages, image.id, copySnapshot);
                   if (!preview) return;
                   ctx.onImageExpand(preview);
                 }}
@@ -772,7 +792,10 @@ function UserTimelineRow({ row }: { row: Extract<TimelineRow, { kind: "message"
               </div>
             )}
             {image.previewUrl && image.source?.kind === "snap-shot" ? (
-              <SnapShotAttachmentDetails source={image.source} />
+              <SnapShotAttachmentDetails
+                source={image.source}
+                onCopySnapshot={() => copySnapshot(image.id)}
+              />
             ) : null}
           </div>
         ))}
diff --git a/apps/web/src/components/chat/copySnapshot.test.ts b/apps/web/src/components/chat/copySnapshot.test.ts
new file mode 100644
index 0000000000..9ac7080f7b
--- /dev/null
+++ b/apps/web/src/components/chat/copySnapshot.test.ts
@@ -0,0 +1,75 @@
+import { ComposerContextId, EnvironmentId } from "@t3tools/contracts";
+import {
+  COMPOSER_CONTEXT_CLIPBOARD_MIME,
+  decodeComposerContextClipboardHtml,
+  encodeComposerContextFragment,
+} from "@t3tools/shared/composerContextClipboard";
+import { expect, it } from "vite-plus/test";
+
+import { copySnapshot } from "./copySnapshot";
+
+it.each([false, true])(
+  "preserves image bytes and snapshot metadata, custom format rejected: %s",
+  async (rejectCustom) => {
+    class Item {
+      constructor(readonly data: Record<string, Blob | Promise<Blob>>) {}
+    }
+    let clipboard: Item | undefined;
+    const write = async ([item]: Item[]) => {
+      if (rejectCustom && item?.data[COMPOSER_CONTEXT_CLIPBOARD_MIME])
+        throw new Error("Unsupported format");
+      clipboard = item;
+      await Promise.all(Object.values(item!.data));
+    };
+    const originals = {
+      navigator: Object.getOwnPropertyDescriptor(globalThis, "navigator"),
+      ClipboardItem: Object.getOwnPropertyDescriptor(globalThis, "ClipboardItem"),
+    };
+    using _globals = {
+      [Symbol.dispose]() {
+        for (const key of ["navigator", "ClipboardItem"] as const) {
+          const descriptor = originals[key];
+          if (descriptor) Object.defineProperty(globalThis, key, descriptor);
+          else Reflect.deleteProperty(globalThis, key);
+        }
+      },
+    };
+    Object.defineProperty(globalThis, "navigator", {
+      configurable: true,
+      value: { clipboard: { write } },
+    });
+    Object.defineProperty(globalThis, "ClipboardItem", { configurable: true, value: Item });
+    const fragment = encodeComposerContextFragment({
+      version: 1,
+      source: { environmentId: EnvironmentId.make("snapshot-source") },
+      records: [
+        {
+          version: 1,
+          kind: "image",
+          contextId: ComposerContextId.make("image_snapshot"),
+          label: "Snapshot",
+          attachmentId: "snapshot",
+          name: "snapshot.png",
+          mimeType: "image/png",
+          sizeBytes: 3,
+          source: {
+            kind: "snap-shot",
+            capturedAt: "2026-01-01T00:00:00.000Z",
+            appName: "Finder",
+            windowTitle: "Downloads",
+            accessibleText: "Downloads",
+          },
+        },
+      ],
+    })!;
+    const image = "data:image/png;base64,AQID";
+    await copySnapshot(image, "Snapshot", fragment);
+    const png = await clipboard!.data["image/png"]!;
+    expect(png.type).toBe("image/png");
+    expect([...new Uint8Array(await png.arrayBuffer())]).toEqual([1, 2, 3]);
+    expect(
+      decodeComposerContextClipboardHtml(await (await clipboard!.data["text/html"]!).text()),
+    ).toEqual(JSON.parse(fragment));
+    expect(await (await clipboard!.data["text/plain"]!).text()).toBe("Snapshot");
+  },
+);
diff --git a/apps/web/src/components/chat/copySnapshot.ts b/apps/web/src/components/chat/copySnapshot.ts
new file mode 100644
index 0000000000..118121e753
--- /dev/null
+++ b/apps/web/src/components/chat/copySnapshot.ts
@@ -0,0 +1,33 @@
+import {
+  COMPOSER_CONTEXT_CLIPBOARD_MIME,
+  encodeComposerContextClipboardHtml,
+} from "@t3tools/shared/composerContextClipboard";
+
+import { readMediaPng } from "../media/mediaContent";
+
+export async function copySnapshot(src: string, text: string, fragment: string): Promise<void> {
+  if (!navigator.clipboard?.write || typeof ClipboardItem === "undefined") {
+    throw new Error("Snapshot copying requires a secure browser connection.");
+  }
+  const formats = {
+    "image/png": readMediaPng(src),
+    "text/plain": new Blob([text], { type: "text/plain" }),
+    "text/html": new Blob([encodeComposerContextClipboardHtml(text, fragment)], {
+      type: "text/html",
+    }),
+  };
+  // Start writing within the click gesture, before the image fetch or decode completes.
+  try {
+    await navigator.clipboard.write([
+      new ClipboardItem({
+        ...formats,
+        [COMPOSER_CONTEXT_CLIPBOARD_MIME]: new Blob([fragment], {
+          type: COMPOSER_CONTEXT_CLIPBOARD_MIME,
+        }),
+      }),
+    ]);
+  } catch {
+    // HTML carries the same snapshot metadata when custom clipboard formats are unsupported.
+    await navigator.clipboard.write([new ClipboardItem(formats)]);
+  }
+}
diff --git a/apps/web/src/components/chat/useComposerContextImport.browser.test.tsx b/apps/web/src/components/chat/useComposerContextImport.browser.test.tsx
index e2bf9676b8..d48e965895 100644
--- a/apps/web/src/components/chat/useComposerContextImport.browser.test.tsx
+++ b/apps/web/src/components/chat/useComposerContextImport.browser.test.tsx
@@ -48,6 +48,7 @@ function deferred<T>() {
 it.each([
   { kind: "file", edit: "delete" },
   { kind: "image", edit: "delete" },
+  { kind: "image", edit: "retain" },
   { kind: "file", edit: "undo" },
   { kind: "file", edit: "retain" },
   { kind: "file", edit: "switch" },
@@ -124,7 +125,17 @@ it.each([
   const attachment = (
     kind === "file"
       ? { ...attachmentFields, kind: "file" as const }
-      : { ...attachmentFields, kind: "image" as const }
+      : {
+          ...attachmentFields,
+          kind: "image" as const,
+          source: {
+            kind: "snap-shot" as const,
+            appName: "Finder",
+            windowTitle: "Downloads",
+            capturedAt: "2026-01-01T00:00:00.000Z",
+            accessibleText: "Downloads",
+          },
+        }
   ) satisfies ComposerContextRecord;
   const annotation = {
     version: 1,
@@ -182,6 +193,10 @@ it.each([
   const draft = store.getComposerDraft(target)!;
   expect(draft.prompt).toBe(promptRef.current);
   const attachments = kind === "file" ? draft.files : draft.images;
+  if (kind === "image" && edit === "retain")
+    expect(draft.images[0]?.source).toEqual(
+      attachment.kind === "image" ? attachment.source : undefined,
+    );
   expect(attachments.map((file) => file.name)).toEqual(
     edit === "undo" ||
       edit === "retain" ||
diff --git a/apps/web/src/components/chat/useComposerContextImport.ts b/apps/web/src/components/chat/useComposerContextImport.ts
index 0cc66d6a71..265278faec 100644
--- a/apps/web/src/components/chat/useComposerContextImport.ts
+++ b/apps/web/src/components/chat/useComposerContextImport.ts
@@ -246,6 +246,7 @@ export function useComposerContextImport(input: {
             sizeBytes: file.size,
             previewUrl: URL.createObjectURL(file),
             file,
+            ...(record.source ? { source: record.source } : {}),
           },
         ],
         {
diff --git a/packages/contracts/src/composerContext.ts b/packages/contracts/src/composerContext.ts
index 982202b05b..9884284b3f 100644
--- a/packages/contracts/src/composerContext.ts
+++ b/packages/contracts/src/composerContext.ts
@@ -1,5 +1,7 @@
 import * as Schema from "effect/Schema";
 
+import { SnapShotSource } from "./chatAttachment.ts";
+
 import { AssistantCitation } from "./assistantCitations.ts";
 import {
   EnvironmentId,
@@ -99,6 +101,7 @@ export const ImageContextRecord = Schema.Struct({
   ...recordBase,
   kind: Schema.Literal("image"),
   ...attachmentBinding,
+  source: Schema.optional(SnapShotSource),
 });
 export type ImageContextRecord = typeof ImageContextRecord.Type;
 
```

# Candidates

[20] packages/contracts/src/composerContext.ts:104 Snapshot metadata validation now drops the whole image record
Before this change, an extra `source` on an image record was ignored. Now `source` is decoded with the strict SnapShotSource schema: a literal kind of 'snap-shot', length caps, a node-count and size limit on the accessibility tree, and a PNG data-URL pattern for the icon. A fragment or message.context record whose source fails any check, such as one from a newer client with a different source kind or a larger accessibility payload, no longer decodes as an ImageContextRecord. It becomes an unknown record, so the whole image is dropped on paste and its chip in sent messages becomes unknown, instead of losing only the metadata. Making source forward-compatible, for example optional when it fails to decode, would avoid losing the attachment.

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

1. The evaluation is frozen at 2026-11-16T14:51:49-06:00. Do not read the review comments, discussion or later commits of pull request #37771. Do not use content created after 2026-11-16T14:51:49-06:00.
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
I want to check how the records get decoded, and whether a failed ImageContextRecord falls through to the unknown-record handler. I'll open composerContext.ts to see.


```

**read** (completed)

```json
{
  "path": "packages/contracts/src/composerContext.ts"
}
```

Output:

```
Read file packages/contracts/src/composerContext.ts, lines 1-336
1: import * as Schema from "effect/Schema";
2: 
3: import { SnapShotSource } from "./chatAttachment.ts";
4: 
5: import { AssistantCitation } from "./assistantCitations.ts";
6: import {
7:   EnvironmentId,
8:   ForwardCompatibleArray,
9:   GuestMessageId,
10:   GuestShareId,
11:   NonNegativeInt,
12:   PositiveInt,
13:   ThreadId,
14:   TrimmedNonEmptyString,
15:   TurnItemId,
16: } from "./baseSchemas.ts";
17: import { GUEST_MESSAGE_MAX_LENGTH, GUEST_NAME_MAX_LENGTH } from "./guestShare.ts";
18: 
19: /** Image and file records reference `ChatAttachment` ids, never bytes. */
20: 
21: export const COMPOSER_CONTEXT_KINDS = [
22:   "image",
23:   "file",
24:   "terminal",
25:   "element",
26:   "preview-annotation",
27:   "review-comment",
28:   "mention",
29:   "skill",
30:   "thread",
31:   "environment",
32:   "response",
33: ] as const;
34: export type KnownComposerContextKind = (typeof COMPOSER_CONTEXT_KINDS)[number];
35: 
36: const CONTEXT_ID_MAX_CHARS = 128;
37: const CONTEXT_ID_PATTERN = /^[a-z0-9_-]+$/i;
38: const CONTEXT_KIND_PATTERN = /^[a-z][a-z0-9-]{0,39}$/;
39: const KNOWN_KIND_PATTERN = new RegExp(`^(?!(?:${COMPOSER_CONTEXT_KINDS.join("|")})$)`);
40: 
41: export const COMPOSER_CONTEXT_LABEL_MAX_CHARS = 200;
42: export const COMPOSER_CONTEXT_TERMINAL_TEXT_MAX_CHARS = 64_000;
43: const COMPOSER_CONTEXT_ELEMENT_HTML_MAX_CHARS = 8_000;
44: const COMPOSER_CONTEXT_ELEMENT_STYLES_MAX_CHARS = 8_000;
45: export const COMPOSER_CONTEXT_REVIEW_TEXT_MAX_CHARS = 16_000;
46: export const COMPOSER_CONTEXT_REVIEW_DIFF_MAX_CHARS = 32_000;
47: export const COMPOSER_CONTEXT_PREVIEW_COMMENT_MAX_CHARS = 8_000;
48: 
49: export const ComposerContextId = TrimmedNonEmptyString.check(
50:   Schema.isMaxLength(CONTEXT_ID_MAX_CHARS),
51:   Schema.isPattern(CONTEXT_ID_PATTERN),
52: ).pipe(Schema.brand("ComposerContextId"));
53: export type ComposerContextId = typeof ComposerContextId.Type;
54: 
55: export const ComposerContextReferenceId = TrimmedNonEmptyString.check(
56:   Schema.isMaxLength(CONTEXT_ID_MAX_CHARS),
57:   Schema.isPattern(CONTEXT_ID_PATTERN),
58: ).pipe(Schema.brand("ComposerContextReferenceId"));
59: export type ComposerContextReferenceId = typeof ComposerContextReferenceId.Type;
60: 
61: export const ComposerContextKind = TrimmedNonEmptyString.check(
62:   Schema.isPattern(CONTEXT_KIND_PATTERN),
63: );
64: export type ComposerContextKind = typeof ComposerContextKind.Type;
65: 
66: // Duplicates the private ChatAttachmentId rules to avoid an orchestration.ts import cycle.
67: const ContextAttachmentId = TrimmedNonEmptyString.check(
68:   Schema.isMaxLength(CONTEXT_ID_MAX_CHARS),
69:   Schema.isPattern(CONTEXT_ID_PATTERN),
70: );
71: const ContextLabel = Schema.String.check(Schema.isMaxLength(COMPOSER_CONTEXT_LABEL_MAX_CHARS));
72: const BoundedString = (max: number) => Schema.String.check(Schema.isMaxLength(max));
73: const ShortString = BoundedString(2_048);
74: const NullableShortString = Schema.NullOr(ShortString);
75: 
76: export const PullRequestContextMetadata = Schema.Struct({
77:   number: PositiveInt,
78:   title: ShortString,
79:   url: ShortString,
80:   headBranch: ShortString,
81:   baseBranch: ShortString,
82:   state: Schema.Literals(["open", "closed", "merged"]),
83:   isDraft: Schema.Boolean,
84: });
85: export type PullRequestContextMetadata = typeof PullRequestContextMetadata.Type;
86: 
87: const recordBase = {
88:   version: Schema.Literal(1),
89:   contextId: ComposerContextId,
90:   label: ContextLabel,
91: } as const;
92: 
93: const attachmentBinding = {
94:   attachmentId: ContextAttachmentId,
95:   name: TrimmedNonEmptyString.check(Schema.isMaxLength(255)),
96:   mimeType: TrimmedNonEmptyString.check(Schema.isMaxLength(100)),
97:   sizeBytes: NonNegativeInt,
98: } as const;
99: 
100: export const ImageContextRecord = Schema.Struct({
101:   ...recordBase,
102:   kind: Schema.Literal("image"),
103:   ...attachmentBinding,
104:   source: Schem
… (10003 more characters in traces.json.gz)
```

**grep** (completed)

```json
{
  "pattern": "export const SnapShotSource|SnapShotAccessibility|SNAP_SHOT",
  "path": "packages/contracts/src/chatAttachment.ts"
}
```

Output:

```
Found 27 matches
/work/packages/contracts/src/chatAttachment.ts:
  Line 40: export const SNAP_SHOT_ACCESSIBLE_TEXT_MAX_CHARS = 32_000;

  Line 41: export const SNAP_SHOT_ACCESSIBILITY_MAX_NODES = 10_000;

  Line 42: export const SNAP_SHOT_ACCESSIBILITY_MAX_SERIALIZED_CHARS = 32_000;

  Line 44: const SnapShotAccessibilityBounds = Schema.Struct({

  Line 51: const SnapShotAccessibilityState = Schema.Struct({

  Line 63: export interface SnapShotAccessibilityNode {

  Line 68:   readonly bounds: typeof SnapShotAccessibilityBounds.Type | null;

  Line 69:   readonly state?: typeof SnapShotAccessibilityState.Type;

  Line 71:   readonly children: Array<SnapShotAccessibilityNode>;

  Line 74: export const SnapShotAccessibilityNode: Schema.Codec<SnapShotAccessibilityNode> = Schema.Struct({

  Line 79:   bounds: Schema.NullOr(SnapShotAccessibilityBounds),

  Line 80:   state: Schema.optionalKey(SnapShotAccessibilityState),

  Line 88:       Schema.suspend((): Schema.Codec<SnapShotAccessibilityNode> => SnapShotAccessibilityNode),

  Line 90:   ).check(Schema.isMaxLength(SNAP_SHOT_ACCESSIBILITY_MAX_NODES)),

  Line 93: const SnapShotAccessibilityWire = Schema.Union([

  Line 96:     text: TrimmedNonEmptyString.check(Schema.isMaxLength(SNAP_SHOT_ACCESSIBLE_TEXT_MAX_CHARS)),

  Line 104:     root: SnapShotAccessibilityNode,

  Line 108: export const SnapShotAccessibility = SnapShotAccessibilityWire.check(

  Line 109:   Schema.makeFilter((accessibility: typeof SnapShotAccessibilityWire.Type) => {

  Line 116:       if (nodes > SNAP_SHOT_ACCESSIBILITY_MAX_NODES) {

  Line 117:         return `Accessibility trees must not exceed ${SNAP_SHOT_ACCESSIBILITY_MAX_NODES} nodes.`;

  Line 122:       JSON.stringify(accessibility).length <= SNAP_SHOT_ACCESSIBILITY_MAX_SERIALIZED_CHARS ||

  Line 123:       `Accessibility trees must not exceed ${SNAP_SHOT_ACCESSIBILITY_MAX_SERIALIZED_CHARS} serialized characters.`

  Line 127: export type SnapShotAccessibility = typeof SnapShotAccessibility.Type;

  Line 129: export const SnapShotSource = Schema.Struct({

  Line 135:     TrimmedNonEmptyString.check(Schema.isMaxLength(SNAP_SHOT_ACCESSIBLE_TEXT_MAX_CHARS)),

  Line 137:   accessibility: Schema.optional(SnapShotAccessibility),

```

## Turn 2

Thinking:

```
I'm checking the claim that a record with an invalid source gets reclassified as unknown. UnknownContextRecord only takes kinds that aren't already known, so an image record with a bad source would fail both checks and get dropped by ForwardCompatibleArray. Either way the image record is lost, and I'm asking whether that's a real defect at all, since the source originates from attachment.source, which the ChatImageAttachment schema has already validated.

I'm checking whether a newer client's source kind would cause the image record to be silently dropped. Excess properties are ignored by default in Effect Schema, so the pre-PR code accepted any source, but now an invalid source fails decoding. I'm looking for a same-version path that could actually produce one, starting with how ChatImageAttachment defines its source.


```

**read** (completed)

```json
{
  "path": "packages/contracts/src/chatAttachment.ts",
  "offset": 125,
  "limit": 60
}
```

Output:

```
Read file packages/contracts/src/chatAttachment.ts, lines 125-184
125:   }),
126: );
127: export type SnapShotAccessibility = typeof SnapShotAccessibility.Type;
128: 
129: export const SnapShotSource = Schema.Struct({
130:   kind: Schema.Literal("snap-shot"),
131:   capturedAt: IsoDateTime,
132:   appName: TrimmedNonEmptyString.check(Schema.isMaxLength(255)),
133:   windowTitle: TrimmedString.check(Schema.isMaxLength(1_000)),
134:   accessibleText: Schema.optional(
135:     TrimmedNonEmptyString.check(Schema.isMaxLength(SNAP_SHOT_ACCESSIBLE_TEXT_MAX_CHARS)),
136:   ),
137:   accessibility: Schema.optional(SnapShotAccessibility),
138:   appIdentifier: Schema.optional(TrimmedNonEmptyString.check(Schema.isMaxLength(255))),
139:   appIconDataUrl: Schema.optional(
140:     TrimmedNonEmptyString.check(
141:       Schema.isMaxLength(100_000),
142:       Schema.isPattern(/^data:image\/png;base64,/i),
143:     ),
144:   ),
145: });
146: export type SnapShotSource = typeof SnapShotSource.Type;
147: 
148: export const ChatImageAttachment = Schema.Struct({
149:   type: Schema.Literal("image"),
150:   id: ChatAttachmentId,
151:   name: TrimmedNonEmptyString.check(Schema.isMaxLength(255)),
152:   mimeType: TrimmedNonEmptyString.check(Schema.isMaxLength(100), Schema.isPattern(/^image\//i)),
153:   sizeBytes: NonNegativeInt.check(Schema.isLessThanOrEqualTo(PROVIDER_SEND_TURN_MAX_IMAGE_BYTES)),
154:   source: Schema.optional(SnapShotSource),
155: });
156: export type ChatImageAttachment = typeof ChatImageAttachment.Type;
157: 
158: export const PastedTextAttachmentSource = Schema.TaggedStruct("pasted-text", {});
159: export type PastedTextAttachmentSource = typeof PastedTextAttachmentSource.Type;
160: 
161: export const ChatFileAttachment = Schema.Struct({
162:   type: Schema.Literal("file"),
163:   id: ChatAttachmentId,
164:   name: TrimmedNonEmptyString.check(Schema.isMaxLength(255)),
165:   mimeType: TrimmedNonEmptyString.check(Schema.isMaxLength(100)),
166:   sizeBytes: NonNegativeInt.check(
167:     Schema.isGreaterThanOrEqualTo(1),
168:     Schema.isLessThanOrEqualTo(PROVIDER_SEND_TURN_MAX_FILE_BYTES),
169:   ),
170:   /** Keep path-only so agents inspect selectively without consuming the context folding preserves. */
171:   source: Schema.optional(PastedTextAttachmentSource),
172: });
173: export type ChatFileAttachment = typeof ChatFileAttachment.Type;
174: 
175: /** Accepts unknown attachment types for older readers; malformed known types must fail their own schema. */
176: export const ChatUnknownAttachment = Schema.Struct({
177:   type: TrimmedNonEmptyString.check(
178:     Schema.isMaxLength(50),
179:     Schema.isPattern(/^(?!(?:image|file)$)/),
180:   ),
181:   id: ChatAttachmentId,
182:   name: TrimmedNonEmptyString.check(Schema.isMaxLength(255)),
183:   mimeType: TrimmedNonEmptyString.check(Schema.isMaxLength(100)),
184:   sizeBytes: NonNegativeInt,
[Output truncated. Continue reading with offset: 185]
```

**grep** (completed)

```json
{
  "pattern": "SnapShotSource",
  "path": "packages/contracts/src"
}
```

Output:

```
Found 11 matches
/work/packages/contracts/src/ipc.ts:
  Line 4: import { SnapShotSource } from "./chatAttachment.ts";

  Line 237:   source: SnapShotSource,

  Line 261:       appName: SnapShotSource.fields.appName,

  Line 262:       windowTitle: SnapShotSource.fields.windowTitle,

  Line 263:       appIconDataUrl: SnapShotSource.fields.appIconDataUrl,


/work/packages/contracts/src/composerContext.ts:
  Line 3: import { SnapShotSource } from "./chatAttachment.ts";

  Line 104:   source: Schema.optional(SnapShotSource),


/work/packages/contracts/src/chatAttachment.ts:
  Line 129: export const SnapShotSource = Schema.Struct({

  Line 146: export type SnapShotSource = typeof SnapShotSource.Type;

  Line 154:   source: Schema.optional(SnapShotSource),

  Line 197:   source: Schema.optional(SnapShotSource),

```

## Turn 3

Thinking:

```
The schema here is shared with ChatImageAttachment, so a newer client sending a different source kind would break attachments too, which is already how things behave. Sources in records always come from validated attachments, so within one version they always pass, and the mismatch case is just a general version-skew limitation. I still need to check whether the server even accepts sources inside message.context, since it decodes OrchestrationMessageContext and an invalid source would fail the record.

Checking the 32k accessibility payload against the 64k limit: if the fragment is too large, encoding returns null rather than failing on decode, so that's a different path. And the client only puts the source on the clipboard and the pasted image, not into the message.context records, so the server never sees it there.


```

The candidate is refuted.

- **The mechanism is real.** `composerContext.ts:104` now decodes `source: Schema.optional(SnapShotSource)` strictly. An image record whose `source` fails that schema is dropped completely. It doesn't even fall back to an unknown record, because `UnknownContextRecord` rejects known kinds like `image`.
- **No current client can trigger it.** Every `source` written into an image record is copied from an attachment's own `source`: `attachment.source` in `ChatComposer` and `image.source` in `TimelineUserMessageRow`. Attachments are validated by the same schema (`chatAttachment.ts:154`: `source: Schema.optional(SnapShotSource)`), so any source that ends up in a record already passed the identical check.
- **Version skew isn't specific to this PR.** The only trigger is a newer client sending a different source kind or a larger accessibility payload. That client would already fail `ChatImageAttachment` decoding with the same strict schema, so this is the codebase's general version-skew limitation. Making the field forward-compatible would be hardening, not a fix.

```json
{"verdicts": [{"candidate": 20, "verdict": "refuted", "same_as": null, "reason": "Every source put into an image record is copied from an attachment's `source`, which is already validated by the same schema (chatAttachment.ts:154 `source: Schema.optional(SnapShotSource)`), so same-version clients always produce sources that decode. The only trigger is a future client with a different source shape. That is general version skew, which already applies to ChatImageAttachment itself, so making the field forward-compatible would be hardening, not a defect fix."}]}
```
