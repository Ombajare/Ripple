# Ripple Pro — Cloudflare Worker Setup & Secrets

## Required Secrets (never commit or hardcode)

Configure via `wrangler secret put <NAME>`:

- `BILLING_WEBHOOK_SECRET`: HMAC-SHA256 webhook signing secret from Dodo Payments / Polar.
- `RESEND_API_KEY`: Resend REST API key for sending license receipts & unlock links.
- `RESEND_FROM_EMAIL`: Verified sender address (e.g. `Ripple <hello@example.com>`).
- `APP_BASE_URL`: Public app origin (e.g. `https://ripple.example.com`) used for `/?key=...` links.

## Local D1 Migration

```bash
pnpm dlx wrangler d1 migrations apply DB --local
```
