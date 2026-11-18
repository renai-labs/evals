// packages/client-runtime/src/voice-input/controller.punctuation.test.ts
import { describe, expect, it } from "vite-plus/test";

import { resolveTranscriptCommit, type VoiceDraftSnapshot } from "./controller.ts";

describe("resolveTranscriptCommit", () => {
  it("does not space a dictated closing punctuation mark away from the previous word", () => {
    const captured: VoiceDraftSnapshot = {
      ownerKey: "environment:thread",
      text: "Bonjour",
      selection: { start: 7, end: 7 },
      revision: 1,
    };
    expect(resolveTranscriptCommit(captured, captured, ".", "fr-FR")).toMatchObject({
      kind: "commit",
      text: "Bonjour.",
    });
  });
});

