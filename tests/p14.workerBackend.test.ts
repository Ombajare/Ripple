import { describe, it, expect, vi } from "vitest";
import worker, {
  type D1DatabaseLike,
  type KVNamespaceLike,
  type R2BucketLike,
  type WorkerEnv,
} from "../src/worker.js";
import { signHmacSha256 } from "../src/worker/billing.js";

interface LicenseRow {
  id: string;
  license_key: string;
  email: string;
  provider_payment_id: string;
  status: string;
  created_at: string;
  updated_at: string;
}

function createMockD1(): { db: D1DatabaseLike; rows: LicenseRow[] } {
  const rows: LicenseRow[] = [];
  const db: D1DatabaseLike = {
    prepare(query: string) {
      let args: unknown[] = [];
      const stmt = {
        bind(...values: unknown[]) {
          args = values;
          return stmt;
        },
        async first<T = Record<string, unknown>>() {
          if (query.includes("WHERE provider_payment_id = ? LIMIT 1")) {
            const found = rows.find((r) => r.provider_payment_id === args[0]);
            return (found ?? null) as T | null;
          }
          if (query.includes("WHERE provider_payment_id = ? OR license_key = ?")) {
            const found = rows.find(
              (r) => r.provider_payment_id === args[0] || r.license_key === args[1],
            );
            return (found ?? null) as T | null;
          }
          if (query.includes("WHERE license_key = ? LIMIT 1")) {
            const found = rows.find((r) => r.license_key === args[0]);
            return (found ?? null) as T | null;
          }
          return null;
        },
        async run() {
          if (query.startsWith("INSERT INTO licenses")) {
            rows.push({
              id: String(args[0]),
              license_key: String(args[1]),
              email: String(args[2]),
              provider_payment_id: String(args[3]),
              status: "active",
              created_at: String(args[4]),
              updated_at: String(args[5]),
            });
          } else if (query.startsWith("UPDATE licenses SET status = 'revoked'")) {
            const row = rows.find((r) => r.license_key === args[1]);
            if (row) {
              row.status = "revoked";
              row.updated_at = String(args[0]);
            }
          }
          return { success: true };
        },
      };
      return stmt;
    },
  };
  return { db, rows };
}

function createMockKv(): { kv: KVNamespaceLike; map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    kv: {
      get: async (k) => map.get(k) ?? null,
      put: async (k, v) => {
        map.set(k, v);
      },
      delete: async (k) => {
        map.delete(k);
      },
    },
  };
}

function createMockR2(files: Record<string, string>): R2BucketLike {
  return {
    async get(key: string) {
      const content = files[key];
      if (content === undefined) return null;
      const bytes = new TextEncoder().encode(content);
      return {
        body: new ReadableStream({
          start(controller) {
            controller.enqueue(bytes);
            controller.close();
          },
        }),
        httpEtag: '"etag-1"',
        size: bytes.byteLength,
      };
    },
  };
}

function toBase64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]!);
  return btoa(bin);
}

describe("Phase 12 — Cloudflare Worker Backend (D1, KV, R2, Resend)", () => {
  it("rejects invalid webhook signatures with 401", async () => {
    const { db } = createMockD1();
    const { kv } = createMockKv();
    const env: WorkerEnv = { DB: db, PRO_LICENSES: kv, BILLING_WEBHOOK_SECRET: "whsec_test" };

    const req = new Request("https://example.com/api/webhooks/billing", {
      method: "POST",
      headers: { "webhook-signature": "v1,bad_sig" },
      body: JSON.stringify({ type: "payment.succeeded", data: { payment_id: "pay_1", email: "a@b.com" } }),
    });
    const res = await worker.fetch(req, env);
    expect(res.status).toBe(401);
  });

  it("handles payment.succeeded with idempotency, D1, KV, Resend email, and revocation", async () => {
    const { db, rows } = createMockD1();
    const { kv, map } = createMockKv();
    const emailFetch = vi.fn(async () => new Response(JSON.stringify({ id: "em_1" }), { status: 200 }));
    // Standard Webhooks base64-encoded secret with whsec_ prefix
    const secret = `whsec_${btoa("super_secret_webhook_key_bytes")}`;

    const env: WorkerEnv = {
      DB: db,
      PRO_LICENSES: kv,
      BILLING_WEBHOOK_SECRET: secret,
      RESEND_API_KEY: "re_test_123",
      RESEND_FROM_EMAIL: "Ripple <hi@example.com>",
      APP_BASE_URL: "https://ripple.example.com",
      fetcher: emailFetch as unknown as typeof fetch,
    };

    const payload = JSON.stringify({
      type: "payment.succeeded",
      data: { payment_id: "pay_100", customer_email: "parent@example.com" },
    });
    const wid = "msg_1";
    const wts = "1700000000";
    const sigB64 = toBase64(await signHmacSha256(secret, `${wid}.${wts}.${payload}`));

    const makeReq = (body: string) =>
      new Request("https://example.com/api/webhooks/billing", {
        method: "POST",
        headers: {
          "webhook-id": wid,
          "webhook-timestamp": wts,
          "webhook-signature": `v1,${sigB64}`,
        },
        body,
      });

    // First delivery creates license, populates KV, sends email
    const r1 = await worker.fetch(makeReq(payload), env);
    expect(r1.status).toBe(200);
    expect(rows.length).toBe(1);
    const key = rows[0]!.license_key;
    expect(key).toMatch(/^RIPPLE-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect(map.get(key)).toBe("active");
    expect(emailFetch).toHaveBeenCalledTimes(1);

    // Duplicate webhook is idempotent (no second row, no second email)
    const r2 = await worker.fetch(makeReq(payload), env);
    expect(r2.status).toBe(200);
    expect(await r2.json()).toEqual({ ok: true, idempotent: true });
    expect(rows.length).toBe(1);
    expect(emailFetch).toHaveBeenCalledTimes(1);

    // Revocation updates D1 and deletes KV entry
    const revokePayload = JSON.stringify({
      type: "payment.refunded",
      data: { payment_id: "pay_100" },
    });
    const revokeSig = toBase64(await signHmacSha256(secret, `${wid}.${wts}.${revokePayload}`));
    const r3 = await worker.fetch(
      new Request("https://example.com/api/webhooks/billing", {
        method: "POST",
        headers: { "webhook-id": wid, "webhook-timestamp": wts, "webhook-signature": `v1,${revokeSig}` },
        body: revokePayload,
      }),
      env,
    );
    expect(r3.status).toBe(200);
    expect(rows[0]!.status).toBe("revoked");
    expect(map.has(key)).toBe(false);
  });

  it("verifies licenses via KV hit, D1 fallback with KV backfill, and rejects revoked keys", async () => {
    const { db, rows } = createMockD1();
    const { kv, map } = createMockKv();
    const env: WorkerEnv = { DB: db, PRO_LICENSES: kv };

    // Seed active row in D1 only (KV miss)
    rows.push({
      id: "1",
      license_key: "RIPPLE-AAAA-BBBB-CCCC",
      email: "a@b.com",
      provider_payment_id: "p1",
      status: "active",
      created_at: "2026-01-01",
      updated_at: "2026-01-01",
    });
    // Seed revoked row
    rows.push({
      id: "2",
      license_key: "RIPPLE-DEAD-BEEF-0000",
      email: "c@d.com",
      provider_payment_id: "p2",
      status: "revoked",
      created_at: "2026-01-01",
      updated_at: "2026-01-01",
    });

    // D1 fallback + KV backfill
    const res1 = await worker.fetch(
      new Request("https://example.com/api/verify-license", {
        method: "POST",
        body: JSON.stringify({ key: "ripple-aaaa-bbbb-cccc" }),
      }),
      env,
    );
    expect(await res1.json()).toEqual({ unlocked: true, packs: ["scales", "timers", "ambient"] });
    expect(map.get("RIPPLE-AAAA-BBBB-CCCC")).toBe("active");

    // KV hit
    const res2 = await worker.fetch(
      new Request("https://example.com/api/verify-license", {
        method: "POST",
        body: JSON.stringify({ key: "RIPPLE-AAAA-BBBB-CCCC" }),
      }),
      env,
    );
    expect(await res2.json()).toEqual({ unlocked: true, packs: ["scales", "timers", "ambient"] });

    // Revoked key rejected
    const res3 = await worker.fetch(
      new Request("https://example.com/api/verify-license", {
        method: "POST",
        body: JSON.stringify({ key: "RIPPLE-DEAD-BEEF-0000" }),
      }),
      env,
    );
    expect(await res3.json()).toEqual({ unlocked: false });
  });

  it("gates /api/audio/:track by license in KV and streams R2 audio for valid tracks", async () => {
    const { kv, map } = createMockKv();
    map.set("RIPPLE-GOOD-1111-2222", "active");
    const r2 = createMockR2({ "audio/rain.mp3": "FAKE_MP3_BYTES" });
    const env: WorkerEnv = { PRO_LICENSES: kv, AUDIO_BUCKET: r2 };

    // Unauthorized
    const unauth = await worker.fetch(new Request("https://example.com/api/audio/rain"), env);
    expect(unauth.status).toBe(403);

    // Invalid track slug
    const badTrack = await worker.fetch(
      new Request("https://example.com/api/audio/invalid", {
        headers: { "X-Ripple-License": "RIPPLE-GOOD-1111-2222" },
      }),
      env,
    );
    expect(badTrack.status).toBe(404);

    // Authorized stream via header
    const okRes = await worker.fetch(
      new Request("https://example.com/api/audio/rain", {
        headers: { "X-Ripple-License": "RIPPLE-GOOD-1111-2222" },
      }),
      env,
    );
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get("Content-Type")).toBe("audio/mpeg");
    expect(okRes.headers.get("Accept-Ranges")).toBe("bytes");
    expect(await okRes.text()).toBe("FAKE_MP3_BYTES");
  });

  it("enforces CORS allowlist and rejects malformed license keys with 400", async () => {
    const { db } = createMockD1();
    const { kv } = createMockKv();
    const env: WorkerEnv = { DB: db, PRO_LICENSES: kv, APP_BASE_URL: "https://ripple.example.com" };

    // Disallowed origin preflight -> 403
    const badCors = await worker.fetch(
      new Request("https://ripple.example.com/api/verify-license", {
        method: "OPTIONS",
        headers: { Origin: "https://evil.example.com" },
      }),
      env,
    );
    expect(badCors.status).toBe(403);

    // Allowed origin preflight -> 204 with CORS headers
    const okCors = await worker.fetch(
      new Request("https://ripple.example.com/api/verify-license", {
        method: "OPTIONS",
        headers: { Origin: "https://ripple.example.com" },
      }),
      env,
    );
    expect(okCors.status).toBe(204);
    expect(okCors.headers.get("Access-Control-Allow-Origin")).toBe("https://ripple.example.com");

    // Malformed key rejected with 400 before hitting KV/D1
    const malformed = await worker.fetch(
      new Request("https://ripple.example.com/api/verify-license", {
        method: "POST",
        body: JSON.stringify({ key: "bad-key-format" }),
      }),
      env,
    );
    expect(malformed.status).toBe(400);
    expect(await malformed.json()).toEqual({ unlocked: false });
  });

  it("handles GET /api/claim-license (200 active, 202 pending, 404 revoked) and non-blocking Resend 403", async () => {
    const { db, rows } = createMockD1();
    const { kv } = createMockKv();
    const secret = "whsec_dGVzdF9zZWNyZXQ=";
    const failingResend = vi.fn(async () => new Response("Forbidden", { status: 403 }));

    const env: WorkerEnv = {
      DB: db,
      PRO_LICENSES: kv,
      BILLING_WEBHOOK_SECRET: secret,
      RESEND_API_KEY: "re_test",
      RESEND_FROM_EMAIL: "onboarding@resend.dev",
      fetcher: failingResend as unknown as typeof fetch,
    };

    // Pending before webhook arrives -> 202
    const pendingRes = await worker.fetch(
      new Request("https://example.com/api/claim-license?payment_id=pay_claim_1"),
      env,
    );
    expect(pendingRes.status).toBe(202);
    expect(await pendingRes.json()).toEqual({ pending: true });

    // Webhook succeeds even when Resend returns 403
    const body = JSON.stringify({
      type: "payment.succeeded",
      data: { payment_id: "pay_claim_1", customer_email: "buyer@example.com" },
    });
    const wid = "msg_c1";
    const wts = "1700000010";
    const sig = toBase64(await signHmacSha256(secret, `${wid}.${wts}.${body}`));
    const whRes = await worker.fetch(
      new Request("https://example.com/api/webhooks/billing", {
        method: "POST",
        headers: { "webhook-id": wid, "webhook-timestamp": wts, "webhook-signature": `v1,${sig}` },
        body,
      }),
      env,
    );
    expect(whRes.status).toBe(200);
    expect(rows.length).toBe(1);

    // Claim now returns 200 with license_key
    const okRes = await worker.fetch(
      new Request("https://example.com/api/claim-license?payment_id=pay_claim_1"),
      env,
    );
    expect(okRes.status).toBe(200);
    const claimed = (await okRes.json()) as { unlocked: boolean; license_key: string; packs: string[] };
    expect(claimed.unlocked).toBe(true);
    expect(claimed.license_key).toBe(rows[0]!.license_key);
    expect(claimed.packs).toEqual(["scales", "timers", "ambient"]);

    // Revoked row returns 404
    rows[0]!.status = "revoked";
    const revokedRes = await worker.fetch(
      new Request("https://example.com/api/claim-license?payment_id=pay_claim_1"),
      env,
    );
    expect(revokedRes.status).toBe(404);
  });
});
