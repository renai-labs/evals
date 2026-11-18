// packages/client-runtime/src/voice-input/controller.cjkSpacing.test.ts
import { describe, expect, it } from "vite-plus/test";

import { resolveTranscriptCommit, type VoiceDraftSnapshot } from "./controller.ts";

function draft(text: string, caret: number): VoiceDraftSnapshot {
  return { ownerKey: "environment:thread", text, selection: { start: caret, end: caret }, revision: 1 };
}

describe("resolveTranscriptCommit", () => {
  it.each([
    ["你好", 2, "world", "你好world"],
    ["世界", 0, "Hello", "Hello世界"],
  ])(
    "preserves CJK–Latin script boundaries with a known locale: %s + %s",
    (text, caret, spoken, expected) => {
      const captured = draft(text, caret);
      expect(resolveTranscriptCommit(captured, captured, spoken, "en-US")).toMatchObject({
        kind: "commit",
        text: expected,
      });
    },
  );
});

