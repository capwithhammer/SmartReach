# SmartReach — Phase 1: Requirements & System Architecture

> **Phase:** 1 of 12 (Requirements & Architecture)  
> **Status:** Draft for Sign-Off  
> **Cost Constraint:** ₹0 mandatory development, tooling, and infrastructure cost  
> **Code Implementation:** None in this phase (architecture & specification only)

---

## 12-Phase Development Roadmap

SmartReach will be delivered in **exactly 12 phases**, keeping each phase focused, testable, and free of unnecessary abstractions:

| Phase | Name | Primary Deliverable |
| :--- | :--- | :--- |
| **1** | **Requirements & Architecture** | `docs/PHASE_1_ARCHITECTURE.md` (this document) |
| **2** | **Project Scaffolding & Local Dev Environment** | Monorepo/workspace structure, TypeScript configs, ESLint/Prettier, Docker Compose (MongoDB + Redis), `.env.example` |
| **3** | **Database Models & Core Security Utilities** | Mongoose schemas, indexes, AES-256-GCM encryption helper, password hashing, JWT utilities |
| **4** | **Authentication & Workspace Isolation** | Auth APIs (register, login, refresh, logout), `requireAuth` & `requireWorkspace` middleware, frontend auth screens |
| **5** | **Contact Management & CSV Import** | Contact CRUD, tag filtering, streaming/validated CSV import, duplicate handling |
| **6** | **Email Templates & Personalization Engine** | Template CRUD, `{{variable}}` substitution with safe escaping, live preview |
| **7** | **Suppression & One-Click Unsubscribe** | Suppression list CRUD, HMAC-signed unsubscribe tokens, RFC 8058 `List-Unsubscribe-Post` endpoint |
| **8** | **Resend Integration & Domain Configuration** | Workspace Resend API key storage (encrypted), sender verification status check, test email dispatch |
| **9** | **Campaign Builder, AI Personalization, BullMQ Queues & Worker** | Campaign CRUD, scheduling, optional zero-cost AI personalization, BullMQ `campaign-scheduler` & `email-send` workers, rate limiting, idempotency |
| **10** | **Webhooks & Delivery Event Processing** | `POST /api/v1/webhooks/resend` with Svix signature verification, `webhook-process` queue, auto-suppression |
| **11** | **Analytics Dashboard & Campaign Monitoring** | Campaign metrics aggregation, recipient delivery logs, frontend charts & status views |
| **12** | **Hardening, Testing & Zero-Cost Deployment** | Integration/unit tests, security audit, production Dockerfiles, free-tier deployment guide |

---

## 1. Final MVP Scope & Functional Requirements

### 1.1 In-Scope (MVP)

1. **Authentication & Workspace Management**
   - User registration, login, logout, and silent token refresh.
   - Automatic creation of a default isolated workspace per user on signup.
   - Workspace settings: sender name, sender email, reply-to email, and encrypted Resend API key.
2. **Contact & Audience Management**
   - Create, read, update, and delete contacts (`email`, `firstName`, `lastName`, custom key-value attributes, `tags`).
   - Bulk CSV import with header mapping, email syntax validation, and upsert/skip duplicate handling.
   - Tag-based audience segmentation for campaigns.
3. **Templates & Personalization**
   - Reusable email templates (subject, HTML body, optional plain-text fallback).
   - Variable interpolation (`{{firstName}}`, `{{lastName}}`, `{{email}}`, `{{custom.key}}`) with fallback values (e.g., `{{firstName | "there"}}`).
   - Optional zero-cost AI personalization (Phase 9): pluggable provider supporting a local open-source LLM (e.g., Ollama) or user-supplied free-tier key, with automatic deterministic fallback to template interpolation when unconfigured or unavailable.
4. **Campaign Management & Scheduling**
   - Create draft campaigns, select template, target contacts by tag(s) or all active contacts.
   - Send immediately or schedule for a future UTC timestamp.
   - Pause, resume, or cancel an active/scheduled campaign.
5. **Reliable Rate-Limited Delivery**
   - Background worker dispatches emails via Resend respecting free-tier rate limits (max 2 requests/sec) and daily quota guards (default 100/day configurable per workspace).
   - Pre-send suppression check so unsubscribed, bounced, or complained addresses are never emailed.
6. **Unsubscribe & Suppression**
   - Signed one-click unsubscribe URL injected into every campaign email.
   - RFC 8058 `List-Unsubscribe` and `List-Unsubscribe-Post` headers.
   - Manual suppression management (add/remove/view).
7. **Webhook-Driven Delivery Tracking & Analytics**
   - Receive and verify Resend webhooks (`sent`, `delivered`, `delivery_delayed`, `bounced`, `complained`, `opened`, `clicked`).
   - Per-campaign summary counters and per-recipient delivery status timeline.

### 1.2 Explicitly Out-of-Scope (Post-MVP) & Reply Management Scope

To maintain ₹0 cost, avoid overengineering, and respect provider capabilities, the following are **excluded** from the MVP:
- **Mandatory paid AI APIs:** SmartReach must never require a paid LLM subscription; AI personalization is strictly optional and zero-cost (local Ollama or BYO free-tier key) with deterministic fallback.
- **Automated email warm-up pools** or multi-provider SMTP/SES rotation.
- **A/B multivariate testing** and multi-step drip sequences (MVP focuses on single-step targeted campaigns).
- **Custom link-wrapping proxy** for click/open tracking (MVP relies on Resend's native open/click webhook events when enabled on the Resend domain).
- **Multi-user RBAC & billing/subscriptions** (MVP assumes single-owner workspaces).

#### Reply Management Scope & Realistic Free Integration Options
- **MVP Scope:** Automated inbound reply detection ("stop on reply" / threaded inbox sync) is **out of scope** for MVP because Resend's standard free sending API does not provide out-of-the-box IMAP mailbox polling or full reply-thread management. Instead, MVP sets the `Reply-To` header to the workspace's configured `replyToEmail` so replies land directly in the user's normal inbox, and optionally allows manual status notes/suppression in the dashboard.
- **Realistic ₹0 Post-MVP Integration Options:**
  1. **IMAP Polling Worker:** A periodic BullMQ repeatable job using open-source `imapflow` connected to a free mailbox (e.g., Gmail/Zoho with App Password) that matches `In-Reply-To` / `References` headers against stored `resendMessageId` values.
  2. **Dedicated Inbound Subdomain Webhook:** Configuring MX records on a reply subdomain (e.g., `reply.yourdomain.com`) to route inbound replies to a webhook endpoint (subject to the email provider's free-tier inbound availability).

### 1.3 Non-Functional Requirements

- **Zero Mandatory Cost:** All libraries, databases, queues, and hosting options must have ₹0/month tiers or run locally via open-source Docker images.
- **Idempotency:** Retrying a queue job or receiving duplicate webhooks must never send duplicate emails or corrupt campaign counters.
- **Tenant Isolation:** Every database query and API endpoint must enforce strict `workspaceId` scoping.
- **Maintainability:** Clean modular TypeScript without premature microservices, ORMs over complex abstractions, or GraphQL/gRPC overhead.

---

## 2. System Architecture

SmartReach uses a **modular monolith + dedicated background worker** architecture backed by MongoDB and Redis:

| Layer | Technology | Purpose |
| :--- | :--- | :--- |
| **Frontend (SPA)** | React 18+, TypeScript, Vite, Tailwind CSS | Responsive dashboard, campaign wizard, CSV import UI, analytics |
| **Backend API** | Node.js (LTS), Express, TypeScript, Zod | REST API, auth/JWT, validation, webhook ingestion, job enqueueing |
| **Background Worker** | Node.js (LTS), TypeScript, BullMQ | Scheduled campaign fan-out, rate-limited Resend dispatch, webhook processing |
| **Primary Database** | MongoDB (Mongoose ODM) | Persistent storage for users, workspaces, contacts, campaigns, recipients, events |
| **Queue & Cache** | Redis + BullMQ | Durable job queues, delayed scheduling, rate limiting, daily quota counters |
| **Email Provider** | Resend (`resend` SDK) + `svix` | Transactional/outreach email delivery and signed webhook verification |

### Zero-Cost Infrastructure Mapping

- **Local Development:** Docker Compose running `mongo:7` and `redis:7-alpine`, plus Vite dev server and `tsx watch` for API and Worker.
- **Free-Tier Deployment Options (₹0) & Persistent Worker Reality:**
  - **Frontend:** Vercel, Netlify, or Cloudflare Pages (free static/SPA hosting).
  - **Database:** MongoDB Atlas M0 Sandbox (512 MB free forever).
  - **Redis:** Upstash Redis Free Tier (or Redis Cloud 30 MB free).
  - **API & Persistent Worker (`apps/api` + `apps/worker`):** Free PaaS web tiers (e.g., Render Free Web Service) **sleep after inactivity and do not provide free persistent background workers**; serverless hosts enforce short request timeouts and cannot run BullMQ workers. Therefore, ₹0 production hosting for the API + Worker requires either:
    1. **Always-Free Cloud VM** (e.g., Oracle Cloud Always Free VM or Google Cloud `e2-micro` free tier) running Docker Compose for persistent `apps/api` and `apps/worker`.
    2. **Self-Hosted / Local Docker Runtime** exposed securely via a free **Cloudflare Tunnel (`cloudflared`)** to receive Resend webhooks without opening router ports.
  - **Email:** Resend Free Tier (3,000 emails/month, 100 emails/day, 1 verified domain, 2 req/sec).

---

## 3. Component Responsibilities

### 3.1 Frontend (`apps/web`)
- **Authentication & Session:** Login/register forms, in-memory access token storage, automatic refresh via HttpOnly cookie on `401` responses.
- **Workspace Settings:** Form to configure sender identity and update the Resend API key (write-only masked input; never displays raw decrypted key).
- **Contact Management:** Paginated table, search/tag filters, client-side CSV parsing preview (using a lightweight parser like `papaparse`) before submitting validated batches to the API.
- **Template Editor:** Subject/body editor with variable insertion helpers (`{{firstName}}`) and live client-side preview with sample data.
- **Campaign Wizard & Monitor:** Audience selection, schedule picker, real-time/polled campaign progress bars, and recipient-level status filtering.

### 3.2 Backend API (`apps/api`)
- **HTTP & Security Middleware:** `helmet`, CORS whitelist, JSON body limit, `express-rate-limit`, request logging, and centralized error handler.
- **Raw Body Handling:** Preserves raw request buffer specifically on `POST /api/v1/webhooks/resend` for cryptographic Svix signature verification.
- **Auth & Tenant Guard:** Validates JWT access tokens and binds `req.workspaceId` from the authenticated user's workspace record.
- **Validation:** Validates all payloads with Zod schemas before touching the database.
- **Job Producer:** Enqueues `campaign-scheduler`, `email-send`, and `webhook-process` jobs into BullMQ without performing slow email I/O in the HTTP request lifecycle.

### 3.3 Background Worker (`apps/worker`)
- **Isolated Execution:** Runs as a separate Node.js process sharing database models and core utilities with `apps/api`, preventing heavy batch processing from blocking API responses.
- **Campaign Fan-Out:** Resolves target contacts, filters out suppressed emails, creates `CampaignRecipient` records in batches, and enqueues `email-send` jobs.
- **Rate-Limited Dispatch:** Enforces BullMQ limiter (`max: 2, duration: 1000` ms) to stay within Resend's free-tier API rate limit, atomically reserves daily quota in Redis, renders personalized HTML/text (with optional zero-cost AI personalization and deterministic fallback), and calls `resend.emails.send` with an `idempotencyKey`.
- **Webhook Event Processor:** Processes verified webhook payloads asynchronously, updates `CampaignRecipient` state, increments `Campaign` counters atomically, and auto-adds hard bounces/complaints to `Suppression`.

---

## 4. Database Schemas & Relationships

All collections (except `User`) include `workspaceId` as an indexed field for strict tenant isolation.

### 4.1 Core Collections

1. **`users`**
   - `_id`: ObjectId
   - `email`: string (unique, lowercase, trimmed)
   - `passwordHash`: string (Argon2id or bcrypt)
   - `name`: string
   - `createdAt`, `updatedAt`: Date

2. **`workspaces`**
   - `_id`: ObjectId
   - `ownerId`: ObjectId (ref `users`, indexed)
   - `name`: string
   - `senderName`: string
   - `senderEmail`: string
   - `replyToEmail`: string (optional)
   - `resendApiKeyEncrypted`: string (format `v1:<iv>:<authTag>:<ciphertext>` using AES-256-GCM; optional until configured)
   - `encryptionKeyVersion`: string (e.g., `'v1'`, tracks which master key version encrypted the secret for rotation)
   - `resendKeyLast4`: string (e.g., `"8a2f"` for UI display)
   - `dailySendLimit`: number (default `100` to match Resend free tier)
   - `createdAt`, `updatedAt`: Date

3. **`contacts`**
   - `_id`: ObjectId
   - `workspaceId`: ObjectId (ref `workspaces`)
   - `email`: string (lowercase, trimmed)
   - `firstName`: string (optional)
   - `lastName`: string (optional)
   - `customFields`: Record<string, string> (default `{}`)
   - `tags`: string[] (default `[]`)
   - `createdAt`, `updatedAt`: Date
   - **Indexes:** `{ workspaceId: 1, email: 1 }` (unique), `{ workspaceId: 1, tags: 1 }`

4. **`templates`**
   - `_id`: ObjectId
   - `workspaceId`: ObjectId (ref `workspaces`)
   - `name`: string
   - `subject`: string
   - `htmlBody`: string
   - `textBody`: string (optional)
   - `createdAt`, `updatedAt`: Date
   - **Indexes:** `{ workspaceId: 1, createdAt: -1 }`

5. **`campaigns`**
   - `_id`: ObjectId
   - `workspaceId`: ObjectId (ref `workspaces`)
   - `templateId`: ObjectId (ref `templates`)
   - `name`: string
   - `subjectSnapshot`: string (frozen at launch so template edits don't mutate active campaigns)
   - `htmlBodySnapshot`: string
   - `textBodySnapshot`: string (optional)
   - `audienceFilter`: `{ tags: string[], sendToAll: boolean }`
   - `status`: `'draft' | 'scheduled' | 'queued' | 'sending' | 'paused' | 'completed' | 'failed' | 'cancelled'`
   - `scheduledAt`: Date (optional)
   - `startedAt`, `completedAt`: Date (optional)
   - `stats`: `{ total: number, queued: number, sent: number, delivered: number, bounced: number, complained: number, failed: number, suppressed: number, opened: number, clicked: number }`
   - `createdAt`, `updatedAt`: Date
   - **Indexes:** `{ workspaceId: 1, status: 1, createdAt: -1 }`

6. **`campaign_recipients`**
   - `_id`: ObjectId
   - `workspaceId`: ObjectId (ref `workspaces`)
   - `campaignId`: ObjectId (ref `campaigns`)
   - `contactId`: ObjectId (ref `contacts`)
   - `email`: string (snapshot at enqueue time)
   - `status`: `'pending' | 'queued' | 'sending' | 'sent' | 'delivered' | 'bounced' | 'complained' | 'failed' | 'suppressed' | 'cancelled'`
   - `resendMessageId`: string (optional, indexed sparse)
   - `idempotencyKey`: string (`${campaignId}:${contactId}`)
   - `attempts`: number (default `0`)
   - `lastError`: string (optional)
   - `openedAt`, `clickedAt`: Date (optional; engagement timestamps separate from delivery status)
   - `openCount`, `clickCount`: number (default `0`)
   - `sentAt`, `deliveredAt`: Date (optional)
   - `createdAt`, `updatedAt`: Date
   - **Indexes:** `{ campaignId: 1, contactId: 1 }` (unique), `{ campaignId: 1, status: 1 }`, `{ resendMessageId: 1 }` (sparse)

7. **`suppressions`**
   - `_id`: ObjectId
   - `workspaceId`: ObjectId (ref `workspaces`)
   - `email`: string (lowercase, trimmed)
   - `reason`: `'unsubscribed' | 'bounced' | 'complained' | 'manual'`
   - `sourceCampaignId`: ObjectId (optional)
   - `createdAt`: Date
   - **Indexes:** `{ workspaceId: 1, email: 1 }` (unique)

8. **`email_events`**
   - `_id`: ObjectId
   - `workspaceId`: ObjectId (ref `workspaces`)
   - `campaignId`: ObjectId (ref `campaigns`, optional)
   - `recipientId`: ObjectId (ref `campaign_recipients`, optional)
   - `resendMessageId`: string
   - `svixId`: string (unique — guarantees webhook idempotency)
   - `eventType`: string (`'email.sent' | 'email.delivered' | 'email.delivery_delayed' | 'email.bounced' | 'email.complained' | 'email.opened' | 'email.clicked'`)
   - `payload`: Mixed (sanitized metadata)
   - `occurredAt`: Date
   - `createdAt`: Date
   - **Indexes:** `{ svixId: 1 }` (unique), `{ workspaceId: 1, campaignId: 1, occurredAt: -1 }`

### 4.2 Entity Relationship Diagram

```mermaid
erDiagram
    USERS ||--o{ WORKSPACES : owns
    WORKSPACES ||--o{ CONTACTS : contains
    WORKSPACES ||--o{ TEMPLATES : contains
    WORKSPACES ||--o{ CAMPAIGNS : runs
    WORKSPACES ||--o{ SUPPRESSIONS : enforces
    TEMPLATES ||--o{ CAMPAIGNS : "used by"
    CAMPAIGNS ||--o{ CAMPAIGN_RECIPIENTS : targets
    CONTACTS ||--o{ CAMPAIGN_RECIPIENTS : receives
    CAMPAIGN_RECIPIENTS ||--o{ EMAIL_EVENTS : generates
```

---

## 5. Authentication & Workspace Isolation Strategy

### 5.1 Authentication Flow
- **Password Storage:** Passwords hashed with `bcryptjs` (cost factor 12) or `argon2` (`argon2id`).
- **Token Pair:**
  - **Access Token (JWT):** Short-lived (15 minutes), signed with `JWT_ACCESS_SECRET`, sent in `Authorization: Bearer <token>`. Contains `sub` (`userId`) and `wid` (`workspaceId`).
  - **Refresh Token:** Long-lived (7 days), cryptographically random or signed JWT stored in an `HttpOnly`, `Secure`, `SameSite=Lax` cookie (`/api/v1/auth/refresh`), with its SHA-256 hash persisted in a `refresh_tokens` collection (or user session array) to support explicit logout and token rotation.

### 5.2 Workspace Isolation (Multi-Tenancy)
- **Zero Trust on Client Input:** Endpoints never accept `workspaceId` from request body or query params to determine tenant scope.
- **Middleware Enforcement:**
  1. `requireAuth` verifies the Access Token and attaches `req.userId` and `req.workspaceId`.
  2. `requireWorkspace` confirms the workspace exists and `workspace.ownerId === req.userId`.
- **Database Query Rule:** Every service method requires `workspaceId` as an explicit first parameter and includes `{ workspaceId }` in all `find`, `update`, and `delete` filters.
- **Webhook Tenant Resolution:** Resend webhooks do not carry JWTs; the `webhook-process` worker resolves `workspaceId` by looking up `CampaignRecipient` via `resendMessageId` (falling back to Resend custom email tags `workspaceId` attached at send time).

---

## 6. Complete Email Campaign Lifecycle & Delivery States

### 6.1 Campaign Lifecycle States

```mermaid
stateDiagram-v2
    [*] --> draft
    draft --> scheduled : "Schedule (future time)"
    draft --> queued : "Launch Now"
    scheduled --> queued : "Scheduler triggers"
    scheduled --> cancelled : "User cancels"
    queued --> sending : "Worker starts fan-out"
    sending --> paused : "User pauses or daily quota hit"
    paused --> sending : "User resumes or next day window"
    sending --> completed : "All recipients terminal"
    sending --> failed : "Fatal config/auth error"
    paused --> cancelled : "User cancels"
```

### 6.2 Per-Recipient Delivery States

```mermaid
stateDiagram-v2
    [*] --> pending
    pending --> suppressed : "On suppression list"
    pending --> queued : "Enqueued to email-send"
    pending --> cancelled : "Campaign cancelled"
    queued --> sending : "Worker claims job"
    queued --> cancelled : "Campaign cancelled"
    sending --> sent : "Resend 200 OK (messageId)"
    sending --> failed : "Permanent 4xx or max retries"
    sent --> delivered : "Webhook: email.delivered"
    sent --> bounced : "Webhook: email.bounced"
    sent --> complained : "Webhook: email.complained"
    delivered --> complained : "Webhook: email.complained"
```

> **Note on Engagement Events:** `email.opened` and `email.clicked` update `openedAt` / `openCount` and `clickedAt` / `clickCount` on `CampaignRecipient` without overwriting the delivery `status` (`delivered`).

---

## 7. Queue Processing, Retries, Scheduling & Idempotency Strategy

### 7.1 BullMQ Queues

| Queue Name | Trigger | Concurrency & Rate Limit | Retry Policy |
| :--- | :--- | :--- | :--- |
| **`campaign-scheduler`** | Campaign launch (`delay: 0` or `scheduledAt - now`) | Concurrency: 2 | 3 attempts, exponential backoff (5s) |
| **`email-send`** | Fan-out from `campaign-scheduler` | Concurrency: 1, Limiter: `max: 2, duration: 1000` (2/sec) | 5 attempts, exponential backoff (10s, 20s, 40s, 80s, 160s) |
| **`webhook-process`** | Verified `POST /webhooks/resend` | Concurrency: 5 | 5 attempts, exponential backoff (5s) |

### 7.2 Scheduling, Safe Cancellation & Atomic Daily Quota
- **Scheduled Campaigns:** Enqueued into `campaign-scheduler` with BullMQ `delay` and deterministic `jobId` (`schedule:${campaignId}`).
- **Safe Campaign Cancellation (`POST /api/v1/campaigns/:id/cancel`):**
  1. **Atomic Campaign State Update:** Transitions `Campaign.status` to `'cancelled'` in MongoDB and updates/invalidates the short-TTL Redis status key (`campaign:${campaignId}:status`).
  2. **Scheduler Cleanup:** Removes any pending delayed job in `campaign-scheduler` via `queue.getJob('schedule:' + campaignId)?.remove()`.
  3. **Queued Job & Recipient Cleanup:** Bulk-updates all `CampaignRecipient` records for that campaign with `status: { $in: ['pending', 'queued'] }` to `'cancelled'`, and removes waiting/delayed `email-send` jobs from BullMQ using their deterministic `jobId` (`send:${campaignId}:${recipientId}`).
  4. **In-Flight Race Guard:** Any `email-send` job already active in a worker performs a final check (`Campaign.status === 'sending'` and atomic `CampaignRecipient` claim `queued` -> `sending`) immediately before calling Resend. If the campaign is `'cancelled'` or `'paused'`, the worker aborts without sending.
- **Atomic Daily Quota Guard:** To prevent race conditions under concurrent workers, daily quota enforcement uses a single **atomic Redis Lua script** on `quota:${workspaceId}:${YYYY-MM-DD}`:
  1. Atomically executes `INCR key` (setting `EXPIRE key 93600` [26h] when `count == 1`).
  2. If `count > workspace.dailySendLimit`, immediately executes `DECR key` and returns `0` (quota exceeded).
  3. If `0` is returned, the worker transitions the campaign to `'paused'` (`daily_quota_reached`) and leaves remaining recipients in `'queued'`/`'pending'` for resumption the next day.
- **Pause Check:** Every `email-send` job verifies the campaign's current status before reserving quota or calling Resend; if `paused` or `cancelled`, it aborts cleanly.

### 7.3 Error Classification (Retryable vs. Non-Retryable)
- **Retryable (throw error -> BullMQ backoff):** Network timeouts, `429 Too Many Requests`, `500/502/503/504` from Resend.
- **Non-Retryable (mark `failed` immediately -> `UnrecoverableError`):** `401/403` invalid Resend API key, `409 Conflict` (idempotency key reused with mismatched payload), `422` unverified domain or malformed recipient email, missing/suppressed contact.

### 7.4 Multi-Layer Idempotency
1. **Queue Level:** Deterministic BullMQ `jobId` (`send:${campaignId}:${recipientId}`) prevents duplicate job creation.
2. **Database Level:** Worker performs an atomic `findOneAndUpdate({ _id: recipientId, status: 'queued' }, { $set: { status: 'sending' }, $inc: { attempts: 1 } })` and verifies `!recipient.resendMessageId`. If null, another worker already claimed or processed it.
3. **Provider Level (Resend `Idempotency-Key`):** Resend supports `Idempotency-Key` (max 256 chars, **24-hour TTL**, with payload-parity enforcement returning `409` on mismatch) on `POST /emails`. Worker passes `{ idempotencyKey: 'smartreach/' + campaignId + '/' + recipientId }` via the Node.js SDK's options parameter. Because Resend's key cache expires after 24 hours, SmartReach's MongoDB `CampaignRecipient` state and `resendMessageId` check remain the authoritative long-term guard across pause/resume cycles >24h.
4. **Webhook Level:** `email_events.svixId` has a unique index; duplicate deliveries throw `E11000` and are safely acknowledged as already processed.

---

## 8. Resend Integration & Webhook Architecture

### 8.1 Sending Integration
- Uses official `resend` Node.js SDK initialized per job with the workspace's decrypted API key.
- Payload includes:
  - `from`: `"${workspace.senderName} <${workspace.senderEmail}>"`
  - `to`: `[recipient.email]`
  - `replyTo`: `workspace.replyToEmail` (if set)
  - `subject`, `html`, `text` (rendered from campaign snapshot)
  - `headers`: `List-Unsubscribe` and `List-Unsubscribe-Post`
  - `tags`: `[{ name: 'workspaceId', value: String(workspaceId) }, { name: 'campaignId', value: String(campaignId) }]`
- SDK Call: `resend.emails.send(payload, { idempotencyKey: 'smartreach/' + campaignId + '/' + recipientId })` (sends the HTTP `Idempotency-Key` header; 24-hour TTL on Resend).

### 8.2 Webhook Ingestion & Verification
1. **Endpoint:** `POST /api/v1/webhooks/resend` (mounted *before* global `express.json()` using `express.raw({ type: 'application/json' })`).
2. **Signature Verification:** Uses `svix` (`Webhook(process.env.RESEND_WEBHOOK_SECRET).verify(rawBody, headers)`) checking `svix-id`, `svix-timestamp`, and `svix-signature`. Invalid signatures return `401 Unauthorized`.
3. **Fast Acknowledgement:** Immediately enqueues the verified payload + `svix-id` to `webhook-process` and returns `200 OK` within <50ms.
4. **Async Processing:**
   - Inserts `EmailEvent` (ignoring duplicate `svixId`).
   - Updates `CampaignRecipient` status/timestamps and atomically increments `Campaign.stats`.
   - On `email.bounced` or `email.complained`, upserts the email into `suppressions` so future campaigns automatically skip it.

---

## 9. Unsubscribe & Suppression Mechanisms

### 9.1 Signed One-Click Unsubscribe
- Every campaign email includes:
  - Footer link: `${APP_URL}/unsubscribe?token=<signed_token>` (frontend calls `POST /api/v1/public/unsubscribe`)
  - Header: `List-Unsubscribe: <${API_URL}/api/v1/public/unsubscribe?token=<signed_token>>`
  - Header: `List-Unsubscribe-Post: List-Unsubscribe=One-Click` (RFC 8058 compliance for Gmail/Yahoo).
- **Token Security:** Token is an HMAC-SHA256 signed JWT (or compact payload `workspaceId`, `email`, `campaignId`) signed with `UNSUBSCRIBE_SECRET` (no expiration or long expiration e.g. 1 year). Prevents IDOR/enumeration of contacts.
- **Action:** Verifies signature, upserts `{ workspaceId, email, reason: 'unsubscribed', sourceCampaignId }` into `suppressions`, and returns `200 OK`.

### 9.2 Dual-Gate Suppression Enforcement
1. **At Campaign Launch:** Contacts matching `suppressions` for that `workspaceId` are either excluded or recorded as `suppressed` in `campaign_recipients` without enqueueing `email-send` jobs.
2. **At Send Time (Worker):** Immediately before calling Resend, the worker re-checks `suppressions` for `(workspaceId, email)` to catch unsubscribes/bounces that occurred while the campaign was queued.

---

## 10. Security Threats & Mitigation Strategies

| Threat | Impact | Mitigation Strategy |
| :--- | :--- | :--- |
| **Cross-Tenant Data Access (IDOR)** | Workspace A reads/modifies Workspace B contacts or campaigns | Derive `workspaceId` strictly from verified JWT; enforce `{ workspaceId }` on every Mongoose query; use signed tokens for public unsubscribe. |
| **Webhook Spoofing / Replay** | Fake bounce/delivery events corrupt analytics or suppress valid contacts | Verify Svix HMAC signature against raw body + timestamp tolerance; deduplicate via unique `svixId` index. |
| **Resend API Key Compromise** | Attacker steals workspace Resend key from DB dump | Encrypt keys at rest with AES-256-GCM (`ENCRYPTION_KEYS` keyring in env); never return raw keys in API responses (only `last4`). |
| **HTML/XSS Injection in Templates** | Malicious scripts executed in dashboard template preview | Sanitize HTML previews on frontend with `DOMPurify` and render previews in sandboxed `<iframe sandbox="">`; escape `{{variable}}` values before HTML interpolation. |
| **CSV Formula Injection** | Malicious `=CMD(...)` payloads exported/opened in Excel | Validate/sanitize imported CSV fields and neutralize leading `=`, `+`, `-`, `@` on any CSV export. |
| **Auth Brute Force & Token Theft** | Account takeover | Rate-limit `/auth/login` and `/auth/register`; short-lived access JWTs (15m); `HttpOnly`, `SameSite=Lax` refresh cookies with rotation. |
| **Oversized Upload / Queue DoS** | Memory exhaustion via huge CSVs or massive campaign spam | Cap CSV upload size (e.g., 2 MB / 5,000 rows per import); enforce BullMQ rate limits and atomic workspace `dailySendLimit`. |

### 10.1 Encryption Key Rotation & Recovery Considerations
- **Versioned Keyring:** Environment configuration supports multiple key versions (`ENCRYPTION_KEYS="v2:<hex>,v1:<hex>"`) alongside `ACTIVE_ENCRYPTION_KEY_VERSION="v2"`. Each encrypted value stores its version prefix (`v1:<iv>:<authTag>:<ciphertext>`) and `Workspace.encryptionKeyVersion`.
- **Zero-Downtime Rotation:** New writes always use `ACTIVE_ENCRYPTION_KEY_VERSION`. Reads decrypt using the version prefix on the stored record, allowing a background/CLI migration script to re-encrypt `v1` records to `v2` before retiring `v1`.
- **Key Loss & Recovery:** Because master keys are never persisted in MongoDB, losing all backups of a key version renders affected `resendApiKeyEncrypted` values unrecoverable. Operators must back up `ENCRYPTION_KEYS` in a secure password/secret manager; if lost, the recovery path is clearing `resendApiKeyEncrypted` and `resendKeyLast4` so workspace owners can generate and save a new Resend API key.

---

## 11. REST API Module Structure

Base path: `/api/v1`

| Module | Route Prefix | Key Endpoints |
| :--- | :--- | :--- |
| **Health** | `/health` | `GET /` (API, MongoDB, Redis connectivity check) |
| **Auth** | `/auth` | `POST /register`, `POST /login`, `POST /refresh`, `POST /logout`, `GET /me` |
| **Workspaces** | `/workspaces` | `GET /current`, `PATCH /current`, `PUT /current/resend-key`, `POST /current/test-email` |
| **Contacts** | `/contacts` | `GET /`, `POST /`, `POST /import` (CSV), `PATCH /:id`, `DELETE /:id`, `GET /tags` |
| **Templates** | `/templates` | `GET /`, `POST /`, `GET /:id`, `PATCH /:id`, `DELETE /:id` |
| **Campaigns** | `/campaigns` | `GET /`, `POST /`, `GET /:id`, `PATCH /:id`, `DELETE /:id`, `POST /:id/launch`, `POST /:id/pause`, `POST /:id/resume`, `POST /:id/cancel`, `GET /:id/recipients` |
| **Analytics** | `/analytics` | `GET /overview`, `GET /campaigns/:id` |
| **Suppressions** | `/suppressions` | `GET /`, `POST /`, `DELETE /:id` |
| **Webhooks** | `/webhooks` | `POST /resend` (public, Svix-verified, raw body) |
| **Public** | `/public` | `GET /unsubscribe`, `POST /unsubscribe` (token-verified, RFC 8058) |

**Standard Response Envelope:**
- Success: `{ "success": true, "data": { ... }, "meta": { "page": 1, "limit": 20, "total": 100 } }`
- Error: `{ "success": false, "error": { "code": "VALIDATION_ERROR", "message": "...", "details": [...] } }`

---

## 12. Architecture Diagram

```mermaid
flowchart LR
    User["User (Browser)"] -->|HTTPS / REST| Web["React + Vite + Tailwind SPA"]
    Web -->|JWT + Cookies| API["Express REST API (Node.js)"]
    API -->|Read / Write| DB[("MongoDB")]
    API -->|Enqueue Jobs| Redis[("Redis + BullMQ")]
    Worker["BullMQ Worker Process"] -->|Consume & Rate-Limit| Redis
    Worker -->|Claim & Update State| DB
    Worker -->|"POST /emails (Idempotency-Key)"| Resend["Resend API"]
    Resend -->|Signed Webhook Events| API
    Recipient["Email Recipient"] -->|One-Click Unsubscribe| API
```

---

## Architecture Decisions (ADRs)

1. **Modular Monolith + Separate Worker Process:** Avoids microservice network/deployment complexity while keeping CPU/I/O-heavy email loops isolated from the HTTP API.
2. **Dedicated `campaign_recipients` Collection:** Embedding recipients inside `campaigns` would hit MongoDB's 16 MB document limit and cause write contention during concurrent webhook updates. A separate collection enables atomic per-recipient state transitions and indexed analytics.
3. **BullMQ over Cron Polling:** BullMQ provides native delayed jobs for scheduling, built-in rate limiting (`2 req/sec` for Resend free tier), exponential backoff retries, and deterministic `jobId` deduplication without custom polling loops.
4. **Resend Native Tracking over Custom Proxy:** Building a custom open-pixel and link-redirect proxy introduces SSRF/open-redirect risks and extra hosting load. Relying on Resend's webhook events keeps the MVP lean and secure.
5. **AES-256-GCM for Workspace Resend Keys:** Storing user-supplied Resend API keys encrypted at rest allows each workspace to use its own free-tier Resend account without exposing plaintext secrets in database backups.

---

## Assumptions

- Each user operates within a single-owner workspace in the MVP; team invitations and RBAC are deferred.
- Users bring their own free-tier Resend account and verify their sending domain in Resend's dashboard before launching production campaigns.
- Local development uses Docker Compose for MongoDB and Redis; production deployment targets free-tier managed services (MongoDB Atlas M0, Upstash Redis, Vercel, etc.).
- Resend free-tier limits (100 emails/day, 3,000/month, 2 req/sec) are sufficient for MVP validation.

---

## Risks & Mitigations

| Risk | Likelihood | Mitigation |
| :--- | :--- | :--- |
| **Free-tier PaaS sleeping / no persistent workers** | High | Free web tiers (e.g., Render Free) sleep on idle and exclude background workers. Run `apps/api` + `apps/worker` on an Always-Free Cloud VM (Oracle/GCP) or self-hosted Docker + Cloudflare Tunnel; keep BullMQ state in Redis so restarts recover cleanly. |
| **Resend daily quota exceeded mid-campaign** | Medium | Enforce atomic Redis Lua daily counter (`dailySendLimit`) and auto-pause campaigns gracefully rather than burning retries. |
| **Sender reputation damage from bad CSV lists** | Medium | Enforce strict email validation, pre-send suppression checks, and mandatory one-click unsubscribe headers. |
| **Upstash Redis free-tier command limit** | Low | Tune BullMQ polling/stalled intervals (`stalledInterval`, `drainDelay`) to minimize idle Redis commands. |

---

## Phase 1 Acceptance Criteria

Phase 1 is complete and approved when:
- [x] `docs/PHASE_1_ARCHITECTURE.md` exists and covers all 12 required architectural areas.
- [x] Exactly 12 development phases are defined with clear boundaries, including zero-cost AI personalization in Phase 9.
- [x] Zero-cost (₹0) stack and realistic free-hosting constraints (including persistent worker requirements) are accurately documented with no paid API dependencies.
- [x] Resend capabilities (24h `Idempotency-Key` TTL, SDK option syntax, `409` payload parity, rate limits) and reply management scope/free integration options are accurately represented without unsupported assumptions.
- [x] Database schemas, state machines (including safe campaign & queued-job cancellation), atomic daily quota enforcement, encryption key rotation/recovery, webhook verification, and security mitigations are specified clearly enough to begin Phase 2 scaffolding without ambiguity.
- [x] No application source code has been implemented in this phase.

