/**
 * entitlements.ts — Ripple Pro (Lifetime Pass) entitlement & license management.
 *
 * • Persists `{ isPro, licenseKey, lastVerifiedAt }` under `ripple_entitlements_v1`.
 * • Calls `POST /api/verify-license` for live verification (DEV-only `RIPPLE-DEV-PRO`
 *   fallback only when `import.meta.env.DEV` is true; removed in production builds).
 * • Offline-safe: keeps cached Pro unlocked in airplane mode and silently
 *   re-validates when connectivity returns, revoking if `unlocked: false`.
 */

import type { StorageLike } from "./settings.js";

export type { StorageLike };

declare const __CHECKOUT_URL__: string | undefined;

export const ENTITLEMENTS_STORAGE_KEY = "ripple_entitlements_v1";
export const DEV_PRO_KEY = "RIPPLE-DEV-PRO";
export const TIP_JAR_URL = "https://ko-fi.com/ripplepond";

export const PRO_SCALE_IDS: readonly string[] = [
  "raga_bhoopali",
  "hirajoshi",
  "blues",
  "tibetan_bowl",
  "kalimba_pentatonic",
];

export const PRO_SLEEP_MINUTES: readonly number[] = [30, 45, 60];

export type AmbientTrackId = "off" | "rain" | "crickets" | "wind";

export interface EntitlementState {
  isPro: boolean;
  licenseKey: string | null;
  lastVerifiedAt: number | null;
}

const EMPTY_ENTITLEMENT: EntitlementState = {
  isPro: false,
  licenseKey: null,
  lastVerifiedAt: null,
};

export function getCheckoutUrl(): string {
  return typeof __CHECKOUT_URL__ !== "undefined" && __CHECKOUT_URL__
    ? __CHECKOUT_URL__
    : "https://checkout.dodopayments.com/buy/pdt_0Ntq2huBRuVrSSsRceUm3?quantity=1&redirect_url=https://ripple.ombajare31.workers.dev%2F";
}

export function isProScale(scaleId: string): boolean {
  return PRO_SCALE_IDS.includes(scaleId);
}

export function isProSleepMinutes(minutes: number): boolean {
  return PRO_SLEEP_MINUTES.includes(minutes);
}

export function isProAmbientTrack(track: AmbientTrackId): boolean {
  return track !== "off";
}

function isDevBuild(): boolean {
  try {
    const env = (import.meta as unknown as { env?: { DEV?: boolean } }).env;
    return Boolean(env?.DEV);
  } catch {
    return false;
  }
}

function resolveStorage(override?: StorageLike | null): StorageLike | null {
  if (override !== undefined) return override;
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

export function loadEntitlements(storage?: StorageLike | null): EntitlementState {
  const s = resolveStorage(storage);
  if (!s) return { ...EMPTY_ENTITLEMENT };
  try {
    const raw = s.getItem(ENTITLEMENTS_STORAGE_KEY);
    if (!raw) return { ...EMPTY_ENTITLEMENT };
    const parsed = JSON.parse(raw) as Partial<EntitlementState>;
    const licenseKey =
      typeof parsed.licenseKey === "string" && parsed.licenseKey ? parsed.licenseKey : null;
    const isPro = Boolean(parsed.isPro) && licenseKey !== null;
    const lastVerifiedAt =
      typeof parsed.lastVerifiedAt === "number" && Number.isFinite(parsed.lastVerifiedAt)
        ? parsed.lastVerifiedAt
        : null;
    return { isPro, licenseKey, lastVerifiedAt };
  } catch {
    return { ...EMPTY_ENTITLEMENT };
  }
}

export function saveEntitlements(
  state: EntitlementState,
  storage?: StorageLike | null,
): EntitlementState {
  const hasKey = Boolean(state.isPro) && Boolean(state.licenseKey);
  const clean: EntitlementState = hasKey
    ? {
        isPro: true,
        licenseKey: state.licenseKey!.trim(),
        lastVerifiedAt: state.lastVerifiedAt ?? Date.now(),
      }
    : { ...EMPTY_ENTITLEMENT };
  const s = resolveStorage(storage);
  if (s) {
    try {
      s.setItem(ENTITLEMENTS_STORAGE_KEY, JSON.stringify(clean));
    } catch {
      /* private mode / quota */
    }
  }
  return clean;
}

export async function verifyLicense(
  rawKey: string,
  storage?: StorageLike | null,
  fetcher: typeof fetch = fetch,
): Promise<{ ok: boolean; state: EntitlementState; error?: string; offline?: boolean }> {
  const normalized = rawKey.trim().toUpperCase();
  if (!normalized) {
    return { ok: false, state: loadEntitlements(storage), error: "Enter a license key." };
  }

  // Dev-only convenience key; stripped from production builds via import.meta.env.DEV.
  if (isDevBuild() && normalized === DEV_PRO_KEY) {
    const state = saveEntitlements(
      { isPro: true, licenseKey: normalized, lastVerifiedAt: Date.now() },
      storage,
    );
    return { ok: true, state };
  }

  try {
    const res = await fetcher("/api/verify-license", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key: normalized }),
    });
    const data = res.ok ? ((await res.json()) as { unlocked?: boolean }) : null;
    if (data?.unlocked) {
      const state = saveEntitlements(
        { isPro: true, licenseKey: normalized, lastVerifiedAt: Date.now() },
        storage,
      );
      return { ok: true, state };
    }

    const current = loadEntitlements(storage);
    const nextState =
      current.licenseKey === normalized || current.isPro
        ? saveEntitlements(EMPTY_ENTITLEMENT, storage)
        : current;
    return {
      ok: false,
      state: nextState,
      error: "Invalid or revoked license key.",
    };
  } catch {
    const cached = loadEntitlements(storage);
    if (cached.isPro && cached.licenseKey === normalized) {
      return { ok: true, state: cached, offline: true };
    }
    return {
      ok: false,
      state: cached,
      offline: true,
      error: "Offline — try again when connected.",
    };
  }
}

export async function revalidateCachedEntitlement(
  storage?: StorageLike | null,
  fetcher: typeof fetch = fetch,
): Promise<EntitlementState> {
  const cached = loadEntitlements(storage);
  if (!cached.isPro || !cached.licenseKey) return cached;
  if (isDevBuild() && cached.licenseKey === DEV_PRO_KEY) return cached;
  if (typeof navigator !== "undefined" && navigator.onLine === false) return cached;

  const res = await verifyLicense(cached.licenseKey, storage, fetcher);
  return res.state;
}

export async function claimLicenseByPaymentId(
  paymentId: string,
  storage?: StorageLike | null,
  fetcher: typeof fetch = fetch,
  delayMs = 1500,
): Promise<{ ok: boolean; state: EntitlementState }> {
  const id = paymentId.trim();
  if (!id || id.length > 128) {
    return { ok: false, state: loadEntitlements(storage) };
  }

  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const res = await fetcher(`/api/claim-license?payment_id=${encodeURIComponent(id)}`);
      if (res.status === 200) {
        const data = (await res.json()) as { unlocked?: boolean; license_key?: string };
        if (data.unlocked && data.license_key) {
          const state = saveEntitlements(
            { isPro: true, licenseKey: data.license_key, lastVerifiedAt: Date.now() },
            storage,
          );
          return { ok: true, state };
        }
        break;
      }
      if (res.status === 202 && attempt < 4) {
        await new Promise((r) => setTimeout(r, delayMs));
        continue;
      }
      break;
    } catch {
      break;
    }
  }
  return { ok: false, state: loadEntitlements(storage) };
}

export interface UrlEntitlementResult extends EntitlementState {
  justClaimed?: boolean;
}

export async function initEntitlementsFromUrl(
  storage?: StorageLike | null,
  fetcher: typeof fetch = fetch,
  claimDelayMs = 1500,
): Promise<UrlEntitlementResult> {
  if (typeof window !== "undefined") {
    try {
      const url = new URL(window.location.href);
      const paymentId = url.searchParams.get("payment_id");
      const status = url.searchParams.get("status");
      if (paymentId && status !== "failed") {
        const res = await claimLicenseByPaymentId(paymentId, storage, fetcher, claimDelayMs);
        if (res.ok) {
          url.searchParams.delete("payment_id");
          url.searchParams.delete("status");
          const cleanSearch = url.searchParams.toString();
          const nextUrl = `${url.pathname}${cleanSearch ? `?${cleanSearch}` : ""}${url.hash}`;
          window.history.replaceState(null, "", nextUrl);
          return { ...res.state, justClaimed: true };
        }
      }

      const key = url.searchParams.get("key");
      if (key) {
        const res = await verifyLicense(key, storage, fetcher);
        url.searchParams.delete("key");
        const cleanSearch = url.searchParams.toString();
        const nextUrl = `${url.pathname}${cleanSearch ? `?${cleanSearch}` : ""}${url.hash}`;
        window.history.replaceState(null, "", nextUrl);
        if (res.ok) return res.state;
      }
    } catch {
      /* ignore malformed URL */
    }
  }
  return loadEntitlements(storage);
}
