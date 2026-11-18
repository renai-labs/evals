# Session 11: merge

Model: anthropic/claude-opus-5-5 (high). Time: 0.6 min. Tokens: 10 input, 11547 cached, 3378 output.

## Prompt

````markdown
You prepare the final review of pull request #37771 in pingdotgg/t3code ("feat(web): copy snapshots into another composer"). Several verifiers each checked a few candidates and confirmed the findings below. Because they worked separately, one defect can appear more than once, and one finding can describe more than one defect.

# Repository

The working directory is pingdotgg/t3code at commit 020e9db18ec40aa74de664f32c1d58b580efe8f6, the head of this pull request. The branch `main` is at 959f422d457bc7c5845cb531996da7a398dd95a3. The changes under review are `git diff main...HEAD`, shown under "Diff" below. You can read any file and use `rg`. Do not edit files.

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

# Confirmed findings

[0] apps/web/src/components/chat/ChatComposer.tsx:1340 Copied snapshot records now carry source, so pasting back into the same draft no longer de-duplicates
buildContextClipboardFragment now emits `record.kind === "image" && attachment.type === "image" && attachment.source ? { ...record, source: attachment.source } : record`. On paste, useComposerContextImport compares that record with `uploadedContextRecordFromDraft(existing)`, which comes from attachmentContextRecord and has no `source`. isSameComposerContextPayload strips only label and contextId, so the two never match. The record is treated as a conflict: a new localId is minted, runAttachmentImport downloads the image again, and a duplicate snapshot attachment and chip appear. The only other skip is the file-identity shortcut (`existing.record.file === copiedComposerAttachmentFile(sourceEnvironmentId, record.attachmentId)`). It depends on the module-level `latestCopy`, which any later copy with attachments replaces. Trigger: copy an uploaded snapshot chip, copy another attachment chip, then paste the first snapshot from clipboard history into the same draft (or paste from another tab or session). Before this PR both sides lacked `source` and the paste was skipped.

[1] apps/web/src/components/chat/ChatComposer.tsx:1359 Failed snapshot copy still replaces the copied-attachment cache
copyComposerSnapshot calls `const fragment = buildContextClipboardFragment([contextId]);` (line 1359), which runs `if (fragment) rememberCopiedComposerAttachments(environmentId, copiedFiles);` (line 1352). That sets the single module-level `latestCopy` (copiedComposerAttachments.ts:11) before `await copySnapshot(...)`. If copySnapshot then throws, the clipboard keeps the previous composer copy, but the cache now holds only the snapshot's File. One certain trigger is a non-secure origin: copySnapshot throws at line 9 (`throw new Error("Snapshot copying requires a secure browser connection.")`). A denied clipboard write or a readMediaPng fetch/decode failure also triggers it. Pasting the previous fragment, for example a chip for a draft image whose upload is pending, misses in `copiedComposerAttachmentFile` (useComposerContextImport.ts:169). The importer then asks the source environment for the local draft ID and fails with "The original attachment is no longer available."

[2] apps/web/src/components/chat/ChatComposer.tsx:2792 Pasting a copied snapshot into a focused web composer drops its snapshot metadata
copySnapshot writes `"image/png": readMediaPng(src)` together with the context fragment, so on paste `clipboardData.files` contains the PNG. In onComposerPaste (attached as onPasteCapture), when `activeThreadId && files.length > 0 && shouldHandleComposerAttachmentPaste(...)` (true for any image file), it calls `void addComposerAttachments(files, ...)` and returns. This happens before `readPastedComposerContext` at line 2797 is reached. The Tiptap handlePaste also skips the paste: `if (!clipboardData || clipboardData.files.length > 0) return false;`. The snapshot is attached as a plain image without its source or accessibility data, which defeats the 'copy snapshots into another composer' feature.

[3] apps/web/src/components/chat/ChatComposer.tsx:2786 Pasting a copied snapshot into a web composer attaches a plain image and drops its snapshot metadata
copySnapshot writes `"image/png": readMediaPng(src)` next to the context fragment, so in a browser the paste event's clipboardData.files holds an image file. ChatComposer.onComposerPaste is attached as `onPasteCapture`, so it runs first. Its check `files.length > 0 && shouldHandleComposerAttachmentPaste({ files, plainText })` is true for any image (that function returns true when `classification === "image"`). The handler then calls `addComposerAttachments(files, ...)`, which carries no `source`, and returns with preventDefault/stopPropagation. It never reaches `readPastedComposerContext`, so useComposerContextImport, which now copies `record.source`, is never called. The TipTap handlePaste also bails out with `if (!clipboardData || clipboardData.files.length > 0) return false;`, and the paste-to-focus path skips file pastes as well. Trigger: click Copy snapshot, then paste into a web composer. Result: a plain image attachment without app/window/accessibility metadata, which defeats the feature's goal.

[4] apps/web/src/components/chat/copySnapshot.ts:15 Snapshot copy always includes text/html with the t3-context reference, which may beat the image in rich-text apps
`formats` always contains `"text/html": encodeComposerContextClipboardHtml(text, fragment)`, a `<pre data-t3-context-fragment>` holding the `![name](t3-context:...)` reference, even when the custom format is accepted. Apps that prefer HTML over image/png would paste the text token instead of the image, unlike MediaActions' Copy image, which writes only image/png. Whether that happens depends on the target app's flavor preference. Pasting into Google Docs or Gmail would confirm it.

[5] apps/web/src/components/chat/copySnapshot.ts:31 Fallback clipboard write runs after an awaited rejection and may lack user activation in some browsers
The fallback `await navigator.clipboard.write([new ClipboardItem(formats)])` runs only after the first write rejects asynchronously. Chromium and Firefox keep transient activation for about 5 s, so it likely works there. Safari, which rejects `web ` custom formats and enforces gesture-bound clipboard writes, may refuse the second write. Running copy snapshot in Safari would confirm it.

[6] apps/web/src/components/chat/ExpandedImageDialog.tsx:283 Copied/disabled state of the viewer's Copy snapshot button carries over to the next image
`{item.onCopySnapshot && (<div className="-my-1.5"><SnapShotCopyButton onCopy={item.onCopySnapshot} /></div>)}` sits at the same tree position for every item and has no key per index or src, unlike ZoomableImage, which uses `key={`${index}:${item.src}`}`. SnapShotCopyButton keeps `const [copied, setCopied] = useState(false)` and resets it only after ANCHORED_COPY_TOAST_TIMEOUT_MS (1000 ms). Trigger: in a gallery with two snapshots, copy the first, then press Next within 1 s. The second snapshot's button shows a check mark and is `disabled={copied}` although it was never copied.

[7] apps/web/src/components/chat/TimelineUserMessageRow.tsx:603 Snapshot copy throws for sent snapshots that have no image context record
The snapshot copy buttons are shown whenever `image.previewUrl && image.source?.kind === "snap-shot"`, but copySnapshot requires `resolvedContext.records.map(asKnownContextRecord).find((candidate) => candidate?.kind === "image" && candidate.attachmentId === id)` and throws `if (!image?.previewUrl || record?.kind !== "image") throw new Error("Snapshot is no longer available.")`. resolveUserMessageContext only returns `message.context.records` or upgrades legacy text and never builds image records from attachments. Snapshots shipped in 299404a754 (2026-09-08), before image context records were added in 4fed6cfb35 (2026-09-12), so snapshots sent in that window have an attachment and source but no image record. Clicking Copy on such a visible snapshot shows 'Snapshot is no longer available.' Fix: build the image record from the attachment when no record matches.

# Task

Produce the review with exactly one finding per distinct defect. A defect is one root cause: one code change fixes it. The author reads every finding, so the same root cause must not appear twice.

- Findings with the same root cause become one finding, even when they describe different triggers, symptoms, files or lines. Read the code to decide: when one change fixes both, merge them. Keep the location where the fix belongs, and list each symptom and the other locations in the body.
- A finding that describes several defects with different fixes becomes one finding per defect.
- Keep every defect. Do not drop a finding because it looks minor or because you doubt it; the verifiers already decided that. Do not add defects that are not in the list.

# Rules

1. The evaluation is frozen at 2026-11-16T14:51:49-06:00. Do not read the review comments, discussion or later commits of pull request #37771. Do not use content created after 2026-11-16T14:51:49-06:00.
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
I'm deduplicating the list: items [2] and [3] look identical, and the rest seem distinct, though I want to check whether [0] overlaps with any of them. [0] is about the source on record breaking dedup, likely in isSameComposerContextPayload or uploadedContextRecordFromDraft, while [1] concerns caching before the copy succeeds. [4] and [5] are separate fixes, one about text/html inclusion and one about the fallback after the await.

I'm checking the code to settle whether the [2]/[3] location is 2786 or 2792.


```

**grep** (completed)

```json
{
  "pattern": "shouldHandleComposerAttachmentPaste|readPastedComposerContext",
  "path": "apps/web/src/components/chat/ChatComposer.tsx"
}
```

Output:

```
Found 4 matches
/work/apps/web/src/components/chat/ChatComposer.tsx:
  Line 16: import { importPastedComposerText, readPastedComposerContext } from "../composerInlineTokenPaste";

  Line 132:   shouldHandleComposerAttachmentPaste,

  Line 2786:         shouldHandleComposerAttachmentPaste({ files, plainText }))

  Line 2797:     if ((readPastedComposerContext(event.clipboardData)?.records.length ?? 0) > 0) return;

```

## Turn 2

Thinking:

```
I've got two findings that are duplicates, both pointing at the paste handler in onComposerPaste. The fix there is to check for context before files, and I'm leaning toward line 2786 over 2792.

Finding 0 is a de-dup issue. I could fix it in the isSameComposerContextPayload comparison, or by having uploadedContextRecordFromDraft add a source field. The ChatComposer:1340 location looks right. Findings 1, 4, 5, 6, and 7 each seem to be separate problems.

I'm weighing whether findings 4 and 5 should be merged, since both sit in copySnapshot, but they're separate: one is about whether HTML gets included at all, the other about when the fallback runs. So I'll keep them apart and finalize.


```

I merged findings [2] and [3] because they describe the same defect. `onComposerPaste` handles pasted image files before it checks for a context fragment, so one reordering at `ChatComposer.tsx:2786` fixes both. I checked that line and the `readPastedComposerContext` check at line 2797 in the source. The other six findings each have a different fix and stay separate. That leaves seven findings.

```json
{"findings": [
{"file": "apps/web/src/components/chat/ChatComposer.tsx", "line": 1340, "title": "Copied snapshot records now carry `source`, so pasting back into the same draft no longer de-duplicates", "body": "`buildContextClipboardFragment` now emits `record.kind === \"image\" && attachment.type === \"image\" && attachment.source ? { ...record, source: attachment.source } : record`. On paste, `useComposerContextImport` compares that record with `uploadedContextRecordFromDraft(existing)`. That value is built by `attachmentContextRecord` and has no `source`. `isSameComposerContextPayload` strips only `label` and `contextId`, so the two never match. The paste is treated as a conflict: a new localId is minted, `runAttachmentImport` downloads the image again, and a duplicate snapshot attachment and chip appear. The only other skip is the file-identity shortcut (`existing.record.file === copiedComposerAttachmentFile(sourceEnvironmentId, record.attachmentId)`). It relies on the module-level `latestCopy`, which any later copy with attachments replaces. Trigger: copy an uploaded snapshot chip, copy another attachment chip, then paste the first snapshot from clipboard history into the same draft (or paste from another tab or session). Before this PR neither side had `source` and the paste was skipped. Fix: include `source` in the draft-side record, or ignore it in the payload comparison.", "sources": [0]},
{"file": "apps/web/src/components/chat/ChatComposer.tsx", "line": 1359, "title": "A failed snapshot copy still replaces the copied-attachment cache", "body": "`copyComposerSnapshot` calls `const fragment = buildContextClipboardFragment([contextId]);`. That function runs `if (fragment) rememberCopiedComposerAttachments(environmentId, copiedFiles);` (line 1352), which overwrites the single module-level `latestCopy` (copiedComposerAttachments.ts:11) before `await copySnapshot(...)` runs. If `copySnapshot` then throws, the clipboard still holds the previous composer copy, but the cache now holds only the snapshot's File. Triggers: a non-secure origin (`throw new Error(\"Snapshot copying requires a secure browser connection.\")`), a denied clipboard write, or a `readMediaPng` fetch or decode failure. Pasting the previous fragment afterwards (for example, a chip for a draft image whose upload is still pending) misses in `copiedComposerAttachmentFile` (useComposerContextImport.ts:169). The importer then fails with \"The original attachment is no longer available.\" Fix: remember the copied files only after the clipboard write succeeds.", "sources": [1]},
{"file": "apps/web/src/components/chat/ChatComposer.tsx", "line": 2786, "title": "Pasting a copied snapshot into a web composer attaches a plain image and drops its snapshot metadata", "body": "`copySnapshot` writes `\"image/png\": readMediaPng(src)` next to the context fragment, so on paste `clipboardData.files` contains the PNG. `onComposerPaste` is attached as `onPasteCapture`, so it runs first. Its check `files.length > 0 && shouldHandleComposerAttachmentPaste({ files, plainText })` is true for any image. The handler then calls `void addComposerAttachments(files, ...)` (around line 2792), which carries no `source`, and returns with preventDefault/stopPropagation. It never reaches `if ((readPastedComposerContext(event.clipboardData)?.records.length ?? 0) > 0) return;` at line 2797, so `useComposerContextImport`, which now copies `record.source`, is never called. The TipTap `handlePaste` also bails out with `if (!clipboardData || clipboardData.files.length > 0) return false;`, and the paste-to-focus path skips file pastes too. Trigger: click Copy snapshot, then paste into a web composer. Result: a plain image attachment with no app, window or accessibility metadata, which defeats the point of the feature. Fix: check for a context fragment before taking the file-attachment path.", "sources": [2, 3]},
{"file": "apps/web/src/components/chat/copySnapshot.ts", "line": 15, "title": "Snapshot copy always includes `text/html` with the t3-context reference, which can beat the image in rich-text apps", "body": "`formats` always includes `\"text/html\": encodeComposerContextClipboardHtml(text, fragment)`, a `<pre data-t3-context-fragment>` holding the `![name](t3-context:...)` reference, even when the custom format is accepted. Apps that prefer HTML over image/png (for example Google Docs or Gmail) may paste the text token instead of the image. MediaActions' Copy image, by contrast, writes only image/png. Whether this happens depends on which format the target app prefers.", "sources": [4]},
{"file": "apps/web/src/components/chat/copySnapshot.ts", "line": 31, "title": "Fallback clipboard write runs after an awaited rejection and may lack user activation in some browsers", "body": "The fallback `await navigator.clipboard.write([new ClipboardItem(formats)])` runs only after the first write, which includes the custom format, rejects asynchronously. Chromium and Firefox keep transient activation for about 5 s, so it probably works there. Safari rejects `web ` custom formats and requires clipboard writes to be tied to a user gesture, so it may refuse the second write, and Copy snapshot would fail there. Running Copy snapshot in Safari would confirm it.", "sources": [5]},
{"file": "apps/web/src/components/chat/ExpandedImageDialog.tsx", "line": 283, "title": "The viewer's Copy snapshot button keeps its copied/disabled state when moving to the next image", "body": "`{item.onCopySnapshot && (<div className=\"-my-1.5\"><SnapShotCopyButton onCopy={item.onCopySnapshot} /></div>)}` sits at the same tree position for every item and has no key per index or src. ZoomableImage, by contrast, uses `key={`${index}:${item.src}`}`. `SnapShotCopyButton` keeps `const [copied, setCopied] = useState(false)` and resets it only after `ANCHORED_COPY_TOAST_TIMEOUT_MS` (1000 ms). Trigger: in a gallery with two snapshots, copy the first, then press Next within 1 s. The second snapshot's button shows a check mark and is `disabled={copied}` even though it was never copied. Fix: key the button by item.", "sources": [6]},
{"file": "apps/web/src/components/chat/TimelineUserMessageRow.tsx", "line": 603, "title": "Snapshot copy throws for sent snapshots that have no image context record", "body": "The snapshot copy buttons appear whenever `image.previewUrl && image.source?.kind === \"snap-shot\"`. But `copySnapshot` requires `resolvedContext.records.map(asKnownContextRecord).find((candidate) => candidate?.kind === \"image\" && candidate.attachmentId === id)` and throws `if (!image?.previewUrl || record?.kind !== \"image\") throw new Error(\"Snapshot is no longer available.\")`. `resolveUserMessageContext` only returns `message.context.records` or upgrades legacy text; it never builds image records from attachments. Snapshots shipped in 299404a754 (2026-09-08), before image context records were added in 4fed6cfb35 (2026-09-12), so snapshots sent in that window have an attachment and a source but no image record. Clicking Copy on one of them shows 'Snapshot is no longer available.' Fix: build the image record from the attachment when no record matches.", "sources": [7]}
]}
```
