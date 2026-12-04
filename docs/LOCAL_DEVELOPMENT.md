# SalesFlow ERP — Local Development Guide

## Prerequisites

- **Node.js** `>= 22` (verified on Node `v24.20.0`) & **npm** `>= 10`
- **Docker & Docker Compose** (recommended for PostgreSQL 16 + Redis 7), **or** native local PostgreSQL 16 + Redis 7
- **Android Studio / JDK 17 + Android SDK** (optional, for `apps/android`)

---

## Quick Start (Docker Infra + Local App Processes)

1. **Install workspace dependencies**:
   ```bash
   npm install
   ```
2. **Start PostgreSQL and Redis via Docker Compose**:
   ```bash
   npm run infra:up
   ```
   This launches:
   - `postgres` on `localhost:5432` (creates both `salesflow_dev` and `salesflow_test` databases)
   - `redis` on `localhost:6379`
3. **Copy local environment defaults (if `.env` is absent)**:
   ```bash
   npm run env:init
   ```
4. **Build shared packages, generate Prisma client, run migrations, and seed base modules**:
   ```bash
   npm run build:packages
   npm run db:generate
   npm run db:migrate:dev
   npm run db:seed
   ```
5. **Start API and Web in development mode**:
   ```bash
   npm run dev
   ```
   - Web App: `http://localhost:3000`
   - NestJS API: `http://localhost:4000/api/v1`
   - OpenAPI Swagger UI: `http://localhost:4000/api/docs`
   - OpenAPI JSON: `http://localhost:4000/api/docs-json`
   - Health Check: `http://localhost:4000/api/health`

---

## Full Containerized Stack

Run PostgreSQL, Redis, API, and Web all inside Docker:
```bash
docker compose -f infra/docker/docker-compose.yml up --build
```

---

## Useful Workspace Scripts

- `npm run dev` — Run `packages` watch + `api` + `web` concurrently
- `npm run build` — Build `contracts`, `shared`, `api`, and `web`
- `npm run test` — Run unit tests across workspaces (`NODE_ENV=test`)
- `npm run test:e2e` — Run NestJS API E2E tests
- `npm run typecheck` — Strict TypeScript check across all workspaces
- `npm run lint` — Lint workspace code
- `npm run db:migrate:dev` — Create/apply Prisma dev migration
- `npm run db:migrate:deploy` — Apply Prisma migrations in CI/production
- `npm run db:seed` — Seed platform `business_modules` catalog and optional demo tenant
- `npm run infra:up` / `npm run infra:down` — Start/stop Docker Postgres & Redis
