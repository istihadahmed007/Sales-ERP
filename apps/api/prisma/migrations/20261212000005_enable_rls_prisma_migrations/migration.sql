-- 1. Ensure _prisma_migrations has RLS enabled on fresh deployments as well as existing Supabase databases
DO $$
BEGIN
  IF to_regclass('public._prisma_migrations') IS NOT NULL THEN
    ALTER TABLE "public"."_prisma_migrations" ENABLE ROW LEVEL SECURITY;
  END IF;
END $$;

-- 2. Non-recursive SECURITY DEFINER helpers for company_memberships RLS policies
-- Prevents PostgreSQL 42P17 ("infinite recursion detected in policy for relation company_memberships")
-- when company_memberships policies join roles (whose own SELECT policy reads company_memberships).
CREATE OR REPLACE FUNCTION "public"."auth_company_role_name"(p_company_id UUID)
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT r."name"
  FROM "public"."company_memberships" cm
  INNER JOIN "public"."roles" r ON r."id" = cm."role_id"
  WHERE cm."company_id" = p_company_id
    AND cm."user_id" = "public"."current_auth_user_id"()
    AND cm."status" = 'ACTIVE'::"public"."MembershipStatus"
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION "public"."auth_company_role_name"(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "public"."auth_company_role_name"(UUID) TO authenticated;

CREATE OR REPLACE FUNCTION "public"."role_name_for_company"(p_role_id UUID, p_company_id UUID)
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT r."name"
  FROM "public"."roles" r
  WHERE r."id" = p_role_id
    AND r."company_id" = p_company_id
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION "public"."role_name_for_company"(UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "public"."role_name_for_company"(UUID, UUID) TO authenticated;

-- 3. Replace company_memberships write policies with recursion-free, anti-escalation policies
DROP POLICY IF EXISTS "memberships_admin_insert" ON "public"."company_memberships";
CREATE POLICY "memberships_admin_insert" ON "public"."company_memberships"
  FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT "public"."role_name_for_company"("company_memberships"."role_id", "company_memberships"."company_id")) IS NOT NULL
    AND (
      (SELECT "public"."auth_company_role_name"("company_memberships"."company_id")) = 'Owner'
      OR (
        (SELECT "public"."auth_company_role_name"("company_memberships"."company_id")) = 'Admin'
        AND (SELECT "public"."role_name_for_company"("company_memberships"."role_id", "company_memberships"."company_id")) <> 'Owner'
      )
    )
  );

DROP POLICY IF EXISTS "memberships_admin_update" ON "public"."company_memberships";
CREATE POLICY "memberships_admin_update" ON "public"."company_memberships"
  FOR UPDATE TO authenticated
  USING (
    (SELECT "public"."auth_company_role_name"("company_memberships"."company_id")) = 'Owner'
    OR (
      (SELECT "public"."auth_company_role_name"("company_memberships"."company_id")) = 'Admin'
      AND COALESCE((SELECT "public"."role_name_for_company"("company_memberships"."role_id", "company_memberships"."company_id")), '') <> 'Owner'
    )
  )
  WITH CHECK (
    (SELECT "public"."role_name_for_company"("company_memberships"."role_id", "company_memberships"."company_id")) IS NOT NULL
    AND (
      (SELECT "public"."auth_company_role_name"("company_memberships"."company_id")) = 'Owner'
      OR (
        (SELECT "public"."auth_company_role_name"("company_memberships"."company_id")) = 'Admin'
        AND (SELECT "public"."role_name_for_company"("company_memberships"."role_id", "company_memberships"."company_id")) <> 'Owner'
      )
    )
  );

DROP POLICY IF EXISTS "memberships_admin_delete" ON "public"."company_memberships";
CREATE POLICY "memberships_admin_delete" ON "public"."company_memberships"
  FOR DELETE TO authenticated
  USING (
    "company_memberships"."user_id" <> (SELECT "public"."current_auth_user_id"())
    AND (
      (SELECT "public"."auth_company_role_name"("company_memberships"."company_id")) = 'Owner'
      OR (
        (SELECT "public"."auth_company_role_name"("company_memberships"."company_id")) = 'Admin'
        AND COALESCE((SELECT "public"."role_name_for_company"("company_memberships"."role_id", "company_memberships"."company_id")), '') <> 'Owner'
      )
    )
  );
