# Ripple Pro — Monetization & Deployment Runbook

## 1. Create Cloudflare Resources

Run these commands once from the project root and paste the returned IDs into `wrangler.json`:

```bash
# 1. D1 database
pnpm dlx wrangler d1 create ripple-pro
# -> Paste database_id into wrangler.json -> d1_databases[0].database_id

# 2. Workers KV namespace
pnpm dlx wrangler kv namespace create PRO_LICENSES
# -> Paste id into wrangler.json -> kv_namespaces[0].id

# 3. R2 bucket for Pro ambient audio loops
pnpm dlx wrangler r2 bucket create ripple-pro-audio
```

## 2. Apply Production D1 Migration & Upload Audio to R2

```bash
# Apply D1 schema migration to production
pnpm dlx wrangler d1 migrations apply DB --remote

# Upload Pro ambient loops to R2 (MP3 or OGG)
pnpm dlx wrangler r2 object put ripple-pro-audio/audio/rain.mp3 --file ./path/to/rain.mp3 --content-type audio/mpeg
pnpm dlx wrangler r2 object put ripple-pro-audio/audio/crickets.mp3 --file ./path/to/crickets.mp3 --content-type audio/mpeg
pnpm dlx wrangler r2 object put ripple-pro-audio/audio/wind.mp3 --file ./path/to/wind.mp3 --content-type audio/mpeg
```

*(Note: If an R2 audio file is missing or the user is offline, Ripple's frontend falls back gracefully to procedural Web Audio synthesis.)*

## 3. Configure Worker Secrets

Never commit secrets to git. Set them in Cloudflare Workers:

```bash
pnpm dlx wrangler secret put BILLING_WEBHOOK_SECRET
pnpm dlx wrangler secret put RESEND_API_KEY
pnpm dlx wrangler secret put RESEND_FROM_EMAIL
pnpm dlx wrangler secret put APP_BASE_URL
```

Build-time public frontend env vars (optional, passed to `pnpm build`):
- `CHECKOUT_URL` (hosted Dodo Payments / Polar / Zoho Checkout URL)
- `POSTHOG_KEY` (optional PostHog project API key)

## 4. Configure Billing Provider Webhook (Dodo Payments / Polar)

- **Webhook URL:** `https://<your-domain>/api/webhooks/billing`
- **Events to subscribe:**
  - `payment.succeeded` (or `order.paid`)
  - `payment.refunded` (or `order.refunded`)
  - `license.revoked` (or `subscription.revoked`)
- Copy the provider's signing secret into `BILLING_WEBHOOK_SECRET`.

## 5. DNS Records (Resend + Zoho Mail)

In Cloudflare DNS for `<your-domain>`:
- **Resend (Transactional license emails):** Add the `TXT` (SPF), `TXT` (DKIM), and `CNAME` records provided by the Resend dashboard for your sending subdomain (e.g. `send.<your-domain>`).
- **Zoho Mail (Support inbox, e.g. `support@<your-domain>`):**
  - `MX` records: `mx.zoho.com` (10), `mx2.zoho.com` (20), `mx3.zoho.com` (50).
  - `TXT` SPF record: combine Resend and Zoho (`v=spf1 include:zoho.com include:amazonses.com ~all`).

## 6. Cloudflare Free Rate Limiting Rule (Brute-Force Protection)

In **Cloudflare Dashboard → Security → WAF → Rate limiting rules**, create 1 rule (included on Free plan):
- **Rule name:** `Limit Verify License`
- **If incoming requests match:** `URI Path equals /api/verify-license` AND `Request Method equals POST`
- **Rate:** `10 requests per 1 minute` per IP
- **Action:** `Block` for `1 minute`

## 7. Build & Deploy

```bash
pnpm verify
pnpm dlx wrangler deploy
```
