// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const indexHtml = fs.readFileSync(path.resolve(__dirname, "../index.html"), "utf8");

describe("B1 HUD redesign (pin current behaviour)", () => {
  it("currently renders uncollapsed multi-button HUD with debug and perf badge always present", () => {
    document.documentElement.innerHTML = indexHtml;

    expect(document.getElementById("btn-magnetic")).not.toBeNull();
    expect(document.getElementById("btn-motion")).not.toBeNull();
    expect(document.getElementById("btn-scale")).not.toBeNull();
    expect(document.getElementById("btn-debug")).not.toBeNull();
    expect(document.getElementById("badge-perf")).not.toBeNull();

    // No quiet collapsed settings button, popover, or master volume slider yet
    expect(document.getElementById("btn-settings")).toBeNull();
    expect(document.getElementById("settings-popover")).toBeNull();
    expect(document.getElementById("slider-volume")).toBeNull();
  });
});
