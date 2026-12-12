# SalesFlow ERP — Production Deployment & OAuth Configuration Guide

This guide covers deploying **SalesFlow ERP** (Next.js 16 frontend, NestJS API, BullMQ background worker, Redis, and Supabase PostgreSQL) on **Hostinger KVM VPS / Docker / Node.js 24** and configuring **Supabase Auth**, **Google Contacts OAuth**, **Gmail OAuth**, and **Custom SMTP**.

---

## 1. Prerequisites & Required External Credentials

The application never uses mock integrations or hardcoded secrets. In `NODE_ENV=production`, the API fails fast on boot if any required variable is missing or if `AUTH_MODE=disabled` is set.

> **Security Warning — Temporary Direct-Access Mode (`AUTH_MODE=disabled`)**
> Local development supports `AUTH_MODE=disabled` + `NEXT_PUBLIC_AUTH_MODE=disabled` so you can access the ERP dashboard directly without signing in while developing. **Never expose an `AUTH_MODE=disabled` instance to the public internet.** In `NODE_ENV=production`, `validateEnv` strictly rejects `AUTH_MODE=disabled` and enforces `AUTH_MODE=supabase`. To re-enable full Supabase login later, simply set `AUTH_MODE=supabase` and `NEXT_PUBLIC_AUTH_MODE=supabase`.

### Required Backend & Frontend Environment Variables
1. **Supabase Project** (PostgreSQL + Auth):
   - `DATABASE_URL` (Supabase pooler or direct PostgreSQL URL for runtime queries)
   - `DIRECT_URL` (direct PostgreSQL port `5432` URL used by `prisma migrate deploy`)
   - `SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_URL` (`https://<project-ref>.supabase.co`)
   - `SUPABASE_PUBLISHABLE_KEY` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
   - *Note*: `SUPABASE_SERVICE_ROLE_KEY` is **not** required or read by SalesFlow ERP. JWT verification uses Supabase JWKS + publishable key, and database queries use `DATABASE_URL` / `DIRECT_URL`. Never place any secret key in a `NEXT_PUBLIC_*` variable.
2. **Application URLs & CORS**:
   - `APP_URL` (e.g., `https://erp.yourdomain.com`) — used for OAuth redirect targets and customer web unsubscribe links (`/unsubscribe?token=...`)
   - `API_URL` (e.g., `https://api.yourdomain.com`) — used for Google OAuth callbacks and RFC 8058 one-click unsubscribe headers
   - `WEB_ORIGIN` (comma-separated browser origins allowed by API CORS, e.g., `https://erp.yourdomain.com`)
   - `NEXT_PUBLIC_API_URL` (baked into the Next.js bundle, e.g., `https://api.yourdomain.com`)
3. **Encryption Secret** (server-side only, minimum 32 characters in production):
   - `INTEGRATION_ENCRYPTION_KEY`: 64-character hex string (`32` bytes) used for AES-256-GCM encryption of OAuth tokens and SMTP passwords at rest. Generate with:
     ```bash
     node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
     ```
4. **Redis Instance** (required in production):
   - `REDIS_URL` (e.g., `redis://127.0.0.1:6379` or `rediss://...` with TLS) backing BullMQ email dispatch and automation worker queues.
5. **Google Cloud OAuth 2.0 Credentials** (optional until enabling **Google Contacts** & **Gmail**):
   - `GOOGLE_CLIENT_ID`
   - `GOOGLE_CLIENT_SECRET`
   - `GOOGLE_REDIRECT_URI` (must match `${API_URL}/api/v1/integrations/google/callback`)

---

## 2. Supabase Authentication & Database Setup

### 2.1 Apply Database Migrations & RLS Policies (Always Before App Rollout)

Run Prisma migrations from the repository root against your Supabase `DIRECT_URL`:

```bash
npm ci
npm run prisma:generate
npm run prisma:migrate
```

Migrations configure (non-destructively):
- All ERP tables (`users`, `accounts`, `companies`, `branches`, `roles`, `permissions`, `role_permissions`, `company_memberships`, `company_invites`, `contacts`, `leads`, `follow_up_tasks`, `customers`, `products`, `stock_adjustments`, `quotes`, `quote_line_items`, `sales_orders`, `sales_order_line_items`, `invoices`, `invoice_line_items`, `payments`, `idempotency_records`, `audit_logs`, `integration_connections`, `sync_logs`, `email_templates`, `email_messages`, `automation_configs`, `automation_jobs`, `automation_execution_logs`, `activity_logs`, `worker_job_logs`).
- Database integrity constraints (`products_stock_quantity_non_negative`, `payments_amount_positive`, `invoices_balance_due_non_negative`, `invoices_company_id_order_id_key`, partial unique indexes on Google Contacts & converted quotes).
- Row Level Security (`ALTER TABLE ... ENABLE ROW LEVEL SECURITY`) with `(SELECT public.current_auth_user_id())` and anti-escalation membership policies preventing non-Owner roles from assigning or modifying Owner memberships.

### 2.2 Configure Supabase Auth (Email/Password, Verification, Password Reset & Google Login)

In **Supabase Dashboard -> Authentication**:

1. **URL Configuration**:
   - **Site URL**: `https://erp.yourdomain.com`
   - **Redirect URLs**:
     - `https://erp.yourdomain.com/auth/callback`
     - `https://erp.yourdomain.com/auth/reset-password`
     - `http://localhost:3000/auth/callback` (local dev)
     - `http://localhost:3000/auth/reset-password` (local dev)
2. **Providers -> Email**:
   - Enable Email provider and email verification.
3. **Providers -> Google**:
   - Enable Google provider with your Google Cloud Web OAuth Client ID and Secret, and add `https://<project-ref>.supabase.co/auth/v1/callback` to Authorized Redirect URIs in Google Cloud Console.

---

## 3. Google Cloud OAuth Setup (Google Contacts & Gmail)

Separately from user login, **Settings -> Integrations** connects a workspace's **Google Contacts (People API)** and **Gmail (`gmail.send`)** accounts via server-side OAuth.

1. Open [Google Cloud Console](https://console.cloud.google.com/) and enable:
   - **Google People API** (Google Contacts import, incremental sync & export)
   - **Gmail API** (real outbound email with PDF quote/invoice attachments)
2. Configure **OAuth consent screen** scopes:
   - `openid`, `email`, `profile`
   - `https://www.googleapis.com/auth/contacts`
   - `https://www.googleapis.com/auth/gmail.send`
3. Create **OAuth client ID -> Web application**:
   - **Authorized JavaScript origins**: `https://erp.yourdomain.com`
   - **Authorized redirect URIs**:
     - `https://api.yourdomain.com/api/v1/integrations/google/callback`
     - `https://<project-ref>.supabase.co/auth/v1/callback`
4. Set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `GOOGLE_REDIRECT_URI` on both the API and Worker processes.

> **Security Guarantee**: OAuth tokens and SMTP passwords are encrypted server-side with `INTEGRATION_ENCRYPTION_KEY` (AES-256-GCM) inside PostgreSQL and are never returned to browsers.

---

## 4. Custom SMTP Configuration

Navigate to **Settings -> Integrations -> Custom SMTP Email Provider** (`Owner` or `Admin` role):

- Enter your public SMTP host (loopback/private/link-local hosts are rejected by SSRF protection), port (`465` implicit TLS or `587` STARTTLS), username, password/API key, From Email, and Display Name.
- Click **Save & Verify SMTP** to run a live `nodemailer.verify()` handshake before storing encrypted credentials, and use **Send Test Email** to confirm end-to-end delivery.
- Optional system-wide environment fallback variables: `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM`, `SMTP_FROM_NAME`. Per-company UI configuration takes precedence.

---

## 5. Production Deployment (Hostinger KVM VPS with Node.js 24 & PM2)

### 5.1 Server Preparation

```bash
# Install Node.js 24 LTS, Redis, and Nginx on Ubuntu 24.04
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
sudo apt-get update && sudo apt-get install -y nodejs redis-server nginx
sudo systemctl enable --now redis-server
sudo npm install -g pm2
```

### 5.2 Build & Migrate (Run Migrations Before Switching Traffic)

```bash
git clone https://github.com/istihadahmed007/Sales-ERP.git /var/www/sales-erp
cd /var/www/sales-erp
cp .env.example .env
# Populate real production values in .env (chmod 600 .env)

npm ci
npm run prisma:generate
npm run prisma:migrate
npm run build
```

### 5.3 Process Management (PM2 — Clean API / Worker Split)

Disable embedded workers/schedulers on the HTTP API process when running a dedicated `salesflow-worker` process so cron schedules and BullMQ workers never execute twice:

```bash
# 1. Start NestJS HTTP API server (port 4000, workers/cron delegated to worker process)
ENABLE_WORKERS=false ENABLE_SCHEDULER=false \
  pm2 start /var/www/sales-erp/apps/api/dist/main.js \
  --name salesflow-api \
  --cwd /var/www/sales-erp

# 2. Start dedicated BullMQ & Cron automation worker
ENABLE_WORKERS=true ENABLE_SCHEDULER=true \
  pm2 start /var/www/sales-erp/apps/api/dist/worker.main.js \
  --name salesflow-worker \
  --cwd /var/www/sales-erp

# 3. Start Next.js production server (port 3000)
pm2 start npm --name salesflow-web --cwd /var/www/sales-erp/apps/web -- run start

pm2 save
pm2 startup
```

### 5.4 Nginx Reverse Proxy & SSL (Certbot)

Route `erp.yourdomain.com` -> `127.0.0.1:3000` and `api.yourdomain.com` -> `127.0.0.1:4000` with `NEXT_PUBLIC_API_URL=https://api.yourdomain.com`, `APP_URL=https://erp.yourdomain.com`, `API_URL=https://api.yourdomain.com`, and `WEB_ORIGIN=https://erp.yourdomain.com`. Issue TLS certificates with `certbot --nginx -d erp.yourdomain.com -d api.yourdomain.com`.

---

## 6. Deployment Verification & Safe Rollback

### 6.1 Post-Deployment Verification Checklist
1. **Liveness**: `curl -fsS https://api.yourdomain.com/api/v1/health/live` -> HTTP `200`, `{"status":"ok",...}`
2. **Readiness**: `curl -fsS https://api.yourdomain.com/api/v1/health/ready` -> HTTP `200`, both `postgres.status === "up"` and `redis.status === "up"`
3. **Web Login Page**: `curl -fsSI https://erp.yourdomain.com/login` -> HTTP `200`
4. **Worker Queue Verification**: Sign in as an `Owner`/`Admin`, open **Settings -> Integrations**, and click **Test BullMQ Queue** (`POST /api/v1/health/worker-ping`).
5. **Email & Sync Verification**: Confirm SMTP handshake/test email or Gmail OAuth, and verify Google Contacts sync logs.

### 6.2 Safe Rollback Procedure
Because all production migrations are strictly **additive and backward-compatible** (never dropping columns or tables in-place):
1. Do **not** run destructive SQL or `prisma migrate reset` against production.
2. Check out the previous verified release tag/commit:
   ```bash
   cd /var/www/sales-erp
   git fetch --tags
   git checkout <previous-verified-commit>
   npm ci
   npm run prisma:generate
   npm run build
   pm2 reload salesflow-api salesflow-worker salesflow-web
   ```
3. Re-run the Section 6.1 health verification checks (`live`, `ready`, `/login`).
4. Only if a newly added constraint blocks a hotfix, drop only that specific constraint cleanly with an explicit forward migration after taking a PostgreSQL snapshot backup.

---

## 7. Email Compliance, Consent & Safe LocalStorage Migration

- **Explicit Automation Email Consent**: Automated outbound customer emails remain disabled until an `Owner` or `Admin` checks **explicit authorization** in **Settings -> Automation Rules**, and individual contacts remain opted-in and not unsubscribed (`/unsubscribe?token=...` with scanner-safe confirmation and RFC 8058 one-click headers).
- **One-Time Legacy LocalStorage Migration**: Users upgrading from the standalone browser build keep a backup at `salesflow_legacy_localstorage_backup_v1`. Identifiable demo fixtures (`Northstar Wholesale Supply`, demo reps, `SKU PKG-101..WH-418`) are automatically stripped while genuine user-created records are offered for optional PostgreSQL import.
