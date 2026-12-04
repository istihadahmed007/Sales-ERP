# SalesFlow ERP — Authentication, Multi-Tenant RBAC & PostgreSQL RLS

## Authentication & Session Security

- **Password Hashing**: Argon2id (`m=65536`, `t=3`, `p=1`, 16-byte random salt, 32-byte tag) via Node's native `crypto.argon2`, verified in constant time (`crypto.timingSafeEqual`).
- **Email Verification & Password Recovery**: Cryptographically random 32-byte URL-safe tokens hashed with SHA-256 (`auth_tokens`) and dispatched asynchronously over BullMQ (`auth-mailer`). Tokens are single-use and short-lived.
- **Google OAuth**:
  - Web PKCE flow (`GET /api/v1/auth/oauth/google` → `GET /api/v1/auth/oauth/google/callback`) with Redis-backed CSRF `state` and `S256` code challenge.
  - Native mobile / client flow (`POST /api/v1/auth/oauth/google/id-token`) verifying Google ID tokens cryptographically against Google's JWKS (`https://www.googleapis.com/oauth2/v3/certs`), requiring `email_verified: true`.
- **Access & Refresh Tokens**:
  - Distinct HS256 signing secrets (`JWT_ACCESS_SECRET` ≠ `JWT_REFRESH_SECRET`) and explicit `tokenType` claims (`access` vs `refresh`).
  - Refresh tokens are bound to `user_sessions` (`tokenFamilyId`, `generation`, SHA-256 `refreshTokenHash`).
  - **Refresh Reuse Detection**: Presenting a rotated or mismatched refresh token immediately revokes the entire session family (`REFRESH_TOKEN_REUSE_DETECTED`) and records an `audit_logs` alert.
  - **Global Revocation**: Changing or resetting a password increments `users.token_version` and revokes sessions immediately.

## Multi-Tenant Scoped Authorization

- **Default-Deny Guards**: Global `ThrottlerGuard` → `JwtAuthGuard` → `PermissionsGuard`. Only explicit `@Public()` routes bypass authentication.
- **Hierarchy & Scope Evaluation**:
  - `TENANT` scope assignments apply across the tenant.
  - `COMPANY` scope assignments apply to that company and its child branches.
  - `BRANCH` scope assignments apply strictly to that branch.
  - Conflicting `x-tenant-id` / `x-company-id` / `x-branch-id` headers against route parameters are rejected (`403`) and logged as `AUTHZ_CONTEXT_MISMATCH`.
- **Anti-Role-Escalation**:
  - Non-owners cannot create, edit, assign, or invite into roles whose `rank >= actor.maxRank` or containing any permission the actor does not hold at that scope.
  - `OWNER` role permissions cannot be stripped, and the last active `OWNER` assignment cannot be removed.

## PostgreSQL Row-Level Security (Defense in Depth)

- Migration `202611300002_auth_rbac_rls` creates non-privileged role `salesflow_app` (`NOBYPASSRLS`) and enables `ENABLE` + `FORCE ROW LEVEL SECURITY` on all 11 tenant-scoped tables (`tenants`, `companies`, `branches`, `tenant_modules`, `company_modules`, `tenant_memberships`, `roles`, `role_permissions`, `membership_role_assignments`, `invitations`, `audit_logs`).
- `PrismaService.withRlsContext(...)` executes `SET LOCAL ROLE salesflow_app` and binds transaction-local (`is_local = true`) settings (`app.current_user_id`, `app.current_tenant_id`, `app.current_company_id`, `app.current_branch_id`, `app.rls_bypass`) so pooled connections cannot leak tenant state across requests.
- `audit_logs` has `SELECT` and `INSERT` policies only under `salesflow_app`, enforcing append-only audit integrity at the database engine layer.
