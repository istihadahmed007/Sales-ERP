-- CreateEnum
CREATE TYPE "CrmPartyType" AS ENUM ('CUSTOMER', 'SUPPLIER', 'BOTH');
CREATE TYPE "CrmPartyKind" AS ENUM ('INDIVIDUAL', 'ORGANIZATION');
CREATE TYPE "CrmPartyStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'BLOCKED');
CREATE TYPE "CrmLeadStatus" AS ENUM ('NEW', 'CONTACTED', 'QUALIFIED', 'CONVERTED', 'LOST');
CREATE TYPE "CrmStageType" AS ENUM ('OPEN', 'QUALIFIED', 'WON', 'LOST');
CREATE TYPE "CrmActivityType" AS ENUM ('NOTE', 'CALL', 'MEETING', 'FOLLOW_UP', 'EMAIL', 'STAGE_CHANGE', 'ASSIGNMENT', 'CONVERSION', 'TASK');
CREATE TYPE "CrmCallDirection" AS ENUM ('INBOUND', 'OUTBOUND');
CREATE TYPE "CrmCallOutcome" AS ENUM ('CONNECTED', 'NO_ANSWER', 'VOICEMAIL', 'BUSY', 'CALLBACK_REQUESTED');
CREATE TYPE "CrmTaskType" AS ENUM ('FOLLOW_UP', 'CALL', 'MEETING', 'TODO');
CREATE TYPE "CrmTaskPriority" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'URGENT');
CREATE TYPE "CrmTaskStatus" AS ENUM ('PENDING', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED');

-- CreateTable
CREATE TABLE "crm_parties" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "branch_id" UUID,
    "code" VARCHAR(32) NOT NULL,
    "party_type" "CrmPartyType" NOT NULL DEFAULT 'CUSTOMER',
    "kind" "CrmPartyKind" NOT NULL DEFAULT 'ORGANIZATION',
    "name" VARCHAR(160) NOT NULL,
    "legal_name" VARCHAR(180),
    "email" VARCHAR(254),
    "normalized_email" VARCHAR(254),
    "phone" VARCHAR(32),
    "normalized_phone" VARCHAR(32),
    "tax_id" VARCHAR(64),
    "website" VARCHAR(255),
    "industry" VARCHAR(80),
    "currency" VARCHAR(3) NOT NULL DEFAULT 'USD',
    "credit_limit" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "payment_terms_days" INTEGER NOT NULL DEFAULT 0,
    "owner_user_id" UUID,
    "status" "CrmPartyStatus" NOT NULL DEFAULT 'ACTIVE',
    "address_line1" VARCHAR(180),
    "city" VARCHAR(80),
    "state_province" VARCHAR(80),
    "postal_code" VARCHAR(24),
    "country_code" VARCHAR(2) NOT NULL DEFAULT 'US',
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "converted_from_lead_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "crm_parties_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "crm_segments" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "key" VARCHAR(64) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "description" VARCHAR(300),
    "color" VARCHAR(24) NOT NULL DEFAULT '#0f766e',
    "is_dynamic" BOOLEAN NOT NULL DEFAULT false,
    "criteria" JSONB NOT NULL DEFAULT '{}',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "crm_segments_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "crm_party_segments" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "party_id" UUID NOT NULL,
    "segment_id" UUID NOT NULL,
    "assigned_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "crm_party_segments_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "crm_lead_sources" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "company_id" UUID,
    "key" VARCHAR(64) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "channel" VARCHAR(48) NOT NULL DEFAULT 'DIRECT',
    "is_system" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "crm_lead_sources_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "crm_lost_reasons" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "company_id" UUID,
    "key" VARCHAR(64) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "description" VARCHAR(300),
    "is_system" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "crm_lost_reasons_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "crm_pipelines" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "company_id" UUID,
    "key" VARCHAR(64) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "vertical" VARCHAR(32) NOT NULL DEFAULT 'GENERAL',
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "crm_pipelines_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "crm_pipeline_stages" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "pipeline_id" UUID NOT NULL,
    "key" VARCHAR(64) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "stage_type" "CrmStageType" NOT NULL DEFAULT 'OPEN',
    "sort_order" INTEGER NOT NULL,
    "probability" INTEGER NOT NULL DEFAULT 10,
    "color" VARCHAR(24) NOT NULL DEFAULT '#334155',
    "wip_limit" INTEGER,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "crm_pipeline_stages_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "crm_import_batches" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "branch_id" UUID,
    "uploaded_by_user_id" UUID NOT NULL,
    "file_name" VARCHAR(180) NOT NULL,
    "duplicate_strategy" VARCHAR(24) NOT NULL DEFAULT 'SKIP',
    "total_rows" INTEGER NOT NULL DEFAULT 0,
    "created_count" INTEGER NOT NULL DEFAULT 0,
    "skipped_count" INTEGER NOT NULL DEFAULT 0,
    "flagged_count" INTEGER NOT NULL DEFAULT 0,
    "error_count" INTEGER NOT NULL DEFAULT 0,
    "errors_json" JSONB NOT NULL DEFAULT '[]',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "crm_import_batches_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "crm_leads" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "branch_id" UUID,
    "code" VARCHAR(32) NOT NULL,
    "title" VARCHAR(160) NOT NULL,
    "full_name" VARCHAR(120) NOT NULL,
    "company_name" VARCHAR(160),
    "email" VARCHAR(254),
    "normalized_email" VARCHAR(254),
    "phone" VARCHAR(32),
    "normalized_phone" VARCHAR(32),
    "source_id" UUID,
    "pipeline_id" UUID NOT NULL,
    "stage_id" UUID NOT NULL,
    "owner_user_id" UUID,
    "assigned_by_user_id" UUID,
    "assigned_at" TIMESTAMPTZ(6),
    "status" "CrmLeadStatus" NOT NULL DEFAULT 'NEW',
    "qualification_score" INTEGER NOT NULL DEFAULT 0,
    "expected_value" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'USD',
    "expected_close_date" TIMESTAMPTZ(6),
    "next_follow_up_at" TIMESTAMPTZ(6),
    "last_contacted_at" TIMESTAMPTZ(6),
    "lost_reason_id" UUID,
    "lost_notes" VARCHAR(500),
    "lost_at" TIMESTAMPTZ(6),
    "converted_party_id" UUID,
    "converted_at" TIMESTAMPTZ(6),
    "converted_by_user_id" UUID,
    "is_duplicate_flagged" BOOLEAN NOT NULL DEFAULT false,
    "duplicate_of_lead_id" UUID,
    "import_batch_id" UUID,
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "custom_fields" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "crm_leads_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "crm_activities" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "branch_id" UUID,
    "lead_id" UUID,
    "party_id" UUID,
    "activity_type" "CrmActivityType" NOT NULL,
    "subject" VARCHAR(180) NOT NULL,
    "body" TEXT,
    "direction" "CrmCallDirection",
    "call_outcome" "CrmCallOutcome",
    "duration_minutes" INTEGER,
    "meeting_location" VARCHAR(180),
    "meeting_link" VARCHAR(512),
    "attendees" JSONB NOT NULL DEFAULT '[]',
    "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_user_id" UUID NOT NULL,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "crm_activities_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "crm_tasks" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "branch_id" UUID,
    "lead_id" UUID,
    "party_id" UUID,
    "title" VARCHAR(160) NOT NULL,
    "description" VARCHAR(2000),
    "task_type" "CrmTaskType" NOT NULL DEFAULT 'FOLLOW_UP',
    "priority" "CrmTaskPriority" NOT NULL DEFAULT 'MEDIUM',
    "status" "CrmTaskStatus" NOT NULL DEFAULT 'PENDING',
    "due_at" TIMESTAMPTZ(6) NOT NULL,
    "reminder_at" TIMESTAMPTZ(6),
    "completed_at" TIMESTAMPTZ(6),
    "assigned_to_user_id" UUID NOT NULL,
    "created_by_user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "crm_tasks_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "crm_notes" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "lead_id" UUID,
    "party_id" UUID,
    "content" TEXT NOT NULL,
    "is_pinned" BOOLEAN NOT NULL DEFAULT false,
    "author_user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "crm_notes_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "crm_attachments" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "lead_id" UUID,
    "party_id" UUID,
    "file_name" VARCHAR(240) NOT NULL,
    "mime_type" VARCHAR(120) NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "checksum_sha256" VARCHAR(64) NOT NULL,
    "content_bytes" BYTEA NOT NULL,
    "uploaded_by_user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "crm_attachments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "crm_parties_company_id_code_key" ON "crm_parties"("company_id", "code");
CREATE UNIQUE INDEX "crm_parties_tenant_id_id_key" ON "crm_parties"("tenant_id", "id");
CREATE UNIQUE INDEX "crm_parties_company_id_id_key" ON "crm_parties"("company_id", "id");
CREATE INDEX "crm_parties_tenant_id_company_id_party_type_status_idx" ON "crm_parties"("tenant_id", "company_id", "party_type", "status");
CREATE INDEX "crm_parties_tenant_id_company_id_normalized_email_idx" ON "crm_parties"("tenant_id", "company_id", "normalized_email");
CREATE INDEX "crm_parties_tenant_id_company_id_normalized_phone_idx" ON "crm_parties"("tenant_id", "company_id", "normalized_phone");
CREATE INDEX "crm_parties_tenant_id_owner_user_id_idx" ON "crm_parties"("tenant_id", "owner_user_id");
CREATE INDEX "crm_parties_deleted_at_idx" ON "crm_parties"("deleted_at");

CREATE UNIQUE INDEX "crm_segments_company_id_key_key" ON "crm_segments"("company_id", "key");
CREATE UNIQUE INDEX "crm_segments_tenant_id_id_key" ON "crm_segments"("tenant_id", "id");
CREATE UNIQUE INDEX "crm_segments_company_id_id_key" ON "crm_segments"("company_id", "id");
CREATE INDEX "crm_segments_tenant_id_company_id_is_active_idx" ON "crm_segments"("tenant_id", "company_id", "is_active");

CREATE UNIQUE INDEX "crm_party_segments_party_id_segment_id_key" ON "crm_party_segments"("party_id", "segment_id");
CREATE INDEX "crm_party_segments_tenant_id_segment_id_idx" ON "crm_party_segments"("tenant_id", "segment_id");

CREATE UNIQUE INDEX "crm_lead_sources_tenant_id_key_key" ON "crm_lead_sources"("tenant_id", "key");
CREATE UNIQUE INDEX "crm_lead_sources_tenant_id_id_key" ON "crm_lead_sources"("tenant_id", "id");
CREATE INDEX "crm_lead_sources_tenant_id_company_id_is_active_idx" ON "crm_lead_sources"("tenant_id", "company_id", "is_active");

CREATE UNIQUE INDEX "crm_lost_reasons_tenant_id_key_key" ON "crm_lost_reasons"("tenant_id", "key");
CREATE UNIQUE INDEX "crm_lost_reasons_tenant_id_id_key" ON "crm_lost_reasons"("tenant_id", "id");
CREATE INDEX "crm_lost_reasons_tenant_id_company_id_is_active_idx" ON "crm_lost_reasons"("tenant_id", "company_id", "is_active");

CREATE UNIQUE INDEX "crm_pipelines_tenant_id_key_key" ON "crm_pipelines"("tenant_id", "key");
CREATE UNIQUE INDEX "crm_pipelines_tenant_id_id_key" ON "crm_pipelines"("tenant_id", "id");
CREATE INDEX "crm_pipelines_tenant_id_company_id_is_default_idx" ON "crm_pipelines"("tenant_id", "company_id", "is_default");

CREATE UNIQUE INDEX "crm_pipeline_stages_pipeline_id_key_key" ON "crm_pipeline_stages"("pipeline_id", "key");
CREATE UNIQUE INDEX "crm_pipeline_stages_tenant_id_id_key" ON "crm_pipeline_stages"("tenant_id", "id");
CREATE INDEX "crm_pipeline_stages_pipeline_id_sort_order_idx" ON "crm_pipeline_stages"("pipeline_id", "sort_order");

CREATE INDEX "crm_import_batches_tenant_id_company_id_created_at_idx" ON "crm_import_batches"("tenant_id", "company_id", "created_at");

CREATE UNIQUE INDEX "crm_leads_company_id_code_key" ON "crm_leads"("company_id", "code");
CREATE UNIQUE INDEX "crm_leads_tenant_id_id_key" ON "crm_leads"("tenant_id", "id");
CREATE UNIQUE INDEX "crm_leads_company_id_id_key" ON "crm_leads"("company_id", "id");
CREATE INDEX "crm_leads_tenant_id_company_id_status_idx" ON "crm_leads"("tenant_id", "company_id", "status");
CREATE INDEX "crm_leads_tenant_id_pipeline_id_stage_id_idx" ON "crm_leads"("tenant_id", "pipeline_id", "stage_id");
CREATE INDEX "crm_leads_tenant_id_owner_user_id_idx" ON "crm_leads"("tenant_id", "owner_user_id");
CREATE INDEX "crm_leads_tenant_id_company_id_normalized_email_idx" ON "crm_leads"("tenant_id", "company_id", "normalized_email");
CREATE INDEX "crm_leads_tenant_id_company_id_normalized_phone_idx" ON "crm_leads"("tenant_id", "company_id", "normalized_phone");
CREATE INDEX "crm_leads_deleted_at_idx" ON "crm_leads"("deleted_at");

CREATE INDEX "crm_activities_tenant_id_company_id_lead_id_occurred_at_idx" ON "crm_activities"("tenant_id", "company_id", "lead_id", "occurred_at");
CREATE INDEX "crm_activities_tenant_id_company_id_party_id_occurred_at_idx" ON "crm_activities"("tenant_id", "company_id", "party_id", "occurred_at");
CREATE INDEX "crm_activities_tenant_id_activity_type_occurred_at_idx" ON "crm_activities"("tenant_id", "activity_type", "occurred_at");

CREATE INDEX "crm_tasks_tenant_id_company_id_status_due_at_idx" ON "crm_tasks"("tenant_id", "company_id", "status", "due_at");
CREATE INDEX "crm_tasks_tenant_id_assigned_to_user_id_status_due_at_idx" ON "crm_tasks"("tenant_id", "assigned_to_user_id", "status", "due_at");
CREATE INDEX "crm_tasks_tenant_id_lead_id_status_idx" ON "crm_tasks"("tenant_id", "lead_id", "status");

CREATE INDEX "crm_notes_tenant_id_company_id_lead_id_idx" ON "crm_notes"("tenant_id", "company_id", "lead_id");
CREATE INDEX "crm_notes_tenant_id_company_id_party_id_idx" ON "crm_notes"("tenant_id", "company_id", "party_id");

CREATE INDEX "crm_attachments_tenant_id_company_id_lead_id_idx" ON "crm_attachments"("tenant_id", "company_id", "lead_id");
CREATE INDEX "crm_attachments_tenant_id_company_id_party_id_idx" ON "crm_attachments"("tenant_id", "company_id", "party_id");

-- AddForeignKey
ALTER TABLE "crm_parties" ADD CONSTRAINT "crm_parties_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "crm_parties" ADD CONSTRAINT "crm_parties_tenant_id_company_id_fkey" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "crm_parties" ADD CONSTRAINT "crm_parties_company_id_branch_id_fkey" FOREIGN KEY ("company_id", "branch_id") REFERENCES "branches"("company_id", "id") ON DELETE NO ACTION ON UPDATE CASCADE;
ALTER TABLE "crm_parties" ADD CONSTRAINT "crm_parties_owner_user_id_fkey" FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

ALTER TABLE "crm_segments" ADD CONSTRAINT "crm_segments_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "crm_segments" ADD CONSTRAINT "crm_segments_tenant_id_company_id_fkey" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "crm_party_segments" ADD CONSTRAINT "crm_party_segments_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "crm_party_segments" ADD CONSTRAINT "crm_party_segments_tenant_id_party_id_fkey" FOREIGN KEY ("tenant_id", "party_id") REFERENCES "crm_parties"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "crm_party_segments" ADD CONSTRAINT "crm_party_segments_tenant_id_segment_id_fkey" FOREIGN KEY ("tenant_id", "segment_id") REFERENCES "crm_segments"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "crm_lead_sources" ADD CONSTRAINT "crm_lead_sources_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "crm_lead_sources" ADD CONSTRAINT "crm_lead_sources_tenant_id_company_id_fkey" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "crm_lost_reasons" ADD CONSTRAINT "crm_lost_reasons_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "crm_lost_reasons" ADD CONSTRAINT "crm_lost_reasons_tenant_id_company_id_fkey" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "crm_pipelines" ADD CONSTRAINT "crm_pipelines_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "crm_pipelines" ADD CONSTRAINT "crm_pipelines_tenant_id_company_id_fkey" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "crm_pipeline_stages" ADD CONSTRAINT "crm_pipeline_stages_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "crm_pipeline_stages" ADD CONSTRAINT "crm_pipeline_stages_tenant_id_pipeline_id_fkey" FOREIGN KEY ("tenant_id", "pipeline_id") REFERENCES "crm_pipelines"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "crm_import_batches" ADD CONSTRAINT "crm_import_batches_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "crm_import_batches" ADD CONSTRAINT "crm_import_batches_tenant_id_company_id_fkey" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "crm_import_batches" ADD CONSTRAINT "crm_import_batches_company_id_branch_id_fkey" FOREIGN KEY ("company_id", "branch_id") REFERENCES "branches"("company_id", "id") ON DELETE NO ACTION ON UPDATE CASCADE;
ALTER TABLE "crm_import_batches" ADD CONSTRAINT "crm_import_batches_uploaded_by_user_id_fkey" FOREIGN KEY ("uploaded_by_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "crm_leads" ADD CONSTRAINT "crm_leads_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "crm_leads" ADD CONSTRAINT "crm_leads_tenant_id_company_id_fkey" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "crm_leads" ADD CONSTRAINT "crm_leads_company_id_branch_id_fkey" FOREIGN KEY ("company_id", "branch_id") REFERENCES "branches"("company_id", "id") ON DELETE NO ACTION ON UPDATE CASCADE;
ALTER TABLE "crm_leads" ADD CONSTRAINT "crm_leads_tenant_id_source_id_fkey" FOREIGN KEY ("tenant_id", "source_id") REFERENCES "crm_lead_sources"("tenant_id", "id") ON DELETE NO ACTION ON UPDATE CASCADE;
ALTER TABLE "crm_leads" ADD CONSTRAINT "crm_leads_tenant_id_pipeline_id_fkey" FOREIGN KEY ("tenant_id", "pipeline_id") REFERENCES "crm_pipelines"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "crm_leads" ADD CONSTRAINT "crm_leads_tenant_id_stage_id_fkey" FOREIGN KEY ("tenant_id", "stage_id") REFERENCES "crm_pipeline_stages"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "crm_leads" ADD CONSTRAINT "crm_leads_owner_user_id_fkey" FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE CASCADE;
ALTER TABLE "crm_leads" ADD CONSTRAINT "crm_leads_assigned_by_user_id_fkey" FOREIGN KEY ("assigned_by_user_id") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE CASCADE;
ALTER TABLE "crm_leads" ADD CONSTRAINT "crm_leads_tenant_id_lost_reason_id_fkey" FOREIGN KEY ("tenant_id", "lost_reason_id") REFERENCES "crm_lost_reasons"("tenant_id", "id") ON DELETE NO ACTION ON UPDATE CASCADE;
ALTER TABLE "crm_leads" ADD CONSTRAINT "crm_leads_company_id_converted_party_id_fkey" FOREIGN KEY ("company_id", "converted_party_id") REFERENCES "crm_parties"("company_id", "id") ON DELETE NO ACTION ON UPDATE CASCADE;
ALTER TABLE "crm_leads" ADD CONSTRAINT "crm_leads_converted_by_user_id_fkey" FOREIGN KEY ("converted_by_user_id") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE CASCADE;
ALTER TABLE "crm_leads" ADD CONSTRAINT "crm_leads_import_batch_id_fkey" FOREIGN KEY ("import_batch_id") REFERENCES "crm_import_batches"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

ALTER TABLE "crm_activities" ADD CONSTRAINT "crm_activities_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "crm_activities" ADD CONSTRAINT "crm_activities_tenant_id_company_id_fkey" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "crm_activities" ADD CONSTRAINT "crm_activities_company_id_branch_id_fkey" FOREIGN KEY ("company_id", "branch_id") REFERENCES "branches"("company_id", "id") ON DELETE NO ACTION ON UPDATE CASCADE;
ALTER TABLE "crm_activities" ADD CONSTRAINT "crm_activities_company_id_lead_id_fkey" FOREIGN KEY ("company_id", "lead_id") REFERENCES "crm_leads"("company_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "crm_activities" ADD CONSTRAINT "crm_activities_company_id_party_id_fkey" FOREIGN KEY ("company_id", "party_id") REFERENCES "crm_parties"("company_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "crm_activities" ADD CONSTRAINT "crm_activities_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "crm_tasks" ADD CONSTRAINT "crm_tasks_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "crm_tasks" ADD CONSTRAINT "crm_tasks_tenant_id_company_id_fkey" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "crm_tasks" ADD CONSTRAINT "crm_tasks_company_id_branch_id_fkey" FOREIGN KEY ("company_id", "branch_id") REFERENCES "branches"("company_id", "id") ON DELETE NO ACTION ON UPDATE CASCADE;
ALTER TABLE "crm_tasks" ADD CONSTRAINT "crm_tasks_company_id_lead_id_fkey" FOREIGN KEY ("company_id", "lead_id") REFERENCES "crm_leads"("company_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "crm_tasks" ADD CONSTRAINT "crm_tasks_company_id_party_id_fkey" FOREIGN KEY ("company_id", "party_id") REFERENCES "crm_parties"("company_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "crm_tasks" ADD CONSTRAINT "crm_tasks_assigned_to_user_id_fkey" FOREIGN KEY ("assigned_to_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "crm_tasks" ADD CONSTRAINT "crm_tasks_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "crm_notes" ADD CONSTRAINT "crm_notes_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "crm_notes" ADD CONSTRAINT "crm_notes_tenant_id_company_id_fkey" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "crm_notes" ADD CONSTRAINT "crm_notes_company_id_lead_id_fkey" FOREIGN KEY ("company_id", "lead_id") REFERENCES "crm_leads"("company_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "crm_notes" ADD CONSTRAINT "crm_notes_company_id_party_id_fkey" FOREIGN KEY ("company_id", "party_id") REFERENCES "crm_parties"("company_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "crm_notes" ADD CONSTRAINT "crm_notes_author_user_id_fkey" FOREIGN KEY ("author_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "crm_attachments" ADD CONSTRAINT "crm_attachments_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "crm_attachments" ADD CONSTRAINT "crm_attachments_tenant_id_company_id_fkey" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "crm_attachments" ADD CONSTRAINT "crm_attachments_company_id_lead_id_fkey" FOREIGN KEY ("company_id", "lead_id") REFERENCES "crm_leads"("company_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "crm_attachments" ADD CONSTRAINT "crm_attachments_company_id_party_id_fkey" FOREIGN KEY ("company_id", "party_id") REFERENCES "crm_parties"("company_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "crm_attachments" ADD CONSTRAINT "crm_attachments_uploaded_by_user_id_fkey" FOREIGN KEY ("uploaded_by_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Grant CRM tables to runtime role & enforce PostgreSQL Row-Level Security
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO salesflow_app;

ALTER TABLE "crm_parties" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "crm_parties" FORCE ROW LEVEL SECURITY;

ALTER TABLE "crm_segments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "crm_segments" FORCE ROW LEVEL SECURITY;

ALTER TABLE "crm_party_segments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "crm_party_segments" FORCE ROW LEVEL SECURITY;

ALTER TABLE "crm_lead_sources" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "crm_lead_sources" FORCE ROW LEVEL SECURITY;

ALTER TABLE "crm_lost_reasons" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "crm_lost_reasons" FORCE ROW LEVEL SECURITY;

ALTER TABLE "crm_pipelines" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "crm_pipelines" FORCE ROW LEVEL SECURITY;

ALTER TABLE "crm_pipeline_stages" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "crm_pipeline_stages" FORCE ROW LEVEL SECURITY;

ALTER TABLE "crm_import_batches" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "crm_import_batches" FORCE ROW LEVEL SECURITY;

ALTER TABLE "crm_leads" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "crm_leads" FORCE ROW LEVEL SECURITY;

ALTER TABLE "crm_activities" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "crm_activities" FORCE ROW LEVEL SECURITY;

ALTER TABLE "crm_tasks" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "crm_tasks" FORCE ROW LEVEL SECURITY;

ALTER TABLE "crm_notes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "crm_notes" FORCE ROW LEVEL SECURITY;

ALTER TABLE "crm_attachments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "crm_attachments" FORCE ROW LEVEL SECURITY;

-- Company-pinned RLS policies for company-owned CRM records
CREATE POLICY "crm_parties_isolation_policy" ON "crm_parties"
  FOR ALL TO salesflow_app
  USING (
    "app_current_setting"('app.rls_bypass') = 'on'
    OR (
      "tenant_id"::text = "app_current_setting"('app.current_tenant_id')
      AND ("app_current_setting"('app.current_company_id') IS NULL OR "company_id"::text = "app_current_setting"('app.current_company_id'))
      AND ("app_current_setting"('app.current_branch_id') IS NULL OR "branch_id" IS NULL OR "branch_id"::text = "app_current_setting"('app.current_branch_id'))
    )
  )
  WITH CHECK (
    "app_current_setting"('app.rls_bypass') = 'on'
    OR (
      "tenant_id"::text = "app_current_setting"('app.current_tenant_id')
      AND ("app_current_setting"('app.current_company_id') IS NULL OR "company_id"::text = "app_current_setting"('app.current_company_id'))
    )
  );

CREATE POLICY "crm_segments_isolation_policy" ON "crm_segments"
  FOR ALL TO salesflow_app
  USING (
    "app_current_setting"('app.rls_bypass') = 'on'
    OR ("tenant_id"::text = "app_current_setting"('app.current_tenant_id') AND ("app_current_setting"('app.current_company_id') IS NULL OR "company_id"::text = "app_current_setting"('app.current_company_id')))
  )
  WITH CHECK (
    "app_current_setting"('app.rls_bypass') = 'on'
    OR ("tenant_id"::text = "app_current_setting"('app.current_tenant_id') AND ("app_current_setting"('app.current_company_id') IS NULL OR "company_id"::text = "app_current_setting"('app.current_company_id')))
  );

CREATE POLICY "crm_party_segments_isolation_policy" ON "crm_party_segments"
  FOR ALL TO salesflow_app
  USING ("app_current_setting"('app.rls_bypass') = 'on' OR "tenant_id"::text = "app_current_setting"('app.current_tenant_id'))
  WITH CHECK ("app_current_setting"('app.rls_bypass') = 'on' OR "tenant_id"::text = "app_current_setting"('app.current_tenant_id'));

CREATE POLICY "crm_lead_sources_isolation_policy" ON "crm_lead_sources"
  FOR ALL TO salesflow_app
  USING ("app_current_setting"('app.rls_bypass') = 'on' OR "tenant_id"::text = "app_current_setting"('app.current_tenant_id'))
  WITH CHECK ("app_current_setting"('app.rls_bypass') = 'on' OR "tenant_id"::text = "app_current_setting"('app.current_tenant_id'));

CREATE POLICY "crm_lost_reasons_isolation_policy" ON "crm_lost_reasons"
  FOR ALL TO salesflow_app
  USING ("app_current_setting"('app.rls_bypass') = 'on' OR "tenant_id"::text = "app_current_setting"('app.current_tenant_id'))
  WITH CHECK ("app_current_setting"('app.rls_bypass') = 'on' OR "tenant_id"::text = "app_current_setting"('app.current_tenant_id'));

CREATE POLICY "crm_pipelines_isolation_policy" ON "crm_pipelines"
  FOR ALL TO salesflow_app
  USING ("app_current_setting"('app.rls_bypass') = 'on' OR "tenant_id"::text = "app_current_setting"('app.current_tenant_id'))
  WITH CHECK ("app_current_setting"('app.rls_bypass') = 'on' OR "tenant_id"::text = "app_current_setting"('app.current_tenant_id'));

CREATE POLICY "crm_pipeline_stages_isolation_policy" ON "crm_pipeline_stages"
  FOR ALL TO salesflow_app
  USING ("app_current_setting"('app.rls_bypass') = 'on' OR "tenant_id"::text = "app_current_setting"('app.current_tenant_id'))
  WITH CHECK ("app_current_setting"('app.rls_bypass') = 'on' OR "tenant_id"::text = "app_current_setting"('app.current_tenant_id'));

CREATE POLICY "crm_import_batches_isolation_policy" ON "crm_import_batches"
  FOR ALL TO salesflow_app
  USING (
    "app_current_setting"('app.rls_bypass') = 'on'
    OR ("tenant_id"::text = "app_current_setting"('app.current_tenant_id') AND ("app_current_setting"('app.current_company_id') IS NULL OR "company_id"::text = "app_current_setting"('app.current_company_id')))
  )
  WITH CHECK (
    "app_current_setting"('app.rls_bypass') = 'on'
    OR ("tenant_id"::text = "app_current_setting"('app.current_tenant_id') AND ("app_current_setting"('app.current_company_id') IS NULL OR "company_id"::text = "app_current_setting"('app.current_company_id')))
  );

CREATE POLICY "crm_leads_isolation_policy" ON "crm_leads"
  FOR ALL TO salesflow_app
  USING (
    "app_current_setting"('app.rls_bypass') = 'on'
    OR (
      "tenant_id"::text = "app_current_setting"('app.current_tenant_id')
      AND ("app_current_setting"('app.current_company_id') IS NULL OR "company_id"::text = "app_current_setting"('app.current_company_id'))
      AND ("app_current_setting"('app.current_branch_id') IS NULL OR "branch_id" IS NULL OR "branch_id"::text = "app_current_setting"('app.current_branch_id'))
    )
  )
  WITH CHECK (
    "app_current_setting"('app.rls_bypass') = 'on'
    OR (
      "tenant_id"::text = "app_current_setting"('app.current_tenant_id')
      AND ("app_current_setting"('app.current_company_id') IS NULL OR "company_id"::text = "app_current_setting"('app.current_company_id'))
    )
  );

CREATE POLICY "crm_activities_isolation_policy" ON "crm_activities"
  FOR ALL TO salesflow_app
  USING (
    "app_current_setting"('app.rls_bypass') = 'on'
    OR ("tenant_id"::text = "app_current_setting"('app.current_tenant_id') AND ("app_current_setting"('app.current_company_id') IS NULL OR "company_id"::text = "app_current_setting"('app.current_company_id')))
  )
  WITH CHECK (
    "app_current_setting"('app.rls_bypass') = 'on'
    OR ("tenant_id"::text = "app_current_setting"('app.current_tenant_id') AND ("app_current_setting"('app.current_company_id') IS NULL OR "company_id"::text = "app_current_setting"('app.current_company_id')))
  );

CREATE POLICY "crm_tasks_isolation_policy" ON "crm_tasks"
  FOR ALL TO salesflow_app
  USING (
    "app_current_setting"('app.rls_bypass') = 'on'
    OR ("tenant_id"::text = "app_current_setting"('app.current_tenant_id') AND ("app_current_setting"('app.current_company_id') IS NULL OR "company_id"::text = "app_current_setting"('app.current_company_id')))
  )
  WITH CHECK (
    "app_current_setting"('app.rls_bypass') = 'on'
    OR ("tenant_id"::text = "app_current_setting"('app.current_tenant_id') AND ("app_current_setting"('app.current_company_id') IS NULL OR "company_id"::text = "app_current_setting"('app.current_company_id')))
  );

CREATE POLICY "crm_notes_isolation_policy" ON "crm_notes"
  FOR ALL TO salesflow_app
  USING (
    "app_current_setting"('app.rls_bypass') = 'on'
    OR ("tenant_id"::text = "app_current_setting"('app.current_tenant_id') AND ("app_current_setting"('app.current_company_id') IS NULL OR "company_id"::text = "app_current_setting"('app.current_company_id')))
  )
  WITH CHECK (
    "app_current_setting"('app.rls_bypass') = 'on'
    OR ("tenant_id"::text = "app_current_setting"('app.current_tenant_id') AND ("app_current_setting"('app.current_company_id') IS NULL OR "company_id"::text = "app_current_setting"('app.current_company_id')))
  );

CREATE POLICY "crm_attachments_isolation_policy" ON "crm_attachments"
  FOR ALL TO salesflow_app
  USING (
    "app_current_setting"('app.rls_bypass') = 'on'
    OR ("tenant_id"::text = "app_current_setting"('app.current_tenant_id') AND ("app_current_setting"('app.current_company_id') IS NULL OR "company_id"::text = "app_current_setting"('app.current_company_id')))
  )
  WITH CHECK (
    "app_current_setting"('app.rls_bypass') = 'on'
    OR ("tenant_id"::text = "app_current_setting"('app.current_tenant_id') AND ("app_current_setting"('app.current_company_id') IS NULL OR "company_id"::text = "app_current_setting"('app.current_company_id')))
  );
