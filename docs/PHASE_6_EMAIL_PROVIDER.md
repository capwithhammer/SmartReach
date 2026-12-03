# SmartReach — Phase 6: Email Provider Integration

> **Phase:** 6 of 12  
> **Status:** Implemented (Awaiting user Resend credentials for live send verification)  
> **Prerequisites:** [Phase 1 Architecture](PHASE_1_ARCHITECTURE.md), [Phase 5 Campaigns](PHASE_5_CAMPAIGNS.md)

---

## 1. Email Provider Architecture

Implemented in `apps/api/src/providers/`:

- **Interface ([emailProvider.ts](file:///e:/SmartReach/apps/api/src/providers/emailProvider.ts)):** Defines `EmailProvider`, `SendEmailInput`, `SendEmailResult`, and `EmailProviderError` (carrying `code`, `statusCode`, and `retryable` classification for `429`/`5xx` vs. `4xx`).
- **Mock Provider ([mockProvider.ts](file:///e:/SmartReach/apps/api/src/providers/mockProvider.ts)):** Local development provider (`EMAIL_PROVIDER=mock`) that logs simulated sends and returns a `mock_<hex>` message ID without sending real emails.
- **Resend Provider ([resendProvider.ts](file:///e:/SmartReach/apps/api/src/providers/resendProvider.ts)):** Uses the official `resend` Node.js SDK (`resend.emails.send(payload, { idempotencyKey })`), maps Resend API errors to `EmailProviderError`, and returns the provider `messageId`.
- **Factory ([index.ts](file:///e:/SmartReach/apps/api/src/providers/index.ts)):** `createEmailProvider(workspaceEncryptedApiKey?)` selects `MockEmailProvider` when `EMAIL_PROVIDER=mock`, or initializes `ResendEmailProvider` using the decrypted workspace key (via Phase 3 AES-256-GCM `decryptSecret`) or `RESEND_API_KEY` from environment variables.

---

## 2. Single-Recipient Test Send Endpoint

Added `POST /api/v1/campaigns/:id/test-send` in [campaigns.routes.ts](file:///e:/SmartReach/apps/api/src/routes/campaigns.routes.ts):
- Protected by `requireAuth` and scoped by `workspaceId`.
- Accepts `{ recipientEmail, contactId? }`.
- Reuses campaign snapshots (`subjectSnapshot`, `htmlBodySnapshot`, `textBodySnapshot`), sender details, and `renderTemplateString` personalization.
- Dispatches a single email through `createEmailProvider(...)` and returns `{ messageId, provider, to }`, or a structured error if provider configuration/delivery fails.

---

## 3. Environment Configuration & Security

Added to [env.ts](file:///e:/SmartReach/apps/api/src/config/env.ts) and [.env.example](file:///e:/SmartReach/.env.example):
- `EMAIL_PROVIDER`: `'mock'` (default) or `'resend'`
- `RESEND_API_KEY`: Server-side Resend API key (never exposed to frontend, logs, or Git)
- `RESEND_DEFAULT_FROM`: Default sender address placeholder

---

## 4. Resend Setup Instructions (Required for Live Sending)

To switch from `mock` mode to live email delivery with Resend (₹0 free tier: 100 emails/day, 3,000/month):

1. Create a free account at `https://resend.com`.
2. In the Resend Dashboard, create an **API Key** with **Sending access**.
3. Verify a sending domain (DNS SPF/DKIM records), or for initial testing use `onboarding@resend.dev` (which Resend restricts to sending only to your own Resend account email).
4. Update your local `.env` (never commit `.env` to Git):
   ```env
   EMAIL_PROVIDER=resend
   RESEND_API_KEY=re_your_actual_api_key
   RESEND_DEFAULT_FROM=SmartReach <you@your-verified-domain.com>
   ```
5. Ensure your campaign's `senderEmail` matches your verified Resend domain (or `onboarding@resend.dev` when testing to your account email).

---

## 5. Phase 6 Scope Confirmation

- No campaign scheduling, bulk sending, BullMQ queues, or analytics were implemented.
- Build, lint, formatting checks, and test suites were intentionally skipped in this phase per Phase 6 instructions.

