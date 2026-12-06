# 07 — Security, Multi-Tenancy & Compliance Strategy

## 1. Multi-Tenant Data Isolation

1. **Application-Level Tenant Guard + Prisma Scoping**:
   - Every tenant-scoped request passes through `TenantContextGuard`, which resolves `userId` from the verified token and verifies an `ACTIVE` `CompanyMembership` for `X-Company-Id`.
   - Prisma client extensions inject `{ where: { companyId } }` on reads/updates/deletes and verify `companyId` ownership of every foreign key referenced in writes.
2. **PostgreSQL Row-Level Security (Defense in Depth)**:
   - Sensitive tables (`JournalEntry`, `Invoice`, `Customer`, `Lead`, `StockBalance`, `AuditLog`) enable PostgreSQL RLS policies keyed off `current_setting('app.current_company_id', true)` set inside each transaction.
3. **Branch Isolation**:
   - If the membership's `Role.scope == BRANCH`, queries additionally filter `branchId IN (userBranchIds)` so branch managers and cashiers cannot inspect sibling branches.

---

## 2. Authentication, OAuth & Session Security

- **Passwords**: Hashed with **Argon2id** (`memoryCost >= 64 MB`, `timeCost >= 3`); enforces minimum length/strength rules and checks breach/reuse policies.
- **Email Verification & Password Recovery**: Cryptographically random 256-bit tokens stored hashed (`SHA-256`) with strict expiry (`15 min` password reset, `24 hr` verification) and single-use invalidation.
- **Google OAuth**: Backend verifies Google ID tokens server-side (`google-auth-library`) checking `aud === GOOGLE_CLIENT_ID`, `iss`, and `email_verified === true`; never trusts client-claimed email strings.
- **Sessions & Tokens**:
  - Short-lived signed JWT access tokens (`15 min`).
  - Rotating opaque refresh tokens stored hashed in `RefreshSession`; reuse of a revoked refresh token immediately revokes the entire token family.
  - Web stores refresh token in `HttpOnly`, `Secure`, `SameSite=Lax` cookie; Android stores tokens in Jetpack Encrypted DataStore (`AndroidKeyStore`).

---

## 3. Input Validation, Financial Integrity & Concurrency

- **Validation**: NestJS `ValidationPipe` (`whitelist: true, forbidNonWhitelisted: true`) + shared Zod schemas reject unexpected fields and invalid types before controllers run.
- **Financial Immutability**:
  - Posted `JournalEntry`, `StockMovement`, and `AuditLog` records forbid `UPDATE` and `DELETE` at both service and DB constraint/trigger levels.
  - Closed `FiscalPeriod` blocks all backdated journal postings.
- **Rate Limiting & Abuse Protection**:
  - Redis-backed sliding-window rate limits on `/auth/*`, `/ai/*`, `/files/*`, and public webhook/e-commerce endpoints.
  - Strict CORS origin allowlist, Helmet security headers, and body size caps.

---

## 4. Object Storage (S3) & Document Privacy

- Bucket is strictly **private** (no public bucket ACLs).
- Uploads use short-lived pre-signed `PUT` URLs (`5 min` TTL) constrained by `Content-Type` allowlist (`pdf`, `png`, `jpg`, `webp`, `csv`, `xlsx`) and max byte size.
- Sensitive documents (passport scans, visa PDFs, financial exports) are fetched via short-lived pre-signed `GET` URLs (`60 sec` TTL) only after RBAC + tenant checks pass and an audit record is logged.

---

## 5. AI Security & Prompt-Injection Guardrails

1. **No Raw SQL / No Direct DB Credentials**: The AI provider receives typed schema summaries and calls strictly scoped NestJS service tools.
2. **Untrusted Text Isolation**: Customer notes, lead emails, and document snippets passed to the LLM are wrapped as untrusted data; tool arguments are strictly validated against Zod schemas and caller RBAC before generating an `AiActionProposal`.
3. **Mandatory Human Approval**: Every state-mutating or financial AI proposal requires explicit user confirmation before execution.
4. **Zero Fabrication**: Forecasting and analytical answers cite exact query IDs, date ranges, and record counts returned from PostgreSQL; missing data is explicitly reported as unavailable.

---

## 6. Secrets Management, Backups & Incident Audit

- **Zero Hardcoded Secrets**: All keys live exclusively in environment variables / secret managers; `.env*` files are gitignored.
- **Automated Backups (Phase 12)**: Scheduled `pg_dump` encrypted snapshots pushed to private S3 backup bucket with retention policy and documented point-in-time restore drills.
