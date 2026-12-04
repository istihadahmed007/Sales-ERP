-- Reusable Business Workflow Automation Engine, Templates, Approvals & Multi-Channel Messaging

CREATE TYPE "NotificationChannel" AS ENUM ('EMAIL', 'WHATSAPP', 'IN_APP', 'WEBHOOK');
CREATE TYPE "WhatsAppApprovalStatus" AS ENUM ('NOT_APPLICABLE', 'DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED');
CREATE TYPE "WorkflowTriggerType" AS ENUM ('EVENT', 'SCHEDULED', 'MANUAL');
CREATE TYPE "WorkflowStatus" AS ENUM ('DRAFT', 'ACTIVE', 'DISABLED', 'ARCHIVED');
CREATE TYPE "WorkflowExecutionStatus" AS ENUM ('PENDING', 'RUNNING', 'WAITING_DELAY', 'WAITING_APPROVAL', 'COMPLETED', 'PARTIALLY_FAILED', 'FAILED', 'CANCELLED');
CREATE TYPE "WorkflowNodeType" AS ENUM ('TRIGGER', 'CONDITION', 'DELAY', 'APPROVAL', 'ACTION');
CREATE TYPE "WorkflowStepStatus" AS ENUM ('PENDING', 'SCHEDULED', 'WAITING_APPROVAL', 'RUNNING', 'COMPLETED', 'SKIPPED', 'FAILED', 'BLOCKED', 'CANCELLED');
CREATE TYPE "WorkflowApprovalStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'EXPIRED', 'CANCELLED');
CREATE TYPE "DeliveryLogStatus" AS ENUM ('QUEUED', 'SENT', 'SIMULATED', 'BLOCKED', 'FAILED');

CREATE TABLE "notification_templates" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID,
  "key" VARCHAR(80) NOT NULL,
  "name" VARCHAR(140) NOT NULL,
  "description" VARCHAR(400),
  "channel" "NotificationChannel" NOT NULL,
  "subject_template" VARCHAR(240),
  "body_template" TEXT NOT NULL,
  "html_template" TEXT,
  "variables_schema" JSONB NOT NULL DEFAULT '{}',
  "whatsapp_approval_status" "WhatsAppApprovalStatus" NOT NULL DEFAULT 'NOT_APPLICABLE',
  "whatsapp_template_id" VARCHAR(120),
  "whatsapp_language" VARCHAR(16),
  "whatsapp_category" VARCHAR(40),
  "approved_by_user_id" UUID,
  "approved_at" TIMESTAMPTZ(6),
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_by_user_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "notification_templates_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "notification_templates_key_uniq" UNIQUE ("tenant_id", "key"),
  CONSTRAINT "notification_templates_tenant_id_uniq" UNIQUE ("tenant_id", "id"),
  CONSTRAINT "notification_templates_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "notification_templates_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "notification_templates_creator_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE CASCADE,
  CONSTRAINT "notification_templates_approver_fk" FOREIGN KEY ("approved_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL
);
CREATE INDEX "notification_templates_lookup_idx" ON "notification_templates"("tenant_id", "channel", "is_active");

CREATE TABLE "webhook_endpoints" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID,
  "key" VARCHAR(80) NOT NULL,
  "name" VARCHAR(140) NOT NULL,
  "url" VARCHAR(500) NOT NULL,
  "http_method" VARCHAR(10) NOT NULL DEFAULT 'POST',
  "signing_secret" VARCHAR(160) NOT NULL,
  "headers" JSONB NOT NULL DEFAULT '{}',
  "timeout_ms" INTEGER NOT NULL DEFAULT 5000,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_by_user_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "webhook_endpoints_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "webhook_endpoints_key_uniq" UNIQUE ("tenant_id", "key"),
  CONSTRAINT "webhook_endpoints_tenant_id_uniq" UNIQUE ("tenant_id", "id"),
  CONSTRAINT "webhook_endpoints_timeout_chk" CHECK ("timeout_ms" >= 500 AND "timeout_ms" <= 30000),
  CONSTRAINT "webhook_endpoints_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "webhook_endpoints_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "webhook_endpoints_creator_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE CASCADE
);
CREATE INDEX "webhook_endpoints_lookup_idx" ON "webhook_endpoints"("tenant_id", "is_active");

CREATE TABLE "workflow_definitions" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID,
  "branch_id" UUID,
  "key" VARCHAR(80) NOT NULL,
  "name" VARCHAR(140) NOT NULL,
  "description" VARCHAR(500),
  "trigger_type" "WorkflowTriggerType" NOT NULL,
  "event_name" VARCHAR(120),
  "schedule_cron" VARCHAR(100),
  "schedule_interval_minutes" INTEGER,
  "next_run_at" TIMESTAMPTZ(6),
  "last_scheduled_run_at" TIMESTAMPTZ(6),
  "timezone" VARCHAR(64) NOT NULL DEFAULT 'UTC',
  "status" "WorkflowStatus" NOT NULL DEFAULT 'DRAFT',
  "test_mode_enabled" BOOLEAN NOT NULL DEFAULT false,
  "version" INTEGER NOT NULL DEFAULT 1,
  "graph_definition" JSONB NOT NULL,
  "default_max_retries" INTEGER NOT NULL DEFAULT 3,
  "default_backoff_seconds" INTEGER NOT NULL DEFAULT 30,
  "created_by_user_id" UUID NOT NULL,
  "updated_by_user_id" UUID,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "workflow_definitions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "workflow_definitions_key_uniq" UNIQUE ("tenant_id", "key"),
  CONSTRAINT "workflow_definitions_tenant_id_uniq" UNIQUE ("tenant_id", "id"),
  CONSTRAINT "workflow_definitions_retry_chk" CHECK ("default_max_retries" >= 0 AND "default_backoff_seconds" >= 1),
  CONSTRAINT "workflow_definitions_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "workflow_definitions_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "workflow_definitions_branch_fk" FOREIGN KEY ("company_id", "branch_id") REFERENCES "branches"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "workflow_definitions_creator_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE CASCADE,
  CONSTRAINT "workflow_definitions_updater_fk" FOREIGN KEY ("updated_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL
);
CREATE INDEX "workflow_definitions_trigger_idx" ON "workflow_definitions"("tenant_id", "status", "trigger_type", "event_name");
CREATE INDEX "workflow_definitions_schedule_idx" ON "workflow_definitions"("status", "trigger_type", "next_run_at");

CREATE TABLE "workflow_executions" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID,
  "branch_id" UUID,
  "workflow_id" UUID NOT NULL,
  "workflow_version" INTEGER NOT NULL DEFAULT 1,
  "execution_number" VARCHAR(48) NOT NULL,
  "trigger_type" "WorkflowTriggerType" NOT NULL,
  "event_name" VARCHAR(120),
  "domain_event_id" UUID,
  "idempotency_key" VARCHAR(180) NOT NULL,
  "status" "WorkflowExecutionStatus" NOT NULL DEFAULT 'PENDING',
  "is_test_run" BOOLEAN NOT NULL DEFAULT false,
  "simulate_only" BOOLEAN NOT NULL DEFAULT false,
  "triggered_by_user_id" UUID,
  "trigger_payload" JSONB NOT NULL DEFAULT '{}',
  "context_snapshot" JSONB NOT NULL DEFAULT '{}',
  "current_node_id" VARCHAR(80),
  "started_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "completed_at" TIMESTAMPTZ(6),
  "duration_ms" INTEGER,
  "error_message" VARCHAR(600),
  "retry_count" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "workflow_executions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "workflow_executions_idem_uniq" UNIQUE ("tenant_id", "workflow_id", "idempotency_key"),
  CONSTRAINT "workflow_executions_num_uniq" UNIQUE ("tenant_id", "execution_number"),
  CONSTRAINT "workflow_executions_tenant_id_uniq" UNIQUE ("tenant_id", "id"),
  CONSTRAINT "workflow_executions_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "workflow_executions_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "workflow_executions_branch_fk" FOREIGN KEY ("company_id", "branch_id") REFERENCES "branches"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "workflow_executions_wf_fk" FOREIGN KEY ("tenant_id", "workflow_id") REFERENCES "workflow_definitions"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "workflow_executions_user_fk" FOREIGN KEY ("triggered_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL
);
CREATE INDEX "workflow_executions_status_idx" ON "workflow_executions"("tenant_id", "workflow_id", "status", "created_at");

CREATE TABLE "workflow_step_executions" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID,
  "workflow_id" UUID NOT NULL,
  "execution_id" UUID NOT NULL,
  "node_id" VARCHAR(80) NOT NULL,
  "node_type" "WorkflowNodeType" NOT NULL,
  "action_type" VARCHAR(64),
  "sequence_number" INTEGER NOT NULL,
  "idempotency_key" VARCHAR(180) NOT NULL,
  "status" "WorkflowStepStatus" NOT NULL DEFAULT 'PENDING',
  "attempt_number" INTEGER NOT NULL DEFAULT 1,
  "max_retries" INTEGER NOT NULL DEFAULT 3,
  "backoff_seconds" INTEGER NOT NULL DEFAULT 30,
  "scheduled_for" TIMESTAMPTZ(6),
  "next_retry_at" TIMESTAMPTZ(6),
  "started_at" TIMESTAMPTZ(6),
  "completed_at" TIMESTAMPTZ(6),
  "input_snapshot" JSONB NOT NULL DEFAULT '{}',
  "output_snapshot" JSONB NOT NULL DEFAULT '{}',
  "error_code" VARCHAR(80),
  "error_message" VARCHAR(600),
  "is_sensitive" BOOLEAN NOT NULL DEFAULT false,
  "required_permission" VARCHAR(80),
  "approved_by_user_id" UUID,
  "approved_at" TIMESTAMPTZ(6),
  "approval_note" VARCHAR(400),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "workflow_step_executions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "workflow_step_executions_attempt_uniq" UNIQUE ("execution_id", "node_id", "attempt_number"),
  CONSTRAINT "workflow_step_executions_tenant_id_uniq" UNIQUE ("tenant_id", "id"),
  CONSTRAINT "workflow_step_executions_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "workflow_step_executions_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "workflow_step_executions_wf_fk" FOREIGN KEY ("tenant_id", "workflow_id") REFERENCES "workflow_definitions"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "workflow_step_executions_exec_fk" FOREIGN KEY ("tenant_id", "execution_id") REFERENCES "workflow_executions"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "workflow_step_executions_app_fk" FOREIGN KEY ("approved_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL
);
CREATE INDEX "workflow_step_executions_sched_idx" ON "workflow_step_executions"("status", "scheduled_for");
CREATE INDEX "workflow_step_executions_retry_idx" ON "workflow_step_executions"("status", "next_retry_at");
CREATE INDEX "workflow_step_executions_exec_idx" ON "workflow_step_executions"("tenant_id", "execution_id", "sequence_number");

CREATE TABLE "workflow_approval_requests" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID,
  "branch_id" UUID,
  "workflow_id" UUID NOT NULL,
  "execution_id" UUID NOT NULL,
  "step_execution_id" UUID NOT NULL,
  "node_id" VARCHAR(80) NOT NULL,
  "target_action_type" VARCHAR(64) NOT NULL,
  "required_permission" VARCHAR(80) NOT NULL,
  "title" VARCHAR(180) NOT NULL,
  "summary" VARCHAR(600) NOT NULL,
  "payload_preview" JSONB NOT NULL DEFAULT '{}',
  "status" "WorkflowApprovalStatus" NOT NULL DEFAULT 'PENDING',
  "requested_by_user_id" UUID,
  "decided_by_user_id" UUID,
  "decided_at" TIMESTAMPTZ(6),
  "decision_reason" VARCHAR(400),
  "expires_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "workflow_approval_requests_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "workflow_approval_requests_step_uniq" UNIQUE ("step_execution_id"),
  CONSTRAINT "workflow_approval_requests_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "workflow_approval_requests_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "workflow_approval_requests_branch_fk" FOREIGN KEY ("company_id", "branch_id") REFERENCES "branches"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "workflow_approval_requests_wf_fk" FOREIGN KEY ("tenant_id", "workflow_id") REFERENCES "workflow_definitions"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "workflow_approval_requests_exec_fk" FOREIGN KEY ("tenant_id", "execution_id") REFERENCES "workflow_executions"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "workflow_approval_requests_step_fk" FOREIGN KEY ("tenant_id", "step_execution_id") REFERENCES "workflow_step_executions"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "workflow_approval_requests_req_fk" FOREIGN KEY ("requested_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL,
  CONSTRAINT "workflow_approval_requests_dec_fk" FOREIGN KEY ("decided_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL
);
CREATE INDEX "workflow_approval_requests_idx" ON "workflow_approval_requests"("tenant_id", "company_id", "status", "created_at");

CREATE TABLE "communication_delivery_logs" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID,
  "workflow_id" UUID,
  "execution_id" UUID,
  "template_id" UUID,
  "webhook_endpoint_id" UUID,
  "channel" "NotificationChannel" NOT NULL,
  "recipient" VARCHAR(254) NOT NULL,
  "subject" VARCHAR(240),
  "rendered_body" TEXT NOT NULL,
  "provider_response" JSONB NOT NULL DEFAULT '{}',
  "http_status" INTEGER,
  "status" "DeliveryLogStatus" NOT NULL DEFAULT 'QUEUED',
  "error_message" VARCHAR(600),
  "is_test" BOOLEAN NOT NULL DEFAULT false,
  "sent_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "communication_delivery_logs_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "communication_delivery_logs_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "communication_delivery_logs_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "communication_delivery_logs_wf_fk" FOREIGN KEY ("workflow_id") REFERENCES "workflow_definitions"("id") ON DELETE SET NULL,
  CONSTRAINT "communication_delivery_logs_exec_fk" FOREIGN KEY ("execution_id") REFERENCES "workflow_executions"("id") ON DELETE SET NULL,
  CONSTRAINT "communication_delivery_logs_tpl_fk" FOREIGN KEY ("template_id") REFERENCES "notification_templates"("id") ON DELETE SET NULL,
  CONSTRAINT "communication_delivery_logs_wh_fk" FOREIGN KEY ("webhook_endpoint_id") REFERENCES "webhook_endpoints"("id") ON DELETE SET NULL
);
CREATE INDEX "communication_delivery_logs_idx" ON "communication_delivery_logs"("tenant_id", "channel", "status", "created_at");
CREATE INDEX "communication_delivery_logs_exec_idx" ON "communication_delivery_logs"("tenant_id", "execution_id");

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'salesflow_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON
      "notification_templates", "webhook_endpoints", "workflow_definitions",
      "workflow_executions", "workflow_step_executions",
      "workflow_approval_requests", "communication_delivery_logs"
      TO salesflow_app;
  END IF;
END $$;

DO $$
DECLARE
  t TEXT;
  tenant_company_branch_tables TEXT[] := ARRAY[
    'workflow_definitions', 'workflow_executions', 'workflow_approval_requests'
  ];
  tenant_company_tables TEXT[] := ARRAY[
    'notification_templates', 'webhook_endpoints', 'workflow_step_executions', 'communication_delivery_logs'
  ];
BEGIN
  FOREACH t IN ARRAY tenant_company_branch_tables LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format($p$
      CREATE POLICY %I ON %I FOR ALL TO salesflow_app
      USING (
        "app_current_setting"('app.rls_bypass') = 'on'
        OR (
          "tenant_id"::text = "app_current_setting"('app.current_tenant_id')
          AND ("app_current_setting"('app.current_company_id') IS NULL OR "company_id" IS NULL OR "company_id"::text = "app_current_setting"('app.current_company_id'))
          AND ("app_current_setting"('app.current_branch_id') IS NULL OR "branch_id" IS NULL OR "branch_id"::text = "app_current_setting"('app.current_branch_id'))
        )
      )
      WITH CHECK (
        "app_current_setting"('app.rls_bypass') = 'on'
        OR (
          "tenant_id"::text = "app_current_setting"('app.current_tenant_id')
          AND ("app_current_setting"('app.current_company_id') IS NULL OR "company_id" IS NULL OR "company_id"::text = "app_current_setting"('app.current_company_id'))
          AND ("app_current_setting"('app.current_branch_id') IS NULL OR "branch_id" IS NULL OR "branch_id"::text = "app_current_setting"('app.current_branch_id'))
        )
      )
    $p$, t || '_rls_policy', t);
  END LOOP;

  FOREACH t IN ARRAY tenant_company_tables LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format($p$
      CREATE POLICY %I ON %I FOR ALL TO salesflow_app
      USING (
        "app_current_setting"('app.rls_bypass') = 'on'
        OR (
          "tenant_id"::text = "app_current_setting"('app.current_tenant_id')
          AND ("app_current_setting"('app.current_company_id') IS NULL OR "company_id" IS NULL OR "company_id"::text = "app_current_setting"('app.current_company_id'))
        )
      )
      WITH CHECK (
        "app_current_setting"('app.rls_bypass') = 'on'
        OR (
          "tenant_id"::text = "app_current_setting"('app.current_tenant_id')
          AND ("app_current_setting"('app.current_company_id') IS NULL OR "company_id" IS NULL OR "company_id"::text = "app_current_setting"('app.current_company_id'))
        )
      )
    $p$, t || '_rls_policy', t);
  END LOOP;
END $$;
