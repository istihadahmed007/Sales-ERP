# SalesFlow ERP

Multi-tenant modular **ERP & Revenue Operations** platform comprising a NestJS modular monolith API (`apps/api`), a Next.js App Router web shell (`apps/web`), a native Kotlin / Jetpack Compose Android client (`apps/android`), shared TypeScript contracts (`packages/shared`, `packages/contracts`), PostgreSQL + Row-Level Security, Redis + BullMQ, and Docker Compose deployment manifests.

---

## Monorepo Structure

- [`apps/api`](apps/api) — NestJS modular monolith API (Prisma, PostgreSQL with RLS, Redis, BullMQ, Pino, OpenAPI, Terminus, Telemetry/Error Monitoring)
- [`apps/web`](apps/web) — Next.js App Router workspace UI + BFF cookie session endpoints (`/api/auth/*`)
- [`apps/android`](apps/android) — Kotlin / Jetpack Compose offline-first Android app (Room, Retrofit, WorkManager, DataStore)
- [`packages/contracts`](packages/contracts) — Shared Zod schemas and API contracts
- [`packages/shared`](packages/shared) — Framework-agnostic platform constants, permissions, and envelope types
- [`infra/docker`](infra/docker) — Base Compose, dev override, fail-closed prod Compose, Dockerfiles, and Postgres bootstrap SQL
- [`docs`](docs) — Architecture, API conventions, environment profiles, local setup, security architecture, and readiness audit report

---

## ERP Business Scope & Verification Status

| Area / Capability | Status | Details & Caveats |
|---|---|---|
| **Multi-Tenant Identity, RBAC & Scoped Isolation** | Implemented | Argon2id passwords, Google PKCE/ID-token OAuth, JWT access + rotating refresh token families, reuse detection, hierarchical `TENANT`/`COMPANY`/`BRANCH` RBAC, anti-escalation, Web BFF `HttpOnly`/`SameSite=Lax` + CSRF, operator-only `/api/v1/system/*`, PostgreSQL `FORCE ROW LEVEL SECURITY` (`salesflow_app` role). Live PG RLS suite requires running PostgreSQL (`npm run test:live`). |
| **CRM & Pipeline** | Implemented | Leads, kanban board, pipelines/stages, customer/supplier parties, segments, activities, tasks, notes, and attachments across API, Web, and Android. |
| **Catalog, Inventory & Procurement** | Implemented | Products, variants, barcode lookup, price lists, warehouses, double-entry stock ledger movements, reservations, lots/serials, inter-warehouse transfers, stock counts, suppliers, PRs, POs, GRNs, purchase returns. Verified in-memory & unit tests; PG `SELECT ... FOR UPDATE` concurrency tests live in `npm run test:live`. |
| **Double-Entry Accounting & Subledger** | Implemented | Chart of accounts, fiscal periods, automated posting rules, balanced GL journals, AR invoices, AP bills, payments & allocations, expenses, commissions, P&L, Balance Sheet, Trial Balance, Cash Flow, and Aging reports. |
| **Sales Management, Billing & Returns** | Implemented | Quotation revisions/approvals, order conversion, stock allocation & backorder PR linking, deliveries, auto-GL invoicing, partial/multi-invoice payments, credit notes, refund requests, sales returns, targets, commissions, printable docs, and bounded deterministic pagination (`limit <= 100`). |
| **Business Workflow Automation** | Implemented | Visual DAG builder (trigger/condition/action/delay nodes), test mode, approvals before sensitive actions, retry policies, idempotency, templates, webhook delivery logs. |
| **Retail & Travel Extensions** | Implemented | Company-level extension activation (`RETAIL_POS`, `TRAVEL_OPERATIONS`), POS terminals/sessions/checkout/barcode/loyalty/online orders/returns, travel inquiries/packages/quotations/bookings/passengers/visas/document vault/costing/commissions/installments. |
| **AI BI Copilot & Tool Governance** | Implemented (Local Deterministic) | Provider-independent AI gateway (`LOCAL_DETERMINISTIC` verified; optional external REST/OpenAI/Gemini/Anthropic adapters), RBAC-checked read tools, PII redaction, prompt versioning, human-approved action proposals, usage/budget policies. |
| **Email SMTP / Approved WhatsApp / Push / External LLMs** | Partial / Config-Required | Engine, persistence, approval gates, and payload builders are implemented; live outbound SMTP, WhatsApp Business API credentials, external LLM API keys, and Android FCM `google-services.json` must be supplied per environment. |
| **Live PostgreSQL & Redis Verification** | Live-Infra Required | `npm run test:live --workspace=@salesflow/api` executes real PG RLS, transaction/concurrency row locks, and Redis/BullMQ queue suites when `DATABASE_URL` and `REDIS_HOST` are running (skipped locally without backing services; enforces failure when `REQUIRE_LIVE_INFRA_TESTS=true`). |
| **Payroll / HCM** | Not Implemented | Out of current ERP scope (no employee payroll, leave, attendance, or tax withholding). |
| **Fixed Assets Register & Depreciation** | Not Implemented | Out of current ERP scope (no asset capitalisation, depreciation schedules, or disposals). |
| **Country-Specific Tax / Statutory E-Invoicing Localization** | Not Implemented | Core configurable `tax_rates` exist; statutory e-invoicing connectors (e.g., ZATCA, SAF-T, GST/VAT filings) are not implemented. |
| **Live Bank Feed Sync & Multi-Entity Consolidations** | Not Implemented | Manual statement models/AR-AP tracking exist; automated bank-feed sync (Plaid/MT940/OFX) and intercompany consolidation eliminations are out of current scope. |

---

## Clean-Checkout Quick Start

```bash
# 1. Install dependencies from a fresh clone
npm install

# 2. Initialize local .env development defaults
npm run env:init

# 3. Verify packages, Prisma generation, TypeScript, ESLint, unit tests, E2E, and builds
#    (Root scripts automatically prepare workspace packages & Prisma Client)
npm run typecheck
npm run lint
npm run test
npm run test:e2e
npm run build

# 4. Start local Docker PostgreSQL & Redis + migrate & seed (when Docker is installed)
npm run infra:up
npm run db:migrate:deploy
npm run db:seed

# 5. Start API + Web + workspace package watchers
npm run dev
```

For production Docker deployment checks, run `npm run config:prod:check` (or `npm run infra:prod:config` when Docker CLI is installed). See [docs/ENVIRONMENT.md](docs/ENVIRONMENT.md), [docs/LOCAL_DEVELOPMENT.md](docs/LOCAL_DEVELOPMENT.md), [docs/AUTH_AND_SECURITY.md](docs/AUTH_AND_SECURITY.md), and [docs/PRODUCTION_READINESS_AUDIT_REPORT.md](docs/PRODUCTION_READINESS_AUDIT_REPORT.md).

## Key Endpoints

- Web UI & BFF Auth: `http://localhost:3000` (`/api/auth/login`, `/api/auth/refresh`, `/api/auth/logout`, `/api/auth/csrf`)
- API v1 Base: `http://localhost:4000/api/v1`
- OpenAPI Swagger UI (dev only): `http://localhost:4000/api/docs`
- Health Probes:
  - `GET http://localhost:4000/api/health`
  - `GET http://localhost:4000/api/health/live`
  - `GET http://localhost:4000/api/health/ready`
