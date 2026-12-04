# SalesFlow ERP — Environment Configuration

SalesFlow ERP supports three explicit runtime profiles driven by `NODE_ENV`:

- **`development`** — Local development (pretty logs, Swagger enabled, local PostgreSQL + Redis, permissive CORS for `localhost:3000`).
- **`test`** — Automated unit, integration, and E2E testing (silent/minimal logs, isolated `salesflow_test` database and Redis DB `1`, Swagger disabled by default).
- **`production`** — Hardened runtime (structured JSON logs, strict secret enforcement, explicit CORS origins, non-default database/Redis credentials required).

---

## Configuration Precedence

1. Process environment variables (Docker Compose, Kubernetes, CI/CD secrets manager)
2. Explicit `ENV_FILE` path (when set)
3. Profile-specific file: `.env.<NODE_ENV>.local` → `.env.<NODE_ENV>`
4. Fallback local file: `.env.local` → `.env`

All API variables are validated at startup via `apps/api/src/config/env.schema.ts` using Zod. Invalid or missing required variables terminate boot immediately with field-level diagnostics.

---

## Variable Reference

| Variable | Environments | Default (Dev) | Purpose |
| :--- | :--- | :--- | :--- |
| `NODE_ENV` | All | `development` | Active runtime profile (`development`, `test`, `production`) |
| `APP_NAME` | All | `SalesFlow ERP API` | Service display name |
| `APP_VERSION` | All | `0.1.0` | Reported in `/api/v1/system/info` & OpenAPI |
| `API_PORT` | All | `4000` | HTTP listen port for NestJS API |
| `API_HOST` | All | `0.0.0.0` | Bind host for NestJS API |
| `API_GLOBAL_PREFIX` | All | `api` | Global API prefix |
| `API_DEFAULT_VERSION` | All | `1` | Default URI version (`/api/v1`) |
| `WEB_PORT` | All | `3000` | Next.js web listen port |
| `NEXT_PUBLIC_API_URL` | Web | `http://localhost:4000/api/v1` | Public API base URL used by Next.js client |
| `API_INTERNAL_URL` | Web | `http://localhost:4000` | Server-side Next.js URL for health/SSR calls |
| `DATABASE_URL` | API / Prisma | `postgresql://salesflow:salesflow_dev@localhost:5432/salesflow_dev?schema=public` | Primary PostgreSQL connection URI |
| `REDIS_HOST` | API | `localhost` | Redis host |
| `REDIS_PORT` | API | `6379` | Redis port |
| `REDIS_PASSWORD` | API | *(empty)* | Optional Redis password |
| `REDIS_DB` | API | `0` (`1` in test) | Redis logical database index |
| `BULLMQ_PREFIX` | API | `salesflow` | Queue key namespace in Redis |
| `WORKER_ENABLED` | API | `true` | Enables in-process BullMQ workers |
| `LOG_LEVEL` | API | `debug` (dev), `silent` (test), `info` (prod) | Pino log verbosity |
| `LOG_PRETTY` | API | `true` (dev), `false` (test/prod) | Pretty-print logs in terminal |
| `SWAGGER_ENABLED` | API | `true` (dev), `false` (test/prod) | Exposes `/api/docs` and `/api/docs-json` |
| `CORS_ORIGINS` | API | `http://localhost:3000` | Comma-separated allowed browser origins |
| `APP_JWT_SECRET` | API | Dev placeholder (enforced `>=32` chars in prod) | Future auth token signing secret placeholder |
| `OTEL_ENABLED` | API | `false` | Hook for OpenTelemetry export |
