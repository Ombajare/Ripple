// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const indexHtml = fs.readFileSync(path.resolve(__dirname, "../index.html"), "utf8");

describe("B4 accessibility & mute control (pin current behaviour)", () => {
  it("currently lacks canvas role/aria-label, mute button, and 14px+ HUD text", () => {
    document.documentElement.innerHTML = indexHtml;
    const canvas = document.getElementById("canvas")!;
    expect(canvas.getAttribute("role")).toBeNull();
    expect(canvas.getAttribute("aria-label")).toBeNull();
    expect(document.getElementById("btn-mute")).toBeNull();
    expect(indexHtml).toContain("font-size: 13px;");
  });
});
