import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

describe("F2 activeRings reuse & color cache (pin current behaviour)", () => {
  it("currently allocates activeRings per frame and uncached hsla strings in renderRings", () => {
    const rendererSrc = fs.readFileSync(path.resolve(__dirname, "../src/renderer.ts"), "utf8");
    expect(rendererSrc).toContain("const activeRings: Ring[] = [];");
    expect(rendererSrc).toContain("ctx.strokeStyle = `hsla(${ring.hue}, 100%, ${lightness}%, ${glowAlpha.toFixed(3)})`;");
  });
});
