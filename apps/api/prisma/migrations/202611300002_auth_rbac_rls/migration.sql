-- CreateEnum
CREATE TYPE "UserStatus" AS ENUM ('PENDING_VERIFICATION', 'ACTIVE', 'SUSPENDED', 'LOCKED');
CREATE TYPE "OAuthProvider" AS ENUM ('GOOGLE');
CREATE TYPE "DeviceType" AS ENUM ('WEB', 'ANDROID', 'API', 'UNKNOWN');
CREATE TYPE "AuthTokenType" AS ENUM ('EMAIL_VERIFICATION', 'PASSWORD_RESET');
CREATE TYPE "MembershipStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'REMOVED');
CREATE TYPE "ScopeType" AS ENUM ('TENANT', 'COMPANY', 'BRANCH');
CREATE TYPE "InvitationStatus" AS ENUM ('PENDING', 'ACCEPTED', 'REVOKED', 'EXPIRED');
CREATE TYPE "AuditOutcome" AS ENUM ('SUCCESS', 'DENIED', 'FAILURE');

-- AlterTable: add compound unique constraint on branches(company_id, id)
CREATE UNIQUE INDEX "branches_company_id_id_key" ON "branches"("company_id", "id");

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "email" VARCHAR(254) NOT NULL,
    "password_hash" VARCHAR(512),
    "first_name" VARCHAR(80) NOT NULL,
    "last_name" VARCHAR(80) NOT NULL,
    "display_name" VARCHAR(120) NOT NULL,
    "phone" VARCHAR(32),
    "avatar_url" VARCHAR(512),
    "locale" VARCHAR(16) NOT NULL DEFAULT 'en-US',
    "timezone" VARCHAR(64) NOT NULL DEFAULT 'UTC',
    "status" "UserStatus" NOT NULL DEFAULT 'PENDING_VERIFICATION',
    "email_verified_at" TIMESTAMPTZ(6),
    "token_version" INTEGER NOT NULL DEFAULT 1,
    "failed_login_count" INTEGER NOT NULL DEFAULT 0,
    "locked_until" TIMESTAMPTZ(6),
    "last_login_at" TIMESTAMPTZ(6),
    "password_changed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "user_oauth_identities" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "provider" "OAuthProvider" NOT NULL,
    "provider_account_id" VARCHAR(180) NOT NULL,
    "email" VARCHAR(254) NOT NULL,
    "email_verified" BOOLEAN NOT NULL DEFAULT false,
    "profile" JSONB NOT NULL DEFAULT '{}',
    "last_used_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "user_oauth_identities_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "user_sessions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "refresh_token_hash" VARCHAR(128) NOT NULL,
    "token_family_id" UUID NOT NULL,
    "generation" INTEGER NOT NULL DEFAULT 1,
    "device_name" VARCHAR(120),
    "device_type" "DeviceType" NOT NULL DEFAULT 'UNKNOWN',
    "user_agent" VARCHAR(512),
    "ip_address" VARCHAR(64),
    "last_active_tenant_id" UUID,
    "last_active_company_id" UUID,
    "last_active_branch_id" UUID,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "last_activity_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMPTZ(6),
    "revoked_reason" VARCHAR(120),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "user_sessions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "auth_tokens" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "type" "AuthTokenType" NOT NULL,
    "token_hash" VARCHAR(128) NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "consumed_at" TIMESTAMPTZ(6),
    "requested_ip" VARCHAR(64),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "auth_tokens_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "permissions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "key" VARCHAR(80) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "description" VARCHAR(300),
    "category" VARCHAR(48) NOT NULL,
    "scope_tier" "ScopeType" NOT NULL DEFAULT 'TENANT',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "permissions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "roles" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "key" VARCHAR(64) NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "description" VARCHAR(300),
    "is_system" BOOLEAN NOT NULL DEFAULT false,
    "rank" INTEGER NOT NULL DEFAULT 20,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "roles_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "role_permissions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "role_id" UUID NOT NULL,
    "permission_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "role_permissions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "tenant_memberships" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "status" "MembershipStatus" NOT NULL DEFAULT 'ACTIVE',
    "is_owner" BOOLEAN NOT NULL DEFAULT false,
    "default_company_id" UUID,
    "default_branch_id" UUID,
    "invited_by_user_id" UUID,
    "joined_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "tenant_memberships_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "membership_role_assignments" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "membership_id" UUID NOT NULL,
    "role_id" UUID NOT NULL,
    "scope_type" "ScopeType" NOT NULL DEFAULT 'TENANT',
    "company_id" UUID,
    "branch_id" UUID,
    "assigned_by_user_id" UUID,
    "expires_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "membership_role_assignments_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "invitations" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "email" VARCHAR(254) NOT NULL,
    "token_hash" VARCHAR(128) NOT NULL,
    "role_id" UUID NOT NULL,
    "scope_type" "ScopeType" NOT NULL DEFAULT 'TENANT',
    "company_id" UUID,
    "branch_id" UUID,
    "invited_by_user_id" UUID NOT NULL,
    "status" "InvitationStatus" NOT NULL DEFAULT 'PENDING',
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "accepted_at" TIMESTAMPTZ(6),
    "accepted_by_user_id" UUID,
    "revoked_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "invitations_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "audit_logs" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID,
    "company_id" UUID,
    "branch_id" UUID,
    "actor_user_id" UUID,
    "actor_session_id" UUID,
    "action" VARCHAR(80) NOT NULL,
    "resource_type" VARCHAR(64) NOT NULL,
    "resource_id" VARCHAR(120),
    "outcome" "AuditOutcome" NOT NULL DEFAULT 'SUCCESS',
    "ip_address" VARCHAR(64),
    "user_agent" VARCHAR(512),
    "request_id" VARCHAR(64),
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");
CREATE INDEX "users_status_idx" ON "users"("status");
CREATE INDEX "users_deleted_at_idx" ON "users"("deleted_at");

CREATE UNIQUE INDEX "user_oauth_identities_provider_provider_account_id_key" ON "user_oauth_identities"("provider", "provider_account_id");
CREATE INDEX "user_oauth_identities_user_id_idx" ON "user_oauth_identities"("user_id");

CREATE INDEX "user_sessions_user_id_revoked_at_expires_at_idx" ON "user_sessions"("user_id", "revoked_at", "expires_at");
CREATE INDEX "user_sessions_token_family_id_idx" ON "user_sessions"("token_family_id");

CREATE UNIQUE INDEX "auth_tokens_token_hash_key" ON "auth_tokens"("token_hash");
CREATE INDEX "auth_tokens_user_id_type_consumed_at_idx" ON "auth_tokens"("user_id", "type", "consumed_at");

CREATE UNIQUE INDEX "permissions_key_key" ON "permissions"("key");
CREATE INDEX "permissions_category_idx" ON "permissions"("category");

CREATE UNIQUE INDEX "roles_tenant_id_key_key" ON "roles"("tenant_id", "key");
CREATE UNIQUE INDEX "roles_tenant_id_id_key" ON "roles"("tenant_id", "id");
CREATE INDEX "roles_tenant_id_rank_idx" ON "roles"("tenant_id", "rank");

CREATE UNIQUE INDEX "role_permissions_role_id_permission_id_key" ON "role_permissions"("role_id", "permission_id");
CREATE INDEX "role_permissions_tenant_id_role_id_idx" ON "role_permissions"("tenant_id", "role_id");

CREATE UNIQUE INDEX "tenant_memberships_tenant_id_user_id_key" ON "tenant_memberships"("tenant_id", "user_id");
CREATE UNIQUE INDEX "tenant_memberships_tenant_id_id_key" ON "tenant_memberships"("tenant_id", "id");
CREATE INDEX "tenant_memberships_user_id_status_idx" ON "tenant_memberships"("user_id", "status");

CREATE UNIQUE INDEX "membership_role_assignments_unique_scope" ON "membership_role_assignments"("membership_id", "role_id", "scope_type", "company_id", "branch_id");
CREATE INDEX "membership_role_assignments_tenant_id_membership_id_idx" ON "membership_role_assignments"("tenant_id", "membership_id");
CREATE INDEX "membership_role_assignments_tenant_id_company_id_branch_id_idx" ON "membership_role_assignments"("tenant_id", "company_id", "branch_id");

CREATE UNIQUE INDEX "invitations_token_hash_key" ON "invitations"("token_hash");
CREATE INDEX "invitations_tenant_id_email_status_idx" ON "invitations"("tenant_id", "email", "status");
CREATE INDEX "invitations_tenant_id_status_idx" ON "invitations"("tenant_id", "status");

CREATE INDEX "audit_logs_tenant_id_created_at_idx" ON "audit_logs"("tenant_id", "created_at");
CREATE INDEX "audit_logs_tenant_id_company_id_created_at_idx" ON "audit_logs"("tenant_id", "company_id", "created_at");
CREATE INDEX "audit_logs_actor_user_id_created_at_idx" ON "audit_logs"("actor_user_id", "created_at");
CREATE INDEX "audit_logs_action_outcome_idx" ON "audit_logs"("action", "outcome");

-- AddForeignKey
ALTER TABLE "user_oauth_identities" ADD CONSTRAINT "user_oauth_identities_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "user_sessions" ADD CONSTRAINT "user_sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "auth_tokens" ADD CONSTRAINT "auth_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "roles" ADD CONSTRAINT "roles_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_tenant_id_role_id_fkey" FOREIGN KEY ("tenant_id", "role_id") REFERENCES "roles"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_permission_id_fkey" FOREIGN KEY ("permission_id") REFERENCES "permissions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "tenant_memberships" ADD CONSTRAINT "tenant_memberships_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "tenant_memberships" ADD CONSTRAINT "tenant_memberships_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "membership_role_assignments" ADD CONSTRAINT "membership_role_assignments_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "membership_role_assignments" ADD CONSTRAINT "membership_role_assignments_tenant_id_membership_id_fkey" FOREIGN KEY ("tenant_id", "membership_id") REFERENCES "tenant_memberships"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "membership_role_assignments" ADD CONSTRAINT "membership_role_assignments_tenant_id_role_id_fkey" FOREIGN KEY ("tenant_id", "role_id") REFERENCES "roles"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "membership_role_assignments" ADD CONSTRAINT "membership_role_assignments_tenant_id_company_id_fkey" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "membership_role_assignments" ADD CONSTRAINT "membership_role_assignments_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "membership_role_assignments" ADD CONSTRAINT "membership_role_assignments_company_id_branch_id_fkey" FOREIGN KEY ("company_id", "branch_id") REFERENCES "branches"("company_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "invitations" ADD CONSTRAINT "invitations_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_tenant_id_role_id_fkey" FOREIGN KEY ("tenant_id", "role_id") REFERENCES "roles"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_tenant_id_company_id_fkey" FOREIGN KEY ("tenant_id", "company_id") REFERENCES "companies"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_company_id_branch_id_fkey" FOREIGN KEY ("company_id", "branch_id") REFERENCES "branches"("company_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_invited_by_user_id_fkey" FOREIGN KEY ("invited_by_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_accepted_by_user_id_fkey" FOREIGN KEY ("accepted_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Enforce scope column consistency in SQL
ALTER TABLE "membership_role_assignments"
  ADD CONSTRAINT "membership_role_assignments_scope_check"
  CHECK (
    ("scope_type" = 'TENANT' AND "company_id" IS NULL AND "branch_id" IS NULL) OR
    ("scope_type" = 'COMPANY' AND "company_id" IS NOT NULL AND "branch_id" IS NULL) OR
    ("scope_type" = 'BRANCH' AND "company_id" IS NOT NULL AND "branch_id" IS NOT NULL)
  );

ALTER TABLE "invitations"
  ADD CONSTRAINT "invitations_scope_check"
  CHECK (
    ("scope_type" = 'TENANT' AND "company_id" IS NULL AND "branch_id" IS NULL) OR
    ("scope_type" = 'COMPANY' AND "company_id" IS NOT NULL AND "branch_id" IS NULL) OR
    ("scope_type" = 'BRANCH' AND "company_id" IS NOT NULL AND "branch_id" IS NOT NULL)
  );

-- ============================================================================
-- PostgreSQL Row-Level Security (Defense in Depth)
-- ============================================================================

CREATE OR REPLACE FUNCTION "app_current_setting"(setting_name TEXT)
RETURNS TEXT
LANGUAGE SQL
STABLE
AS $$
  SELECT NULLIF(current_setting(setting_name, true), '');
$$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'salesflow_app') THEN
    CREATE ROLE salesflow_app NOLOGIN NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE;
  END IF;
END
$$;

GRANT USAGE ON SCHEMA public TO salesflow_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO salesflow_app;
GRANT EXECUTE ON FUNCTION "app_current_setting"(TEXT) TO salesflow_app;

-- Grant current migration role ability to drop into salesflow_app via SET LOCAL ROLE
DO $$
BEGIN
  EXECUTE format('GRANT salesflow_app TO %I', current_user);
END
$$;

-- Enable & force RLS on all tenant-scoped tables
ALTER TABLE "tenants" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "tenants" FORCE ROW LEVEL SECURITY;

ALTER TABLE "companies" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "companies" FORCE ROW LEVEL SECURITY;

ALTER TABLE "branches" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "branches" FORCE ROW LEVEL SECURITY;

ALTER TABLE "tenant_modules" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "tenant_modules" FORCE ROW LEVEL SECURITY;

ALTER TABLE "company_modules" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "company_modules" FORCE ROW LEVEL SECURITY;

ALTER TABLE "tenant_memberships" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "tenant_memberships" FORCE ROW LEVEL SECURITY;

ALTER TABLE "roles" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "roles" FORCE ROW LEVEL SECURITY;

ALTER TABLE "role_permissions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "role_permissions" FORCE ROW LEVEL SECURITY;

ALTER TABLE "membership_role_assignments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "membership_role_assignments" FORCE ROW LEVEL SECURITY;

ALTER TABLE "invitations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "invitations" FORCE ROW LEVEL SECURITY;

ALTER TABLE "audit_logs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "audit_logs" FORCE ROW LEVEL SECURITY;

-- Policies for tenants
CREATE POLICY "tenants_select_policy" ON "tenants"
  FOR SELECT TO salesflow_app
  USING (
    "app_current_setting"('app.rls_bypass') = 'on'
    OR "id"::text = "app_current_setting"('app.current_tenant_id')
    OR "id" IN (
      SELECT tm."tenant_id" FROM "tenant_memberships" tm
      WHERE tm."user_id"::text = "app_current_setting"('app.current_user_id')
        AND tm."status" = 'ACTIVE'
    )
  );

CREATE POLICY "tenants_insert_policy" ON "tenants"
  FOR INSERT TO salesflow_app
  WITH CHECK (
    "app_current_setting"('app.rls_bypass') = 'on'
    OR "app_current_setting"('app.current_user_id') IS NOT NULL
  );

CREATE POLICY "tenants_update_delete_policy" ON "tenants"
  FOR ALL TO salesflow_app
  USING (
    "app_current_setting"('app.rls_bypass') = 'on'
    OR "id"::text = "app_current_setting"('app.current_tenant_id')
  )
  WITH CHECK (
    "app_current_setting"('app.rls_bypass') = 'on'
    OR "id"::text = "app_current_setting"('app.current_tenant_id')
  );

-- Policies for companies (tenant isolation + optional company scope pinning)
CREATE POLICY "companies_isolation_policy" ON "companies"
  FOR ALL TO salesflow_app
  USING (
    "app_current_setting"('app.rls_bypass') = 'on'
    OR (
      "tenant_id"::text = "app_current_setting"('app.current_tenant_id')
      AND (
        "app_current_setting"('app.current_company_id') IS NULL
        OR "id"::text = "app_current_setting"('app.current_company_id')
      )
    )
  )
  WITH CHECK (
    "app_current_setting"('app.rls_bypass') = 'on'
    OR (
      "tenant_id"::text = "app_current_setting"('app.current_tenant_id')
      AND (
        "app_current_setting"('app.current_company_id') IS NULL
        OR "id"::text = "app_current_setting"('app.current_company_id')
      )
    )
  );

-- Policies for branches (tenant + optional company + optional branch pinning)
CREATE POLICY "branches_isolation_policy" ON "branches"
  FOR ALL TO salesflow_app
  USING (
    "app_current_setting"('app.rls_bypass') = 'on'
    OR (
      "tenant_id"::text = "app_current_setting"('app.current_tenant_id')
      AND (
        "app_current_setting"('app.current_company_id') IS NULL
        OR "company_id"::text = "app_current_setting"('app.current_company_id')
      )
      AND (
        "app_current_setting"('app.current_branch_id') IS NULL
        OR "id"::text = "app_current_setting"('app.current_branch_id')
      )
    )
  )
  WITH CHECK (
    "app_current_setting"('app.rls_bypass') = 'on'
    OR (
      "tenant_id"::text = "app_current_setting"('app.current_tenant_id')
      AND (
        "app_current_setting"('app.current_company_id') IS NULL
        OR "company_id"::text = "app_current_setting"('app.current_company_id')
      )
      AND (
        "app_current_setting"('app.current_branch_id') IS NULL
        OR "id"::text = "app_current_setting"('app.current_branch_id')
      )
    )
  );

-- Standard tenant_id isolation policies
CREATE POLICY "tenant_modules_isolation_policy" ON "tenant_modules"
  FOR ALL TO salesflow_app
  USING ("app_current_setting"('app.rls_bypass') = 'on' OR "tenant_id"::text = "app_current_setting"('app.current_tenant_id'))
  WITH CHECK ("app_current_setting"('app.rls_bypass') = 'on' OR "tenant_id"::text = "app_current_setting"('app.current_tenant_id'));

CREATE POLICY "company_modules_isolation_policy" ON "company_modules"
  FOR ALL TO salesflow_app
  USING (
    "app_current_setting"('app.rls_bypass') = 'on'
    OR (
      "tenant_id"::text = "app_current_setting"('app.current_tenant_id')
      AND (
        "app_current_setting"('app.current_company_id') IS NULL
        OR "company_id"::text = "app_current_setting"('app.current_company_id')
      )
    )
  )
  WITH CHECK (
    "app_current_setting"('app.rls_bypass') = 'on'
    OR (
      "tenant_id"::text = "app_current_setting"('app.current_tenant_id')
      AND (
        "app_current_setting"('app.current_company_id') IS NULL
        OR "company_id"::text = "app_current_setting"('app.current_company_id')
      )
    )
  );

CREATE POLICY "tenant_memberships_select_policy" ON "tenant_memberships"
  FOR SELECT TO salesflow_app
  USING (
    "app_current_setting"('app.rls_bypass') = 'on'
    OR "tenant_id"::text = "app_current_setting"('app.current_tenant_id')
    OR "user_id"::text = "app_current_setting"('app.current_user_id')
  );

CREATE POLICY "tenant_memberships_write_policy" ON "tenant_memberships"
  FOR ALL TO salesflow_app
  USING (
    "app_current_setting"('app.rls_bypass') = 'on'
    OR "tenant_id"::text = "app_current_setting"('app.current_tenant_id')
  )
  WITH CHECK (
    "app_current_setting"('app.rls_bypass') = 'on'
    OR "tenant_id"::text = "app_current_setting"('app.current_tenant_id')
  );

CREATE POLICY "roles_isolation_policy" ON "roles"
  FOR ALL TO salesflow_app
  USING ("app_current_setting"('app.rls_bypass') = 'on' OR "tenant_id"::text = "app_current_setting"('app.current_tenant_id'))
  WITH CHECK ("app_current_setting"('app.rls_bypass') = 'on' OR "tenant_id"::text = "app_current_setting"('app.current_tenant_id'));

CREATE POLICY "role_permissions_isolation_policy" ON "role_permissions"
  FOR ALL TO salesflow_app
  USING ("app_current_setting"('app.rls_bypass') = 'on' OR "tenant_id"::text = "app_current_setting"('app.current_tenant_id'))
  WITH CHECK ("app_current_setting"('app.rls_bypass') = 'on' OR "tenant_id"::text = "app_current_setting"('app.current_tenant_id'));

CREATE POLICY "membership_role_assignments_isolation_policy" ON "membership_role_assignments"
  FOR ALL TO salesflow_app
  USING ("app_current_setting"('app.rls_bypass') = 'on' OR "tenant_id"::text = "app_current_setting"('app.current_tenant_id'))
  WITH CHECK ("app_current_setting"('app.rls_bypass') = 'on' OR "tenant_id"::text = "app_current_setting"('app.current_tenant_id'));

CREATE POLICY "invitations_isolation_policy" ON "invitations"
  FOR ALL TO salesflow_app
  USING ("app_current_setting"('app.rls_bypass') = 'on' OR "tenant_id"::text = "app_current_setting"('app.current_tenant_id'))
  WITH CHECK ("app_current_setting"('app.rls_bypass') = 'on' OR "tenant_id"::text = "app_current_setting"('app.current_tenant_id'));

-- Audit logs are append-only under salesflow_app (no UPDATE or DELETE policy)
CREATE POLICY "audit_logs_select_policy" ON "audit_logs"
  FOR SELECT TO salesflow_app
  USING (
    "app_current_setting"('app.rls_bypass') = 'on'
    OR (
      "tenant_id" IS NOT NULL
      AND "tenant_id"::text = "app_current_setting"('app.current_tenant_id')
      AND (
        "app_current_setting"('app.current_company_id') IS NULL
        OR "company_id"::text = "app_current_setting"('app.current_company_id')
      )
    )
  );

CREATE POLICY "audit_logs_insert_policy" ON "audit_logs"
  FOR INSERT TO salesflow_app
  WITH CHECK (
    "app_current_setting"('app.rls_bypass') = 'on'
    OR "tenant_id" IS NULL
    OR "tenant_id"::text = "app_current_setting"('app.current_tenant_id')
  );
