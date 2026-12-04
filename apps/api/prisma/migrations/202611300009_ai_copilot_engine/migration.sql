-- ==============================================================================
-- SalesFlow ERP: AI Copilot, BI Engine, Tool Monitoring, Proposals & Usage RLS
-- ==============================================================================

CREATE TYPE "AiProviderKind" AS ENUM ('LOCAL_DETERMINISTIC', 'OPENAI_COMPATIBLE', 'GEMINI_REST', 'ANTHROPIC_COMPATIBLE');
CREATE TYPE "AiPromptStatus" AS ENUM ('DRAFT', 'ACTIVE', 'ARCHIVED');
CREATE TYPE "AiProposalStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'EXECUTED', 'FAILED', 'CANCELLED');
CREATE TYPE "AiToolExecutionStatus" AS ENUM ('SUCCESS', 'DENIED', 'VALIDATION_FAILED', 'ERROR');

CREATE TABLE "ai_prompt_templates" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID,
  "key" VARCHAR(64) NOT NULL,
  "name" VARCHAR(140) NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" "AiPromptStatus" NOT NULL DEFAULT 'DRAFT',
  "system_prompt" TEXT NOT NULL,
  "user_prompt_template" TEXT NOT NULL,
  "model_name" VARCHAR(100),
  "temperature" DECIMAL(3,2) NOT NULL DEFAULT 0,
  "is_default" BOOLEAN NOT NULL DEFAULT false,
  "created_by_user_id" UUID NOT NULL,
  "activated_by_user_id" UUID,
  "activated_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ai_prompt_templates_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ai_prompt_templates_ver_uniq" UNIQUE ("tenant_id", "key", "version"),
  CONSTRAINT "ai_prompt_templates_ten_id_uniq" UNIQUE ("tenant_id", "id"),
  CONSTRAINT "ai_prompt_templates_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "ai_prompt_templates_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "ai_prompt_templates_creator_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE CASCADE,
  CONSTRAINT "ai_prompt_templates_activator_fk" FOREIGN KEY ("activated_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL
);
CREATE INDEX "ai_prompt_templates_idx" ON "ai_prompt_templates"("tenant_id", "company_id", "key", "status");

CREATE TABLE "ai_usage_policies" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "is_enabled" BOOLEAN NOT NULL DEFAULT true,
  "preferred_provider" "AiProviderKind" NOT NULL DEFAULT 'LOCAL_DETERMINISTIC',
  "allow_external_provider" BOOLEAN NOT NULL DEFAULT false,
  "redact_sensitive_fields" BOOLEAN NOT NULL DEFAULT true,
  "daily_request_limit" INTEGER NOT NULL DEFAULT 200,
  "daily_token_limit" INTEGER NOT NULL DEFAULT 250000,
  "monthly_cost_limit_usd" DECIMAL(12,2) NOT NULL DEFAULT 50,
  "updated_by_user_id" UUID,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ai_usage_policies_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ai_usage_policies_comp_uniq" UNIQUE ("company_id"),
  CONSTRAINT "ai_usage_policies_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "ai_usage_policies_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE
);
CREATE INDEX "ai_usage_policies_idx" ON "ai_usage_policies"("tenant_id", "company_id");

CREATE TABLE "ai_interaction_logs" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID,
  "branch_id" UUID,
  "user_id" UUID NOT NULL,
  "prompt_template_id" UUID,
  "prompt_version" INTEGER,
  "provider" "AiProviderKind" NOT NULL DEFAULT 'LOCAL_DETERMINISTIC',
  "model_name" VARCHAR(100) NOT NULL,
  "question_redacted" TEXT NOT NULL,
  "answer_text" TEXT NOT NULL,
  "verified_metrics_json" JSONB NOT NULL DEFAULT '{}',
  "redaction_count" INTEGER NOT NULL DEFAULT 0,
  "redacted_fields_json" JSONB NOT NULL DEFAULT '[]',
  "prompt_tokens" INTEGER NOT NULL DEFAULT 0,
  "completion_tokens" INTEGER NOT NULL DEFAULT 0,
  "total_tokens" INTEGER NOT NULL DEFAULT 0,
  "estimated_cost_usd" DECIMAL(12,6) NOT NULL DEFAULT 0,
  "latency_ms" INTEGER NOT NULL DEFAULT 0,
  "blocked_reason" VARCHAR(300),
  "idempotency_key" VARCHAR(160),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ai_interaction_logs_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ai_interaction_logs_ten_id_uniq" UNIQUE ("tenant_id", "id"),
  CONSTRAINT "ai_interaction_logs_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "ai_interaction_logs_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "ai_interaction_logs_branch_fk" FOREIGN KEY ("company_id", "branch_id") REFERENCES "branches"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "ai_interaction_logs_user_fk" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE,
  CONSTRAINT "ai_interaction_logs_prompt_fk" FOREIGN KEY ("tenant_id", "prompt_template_id") REFERENCES "ai_prompt_templates"("tenant_id", "id") ON DELETE NO ACTION
);
CREATE INDEX "ai_interaction_logs_idx" ON "ai_interaction_logs"("tenant_id", "company_id", "created_at");
CREATE INDEX "ai_interaction_logs_usr_idx" ON "ai_interaction_logs"("tenant_id", "user_id", "created_at");

CREATE TABLE "ai_tool_execution_logs" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID,
  "branch_id" UUID,
  "interaction_id" UUID,
  "user_id" UUID NOT NULL,
  "tool_key" VARCHAR(80) NOT NULL,
  "permission_checked" VARCHAR(80) NOT NULL,
  "module_checked" VARCHAR(64),
  "status" "AiToolExecutionStatus" NOT NULL DEFAULT 'SUCCESS',
  "input_redacted_json" JSONB NOT NULL DEFAULT '{}',
  "output_summary_json" JSONB NOT NULL DEFAULT '{}',
  "record_count" INTEGER NOT NULL DEFAULT 0,
  "duration_ms" INTEGER NOT NULL DEFAULT 0,
  "error_message" VARCHAR(500),
  "executed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ai_tool_execution_logs_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ai_tool_execution_logs_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "ai_tool_execution_logs_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "ai_tool_execution_logs_branch_fk" FOREIGN KEY ("company_id", "branch_id") REFERENCES "branches"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "ai_tool_execution_logs_int_fk" FOREIGN KEY ("tenant_id", "interaction_id") REFERENCES "ai_interaction_logs"("tenant_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "ai_tool_execution_logs_user_fk" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE
);
CREATE INDEX "ai_tool_execution_logs_idx" ON "ai_tool_execution_logs"("tenant_id", "company_id", "executed_at");
CREATE INDEX "ai_tool_execution_logs_tool_idx" ON "ai_tool_execution_logs"("tenant_id", "tool_key", "status");

CREATE TABLE "ai_action_proposals" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "branch_id" UUID,
  "interaction_id" UUID,
  "requested_by_user_id" UUID NOT NULL,
  "reviewed_by_user_id" UUID,
  "executed_by_user_id" UUID,
  "proposal_number" VARCHAR(48) NOT NULL,
  "action_type" VARCHAR(64) NOT NULL,
  "source_tool_key" VARCHAR(80),
  "title" VARCHAR(180) NOT NULL,
  "rationale" TEXT NOT NULL,
  "payload_json" JSONB NOT NULL,
  "required_permission" VARCHAR(80) NOT NULL,
  "status" "AiProposalStatus" NOT NULL DEFAULT 'PENDING',
  "execution_result_json" JSONB,
  "error_message" VARCHAR(500),
  "reviewed_at" TIMESTAMPTZ(6),
  "executed_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ai_action_proposals_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ai_action_proposals_num_uniq" UNIQUE ("company_id", "proposal_number"),
  CONSTRAINT "ai_action_proposals_comp_id_uniq" UNIQUE ("company_id", "id"),
  CONSTRAINT "ai_action_proposals_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
  CONSTRAINT "ai_action_proposals_company_fk" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "ai_action_proposals_branch_fk" FOREIGN KEY ("company_id", "branch_id") REFERENCES "branches"("company_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "ai_action_proposals_int_fk" FOREIGN KEY ("tenant_id", "interaction_id") REFERENCES "ai_interaction_logs"("tenant_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "ai_action_proposals_req_fk" FOREIGN KEY ("requested_by_user_id") REFERENCES "users"("id") ON DELETE CASCADE,
  CONSTRAINT "ai_action_proposals_rev_fk" FOREIGN KEY ("reviewed_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL,
  CONSTRAINT "ai_action_proposals_exec_fk" FOREIGN KEY ("executed_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL
);
CREATE INDEX "ai_action_proposals_idx" ON "ai_action_proposals"("tenant_id", "company_id", "status", "created_at");

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'salesflow_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON
      "ai_prompt_templates", "ai_usage_policies", "ai_interaction_logs",
      "ai_tool_execution_logs", "ai_action_proposals"
      TO salesflow_app;
  END IF;
END $$;

DO $$
DECLARE
  t TEXT;
  tenant_company_branch_tables TEXT[] := ARRAY[
    'ai_interaction_logs', 'ai_tool_execution_logs', 'ai_action_proposals'
  ];
  tenant_company_tables TEXT[] := ARRAY[
    'ai_prompt_templates', 'ai_usage_policies'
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
