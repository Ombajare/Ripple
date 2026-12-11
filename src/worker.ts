/**
 * worker.ts — Cloudflare Worker entrypoint for `/api/*` routes.
 *
 * Static assets are served directly by Cloudflare Workers Static Assets
 * (`run_worker_first: ["/api/*"]` in wrangler.json), so viral static traffic
 * never invokes this Worker.
 */

import {
  generateRippleLicenseKey,
  parseBillingWebhook,
  sanitizeLicenseKey,
  verifyWebhookSignature,
} from "./worker/billing.js";

export interface D1PreparedStatementLike {
  bind(...values: unknown[]): D1PreparedStatementLike;
  first<T = Record<string, unknown>>(colName?: string): Promise<T | null>;
  run(): Promise<{ success: boolean }>;
}

export interface D1DatabaseLike {
  prepare(query: string): D1PreparedStatementLike;
}

export interface KVNamespaceLike {
  get(key: string): Promise<string | null>;
  put(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
}

export interface R2ObjectBodyLike {
  body: ReadableStream | null;
  httpEtag?: string;
  size?: number;
}

export interface R2BucketLike {
  get(key: string): Promise<R2ObjectBodyLike | null>;
}

export interface WorkerEnv {
  ASSETS?: { fetch(request: Request): Promise<Response> };
  DB?: D1DatabaseLike;
  PRO_LICENSES?: KVNamespaceLike;
  AUDIO_BUCKET?: R2BucketLike;
  BILLING_WEBHOOK_SECRET?: string;
  RESEND_API_KEY?: string;
  RESEND_FROM_EMAIL?: string;
  APP_BASE_URL?: string;
  fetcher?: typeof fetch;
}

const PRO_PACKS = ["scales", "timers", "ambient"] as const;
const ALLOWED_AUDIO_TRACKS = new Set(["rain", "crickets", "wind"]);
const LICENSE_KEY_PATTERN = /^RIPPLE-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/;

function isValidKeyFormat(key: string): boolean {
  return LICENSE_KEY_PATTERN.test(key) || key === "RIPPLE-DEV-PRO";
}

function getAllowedOrigin(request: Request, env: WorkerEnv): string | null {
  const origin = request.headers.get("Origin");
  if (!origin) return null;
  try {
    const parsed = new URL(origin);
    if (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1") {
      return origin;
    }
    if (env.APP_BASE_URL) {
      const baseOrigin = new URL(env.APP_BASE_URL).origin;
      if (origin === baseOrigin) return origin;
    }
  } catch {
    /* ignore invalid origin */
  }
  return null;
}

function withCors(response: Response, allowedOrigin: string | null): Response {
  if (!allowedOrigin) return response;
  const headers = new Headers(response.headers);
  headers.set("Access-Control-Allow-Origin", allowedOrigin);
  headers.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  headers.set("Access-Control-Allow-Headers", "Content-Type, X-Ripple-License");
  headers.set("Vary", "Origin");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

async function sendLicenseEmail(
  env: WorkerEnv,
  email: string,
  licenseKey: string,
): Promise<void> {
  if (!env.RESEND_API_KEY || !env.RESEND_FROM_EMAIL || !email) return;
  const baseUrl = (env.APP_BASE_URL || "https://ripple.pages.dev").replace(/\/+$/, "");
  const unlockUrl = `${baseUrl}/?key=${encodeURIComponent(licenseKey)}`;
  const doFetch = env.fetcher ?? fetch;

  try {
    const res = await doFetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: env.RESEND_FROM_EMAIL,
        to: [email],
        subject: "Your Ripple Pro Lifetime Pass",
        html: `<p>Thank you for supporting Ripple!</p>
<p>Your license key: <strong>${licenseKey}</strong></p>
<p><a href="${unlockUrl}">Click here for one-tap unlock</a></p>`,
      }),
    });
    if (!res.ok) {
      console.warn("[resend] email delivery returned non-2xx:", res.status);
    }
  } catch {
    console.warn("[resend] email delivery failed");
  }
}

async function handleBillingWebhook(request: Request, env: WorkerEnv): Promise<Response> {
  const rawBody = await request.text();
  const valid = await verifyWebhookSignature(rawBody, request.headers, env.BILLING_WEBHOOK_SECRET);
  if (!valid) {
    return Response.json({ error: "Invalid webhook signature" }, { status: 401 });
  }

  let parsedBody: unknown;
  try {
    parsedBody = JSON.parse(rawBody);
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const event = parseBillingWebhook(parsedBody);
  if (!event) {
    return Response.json({ error: "Malformed webhook payload" }, { status: 400 });
  }

  if (event.kind === "ignored") {
    return Response.json({ ok: true, ignored: true });
  }

  const nowIso = new Date().toISOString();

  if (event.kind === "payment.succeeded") {
    if (!env.DB || !env.PRO_LICENSES) {
      return Response.json({ error: "Storage bindings unavailable" }, { status: 500 });
    }

    const existing = await env.DB.prepare(
      "SELECT id, license_key, status FROM licenses WHERE provider_payment_id = ? LIMIT 1",
    )
      .bind(event.providerPaymentId)
      .first<{ id: string; license_key: string; status: string }>();

    if (existing) {
      return Response.json({ ok: true, idempotent: true });
    }

    const licenseKey = event.licenseKey || generateRippleLicenseKey();
    const id = crypto.randomUUID();

    await env.DB.prepare(
      "INSERT INTO licenses (id, license_key, email, provider_payment_id, status, created_at, updated_at) VALUES (?, ?, ?, ?, 'active', ?, ?)",
    )
      .bind(id, licenseKey, event.email, event.providerPaymentId, nowIso, nowIso)
      .run();

    await env.PRO_LICENSES.put(licenseKey, "active");
    await sendLicenseEmail(env, event.email, licenseKey);

    return Response.json({ ok: true });
  }

  // payment.refunded or license.revoked
  if (!env.DB || !env.PRO_LICENSES) {
    return Response.json({ error: "Storage bindings unavailable" }, { status: 500 });
  }

  const record = await env.DB.prepare(
    "SELECT license_key FROM licenses WHERE provider_payment_id = ? OR license_key = ? LIMIT 1",
  )
    .bind(event.providerPaymentId, event.licenseKey ?? "")
    .first<{ license_key: string }>();

  if (record?.license_key) {
    await env.DB.prepare(
      "UPDATE licenses SET status = 'revoked', updated_at = ? WHERE license_key = ?",
    )
      .bind(nowIso, record.license_key)
      .run();
    await env.PRO_LICENSES.delete(record.license_key);
  }

  return Response.json({ ok: true, revoked: Boolean(record?.license_key) });
}

async function handleVerifyLicense(request: Request, env: WorkerEnv): Promise<Response> {
  let body: { key?: unknown };
  try {
    body = (await request.json()) as { key?: unknown };
  } catch {
    return Response.json({ unlocked: false }, { status: 400 });
  }

  const key = sanitizeLicenseKey(body.key);
  if (!key || !isValidKeyFormat(key)) {
    return Response.json({ unlocked: false }, { status: 400 });
  }

  const kvStatus = env.PRO_LICENSES ? await env.PRO_LICENSES.get(key) : null;
  if (kvStatus === "active") {
    return Response.json({ unlocked: true, packs: [...PRO_PACKS] });
  }

  if (env.DB) {
    const row = await env.DB.prepare(
      "SELECT status FROM licenses WHERE license_key = ? LIMIT 1",
    )
      .bind(key)
      .first<{ status: string }>();

    if (row?.status === "active") {
      await env.PRO_LICENSES?.put(key, "active");
      return Response.json({ unlocked: true, packs: [...PRO_PACKS] });
    }
  }

  return Response.json({ unlocked: false });
}

async function handleClaimLicense(request: Request, env: WorkerEnv): Promise<Response> {
  const url = new URL(request.url);
  const paymentId = (url.searchParams.get("payment_id") ?? "").trim();
  if (!paymentId || paymentId.length > 128) {
    return Response.json({ unlocked: false }, { status: 400 });
  }

  if (!env.DB) {
    return Response.json({ error: "Database unavailable" }, { status: 500 });
  }

  const row = await env.DB.prepare(
    "SELECT license_key, status FROM licenses WHERE provider_payment_id = ? LIMIT 1",
  )
    .bind(paymentId)
    .first<{ license_key: string; status: string }>();

  if (!row) {
    return Response.json({ pending: true }, { status: 202 });
  }

  if (row.status === "active") {
    return Response.json(
      { unlocked: true, license_key: row.license_key, packs: [...PRO_PACKS] },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  }

  return Response.json({ unlocked: false }, { status: 404 });
}

async function handleAudioStream(
  request: Request,
  env: WorkerEnv,
  track: string,
): Promise<Response> {
  if (!ALLOWED_AUDIO_TRACKS.has(track)) {
    return Response.json({ error: "Track not found" }, { status: 404 });
  }

  const url = new URL(request.url);
  const rawKey = request.headers.get("X-Ripple-License") ?? url.searchParams.get("key") ?? "";
  const key = sanitizeLicenseKey(rawKey);
  if (!key) {
    return Response.json({ error: "License required" }, { status: 403 });
  }

  const kvStatus = env.PRO_LICENSES ? await env.PRO_LICENSES.get(key) : null;
  if (kvStatus !== "active") {
    return Response.json({ error: "Invalid or inactive license" }, { status: 403 });
  }

  if (!env.AUDIO_BUCKET) {
    return Response.json({ error: "Audio storage unavailable" }, { status: 404 });
  }

  let obj = await env.AUDIO_BUCKET.get(`audio/${track}.mp3`);
  let contentType = "audio/mpeg";
  if (!obj) {
    obj = await env.AUDIO_BUCKET.get(`audio/${track}.ogg`);
    contentType = "audio/ogg";
  }
  if (!obj || !obj.body) {
    return Response.json({ error: "Audio file not found" }, { status: 404 });
  }

  const headers = new Headers({
    "Content-Type": contentType,
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, max-age=3600",
  });
  if (obj.httpEtag) headers.set("ETag", obj.httpEtag);
  if (typeof obj.size === "number") headers.set("Content-Length", String(obj.size));

  return new Response(obj.body, { status: 200, headers });
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url);
    const allowedOrigin = getAllowedOrigin(request, env);

    if (url.pathname.startsWith("/api/") && request.method === "OPTIONS") {
      if (!allowedOrigin) {
        return new Response(null, { status: 403 });
      }
      return withCors(new Response(null, { status: 204 }), allowedOrigin);
    }

    if (url.pathname === "/api/health" && request.method === "GET") {
      return withCors(
        Response.json({ ok: true }, { status: 200, headers: { "Cache-Control": "no-store" } }),
        allowedOrigin,
      );
    }

    if (url.pathname === "/api/webhooks/billing" && request.method === "POST") {
      return handleBillingWebhook(request, env);
    }

    if (url.pathname === "/api/verify-license" && request.method === "POST") {
      return withCors(await handleVerifyLicense(request, env), allowedOrigin);
    }

    if (url.pathname === "/api/claim-license" && request.method === "GET") {
      return withCors(await handleClaimLicense(request, env), allowedOrigin);
    }

    if (url.pathname.startsWith("/api/audio/") && request.method === "GET") {
      const track = url.pathname.slice("/api/audio/".length);
      return withCors(await handleAudioStream(request, env, track), allowedOrigin);
    }

    if (url.pathname.startsWith("/api/")) {
      return withCors(Response.json({ error: "Not found" }, { status: 404 }), allowedOrigin);
    }

    if (env.ASSETS) {
      if (url.pathname === "/pricing" || url.pathname === "/pricing/") {
        const pricingUrl = new URL("/pricing.html", url.origin);
        return env.ASSETS.fetch(new Request(pricingUrl.toString(), request));
      }
      return env.ASSETS.fetch(request);
    }

    return new Response("Not found", { status: 404 });
  },
};
