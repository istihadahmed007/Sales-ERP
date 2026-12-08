# SalesFlow ERP — Production Deployment & OAuth Configuration Guide

This guide covers deploying **SalesFlow ERP** (Next.js frontend, NestJS API, BullMQ background worker, Redis, and Supabase PostgreSQL) on **Hostinger** (VPS / Docker / Node.js) and configuring **Supabase Auth**, **Google Contacts OAuth**, **Gmail OAuth**, and **Custom SMTP**.

---

## 1. Prerequisites & Required External Credentials

The application never uses mock integrations or hardcoded secrets. Before enabling external integrations in production, gather:

1. **Supabase Project** (PostgreSQL + Auth):
   - `DATABASE_URL` (transaction/session pooler or direct connection string)
   - `DIRECT_URL` (direct PostgreSQL port `5432` URL used by `prisma migrate deploy`)
   - `SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_URL` (`https://<project-ref>.supabase.co`)
   - `SUPABASE_PUBLISHABLE_KEY` / `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY` (server-side only — never expose to `NEXT_PUBLIC_*`)
2. **Encryption Secret** (server-side only):
   - `INTEGRATION_ENCRYPTION_KEY`: 64-character hex string (`32` bytes) used for AES-256-GCM encryption of OAuth tokens and SMTP passwords at rest. Generate cleanly with:
     ```bash
     openssl rand -hex 32
     ```
3. **Google Cloud OAuth 2.0 Credentials** (required for **Google Contacts** & **Gmail** integrations):
   - `GOOGLE_CLIENT_ID`
   - `GOOGLE_CLIENT_SECRET`
   - `GOOGLE_REDIRECT_URI` (e.g., `https://api.yourdomain.com/api/v1/integrations/google/callback`)
4. **Redis Instance**:
   - `REDIS_URL` (e.g., `redis://127.0.0.1:6379`) backing BullMQ email queues and server-side workflow automation jobs.

---

## 2. Supabase Authentication & Database Setup

### 2.1 Apply Database Migrations & RLS Policies

Run Prisma migrations from the repository root against your Supabase `DIRECT_URL`:

```bash
npm ci
npm run prisma:migrate --workspace=@salesflow/api
npm run prisma:generate --workspace=@salesflow/api
```

Migrations configure:
- All ERP tables (`companies`, `roles`, `memberships`, `contacts`, `leads`, `follow_up_tasks`, `customers`, `products`, `stock_adjustments`, `quotes`, `quote_line_items`, `sales_orders`, `sales_order_line_items`, `invoices`, `invoice_line_items`, `payments`, `integration_connections`, `sync_logs`, `email_templates`, `email_messages`, `automation_configs`, `automation_jobs`, `automation_execution_logs`, `activity_logs`).
- Row Level Security (`ALTER TABLE ... ENABLE ROW LEVEL SECURITY`) using the optimized `(SELECT public.current_auth_user_id())` pattern.
- Column-level privilege revocation blocking `anon` and `authenticated` roles from ever reading `integration_connections.encrypted_credentials`.

### 2.2 Configure Supabase Auth (Email/Password & Google Sign-In)

In your **Supabase Dashboard -> Authentication**:

1. **URL Configuration**:
   - Set **Site URL** to your frontend URL: `https://erp.yourdomain.com`
   - Add **Redirect URLs**:
     - `https://erp.yourdomain.com/auth/callback`
     - `http://localhost:3000/auth/callback` (local development)
2. **Providers -> Email**:
   - Enable Email provider and configure password reset/confirmation templates.
3. **Providers -> Google**:
   - Enable Google provider using your Google Cloud Web OAuth Client ID and Secret (use Supabase's callback URL `https://<project-ref>.supabase.co/auth/v1/callback` in Google Cloud Console as an additional Authorized Redirect URI for login).

---

## 3. Google Cloud OAuth Setup (Google Contacts & Gmail)

Separately from user login, **Settings -> Integrations** connects a workspace's **Google Contacts (People API)** and **Gmail (`gmail.send`)** accounts via server-side OAuth.

1. Open [Google Cloud Console](https://console.cloud.google.com/).
2. Create or select a project and navigate to **APIs & Services -> Library**.
3. Enable both APIs:
   - **Google People API** (required for Google Contacts import & incremental sync)
   - **Gmail API** (required for sending emails with PDF attachments from your Gmail account)
4. Configure **APIs & Services -> OAuth consent screen**:
   - Add your app name, support email, and developer contact email.
   - Add Scopes:
     - `openid`
     - `email`
     - `profile`
     - `https://www.googleapis.com/auth/contacts`
     - `https://www.googleapis.com/auth/gmail.send`
   - While in *Testing* publishing status, list the Gmail accounts under **Test users**, or submit for verification for unrestricted external workspace users.
5. Create credentials (**OAuth client ID -> Web application**):
   - **Authorized JavaScript origins**: `https://erp.yourdomain.com`
   - **Authorized redirect URIs**:
     - `https://api.yourdomain.com/api/v1/integrations/google/callback` (Backend API OAuth handler)
     - `https://<project-ref>.supabase.co/auth/v1/callback` (Supabase Auth Google login)
     - For local dev: `http://localhost:4000/api/v1/integrations/google/callback` and `http://localhost:3000/auth/callback`
6. Copy `Client ID` and `Client Secret` into server `.env` as `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.

> **Security Guarantee**: OAuth access tokens and refresh tokens are encrypted server-side with `INTEGRATION_ENCRYPTION_KEY` (AES-256-GCM) inside PostgreSQL and are never returned to the browser.

---

## 4. Custom SMTP Configuration (Optional or Alongside Gmail)

Navigate to **Settings -> Integrations -> Custom SMTP Email Provider** inside the ERP (requires `Owner` or `Admin` role):

- Enter your SMTP host (e.g., `smtp.hostinger.com` on port `465` TLS or `587` STARTTLS, or Postmark / Amazon SES / Zoho SMTP), username, password/API key, From Email, and Display Name.
- Clicking **Save & Verify SMTP** performs a real `nodemailer.verify()` SMTP handshake against your mail server before saving encrypted credentials or showing **Connected (Verified)**.
- Optionally, fallback defaults may also be supplied in `.env` (`SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM_EMAIL`, `SMTP_FROM_NAME`), though per-company configuration in **Settings -> Integrations** takes precedence.

---

## 5. Hostinger VPS / Node.js Production Deployment

Because SalesFlow ERP runs scheduled automation cron jobs and persistent BullMQ email/worker queues backed by Redis, deploy to a persistent runtime such as a **Hostinger KVM VPS** (Ubuntu 24.04) with Node.js 22+, Redis, PM2, and Nginx.

### 5.1 Server Preparation

```bash
# Install Node.js 22 LTS, Redis, and Nginx on Ubuntu 24.04
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get update && sudo apt-get install -y nodejs redis-server nginx
sudo systemctl enable --now redis-server
sudo npm install -g pm2
```

### 5.2 Build the Monorepo

```bash
git clone https://github.com/istihadahmed007/Sales-ERP.git /var/www/sales-erp
cd /var/www/sales-erp
cp .env.example .env
# Edit .env with your real Supabase, Redis, Domain, Encryption, and Google OAuth values

npm ci
npm run build --workspace=@salesflow/shared-types
npm run prisma:generate --workspace=@salesflow/api
npm run prisma:migrate --workspace=@salesflow/api
npm run build
```

### 5.3 Process Management (PM2)

Start the Next.js web app and the NestJS API (which includes BullMQ workers and `@Cron` automation schedules, plus optional standalone worker scaling). The web app is configured with Next.js standalone output because its auth callback and customer detail route require a Node.js runtime; do not configure it as a static/Vite site or set an output directory such as `dist` or `out`.

```bash
# 1. Start NestJS API server (port 4000)
pm2 start apps/api/dist/main.js --name salesflow-api --cwd /var/www/sales-erp/apps/api

# 2. Optional dedicated worker process for isolated background processing
pm2 start apps/api/dist/worker.main.js --name salesflow-worker --cwd /var/www/sales-erp/apps/api

# 3. Complete the standalone Next.js server bundle and start it (port 3000)
mkdir -p apps/web/.next/standalone/apps/web/.next
cp -a apps/web/.next/static apps/web/.next/standalone/apps/web/.next/
pm2 start apps/web/server.js --name salesflow-web \
  --cwd /var/www/sales-erp/apps/web/.next/standalone \
  --interpreter node

pm2 save
pm2 startup
```

### 5.4 Nginx Reverse Proxy & SSL (Certbot)

Route `erp.yourdomain.com` -> `127.0.0.1:3000` and `api.yourdomain.com` -> `127.0.0.1:4000` (setting `NEXT_PUBLIC_API_URL=https://api.yourdomain.com` and `CORS_ORIGIN=https://erp.yourdomain.com`). Issue free TLS certificates via `certbot --nginx -d erp.yourdomain.com -d api.yourdomain.com`.

---

## 6. Email Compliance, Consent & Safe LocalStorage Migration

- **Explicit Automation Email Consent**: Automated outbound customer emails remain disabled until an `Owner` or `Admin` checks **explicit authorization** in **Settings -> Automation Rules**, and individual contacts remain opted-in and not unsubscribed (`/unsubscribe?token=...`).
- **One-Time Legacy LocalStorage Migration**: Users upgrading from the standalone browser build keep a backup at `salesflow_legacy_localstorage_backup_v1`. Any identifiable demo fixtures (`Northstar Wholesale Supply`, demo reps, `SKU PKG-101..WH-418`, etc.) are automatically stripped while genuine user-created records are offered for optional PostgreSQL import via a non-destructive banner.
