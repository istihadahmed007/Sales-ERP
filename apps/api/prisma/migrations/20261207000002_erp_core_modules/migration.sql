-- CreateEnum
CREATE TYPE "ContactSource" AS ENUM ('MANUAL', 'GOOGLE_CONTACTS', 'CSV_IMPORT', 'CRM_MIGRATION');

-- CreateEnum
CREATE TYPE "IntegrationProvider" AS ENUM ('GOOGLE_CONTACTS', 'GMAIL', 'SMTP');

-- CreateEnum
CREATE TYPE "IntegrationStatus" AS ENUM ('DISCONNECTED', 'CONNECTED', 'ERROR', 'NEEDS_REAUTH');

-- CreateEnum
CREATE TYPE "SyncProvider" AS ENUM ('GOOGLE_CONTACTS', 'CSV_IMPORT');

-- CreateEnum
CREATE TYPE "SyncRunStatus" AS ENUM ('RUNNING', 'SUCCEEDED', 'FAILED');

-- CreateEnum
CREATE TYPE "EmailProvider" AS ENUM ('GMAIL', 'SMTP');

-- CreateEnum
CREATE TYPE "EmailDeliveryStatus" AS ENUM ('DRAFT', 'SCHEDULED', 'QUEUED', 'SENDING', 'SENT', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "EmailAttachmentType" AS ENUM ('NONE', 'QUOTE_PDF', 'INVOICE_PDF');

-- CreateEnum
CREATE TYPE "AutomationJobStatus" AS ENUM ('PENDING', 'RUNNING', 'COMPLETED', 'FAILED', 'SKIPPED');

-- AlterTable
ALTER TABLE "companies" ADD COLUMN     "address" TEXT,
ADD COLUMN     "default_payment_terms" TEXT NOT NULL DEFAULT 'Net 30',
ADD COLUMN     "default_tax_rate" DECIMAL(6,3) NOT NULL DEFAULT 0,
ADD COLUMN     "email" TEXT,
ADD COLUMN     "phone" TEXT,
ADD COLUMN     "timezone" TEXT NOT NULL DEFAULT 'UTC';

-- CreateTable
CREATE TABLE "company_invites" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "full_name" TEXT,
    "role_id" UUID NOT NULL,
    "invited_by_id" UUID NOT NULL,
    "accepted_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "company_invites_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contacts" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "full_name" TEXT NOT NULL,
    "company_name" TEXT,
    "job_title" TEXT,
    "email" TEXT,
    "email_normalized" TEXT,
    "phone" TEXT,
    "phone_normalized" TEXT,
    "address" TEXT,
    "notes" TEXT,
    "source" "ContactSource" NOT NULL DEFAULT 'MANUAL',
    "google_resource_name" TEXT,
    "google_etag" TEXT,
    "manually_edited_fields" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "marketing_opt_in" BOOLEAN NOT NULL DEFAULT true,
    "unsubscribed_at" TIMESTAMPTZ(3),
    "unsubscribe_token" TEXT,
    "last_synced_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "contacts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customers" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "contact_id" UUID,
    "account_code" TEXT NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'company',
    "name" TEXT NOT NULL,
    "company_name" TEXT NOT NULL DEFAULT '',
    "email" TEXT NOT NULL DEFAULT '',
    "email_normalized" TEXT,
    "phone" TEXT NOT NULL DEFAULT '',
    "phone_normalized" TEXT,
    "billing_address" TEXT NOT NULL DEFAULT '',
    "shipping_address" TEXT NOT NULL DEFAULT '',
    "payment_terms" TEXT NOT NULL DEFAULT 'Net 30',
    "tax_exempt" BOOLEAN NOT NULL DEFAULT false,
    "assigned_rep" TEXT NOT NULL DEFAULT '',
    "assigned_user_id" UUID,
    "status" TEXT NOT NULL DEFAULT 'Active',
    "marketing_opt_in" BOOLEAN NOT NULL DEFAULT true,
    "unsubscribed_at" TIMESTAMPTZ(3),
    "manually_edited_fields" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "notes" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "customers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leads" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "contact_id" UUID,
    "customer_id" UUID,
    "name" TEXT NOT NULL,
    "company_name" TEXT NOT NULL,
    "email" TEXT NOT NULL DEFAULT '',
    "email_normalized" TEXT,
    "phone" TEXT NOT NULL DEFAULT '',
    "phone_normalized" TEXT,
    "source" TEXT NOT NULL DEFAULT 'Inbound Web',
    "owner" TEXT NOT NULL DEFAULT '',
    "owner_user_id" UUID,
    "estimated_value" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "expected_close_date" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'New',
    "notes" TEXT NOT NULL DEFAULT '',
    "next_follow_up" TEXT NOT NULL DEFAULT '',
    "archived" BOOLEAN NOT NULL DEFAULT false,
    "marketing_opt_in" BOOLEAN NOT NULL DEFAULT true,
    "unsubscribed_at" TIMESTAMPTZ(3),
    "manually_edited_fields" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "last_activity_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "leads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "follow_up_tasks" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "lead_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "due_date" TEXT NOT NULL,
    "priority" TEXT NOT NULL DEFAULT 'Medium',
    "owner" TEXT NOT NULL DEFAULT '',
    "completed" BOOLEAN NOT NULL DEFAULT false,
    "completed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "follow_up_tasks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "products" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "sku" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'General',
    "unit" TEXT NOT NULL DEFAULT 'Unit',
    "unit_price" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "cost" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "stock_quantity" INTEGER NOT NULL DEFAULT 0,
    "reorder_level" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "products_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_adjustments" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "sku" TEXT NOT NULL,
    "product_name" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "quantity_change" INTEGER NOT NULL,
    "previous_quantity" INTEGER NOT NULL,
    "new_quantity" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "reference_id" TEXT,
    "performed_by" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_adjustments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quotes" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "quote_number" TEXT NOT NULL,
    "customer_id" UUID NOT NULL,
    "contact_id" UUID,
    "lead_id" UUID,
    "owner" TEXT NOT NULL DEFAULT '',
    "issue_date" TEXT NOT NULL,
    "expiry_date" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'Draft',
    "subtotal" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "discount_percent" DECIMAL(6,2) NOT NULL DEFAULT 0,
    "discount_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "tax_rate" DECIMAL(6,3) NOT NULL DEFAULT 0,
    "tax_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "notes" TEXT NOT NULL DEFAULT '',
    "converted_order_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "quotes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quote_line_items" (
    "id" UUID NOT NULL,
    "quote_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "sku" TEXT NOT NULL,
    "product_name" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unit_price" DECIMAL(14,2) NOT NULL,
    "line_total" DECIMAL(14,2) NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "quote_line_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_orders" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "order_number" TEXT NOT NULL,
    "customer_id" UUID NOT NULL,
    "contact_id" UUID,
    "quote_id" UUID,
    "quote_number" TEXT,
    "owner" TEXT NOT NULL DEFAULT '',
    "order_date" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'Confirmed',
    "payment_status" TEXT NOT NULL DEFAULT 'Unpaid',
    "delivery_status" TEXT NOT NULL DEFAULT 'Not Shipped',
    "subtotal" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "discount_percent" DECIMAL(6,2) NOT NULL DEFAULT 0,
    "discount_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "tax_rate" DECIMAL(6,3) NOT NULL DEFAULT 0,
    "tax_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "notes" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "sales_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_order_line_items" (
    "id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "sku" TEXT NOT NULL,
    "product_name" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unit_price" DECIMAL(14,2) NOT NULL,
    "line_total" DECIMAL(14,2) NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "sales_order_line_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invoices" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "invoice_number" TEXT NOT NULL,
    "order_id" UUID NOT NULL,
    "order_number" TEXT NOT NULL,
    "customer_id" UUID NOT NULL,
    "contact_id" UUID,
    "issue_date" TEXT NOT NULL,
    "due_date" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'Unpaid',
    "subtotal" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "discount_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "tax_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "amount_paid" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "balance_due" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "notes" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "invoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invoice_line_items" (
    "id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "sku" TEXT NOT NULL,
    "product_name" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unit_price" DECIMAL(14,2) NOT NULL,
    "line_total" DECIMAL(14,2) NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "invoice_line_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payments" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "date" TEXT NOT NULL,
    "method" TEXT NOT NULL,
    "reference" TEXT NOT NULL DEFAULT '',
    "notes" TEXT NOT NULL DEFAULT '',
    "recorded_by" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "activity_logs" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "entity_type" TEXT NOT NULL,
    "entity_id" TEXT NOT NULL,
    "customer_id" UUID,
    "contact_id" UUID,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "actor" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "activity_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "integration_connections" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "provider" "IntegrationProvider" NOT NULL,
    "status" "IntegrationStatus" NOT NULL DEFAULT 'DISCONNECTED',
    "account_email" TEXT,
    "display_name" TEXT,
    "scopes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "encrypted_credentials" TEXT,
    "last_verified_at" TIMESTAMPTZ(3),
    "last_sync_at" TIMESTAMPTZ(3),
    "sync_cursor" TEXT,
    "last_error" TEXT,
    "metadata_json" JSONB NOT NULL DEFAULT '{}',
    "connected_by_user_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "integration_connections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sync_logs" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "provider" "SyncProvider" NOT NULL,
    "status" "SyncRunStatus" NOT NULL DEFAULT 'RUNNING',
    "imported_count" INTEGER NOT NULL DEFAULT 0,
    "updated_count" INTEGER NOT NULL DEFAULT 0,
    "skipped_count" INTEGER NOT NULL DEFAULT 0,
    "conflict_count" INTEGER NOT NULL DEFAULT 0,
    "error_message" TEXT,
    "details_json" JSONB NOT NULL DEFAULT '{}',
    "triggered_by_user_id" UUID,
    "started_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMPTZ(3),

    CONSTRAINT "sync_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "email_templates" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "body_html" TEXT NOT NULL,
    "body_text" TEXT NOT NULL,
    "is_system" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "email_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "email_messages" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "provider" "EmailProvider" NOT NULL,
    "status" "EmailDeliveryStatus" NOT NULL DEFAULT 'QUEUED',
    "from_email" TEXT NOT NULL,
    "to_email" TEXT NOT NULL,
    "cc_email" TEXT,
    "subject" TEXT NOT NULL,
    "body_html" TEXT NOT NULL,
    "body_text" TEXT NOT NULL,
    "template_id" UUID,
    "contact_id" UUID,
    "customer_id" UUID,
    "lead_id" UUID,
    "quote_id" UUID,
    "order_id" UUID,
    "invoice_id" UUID,
    "attachment_type" "EmailAttachmentType" NOT NULL DEFAULT 'NONE',
    "attachment_id" TEXT,
    "attachment_filename" TEXT,
    "provider_message_id" TEXT,
    "retry_count" INTEGER NOT NULL DEFAULT 0,
    "max_retries" INTEGER NOT NULL DEFAULT 3,
    "last_error" TEXT,
    "scheduled_for" TIMESTAMPTZ(3),
    "sent_at" TIMESTAMPTZ(3),
    "sent_by_user_id" UUID,
    "automation_job_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "email_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "automation_configs" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "auto_send_customer_emails_approved" BOOLEAN NOT NULL DEFAULT false,
    "approved_by_user_id" UUID,
    "approved_at" TIMESTAMPTZ(3),
    "enable_new_lead_notification" BOOLEAN NOT NULL DEFAULT true,
    "new_lead_auto_email" BOOLEAN NOT NULL DEFAULT false,
    "enable_overdue_followup_alert" BOOLEAN NOT NULL DEFAULT true,
    "enable_stalled_opportunity_alert" BOOLEAN NOT NULL DEFAULT true,
    "stalled_opportunity_days" INTEGER NOT NULL DEFAULT 7,
    "enable_rep_due_today_notify" BOOLEAN NOT NULL DEFAULT true,
    "follow_up_auto_email" BOOLEAN NOT NULL DEFAULT false,
    "enable_quote_followup_alert" BOOLEAN NOT NULL DEFAULT true,
    "quote_followup_days" INTEGER NOT NULL DEFAULT 3,
    "quote_followup_auto_email" BOOLEAN NOT NULL DEFAULT false,
    "enable_high_discount_manager_alert" BOOLEAN NOT NULL DEFAULT true,
    "quote_discount_threshold_percent" DECIMAL(5,2) NOT NULL DEFAULT 15,
    "enable_low_stock_alert" BOOLEAN NOT NULL DEFAULT true,
    "enable_customer_reorder_reminder" BOOLEAN NOT NULL DEFAULT true,
    "customer_reorder_reminder_days" INTEGER NOT NULL DEFAULT 30,
    "reorder_auto_email" BOOLEAN NOT NULL DEFAULT false,
    "enable_invoice_due_reminder" BOOLEAN NOT NULL DEFAULT true,
    "invoice_due_soon_days" INTEGER NOT NULL DEFAULT 3,
    "enable_overdue_invoice_notification" BOOLEAN NOT NULL DEFAULT true,
    "invoice_overdue_auto_email" BOOLEAN NOT NULL DEFAULT false,
    "enable_payment_confirmation" BOOLEAN NOT NULL DEFAULT true,
    "payment_confirmation_auto_email" BOOLEAN NOT NULL DEFAULT false,
    "last_evaluated_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "automation_configs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "automation_jobs" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "rule_key" TEXT NOT NULL,
    "dedupe_key" TEXT NOT NULL,
    "entity_type" TEXT NOT NULL,
    "entity_id" TEXT NOT NULL,
    "status" "AutomationJobStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "max_attempts" INTEGER NOT NULL DEFAULT 3,
    "bullmq_job_id" TEXT,
    "payload_json" JSONB NOT NULL DEFAULT '{}',
    "scheduled_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "next_retry_at" TIMESTAMPTZ(3),
    "processed_at" TIMESTAMPTZ(3),
    "last_error" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "automation_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "automation_execution_logs" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "job_id" UUID,
    "rule_key" TEXT NOT NULL,
    "entity_type" TEXT NOT NULL,
    "entity_id" TEXT NOT NULL,
    "action_type" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "metadata_json" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "automation_execution_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "company_invites_email_idx" ON "company_invites"("email");

-- CreateIndex
CREATE UNIQUE INDEX "company_invites_company_id_email_key" ON "company_invites"("company_id", "email");

-- CreateIndex
CREATE UNIQUE INDEX "contacts_unsubscribe_token_key" ON "contacts"("unsubscribe_token");

-- CreateIndex
CREATE INDEX "contacts_company_id_full_name_idx" ON "contacts"("company_id", "full_name");

-- CreateIndex
CREATE INDEX "contacts_company_id_email_normalized_idx" ON "contacts"("company_id", "email_normalized");

-- CreateIndex
CREATE INDEX "contacts_company_id_phone_normalized_idx" ON "contacts"("company_id", "phone_normalized");

-- CreateIndex
CREATE INDEX "customers_company_id_status_idx" ON "customers"("company_id", "status");

-- CreateIndex
CREATE INDEX "customers_contact_id_idx" ON "customers"("contact_id");

-- CreateIndex
CREATE INDEX "customers_assigned_user_id_idx" ON "customers"("assigned_user_id");

-- CreateIndex
CREATE UNIQUE INDEX "customers_company_id_account_code_key" ON "customers"("company_id", "account_code");

-- CreateIndex
CREATE INDEX "leads_company_id_status_archived_idx" ON "leads"("company_id", "status", "archived");

-- CreateIndex
CREATE INDEX "leads_contact_id_idx" ON "leads"("contact_id");

-- CreateIndex
CREATE INDEX "leads_customer_id_idx" ON "leads"("customer_id");

-- CreateIndex
CREATE INDEX "leads_owner_user_id_idx" ON "leads"("owner_user_id");

-- CreateIndex
CREATE INDEX "follow_up_tasks_company_id_due_date_completed_idx" ON "follow_up_tasks"("company_id", "due_date", "completed");

-- CreateIndex
CREATE INDEX "follow_up_tasks_lead_id_idx" ON "follow_up_tasks"("lead_id");

-- CreateIndex
CREATE INDEX "products_company_id_active_idx" ON "products"("company_id", "active");

-- CreateIndex
CREATE UNIQUE INDEX "products_company_id_sku_key" ON "products"("company_id", "sku");

-- CreateIndex
CREATE INDEX "stock_adjustments_company_id_created_at_idx" ON "stock_adjustments"("company_id", "created_at");

-- CreateIndex
CREATE INDEX "stock_adjustments_product_id_idx" ON "stock_adjustments"("product_id");

-- CreateIndex
CREATE INDEX "quotes_company_id_status_idx" ON "quotes"("company_id", "status");

-- CreateIndex
CREATE INDEX "quotes_customer_id_idx" ON "quotes"("customer_id");

-- CreateIndex
CREATE INDEX "quotes_contact_id_idx" ON "quotes"("contact_id");

-- CreateIndex
CREATE INDEX "quotes_lead_id_idx" ON "quotes"("lead_id");

-- CreateIndex
CREATE UNIQUE INDEX "quotes_company_id_quote_number_key" ON "quotes"("company_id", "quote_number");

-- CreateIndex
CREATE INDEX "quote_line_items_quote_id_idx" ON "quote_line_items"("quote_id");

-- CreateIndex
CREATE INDEX "quote_line_items_product_id_idx" ON "quote_line_items"("product_id");

-- CreateIndex
CREATE INDEX "sales_orders_company_id_order_date_idx" ON "sales_orders"("company_id", "order_date");

-- CreateIndex
CREATE INDEX "sales_orders_customer_id_idx" ON "sales_orders"("customer_id");

-- CreateIndex
CREATE INDEX "sales_orders_contact_id_idx" ON "sales_orders"("contact_id");

-- CreateIndex
CREATE INDEX "sales_orders_quote_id_idx" ON "sales_orders"("quote_id");

-- CreateIndex
CREATE UNIQUE INDEX "sales_orders_company_id_order_number_key" ON "sales_orders"("company_id", "order_number");

-- CreateIndex
CREATE INDEX "sales_order_line_items_order_id_idx" ON "sales_order_line_items"("order_id");

-- CreateIndex
CREATE INDEX "sales_order_line_items_product_id_idx" ON "sales_order_line_items"("product_id");

-- CreateIndex
CREATE INDEX "invoices_company_id_status_due_date_idx" ON "invoices"("company_id", "status", "due_date");

-- CreateIndex
CREATE INDEX "invoices_order_id_idx" ON "invoices"("order_id");

-- CreateIndex
CREATE INDEX "invoices_customer_id_idx" ON "invoices"("customer_id");

-- CreateIndex
CREATE INDEX "invoices_contact_id_idx" ON "invoices"("contact_id");

-- CreateIndex
CREATE UNIQUE INDEX "invoices_company_id_invoice_number_key" ON "invoices"("company_id", "invoice_number");

-- CreateIndex
CREATE INDEX "invoice_line_items_invoice_id_idx" ON "invoice_line_items"("invoice_id");

-- CreateIndex
CREATE INDEX "invoice_line_items_product_id_idx" ON "invoice_line_items"("product_id");

-- CreateIndex
CREATE INDEX "payments_company_id_created_at_idx" ON "payments"("company_id", "created_at");

-- CreateIndex
CREATE INDEX "payments_invoice_id_idx" ON "payments"("invoice_id");

-- CreateIndex
CREATE INDEX "activity_logs_company_id_created_at_idx" ON "activity_logs"("company_id", "created_at");

-- CreateIndex
CREATE INDEX "activity_logs_customer_id_idx" ON "activity_logs"("customer_id");

-- CreateIndex
CREATE INDEX "activity_logs_contact_id_idx" ON "activity_logs"("contact_id");

-- CreateIndex
CREATE INDEX "integration_connections_company_id_idx" ON "integration_connections"("company_id");

-- CreateIndex
CREATE UNIQUE INDEX "integration_connections_company_id_provider_key" ON "integration_connections"("company_id", "provider");

-- CreateIndex
CREATE INDEX "sync_logs_company_id_started_at_idx" ON "sync_logs"("company_id", "started_at");

-- CreateIndex
CREATE INDEX "email_templates_company_id_idx" ON "email_templates"("company_id");

-- CreateIndex
CREATE UNIQUE INDEX "email_templates_company_id_key_key" ON "email_templates"("company_id", "key");

-- CreateIndex
CREATE INDEX "email_messages_company_id_created_at_idx" ON "email_messages"("company_id", "created_at");

-- CreateIndex
CREATE INDEX "email_messages_company_id_status_scheduled_for_idx" ON "email_messages"("company_id", "status", "scheduled_for");

-- CreateIndex
CREATE INDEX "email_messages_contact_id_idx" ON "email_messages"("contact_id");

-- CreateIndex
CREATE INDEX "email_messages_customer_id_idx" ON "email_messages"("customer_id");

-- CreateIndex
CREATE INDEX "email_messages_lead_id_idx" ON "email_messages"("lead_id");

-- CreateIndex
CREATE INDEX "email_messages_quote_id_idx" ON "email_messages"("quote_id");

-- CreateIndex
CREATE INDEX "email_messages_order_id_idx" ON "email_messages"("order_id");

-- CreateIndex
CREATE INDEX "email_messages_invoice_id_idx" ON "email_messages"("invoice_id");

-- CreateIndex
CREATE INDEX "email_messages_template_id_idx" ON "email_messages"("template_id");

-- CreateIndex
CREATE INDEX "email_messages_sent_by_user_id_idx" ON "email_messages"("sent_by_user_id");

-- CreateIndex
CREATE UNIQUE INDEX "automation_configs_company_id_key" ON "automation_configs"("company_id");

-- CreateIndex
CREATE INDEX "automation_jobs_company_id_status_scheduled_at_idx" ON "automation_jobs"("company_id", "status", "scheduled_at");

-- CreateIndex
CREATE UNIQUE INDEX "automation_jobs_company_id_dedupe_key_key" ON "automation_jobs"("company_id", "dedupe_key");

-- CreateIndex
CREATE INDEX "automation_execution_logs_company_id_created_at_idx" ON "automation_execution_logs"("company_id", "created_at");

-- CreateIndex
CREATE INDEX "automation_execution_logs_job_id_idx" ON "automation_execution_logs"("job_id");

-- AddForeignKey
ALTER TABLE "company_invites" ADD CONSTRAINT "company_invites_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_invites" ADD CONSTRAINT "company_invites_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contacts" ADD CONSTRAINT "contacts_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customers" ADD CONSTRAINT "customers_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customers" ADD CONSTRAINT "customers_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "contacts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customers" ADD CONSTRAINT "customers_assigned_user_id_fkey" FOREIGN KEY ("assigned_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leads" ADD CONSTRAINT "leads_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leads" ADD CONSTRAINT "leads_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "contacts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leads" ADD CONSTRAINT "leads_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leads" ADD CONSTRAINT "leads_owner_user_id_fkey" FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "follow_up_tasks" ADD CONSTRAINT "follow_up_tasks_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "follow_up_tasks" ADD CONSTRAINT "follow_up_tasks_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "leads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "products" ADD CONSTRAINT "products_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_adjustments" ADD CONSTRAINT "stock_adjustments_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_adjustments" ADD CONSTRAINT "stock_adjustments_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quotes" ADD CONSTRAINT "quotes_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quotes" ADD CONSTRAINT "quotes_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quotes" ADD CONSTRAINT "quotes_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "contacts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quotes" ADD CONSTRAINT "quotes_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "leads"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quote_line_items" ADD CONSTRAINT "quote_line_items_quote_id_fkey" FOREIGN KEY ("quote_id") REFERENCES "quotes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quote_line_items" ADD CONSTRAINT "quote_line_items_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_orders" ADD CONSTRAINT "sales_orders_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_orders" ADD CONSTRAINT "sales_orders_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_orders" ADD CONSTRAINT "sales_orders_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "contacts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_orders" ADD CONSTRAINT "sales_orders_quote_id_fkey" FOREIGN KEY ("quote_id") REFERENCES "quotes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_order_line_items" ADD CONSTRAINT "sales_order_line_items_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "sales_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_order_line_items" ADD CONSTRAINT "sales_order_line_items_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "sales_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "contacts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_line_items" ADD CONSTRAINT "invoice_line_items_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_line_items" ADD CONSTRAINT "invoice_line_items_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activity_logs" ADD CONSTRAINT "activity_logs_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activity_logs" ADD CONSTRAINT "activity_logs_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activity_logs" ADD CONSTRAINT "activity_logs_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "contacts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "integration_connections" ADD CONSTRAINT "integration_connections_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sync_logs" ADD CONSTRAINT "sync_logs_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_templates" ADD CONSTRAINT "email_templates_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_messages" ADD CONSTRAINT "email_messages_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_messages" ADD CONSTRAINT "email_messages_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "email_templates"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_messages" ADD CONSTRAINT "email_messages_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "contacts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_messages" ADD CONSTRAINT "email_messages_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_messages" ADD CONSTRAINT "email_messages_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "leads"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_messages" ADD CONSTRAINT "email_messages_quote_id_fkey" FOREIGN KEY ("quote_id") REFERENCES "quotes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_messages" ADD CONSTRAINT "email_messages_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "sales_orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_messages" ADD CONSTRAINT "email_messages_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_messages" ADD CONSTRAINT "email_messages_sent_by_user_id_fkey" FOREIGN KEY ("sent_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "automation_configs" ADD CONSTRAINT "automation_configs_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "automation_jobs" ADD CONSTRAINT "automation_jobs_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "automation_execution_logs" ADD CONSTRAINT "automation_execution_logs_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "automation_execution_logs" ADD CONSTRAINT "automation_execution_logs_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "automation_jobs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- Normalized Contact Deduplication Partial Unique Indexes
-- ---------------------------------------------------------------------------
CREATE UNIQUE INDEX "contacts_company_email_unique_idx"
  ON "public"."contacts"("company_id", "email_normalized")
  WHERE "email_normalized" IS NOT NULL;

CREATE UNIQUE INDEX "contacts_company_phone_unique_idx"
  ON "public"."contacts"("company_id", "phone_normalized")
  WHERE "phone_normalized" IS NOT NULL;

CREATE UNIQUE INDEX "contacts_company_google_resource_unique_idx"
  ON "public"."contacts"("company_id", "google_resource_name")
  WHERE "google_resource_name" IS NOT NULL;


-- Tighten built-in trigger function if owned by current role
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'rls_auto_enable'
  ) THEN
    EXECUTE 'REVOKE ALL ON FUNCTION "public"."rls_auto_enable"() FROM PUBLIC, anon, authenticated';
  END IF;
EXCEPTION
  WHEN insufficient_privilege THEN
    NULL;
END $$;

-- ---------------------------------------------------------------------------
-- Column-Level Protection for Encrypted Integration Credentials
-- ---------------------------------------------------------------------------
REVOKE SELECT ("encrypted_credentials") ON "public"."integration_connections" FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Enable Row Level Security on All Public Tables
-- ---------------------------------------------------------------------------
ALTER TABLE "public"."company_invites" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."contacts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."customers" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."leads" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."follow_up_tasks" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."products" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."stock_adjustments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."quotes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."quote_line_items" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."sales_orders" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."sales_order_line_items" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."invoices" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."invoice_line_items" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."payments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."activity_logs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."integration_connections" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."sync_logs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."email_templates" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."email_messages" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."automation_configs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."automation_jobs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."automation_execution_logs" ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- Internal / System Tables (Deny direct PostgREST access)
-- ---------------------------------------------------------------------------
CREATE POLICY "deny_direct_prisma_migrations" ON "public"."_prisma_migrations"
  FOR ALL TO authenticated, anon USING (false) WITH CHECK (false);

CREATE POLICY "deny_direct_worker_job_logs" ON "public"."worker_job_logs"
  FOR ALL TO authenticated, anon USING (false) WITH CHECK (false);

-- ---------------------------------------------------------------------------
-- Identity, Company, Branch & RBAC Policies (Non-Recursive SECURITY INVOKER)
-- ---------------------------------------------------------------------------
CREATE POLICY "users_select_self" ON "public"."users"
  FOR SELECT TO authenticated
  USING ((SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid) = "id");

CREATE POLICY "users_insert_self" ON "public"."users"
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid) = "id");

CREATE POLICY "users_update_self" ON "public"."users"
  FOR UPDATE TO authenticated
  USING ((SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid) = "id")
  WITH CHECK ((SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid) = "id");

CREATE POLICY "accounts_owner_select" ON "public"."accounts"
  FOR SELECT TO authenticated
  USING ((SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid) = "owner_user_id");

CREATE POLICY "accounts_owner_insert" ON "public"."accounts"
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid) = "owner_user_id");

CREATE POLICY "accounts_owner_update" ON "public"."accounts"
  FOR UPDATE TO authenticated
  USING ((SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid) = "owner_user_id")
  WITH CHECK ((SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid) = "owner_user_id");

CREATE POLICY "accounts_owner_delete" ON "public"."accounts"
  FOR DELETE TO authenticated
  USING ((SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid) = "owner_user_id");

CREATE POLICY "memberships_select_self" ON "public"."company_memberships"
  FOR SELECT TO authenticated
  USING ((SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid) = "user_id");

CREATE POLICY "memberships_admin_insert" ON "public"."company_memberships"
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "company_memberships"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin'])
  ));

CREATE POLICY "memberships_admin_update" ON "public"."company_memberships"
  FOR UPDATE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "company_memberships"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin'])
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "company_memberships"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin'])
  ));

CREATE POLICY "memberships_admin_delete" ON "public"."company_memberships"
  FOR DELETE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "company_memberships"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin'])
  ));

CREATE POLICY "companies_member_select" ON "public"."companies"
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    WHERE cm."company_id" = "companies"."id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
  ));

CREATE POLICY "companies_account_owner_insert" ON "public"."companies"
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."accounts" a
    WHERE a."id" = "account_id" AND a."owner_user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
  ));

CREATE POLICY "companies_owner_admin_update" ON "public"."companies"
  FOR UPDATE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "companies"."id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin'])
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "companies"."id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin'])
  ));

CREATE POLICY "roles_member_select" ON "public"."roles"
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    WHERE cm."company_id" = "roles"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
  ));

CREATE POLICY "roles_admin_insert" ON "public"."roles"
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "roles"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin'])
  ));

CREATE POLICY "roles_admin_update" ON "public"."roles"
  FOR UPDATE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "roles"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin'])
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "roles"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin'])
  ));

CREATE POLICY "roles_admin_delete" ON "public"."roles"
  FOR DELETE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "roles"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin'])
  ));

CREATE POLICY "branches_member_select" ON "public"."branches"
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    WHERE cm."company_id" = "branches"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
  ));

CREATE POLICY "branches_admin_insert" ON "public"."branches"
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "branches"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin'])
  ));

CREATE POLICY "branches_admin_update" ON "public"."branches"
  FOR UPDATE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "branches"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin'])
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "branches"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin'])
  ));

CREATE POLICY "branches_admin_delete" ON "public"."branches"
  FOR DELETE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "branches"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin'])
  ));

CREATE POLICY "permissions_authenticated_select" ON "public"."permissions"
  FOR SELECT TO authenticated
  USING (true);

CREATE POLICY "role_permissions_member_select" ON "public"."role_permissions"
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."roles" r
    INNER JOIN "public"."company_memberships" cm ON cm."company_id" = r."company_id"
    WHERE r."id" = "role_permissions"."role_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
  ));

CREATE POLICY "invites_admin_all" ON "public"."company_invites"
  FOR ALL TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "company_invites"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin'])
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "company_invites"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin'])
  ));

CREATE POLICY "idempotency_admin_select" ON "public"."idempotency_records"
  FOR SELECT TO authenticated
  USING ("company_id" IS NOT NULL AND EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "idempotency_records"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin'])
  ));

CREATE POLICY "audit_logs_admin_select" ON "public"."audit_logs"
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "audit_logs"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Accountant'])
  ));

-- ---------------------------------------------------------------------------
-- ERP Business Module Policies (Separate SELECT vs Write Policies)
-- ---------------------------------------------------------------------------
-- Contacts
CREATE POLICY "contacts_select" ON "public"."contacts"
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    WHERE cm."company_id" = "contacts"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
  ));

CREATE POLICY "contacts_insert" ON "public"."contacts"
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "contacts"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Sales'])
  ));

CREATE POLICY "contacts_update" ON "public"."contacts"
  FOR UPDATE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "contacts"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Sales'])
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "contacts"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Sales'])
  ));

CREATE POLICY "contacts_delete" ON "public"."contacts"
  FOR DELETE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "contacts"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Sales'])
  ));

-- Customers
CREATE POLICY "customers_select" ON "public"."customers"
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    WHERE cm."company_id" = "customers"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
  ));

CREATE POLICY "customers_insert" ON "public"."customers"
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "customers"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Sales','Accountant'])
  ));

CREATE POLICY "customers_update" ON "public"."customers"
  FOR UPDATE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "customers"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Sales','Accountant'])
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "customers"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Sales','Accountant'])
  ));

CREATE POLICY "customers_delete" ON "public"."customers"
  FOR DELETE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "customers"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin'])
  ));

-- Leads & FollowUps
CREATE POLICY "leads_select" ON "public"."leads"
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    WHERE cm."company_id" = "leads"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
  ));

CREATE POLICY "leads_insert" ON "public"."leads"
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "leads"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Sales'])
  ));

CREATE POLICY "leads_update" ON "public"."leads"
  FOR UPDATE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "leads"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Sales'])
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "leads"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Sales'])
  ));

CREATE POLICY "leads_delete" ON "public"."leads"
  FOR DELETE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "leads"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Sales'])
  ));

CREATE POLICY "follow_ups_select" ON "public"."follow_up_tasks"
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    WHERE cm."company_id" = "follow_up_tasks"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
  ));

CREATE POLICY "follow_ups_insert" ON "public"."follow_up_tasks"
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "follow_up_tasks"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Sales'])
  ));

CREATE POLICY "follow_ups_update" ON "public"."follow_up_tasks"
  FOR UPDATE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "follow_up_tasks"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Sales'])
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "follow_up_tasks"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Sales'])
  ));

CREATE POLICY "follow_ups_delete" ON "public"."follow_up_tasks"
  FOR DELETE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "follow_up_tasks"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Sales'])
  ));

-- Products & Stock Adjustments
CREATE POLICY "products_select" ON "public"."products"
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    WHERE cm."company_id" = "products"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
  ));

CREATE POLICY "products_insert" ON "public"."products"
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "products"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Inventory'])
  ));

CREATE POLICY "products_update" ON "public"."products"
  FOR UPDATE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "products"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Inventory','Sales'])
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "products"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Inventory','Sales'])
  ));

CREATE POLICY "products_delete" ON "public"."products"
  FOR DELETE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "products"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Inventory'])
  ));

CREATE POLICY "stock_adjustments_select" ON "public"."stock_adjustments"
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    WHERE cm."company_id" = "stock_adjustments"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
  ));

CREATE POLICY "stock_adjustments_insert" ON "public"."stock_adjustments"
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "stock_adjustments"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Inventory','Sales'])
  ));

-- Quotes & Line Items
CREATE POLICY "quotes_select" ON "public"."quotes"
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    WHERE cm."company_id" = "quotes"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
  ));

CREATE POLICY "quotes_insert" ON "public"."quotes"
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "quotes"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Sales'])
  ));

CREATE POLICY "quotes_update" ON "public"."quotes"
  FOR UPDATE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "quotes"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Sales'])
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "quotes"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Sales'])
  ));

CREATE POLICY "quotes_delete" ON "public"."quotes"
  FOR DELETE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "quotes"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin'])
  ));

CREATE POLICY "quote_line_items_select" ON "public"."quote_line_items"
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."quotes" q
    INNER JOIN "public"."company_memberships" cm ON cm."company_id" = q."company_id"
    WHERE q."id" = "quote_line_items"."quote_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
  ));

CREATE POLICY "quote_line_items_write" ON "public"."quote_line_items"
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."quotes" q
    INNER JOIN "public"."company_memberships" cm ON cm."company_id" = q."company_id"
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE q."id" = "quote_line_items"."quote_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Sales'])
  ));

CREATE POLICY "quote_line_items_update" ON "public"."quote_line_items"
  FOR UPDATE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."quotes" q
    INNER JOIN "public"."company_memberships" cm ON cm."company_id" = q."company_id"
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE q."id" = "quote_line_items"."quote_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Sales'])
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."quotes" q
    INNER JOIN "public"."company_memberships" cm ON cm."company_id" = q."company_id"
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE q."id" = "quote_line_items"."quote_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Sales'])
  ));

CREATE POLICY "quote_line_items_delete" ON "public"."quote_line_items"
  FOR DELETE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."quotes" q
    INNER JOIN "public"."company_memberships" cm ON cm."company_id" = q."company_id"
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE q."id" = "quote_line_items"."quote_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Sales'])
  ));

-- Sales Orders & Line Items
CREATE POLICY "sales_orders_select" ON "public"."sales_orders"
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    WHERE cm."company_id" = "sales_orders"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
  ));

CREATE POLICY "sales_orders_insert" ON "public"."sales_orders"
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "sales_orders"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Sales','Inventory'])
  ));

CREATE POLICY "sales_orders_update" ON "public"."sales_orders"
  FOR UPDATE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "sales_orders"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Sales','Inventory','Accountant'])
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "sales_orders"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Sales','Inventory','Accountant'])
  ));

CREATE POLICY "sales_order_line_items_select" ON "public"."sales_order_line_items"
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."sales_orders" o
    INNER JOIN "public"."company_memberships" cm ON cm."company_id" = o."company_id"
    WHERE o."id" = "sales_order_line_items"."order_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
  ));

CREATE POLICY "sales_order_line_items_insert" ON "public"."sales_order_line_items"
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."sales_orders" o
    INNER JOIN "public"."company_memberships" cm ON cm."company_id" = o."company_id"
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE o."id" = "sales_order_line_items"."order_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Sales','Inventory'])
  ));

-- Invoices, Line Items, Payments
CREATE POLICY "invoices_select" ON "public"."invoices"
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    WHERE cm."company_id" = "invoices"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
  ));

CREATE POLICY "invoices_insert" ON "public"."invoices"
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "invoices"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Accountant','Sales'])
  ));

CREATE POLICY "invoices_update" ON "public"."invoices"
  FOR UPDATE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "invoices"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Accountant','Sales'])
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "invoices"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Accountant','Sales'])
  ));

CREATE POLICY "invoice_line_items_select" ON "public"."invoice_line_items"
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."invoices" i
    INNER JOIN "public"."company_memberships" cm ON cm."company_id" = i."company_id"
    WHERE i."id" = "invoice_line_items"."invoice_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
  ));

CREATE POLICY "invoice_line_items_insert" ON "public"."invoice_line_items"
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."invoices" i
    INNER JOIN "public"."company_memberships" cm ON cm."company_id" = i."company_id"
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE i."id" = "invoice_line_items"."invoice_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Accountant','Sales'])
  ));

CREATE POLICY "payments_select" ON "public"."payments"
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    WHERE cm."company_id" = "payments"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
  ));

CREATE POLICY "payments_insert" ON "public"."payments"
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "payments"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Accountant'])
  ));

-- Activity, Email Templates, Email Messages, Integrations, Sync, Automation
CREATE POLICY "activity_logs_select" ON "public"."activity_logs"
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    WHERE cm."company_id" = "activity_logs"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
  ));

CREATE POLICY "activity_logs_insert" ON "public"."activity_logs"
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    WHERE cm."company_id" = "activity_logs"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
  ));

CREATE POLICY "email_templates_select" ON "public"."email_templates"
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    WHERE cm."company_id" = "email_templates"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
  ));

CREATE POLICY "email_templates_write" ON "public"."email_templates"
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "email_templates"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Sales','Accountant'])
  ));

CREATE POLICY "email_templates_update" ON "public"."email_templates"
  FOR UPDATE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "email_templates"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Sales','Accountant'])
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "email_templates"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Sales','Accountant'])
  ));

CREATE POLICY "email_messages_select" ON "public"."email_messages"
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    WHERE cm."company_id" = "email_messages"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
  ));

CREATE POLICY "email_messages_insert" ON "public"."email_messages"
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "email_messages"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Sales','Accountant'])
  ));

CREATE POLICY "integration_connections_admin_all" ON "public"."integration_connections"
  FOR ALL TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "integration_connections"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin'])
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "integration_connections"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin'])
  ));

CREATE POLICY "sync_logs_select" ON "public"."sync_logs"
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "sync_logs"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin','Sales'])
  ));

CREATE POLICY "automation_configs_select" ON "public"."automation_configs"
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    WHERE cm."company_id" = "automation_configs"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
  ));

CREATE POLICY "automation_configs_update" ON "public"."automation_configs"
  FOR UPDATE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "automation_configs"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin'])
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "automation_configs"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin'])
  ));

CREATE POLICY "automation_jobs_admin_select" ON "public"."automation_jobs"
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
    WHERE cm."company_id" = "automation_jobs"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
      AND r."name" = ANY(ARRAY['Owner','Admin'])
  ));

CREATE POLICY "automation_execution_logs_select" ON "public"."automation_execution_logs"
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "public"."company_memberships" cm
    WHERE cm."company_id" = "automation_execution_logs"."company_id"
      AND cm."user_id" = (SELECT NULLIF(COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), ''), (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid)
      AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
  ));
