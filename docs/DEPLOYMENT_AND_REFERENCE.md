# SmartReach — Technical Reference & Deployment Guide

> Consolidated technical reference and zero-cost production deployment guide for Phases 1–12.

---

## 1. Technical Reference

### 1.1 Database Models & Relationships
- **Shared (`packages/shared/src/models.ts`):** `Workspace`, `Contact`, `Campaign`, `CampaignRecipient` (single Mongoose instance hoisted at root).
- **API (`apps/api/src/models/`):** `User`, `Template`, `Suppression`, `EmailEvent`, `Reply`, `RefreshToken`.
- **Relationships:** `User 1─▶N Workspace`, `Workspace 1─▶N Contact | Template | Campaign | Suppression | Reply`, `Campaign 1─▶N CampaignRecipient 1─▶N EmailEvent`.

### 1.2 Authentication & Security
- **JWT + Workspace Isolation:** `requireAuth` ([auth.ts](file:///e:/SmartReach/apps/api/src/middleware/auth.ts)) verifies Bearer JWTs and confirms `Workspace.ownerId === req.userId`. Every query filters by `workspaceId`.
- **Encryption:** Workspace Resend API keys use AES-256-GCM with versioned keyring (`ENCRYPTION_KEYS="v1:<64-hex>"`).
- **Rate Limiting & Error Safety:** `express-rate-limit` protects `/auth/login`, `/auth/register`, and API routes; global error handler prevents stack trace leaks in production.

### 1.3 Campaign, Queue & AI Workflows
- **Immediate Send (`POST /campaigns/:id/send`):** Validates `draft` status, creates `CampaignRecipient` records (`status: 'queued'`), and enqueues BullMQ `email-send` jobs (`jobId: send-<campaignId>-<recipientId>`, `attempts: 3`, 5s exponential backoff).
- **Scheduled Send (`POST /campaigns/:id/schedule`):** Enqueues a delayed `campaign-scheduler` job (`jobId: schedule-<campaignId>`). When triggered, `apps/worker` fans out `email-send` jobs. `POST /campaigns/:id/cancel` removes the delayed job and marks queued/pending recipients `cancelled`.
- **Worker Execution (`apps/worker/src/index.ts`):** Atomically claims `status: 'queued'` + `!resendMessageId` → `'sending'`, uses `personalizedSubject`/`personalizedHtmlBody` if present (else renders `subjectSnapshot`/`htmlBodySnapshot`), dispatches via Mock or Resend (`idempotencyKey`), and classifies `429`/`5xx` as retryable vs. `4xx` as `UnrecoverableError`.
- **AI Personalization (`apps/api/src/services/aiPersonalizer.ts`):** Calls local Ollama (`OLLAMA_BASE_URL/api/generate`), falling back to `template_fallback` with HTML escaping when Ollama is unavailable.

---

## 2. Production Deployment Preparation (₹0 Free-Tier Options)

### 2.1 Build & Start Commands
```bash
npm install
npm run build
npm run start:api      # Starts apps/api/dist/index.js
npm run start:worker   # Starts apps/worker/dist/index.js
```
Serve `apps/web/dist/` as static files (Vercel, Netlify, or Cloudflare Pages).

### 2.2 Component Hosting (₹0 Options)

| Component | Recommended Free-Tier Option | Notes |
| :--- | :--- | :--- |
| **Frontend (`apps/web/dist`)** | **Vercel / Cloudflare Pages / Netlify** | Set `VITE_API_URL` to your deployed API URL. |
| **Database (MongoDB)** | **MongoDB Atlas M0** (512 MB free) | Whitelist your API/Worker IP and set `MONGODB_URI`. |
| **Queue (Redis)** | **Upstash Redis Free / Redis Cloud 30 MB** | Set `REDIS_URL` (`rediss://...` if TLS). |
| **API & Persistent Worker** | **Oracle Cloud Always Free VM / GCP `e2-micro`** or **Self-Hosted Docker + Cloudflare Tunnel** | Free PaaS web services (e.g., Render Free) sleep on idle and do not support persistent BullMQ workers. Run `start:api` and `start:worker` with `pm2` or Docker on an always-on host. |

### 2.3 Production Environment Checklist
1. Set `NODE_ENV=production`.
2. Replace `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `UNSUBSCRIBE_SECRET`, and `ENCRYPTION_KEYS` with cryptographically random secrets (`openssl rand -hex 32`).
3. Set `CORS_ORIGIN` and `APP_URL` to your deployed frontend URL.
4. Set `EMAIL_PROVIDER=resend` and `RESEND_API_KEY` (with a verified domain at `resend.com/domains`).

### 2.4 Resend Webhook Configuration
1. In **Resend Dashboard → Webhooks**, add endpoint:
   `https://<your-api-domain>/api/v1/webhooks/resend`
2. Subscribe to: `email.delivered`, `email.bounced`, `email.complained`, `email.opened`, `email.clicked`, and (if Inbound MX is configured) `email.received`.
3. Copy the signing secret (`whsec_...`) into `RESEND_WEBHOOK_SECRET`.

