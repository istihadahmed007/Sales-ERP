# SalesFlow ERP — Production Connected Business Management System

SalesFlow ERP is a production-ready, multi-tenant Sales & Inventory ERP powered by **Next.js 16 App Router** (`apps/web`), **NestJS + Prisma + BullMQ** (`apps/api`), **Supabase PostgreSQL & Auth** with Row Level Security, **Google Contacts**, **Gmail OAuth / Custom SMTP**, and server-side workflow automation.

---

## Core Architecture & Capabilities

- **Zero Demo Data**: Clean onboarding workspace (`Owner`, `Admin`, `Sales`, `Inventory`, `Accountant` roles) backed directly by PostgreSQL — no sample fixtures, no fake contacts, no mock integrations.
- **Safe One-Time LocalStorage Migration**: Automatically backs up any legacy `northstar_sales_erp_db_v1` browser storage, filters out identifiable demo fixtures, and offers genuine user records for one-click PostgreSQL import.
- **Temporary Direct-Access Development Mode (`AUTH_MODE=disabled`)**: In local development (`NODE_ENV=development`), the ERP opens directly to the workspace without a login screen while preserving all PostgreSQL company relations, RBAC guards, and modular Supabase authentication code. Switching to `AUTH_MODE=supabase` & `NEXT_PUBLIC_AUTH_MODE=supabase` restores full login/OAuth immediately — and `NODE_ENV=production` strictly rejects `AUTH_MODE=disabled` on startup so an unauthenticated instance cannot be deployed publicly.
- **Supabase Auth & Multi-Tenant RBAC + RLS (Production Mode)**: Google OAuth login, email/password login, email verification, and password reset (`/auth/reset-password`) with synchronized workspace bootstrap, PostgreSQL Row Level Security, and anti-escalation role guards.
- **Transactional ERP Workflows**:
  - CRM Contacts (`Google Contacts` import/export sync + CSV import/export + normalized email/phone deduplication + manual-edit protection), Leads, Kanban Pipeline, Follow-up Tasks, and Customer Profiles.
  - Products & Inventory with atomic stock adjustments, database `CHECK (stock_quantity >= 0)` constraints, and `SELECT ... FOR UPDATE` PostgreSQL transactions preventing overselling and restoring stock on cancellation.
  - Quotes, Sales Orders, Invoices (`UNIQUE (company_id, order_id)`), and idempotent Payment Recording (`Idempotency-Key` + duplicate-payment protection) with `pdfkit`-generated PDF Quote & Invoice attachments.
- **Real Email Center & Automation Engine**:
  - Gmail OAuth (`gmail.send`) and live-verified Custom SMTP (AES-256-GCM encrypted credentials stored strictly server-side with SSRF host protection and test email delivery).
  - BullMQ + `@Cron` workflow automation covering new leads, follow-ups, inactive leads, quote follow-ups, high-discount alerts, low-stock alerts, customer reorder cadence, due/overdue invoices, and payment receipts — gated by explicit customer auto-email approval and RFC 8058 unsubscribe compliance.
- **Health Probes & Observability**:
  - `GET /api/v1/health/live` (liveness), `GET /api/v1/health/ready` (readiness), `GET /api/v1/health` (dependency status), and authenticated `POST /api/v1/health/worker-ping` (Owner/Admin BullMQ verification).

---

## Monorepo Layout

```text
├── apps/
│   ├── api/                 # NestJS REST API, Prisma ORM, PDF generation, OAuth, BullMQ workers
│   └── web/                 # Next.js 16 App Router ERP frontend
├── packages/
│   └── shared-types/        # Shared TypeScript contracts & enums across web & api
├── infra/docker/            # Production Dockerfiles & Compose stack
├── docs/
│   └── deployment-and-oauth.md  # Production VPS/Docker & OAuth configuration guide
└── .env.example             # Safe environment template (no real credentials)
```

---

## Quick Local Setup (Node.js 24+)

```bash
# 1. Install workspace dependencies
npm ci

# 2. Configure environment variables
cp .env.example .env
# Fill in your Supabase DATABASE_URL, DIRECT_URL, SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY,
# NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, INTEGRATION_ENCRYPTION_KEY
# (node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"),
# REDIS_URL, and optional GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET.
# Note: SUPABASE_SERVICE_ROLE_KEY is NOT used by SalesFlow ERP.

# 3. Generate Prisma client & run non-destructive migrations
npm run prisma:generate
npm run prisma:migrate

# 4. Run production build, type-checks, and automated tests
npm run build
npm run lint
npm run test

# 5. Start API, Background Worker, and Web dev servers (in separate terminals)
npm run dev:api
npm run dev:worker
npm run dev:web
```

For production deployment (Hostinger VPS, PM2, Docker, Nginx), Supabase Auth setup, Google Contacts/Gmail OAuth configuration, Custom SMTP, verification checks, and rollback procedures, see **[docs/deployment-and-oauth.md](docs/deployment-and-oauth.md)**.
