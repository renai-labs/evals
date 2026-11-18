// packages/client-runtime/src/voice-input/controller.tibetan.test.ts
import { describe, expect, it } from "vite-plus/test";

import { resolveTranscriptCommit } from "./controller.ts";

describe("resolveTranscriptCommit", () => {
  it("inserts at a caret with the recorded language's word spacing: spaceless Tibetan", () => {
    const text = "བཀྲ་ཤིས";
    const captured = {
      ownerKey: "thread-1",
      text,
      selection: { start: text.length, end: text.length },
      revision: 1,
    };
    expect(resolveTranscriptCommit(captured, captured, "བདེ་ལེགས", "bo")).toMatchObject({
      kind: "commit",
      text: "བཀྲ་ཤིསབདེ་ལེགས",
    });
  });
});

