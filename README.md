# SalesFlow ERP — Production Connected Business Management System

SalesFlow ERP is a production-ready, multi-tenant Sales & Inventory ERP powered by **Next.js App Router** (`apps/web`), **NestJS + Prisma + BullMQ** (`apps/api`), **Supabase PostgreSQL & Auth** with Row Level Security, **Google Contacts**, **Gmail OAuth / Custom SMTP**, and server-side workflow automation.

---

## Core Architecture & Capabilities

- **Zero Demo Data**: Clean onboarding workspace (`Owner`, `Admin`, `Sales`, `Inventory`, `Accountant` roles) backed directly by PostgreSQL — no sample fixtures, no fake contacts, no mock integrations.
- **Safe One-Time LocalStorage Migration**: Automatically backs up any legacy `northstar_sales_erp_db_v1` browser storage, filters out identifiable demo fixtures, and offers genuine user records for one-click PostgreSQL import.
- **Supabase Auth & Multi-Tenant RBAC + RLS**: Google OAuth login & email/password authentication with PostgreSQL Row Level Security and strict role permissions.
- **Transactional ERP Workflows**:
  - CRM Contacts (`Google Contacts` sync + CSV import/export + normalized email/phone deduplication + manual-edit protection), Leads, Kanban Pipeline, Follow-up Tasks, and Customer Profiles.
  - Products & Inventory with atomic stock adjustments and `SELECT ... FOR UPDATE` PostgreSQL transactions preventing overselling and restoring stock on cancellation.
  - Quotes, Sales Orders, Invoices, and atomic Payment Recording with `pdfkit`-generated PDF Quote & Invoice attachments.
- **Real Email Center & Automation Engine**:
  - Gmail OAuth (`gmail.send`) and live-verified Custom SMTP (AES-256-GCM encrypted credentials stored strictly server-side).
  - BullMQ + `@Cron` workflow automation covering new leads, follow-ups, inactive leads, quote follow-ups, low-stock alerts, customer reorder cadence, due/overdue invoices, and payment receipts — gated by explicit customer auto-email approval and unsubscribe compliance.
- **Settings -> Integrations Dashboard**: Real health probes for Supabase PostgreSQL, Redis/BullMQ, Google Contacts, Gmail OAuth, SMTP handshake verification, sync logs, and configurable company currency & timezone.

---

## Monorepo Layout

```text
├── apps/
│   ├── api/                 # NestJS REST API, Prisma ORM, PDF generation, OAuth, BullMQ workers
│   └── web/                 # Next.js 16 App Router ERP frontend
├── packages/
│   └── shared-types/        # Shared TypeScript contracts & enums across web & api
├── docs/
│   └── deployment-and-oauth.md  # Production Hostinger VPS & OAuth configuration guide
└── .env.example             # Safe environment template (no real credentials)
```

---

## Quick Local Setup

```bash
# 1. Install workspace dependencies
npm install

# 2. Configure environment variables
cp .env.example .env
# Fill in your Supabase DATABASE_URL, DIRECT_URL, NEXT_PUBLIC_SUPABASE_*, SUPABASE_SERVICE_ROLE_KEY,
# INTEGRATION_ENCRYPTION_KEY (openssl rand -hex 32), REDIS_URL, and optional GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET.

# 3. Build shared types & generate Prisma client
npm run build --workspace=@salesflow/shared-types
npm run prisma:generate --workspace=@salesflow/api
npm run prisma:migrate --workspace=@salesflow/api

# 4. Run tests, typecheck/lint, and production builds
npm test
npm run lint
npm run build

# 5. Start API + Web dev servers
npm run dev
```

For production deployment on Hostinger, Supabase Auth Google Login setup, Google Contacts/Gmail OAuth consent configuration, and Custom SMTP instructions, see **[docs/deployment-and-oauth.md](docs/deployment-and-oauth.md)**.
