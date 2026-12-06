# SalesFlow ERP — Authentication, Multi-Tenant RBAC & PostgreSQL RLS

## Authentication & Session Security

- **Password Hashing**: Argon2id (`m=65536`, `t=3`, `p=1`, 16-byte random salt, 32-byte tag) via Node's native `crypto.argon2`, verified in constant time (`crypto.timingSafeEqual`).
- **Email Verification & Password Recovery**: Cryptographically random 32-byte URL-safe tokens hashed with SHA-256 (`auth_tokens`) and dispatched asynchronously over BullMQ (`auth-mailer`). Tokens are single-use and short-lived.
- **Google OAuth**:
  - **Web BFF OIDC + PKCE Flow**: Web sign-in on `/login` and `/admin/login` starts at the same-origin Next.js route `GET /api/auth/google`, which calls `GET /api/v1/auth/oauth/google` on the NestJS API, binds a short-lived `HttpOnly`, `SameSite=Lax`, `Path=/api/auth/google/callback` state cookie (`sf_google_oauth_state`) and return-context cookie (`sf_google_oauth_ctx`), and redirects the browser to Google's account selection screen (`accounts.google.com`) with `S256` PKCE (`code_challenge`), cryptographic `state`, and OIDC `nonce`.
  - **Same-Origin Callback & Verification**: Google redirects to `/api/auth/google/callback` on the web origin (never directly to `/api/v1/auth/oauth/google/callback`). The BFF validates the same-origin state cookie in constant time (`crypto.timingSafeEqual`), clears OAuth cookies on success and failure, and calls `GET /api/v1/auth/oauth/google/callback` server-to-server. The API consumes the single-use Redis-backed state (`oauth:google:state:*`, failing closed with `google_redis_unavailable` in production when Redis is unavailable), exchanges the authorization code with `code_verifier`, verifies the Google ID token cryptographically (`RS256`) against Google's JWKS (`https://www.googleapis.com/oauth2/v3/certs`), checks issuer, audience, expiry, `email_verified === true`, and OIDC `nonce`, links or creates the user without creating duplicate accounts, and enforces `SUSPENDED` / `LOCKED` / soft-delete account restrictions.
  - **Emergency Access Recovery**: `POST /api/auth/emergency-access` (proxying `POST /api/v1/auth/emergency-access`) is disabled by default (`EMERGENCY_ACCESS_ENABLED=false`), automatically disabled in production unless `EMERGENCY_ACCESS_ENABLED=true` with a strong high-entropy `EMERGENCY_ACCESS_CODE`, requires HTTPS in production and same-origin requests, enforces 5 attempts per IP and 5 attempts per email per 15 minutes with exponential backoff, never bypasses verification/suspension/lockout/RBAC, emits full audit events, and redirects authenticated users to `/emergency-access/warning`.
  - **BFF Session Handoff**: The callback writes the refresh token strictly to the `HttpOnly` cookie (`sf_web_refresh`) and redirects cleanly back to the workspace (`/`) or admin console (`/admin`). Browser JavaScript restores its in-memory `accessToken` via `POST /api/auth/refresh`.
  - **Native Mobile Flow**: Android (`POST /api/v1/auth/oauth/google/id-token`) continues to verify Google ID tokens cryptographically against Google's JWKS with issuer, audience, expiry, signature, and `email_verified: true` checks.
- **Access & Refresh Tokens**:
  - Distinct HS256 signing secrets (`JWT_ACCESS_SECRET` ≠ `JWT_REFRESH_SECRET`) and explicit `tokenType` claims (`access` vs `refresh`).
  - Refresh tokens are bound to `user_sessions` (`tokenFamilyId`, `generation`, SHA-256 `refreshTokenHash`).
  - **Refresh Reuse Detection**: Presenting a rotated or mismatched refresh token immediately revokes the entire session family (`REFRESH_TOKEN_REUSE_DETECTED`) and records an `audit_logs` alert.
  - **Global Revocation**: Changing or resetting a password increments `users.token_version` and revokes sessions immediately.

## Web BFF Session Persistence & CSRF Protection

- **HttpOnly Cookie Persistence (`apps/web/src/app/api/auth/*`, `apps/web/src/lib/bff-auth.ts`)**:
  - Dedicated authentication pages (`/login`, `/verify-email`, `/forgot-password`, `/reset-password`, and `/admin/login`) proxy registration, email verification, resend verification, password recovery, password reset, login, reload restoration/rotation (`POST /api/auth/refresh`), and revocation (`POST /api/auth/logout`) through Next.js same-origin Route Handlers.
  - Long-lived `refreshToken` is stripped from browser JSON responses and stored strictly in an `HttpOnly`, `SameSite=Lax` (and `Secure` in HTTPS/production) cookie (`sf_web_refresh`), never in `localStorage`.
  - Short-lived `accessToken` is kept only in memory in `WebSessionManager` (`apps/web/src/lib/web-session.ts`), restored silently across page reloads via `/api/auth/refresh`, coalesced safely across simultaneous refresh requests (including React StrictMode double-mounts and concurrent calls via `coalesceRefreshRequest`), rotated proactively prior to expiry, synchronized across tabs on sign-out, and retried once in-flight on `401` responses before forcing clean sign-out when refresh fails.
- **CSRF & Cross-Origin Defense**:
  - State-changing BFF routes validate `Origin` / `Referer` / `Sec-Fetch-Site` (`assertSameOriginRequest`) and cookie-authenticated routes (`/api/auth/refresh`, `/api/auth/logout`) enforce double-submit CSRF matching between the `sf_web_csrf` cookie and `x-csrf-token` header (`/api/auth/csrf`).
  - Upstream `POST /api/v1/auth/refresh` additionally verifies allowed `Origin` / `Referer` (`CORS_ORIGINS`) and rejects `sec-fetch-site: cross-site` when a browser cookie carries the refresh token without a JSON body token.

## Multi-Tenant Scoped Authorization & Operator Endpoints

- **Default-Deny Guards**: Global `ThrottlerGuard` → `JwtAuthGuard` → `PermissionsGuard` → `PlatformOperatorGuard`. Only explicit `@Public()` routes bypass authentication.
- **Platform Operator Authorization (`/api/v1/system/*` & `/api/v1/platform-admin/*`)**:
  - `GET /api/v1/system/info` remains `@Public()`.
  - Operational endpoints (`/api/v1/system/queues`, `/api/v1/system/monitoring`, `/api/v1/system/jobs/ping`) and the dedicated Platform Super Admin module (`/api/v1/platform-admin/*`) require `@PlatformOperator()` and `@SkipTenantScope()`, enforced server-side on every request by `JwtAuthGuard` (reading live `users.is_platform_operator` and `token_version` from the database) + `PlatformOperatorGuard`.
  - Ordinary tenant users (including tenant `OWNER` accounts) receive `403 Forbidden` with an immutable `SYSTEM_OPERATOR_ACCESS_DENIED` audit log entry.
  - **One-Time Bootstrap (CLI & Env-Gated Web Setup)**: `npm run admin:bootstrap -- --email <verified-user>` (supporting `--env-file <path>`) promotes an existing email-verified `ACTIVE` user once inside an advisory-locked database transaction, revokes pre-elevation sessions, logs `PLATFORM_OPERATOR_BOOTSTRAPPED`, and refuses duplicate/repeated execution once any administrator exists. For remote serverless deployments (such as Vercel), `POST /api/auth/platform-admin/bootstrap` (forwarding `POST /api/v1/auth/platform-admin/bootstrap`) is disabled by default (`503`) unless `PLATFORM_ADMIN_BOOTSTRAP_SECRET` (32+ chars) is explicitly set, requires an already authenticated verified `ACTIVE` session + constant-time secret check, runs the same atomic one-time `bootstrapFirstPlatformAdmin` lock, and revokes pre-promotion sessions (`409` once an operator exists).
  - **Dedicated Super Admin Web Shell (`/admin/login`, `/admin`, `/admin/tenants`, `/admin/users`, `/admin/security`, `/admin/system`)**: Uses `WebSessionManager` + BFF `HttpOnly` cookie sessions (`sf_web_refresh`), verifies administrator identity strictly against `GET /api/v1/platform-admin/me` (never trusting `localStorage` or client state), renders an explicit `403` Unauthorized screen for ordinary users, and revokes backend sessions on sign-out.
- **Fail-Closed Business Module Entitlements (`ModuleEntitlementGuard` + Web `resource-loader.ts`)**:
  - API enforces both tenant activation (`tenant_modules`) and company-level opt-in overrides (`company_modules`).
  - Web workspace loaders evaluate module state fail-closed (`evaluateTenantModuleEntitlement`): lookup failures never fall back to enabled state, and resource fetch errors surface explicit per-resource alerts and Retry actions instead of fake empty tables.
- **Hierarchy & Scope Evaluation**:
  - `TENANT` scope assignments apply across the tenant; `COMPANY` applies to that company and its branches; `BRANCH` applies strictly to that branch.
  - Conflicting `x-tenant-id` / `x-company-id` / `x-branch-id` headers against route parameters are rejected (`403`) and logged as `AUTHZ_CONTEXT_MISMATCH`.
- **Anti-Role-Escalation**:
  - Non-owners cannot create, edit, assign, or invite into roles whose `rank >= actor.maxRank` or containing any permission the actor does not hold at that scope.
  - `OWNER` role permissions cannot be stripped, and the last active `OWNER` assignment cannot be removed.

## PostgreSQL Row-Level Security (Defense in Depth)

- Migration `202611300002_auth_rbac_rls` creates non-privileged role `salesflow_app` (`NOBYPASSRLS`) and enables `ENABLE` + `FORCE ROW LEVEL SECURITY` on tenant-scoped tables.
- `PrismaService.withRlsContext(...)` executes `SET LOCAL ROLE salesflow_app` and binds transaction-local (`is_local = true`) settings (`app.current_user_id`, `app.current_tenant_id`, `app.current_company_id`, `app.current_branch_id`, `app.rls_bypass`) so pooled connections cannot leak tenant state across requests.
- `audit_logs` has `SELECT` and `INSERT` policies only under `salesflow_app`, enforcing append-only audit integrity at the database engine layer.
