# SalesFlow ERP — Environment & Deployment Configuration

SalesFlow ERP supports three explicit runtime profiles driven by `NODE_ENV`:

- **`development`** — Local development (pretty logs, Swagger enabled, local PostgreSQL + Redis, permissive CORS for `localhost:3000`).
- **`test`** — Automated unit, integration, and E2E testing (minimal logs, isolated `salesflow_test` database and Redis DB `1`, Swagger disabled by default).
- **`production`** — Hardened fail-closed runtime (structured JSON logs, strict secret enforcement, explicit HTTPS CORS origins, `SWAGGER_ENABLED=false`, `COOKIE_SECURE=true`, non-default database/Redis credentials required).

---

## Google Cloud OAuth 2.0 Setup Guide

Google Sign-In is optional until credentials are configured. The NestJS API enforces that `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, and `GOOGLE_OAUTH_REDIRECT_URI` are either all empty or all configured together (with `https://` required in production).

### 1. Create OAuth Credentials in Google Cloud Console

1. Open [Google Cloud Console](https://console.cloud.google.com/) and select or create your project.
2. Navigate to **Google Auth platform** → **Overview / Branding / Audience** (or **APIs & Services → OAuth consent screen**):
   - Choose **Internal** (Google Workspace org-only) or **External**.
   - Fill in app name (`SalesFlow ERP`), support email, and developer contact email.
   - Under **Scopes / Data Access**, include `openid`, `email`, and `profile`.
   - If the app publishing status is **Testing**, add test Google accounts under **Test users**.
3. Navigate to **Google Auth platform → Clients** (or **APIs & Services → Credentials → Create Credentials → OAuth client ID**):
   - Application type: **Web application**
   - Name: e.g., `SalesFlow ERP Web`
   - **Authorized JavaScript origins**:
     - Local development: `http://localhost:3000`
     - Production: `https://YOUR_DOMAIN`
   - **Authorized redirect URIs** (must match `GOOGLE_OAUTH_REDIRECT_URI` character-for-character):
     - Local development: `http://localhost:3000/api/auth/google/callback`
     - Production: `https://YOUR_DOMAIN/api/auth/google/callback`
4. Copy the **Client ID** and **Client secret** into your server-side API environment file (`.env` locally, `.env.production` or secrets manager in production):
   ```dotenv
   GOOGLE_OAUTH_CLIENT_ID=<your-web-client-id>.apps.googleusercontent.com
   GOOGLE_OAUTH_CLIENT_SECRET=<your-web-client-secret>
   GOOGLE_OAUTH_REDIRECT_URI=http://localhost:3000/api/auth/google/callback
   ```
   - Never expose `GOOGLE_OAUTH_CLIENT_SECRET` via `NEXT_PUBLIC_*` or browser code.
   - Never commit `.env`, `.env.development`, `.env.test`, or `.env.production` to Git.
   - Production Google OAuth requires a healthy Redis instance for one-time PKCE/nonce state (`oauth:google:state:*`) and fails closed if Redis is unavailable.

### 2. Android Compatibility

- Native Android continues to authenticate via `POST /api/v1/auth/oauth/google/id-token` (or email/password `POST /api/v1/auth/login`).
- When requesting Google ID tokens via Credential Manager / Google Sign-In on Android, pass the **Web application** `GOOGLE_OAUTH_CLIENT_ID` as `serverClientId` so the ID token `aud` claim validates cleanly against the API, and register an Android OAuth client in Google Cloud Console for package `com.salesflow.erp` with your keystore SHA-1 fingerprint.

---

## Exposed Secret Handling & Mandatory Rotation Procedure

> [!WARNING]
> Earlier commits in repository history (`.env.development`, `.env.test`, `.github/workflows/ci-cd.yml`, `infra/docker/docker-compose.dev.yml`) contained development/test/CI JWT signing secrets and local PostgreSQL/Redis passwords (`local-development-access-token-key-*`, `automated-test-suite-*`, `ci-access-secret-*`, `salesflow_dev`, `salesflow_ci_*`). Removing real `.env.*` files from the latest commit stops future tracking, **but does NOT erase previously committed values from Git history**.

If any real environment, staging, or production system ever used those secrets or committed any secret to Git:

1. **Rotate all JWT signing keys immediately**: generate distinct >= 64-character random secrets (`openssl rand -hex 32`) for `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` in every environment. Rotating `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` immediately invalidates all previously issued tokens.
2. **Rotate database & cache credentials**: change PostgreSQL (`POSTGRES_PASSWORD` / `DATABASE_URL`) and Redis (`REDIS_PASSWORD`) passwords on all shared, staging, and production instances.
3. **Rotate OAuth credentials**: if a real `GOOGLE_OAUTH_CLIENT_SECRET` was ever committed, reset or create a new client secret in Google Cloud Console and revoke the old one.
4. **Purge Git history if ever exposed externally**: rewrite repository history using `git filter-repo` (or BFG Repo-Cleaner), force-push all branches/tags, and require fresh clones from all developers.

---

## Configuration Precedence & Docker Compose Separation

1. Process environment variables (CI/CD secrets manager, host environment)
2. Explicit `ENV_FILE` path (when set)
3. Profile-specific file: `.env.<NODE_ENV>.local` → `.env.<NODE_ENV>`
4. Fallback local file: `.env.local` → `.env`

In Docker Compose:
- [`infra/docker/docker-compose.yml`](../infra/docker/docker-compose.yml) defines shared services without development credentials or secret fallbacks.
- [`infra/docker/docker-compose.dev.yml`](../infra/docker/docker-compose.dev.yml) requires local `.env` secrets generated via `npm run env:init` (from `.env.development.example`) and configures local DB/Redis ports plus `SWAGGER_ENABLED=true`. Real `.env`, `.env.development`, and `.env.test` files are gitignored and never tracked in version control.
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
| `EMERGENCY_ACCESS_ENABLED` / `EMERGENCY_ACCESS_CODE` | API | `false` / `""` | Disabled by default; in production automatically stays disabled unless `EMERGENCY_ACCESS_ENABLED=true` and `EMERGENCY_ACCESS_CODE` is a strong non-weak random string (`>= 24` chars) |
| `ERROR_MONITORING_WEBHOOK_URL` / `SLOW_REQUEST_THRESHOLD_MS` | API | `""` / `1000` | Optional 5xx alert webhook & slow-request threshold |
| `OTEL_ENABLED` | API | `false` | OpenTelemetry hook |
| `REQUIRE_LIVE_INFRA_TESTS` | CI / Test | `false` | When `true`, `npm run test:live` fails instead of skipping without PG/Redis |
