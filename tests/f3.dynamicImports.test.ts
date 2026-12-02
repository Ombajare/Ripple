// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { createLazySubsystems, hasDebugFlag, hasFeelTestFlag } from "../src/lazySubsystems";

function deferred<T>() {
  let resolve!: (val: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

describe("F3 dynamic imports, zero import-time side effects & early event queueing", () => {
  beforeEach(() => {
    localStorage.clear();
    document.body.innerHTML = "";
    window.history.replaceState({}, "", "/");
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("removes static imports of debug, feelTest, and analytics from main.ts and hud.ts", () => {
    const mainSrc = fs.readFileSync(path.resolve(__dirname, "../src/main.ts"), "utf8");
    const hudSrc = fs.readFileSync(path.resolve(__dirname, "../src/hud.ts"), "utf8");

    expect(mainSrc).not.toMatch(/from\s+["']\.\/debug(\.js)?["']/);
    expect(mainSrc).not.toMatch(/from\s+["']\.\/feelTest(\.js)?["']/);
    expect(mainSrc).not.toMatch(/from\s+["']\.\/analytics(\.js)?["']/);
    expect(hudSrc).not.toMatch(/from\s+["']\.\/debug(\.js)?["']/);

    expect(hasDebugFlag("?debug=1")).toBe(true);
    expect(hasDebugFlag("?debug")).toBe(true);
    expect(hasDebugFlag("?debug=0")).toBe(false);
    expect(hasFeelTestFlag("?test")).toBe(true);
    expect(hasFeelTestFlag("?test=1")).toBe(true);
    expect(hasFeelTestFlag("?test=0")).toBe(false);
  });

  it("does not load debug, feelTest, or analytics at startup without query flags", () => {
    const loadDebug = vi.fn();
    const loadFeelTest = vi.fn();
    const loadAnalytics = vi.fn();
    const subs = createLazySubsystems({ loadDebug, loadFeelTest, loadAnalytics });

    subs.initFromQuery("");
    expect(loadDebug).not.toHaveBeenCalled();
    expect(loadFeelTest).not.toHaveBeenCalled();
    expect(loadAnalytics).not.toHaveBeenCalled();
  });

  it("queues early taps & telemetry in FIFO order while async chunks load", async () => {
    const order: string[] = [];
    const dDebug = deferred<typeof import("../src/debug")>();
    const dFeel = deferred<typeof import("../src/feelTest")>();
    const dAnalytics = deferred<typeof import("../src/analytics")>();

    const subs = createLazySubsystems({
      loadDebug: () => dDebug.promise,
      loadFeelTest: () => dFeel.promise,
      loadAnalytics: () => dAnalytics.promise,
    });

    subs.initFromQuery("?debug=1&test=1");
    subs.onFirstInput();
    subs.recordTap();
    subs.recordTap();
    subs.recordFeelTestTap();
    subs.recordTapTelemetry(101, null, 0.2, false);
    subs.recordTapTelemetry(202, null, 0.4, true);

    dDebug.resolve({
      initDebug: () => order.push("initDebug"),
      recordTapTelemetry: (ts) => order.push(`tel:${ts}`),
      toggleDebugPanel: () => order.push("toggleDebug"),
      exportMeasurementsJSON: vi.fn(),
    } as unknown as typeof import("../src/debug"));

    dFeel.resolve({
      initFeelTest: () => order.push("initFeelTest"),
      recordFeelTestTap: () => order.push("feelTap"),
      downloadFeelTestCSV: vi.fn(),
      showObservationForm: vi.fn(),
    } as unknown as typeof import("../src/feelTest"));

    dAnalytics.resolve({
      recordTap: () => order.push("analyticsTap"),
      downloadAnalyticsCSV: vi.fn(),
      getCurrentSession: vi.fn(),
    } as unknown as typeof import("../src/analytics"));

    await subs.whenReady();

    expect(order).toEqual([
      "initDebug",
      "tel:101",
      "tel:202",
      "initFeelTest",
      "feelTap",
      "analyticsTap",
      "analyticsTap",
    ]);
  });

  it("runs full Feel Test flow & CSV export end-to-end through dynamic import()", async () => {
    window.history.replaceState({}, "", "/?test=1");
    const subs = createLazySubsystems();
    subs.initFromQuery(window.location.search);
    subs.recordFeelTestTap();
    await subs.whenReady();

    const createObjectURL = vi.fn(() => "blob:mock-f3-csv");
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, "createObjectURL", { value: createObjectURL, configurable: true });
    Object.defineProperty(URL, "revokeObjectURL", { value: revokeObjectURL, configurable: true });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    await subs.showObservationForm();
    (document.querySelector('#feeltest-modal input[type="checkbox"]') as HTMLInputElement).checked = true;
    (document.querySelector('#feeltest-modal button[type="submit"]') as HTMLButtonElement).click();
    await subs.downloadFeelTestCSV();

    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });
});
