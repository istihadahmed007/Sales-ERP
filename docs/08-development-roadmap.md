# 08 — Phased Development Roadmap & Acceptance Gates

Every phase below executes sequentially. **Phase `N+1` starts only after Phase `N` passes all automated and integration acceptance tests against real services.**

---

## Required Environment Variables Before Starting Phase 1

Provide a `.env` file (never committed) with at least the Phase 1 variables below before executing Phase 1 migrations and worker verification:

```env
# Phase 1 — Core Runtime (Required Immediately)
DATABASE_URL="postgresql://user:password@host:5432/salesflow_erp?sslmode=require"
REDIS_URL="rediss://default:password@host:6379"
JWT_ACCESS_SECRET="replace-with-64-char-random-secret"
JWT_REFRESH_SECRET="replace-with-64-char-random-secret"
WEB_ORIGIN="http://localhost:3000"
API_PORT=4000

# Phase 2 — Google OAuth & Email Verification
GOOGLE_CLIENT_ID=""
GOOGLE_CLIENT_SECRET=""
SMTP_HOST=""
SMTP_PORT=587
SMTP_USER=""
SMTP_PASS=""
EMAIL_FROM="no-reply@yourdomain.com"

# Phase 4 / 6 / 8 — S3 Object Storage
S3_ENDPOINT=""
S3_REGION="us-east-1"
S3_BUCKET=""
S3_ACCESS_KEY_ID=""
S3_SECRET_ACCESS_KEY=""

# Phase 7 — WhatsApp Integration
WHATSAPP_ACCESS_TOKEN=""
WHATSAPP_PHONE_NUMBER_ID=""

# Phase 9 — AI Provider
AI_PROVIDER="gemini" # gemini | openai | anthropic
GEMINI_API_KEY=""
```

---

## Phase-by-Phase Roadmap & Acceptance Criteria

| Phase | Scope | Acceptance Gate (Must Pass Before Next Phase) |
| --- | --- | --- |
| **Phase 0** | Architecture, ER diagram, module contracts, OpenAPI spec, RBAC, workflows, security, roadmap | Documentation reviewed & committed (`docs/`) |
| **Phase 1** | Monorepo (`apps/web` Next.js, `apps/api` NestJS, `packages/shared-types`), Prisma schema + first migration on hosted PostgreSQL, BullMQ + Redis health worker, Swagger OpenAPI `/api/docs`, Dockerfiles + `docker-compose.yml`, structured logging | `prisma migrate deploy` succeeds on real Postgres; Redis queue processes test job; `/api/v1/health` reports DB + Redis `UP`; Next.js renders SSR page wired to API; CI lint/build pass |
| **Phase 2** | Register, Argon2id login, email verification, password reset, Google OAuth, JWT refresh rotation, multi-company & branch CRUD, employee invites, RBAC guards, tenant isolation middleware, `AuditLog` | Integration tests prove cross-tenant reads/writes fail with `403/404`, unverified/expired tokens fail, Google OAuth & invite flows persist in Postgres |
| **Phase 3** | Customers, Suppliers, Leads, configurable Pipelines, Lead Scoring, Tasks, Activities, Communication Logs, Segmentation | CRUD + filtering + lead-to-customer conversion verified end-to-end against Postgres with RBAC & branch scoping |
| **Phase 4** | Products, Variants, Barcodes, Warehouses, `StockBalance` & `StockMovement`, Transfers, Adjustments, Purchase Requests, POs, Goods Receiving, Stock Alerts | Concurrent stock test prevents negative stock (`409`); PO receiving updates `StockBalance` and logs movements atomically |
| **Phase 5** | Chart of Accounts, Fiscal Periods, Journal Entries (post/reverse), AR/AP, Expenses, Partial Payments, Bank Recon, Tax Config, Trial Balance, P&L, Balance Sheet, Cash Flow | Unbalanced journal entries rejected; closed period rejects postings; Trial Balance `Debits == Credits` across all posted entries |
| **Phase 6** | Quotations & Manager Approvals, Sales Orders, Order Tracking, Invoices + PDF export, Payment Allocation, Sales Returns, Credit Notes, Commissions, Sales Targets | Quote -> Order -> Invoice -> Partial/Full Payment -> Return -> Credit Note posts matching inventory movements and balanced GL entries |
| **Phase 7** | Automation rule engine (event + cron triggers), BullMQ workers, automatic lead assignment, follow-up & payment reminders, low-stock alerts, Email & WhatsApp dispatchers, Execution history & retries | Triggered rules enqueue BullMQ jobs, write `AutomationExecution`, retry failed jobs with backoff, and dispatch notifications |
| **Phase 8** | Retail POS (shifts, barcode scan, checkout, promotions, loyalty, e-commerce orders, deliveries) & Travel Agency (inquiries, packages, bookings, flights/hotels, passengers, visas, S3 docs, agent commissions) | POS sale & Travel booking both create core `Invoice`, `Customer`, `JournalEntry`, and `CommissionLedger` records without duplicate tables |
| **Phase 9** | Provider-independent AI service, natural-language BI reporting, forecasting, lead scoring, follow-up drafts, overdue risk, inventory reorder suggestions, `AiActionProposal` approval gate | Read tools respect tenant/branch RBAC; mutations halt at `PENDING_APPROVAL` until authorized user approves; zero fabricated numbers |
| **Phase 10** | Native Kotlin + Jetpack Compose Android app (Login, Company switch, Dashboard, CRM, Tasks, Orders, Authorized Payments, Stock view, Notifications, AI assistant, Room offline cache + WorkManager sync) | Gradle build & unit/Room sync tests pass; offline queue replays idempotently via `/sync/push` & `/sync/pull` without duplicate records |
| **Phase 11** | Full Unit, Integration, E2E, Security, Tenant Isolation, Accounting Balance, Inventory Concurrency, Payment Recon, Automation Retry, Android Sync, Load & Backup/Restore tests | All critical test suites green; load & concurrency checks verify zero overselling or ledger imbalance |
| **Phase 12** | Production DB provisioning, HTTPS/Domain, CI/CD migration + deploy pipeline, automated encrypted S3 backups + restore drill, monitoring & error tracking, final runbooks | Production health checks, automated backup/restore verification, and CI/CD pipeline pass |
