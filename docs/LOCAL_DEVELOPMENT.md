# SalesFlow ERP — Local Development & Live Infrastructure Guide

## Prerequisites

- **Node.js** `>= 22` (verified on Node `v24.20.0`) & **npm** `>= 10`
- **Docker & Docker Compose** (for local PostgreSQL 16 + Redis 7 containers), **or** native PostgreSQL 16 + Redis 7 (`psql`, `pg_dump`, `pg_restore` for backup/restore checks)
- **JDK 17 + Android SDK** (optional, for `apps/android`)

---

## Clean-Checkout Verification (Works Without Manual Pre-Build)

Root `pretypecheck`, `prelint`, `pretest`, `pretest:e2e`, and `prebuild` hooks automatically compile `@salesflow/shared` and `@salesflow/contracts` and generate Prisma Client before running workspace checks:

```bash
npm install
npm run typecheck
npm run lint
npm run test
npm run test:e2e
npm run build
```

---

## Local Development With Docker Postgres & Redis

1. **Initialize `.env` defaults** (if `.env` is absent):
   ```bash
   npm run env:init
   ```
   Development override files inject dev-only defaults via `infra/docker/docker-compose.dev.yml`; base `infra/docker/docker-compose.yml` does not bake development secrets.
2. **Start development PostgreSQL & Redis**:
   ```bash
   npm run infra:up
   ```
3. **Apply migrations & seed catalog**:
   ```bash
   npm run db:migrate:deploy
   npm run db:seed
   ```
   One-time Platform Super Admin bootstrap (promotes an already-registered, email-verified `ACTIVE` user; fails closed if any administrator already exists):
   ```bash
   npm run admin:bootstrap -- --email admin@yourcompany.com
   ```
4. **Start dev processes**:
   ```bash
   npm run dev
   ```
   - Web App & Next.js BFF: `http://localhost:3000`
   - NestJS API: `http://localhost:4000/api/v1`
   - OpenAPI Docs (`SWAGGER_ENABLED=true` in dev): `http://localhost:4000/api/docs`
   - Health Checks: `http://localhost:4000/api/health`

---

## Live PostgreSQL & Redis Integration Tests

Live infrastructure suites verify:
- Real PostgreSQL `FORCE ROW LEVEL SECURITY` (`salesflow_app` role) (`apps/api/test/rls.pg-spec.ts`)
- Real PostgreSQL concurrency / transaction rollback behavior (`apps/api/test/concurrency.pg-spec.ts`)
- Live Redis ping & BullMQ queue round-trip (`apps/api/test/redis-bullmq.live-spec.ts`)

Run safely against a **disposable local or CI test database** (never point `DATABASE_URL` at a production database — `assertSafeNonProductionTestDb` aborts if `NODE_ENV=production` or the DB/host looks like production):

```bash
# Optional local run (skips clearly when DB/Redis are unavailable unless REQUIRE_LIVE_INFRA_TESTS=true)
npm run test:live --workspace=@salesflow/api

# Fail-closed gate used in CI with live Postgres + Redis services:
REQUIRE_LIVE_INFRA_TESTS=true npm run test:live --workspace=@salesflow/api
```

---

## Other Workspace & Ops Commands

- `npm run config:prod:check` — Validate `.env.production` (or `--env-file <path>`) with sanitized `[PASS]`/`[FAIL]` output
- `npm run infra:prod:config` — Validate `.env.production` AND resolve `docker-compose.yml` + `docker-compose.prod.yml` config
- `npm run infra:prod:up` — Fail-closed config check followed by production Compose launch (requires valid `.env.production`)
- `npm run db:backup` / `npm run db:restore-verify` — Verified `pg_dump -Fc` + SHA-256 backup and temporary DB restore verification
- `npm run load:test` — HTTP throughput / p50 / p95 / p99 load smoke test against a running server
- `cd apps/android && ./gradlew testDevDebugUnitTest assembleDevDebug` — Android JVM unit tests & dev APK build
