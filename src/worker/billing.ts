/**
 * worker/billing.ts — Web-Standards HMAC-SHA256 webhook signature verification
 * and isolated provider payload parser (Dodo Payments / Polar compatible).
 */

export type BillingEventKind = "payment.succeeded" | "payment.refunded" | "license.revoked" | "ignored";

export interface NormalizedBillingEvent {
  kind: BillingEventKind;
  providerPaymentId: string;
  email: string;
  licenseKey: string | null;
}

const KEY_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function generateRippleLicenseKey(): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  const chars = Array.from(bytes, (b) => KEY_ALPHABET[b % KEY_ALPHABET.length]!);
  return `RIPPLE-${chars.slice(0, 4).join("")}-${chars.slice(4, 8).join("")}-${chars.slice(8, 12).join("")}`;
}

export function sanitizeLicenseKey(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw.trim().toUpperCase().slice(0, 64);
}

function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i]! ^ b[i]!;
  }
  return diff === 0;
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function toBase64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]!);
  return btoa(bin);
}

function decodeWebhookSecret(secret: string): Uint8Array<ArrayBuffer> {
  if (secret.startsWith("whsec_")) {
    try {
      const bin = atob(secret.slice(6));
      const out = new Uint8Array(new ArrayBuffer(bin.length));
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    } catch {
      /* fall back to raw UTF-8 if not valid base64 */
    }
  }
  return new TextEncoder().encode(secret) as Uint8Array<ArrayBuffer>;
}

export async function signHmacSha256(secret: string, message: string): Promise<Uint8Array> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    decodeWebhookSecret(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(message));
  return new Uint8Array(sig);
}

/**
 * Verifies Standard Webhooks (`webhook-id`, `webhook-timestamp`, `webhook-signature`
 * with `v1,<base64>`) as used by Dodo Payments / Polar, or raw hex/sha256=<hex>
 * in `x-webhook-signature` / `webhook-signature`.
 */
export async function verifyWebhookSignature(
  rawBody: string,
  headers: Headers,
  secret: string | undefined,
): Promise<boolean> {
  if (!secret) return false;
  const sigHeader =
    headers.get("webhook-signature") ??
    headers.get("x-webhook-signature") ??
    headers.get("x-signature") ??
    "";
  if (!sigHeader) return false;

  const webhookId = headers.get("webhook-id");
  const webhookTs = headers.get("webhook-timestamp");
  const signedPayload = webhookId && webhookTs ? `${webhookId}.${webhookTs}.${rawBody}` : rawBody;

  const expected = await signHmacSha256(secret, signedPayload);
  const expectedHex = toHex(expected);
  const expectedB64 = toBase64(expected);
  const enc = new TextEncoder();

  // Standard Webhooks supports space-delimited `v1,<b64>` tokens
  for (const part of sigHeader.split(/\s+/)) {
    const token = part.trim();
    if (!token) continue;
    if (token.startsWith("v1,")) {
      const candidate = token.slice(3);
      if (timingSafeEqualBytes(enc.encode(candidate), enc.encode(expectedB64))) {
        return true;
      }
    } else {
      const hex = token.startsWith("sha256=") ? token.slice(7).toLowerCase() : token.toLowerCase();
      if (timingSafeEqualBytes(enc.encode(hex), enc.encode(expectedHex))) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Isolated provider payload parser (Dodo Payments / Polar).
 * Switching billing providers only requires adjusting this function.
 */
export function parseBillingWebhook(raw: unknown): NormalizedBillingEvent | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const type = String(obj.type ?? obj.event ?? "");
  const data = (obj.data && typeof obj.data === "object" ? obj.data : obj) as Record<string, unknown>;

  const providerPaymentId = String(
    data.payment_id ?? data.paymentId ?? data.order_id ?? data.id ?? "",
  ).trim();
  if (!providerPaymentId) return null;

  const customer =
    data.customer && typeof data.customer === "object"
      ? (data.customer as Record<string, unknown>)
      : null;
  const email = String(
    data.customer_email ?? data.email ?? customer?.email ?? "",
  ).trim();

  const rawKey = data.license_key ?? data.licenseKey ?? null;
  const licenseKey = rawKey ? sanitizeLicenseKey(rawKey) : null;

  if (type === "payment.succeeded" || type === "order.paid") {
    return { kind: "payment.succeeded", providerPaymentId, email, licenseKey };
  }
  if (type === "payment.refunded" || type === "order.refunded" || type === "refund.succeeded") {
    return { kind: "payment.refunded", providerPaymentId, email, licenseKey };
  }
  if (type === "license.revoked" || type === "subscription.revoked") {
    return { kind: "license.revoked", providerPaymentId, email, licenseKey };
  }
  return { kind: "ignored", providerPaymentId, email, licenseKey };
}
