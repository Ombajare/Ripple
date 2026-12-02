import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

describe("F3 dynamic imports & early event queueing (pin current behaviour)", () => {
  it("currently imports debug, feelTest, and analytics statically in main.ts and hud.ts", () => {
    const mainSrc = fs.readFileSync(path.resolve(__dirname, "../src/main.ts"), "utf8");
    const hudSrc = fs.readFileSync(path.resolve(__dirname, "../src/hud.ts"), "utf8");

    expect(mainSrc).toContain('from "./debug.js"');
    expect(mainSrc).toContain('from "./feelTest.js"');
    expect(mainSrc).toContain('from "./analytics.js"');
    expect(hudSrc).toContain('from "./debug"');
  });
});
