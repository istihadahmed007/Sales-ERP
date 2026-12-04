# SalesFlow ERP — Foundation Architecture

## Overview

SalesFlow ERP is structured as a TypeScript-first **modular monolith** backend (`NestJS`), a **Next.js App Router** web client, a **Kotlin / Jetpack Compose** Android client, shared workspace packages (`contracts` and `shared`), and containerized infrastructure (`PostgreSQL` + `Redis`).

This foundation intentionally excludes business-domain modules such as CRM, Accounting, and Sales; it establishes the multi-tenant organizational backbone, module enablement registry, runtime infrastructure, and developer ergonomics required to build those modules cleanly.

---

## Monorepo Layout

```text
.
├── apps/
│   ├── api/                 # NestJS backend (modular monolith, Prisma, BullMQ, OpenAPI)
│   ├── web/                 # Next.js App Router frontend
│   └── android/             # Kotlin + Jetpack Compose Android client
├── packages/
│   ├── contracts/           # Zod schemas, shared API envelopes, error codes, DTO types
│   └── shared/              # Framework-agnostic helpers, constants, tenant context types
├── infra/
│   └── docker/              # Docker Compose stacks, Dockerfiles, Postgres init scripts
└── docs/                    # Architecture, environment, API conventions, local dev guides
```

---

## Dependency Graph

```text
apps/web      ──▶ packages/contracts ──▶ packages/shared
apps/api      ──▶ packages/contracts ──▶ packages/shared
apps/android  ──▶ OpenAPI spec (/docs-json) / REST /api/v1/*
```

Rules:
- `packages/shared` has **zero** dependencies on `apps/*` or framework runtime packages (`@nestjs/*`, `next`, `@prisma/client`).
- `packages/contracts` depends only on `zod` and `packages/shared`.
- `apps/api` and `apps/web` consume `@salesflow/contracts` and `@salesflow/shared` as workspace dependencies.

---

## Core Organizational Hierarchy (Base Models)

The initial database schema defines the structural multi-tenant hierarchy without business verticals:

1. **Tenant (`tenants`)** — Root isolation boundary, subscription tier, billing/lifecycle status, primary slug, and regional defaults.
2. **Company (`companies`)** — Legal/operating entity inside a tenant (`legalName`, `displayName`, `taxId`, `registrationNumber`, `baseCurrency`, `fiscalYearStartMonth`, `countryCode`).
3. **Branch (`branches`)** — Physical or virtual operational unit belonging to a company (`code`, `name`, `type`, `timezone`, `address`, `isHeadquarters`, `status`).
4. **Business Module Catalog (`business_modules`)** — Platform-level registry of installable/configurable capabilities (e.g., `CORE_PLATFORM`, `RETAIL_POS`, `TRAVEL_OPERATIONS`, `INVENTORY`, `ACCOUNTING`, `CRM`, `AI_COPILOT`).
5. **Tenant Module Activation (`tenant_modules`)** — Per-tenant enablement, plan entitlement, and JSON configuration of a `BusinessModule`.
6. **Company Module Override (`company_modules`)** — Optional company-level enablement/configuration overrides within an enabled tenant module.
7. **System Health & Job Audit (`system_audit_logs` / BullMQ telemetry)** — Lightweight foundation hook for future auditability without implementing domain workflows.

---

## Request Lifecycle (NestJS API)

1. **Incoming Request** → `CorrelationIdMiddleware` assigns/propagates `x-request-id` (and optional `x-tenant-id` / `x-company-id` / `x-branch-id` context headers).
2. **Structured Logger (`nestjs-pino`)** → Binds request ID, route, method, duration, and sanitized headers into structured JSON logs (pretty-printed in development).
3. **API Versioning** → URI versioning (`v1` default) under global prefix `/api` → `/api/v1/...`.
4. **Centralized Validation** → Global `ValidationPipe` (`whitelist: true`, `forbidNonWhitelisted: true`, `transform: true`) + Zod contract validation pipes where shared contracts are used.
5. **Controller / Service Execution** → Modular NestJS providers (`DatabaseModule`, `RedisModule`, `QueueModule`, `TenancyModule`, `ModulesRegistryModule`, `HealthModule`).
6. **Response Envelope / Global Exception Filter** → Uniform JSON envelope (`success`, `data` / `error`, `meta` with `requestId`, `timestamp`, `version`).
