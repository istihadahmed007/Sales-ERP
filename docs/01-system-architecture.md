# 01 — System Architecture

## 1. Architectural Style

SalesFlow ERP uses a **Modular Monolith Backend + Multi-Client Architecture** organized in a single repository:

1. **Web Application (`apps/web`)**: Next.js (App Router) + TypeScript + Tailwind CSS providing SSR/streaming shell, light/dark themes, responsive enterprise views, interactive tables, printable invoices/quotations, and real-time notification streams.
2. **Backend API & Worker (`apps/api`)**: NestJS + TypeScript exposing versioned REST + OpenAPI endpoints (`/api/v1/*`) and running BullMQ background workers backed by Redis.
3. **Database (`PostgreSQL + Prisma`)**: Single source of truth enforcing ACID transactions for inventory allocation, double-entry journal posting, invoice settlement, and multi-tenant isolation.
4. **Native Android App (`apps/android`)**: Kotlin + Jetpack Compose + Material 3 built offline-first with Room local persistence, encrypted DataStore token storage, Ktor/Retrofit API client, and WorkManager background sync.
5. **Object Storage (`S3-compatible`)**: Pre-signed upload/download workflows for attachments, company logos, printable PDFs, receipts, passport scans, and visa documents.
6. **Provider-Independent AI Layer**: Abstracted `AiProvider` interface inside `apps/api` supporting Gemini, OpenAI, or Anthropic via server-side adapters, with schema-validated tool execution and mandatory human approval for state-changing or financial operations.

---

## 2. High-Level Topology

```mermaid
flowchart TB
    Web["Next.js Web App (TypeScript)"] -->|"HTTPS REST + SSE"| Api["NestJS API Gateway & Modules"]
    Android["Android App (Kotlin + Compose + Room)"] -->|"HTTPS REST + Delta Sync"| Api

    Api -->|"Prisma ORM (ACID + Tenant Scope)"| Pg[("PostgreSQL Database")]
    Api -->|"Enqueue Jobs & Cache"| Redis[("Redis")]
    Redis -->|"Job Processing"| Worker["BullMQ Workers (Email, WhatsApp, Automations, Sync, Reports)"]
    Worker -->|"Prisma ORM"| Pg
    Api -->|"Pre-signed URLs"| S3["S3-Compatible Object Storage"]
    Worker -->|"Invoices / PDFs / Backups"| S3

    Api -->|"Tool Calls (Read/Draft)"| Ai["AI Orchestrator (Provider-Independent)"]
    Ai -->|"Structured Prompts"| Llm["Configured LLM Provider (Gemini / OpenAI / Anthropic)"]
    Worker -->|"Outbound Dispatch"| Ext["SMTP Email / WhatsApp Cloud API"]
```

---

## 3. Target Monorepo Directory Structure

```text
salesflow-erp/
  apps/
    web/                    # Next.js App Router frontend (TypeScript)
      src/
        app/                # Route groups: (auth), (dashboard), pos/, travel/
        components/         # Shared UI primitives, data tables, theme provider
        features/           # Feature modules mirroring ERP domains
        lib/                # Typed OpenAPI client, auth session, formatters
    api/                    # NestJS modular monolith + BullMQ workers
      prisma/
        schema.prisma       # Multi-tenant relational schema + migrations
        seed.ts             # Idempotent system bootstrap (default COA, permissions)
      src/
        common/             # Tenant context, RBAC guards, audit interceptor, idempotency
        modules/            # 17 domain modules + auth + files + sync
        workers/            # BullMQ processors (automation, email, whatsapp, reports)
    android/                # Kotlin + Jetpack Compose project
      app/
        src/main/java/com/salesflow/erp/
          data/             # Room DB, DAOs, Retrofit/Ktor client, SyncEngine
          domain/           # Use cases & repositories
          ui/               # Compose screens (Dashboard, CRM, Orders, POS/Stock, AI)
          workers/          # WorkManager periodic/expedited sync
  packages/
    shared-types/           # Shared TypeScript DTOs, enums, permission keys, Zod schemas
  docs/                     # Phase 0 architecture & Phase 12 runbooks
  infra/
    docker/                 # Dockerfiles & docker-compose (web, api, worker)
    github/                 # CI/CD workflows (lint, test, build, migrate, deploy)
```

---

## 4. Core Engineering Principles

1. **Shared Core, Zero Duplication**:
   - Retail POS and Travel Agency extensions do **not** maintain separate user tables, customer tables, invoice ledgers, or accounting engines.
   - Every retail receipt, e-commerce order, or travel booking links directly to the core `Customer`, `User`, `Invoice`, `Payment`, and `JournalEntry` models.
2. **Strict Transactional Boundaries**:
   - Stock updates and double-entry ledger postings always execute inside `prisma.$transaction(...)`.
   - Financial records use integer minor units (`BigInt` cents or `Decimal(18, 4)`) to prevent floating-point drift.
   - Posted journal entries are immutable; corrections require a reversing journal entry linked via `reversedEntryId`.
3. **Idempotency & Concurrency Control**:
   - All mutating financial, POS checkout, stock transfer, and Android sync endpoints require an `Idempotency-Key` header stored with request hash and response snapshot in PostgreSQL/Redis.
   - Inventory stock levels enforce optimistic locking (`version` column) or row-level locks (`SELECT ... FOR UPDATE`) to prevent concurrent overselling.
4. **Offline-First Mobile Synchronization**:
   - Android writes locally to Room (`pending_mutations` outbox with client UUIDs and `Idempotency-Key`s) and synchronizes via `WorkManager` against `/api/v1/sync/push` and `/api/v1/sync/pull` using monotonic server watermarks (`updatedAt` + `syncCursor`).
5. **Observability & Error Handling**:
   - Structured JSON logs (Pino) with correlation IDs (`X-Request-Id`), tenant IDs (`companyId`), and user IDs (`userId`) — never logging secrets, tokens, or PII payloads.
   - RFC 7807 / RFC 9457 error responses with machine-readable error codes and field-level validation details.
