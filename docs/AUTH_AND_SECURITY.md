# SalesFlow ERP — Authentication, Multi-Tenant RBAC & PostgreSQL RLS

## Authentication & Session Security

- **Password Hashing**: Argon2id (`m=65536`, `t=3`, `p=1`, 16-byte random salt, 32-byte tag) via Node's native `crypto.argon2`, verified in constant time (`crypto.timingSafeEqual`).
- **Email Verification & Password Recovery**: Cryptographically random 32-byte URL-safe tokens hashed with SHA-256 (`auth_tokens`) and dispatched asynchronously over BullMQ (`auth-mailer`). Tokens are single-use and short-lived.
- **Google OAuth**:
  - Web sign-in starts at the same-origin Next.js BFF route `GET /api/auth/google`, which obtains a PKCE authorization URL from the API and redirects to Google.
  - Google redirects to `/api/auth/google/callback` on the web origin. The BFF validates its HttpOnly, SameSite=Lax state cookie, then calls the API callback server-to-server. The API consumes the one-time Redis-backed state, verifies PKCE and the OIDC nonce, exchanges the authorization code, and verifies the Google ID token against Google's JWKS (`https://www.googleapis.com/oauth2/v3/certs`) with issuer, audience, signature and `email_verified: true` checks.
  - The BFF keeps the refresh token in its HttpOnly cookie and redirects to the application; the browser restores its access session through the normal BFF refresh route. The raw refresh token is not exposed to browser JavaScript.
  - Native mobile / client flow (`POST /api/v1/auth/oauth/google/id-token`) continues to verify Google ID tokens cryptographically against Google's JWKS and requires `email_verified: true`.
- **Access & Refresh Tokens**:
  - Distinct HS256 signing secrets (`JWT_ACCESS_SECRET` ≠ `JWT_REFRESH_SECRET`) and explicit `tokenType` claims (`access` vs `refresh`).
  - Refresh tokens are bound to `user_sessions` (`tokenFamilyId`, `generation`, SHA-256 `refreshTokenHash`).
  - **Refresh Reuse Detection**: Presenting a rotated or mismatched refresh token immediately revokes the entire session family (`REFRESH_TOKEN_REUSE_DETECTED`) and records an `audit_logs` alert.
  - **Global Revocation**: Changing or resetting a password increments `users.token_version` and revokes sessions immediately.

## Web BFF Session Persistence & CSRF Protection

- **HttpOnly Cookie Persistence (`apps/web/src/app/api/auth/*`, `apps/web/src/lib/bff-auth.ts`)**:
  - Web sign-in (`POST /api/auth/login`), reload restoration/rotation (`POST /api/auth/refresh`), and revocation (`POST /api/auth/logout`) run through Next.js same-origin Route Handlers.
  - Long-lived `refreshToken` is stripped from browser JSON responses and stored strictly in an `HttpOnly`, `SameSite=Lax` (and `Secure` in HTTPS/production) cookie (`sf_web_refresh`), never in `localStorage`.
  - Short-lived `accessToken` is kept only in memory in `WebSessionManager` (`apps/web/src/lib/web-session.ts`), restored silently across page reloads via `/api/auth/refresh`, rotated proactively prior to expiry, and retried once in-flight on `401` responses before forcing clean sign-out when refresh fails.
- **CSRF & Cross-Origin Defense**:
  - State-changing BFF cookie routes (`/api/auth/refresh`, `/api/auth/logout`) validate `Origin` against the request `Host` / proxy headers and enforce double-submit CSRF matching between the `sf_web_csrf` cookie and `x-csrf-token` header (`/api/auth/csrf`).
  - Upstream `POST /api/v1/auth/refresh` additionally verifies allowed `Origin` (`CORS_ORIGINS` / `APP_WEB_URL`) when a browser cookie carries the refresh token without a JSON body token.

## Multi-Tenant Scoped Authorization & Operator Endpoints

- **Default-Deny Guards**: Global `ThrottlerGuard` → `JwtAuthGuard` → `PermissionsGuard` → `PlatformOperatorGuard`. Only explicit `@Public()` routes bypass authentication.
- **Platform Operator Authorization (`/api/v1/system/*`)**:
  - `GET /api/v1/system/info` remains `@Public()`.
  - Operational endpoints (`GET /api/v1/system/queues`, `GET /api/v1/system/monitoring`, `POST /api/v1/system/jobs/ping`) require `@PlatformOperator()`, enforced server-side by `PlatformOperatorGuard` checking `users.is_platform_operator === true` on the authenticated principal. Ordinary tenant users (including tenant owners without platform operator flag) receive `403 Forbidden`.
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
