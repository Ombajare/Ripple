/**
 * pro.ts — Lazy-loaded Ripple Pro UI, upgrade sheet, license activation,
 * Free-vs-Pro gating, and Mixable Ambient Layer controls.
 */

import { createAmbientController } from "./ambientAudio.js";
import {
  getCheckoutUrl,
  initEntitlementsFromUrl,
  isProAmbientTrack,
  isProScale,
  isProSleepMinutes,
  revalidateCachedEntitlement,
  TIP_JAR_URL,
  verifyLicense,
  type AmbientTrackId,
} from "./entitlements.js";
import { rippleEvents } from "./logic/eventBus.js";

const AMBIENT_STORAGE_KEY = "ripple_ambient_v1";

interface AmbientPrefs {
  track: AmbientTrackId;
  volume: number;
}

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));

function loadAmbientPrefs(): AmbientPrefs {
  try {
    const raw = localStorage.getItem(AMBIENT_STORAGE_KEY);
    if (!raw) return { track: "off", volume: 0.45 };
    const p = JSON.parse(raw) as Partial<AmbientPrefs>;
    const track: AmbientTrackId =
      p.track === "rain" || p.track === "crickets" || p.track === "wind" ? p.track : "off";
    const volume = typeof p.volume === "number" && Number.isFinite(p.volume) ? clamp01(p.volume) : 0.45;
    return { track, volume };
  } catch {
    return { track: "off", volume: 0.45 };
  }
}

function saveAmbientPrefs(prefs: AmbientPrefs): void {
  try {
    localStorage.setItem(AMBIENT_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    /* private browsing */
  }
}

let initialized = false;

export async function initProFeatures(): Promise<void> {
  if (initialized || typeof document === "undefined") return;
  initialized = true;

  let state = await initEntitlementsFromUrl();
  if (state.justClaimed && state.licenseKey) {
    const banner = document.createElement("div");
    banner.id = "pro-claim-banner";
    banner.setAttribute("role", "dialog");
    banner.setAttribute("aria-label", "Ripple Pro Unlocked");
    banner.style.cssText =
      "position:fixed;top:16px;left:50%;transform:translateX(-50%);z-index:70;width:min(380px,calc(100vw - 24px));background:rgba(15,23,42,0.97);border:1px solid rgba(125,211,252,0.45);border-radius:16px;padding:14px 16px;color:#f8fafc;box-shadow:0 16px 40px rgba(0,0,0,0.5);display:flex;flex-direction:column;gap:8px;font-family:inherit;";
    banner.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
        <strong style="font-size:15px;color:#7dd3fc;">✨ Ripple Pro Unlocked!</strong>
        <button type="button" id="claim-close" class="choice-btn" aria-label="Dismiss">✕</button>
      </div>
      <p style="font-size:13px;color:#cbd5e1;line-height:1.4;">Save your license key for other devices:</p>
      <div style="display:flex;gap:8px;align-items:center;">
        <code id="claim-key-text" style="flex:1;padding:6px 10px;border-radius:8px;background:#0f172a;border:1px solid rgba(148,163,184,0.3);font-size:13px;color:#f8fafc;">${state.licenseKey}</code>
        <button type="button" id="claim-copy-key" class="choice-btn selected">Copy Key</button>
      </div>
    `;
    document.body.appendChild(banner);
    banner.addEventListener("pointerdown", (e) => e.stopPropagation());
    banner.querySelector("#claim-close")?.addEventListener("click", () => banner.remove());
    banner.querySelector("#claim-copy-key")?.addEventListener("click", async () => {
      const btn = banner.querySelector<HTMLButtonElement>("#claim-copy-key");
      try {
        await navigator.clipboard.writeText(state.licenseKey ?? "");
        if (btn) btn.textContent = "Copied!";
      } catch {
        if (btn) btn.textContent = "Copy failed";
      }
    });
  }
  const ambient = createAmbientController({ getLicenseKey: () => state.licenseKey });
  let ambientPrefs = loadAmbientPrefs();
  ambient.setVolume(ambientPrefs.volume);

  const popover = document.getElementById("settings-popover");
  const tipLink = document.getElementById("link-tip-jar") as HTMLAnchorElement | null;
  if (tipLink) tipLink.href = TIP_JAR_URL;

  const proCard = document.getElementById("pro-upgrade-card");
  const proStatusBadge = document.getElementById("pro-status-badge");
  const toggleKeyBtn = document.getElementById("btn-toggle-license");
  const keyForm = document.getElementById("pro-license-form");
  const keyInput = document.getElementById("input-license-key") as HTMLInputElement | null;
  const activateBtn = document.getElementById("btn-activate-license");
  const keyMsg = document.getElementById("pro-license-msg");

  let sheetEl: HTMLElement | null = null;
  const closeUpgradeSheet = () => {
    if (sheetEl) sheetEl.hidden = true;
  };

  async function activateKey(
    input: HTMLInputElement | null,
    msgEl: HTMLElement | null,
    onSuccess?: () => void,
  ): Promise<void> {
    const res = await verifyLicense(input?.value ?? "");
    if (res.ok) {
      state = res.state;
      if (msgEl) {
        msgEl.style.color = "#86efac";
        msgEl.textContent = "Ripple Pro unlocked!";
      }
      syncProUi();

  const btnPro = document.getElementById("btn-pro");
  if (btnPro?.dataset.openPending === "1") {
    delete btnPro.dataset.openPending;
    openUpgradeSheet("Ripple Pro Lifetime Pass");
  }
  if (typeof window !== "undefined") {
    window.addEventListener("ripple:open-pro", () => {
      if (btnPro) delete btnPro.dataset.openPending;
      openUpgradeSheet("Ripple Pro Lifetime Pass");
    });
  }
      onSuccess?.();
    } else if (msgEl) {
      msgEl.style.color = "#fda4af";
      msgEl.textContent = res.error ?? "Invalid license key.";
    }
  }

  function openUpgradeSheet(featureLabel: string): void {
    if (!sheetEl) {
      sheetEl = document.createElement("div");
      sheetEl.id = "pro-upgrade-sheet";
      sheetEl.setAttribute("role", "dialog");
      sheetEl.setAttribute("aria-modal", "true");
      sheetEl.setAttribute("aria-label", "Unlock Ripple Pro");
      sheetEl.style.cssText =
        "position:fixed;inset:0;z-index:60;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(2,6,23,0.72);backdrop-filter:blur(6px);";
      sheetEl.innerHTML = `
        <div style="width:min(440px,100%);max-height:88vh;overflow-y:auto;background:rgba(15,23,42,0.97);border:1px solid rgba(125,211,252,0.3);border-radius:18px;padding:18px;color:#f8fafc;box-shadow:0 20px 50px rgba(0,0,0,0.55);font-family:inherit;">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;">
            <strong style="font-size:17px;">✨ Ripple Pro — Lifetime Pass</strong>
            <button type="button" id="sheet-close-pro" class="choice-btn" aria-label="Close upgrade dialog">✕</button>
          </div>
          <div style="font-size:15px;font-weight:700;color:#7dd3fc;margin-bottom:8px;">₹249 / $4.99 — One-time Lifetime Pass</div>
          <p id="sheet-feature-note" style="font-size:13px;color:#bae6fd;margin-bottom:10px;"></p>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:12px;font-size:12px;">
            <div style="background:rgba(30,41,59,0.7);padding:10px;border-radius:10px;border:1px solid rgba(148,163,184,0.2);">
              <div style="font-weight:700;margin-bottom:6px;color:#cbd5e1;">Free</div>
              <ul style="padding-left:16px;color:#94a3b8;line-height:1.5;">
                <li>Major Pentatonic scale</li>
                <li>Day &amp; Night pond themes</li>
                <li>10 &amp; 20 min bedtime timers</li>
                <li>Pond, Sky &amp; Underwater worlds</li>
              </ul>
            </div>
            <div style="background:rgba(14,116,144,0.25);padding:10px;border-radius:10px;border:1px solid rgba(125,211,252,0.35);">
              <div style="font-weight:700;margin-bottom:6px;color:#7dd3fc;">Ripple Pro</div>
              <ul style="padding-left:16px;color:#e2e8f0;line-height:1.5;">
                <li>All 6 scales (+ Tibetan Bowl, Kalimba, Rāga, Hirajoshi, Blues)</li>
                <li>30, 45 &amp; 60 min sleep timers (30s fade)</li>
                <li>Mixable Soft Rain, Crickets &amp; Wind</li>
              </ul>
            </div>
          </div>
          <a id="sheet-checkout-link" href="${getCheckoutUrl()}" target="_blank" rel="noopener noreferrer" class="choice-btn selected" style="display:block;text-align:center;text-decoration:none;margin-bottom:10px;">Unlock Lifetime Pass — ₹249 / $4.99</a>
          <div style="display:flex;gap:8px;align-items:center;margin-bottom:8px;">
            <input id="sheet-key-input" type="text" placeholder="RIPPLE-XXXX-XXXX-XXXX" aria-label="License key" style="flex:1;min-height:38px;padding:6px 10px;border-radius:8px;border:1px solid rgba(148,163,184,0.35);background:#0f172a;color:#f8fafc;font-size:13px;" />
            <button type="button" id="sheet-key-activate" class="choice-btn selected">Activate</button>
          </div>
          <div id="sheet-key-msg" style="font-size:12px;color:#fda4af;min-height:16px;margin-bottom:6px;"></div>
          <p style="font-size:11px;color:#94a3b8;line-height:1.45;">Instant license key delivered via email. Refunds &amp; support: <a href="mailto:ombajare31@gmail.com" style="color:#7dd3fc;">ombajare31@gmail.com</a></p>
        </div>
      `;
      document.body.appendChild(sheetEl);

      sheetEl.addEventListener("pointerdown", (e) => e.stopPropagation());
      sheetEl.addEventListener("click", (e) => {
        e.stopPropagation();
        if (e.target === sheetEl) closeUpgradeSheet();
      });
      sheetEl.querySelector("#sheet-close-pro")?.addEventListener("click", closeUpgradeSheet);
      sheetEl.addEventListener("keydown", (e) => {
        if ((e as KeyboardEvent).key === "Escape") closeUpgradeSheet();
      });
      sheetEl.querySelector("#sheet-key-activate")?.addEventListener("click", () => {
        void activateKey(
          sheetEl?.querySelector<HTMLInputElement>("#sheet-key-input") ?? null,
          sheetEl?.querySelector<HTMLElement>("#sheet-key-msg") ?? null,
          closeUpgradeSheet,
        );
      });
    }

    const note = sheetEl.querySelector("#sheet-feature-note");
    if (note) note.textContent = `${featureLabel} is part of Ripple Pro.`;
    sheetEl.hidden = false;
    sheetEl.querySelector<HTMLInputElement>("#sheet-key-input")?.focus();
  }

  function syncAmbientUi(): void {
    const pct = `${Math.round(ambientPrefs.volume * 100)}%`;
    const ambSlider = document.getElementById("slider-ambient-volume") as HTMLInputElement | null;
    const ambVal = document.getElementById("label-ambient-volume");
    if (ambSlider) ambSlider.value = String(Math.round(ambientPrefs.volume * 100));
    if (ambVal) ambVal.textContent = pct;

    popover?.querySelectorAll<HTMLButtonElement>("[data-ambient]").forEach((btn) => {
      const track = btn.dataset.ambient as AmbientTrackId;
      const on = state.isPro ? track === ambientPrefs.track : track === "off";
      btn.classList.toggle("selected", on);
      btn.setAttribute("aria-pressed", String(on));
    });
  }

  function syncLockGroup(selector: string, isLocked: (btn: HTMLButtonElement) => boolean): void {
    popover?.querySelectorAll<HTMLButtonElement>(selector).forEach((btn) => {
      const locked = !state.isPro && isLocked(btn);
      btn.classList.toggle("pro-locked", locked);
      btn.dataset.locked = locked ? "1" : "0";
    });
  }

  function syncProUi(): void {
    document.documentElement.classList.toggle("ripple-pro", state.isPro);
    if (proStatusBadge) proStatusBadge.textContent = state.isPro ? "Ripple Pro Active ✨" : "Free";
    if (proCard) proCard.hidden = state.isPro;

    syncLockGroup("[data-scale]", (b) => isProScale(b.dataset.scale ?? ""));
    syncLockGroup("[data-sleep]", (b) => isProSleepMinutes(Number(b.dataset.sleep)));
    syncLockGroup("[data-ambient]", (b) =>
      isProAmbientTrack((b.dataset.ambient ?? "off") as AmbientTrackId),
    );
    syncAmbientUi();
  }

  function gateProClick(e: Event, featureName: string, label: string): void {
    e.preventDefault();
    e.stopImmediatePropagation();
    rippleEvents.emit("track", { name: "pro_feature_clicked", props: { feature_name: featureName } });
    openUpgradeSheet(label);
  }

  popover?.addEventListener(
    "click",
    (e) => {
      if (state.isPro) return;
      const target = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>("button");
      if (!target) return;
      const label = target.textContent?.replace("🔒", "").trim() ?? "";

      const scaleId = target.dataset.scale;
      if (scaleId && isProScale(scaleId)) {
        gateProClick(e, `scale_${scaleId}`, label || scaleId);
        return;
      }
      if (target.dataset.sleep !== undefined) {
        const mins = Number(target.dataset.sleep);
        if (isProSleepMinutes(mins)) {
          gateProClick(e, `sleep_timer_${mins}m`, `${mins} min Bedtime Timer`);
          return;
        }
      }
      const amb = target.dataset.ambient as AmbientTrackId | undefined;
      if (amb && isProAmbientTrack(amb)) {
        gateProClick(e, `ambient_${amb}`, `Ambient: ${label || amb}`);
      }
    },
    true,
  );

  popover?.querySelectorAll<HTMLButtonElement>("[data-ambient]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const track = (btn.dataset.ambient ?? "off") as AmbientTrackId;
      if (!state.isPro && isProAmbientTrack(track)) return;
      ambientPrefs = { ...ambientPrefs, track };
      saveAmbientPrefs(ambientPrefs);
      ambient.setTrack(track);
      syncAmbientUi();
    });
  });

  const ambSlider = document.getElementById("slider-ambient-volume") as HTMLInputElement | null;
  ambSlider?.addEventListener("input", () => {
    ambientPrefs = { ...ambientPrefs, volume: clamp01(Number(ambSlider.value) / 100) };
    saveAmbientPrefs(ambientPrefs);
    ambient.setVolume(ambientPrefs.volume);
    syncAmbientUi();
  });

  toggleKeyBtn?.addEventListener("click", () => {
    if (!keyForm) return;
    const nextHidden = !keyForm.hidden;
    keyForm.hidden = nextHidden;
    toggleKeyBtn.setAttribute("aria-expanded", String(!nextHidden));
  });

  activateBtn?.addEventListener("click", () => {
    void activateKey(keyInput, keyMsg);
  });

  document.getElementById("btn-open-pro-sheet")?.addEventListener("click", () => {
    rippleEvents.emit("track", {
      name: "pro_feature_clicked",
      props: { feature_name: "upgrade_card" },
    });
    openUpgradeSheet("Ripple Pro Lifetime Pass");
  });

  syncProUi();

  const btnPro = document.getElementById("btn-pro");
  if (btnPro?.dataset.openPending === "1") {
    delete btnPro.dataset.openPending;
    openUpgradeSheet("Ripple Pro Lifetime Pass");
  }
  if (typeof window !== "undefined") {
    window.addEventListener("ripple:open-pro", () => {
      if (btnPro) delete btnPro.dataset.openPending;
      openUpgradeSheet("Ripple Pro Lifetime Pass");
    });
  }

  const runRevalidation = () => {
    void revalidateCachedEntitlement().then((next) => {
      if (next.isPro !== state.isPro || next.licenseKey !== state.licenseKey) {
        state = next;
        if (!state.isPro) ambient.setTrack("off");
        syncProUi();

  const btnPro = document.getElementById("btn-pro");
  if (btnPro?.dataset.openPending === "1") {
    delete btnPro.dataset.openPending;
    openUpgradeSheet("Ripple Pro Lifetime Pass");
  }
  if (typeof window !== "undefined") {
    window.addEventListener("ripple:open-pro", () => {
      if (btnPro) delete btnPro.dataset.openPending;
      openUpgradeSheet("Ripple Pro Lifetime Pass");
    });
  }
      }
    });
  };
  runRevalidation();
  if (typeof window !== "undefined") {
    window.addEventListener("online", runRevalidation);
  }
}
