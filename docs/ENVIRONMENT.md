# SalesFlow ERP — Environment & Deployment Configuration

SalesFlow ERP supports three explicit runtime profiles driven by `NODE_ENV`:

- **`development`** — Local development (pretty logs, Swagger enabled, local PostgreSQL + Redis, permissive CORS for `localhost:3000`).
- **`test`** — Automated unit, integration, and E2E testing (minimal logs, isolated `salesflow_test` database and Redis DB `1`, Swagger disabled by default).
- **`production`** — Hardened fail-closed runtime (structured JSON logs, strict secret enforcement, explicit HTTPS CORS origins, `SWAGGER_ENABLED=false`, `COOKIE_SECURE=true`, non-default database/Redis credentials required).

---

## Google OAuth Setup

Google sign-in is optional until credentials are configured. To enable it, create a Google OAuth 2.0 **Web application** client in Google Cloud Console and configure all three API environment values:

- `GOOGLE_OAUTH_CLIENT_ID`: the Web application client ID.
- `GOOGLE_OAUTH_CLIENT_SECRET`: the Web application client secret (server-side only; never use a `NEXT_PUBLIC_` variable).
- `GOOGLE_OAUTH_REDIRECT_URI`: the exact web BFF callback URL registered in Google Cloud Console.

Local callback: `http://localhost:3000/api/auth/google/callback`

Production callback: `https://YOUR_WEB_DOMAIN/api/auth/google/callback`

The redirect URI must match exactly in Google Cloud Console and the API environment. The web BFF handles the callback and writes its own HttpOnly refresh cookie. The API uses Redis for one-time PKCE state; production Google OAuth fails closed when Redis is unavailable.

## Configuration Precedence & Docker Compose Separation

1. Process environment variables (CI/CD secrets manager, host environment)
2. Explicit `ENV_FILE` path (when set)
3. Profile-specific file: `.env.<NODE_ENV>.local` → `.env.<NODE_ENV>`
4. Fallback local file: `.env.local` → `.env`

In Docker Compose:
- [`infra/docker/docker-compose.yml`](../infra/docker/docker-compose.yml) defines shared services without development credentials or secret fallbacks.
- [`infra/docker/docker-compose.dev.yml`](../infra/docker/docker-compose.dev.yml) supplies local development defaults (`salesflow_dev` DB, local dev JWT keys, host-exposed DB/Redis ports, `SWAGGER_ENABLED=true`).
- [`infra/docker/docker-compose.prod.yml`](../infra/docker/docker-compose.prod.yml) requires `.env.production`, passes variables from `.env.production` cleanly without base `environment:` overrides, fails closed (`${VAR:?...}`) on missing required settings, binds API/Web ports to `127.0.0.1` behind a reverse proxy, and keeps Postgres/Redis unexposed to external networks.

All API variables are validated at startup via [`apps/api/src/config/env.schema.ts`](../apps/api/src/config/env.schema.ts).

---

## Pre-Deploy & CI/CD Gates

- **Sanitized Production Config Check**:
  ```bash
  npm run config:prod:check -- --env-file .env.production
  ```
  Prints strictly `[PASS]`/`[FAIL]` diagnostics (never secret values) and exits non-zero if `.env.production` is missing, contains placeholders, reuses secrets (`JWT_ACCESS_SECRET === JWT_REFRESH_SECRET`), disables RLS, enables Swagger, allows wildcard CORS, or disables `COOKIE_SECURE`. Run `npm run infra:prod:config` when Docker CLI is installed to also verify resolved Compose config.
- **CI Build vs Deploy Separation ([`.github/workflows/ci-cd.yml`](../.github/workflows/ci-cd.yml))**:
  - `verify-and-build`, `android-verify`, and `container-build-verify` validate build, lint, unit/E2E suites, live PG RLS + concurrency + Redis/BullMQ (`REQUIRE_LIVE_INFRA_TESTS=true`), backup/restore round-trip, and image compilation on push/PR.
  - `deploy` is manual `workflow_dispatch`-only and gated by [`scripts/check-deploy-gate.mjs`](../scripts/check-deploy-gate.mjs): it fails loudly if `EXECUTE_DEPLOY !== 'true'` or any target host/registry/production secret is missing. When authorized and configured, it creates a pre-deploy backup (`db-backup.mjs`), applies `prisma migrate deploy`, rolls out containers with `docker compose --env-file .env.production -f infra/docker/docker-compose.yml -f infra/docker/docker-compose.prod.yml up -d`, and verifies `/api/health/ready` (failing closed rather than silently succeeding as a no-op).
  - **Rollback Procedure**: Restore the pre-deploy `.dump` backup via `npm run db:restore-verify` / `pg_restore` and redeploy the previous image SHA digest tagged in `$CONTAINER_REGISTRY`.

---

## Variable Reference

| Variable | Environments | Dev Default | Purpose |
| :--- | :--- | :--- | :--- |
| `NODE_ENV` | All | `development` | Active runtime profile (`development`, `test`, `production`) |
| `APP_NAME` | All | `SalesFlow ERP API` | Service display name |
| `APP_VERSION` | All | `0.1.0` | Reported in `/api/v1/system/info` & OpenAPI |
| `API_HOST` / `API_PORT` | All | `0.0.0.0` / `4000` | NestJS API bind host and port |
| `API_GLOBAL_PREFIX` / `API_DEFAULT_VERSION` | All | `api` / `1` | Base prefix (`/api/v1`) |
| `WEB_PORT` | Web | `3000` | Next.js listen port |
| `APP_WEB_URL` | API / Web | `http://localhost:3000` | Allowed browser web origin for CSRF/OAuth redirects |
| `NEXT_PUBLIC_API_URL` | Web | `http://localhost:4000/api/v1` | Public API URL used by browser client (leave unset in multi-service Vercel deployments so browser requests use same-origin `/api/v1`) |
| `API_URL` | Web SSR/BFF (Vercel) | Auto-injected by Vercel | Runtime service binding URL from `vercel.json` (`web` -> `api`); do not configure manually |
| `API_INTERNAL_URL` | Web SSR/BFF | `http://localhost:4000` | Upstream API base used by Next.js server & `/api/auth/*` BFF routes in Docker/custom hosting when `API_URL` is unset |
| `DATABASE_URL` | API / Prisma | Local dev Postgres URI | PostgreSQL URI (must not use dev/placeholder passwords in prod) |
| `RLS_ENABLED` | API | `true` | Must be `true` in production |
| `REDIS_HOST` / `REDIS_PORT` / `REDIS_PASSWORD` / `REDIS_DB` | API | `localhost` / `6379` / `""` / `0` | Redis connection (`REDIS_PASSWORD` >= 12 chars required in prod) |
| `BULLMQ_PREFIX` / `WORKER_ENABLED` | API | `salesflow` / `true` | BullMQ key prefix & worker processing toggle |
| `LOG_LEVEL` / `LOG_PRETTY` | API | `debug`/`true` in dev | Pino log level & pretty formatter (`info`/`false` in prod) |
| `SWAGGER_ENABLED` | API | `true` in dev | Exposes `/api/docs` (must be `false` in prod) |
| `CORS_ORIGINS` | API | `http://localhost:3000` | Allowed browser origins (wildcard `*` blocked in prod) |
| `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET` | API | Dev-only placeholders | Distinct >=32-char HS256 secrets (placeholders rejected in prod) |
| `JWT_ACCESS_TTL_SECONDS` / `JWT_REFRESH_TTL_SECONDS` | API | `900` / `604800` | Access (15m) & rotating refresh (7d) lifetimes |
| `COOKIE_SECURE` / `COOKIE_DOMAIN` | API / Web BFF | `false` / `""` | Must enable `COOKIE_SECURE=true` over HTTPS in prod |
| `ERROR_MONITORING_WEBHOOK_URL` / `SLOW_REQUEST_THRESHOLD_MS` | API | `""` / `1000` | Optional 5xx alert webhook & slow-request threshold |
| `OTEL_ENABLED` | API | `false` | OpenTelemetry hook |
| `REQUIRE_LIVE_INFRA_TESTS` | CI / Test | `false` | When `true`, `npm run test:live` fails instead of skipping without PG/Redis |
