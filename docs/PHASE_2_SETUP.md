# SmartReach — Phase 2: Project Scaffolding & Local Dev Environment

> **Phase:** 2 of 12  
> **Status:** Completed (with host environment limitation noted below)  
> **Prerequisite:** [Phase 1 Architecture](PHASE_1_ARCHITECTURE.md)

---

## 1. Monorepo Folder Structure

SmartReach uses native **npm workspaces** (`apps/*`, `packages/*`) with zero extra build orchestrator overhead:

```text
SmartReach/
├── apps/
│   ├── api/
│   │   ├── src/
│   │   │   ├── config/env.ts      # Zod-validated API environment config
│   │   │   ├── app.ts             # Express app, Helmet, CORS, /api/v1/health
│   │   │   └── index.ts           # MongoDB & Redis bootstrap + graceful shutdown
│   │   ├── package.json
│   │   └── tsconfig.json
│   ├── web/
│   │   ├── src/
│   │   │   ├── App.tsx            # Phase 2 health-check status UI
│   │   │   ├── index.css          # Tailwind CSS directives
│   │   │   ├── main.tsx           # React entry point
│   │   │   └── vite-env.d.ts      # Vite client types
│   │   ├── index.html
│   │   ├── postcss.config.js
│   │   ├── tailwind.config.js
│   │   ├── vite.config.ts         # Vite dev server + /api proxy to :4000
│   │   ├── package.json
│   │   └── tsconfig.json
│   └── worker/
│       ├── src/
│       │   ├── config/env.ts      # Zod-validated Worker environment config
│       │   └── index.ts           # BullMQ worker + Redis connection + shutdown
│       ├── package.json
│       └── tsconfig.json
├── packages/
│   └── shared/
│       ├── src/index.ts           # API_PREFIX, QUEUE_NAMES, HealthCheckResult
│       ├── package.json
│       └── tsconfig.json
├── docs/
│   ├── PHASE_1_ARCHITECTURE.md
│   └── PHASE_2_SETUP.md
├── .env.example
├── .gitignore
├── .prettierignore
├── .prettierrc
├── docker-compose.yml
├── eslint.config.mjs
├── package.json
├── README.md
└── tsconfig.base.json
```

---

## 2. Configuration Overview

- **TypeScript:** `tsconfig.base.json` enforces `strict: true` and `noUncheckedIndexedAccess: true`. `shared`, `api`, and `worker` target CommonJS for frictionless Node.js execution; `web` uses `ESNext` + `Bundler` for Vite.
- **ESLint & Prettier:** Flat ESLint 9 config (`eslint.config.mjs`) with `typescript-eslint` and `eslint-config-prettier`. Prettier formats all source and config files (`docs/` is excluded via `.prettierignore`).
- **Docker Compose:** `docker-compose.yml` defines `mongo:7` (port `27017`) and `redis:7-alpine` (port `6379`) with persistent named volumes and healthchecks.
- **Environment Variables:** `.env.example` provides safe local defaults and placeholders for Phase 3+ secrets (`JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `UNSUBSCRIBE_SECRET`, `ENCRYPTION_KEYS`, `RESEND_WEBHOOK_SECRET`).

---

## 3. Commands

```bash
# Install all workspace dependencies
npm install

# Start local MongoDB & Redis (requires Docker)
docker compose up -d

# Build all packages
npm run build

# Run typecheck, lint, and formatting checks
npm run typecheck
npm run lint
npm run format:check

# Start all services concurrently (web + api + worker)
npm run dev
```

---

## 4. Verification Results

Executed on Windows (`Node.js v22.9.0`, `npm 11.0.0`):

| Check | Result | Notes |
| :--- | :--- | :--- |
| `npm install` | **Passed** | Installed 383 packages across all workspaces |
| `npm run build` | **Passed** | Built `@smartreach/shared`, `@smartreach/api`, `@smartreach/worker`, and `@smartreach/web` (`vite build`) |
| `npm run typecheck` | **Passed** | Zero TypeScript errors across all 4 workspaces |
| `npm run lint` | **Passed** | Zero ESLint errors |
| `npm run format:check` | **Passed** | All matched files pass Prettier |
| `apps/api` + `/api/v1/health` | **Passed (Degraded)** | Connected to local MongoDB 8.0.4 (`mongodb: "up"`, `api: "up"`, `redis: "down"`, HTTP `503`) |
| `apps/web` (`vite`) | **Passed** | Served `http://localhost:5173/` with HTTP `200` |
| `docker compose up -d` | **Blocked on host** | `docker` CLI is not installed on this machine |
| `apps/worker` Redis connection | **Blocked on host** | Worker booted and attempted Redis connection on `127.0.0.1:6379`, receiving `ECONNREFUSED` because Redis/Docker is not running locally |

---

## 5. Remaining Limitations

1. **Docker & Redis on Current Host:** Docker Desktop/Engine and a local Redis server are not installed on the verification machine, so `docker compose up -d` and live Redis connectivity for `apps/worker` and `/api/v1/health` (`status: "ok"`) could not be verified on this host until Docker or Redis is installed.
2. **Phase 2 Scope Boundaries:** By design, no authentication, Mongoose models, email sending, or business logic are implemented yet (reserved for Phases 3–11).

