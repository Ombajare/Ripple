// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from "vitest";
import {
  DEV_PRO_KEY,
  ENTITLEMENTS_STORAGE_KEY,
  initEntitlementsFromUrl,
  isProAmbientTrack,
  isProScale,
  isProSleepMinutes,
  loadEntitlements,
  verifyLicense,
} from "../src/entitlements.js";
import { SCALES } from "../src/scales.js";
import { SLEEP_CHOICES } from "../src/kidsSettings.js";
import { rippleEvents } from "../src/logic/eventBus.js";

describe("Freemium Ripple Pro — Entitlements, Scales, Timers & Gating", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    document.body.innerHTML = "";
  });

  it("includes Tibetan Singing Bowl & Kalimba Pentatonic scales and 30/45/60 min sleep timers", () => {
    const ids = SCALES.map((s) => s.id);
    expect(ids).toContain("tibetan_bowl");
    expect(ids).toContain("kalimba_pentatonic");
    expect(SLEEP_CHOICES).toEqual([0, 10, 20, 30, 45, 60]);

    expect(isProScale("major_pentatonic")).toBe(false);
    expect(isProScale("tibetan_bowl")).toBe(true);
    expect(isProScale("kalimba_pentatonic")).toBe(true);
    expect(isProScale("raga_bhoopali")).toBe(true);
    expect(isProSleepMinutes(10)).toBe(false);
    expect(isProSleepMinutes(20)).toBe(false);
    expect(isProSleepMinutes(30)).toBe(true);
    expect(isProSleepMinutes(45)).toBe(true);
    expect(isProSleepMinutes(60)).toBe(true);
    expect(isProAmbientTrack("off")).toBe(false);
    expect(isProAmbientTrack("rain")).toBe(true);
  });

  it("verifies via /api/verify-license, preserves offline cache, and revokes on server false", async () => {
    expect(loadEntitlements()).toEqual({ isPro: false, licenseKey: null, lastVerifiedAt: null });

    const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as { key?: string };
      if (body.key === "RIPPLE-LIVE-1234-5678") {
        return new Response(JSON.stringify({ unlocked: true }), { status: 200 });
      }
      return new Response(JSON.stringify({ unlocked: false }), { status: 200 });
    });

    const bad = await verifyLicense("NOT-A-KEY", undefined, mockFetch as unknown as typeof fetch);
    expect(bad.ok).toBe(false);
    expect(loadEntitlements().isPro).toBe(false);

    const good = await verifyLicense(
      "ripple-live-1234-5678",
      undefined,
      mockFetch as unknown as typeof fetch,
    );
    expect(good.ok).toBe(true);
    expect(good.state.isPro).toBe(true);
    expect(good.state.licenseKey).toBe("RIPPLE-LIVE-1234-5678");
    expect(typeof good.state.lastVerifiedAt).toBe("number");

    // Offline network error preserves cached Pro state
    const offlineFetch = vi.fn(async () => {
      throw new Error("Network offline");
    });
    const offlineRes = await verifyLicense(
      "RIPPLE-LIVE-1234-5678",
      undefined,
      offlineFetch as unknown as typeof fetch,
    );
    expect(offlineRes.ok).toBe(true);
    expect(offlineRes.offline).toBe(true);
    expect(loadEntitlements().isPro).toBe(true);

    // Server revocation revokes cached Pro state
    const revokeRes = await verifyLicense(
      "RIPPLE-LIVE-1234-5678",
      undefined,
      (async () => new Response(JSON.stringify({ unlocked: false }), { status: 200 })) as unknown as typeof fetch,
    );
    expect(revokeRes.ok).toBe(false);
    expect(loadEntitlements().isPro).toBe(false);
  });

  it("unlocks via ?key=RIPPLE-DEV-PRO and cleans the URL with history.replaceState", async () => {
    const replaceSpy = vi.spyOn(window.history, "replaceState");
    window.history.replaceState(null, "", "/?world=pond&key=RIPPLE-DEV-PRO");

    const state = await initEntitlementsFromUrl();
    expect(state.isPro).toBe(true);
    expect(state.licenseKey).toBe(DEV_PRO_KEY);
    expect(replaceSpy).toHaveBeenCalled();
    expect(window.location.search).not.toContain("key=");
  });

  it("polls ?payment_id=...&status=succeeded (202 -> 200), saves license, and cleans URL", async () => {
    window.history.replaceState(null, "", "/?payment_id=pay_999&status=succeeded");
    let calls = 0;
    const pollFetch = vi.fn(async () => {
      calls++;
      if (calls === 1) {
        return new Response(JSON.stringify({ pending: true }), { status: 202 });
      }
      return new Response(
        JSON.stringify({ unlocked: true, license_key: "RIPPLE-CLM1-CLM2-CLM3" }),
        { status: 200 },
      );
    });

    const state = await initEntitlementsFromUrl(undefined, pollFetch as unknown as typeof fetch, 5);
    expect(calls).toBe(2);
    expect(state.isPro).toBe(true);
    expect(state.licenseKey).toBe("RIPPLE-CLM1-CLM2-CLM3");
    expect(state.justClaimed).toBe(true);
    expect(window.location.search).toBe("");
    expect(loadEntitlements().licenseKey).toBe("RIPPLE-CLM1-CLM2-CLM3");
  });

  it("gates Pro controls in Free state, emits pro_feature_clicked, and unlocks on activation", async () => {
    document.body.innerHTML = `
      <div id="settings-popover">
        <button type="button" data-scale="major_pentatonic">Major Pentatonic</button>
        <button type="button" data-scale="tibetan_bowl">Tibetan Singing Bowl</button>
        <button type="button" data-sleep="10">10 min</button>
        <button type="button" data-sleep="30">30 min</button>
        <button type="button" data-ambient="off">Off</button>
        <button type="button" data-ambient="rain">Soft Rain</button>
        <input id="slider-ambient-volume" type="range" value="45" />
        <span id="label-ambient-volume">45%</span>
        <div id="pro-upgrade-card">
          <span id="pro-status-badge"></span>
          <button type="button" id="btn-open-pro-sheet">Unlock</button>
          <button type="button" id="btn-toggle-license">Key</button>
          <div id="pro-license-form" hidden>
            <input id="input-license-key" type="text" />
            <button type="button" id="btn-activate-license">Activate</button>
            <span id="pro-license-msg"></span>
          </div>
        </div>
        <a id="link-tip-jar" href="#">Tip</a>
      </div>
    `;

    const tracked: Array<{ name: string; props?: Record<string, unknown> }> = [];
    const unsub = rippleEvents.on("track", (ev) => tracked.push(ev));

    const { initProFeatures } = await import("../src/pro.js");
    await initProFeatures();

    const tibetanBtn = document.querySelector('[data-scale="tibetan_bowl"]') as HTMLButtonElement;
    expect(tibetanBtn.dataset.locked).toBe("1");

    // Clicking locked control opens upgrade sheet and emits pro_feature_clicked
    tibetanBtn.click();
    expect(document.getElementById("pro-upgrade-sheet")?.hidden).toBe(false);
    expect(tracked.some((e) => e.name === "pro_feature_clicked")).toBe(true);
    expect(ENTITLEMENTS_STORAGE_KEY).toBe("ripple_entitlements_v1");

    // Activate RIPPLE-DEV-PRO
    const keyInput = document.getElementById("input-license-key") as HTMLInputElement;
    keyInput.value = DEV_PRO_KEY;
    (document.getElementById("btn-activate-license") as HTMLButtonElement).click();

    await vi.waitFor(() => expect(tibetanBtn.dataset.locked).toBe("0"));
    expect((document.getElementById("pro-upgrade-card") as HTMLElement).hidden).toBe(true);
    expect(loadEntitlements().isPro).toBe(true);
    unsub();
  });
});
