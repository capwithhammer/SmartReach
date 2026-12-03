# SmartReach — Phase 7: Redis & BullMQ Background Processing

> **Phase:** 7 of 12  
> **Status:** Implemented (Awaiting Redis/Docker availability for live queue execution)  
> **Prerequisites:** [Phase 1 Architecture](PHASE_1_ARCHITECTURE.md), [Phase 6 Email Provider](PHASE_6_EMAIL_PROVIDER.md)

---

## 1. Queue & Worker Architecture

- **Shared Domain & Queue Contracts (`packages/shared`):**
  - [index.ts](file:///e:/SmartReach/packages/shared/src/index.ts): Exports `QUEUE_NAMES.EMAIL_SEND` (`'email-send'`), `EmailSendJobData` (`{ campaignId, recipientId, workspaceId }`), shared Mongoose models ([models.ts](file:///e:/SmartReach/packages/shared/src/models.ts)), personalization ([personalization.ts](file:///e:/SmartReach/packages/shared/src/personalization.ts)), encryption ([encryption.ts](file:///e:/SmartReach/packages/shared/src/encryption.ts)), and email providers ([providers.ts](file:///e:/SmartReach/packages/shared/src/providers.ts)).
- **API Queue Producer ([emailQueue.ts](file:///e:/SmartReach/apps/api/src/queues/emailQueue.ts)):**
  - Lazily initializes a BullMQ `Queue<EmailSendJobData>` connected to `REDIS_URL`, with `closeEmailSendQueue()` hooked into graceful shutdown in [index.ts](file:///e:/SmartReach/apps/api/src/index.ts).
- **Worker Consumer ([apps/worker/src/index.ts](file:///e:/SmartReach/apps/worker/src/index.ts)):**
  - Connects to MongoDB (`MONGODB_URI`) and Redis (`REDIS_URL` with `maxRetriesPerRequest: null`).
  - Runs a BullMQ `Worker` on `email-send` (`concurrency: 1`, `limiter: { max: 2, duration: 1000 }`).
  - Gracefully closes the worker, Mongoose connection, and Redis connection on `SIGINT`/`SIGTERM`.

---

## 2. Campaign Job Flow (API → Redis/BullMQ → Worker)

1. **Enqueue (`POST /api/v1/campaigns/:id/send` in [campaigns.routes.ts](file:///e:/SmartReach/apps/api/src/routes/campaigns.routes.ts)):**
   - Validates `draft` status, workspace ownership, and `senderEmail`.
   - Resolves matching contacts in `workspaceId`.
   - Inserts `CampaignRecipientModel` records with `status: 'queued'` and `idempotencyKey: '<campaignId>:<contactId>'`.
   - Enqueues one BullMQ job per recipient with deterministic `jobId: 'send:<campaignId>:<recipientId>'` and `{ campaignId, recipientId, workspaceId }`.
   - Transitions campaign to `status: 'queued'` and returns `202 Accepted`.
2. **Test-Send Independence:**
   - `POST /api/v1/campaigns/:id/test-send` remains completely independent and continues to send a single test email synchronously.
3. **Worker Processing (`processEmailSendJob`):**
   - Atomically claims the recipient (`status: 'queued'` → `'sending'`) via `findOneAndUpdate` to prevent duplicate processing.
   - Loads `CampaignModel`, `ContactModel`, and `WorkspaceModel` from MongoDB, transitions campaign `queued` → `sending`, renders personalized subject/HTML/text, and sends via `createEmailProviderFromConfig` (Mock or Resend with `idempotencyKey: 'smartreach/<campaignId>/<recipientId>'`).
   - Updates `CampaignRecipientModel` to `'sent'` (storing `resendMessageId` and `sentAt`) or `'failed'` (storing `lastError`), updates `Campaign.stats`, and marks the campaign `'completed'` once no pending/queued/sending recipients remain.

---

## 3. Environment & External Setup Required

- **Redis:** A running Redis instance is required at `REDIS_URL` (default `redis://127.0.0.1:6379`). Start via `docker compose up -d` (requires Docker) or a local/free-tier Redis server.
- **Shared Package Build:** Because `apps/api` and `apps/worker` import `@smartreach/shared` from `packages/shared/dist`, run `npm run build --workspace=@smartreach/shared` before starting `dev:api` and `dev:worker`.
- **Environment Variables:** `MONGODB_URI`, `REDIS_URL`, `EMAIL_PROVIDER` (`mock` or `resend`), `RESEND_API_KEY` (if `resend`), and `ENCRYPTION_KEYS`.

---

## 4. Remaining Limitations (Deferred to Phases 8–11)

- No delayed campaign scheduling (`scheduledAt`), pause/resume, or queued-job cancellation (Phase 8/9).
- No exponential backoff retry policies, dead-letter handling, or atomic Redis daily quota enforcement (Phase 8/9).
- No suppression list checks or webhook-driven delivery analytics (`delivered`, `bounced`, `opened`, `clicked`) (Phases 8 & 10–11).

