import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

describe("F4 reverb IR & 5-node voice optimization (pin current behaviour)", () => {
  it("currently generates IR synchronously with Math.pow and builds 8-node voices", () => {
    const audioSrc = fs.readFileSync(path.resolve(__dirname, "../src/audio.ts"), "utf8");
    expect(audioSrc).toContain("reverb.buffer = generateIR(");
    expect(audioSrc).toContain("Math.pow(1 - i / len, decay)");
    expect(audioSrc).toContain("osc2Atten");
    expect(audioSrc).toContain("mixGain");
    expect(audioSrc).toContain("dryGain");
  });
});
