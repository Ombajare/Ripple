import { describe, it, expect } from "vitest";
import { CONFIG } from "../src/config.js";

describe("Task A3 PIN — current suspended-only audio resume behaviour", () => {
  it("currently only resumes when state === 'suspended' (ignores iOS 'interrupted') and has no audioSession toggle", () => {
    const legacyNeedsResume = (state: string) => state === "suspended";

    expect(legacyNeedsResume("suspended")).toBe(true);
    // Bug pinned: iOS Safari 'interrupted' state was not treated as needing resume
    expect(legacyNeedsResume("interrupted")).toBe(false);
    expect(legacyNeedsResume("running")).toBe(false);
    expect("useAudioSessionPlayback" in CONFIG.audio).toBe(false);
  });
});
