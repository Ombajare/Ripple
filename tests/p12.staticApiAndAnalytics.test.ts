// @vitest-environment happy-dom
import fs from "node:fs";
import path from "node:path";
import { describe, it, expect, vi, afterEach } from "vitest";
import worker from "../src/worker.js";
import { createAnalyticsManager, isDoNotTrackEnabled, trackEvent } from "../src/analytics.js";
import { rippleEvents } from "../src/logic/eventBus.js";

describe("Worker Static Assets + /api/health & Event Analytics", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.head.innerHTML = "";
    delete (window as unknown as { posthog?: unknown }).posthog;
    Object.defineProperty(navigator, "doNotTrack", { value: null, configurable: true });
  });

  it("configures wrangler.json with run_worker_first = ['/api/*']", () => {
    const raw = fs.readFileSync(path.resolve("wrangler.json"), "utf8");
    const cfg = JSON.parse(raw) as {
      main?: string;
      assets?: { directory?: string; run_worker_first?: string[] };
    };
    expect(cfg.main).toBe("src/worker.ts");
    expect(cfg.assets?.directory).toBe("./dist");
    expect(cfg.assets?.run_worker_first).toEqual(["/api/*"]);
  });

  it("handles GET /api/health with { ok: true } and 404 for unknown /api/* routes", async () => {
    const res = await worker.fetch(new Request("https://example.com/api/health"), {});
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });

    const missing = await worker.fetch(new Request("https://example.com/api/unknown"), {});
    expect(missing.status).toBe(404);

    const assetFetch = vi.fn(async () => new Response("ok", { status: 200 }));
    const staticRes = await worker.fetch(new Request("https://example.com/index.html"), {
      ASSETS: { fetch: assetFetch },
    });
    expect(staticRes.status).toBe(200);
    expect(assetFetch).toHaveBeenCalledTimes(1);
  });

  it("no-ops cleanly without POSTHOG_KEY and respects navigator.doNotTrack", () => {
    expect(trackEvent("scale_selected", { scale: "major_pentatonic" }, "")).toBe(false);
    expect(document.querySelector('script[src*="posthog"]')).toBeNull();

    Object.defineProperty(navigator, "doNotTrack", { value: "1", configurable: true });
    expect(isDoNotTrackEnabled()).toBe(true);
    expect(trackEvent("scale_selected", { scale: "blues" }, "phc_test_key")).toBe(false);
    expect(document.querySelector('script[src*="posthog"]')).toBeNull();
  });

  it("loads PostHog asynchronously when POSTHOG_KEY is set and tracks session_duration + bus events", () => {
    let t = 0;
    const mgr = createAnalyticsManager({
      storage: null,
      now: () => t,
      isHidden: () => false,
      posthogKey: "phc_test_123",
    });
    const detach = mgr.attachLifecycle();

    rippleEvents.emit("track", { name: "scale_selected", props: { scale: "hirajoshi" } });
    rippleEvents.emit("track", { name: "bedtime_timer_started", props: { duration_minutes: 10 } });
    rippleEvents.emit("track", { name: "pro_feature_clicked", props: { feature_name: "orchestra" } });

    t = 15_000;
    mgr.handleVisibilityChange(true);

    const script = document.querySelector('script[src*="posthog"]') as HTMLScriptElement | null;
    expect(script).not.toBeNull();
    expect(script!.async).toBe(true);

    const ph = (window as unknown as { posthog?: unknown[] }).posthog;
    expect(Array.isArray(ph)).toBe(true);
    const captured = ph!.filter((item) => Array.isArray(item) && item[0] === "capture").map((item) => (item as unknown[])[1]);
    expect(captured).toContain("scale_selected");
    expect(captured).toContain("bedtime_timer_started");
    expect(captured).toContain("pro_feature_clicked");
    expect(captured).toContain("session_duration");

    detach();
  });
});
