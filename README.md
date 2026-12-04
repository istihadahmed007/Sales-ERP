# SalesFlow ERP — Project Foundation

Modular monorepo foundation for **SalesFlow ERP**, providing the multi-tenant organization hierarchy, module governance catalog, NestJS backend core infrastructure, Next.js web shell, Android Kotlin/Compose shell, and containerized PostgreSQL + Redis + BullMQ stack.

> **Scope Note**: Business domain modules (CRM, Accounting, Sales, Inventory, Retail POS, Travel Operations) are registered in the platform `business_modules` catalog only and are intentionally not implemented yet.

## Monorepo Structure

- [`apps/api`](apps/api) — NestJS modular monolith API (Prisma, PostgreSQL, Redis, BullMQ, Pino, OpenAPI, Terminus)
- [`apps/web`](apps/web) — Next.js App Router web shell
- [`apps/android`](apps/android) — Kotlin / Jetpack Compose Android client shell
- [`packages/contracts`](packages/contracts) — Shared Zod schemas and API contracts
- [`packages/shared`](packages/shared) — Framework-agnostic platform constants, types, and helpers
- [`infra/docker`](infra/docker) — Docker Compose definitions, Dockerfiles, PostgreSQL initialization SQL
- [`docs`](docs) — Architecture, API conventions, environment profiles, and local setup guides

## Local Development Quick Start

```bash
# 1. Install workspace dependencies
npm install

# 2. Initialize local .env files from development defaults
npm run env:init

# 3. Start PostgreSQL and Redis (Docker)
npm run infra:up

# 4. Build shared packages, generate Prisma client, migrate & seed
npm run build:packages
npm run db:generate
npm run db:migrate:dev
npm run db:seed

# 5. Start API + Web + Package watchers
npm run dev
```

## Key Endpoints

- Web Shell: `http://localhost:3000`
- API v1 Base: `http://localhost:4000/api/v1`
- OpenAPI Swagger UI: `http://localhost:4000/api/docs`
- OpenAPI Spec JSON: `http://localhost:4000/api/docs-json`
- Health Probes:
  - `GET http://localhost:4000/api/health`
  - `GET http://localhost:4000/api/health/live`
  - `GET http://localhost:4000/api/health/ready`
