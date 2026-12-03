# SmartReach

A zero-cost, full-stack **Smart Email Outreach Automation SaaS** built with React, TypeScript, Express, MongoDB, Redis, BullMQ, and Resend.

> Designed as a production-structured portfolio project demonstrating multi-tenant workspace isolation, durable background job queues, scheduled campaign dispatch, idempotent email delivery, Svix-verified webhooks, local LLM personalization with deterministic fallback, and real-time campaign analytics.

---

## Problem Statement

Cold and targeted email outreach tools typically require paid SaaS subscriptions, lack transparent queue/retry guarantees, or couple slow SMTP/API calls directly to HTTP requests. **SmartReach** solves this with a ₹0-cost architecture:

- Decouples HTTP requests from email delivery using **Redis + BullMQ** background workers.
- Enforces strict **workspace-level tenant isolation** and **rate-limited, idempotent delivery** via Resend (or a local Mock provider).
- Supports **local AI personalization (Ollama)** with an explicit, HTML-escaped template fallback.

---

## Key Features

- **Authentication & Multi-Tenant Isolation:** JWT authentication, bcrypt (`12` rounds) password hashing, and strict `workspaceId` scoping on every database query.
- **Contact Management & CSV Import:** Contact CRUD, tag segmentation, search & pagination, email normalization, and RFC-4180 CSV import with `skip` / `upsert` duplicate handling.
- **Reusable Templates & Campaign Editor:** Subject/HTML/text templates, `{{variable}}` interpolation with fallbacks & HTML escaping, and recipient selection (All Contacts, Tags, or Specific Contacts).
- **AI Personalization (Zero-Cost):** Generates per-recipient subject lines, opening lines, and body variants via local **Ollama**, falling back transparently to a clearly labelled `template_fallback` when Ollama is unavailable.
- **Background Queueing, Scheduling & Retries:**
  - Immediate dispatch (`POST /campaigns/:id/send`) and future scheduling (`POST /campaigns/:id/schedule`) via BullMQ delayed jobs.
  - Safe campaign cancellation (`POST /campaigns/:id/cancel`).
  - Exponential-backoff retries for transient failures (`429`/`5xx`) and immediate `UnrecoverableError` for permanent failures (`4xx`), guarded by atomic MongoDB claims and Resend `Idempotency-Key`.
- **Resend Webhooks, Analytics & Reply Management:**
  - Svix-verified webhook ingestion (`delivered`, `bounced`, `complained`, `opened`, `clicked`, `email.received`) with `svixId` deduplication and auto-suppression.
  - Campaign analytics dashboard (KPIs, status/date filters, stacked performance bars, recipient-level status).
  - Inbox/Replies tab for inbound replies (`email.received`) with Read/Unread tracking.

---

## Architecture Overview

```text
React + Vite SPA  ──(REST + JWT)──▶  Express API  ──▶  MongoDB (Mongoose)
                                            │
                                      Enqueue Jobs
                                            ▼
                                      Redis + BullMQ
                                            │
                                    Consume & Rate-Limit
                                            ▼
                                     BullMQ Worker  ──▶  Resend API (or Mock)
                                                               │
                                   Signed Webhooks (Svix) ◀────┘
```

- **Modular Monolith + Dedicated Worker:** `apps/api` handles HTTP validation, auth, webhooks, and job enqueueing; `apps/worker` handles scheduled campaign fan-out and rate-limited (`2 req/sec`) email dispatch.
- **Shared Package (`packages/shared`):** Single source of truth for Mongoose models (`Workspace`, `Contact`, `Template`-adjacent refs, `Campaign`, `CampaignRecipient`), queue contracts, personalization, encryption, and email providers.

---

## Technology Stack

| Layer                  | Technology                                                            |
| :--------------------- | :-------------------------------------------------------------------- |
| **Frontend**           | React 18, TypeScript, Vite 6, Tailwind CSS                            |
| **Backend API**        | Node.js (20+), Express, TypeScript, Zod, Helmet, `express-rate-limit` |
| **Worker & Queue**     | BullMQ, `ioredis`, Redis                                              |
| **Database**           | MongoDB, Mongoose                                                     |
| **Email & Webhooks**   | Resend (`resend` SDK), Svix (`svix`)                                  |
| **AI Personalization** | Ollama (local LLM) + deterministic template fallback                  |
| **Security**           | `bcryptjs`, `jsonwebtoken`, Node `crypto` (AES-256-GCM keyring)       |

---

## Project Folder Structure

```text
SmartReach/
├── apps/
│   ├── api/                 # Express REST API, auth, routes, webhooks, tests
│   ├── web/                 # React + Vite + Tailwind CSS SPA
│   └── worker/              # BullMQ worker (email-send & campaign-scheduler)
├── packages/
│   └── shared/              # Shared models, providers, personalization, queue types
├── docs/                    # Architecture, phase specs, and deployment guide
├── docker-compose.yml       # Local MongoDB 7 + Redis 7
├── .env.example             # Safe environment variable template
└── package.json             # npm workspaces root
```

---

## Application Screenshots

> _Screenshots are not committed yet. After running the app locally (`npm run dev`), capture and place images in `docs/screenshots/`:_

- **Contacts & CSV Import:** `docs/screenshots/contacts.png` _(placeholder)_
- **Campaign Editor & AI Variants:** `docs/screenshots/campaigns-ai.png` _(placeholder)_
- **Analytics Dashboard & Replies Inbox:** `docs/screenshots/analytics.png` _(placeholder)_

---

## Installation & Local Setup

### Prerequisites

- **Node.js** `>= 20.0.0` and **npm**
- **MongoDB** (local service or Docker)
- **Redis** (Docker, local Redis, or free-tier Redis Cloud / Upstash)

### 1. Install Dependencies

```bash
npm install
```

### 2. Configure Environment Variables

```bash
cp .env.example .env
# On Windows PowerShell: Copy-Item .env.example .env
```

Update `.env` with strong local secrets (see [Environment Configuration](#environment-variable-configuration)).

### 3. Start MongoDB & Redis

Using Docker Compose:

```bash
docker compose up -d
```

_(Or point `MONGODB_URI` and `REDIS_URL` in `.env` to your local/free-tier instances.)_

### 4. Build Shared Package & Start All Services

```bash
npm run build --workspace=@smartreach/shared
npm run dev
```

This starts:

- **Frontend:** `http://localhost:5173`
- **API:** `http://localhost:4000` (`GET /api/v1/health`)
- **Worker:** BullMQ listener on `email-send` and `campaign-scheduler`

---

## Environment Variable Configuration

See [.env.example](.env.example) for all variables:

| Variable                                           | Purpose                                                          |
| :------------------------------------------------- | :--------------------------------------------------------------- |
| `PORT`, `CORS_ORIGIN`, `APP_URL`, `API_URL`        | API port and frontend/CORS URLs                                  |
| `MONGODB_URI`                                      | MongoDB connection string                                        |
| `REDIS_URL`                                        | Redis connection string (used by API & Worker)                   |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`          | JWT signing secrets (must be changed in production)              |
| `ACTIVE_ENCRYPTION_KEY_VERSION`, `ENCRYPTION_KEYS` | Versioned 256-bit hex keyring for AES-256-GCM workspace API keys |
| `EMAIL_PROVIDER`                                   | `mock` (local simulation) or `resend` (live delivery)            |
| `RESEND_API_KEY`, `RESEND_DEFAULT_FROM`            | Resend API key and default sender                                |
| `RESEND_WEBHOOK_SECRET`                            | Svix signing secret (`whsec_...`) from Resend Webhooks           |
| `OLLAMA_BASE_URL`, `OLLAMA_MODEL`                  | Optional local Ollama endpoint and model (`llama3.2`)            |
| `VITE_API_URL`                                     | API base URL for Vite frontend                                   |

---

## API Overview

Base path: `/api/v1` (protected routes require `Authorization: Bearer <accessToken>`):

- **Health:** `GET /health`
- **Auth:** `POST /auth/register`, `POST /auth/login`, `GET /auth/me`
- **Contacts:** `GET /contacts`, `GET /contacts/tags`, `POST /contacts`, `POST /contacts/import`, `PATCH /contacts/:id`, `DELETE /contacts/:id`
- **Templates:** `GET /templates`, `GET /templates/:id`, `POST /templates`, `PATCH /templates/:id`, `DELETE /templates/:id`, `POST /templates/preview`
- **Campaigns:** `GET /campaigns`, `GET /campaigns/:id`, `POST /campaigns`, `PATCH /campaigns/:id`, `DELETE /campaigns/:id`, `POST /campaigns/:id/preview`, `POST /campaigns/:id/test-send`, `POST /campaigns/:id/send`, `POST /campaigns/:id/schedule`, `POST /campaigns/:id/cancel`, `POST /campaigns/:id/ai-personalize`, `GET /campaigns/:id/personalized-recipients`, `PATCH /campaigns/:id/recipients/:recipientId`
- **Analytics:** `GET /analytics/overview`, `GET /analytics/campaigns/:id`
- **Replies:** `GET /replies`, `PATCH /replies/:id/read`
- **Webhooks:** `POST /webhooks/resend` (Svix-verified, raw body)

---

## Email Provider, AI & Webhook Configuration

- **Mock Mode (`EMAIL_PROVIDER=mock`):** Logs simulated emails and returns `mock_<hex>` IDs without calling external APIs.
- **Resend Mode (`EMAIL_PROVIDER=resend`):** Uses `RESEND_API_KEY`. Note: Resend's unverified `onboarding@resend.dev` sender only delivers to your own Resend account email; verify a domain at `resend.com/domains` to send to arbitrary recipients.
- **AI Personalization:** Start Ollama locally (`ollama run llama3.2`) for `AI (Ollama)` generation. If Ollama is not running, SmartReach uses `Template Fallback` (`personalizationSource: "template_fallback"`).
- **Webhooks:** Point Resend Webhooks to `https://<your-domain-or-tunnel>/api/v1/webhooks/resend` and set `RESEND_WEBHOOK_SECRET`. Inbound replies require Resend Inbound (`email.received` + MX subdomain).

---

## Testing & Verification

```bash
npm run build
npm run typecheck
npm run lint
npm run format:check
npm test
```

Tests in `apps/api/tests/` use Node's built-in `node:test` runner (`tsx --test`), `MockEmailProvider`, and Svix-signed webhook payloads without sending real emails.

---

## Known Limitations

- **Inbound Reply Capture:** Requires a custom domain with Resend Inbound MX records and a reachable webhook URL; without it, the Replies inbox remains empty.
- **Free-Tier Worker Hosting:** Free PaaS web services (e.g., Render Free) sleep on idle and do not support always-on background workers. Production BullMQ workers require an Always-Free Cloud VM (Oracle/GCP) or self-hosted Docker + Cloudflare Tunnel.
- **Single-Owner Workspaces:** MVP assumes one owner per workspace (team invites/RBAC are post-MVP).

---

## Additional Documentation

- [Phase 1: Requirements & Architecture](docs/PHASE_1_ARCHITECTURE.md)
- [Deployment & Technical Reference](docs/DEPLOYMENT_AND_REFERENCE.md)
